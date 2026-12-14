// Sessões do Claude Code dirigidas pelo painel.
// Cada sessão é um processo `claude -p` em stream-json bidirecional: o painel envia
// mensagens (comandos /speckit-* ou respostas) e responde aos pedidos de permissão e
// às perguntas (AskUserQuestion) que chegam como `control_request` / `can_use_tool`.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ErroPainel } from './editor.js';

export const MODOS_PERMISSAO = ['default', 'acceptEdits', 'plan', 'bypassPermissions'];
const LIMITE_TEXTO = 4000;

const cortar = (t, n = LIMITE_TEXTO) => (t.length > n ? `${t.slice(0, n)}\n… (${t.length - n} caracteres omitidos)` : t);

function textoDoConteudo(conteudo) {
  if (typeof conteudo === 'string') return conteudo;
  if (Array.isArray(conteudo)) return conteudo.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n');
  return '';
}

function resumoFerramenta(nome, entrada = {}) {
  if (entrada.command) return entrada.command;
  if (entrada.file_path) return entrada.file_path;
  if (entrada.pattern) return `${entrada.pattern}${entrada.path ? ` em ${entrada.path}` : ''}`;
  if (entrada.skill) return `${entrada.skill} ${entrada.args ?? ''}`.trim();
  if (entrada.description) return entrada.description;
  if (entrada.url) return entrada.url;
  return cortar(JSON.stringify(entrada), 300);
}

// Converte uma linha de saída do CLI em eventos do painel (ou nenhum).
export function traduzirSaida(msg) {
  switch (msg.type) {
    case 'system':
      if (msg.subtype === 'init') return [{ tipo: 'sistema', texto: `Sessão iniciada · modelo ${msg.model ?? '?'} · modo ${msg.permissionMode ?? '?'}` }];
      if (msg.subtype === 'permission_denied') return [{ tipo: 'sistema', texto: `Negado: ${msg.tool_name}` }];
      return [];
    case 'assistant': {
      const eventos = [];
      for (const c of msg.message?.content ?? []) {
        if (c.type === 'text' && c.text.trim()) eventos.push({ tipo: 'assistente', texto: c.text });
        if (c.type === 'tool_use' && c.name !== 'AskUserQuestion') eventos.push({ tipo: 'ferramenta', idUso: c.id, nome: c.name, resumo: resumoFerramenta(c.name, c.input) });
      }
      return eventos;
    }
    case 'user': {
      const conteudo = msg.message?.content;
      if (!Array.isArray(conteudo)) return [];
      return conteudo
        .filter((c) => c.type === 'tool_result')
        .map((c) => ({ tipo: 'resultado', idUso: c.tool_use_id, erro: Boolean(c.is_error), texto: cortar(textoDoConteudo(c.content)) }));
    }
    case 'result':
      return [{
        tipo: 'fim',
        erro: Boolean(msg.is_error),
        subtipo: msg.subtype,
        custo: msg.total_cost_usd ?? null,
        duracaoMs: msg.duration_ms ?? null,
        texto: msg.is_error ? textoDoConteudo(msg.result ?? msg.errors?.join('\n') ?? '') : null,
      }];
    default:
      return [];
  }
}

class Sessao {
  constructor(gerenciador, meta) {
    this.g = gerenciador;
    this.meta = meta;
    this.eventos = [];
    this.pendentes = new Map(); // request_id -> pedido original
    this.processo = null;
    this.estado = 'encerrada'; // ocupada | aguardando | ociosa | encerrada
  }

  resumo() {
    return { ...this.meta, estado: this.estado, pendentes: this.pendentes.size, totalEventos: this.eventos.length };
  }

  async registrar(evento) {
    const completo = { n: this.eventos.length + 1, em: new Date().toISOString(), ...evento };
    this.eventos.push(completo);
    await appendFile(this.g.arquivoEventos(this.meta.id), `${JSON.stringify(completo)}\n`).catch(() => {});
    this.g.emitir({ tipo: 'sessao', sessao: this.resumo(), evento: completo });
  }

  mudarEstado(estado) {
    this.estado = estado;
    this.g.emitir({ tipo: 'sessao', sessao: this.resumo() });
  }

