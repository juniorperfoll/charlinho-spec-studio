#!/usr/bin/env node
// Gera os prints do README (docs/prints/) a partir de um projeto de demonstração,
// para não expor projetos reais. Uso: npm run prints
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { criarServidor } from '../src/servidor.js';
import { GerenciadorSessoes } from '../src/sessoes.js';
import { RegistroProjetos } from '../src/projetos.js';
import { abrirChrome } from './chrome.mjs';
import { RAIZ } from './servir-midia.mjs';

const SPECS = [
  ['001-cadastro-de-clientes', 'Cadastro de clientes', { plano: true, sessao: true, tarefas: 14, feitas: 14 }],
  ['002-carrinho-de-compras', 'Carrinho de compras', { plano: true, sessao: true, tarefas: 18, feitas: 11 }],
  ['003-pagamento-com-pix', 'Pagamento com Pix', { plano: true, sessao: true, tarefas: 12, feitas: 0 }],
  ['004-cupons-de-desconto', 'Cupons de desconto', { plano: true, sessao: true }],
  ['005-avaliacoes-de-produtos', 'Avaliações de produtos', { sessao: true }],
  ['006-notificacoes-por-email', 'Notificações por e-mail', { duvidas: 2 }],
];
const TAREFAS = [
  'Criar estrutura do módulo', 'Configurar migração da tabela', 'Teste de contrato da API', 'Teste CA-01 cenário principal',
  'Teste CA-02 validação de dados', 'Modelo de domínio', 'Serviço de aplicação', 'Rota POST', 'Rota GET com paginação',
  'Auditoria das escritas', 'Teste de isolamento entre lojas', 'Mensagens de erro', 'Documentação do quickstart',
  'Revisão de acessibilidade', 'Tela de listagem', 'Tela de edição', 'Teste CA-03 conflito de edição', 'Ajustes finais',
];

function specMd(id, titulo, o) {
  return `# Feature Specification: ${titulo}

**Feature Branch**: \`${id}\`

**Created**: 2026-11-${String(10 + Number(id.slice(0, 3))).padStart(2, '0')}

**Status**: ${o.feitas && o.feitas === o.tarefas ? 'Implementada' : 'Draft'}

## User Scenarios & Testing

### User Story 1 - ${titulo} (Priority: P1)

Como cliente da loja, quero ${titulo.toLowerCase()} para comprar com menos atrito.
${o.duvidas ? '\nQuem pode cancelar? [NEEDS CLARIFICATION: só o cliente ou também o atendente?]\nPrazo de envio [NEEDS CLARIFICATION: imediato ou em lote?]\n' : ''}
${o.sessao ? '## Clarifications\n\n### Session 2026-11-20\n\n- Q: Qual o limite por pedido? → A: configurável por loja.\n' : ''}`;
}

function tarefasMd(titulo, total, feitas) {
  const linhas = [`# Tasks: ${titulo}`, ''];
  const fases = [['Phase 1: Setup', 0, 3], ['Phase 2: Foundational', 3, 6], ['Phase 3: User Story 1', 6, total]];
  for (const [nome, de, ate] of fases) {
    linhas.push(`## ${nome}`, '');
    for (let i = de; i < Math.min(ate, total); i++) {
      const marca = i < feitas ? 'X' : ' ';
      const extra = i >= 6 ? ' [US1]' : '';
      linhas.push(`- [${marca}] T${String(i + 1).padStart(3, '0')}${i % 3 === 1 ? ' [P]' : ''}${extra} ${TAREFAS[i % TAREFAS.length]}`);
    }
    linhas.push('');
  }
  return linhas.join('\n');
}

