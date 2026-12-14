// Docker Compose dos projetos: estado dos serviços, subir/parar pelo painel e
// monitor de `docker events` para detectar containers subindo por qualquer origem
// (painel, Claude Code, terminal). Emite eventos SSE `{ tipo: 'docker', ... }`.
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ErroPainel } from './editor.js';

const exec = promisify(execFile);
const ARQUIVOS_COMPOSE = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
const LIMITE_ESPERA_MS = 180_000;
const ACOES_DE_SUBIDA = new Set(['create', 'start', 'restart']);

export function arquivoCompose(raiz) {
  return ARQUIVOS_COMPOSE.find((n) => existsSync(join(raiz, n))) ?? null;
}

// Traduz o estado do container para o vocabulário do painel.
export function estadoDoServico(c) {
  if (!c) return 'pendente';
  const estado = (c.State ?? '').toLowerCase();
  const saude = (c.Health ?? '').toLowerCase();
  if (estado === 'running') {
    if (saude === 'healthy') return 'saudavel';
    if (saude === 'unhealthy') return 'erro';
    if (saude === 'starting') return 'iniciando';
    return 'rodando';
  }
  if (estado === 'created' || estado === 'restarting') return 'iniciando';
  if (estado === 'exited') return Number(c.ExitCode ?? 0) === 0 ? 'parado' : 'erro';
  if (estado === 'dead') return 'erro';
  return 'parado';
}

