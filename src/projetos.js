// Registro dos projetos acompanhados pelo painel, editável pela interface.
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { ErroPainel } from './editor.js';

const LIMITE_DESCOBERTA = 300;

export function normalizarCaminho(texto) {
  const bruto = String(texto ?? '').trim();
  if (!bruto) throw new ErroPainel(400, 'Informe o caminho da pasta do projeto');
  return resolve(bruto.replace(/^~(?=$|\/)/, homedir()));
}

export function descreverPasta(caminho) {
  return {
    temSpecKit: existsSync(join(caminho, '.specify')),
    temSpecs: existsSync(join(caminho, 'specs')),
    temGit: existsSync(join(caminho, '.git')),
  };
}

export class RegistroProjetos {
  // arquivo: onde persistir (null = só em memória, usado nos testes).
  constructor(lista = [], { arquivo = null } = {}) {
    this.lista = lista.map((p) => ({ nome: p.nome ?? basename(p.caminho), caminho: resolve(p.caminho) }));
    this.arquivo = arquivo;
    this.aoMudar = () => {};
  }

  static async carregar({ argumentos = [], arquivo }) {
    let lista = argumentos.map((caminho) => ({ caminho: normalizarCaminho(caminho) }));
    if (lista.length === 0 && arquivo && existsSync(arquivo)) {
      lista = JSON.parse(await readFile(arquivo, 'utf8')).map((p) => ({ nome: p.nome, caminho: resolve(dirname(arquivo), p.caminho) }));
    }
    return new RegistroProjetos(lista, { arquivo });
  }

  obter(indice) {
    const p = this.lista[Number(indice)];
    if (!p) throw new ErroPainel(404, 'Projeto não encontrado');
    return p;
  }

  resumo() {
    return this.lista.map((p, indice) => ({ indice, nome: p.nome, caminho: p.caminho, ...descreverPasta(p.caminho) }));
  }

  async salvar() {
    if (this.arquivo) await writeFile(this.arquivo, `${JSON.stringify(this.lista, null, 2)}\n`);
    this.aoMudar();
  }

  async adicionar({ caminho, nome }) {
    const absoluto = normalizarCaminho(caminho);
    let info;
    try {
      info = await stat(absoluto);
    } catch {
      throw new ErroPainel(404, `Pasta não encontrada: ${absoluto}`);
    }
    if (!info.isDirectory()) throw new ErroPainel(400, 'O caminho precisa ser uma pasta');
    if (this.lista.some((p) => p.caminho === absoluto)) throw new ErroPainel(409, 'Projeto já adicionado');
    const pasta = descreverPasta(absoluto);
    if (!pasta.temSpecKit && !pasta.temSpecs) {
      throw new ErroPainel(422, 'A pasta não tem .specify/ nem specs/. Rode `specify init` nela antes de adicionar.');
    }
    const projeto = { nome: String(nome ?? '').trim() || basename(absoluto), caminho: absoluto };
    this.lista.push(projeto);
    await this.salvar();
    return { indice: this.lista.length - 1, ...projeto };
  }

  async renomear(indice, nome) {
    const p = this.obter(indice);
    const novo = String(nome ?? '').trim();
    if (!novo) throw new ErroPainel(400, 'Informe o nome');
    p.nome = novo.slice(0, 80);
    await this.salvar();
  }

  async remover(indice) {
    const p = this.obter(indice);
    this.lista.splice(Number(indice), 1);
    await this.salvar();
    return p;
  }

  async mover(indice, direcao) {
    const i = Number(indice);
    this.obter(i);
    const j = i + (direcao < 0 ? -1 : 1);
    if (j < 0 || j >= this.lista.length) return;
    [this.lista[i], this.lista[j]] = [this.lista[j], this.lista[i]];
    await this.salvar();
  }

  // Pastas sugeridas para procurar: as que contêm os projetos atuais e ~/Projetos.
  basesSugeridas() {
    const bases = new Set(this.lista.map((p) => dirname(p.caminho)));
    for (const nome of ['Projetos', 'projetos', 'Projects', 'dev', 'src', 'code']) {
      const c = join(homedir(), nome);
      if (existsSync(c)) bases.add(c);
    }
    return [...bases];
  }

  // Lista subpastas (um nível) de `base` que parecem projetos Spec Kit.
  async descobrir(base) {
    const raiz = normalizarCaminho(base);
    let entradas;
    try {
      entradas = await readdir(raiz, { withFileTypes: true });
    } catch {
      throw new ErroPainel(404, `Não consegui ler a pasta: ${raiz}`);
    }
    const candidatos = [raiz, ...entradas.filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => join(raiz, e.name))];
    const achados = [];
    for (const caminho of candidatos.slice(0, LIMITE_DESCOBERTA)) {
      const pasta = descreverPasta(caminho);
      // Repositórios git sem Spec Kit também aparecem, para inicializar pelo painel.
      if (!pasta.temSpecKit && !pasta.temSpecs && !pasta.temGit) continue;
      const dirSpecs = join(caminho, 'specs');
      const totalSpecs = pasta.temSpecs ? (await readdir(dirSpecs, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).length : 0;
      achados.push({ caminho, nome: basename(caminho), ...pasta, totalSpecs, podeInicializar: !pasta.temSpecKit && !pasta.temSpecs, jaAdicionado: this.lista.some((p) => p.caminho === caminho) });
    }
    return { base: raiz, projetos: achados };
  }
}
