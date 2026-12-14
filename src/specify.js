// Inicialização do Spec Kit (`specify init`) a partir do painel.
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { ErroPainel } from './editor.js';
import { normalizarCaminho } from './projetos.js';

const exec = promisify(execFile);
const RE_ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g;
// Integrações mais comuns primeiro; a lista completa vem do `specify integration list`.
export const INTEGRACOES = ['claude', 'copilot', 'cursor-agent', 'gemini', 'codex', 'windsurf', 'opencode', 'qwen', 'kiro-cli', 'amp', 'roo', 'generic'];
const RE_NOME_PASTA = /^[\w][\w.-]{0,79}$/;
const AMBIENTE = { ...process.env, NO_COLOR: '1', TERM: 'dumb', COLUMNS: '120', PYTHONIOENCODING: 'utf-8' };

export class Specify {
  constructor({ emitir, binario = process.env.SPECIFY_BIN ?? 'specify' }) {
    this.emitir = emitir;
    this.binario = binario;
    this.execucoes = new Map(); // id -> { caminho, log, fim }
    this.cache = null;
  }

  // Onde está o CLI: `specify` instalado, ou `uvx` (baixa do GitHub na hora).
  async verificar() {
    if (this.cache && Date.now() - this.cache.em < 60_000) return this.cache.dados;
    let dados;
    try {
      const { stdout } = await exec(this.binario, ['--version'], { timeout: 15_000, env: AMBIENTE });
      dados = { disponivel: true, via: 'specify', versao: stdout.replace(RE_ANSI, '').trim().replace(/^specify\s*/i, ''), integracoes: INTEGRACOES };
    } catch {
      try {
        await exec('uvx', ['--version'], { timeout: 10_000 });
        dados = { disponivel: true, via: 'uvx', versao: 'última do GitHub (via uvx)', integracoes: INTEGRACOES };
      } catch {
        dados = {
          disponivel: false,
          motivo: 'specify não encontrado. Instale com: uv tool install specify-cli --from git+https://github.com/github/spec-kit.git',
          integracoes: INTEGRACOES,
        };
      }
    }
    this.cache = { em: Date.now(), dados };
    return dados;
  }

  // Situação da pasta antes de inicializar (para avisos na tela).
  async inspecionar(caminhoTexto, { modo = 'existente', nome = '' } = {}) {
    const base = normalizarCaminho(caminhoTexto);
    const alvo = modo === 'nova' ? join(base, nome) : base;
    if (modo === 'nova') {
      if (!RE_NOME_PASTA.test(nome)) throw new ErroPainel(400, 'Nome da nova pasta inválido (use letras, números, ponto, hífen e sublinhado)');
      if (!existsSync(base)) throw new ErroPainel(404, `Pasta-mãe não encontrada: ${base}`);
      return { alvo, existe: existsSync(alvo), vazia: true, temSpecKit: false, temGit: false, alteracoesGit: 0, arquivos: 0 };
    }
    let info;
    try {
      info = await stat(alvo);
    } catch {
      throw new ErroPainel(404, `Pasta não encontrada: ${alvo}`);
    }
    if (!info.isDirectory()) throw new ErroPainel(400, 'O caminho precisa ser uma pasta');
    const entradas = (await readdir(alvo)).filter((n) => n !== '.DS_Store');
    const temGit = existsSync(join(alvo, '.git'));
    let alteracoesGit = 0;
    if (temGit) {
      const r = await exec('git', ['-C', alvo, 'status', '--porcelain'], { timeout: 8000, env: { ...AMBIENTE, GIT_OPTIONAL_LOCKS: '0' } }).catch(() => ({ stdout: '' }));
      alteracoesGit = r.stdout.split('\n').filter(Boolean).length;
    }
    return {
      alvo,
      existe: true,
      vazia: entradas.length === 0,
      arquivos: entradas.length,
      temSpecKit: existsSync(join(alvo, '.specify')),
      temGit,
      alteracoesGit,
      temClaudeMd: existsSync(join(alvo, 'CLAUDE.md')),
    };
  }