  iniciarProcesso() {
    const args = [
      '-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      '--permission-prompt-tool', 'stdio',
      '--permission-mode', this.meta.modoPermissao,
    ];
    if (this.meta.claudeSessionId) args.push('--resume', this.meta.claudeSessionId);
    const filho = spawn(this.g.binario, args, { cwd: this.meta.caminho, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    this.processo = filho;
    this.processoAnunciado = false;
    this.enviarBruto({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'initialize' } });

    let resto = '';
    filho.stdout.on('data', (dados) => {
      resto += dados;
      let i;
      while ((i = resto.indexOf('\n')) >= 0) {
        const linha = resto.slice(0, i).trim();
        resto = resto.slice(i + 1);
        if (!linha) continue;
        try {
          this.tratarSaida(JSON.parse(linha));
        } catch {
          /* linha não JSON: ignora */
        }
      }
    });
    let erroPadrao = '';
    filho.stderr.on('data', (d) => (erroPadrao = cortar(erroPadrao + d, 2000)));
    filho.on('error', (e) => this.registrar({ tipo: 'erro', texto: `Falha ao iniciar ${this.g.binario}: ${e.message}` }));
    filho.on('exit', (codigo) => {
      if (this.processo !== filho) return;
      this.processo = null;
      for (const id of this.pendentes.keys()) this.registrar({ tipo: 'resolvido', idPedido: id, decisao: 'cancelado' });
      this.pendentes.clear();
      if (codigo && erroPadrao.trim()) this.registrar({ tipo: 'erro', texto: erroPadrao.trim() });
      this.registrar({ tipo: 'sistema', texto: `Processo encerrado (código ${codigo ?? '—'})` });
      this.mudarEstado('encerrada');
    });
  }

  enviarBruto(objeto) {
    this.processo?.stdin.write(`${JSON.stringify(objeto)}\n`);
  }

  tratarSaida(msg) {
    if (msg.session_id && msg.session_id !== this.meta.claudeSessionId) {
      this.meta.claudeSessionId = msg.session_id;
      this.g.salvarMeta(this);
    }
    if (msg.type === 'control_request' && msg.request?.subtype === 'can_use_tool') {
      const r = msg.request;
      this.pendentes.set(msg.request_id, r);
      if (r.tool_name === 'AskUserQuestion') {
        this.registrar({ tipo: 'pergunta', idPedido: msg.request_id, perguntas: r.input?.questions ?? [] });
      } else {
        this.registrar({
          tipo: 'permissao',
          idPedido: msg.request_id,
          ferramenta: r.tool_name,
          descricao: r.description ?? null,
          resumo: resumoFerramenta(r.tool_name, r.input),
          motivo: r.decision_reason ?? null,
          podeLembrar: Array.isArray(r.permission_suggestions) && r.permission_suggestions.length > 0,
        });
      }
      this.mudarEstado('aguardando');
      return;
    }
    if (msg.type === 'control_cancel_request') {
      if (this.pendentes.delete(msg.request_id)) this.registrar({ tipo: 'resolvido', idPedido: msg.request_id, decisao: 'cancelado' });
      return;
    }
    if (msg.type === 'system' && msg.subtype === 'init') {
      if (this.processoAnunciado) return; // o CLI repete o init a cada turno
      this.processoAnunciado = true;
    }
    for (const evento of traduzirSaida(msg)) this.registrar(evento);
    if (msg.type === 'result') this.mudarEstado(this.pendentes.size ? 'aguardando' : 'ociosa');
  }

  async enviarMensagem(texto) {
    if (!texto.trim()) throw new ErroPainel(400, 'Mensagem vazia');
    if (!this.processo) this.iniciarProcesso();
    this.estado = 'ocupada';
    this.enviarBruto({ type: 'user', message: { role: 'user', content: texto } });
    await this.registrar({ tipo: 'usuario', texto });
  }

  async responder(idPedido, { permitir, lembrar, respostas, motivo }) {
    const pedido = this.pendentes.get(idPedido);
    if (!pedido) throw new ErroPainel(409, 'Pedido já respondido ou expirado');
    let resposta;
    if (pedido.tool_name === 'AskUserQuestion' && permitir) {
      resposta = { behavior: 'allow', updatedInput: { ...pedido.input, answers: respostas ?? {} } };
    } else if (permitir) {
      resposta = { behavior: 'allow', updatedInput: pedido.input };
      if (lembrar && pedido.permission_suggestions) resposta.updatedPermissions = pedido.permission_suggestions;
    } else {
      resposta = { behavior: 'deny', message: motivo?.trim() || 'Negado pelo usuário no painel.' };
    }
    this.pendentes.delete(idPedido);
    // Estado muda antes de qualquer await: a resposta do CLI pode chegar logo em seguida.
    this.estado = this.pendentes.size ? 'aguardando' : 'ocupada';
    this.enviarBruto({ type: 'control_response', response: { subtype: 'success', request_id: idPedido, response: resposta } });
    await this.registrar({
      tipo: 'resolvido',
      idPedido,
      decisao: pedido.tool_name === 'AskUserQuestion' ? (permitir ? 'respondido' : 'recusado') : permitir ? (lembrar ? 'permitido sempre' : 'permitido') : 'negado',
      respostas: pedido.tool_name === 'AskUserQuestion' && permitir ? respostas : undefined,
    });
  }

  interromper() {
    if (!this.processo) throw new ErroPainel(409, 'Sessão não está em execução');
    this.enviarBruto({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } });
    this.registrar({ tipo: 'sistema', texto: 'Interrupção solicitada' });
  }