async function criarProjetoDemo() {
  const raiz = await mkdtemp(join(tmpdir(), 'loja-aurora-'));
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Charlinho', GIT_AUTHOR_EMAIL: 'charlinho@example.com', GIT_COMMITTER_NAME: 'Charlinho', GIT_COMMITTER_EMAIL: 'charlinho@example.com' };
  const git = (...args) => execFileSync('git', ['-C', raiz, ...args], { env, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  await mkdir(join(raiz, '.specify', 'memory'), { recursive: true });
  await writeFile(join(raiz, '.specify', 'init-options.json'), JSON.stringify({ ai: 'claude', speckit_version: '0.9.3' }));
  await writeFile(join(raiz, '.specify', 'memory', 'constitution.md'), '# Constituição da Loja Aurora\n\n## I. Testes antes do código\n');
  await writeFile(join(raiz, 'README.md'), '# Loja Aurora\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'Inicializa o Spec Kit');
  for (const [id, titulo, o] of SPECS) {
    const pasta = join(raiz, 'specs', id);
    await mkdir(join(pasta, 'checklists'), { recursive: true });
    await writeFile(join(pasta, 'spec.md'), specMd(id, titulo, o));
    await writeFile(join(pasta, 'checklists', 'requirements.md'), '# Checklist\n\n- [x] Sem detalhes de implementação\n- [x] Requisitos testáveis\n- [ ] Critérios de sucesso mensuráveis\n');
    if (o.plano) {
      await writeFile(join(pasta, 'plan.md'), `# Implementation Plan: ${titulo}\n`);
      await writeFile(join(pasta, 'data-model.md'), `# Data Model: ${titulo}\n`);
    }
    if (o.tarefas) await writeFile(join(pasta, 'tasks.md'), tarefasMd(titulo, o.tarefas, 0));
    git('add', '-A');
    git('commit', '-q', '-m', `spec ${id.slice(0, 3)}: especificação, plano e tarefas de ${titulo.toLowerCase()}`);
  }
  await writeFile(join(raiz, '.specify', 'feature.json'), JSON.stringify({ feature_directory: 'specs/002-carrinho-de-compras' }));
  // Implementações por último: o commit mais recente é o da spec ativa (002).
  for (const [id, titulo, o] of SPECS.filter(([, , o]) => o.feitas)) {
    await writeFile(join(raiz, 'specs', id, 'tasks.md'), tarefasMd(titulo, o.tarefas, o.feitas));
    git('add', '-A');
    git('commit', '-q', '-m', `spec ${id.slice(0, 3)}: implementa ${titulo.toLowerCase()}`);
  }
  git('checkout', '-q', '-b', '002-carrinho-de-compras');
  return raiz;
}

const projeto = await criarProjetoDemo();
const dadosSessoes = await mkdtemp(join(tmpdir(), 'sessoes-'));
const servidor = criarServidor(new RegistroProjetos([{ nome: 'Loja Aurora', caminho: projeto }]), { sessoes: new GerenciadorSessoes({ diretorio: dadosSessoes }) });
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const url = `http://localhost:${servidor.address().port}`;
const pasta = join(RAIZ, 'docs', 'prints');
await mkdir(pasta, { recursive: true });

const chrome = await abrirChrome({ largura: 1440, altura: 900, escala: 1.5 });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const preparar = async (tema, visao, pronto = 'document.querySelectorAll("[data-spec]").length > 0') => {
  await chrome.abrir(`${url}/`);
  await chrome.esperar('document.readyState === "complete"');
  await chrome.avaliar(`localStorage.setItem('splash:${projeto}', 'visto'); localStorage.setItem('tema', '${tema}'); localStorage.setItem('visao', '${visao}'); localStorage.setItem('charlinhoSom', 'desligado'); true`);
  await chrome.abrir(`${url}/`);
  await chrome.esperar(pronto);
  await esperar(2500);
};
const salvar = async (nome) => {
  const arquivo = join(pasta, nome);
  await writeFile(arquivo, await chrome.print());
  console.log(arquivo);
};
try {
  await preparar('escuro', 'quadro');
  await salvar('quadro.png');
  await chrome.avaliar(`document.querySelector('[data-spec="002-carrinho-de-compras"]').click(); true`);
  await esperar(1500);
  await salvar('detalhe.png');
  await preparar('claro', 'git', 'document.querySelector("#conteudo").textContent.includes("implementa carrinho")');
  await salvar('git.png');
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
} finally {
  await chrome.fechar();
  servidor.close();
  await rm(projeto, { recursive: true, force: true });
  await rm(dadosSessoes, { recursive: true, force: true });
  process.exit();
}