  async inicializar(opcoes, { aoConcluir } = {}) {
    const cli = await this.verificar();
    if (!cli.disponivel) throw new ErroPainel(503, cli.motivo);
    const modo = opcoes.modo === 'nova' ? 'nova' : 'existente';
    const integracao = String(opcoes.integracao ?? 'claude');
    if (!/^[a-z][a-z0-9-]*$/.test(integracao)) throw new ErroPainel(400, 'Integração inválida');
    const script = opcoes.script === 'ps' ? 'ps' : 'sh';
    const numeracao = opcoes.numeracao === 'timestamp' ? 'timestamp' : 'sequential';
    const situacao = await this.inspecionar(opcoes.caminho, { modo, nome: String(opcoes.nome ?? '') });
    if (situacao.temSpecKit) throw new ErroPainel(409, 'Esta pasta já tem Spec Kit (.specify/). Use “Adicionar” em vez de inicializar.');
    if (modo === 'nova' && situacao.existe) throw new ErroPainel(409, `Já existe uma pasta chamada ${basename(situacao.alvo)} aí`);
    if (modo === 'existente' && !situacao.vazia && !opcoes.forcar) {
      throw new ErroPainel(428, 'A pasta não está vazia: confirme para o specify mesclar os arquivos do Spec Kit com os existentes.');
    }
    for (const e of this.execucoes.values()) {
      if (!e.fim && e.caminho === situacao.alvo) throw new ErroPainel(409, 'Já há uma inicialização em andamento nesta pasta');
    }

    const args = [];
    if (cli.via === 'uvx') args.push('--from', 'git+https://github.com/github/spec-kit.git', 'specify');
    args.push('init');
    if (modo === 'nova') args.push(basename(situacao.alvo));
    else args.push('--here', '--force');
    args.push('--integration', integracao, '--script', script, '--branch-numbering', numeracao);
    if (opcoes.git === false) args.push('--no-git');
    if (opcoes.ignorarFerramentas) args.push('--ignore-agent-tools');
    const cwd = modo === 'nova' ? dirname(situacao.alvo) : situacao.alvo;
    if (modo === 'nova') await mkdir(cwd, { recursive: true });

    const id = randomUUID();
    const execucao = { id, caminho: situacao.alvo, log: [], fim: null };
    this.execucoes.set(id, execucao);
    const comando = `${cli.via === 'uvx' ? 'uvx' : 'specify'} ${args.join(' ')}`;
    const emitir = (dados) => this.emitir({ tipo: 'specify', id, caminho: situacao.alvo, ...dados });
    const registrar = (texto) => {
      for (const bruta of String(texto).replace(RE_ANSI, '').split(/\r?\n|\r/)) {
        const linha = bruta.replace(/\s+$/, '');
        if (!linha.trim()) continue;
        execucao.log.push(linha);
        if (execucao.log.length > 800) execucao.log.shift();
        emitir({ fase: 'log', linha });
      }
    };
    emitir({ fase: 'inicio', comando });
    registrar(`$ ${comando}`);

    const filho = spawn(cli.via === 'uvx' ? 'uvx' : this.binario, args, { cwd, env: AMBIENTE, stdio: ['ignore', 'pipe', 'pipe'] });
    filho.stdout.on('data', registrar);
    filho.stderr.on('data', registrar);
    const terminar = async (ok, erro) => {
      if (execucao.fim) return;
      const criado = existsSync(join(situacao.alvo, '.specify'));
      let projeto = null;
      if (ok && criado && opcoes.adicionar !== false && aoConcluir) {
        try {
          projeto = await aoConcluir(situacao.alvo);
        } catch (e) {
          registrar(`(não foi possível adicionar ao painel: ${e.message})`);
        }
      }
      execucao.fim = { ok: ok && criado, erro: ok && !criado ? 'specify terminou, mas .specify/ não foi criada' : erro };
      emitir({ fase: 'fim', ...execucao.fim, projeto });
    };
    filho.on('error', (e) => terminar(false, `Falha ao executar: ${e.message}`));
    filho.on('close', (codigo) => terminar(codigo === 0, codigo === 0 ? null : `specify terminou com código ${codigo}`));
    const limite = setTimeout(() => {
      filho.kill('SIGTERM');
      terminar(false, 'Tempo esgotado (5 min)');
    }, 300_000);
    filho.on('close', () => clearTimeout(limite));
    return { id, alvo: situacao.alvo, comando };
  }

  obter(id) {
    const e = this.execucoes.get(id);
    if (!e) throw new ErroPainel(404, 'Execução não encontrada');
    return e;
  }
}
