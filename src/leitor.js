// Lê um projeto Spec Kit e descreve cada spec em `specs/NNN-nome/`.
import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const FASES = [
  { id: 'especificada', nome: 'Especificada', proximo: '/speckit-clarify ou /speckit-plan' },
  { id: 'clarificada', nome: 'Clarificada', proximo: '/speckit-plan' },
  { id: 'planejada', nome: 'Planejada', proximo: '/speckit-tasks' },
  { id: 'tarefas', nome: 'Tarefas geradas', proximo: '/speckit-analyze e /speckit-implement' },
  { id: 'implementando', nome: 'Em implementação', proximo: '/speckit-implement' },
  { id: 'implementada', nome: 'Implementada', proximo: null },
];

export const ARTEFATOS = ['spec.md', 'plan.md', 'research.md', 'data-model.md', 'quickstart.md', 'tasks.md'];

const RE_TAREFA = /^(\s*)- \[( |x|X)\] (T\d+)\b(.*)$/;
const RE_ITEM = /^\s*- \[( |x|X)\] /;

export function lerTarefas(texto) {
  const tarefas = [];
  let fase = null;
  texto.split('\n').forEach((linha, indice) => {
    const titulo = linha.match(/^##\s+(.+)$/);
    if (titulo) fase = titulo[1].trim();
    const m = linha.match(RE_TAREFA);
    if (!m) return;
    const resto = m[4].trim();
    const paralela = /^\[P\]/.test(resto);
    const historia = resto.match(/\[(US\d+)\]/)?.[1] ?? null;
    const descricao = resto.replace(/^(\[(P|US\d+)\]\s*)+/, '');
    tarefas.push({ id: m[3], feita: m[2] !== ' ', paralela, historia, fase, descricao, linha: indice + 1 });
  });
  return tarefas;
}

export function contarItens(texto) {
  let total = 0;
  let feitos = 0;
  for (const linha of texto.split('\n')) {
    const m = linha.match(RE_ITEM);
    if (!m) continue;
    total++;
    if (m[1] !== ' ') feitos++;
  }
  return { total, feitos };
}

export function lerCabecalhoSpec(texto) {
  const campo = (nome) => texto.match(new RegExp(`\\*\\*${nome}\\*\\*:\\s*(.+)`))?.[1].trim().replace(/^`|`$/g, '') ?? null;
  return {
    titulo: texto.match(/^#\s+(?:Feature Specification:\s*)?(.+)$/m)?.[1].trim() ?? null,
    branch: campo('Feature Branch'),
    criada: campo('Created'),
    status: campo('Status'),
    entrada: campo('Input'),
    sessoesClarificacao: (texto.match(/^### Session /gm) ?? []).length,
    pendenciasClarificacao: (texto.match(/\[NEEDS CLARIFICATION/g) ?? []).length,
  };
}

export function derivarFase({ cabecalho, artefatos, tarefas }) {
  const status = (cabecalho.status ?? '').toLowerCase();
  const total = tarefas.length;
  const feitas = tarefas.filter((t) => t.feita).length;
  if (/implementad|conclu|done|complete/.test(status) || (total > 0 && feitas === total)) return 'implementada';
  if (total > 0 && feitas > 0) return 'implementando';
  if (artefatos['tasks.md']) return 'tarefas';
  if (artefatos['plan.md']) return 'planejada';
  if (cabecalho.sessoesClarificacao > 0) return 'clarificada';
  return 'especificada';
}

async function lerSeExiste(caminho) {
  try {
    return await readFile(caminho, 'utf8');
  } catch {
    return null;
  }
}

async function listarMd(dir) {
  if (!existsSync(dir)) return [];
  const nomes = await readdir(dir);
  return nomes.filter((n) => n.endsWith('.md')).sort();
}

export async function lerSpec(raizProjeto, nomeDir) {
  const dir = join(raizProjeto, 'specs', nomeDir);
  const textoSpec = (await lerSeExiste(join(dir, 'spec.md'))) ?? '';
  const cabecalho = lerCabecalhoSpec(textoSpec);

  const artefatos = {};
  for (const nome of ARTEFATOS) artefatos[nome] = existsSync(join(dir, nome));

  const contratos = await listarMd(join(dir, 'contracts'));
  const checklists = [];
  for (const nome of await listarMd(join(dir, 'checklists'))) {
    const texto = await readFile(join(dir, 'checklists', nome), 'utf8');
    checklists.push({ nome, ...contarItens(texto) });
  }

  const textoTarefas = await lerSeExiste(join(dir, 'tasks.md'));
  const tarefas = textoTarefas ? lerTarefas(textoTarefas) : [];

  let atualizada = null;
  for (const nome of await readdir(dir)) {
    const s = await stat(join(dir, nome));
    if (!atualizada || s.mtimeMs > atualizada) atualizada = s.mtimeMs;
  }

  const numero = nomeDir.match(/^(\d+)/)?.[1] ?? null;
  const fase = derivarFase({ cabecalho, artefatos, tarefas });
  return {
    id: nomeDir,
    numero,
    ...cabecalho,
    fase,
    proximoPasso: FASES.find((f) => f.id === fase).proximo,
    artefatos,
    contratos,
    checklists,
    tarefas,
    progresso: { total: tarefas.length, feitas: tarefas.filter((t) => t.feita).length },
    atualizada: atualizada ? new Date(atualizada).toISOString() : null,
  };
}

export async function lerProjeto(raizProjeto) {
  const dirSpecs = join(raizProjeto, 'specs');
  const nomes = existsSync(dirSpecs)
    ? (await readdir(dirSpecs, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    : [];
  const specs = await Promise.all(nomes.map((n) => lerSpec(raizProjeto, n)));

  const feature = await lerSeExiste(join(raizProjeto, '.specify', 'feature.json'));
  let specAtiva = null;
  try {
    specAtiva = feature ? JSON.parse(feature).feature_directory?.split('/').pop() ?? null : null;
  } catch {
    /* feature.json inválido: ignora */
  }
  const opcoes = await lerSeExiste(join(raizProjeto, '.specify', 'init-options.json'));
  let versaoSpecKit = null;
  try {
    versaoSpecKit = opcoes ? JSON.parse(opcoes).speckit_version ?? null : null;
  } catch {
    /* idem */
  }
  return { specs, specAtiva, versaoSpecKit, temConstituicao: existsSync(join(raizProjeto, '.specify', 'memory', 'constitution.md')) };
}