  encerrar() {
    this.processo?.stdin.end();
    this.processo?.kill('SIGTERM');
  }
}

export class GerenciadorSessoes {
  constructor({ diretorio, binario = process.env.CLAUDE_BIN ?? 'claude', emitir = () => {} }) {
    this.diretorio = diretorio;
    this.binario = binario;
    this.emitir = emitir;
    this.sessoes = new Map();
  }

  arquivoEventos(id) {
    return join(this.diretorio, `${id}.jsonl`);
  }

  async carregar() {
    await mkdir(this.diretorio, { recursive: true });
    for (const nome of await readdir(this.diretorio)) {
      if (!nome.endsWith('.json')) continue;
      try {
        const meta = JSON.parse(await readFile(join(this.diretorio, nome), 'utf8'));
        const sessao = new Sessao(this, meta);
        const arq = this.arquivoEventos(meta.id);
        if (existsSync(arq)) {
          sessao.eventos = (await readFile(arq, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
        }
        // Pedidos que ficaram sem resposta morreram com o processo anterior.
        const abertos = new Set();
        for (const e of sessao.eventos) {
          if (e.tipo === 'permissao' || e.tipo === 'pergunta') abertos.add(e.idPedido);
          if (e.tipo === 'resolvido') abertos.delete(e.idPedido);
        }
        for (const id of abertos) sessao.eventos.push({ n: sessao.eventos.length + 1, tipo: 'resolvido', idPedido: id, decisao: 'cancelado' });
        this.sessoes.set(meta.id, sessao);
      } catch {
        /* arquivo corrompido: ignora */
      }
    }
  }

  // O índice do projeto depende da configuração atual: reassocia pelo caminho e
  // oculta sessões de projetos que não estão mais configurados.
  associarProjetos(projetos) {
    for (const s of this.sessoes.values()) {
      s.meta.projeto = projetos.findIndex((p) => p.caminho === s.meta.caminho); // -1 = projeto fora da lista
    }
  }

  encerrarDoProjeto(caminho) {
    for (const s of this.sessoes.values()) if (s.meta.caminho === caminho) s.encerrar();
  }

  async salvarMeta(sessao) {
    await writeFile(join(this.diretorio, `${sessao.meta.id}.json`), JSON.stringify(sessao.meta, null, 2)).catch(() => {});
  }

  listar(indiceProjeto) {
    return [...this.sessoes.values()]
      .filter((s) => (indiceProjeto === undefined ? s.meta.projeto >= 0 : s.meta.projeto === indiceProjeto))
      .map((s) => s.resumo())
      .sort((a, b) => b.criada.localeCompare(a.criada));
  }

  obter(id) {
    const s = this.sessoes.get(id);
    if (!s) throw new ErroPainel(404, 'Sessão não encontrada');
    return s;
  }

  async criar({ projeto, caminho, spec, modoPermissao, texto }) {
    if (!MODOS_PERMISSAO.includes(modoPermissao)) throw new ErroPainel(400, `Modo de permissão inválido: ${modoPermissao}`);
    const meta = {
      id: randomUUID(),
      projeto,
      caminho,
      spec: spec ?? null,
      modoPermissao,
      titulo: texto.trim().split('\n')[0].slice(0, 80),
      criada: new Date().toISOString(),
      claudeSessionId: null,
    };
    const sessao = new Sessao(this, meta);
    this.sessoes.set(meta.id, sessao);
    await this.salvarMeta(sessao);
    await sessao.enviarMensagem(texto);
    return sessao;
  }

  encerrarTodas() {
    for (const s of this.sessoes.values()) s.encerrar();
  }
}
