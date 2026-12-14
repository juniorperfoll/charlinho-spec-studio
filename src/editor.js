// Alterações nos arquivos da spec. Cada função reescreve uma única linha.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const STATUS_PERMITIDOS = ['Draft', 'Em clarificação', 'Planejada', 'Em implementação', 'Implementada', 'Pausada', 'Cancelada'];

export function alternarTarefaTexto(texto, idTarefa, feita) {
  const re = new RegExp(`^(\\s*- \\[)( |x|X)(\\] ${idTarefa}\\b)`, 'm');
  if (!re.test(texto)) throw new ErroPainel(404, `Tarefa ${idTarefa} não encontrada em tasks.md`);
  return texto.replace(re, `$1${feita ? 'X' : ' '}$3`);
}

export function definirStatusTexto(texto, status) {
  if (!STATUS_PERMITIDOS.includes(status)) throw new ErroPainel(400, `Status inválido: ${status}`);
  const re = /^(\*\*Status\*\*:\s*).*$/m;
  if (re.test(texto)) return texto.replace(re, `$1${status}`);
  // Sem linha de status: insere após o título.
  return texto.replace(/^(#\s+.+\n)/m, `$1\n**Status**: ${status}\n`);
}

export async function alternarTarefa(raiz, spec, idTarefa, feita) {
  const caminho = join(raiz, 'specs', spec, 'tasks.md');
  const texto = await readFile(caminho, 'utf8');
  await writeFile(caminho, alternarTarefaTexto(texto, idTarefa, feita));
}

export async function definirStatus(raiz, spec, status) {
  const caminho = join(raiz, 'specs', spec, 'spec.md');
  const texto = await readFile(caminho, 'utf8');
  await writeFile(caminho, definirStatusTexto(texto, status));
}

export class ErroPainel extends Error {
  constructor(codigoHttp, mensagem) {
    super(mensagem);
    this.codigoHttp = codigoHttp;
  }
}
