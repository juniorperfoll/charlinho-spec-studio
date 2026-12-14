// Informações de git do projeto. Leitura, exceto `buscarRemoto` (git fetch), que só
// atualiza as referências remotas e nunca mexe na árvore de trabalho.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { ErroPainel } from './editor.js';

const exec = promisify(execFile);
// GIT_OPTIONAL_LOCKS=0: `git status` não regrava o índice (evita laço com o observador de arquivos).
const AMBIENTE = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
const RE_HASH = /^[0-9a-f]{7,40}$/;
const US = '\x1f'; // separa campos
const RS = '\x1e'; // separa registros
const LIMITE_DIFF = 200_000;

async function git(raiz, args, { timeout = 8000, maxBuffer = 8 * 1024 * 1024 } = {}) {
  try {
    const { stdout } = await exec('git', ['-C', raiz, ...args], { timeout, maxBuffer, env: AMBIENTE });
    return stdout.replace(/\s+$/, '');
  } catch {
    return null;
  }
}

export async function lerGit(raiz, branches) {
  const atual = await git(raiz, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (atual === null) return { disponivel: false };
  const principal = (await git(raiz, ['rev-parse', '--verify', '--quiet', 'main'])) !== null ? 'main' : 'master';
  const locais = new Set(((await git(raiz, ['branch', '--format=%(refname:short)'])) ?? '').split('\n').filter(Boolean));
  const mescladas = new Set(
    ((await git(raiz, ['branch', '--merged', principal, '--format=%(refname:short)'])) ?? '').split('\n').filter(Boolean),
  );
  const porBranch = {};
  for (const b of branches.filter(Boolean)) {
    const existe = locais.has(b);
    let ultimoCommit = null;
    if (existe) {
      const linha = await git(raiz, ['log', '-1', '--format=%h%x09%cI%x09%s', b]);
      if (linha) {
        const [hash, data, assunto] = linha.split('\t');
        ultimoCommit = { hash, data, assunto };
      }
    }
    porBranch[b] = { existe, mesclada: existe && b !== principal && mescladas.has(b), ultimoCommit };
  }
  const sujo = ((await git(raiz, ['status', '--porcelain', '--', 'specs'])) ?? '').split('\n').filter(Boolean);
  return { disponivel: true, atual, principal, porBranch, specsNaoCommitadas: sujo };
}

// Remove usuário/senha/token de URLs de remoto antes de mostrar.
export function limparUrlRemoto(url) {
  if (!url) return null;
  return url.replace(/^(\w+:\/\/)[^@/]+@/, '$1');
}

// Endereço web (GitHub, GitLab, Bitbucket…) a partir da URL do remoto.
export function urlWeb(url) {
  const limpa = limparUrlRemoto(url);
  if (!limpa) return null;
  let m = limpa.match(/^git@([^:]+):(.+?)(\.git)?$/);
  if (m) return `https://${m[1]}/${m[2]}`;
  m = limpa.match(/^(?:ssh:\/\/git@|https?:\/\/)([^/]+)\/(.+?)(\.git)?\/?$/);
  return m ? `https://${m[1].replace(/:\d+$/, '')}/${m[2]}` : null;
}

// `git status --porcelain=v2 --branch`
export function lerStatusPorcelana(texto) {
  const r = { branch: null, upstream: null, aFrente: 0, atras: 0, preparados: [], modificados: [], naoRastreados: [], conflitos: [] };
  for (const linha of (texto ?? '').split('\n')) {
    if (linha.startsWith('# branch.head ')) r.branch = linha.slice(14);
    else if (linha.startsWith('# branch.upstream ')) r.upstream = linha.slice(18);
    else if (linha.startsWith('# branch.ab ')) {
      const [, a, b] = linha.match(/\+(\d+) -(\d+)/) ?? [];
      r.aFrente = Number(a ?? 0);
      r.atras = Number(b ?? 0);
    } else if (linha.startsWith('1 ') || linha.startsWith('2 ')) {
      const partes = linha.split(' ');
      const xy = partes[1];
      const caminho = linha.startsWith('2 ') ? partes.slice(9).join(' ').split('\t')[0] : partes.slice(8).join(' ');
      if (xy[0] !== '.') r.preparados.push({ caminho, codigo: xy[0] });
      if (xy[1] !== '.') r.modificados.push({ caminho, codigo: xy[1] });
    } else if (linha.startsWith('u ')) r.conflitos.push({ caminho: linha.split(' ').slice(10).join(' ') });
    else if (linha.startsWith('? ')) r.naoRastreados.push({ caminho: linha.slice(2) });
  }
  return r;
}

// Commits com `--shortstat`: cada registro começa com RS.
export function lerLog(texto) {
  return (texto ?? '')
    .split(RS)
    .filter((b) => b.trim())
    .map((bloco) => {
      const [cabecalho, ...resto] = bloco.split('\n');
      const [hash, curto, autor, data, assunto, refs, pais] = cabecalho.split(US);
      const stat = resto.join(' ');
      const num = (re) => Number(stat.match(re)?.[1] ?? 0);
      return {
        hash,
        curto,
        autor,
        data,
        assunto,
        refs: refs ? refs.split(', ').filter(Boolean) : [],
        pais: pais ? pais.split(' ') : [],
        arquivos: num(/(\d+) files? changed/),
        insercoes: num(/(\d+) insertions?/),
        remocoes: num(/(\d+) deletions?/),
        spec: assunto?.match(/\bspec\s+(\d{3})\b/i)?.[1] ?? null,
      };
    });
}

const FORMATO_LOG = `${RS}%H${US}%h${US}%an${US}%cI${US}%s${US}%D${US}%P`;

export async function lerPainelGit(raiz, { limite = 80, ref = '--all' } = {}) {
  const status = await git(raiz, ['status', '--porcelain=v2', '--branch']);
  if (status === null) return { disponivel: false };
  const refArgs = ref === '--all' ? ['--all'] : [ref];
  const [log, locais, remotas, tags, stash, remoto] = await Promise.all([
    git(raiz, ['log', ...refArgs, '--date-order', `--max-count=${limite}`, `--format=${FORMATO_LOG}`, '--shortstat']),
    git(raiz, ['for-each-ref', '--sort=-committerdate', `--format=%(refname:short)${US}%(upstream:short)${US}%(upstream:track)${US}%(committerdate:iso8601-strict)${US}%(subject)${US}%(objectname:short)${US}%(HEAD)`, 'refs/heads']),
    git(raiz, ['for-each-ref', '--sort=-committerdate', `--format=%(refname:short)${US}%(committerdate:iso8601-strict)${US}%(objectname:short)`, 'refs/remotes']),
    git(raiz, ['for-each-ref', '--sort=-creatordate', '--count=30', `--format=%(refname:short)${US}%(creatordate:iso8601-strict)${US}%(objectname:short)${US}%(subject)`, 'refs/tags']),
    git(raiz, ['stash', 'list', '--format=%gd']),
    git(raiz, ['remote', 'get-url', 'origin']),
  ]);
  const principal = (await git(raiz, ['rev-parse', '--verify', '--quiet', 'main'])) !== null ? 'main' : 'master';
  const mescladas = new Set(((await git(raiz, ['branch', '--merged', principal, '--format=%(refname:short)'])) ?? '').split('\n').filter(Boolean));
  // Commits que ainda não estão em nenhum remoto (nunca enviados por push).
  const temRemoto = Boolean((remotas ?? '').trim());
  const naoPublicados = new Set(
    temRemoto ? ((await git(raiz, ['rev-list', '--all', '--not', '--remotes', '--max-count=1000'])) ?? '').split('\n').filter(Boolean) : [],
  );
  const contarNaoPublicados = async (ref) =>
    temRemoto ? Number((await git(raiz, ['rev-list', '--count', ref, '--not', '--remotes'])) ?? 0) : 0;
  const caminhoFetch = await git(raiz, ['rev-parse', '--git-path', 'FETCH_HEAD']);
  const ultimaBusca = caminhoFetch
    ? await stat(isAbsolute(caminhoFetch) ? caminhoFetch : join(raiz, caminhoFetch)).then((s) => s.mtime.toISOString(), () => null)
    : null;

  return {
    disponivel: true,
    principal,
    status: lerStatusPorcelana(status),
    temRemoto,
    commits: lerLog(log).map((c) => ({ ...c, publicado: temRemoto ? !naoPublicados.has(c.hash) : null })),
    branches: await Promise.all((locais ?? '').split('\n').filter(Boolean).map(async (l) => {
      const [nome, upstream, track, data, assunto, hash, head] = l.split(US);
      return {
        naoPublicados: await contarNaoPublicados(`refs/heads/${nome}`),
        nome,
        upstream: upstream || null,
        aFrente: Number(track?.match(/ahead (\d+)/)?.[1] ?? 0),
        atras: Number(track?.match(/behind (\d+)/)?.[1] ?? 0),
        upstreamSumiu: track === '[gone]',
        data,
        assunto,
        hash,
        atual: head === '*',
        mesclada: nome !== principal && mescladas.has(nome),
      };
    })),
    remotas: (remotas ?? '').split('\n').filter(Boolean).map((l) => {
      const [nome, data, hash] = l.split(US);
      return { nome, data, hash };
    }).filter((r) => !r.nome.endsWith('/HEAD') && r.nome.includes('/')),
    tags: (tags ?? '').split('\n').filter(Boolean).map((l) => {
      const [nome, data, hash, assunto] = l.split(US);
      return { nome, data, hash, assunto };
    }),
    stash: (stash ?? '').split('\n').filter(Boolean).length,
    remoto: remoto ? { url: limparUrlRemoto(remoto), web: urlWeb(remoto) } : null,
    ultimaBusca,
  };
}

export async function lerCommit(raiz, hash) {
  if (!RE_HASH.test(hash)) throw new ErroPainel(400, 'Hash inválido');
  const cab = await git(raiz, ['show', '-s', `--format=%H${US}%an${US}%cI${US}%s${US}%b${US}%D${US}%P`, hash]);
  if (cab === null) throw new ErroPainel(404, 'Commit não encontrado');
  const [completo, autor, data, assunto, corpo, refs, pais] = cab.split(US);
  const stat = await git(raiz, ['show', '--format=', '--numstat', hash]);
  let diff = (await git(raiz, ['show', '--format=', '--patch', '--no-color', '--find-renames', hash], { maxBuffer: 32 * 1024 * 1024 })) ?? '';
  const cortado = diff.length > LIMITE_DIFF;
  if (cortado) diff = diff.slice(0, LIMITE_DIFF);
  return {
    hash: completo,
    autor,
    data,
    assunto,
    corpo: corpo?.trim() ?? '',
    refs: refs ? refs.split(', ').filter(Boolean) : [],
    pais: pais ? pais.split(' ') : [],
    arquivos: (stat ?? '').split('\n').filter(Boolean).map((l) => {
      const [ins, rem, ...caminho] = l.split('\t');
      return { caminho: caminho.join('\t'), insercoes: ins === '-' ? null : Number(ins), remocoes: rem === '-' ? null : Number(rem) };
    }),
    diff,
    diffCortado: cortado,
  };
}

export async function buscarRemoto(raiz) {
  try {
    await exec('git', ['-C', raiz, 'fetch', '--all', '--prune'], { timeout: 60_000, env: AMBIENTE });
    return { ok: true };
  } catch (erro) {
    throw new ErroPainel(502, `git fetch falhou: ${(erro.stderr || erro.message || '').toString().trim().split('\n').pop()}`);
  }
}

// ---------- GitHub (via `gh`, opcional) ----------
const cacheGitHub = new Map();

async function gh(raiz, args) {
  const { stdout } = await exec('gh', args, { cwd: raiz, timeout: 15_000, env: { ...AMBIENTE, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } });
  return JSON.parse(stdout || '[]');
}

function motivoFalha(erro) {
  if (erro.code === 'ENOENT') return 'GitHub CLI (gh) não instalado';
  const texto = (erro.stderr || erro.message || '').toString().trim();
  if (/auth login|not logged/i.test(texto)) return 'gh sem login: rode `gh auth login`';
  if (/no git remotes|not a git repository|none of the git remotes/i.test(texto)) return 'Repositório sem remoto no GitHub';
  if (/HTTP 404/.test(texto)) return 'Não disponível neste repositório (404)';
  if (/Could not resolve to a Repository/i.test(texto)) return 'Repositório não encontrado pela conta do gh (privado ou de outra conta?)';
  return texto.split('\n')[0].slice(0, 200);
}

export async function lerGitHub(raiz, { forcar = false } = {}) {
  const guardado = cacheGitHub.get(raiz);
  if (!forcar && guardado && Date.now() - guardado.em < 60_000) return guardado.dados;
  const [prs, execucoes] = await Promise.allSettled([
    gh(raiz, ['pr', 'list', '--state', 'all', '--limit', '20', '--json', 'number,title,state,isDraft,headRefName,baseRefName,url,updatedAt,author,reviewDecision,statusCheckRollup']),
    gh(raiz, ['run', 'list', '--limit', '15', '--json', 'databaseId,displayTitle,workflowName,status,conclusion,headBranch,event,createdAt,url']),
  ]);
  const dados = {
    prs: prs.status === 'fulfilled'
      ? {
          disponivel: true,
          itens: prs.value.map((p) => ({
            numero: p.number,
            titulo: p.title,
            estado: p.isDraft && p.state === 'OPEN' ? 'DRAFT' : p.state,
            branch: p.headRefName,
            base: p.baseRefName,
            url: p.url,
            atualizado: p.updatedAt,
            autor: p.author?.login ?? null,
            revisao: p.reviewDecision || null,
            checks: resumirChecks(p.statusCheckRollup),
          })),
        }
      : { disponivel: false, motivo: motivoFalha(prs.reason) },
    execucoes: execucoes.status === 'fulfilled'
      ? {
          disponivel: true,
          itens: execucoes.value.map((r) => ({
            id: r.databaseId,
            titulo: r.displayTitle,
            workflow: r.workflowName,
            status: r.status,
            conclusao: r.conclusion || null,
            branch: r.headBranch,
            evento: r.event,
            criada: r.createdAt,
            url: r.url,
          })),
        }
      : { disponivel: false, motivo: motivoFalha(execucoes.reason) },
  };
  cacheGitHub.set(raiz, { em: Date.now(), dados });
  return dados;
}

function resumirChecks(lista) {
  if (!Array.isArray(lista) || lista.length === 0) return null;
  const r = { total: lista.length, sucesso: 0, falha: 0, pendente: 0 };
  for (const c of lista) {
    const estado = (c.conclusion || c.state || c.status || '').toUpperCase();
    if (['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(estado)) r.sucesso++;
    else if (['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(estado)) r.falha++;
    else r.pendente++;
  }
  return r;
}