// `docker compose ps --format json`: uma linha JSON por container (v2.21+) ou um array (versões antigas).
export function lerPs(texto) {
  const t = (texto ?? '').trim();
  if (!t) return [];
  if (t.startsWith('[')) return JSON.parse(t);
  return t.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

const pronto = (e) => e === 'rodando' || e === 'saudavel';

export class Docker {
  constructor({ emitir, projetos }) {
    this.emitir = emitir;
    this.projetos = projetos; // () => [{ caminho, nome }]
    this.trabalhos = new Map(); // caminho -> { tipo, alvo, origem, inicio, log, parar }
    this.disponivelCache = null;
    this.monitor = null;
  }

  async disponivel() {
    if (this.disponivelCache && Date.now() - this.disponivelCache.em < 30_000) return this.disponivelCache.valor;
    let valor;
    try {
      await exec('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 5000 });
      valor = true;
    } catch {
      valor = false;
    }
    this.disponivelCache = { em: Date.now(), valor };
    return valor;
  }

  async estado(raiz) {
    const arquivo = arquivoCompose(raiz);
    if (!arquivo) return { disponivel: await this.disponivel(), compose: false, servicos: [] };
    if (!(await this.disponivel())) return { disponivel: false, compose: true, arquivo, servicos: [] };
    const [config, ps] = await Promise.all([
      exec('docker', ['compose', 'config', '--services'], { cwd: raiz, timeout: 10_000 }).then((r) => r.stdout, () => ''),
      exec('docker', ['compose', 'ps', '-a', '--format', 'json'], { cwd: raiz, timeout: 10_000 }).then((r) => r.stdout, () => ''),
    ]);
    const containers = lerPs(ps);
    const nomes = new Set(config.split('\n').map((s) => s.trim()).filter(Boolean));
    for (const c of containers) nomes.add(c.Service); // inclui serviços de perfis ativos
    const servicos = [...nomes].map((servico) => {
      const c = containers.find((x) => x.Service === servico);
      return { servico, estado: estadoDoServico(c), status: c?.Status ?? 'sem container', container: c?.Name ?? null };
    });
    const trabalho = this.trabalhos.get(raiz);
    return {
      disponivel: true,
      compose: true,
      arquivo,
      servicos,
      trabalho: trabalho ? { tipo: trabalho.tipo, origem: trabalho.origem, alvo: trabalho.alvo, inicio: trabalho.inicio, log: trabalho.log.slice(-200) } : null,
    };
  }

  indiceDe(raiz) {
    return this.projetos().findIndex((p) => p.caminho === raiz);
  }

  emitirTrabalho(raiz, dados) {
    this.emitir({ tipo: 'docker', projeto: this.indiceDe(raiz), caminho: raiz, ...dados });
  }

  // Acompanha os serviços até ficarem prontos (ou falharem / estourar o tempo).
  async acompanhar(raiz, trabalho) {
    const fim = Date.now() + LIMITE_ESPERA_MS;
    let ultimo = '';
    while (!trabalho.cancelado) {
      const e = await this.estado(raiz);
      const alvo = trabalho.alvo?.length ? e.servicos.filter((s) => trabalho.alvo.includes(s.servico)) : e.servicos;
      const assinatura = JSON.stringify(alvo.map((s) => [s.servico, s.estado]));
      if (assinatura !== ultimo) {
        ultimo = assinatura;
        this.emitirTrabalho(raiz, { fase: 'status', servicos: alvo });
      }
      const terminouProcesso = trabalho.processoTerminou !== false;
      if (trabalho.tipo === 'parar') {
        if (terminouProcesso && alvo.every((s) => !pronto(s.estado) && s.estado !== 'iniciando')) return this.concluir(raiz, trabalho, true);
      } else {
        if (alvo.some((s) => s.estado === 'erro')) return this.concluir(raiz, trabalho, false, 'Um ou mais containers falharam.');
        if (terminouProcesso && trabalho.codigoSaida) return this.concluir(raiz, trabalho, false, `docker compose terminou com código ${trabalho.codigoSaida}.`);
        if (terminouProcesso && alvo.length && alvo.every((s) => pronto(s.estado))) return this.concluir(raiz, trabalho, true);
      }
      if (Date.now() > fim) return this.concluir(raiz, trabalho, false, 'Tempo esgotado esperando os containers.');
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  concluir(raiz, trabalho, ok, erro = null) {
    if (this.trabalhos.get(raiz) === trabalho) this.trabalhos.delete(raiz);
    this.emitirTrabalho(raiz, { fase: 'fim', ok, erro, tipoTrabalho: trabalho.tipo, origem: trabalho.origem });
  }

  // Executa `docker compose up -d` ou `stop` com a saída transmitida ao painel.
  async executar(raiz, tipo, servicos = []) {
    if (!arquivoCompose(raiz)) throw new ErroPainel(404, 'Projeto sem docker-compose.yml / compose.yaml');
    if (!(await this.disponivel())) throw new ErroPainel(503, 'Docker indisponível (o daemon está rodando?)');
    const existente = this.trabalhos.get(raiz);
    if (existente?.origem === 'painel') throw new ErroPainel(409, 'Já existe uma operação de containers em andamento neste projeto');
    if (existente) existente.cancelado = true; // substitui uma observação externa
    const nomes = servicos.filter((s) => /^[\w.-]+$/.test(s));
    const args = tipo === 'parar' ? ['compose', 'stop', ...nomes] : ['compose', 'up', '-d', ...nomes];
    const trabalho = { tipo, alvo: nomes, origem: 'painel', inicio: new Date().toISOString(), log: [], processoTerminou: false, codigoSaida: 0 };
    this.trabalhos.set(raiz, trabalho);
    this.emitirTrabalho(raiz, { fase: 'inicio', tipoTrabalho: tipo, origem: 'painel', alvo: nomes });

    const filho = spawn('docker', args, { cwd: raiz, env: { ...process.env, COMPOSE_PROGRESS: 'plain', COMPOSE_ANSI: 'never' } });
    const registrar = (dados) => {
      for (const linha of String(dados).split(/\r?\n/)) {
        const l = linha.trim();
        if (!l) continue;
        trabalho.log.push(l);
        if (trabalho.log.length > 500) trabalho.log.shift();
        this.emitirTrabalho(raiz, { fase: 'log', linha: l });
      }
    };
    filho.stdout.on('data', registrar);
    filho.stderr.on('data', registrar);
    filho.on('error', (e) => registrar(`erro: ${e.message}`));
    filho.on('close', (codigo) => {
      trabalho.processoTerminou = true;
      trabalho.codigoSaida = codigo ?? 0;
    });
    this.acompanhar(raiz, trabalho);
    return { ok: true };
  }

  // Containers do projeto subindo por fora do painel (Claude, terminal…).
  observarExterno(raiz, servico) {
    const atual = this.trabalhos.get(raiz);
    if (atual) {
      if (atual.origem === 'externo' && !atual.alvo.includes(servico)) atual.alvo.push(servico);
      return;
    }
    const trabalho = { tipo: 'subir', alvo: [servico], origem: 'externo', inicio: new Date().toISOString(), log: [], processoTerminou: true };
    this.trabalhos.set(raiz, trabalho);
    this.emitirTrabalho(raiz, { fase: 'inicio', tipoTrabalho: 'subir', origem: 'externo', alvo: trabalho.alvo });
    // Dá um instante para os outros serviços do mesmo `up` aparecerem.
    setTimeout(() => this.acompanhar(raiz, trabalho), 800);
  }

  async iniciarMonitor() {
    if (this.monitor || !(await this.disponivel())) return;
    const filho = spawn('docker', ['events', '--filter', 'type=container', '--format', '{{json .}}']);
    this.monitor = filho;
    let resto = '';
    filho.stdout.on('data', (dados) => {
      resto += dados;
      let i;
      while ((i = resto.indexOf('\n')) >= 0) {
        const linha = resto.slice(0, i);
        resto = resto.slice(i + 1);
        try {
          this.tratarEvento(JSON.parse(linha));
        } catch {
          /* linha inválida */
        }
      }
    });
    filho.on('error', () => {});
    filho.on('close', () => {
      this.monitor = null;
      if (!this.encerrado) setTimeout(() => this.iniciarMonitor(), 30_000);
    });
  }

  tratarEvento(ev) {
    const acao = String(ev.Action ?? ev.status ?? '').split(':')[0];
    if (!ACOES_DE_SUBIDA.has(acao)) return;
    const atributos = ev.Actor?.Attributes ?? {};
    const pasta = atributos['com.docker.compose.project.working_dir'];
    const servico = atributos['com.docker.compose.service'];
    if (!pasta || !servico || atributos['com.docker.compose.oneoff'] === 'True') return;
    if (!this.projetos().some((p) => p.caminho === pasta)) return;
    this.observarExterno(pasta, servico);
  }

  encerrar() {
    this.encerrado = true;
    this.monitor?.kill();
    for (const t of this.trabalhos.values()) t.cancelado = true;
  }
}
