import { iniciarSessoes, tratarMensagem, abrirLancador, abrirConsole, sessoesDaSpec, htmlItemSessao, ligarItensSessao, sessoesPendentes, recarregarSessoes } from './sessoes.js';
import { criarCharlinho } from './charlinho.js';
import { Sons } from './sons.js';
import { mostrarSplash, jaViu } from './splash.js';
import { iniciarDocker, carregarDocker, tratarEventoDocker } from './docker.js';
import { iniciarGit, carregarGit, aoMostrarGit, aoTrocarProjeto, redesenharGit, htmlCommitsDaSpec, ligarCommits } from './git.js';
import { iniciarProjetos, abrirProjetos, aoMudarProjetos, tratarEventoSpecify } from './projetos.js';

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const estado = { meta: null, projetos: [], indice: 0, dados: null, visao: 'quadro', specAberta: null, soPendentes: false, previa: null };
let charlinho = null;
const sons = new Sons();

// Falas do Charlinho por fase. {feitas}, {total} e {pct} vêm do progresso da spec em foco.
const FALAS = {
  especificada: 'Farejei uma ideia nova! Bora clarificar as dúvidas ou já traçar o plano?',
  clarificada: 'Dúvidas respondidas, orelhas em pé. Hora de montar o plano!',
  planejada: 'Plano desenhado na pata! Agora eu quebro tudo em tarefas.',
  tarefas: 'Lista de tarefas pronta e conferida. Vamos implementar?',
  implementando: 'Cavando código a todo vapor… {feitas} de {total} tarefas ({pct}%)!',
  implementada: 'Spec entregue! Acho que mereço um ossinho.',
  aguardando: 'Au! Au! O Claude está esperando uma resposta sua.',
  dormindo: 'Nenhuma spec por aqui… zzz. Me acorda com “+ Nova spec”.',
};
const ARTEFATOS = ['spec.md', 'plan.md', 'research.md', 'data-model.md', 'quickstart.md', 'tasks.md'];

async function api(caminho, opcoes = {}) {
  const r = await fetch(caminho, opcoes);
  const corpo = await r.json();
  if (!r.ok) throw new Error(corpo.erro ?? `HTTP ${r.status}`);
  return corpo;
}
const postar = (caminho, corpo) => api(caminho, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });

function avisar(texto) {
  const el = $('#aviso');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => (el.hidden = true), 2500);
}

async function iniciar() {
  [estado.meta, estado.projetos] = await Promise.all([api('/api/meta'), api('/api/projetos')]);
  const salvo = Number(localStorage.getItem('projeto') ?? 0);
  estado.indice = estado.projetos[salvo] ? salvo : 0;
  estado.visao = localStorage.getItem('visao') ?? 'quadro';
  preencherSeletor();
  $('#projeto').onchange = (e) => {
    if (e.target.value === 'gerenciar') {
      e.target.value = estado.indice;
      abrirProjetos();
      return;
    }
    selecionarProjeto(Number(e.target.value));
  };
  iniciarProjetos({ api, postar, avisar, estado, selecionar: selecionarProjeto, recarregarProjetos, sons });
  document.querySelectorAll('.alternador button').forEach((b) => {
    b.onclick = () => {
      const eraGit = estado.visao === 'git';
      estado.visao = b.dataset.visao;
      localStorage.setItem('visao', estado.visao);
      if (estado.dados) desenhar();
      if (eraGit !== (estado.visao === 'git')) aoMostrarGit(estado.visao === 'git');
    };
  });
  ligarTema();
  iniciarDocker({ api, postar, avisar, estado, sons });
  const reverSplash = () => mostrarSplash({ projeto: estado.projetos[estado.indice], sons });
  $('#logo').onclick = reverSplash;
  $('#logo').onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), reverSplash());
  iniciarGit({
    api, postar, avisar, estado, sons,
    visaoAtiva: () => estado.visao,
    abrirDetalhe: (id) => abrirDetalhe(id),
    aoMudarGit: () => estado.specAberta && desenharDetalhe(),
  });
  $('#fecharDetalhe').onclick = fecharDetalhe;
  $('#fecharArquivo').onclick = () => $('#visualizador').close();
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (!$('#console').hidden) $('#fecharConsole').click();
    else fecharDetalhe();
  });
  ligarSom();
  try {
    charlinho = criarCharlinho($('#charlinho'), { sons });
  } catch (erro) {
    console.warn('Charlinho não carregou:', erro);
  }
  $('#charlinho').onclick = () => {
    const ordem = [...estado.meta.fases.map((f) => f.id), 'aguardando', 'dormindo'];
    const atual = estado.previa ?? focoDoHero().fase;
    previsualizar(ordem[(ordem.indexOf(atual) + 1) % ordem.length]);
  };
  await iniciarSessoes({
    api, postar, avisar, estado,
    aoMudarSessoes: () => {
      if (estado.specAberta) desenharDetalhe();
      if (estado.dados) atualizarHero();
    },
  });
  escutarEventos();
  apresentarSeNovo();
  await carregar();
  if (estado.visao === 'git') aoMostrarGit(true);
  else carregarGit({ silencioso: true });
  carregarDocker();
  setInterval(() => !document.hidden && carregarDocker(), 30_000);
}

// Primeira vez neste projeto: o Charlinho apresenta as fases antes de entrar.
function apresentarSeNovo() {
  const projeto = estado.projetos[estado.indice];
  if (projeto && !jaViu(projeto.caminho)) mostrarSplash({ projeto, sons });
}

// Tema: auto (segue o sistema), claro ou escuro. Já aplicado no <head> para não piscar.
function ligarTema() {
  const aplicar = (tema) => {
    if (tema === 'claro' || tema === 'escuro') document.documentElement.dataset.tema = tema;
    else delete document.documentElement.dataset.tema;
    localStorage.setItem('tema', tema);
    document.querySelectorAll('.tema button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tema === tema)));
  };
  document.querySelectorAll('.tema button').forEach((b) => (b.onclick = () => aplicar(b.dataset.tema)));
  aplicar(localStorage.getItem('tema') ?? 'auto');
}

// Som: o navegador só libera áudio depois de um gesto do usuário.
function ligarSom() {
  const botao = $('#botaoSom');
  const desenharBotao = () => {
    botao.setAttribute('aria-pressed', String(sons.ligado));
    botao.querySelector('span').textContent = sons.ligado ? 'som' : 'mudo';
    botao.classList.toggle('aguardando-clique', sons.ligado && sons.ctx?.state !== 'running');
  };
  sons.aoMudar = desenharBotao;
  botao.onclick = (e) => {
    e.stopPropagation();
    // Primeiro clique com som ligado mas bloqueado só desbloqueia (não desliga).
    if (sons.ligado && sons.ctx?.state !== 'running') {
      sons.desbloquear();
      sons.abrirJanela();
      setTimeout(desenharBotao, 50);
      return;
    }
    sons.alternar();
  };
  const desbloquear = () => {
    sons.desbloquear();
    setTimeout(desenharBotao, 50);
  };
  window.addEventListener('pointerdown', desbloquear, { capture: true });
  window.addEventListener('keydown', desbloquear, { capture: true });
  desenharBotao();
}

function preencherSeletor() {
  $('#projeto').innerHTML =
    estado.projetos.map((p) => `<option value="${p.indice}">${esc(p.nome)}</option>`).join('') +
    `<option value="gerenciar">${estado.projetos.length ? '⚙ Gerenciar projetos…' : '+ Adicionar projeto…'}</option>`;
  $('#projeto').value = estado.projetos.length ? estado.indice : 'gerenciar';
}

async function recarregarProjetos(lista) {
  estado.projetos = lista ?? (await api('/api/projetos'));
  if (!estado.projetos[estado.indice]) estado.indice = 0;
  preencherSeletor();
  aoMudarProjetos();
  await recarregarSessoes();
}

function selecionarProjeto(indice) {
  const mudou = indice !== estado.indice;
  estado.indice = estado.projetos[indice] ? indice : 0;
  localStorage.setItem('projeto', estado.indice);
  preencherSeletor();
  if (mudou) {
    fecharDetalhe();
    aoTrocarProjeto();
    carregarDocker();
    apresentarSeNovo();
  }
  carregar();
}

function escutarEventos() {
  const fonte = new EventSource('/api/eventos');
  fonte.onopen = () => $('#aoVivo').classList.remove('desligado');
  fonte.onerror = () => $('#aoVivo').classList.add('desligado');
  fonte.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.tipo === 'projeto' && msg.projeto === estado.indice) carregar();
    if (msg.tipo === 'sessao') tratarMensagem(msg);
    if (msg.tipo === 'git' && msg.projeto === estado.indice) carregarGit();
    if (msg.tipo === 'docker') tratarEventoDocker(msg);
    if (msg.tipo === 'specify') tratarEventoSpecify(msg);
    if (msg.tipo === 'projetos') {
      const caminhoAtual = estado.projetos[estado.indice]?.caminho;
      recarregarProjetos(msg.projetos).then(() => {
        // Mantém aberto o mesmo projeto, mesmo que a posição dele tenha mudado.
        const novo = estado.projetos.findIndex((p) => p.caminho === caminhoAtual);
        selecionarProjeto(novo >= 0 ? novo : 0);
      });
    }
  };
}

async function carregar() {
  if (!estado.projetos.length) {
    estado.dados = null;
    fecharDetalhe();
    $('#resumo').innerHTML = '';
    $('#infoProjeto').innerHTML = '';
    $('#conteudo').innerHTML = `<div class="vazio-projetos">
      <h2>Nenhum projeto no painel</h2>
      <p>Adicione a pasta de um projeto que usa o Spec Kit (com <code>.specify/</code> ou <code>specs/</code>).</p>
      <button class="botao primario" id="vazioAdicionar">+ Adicionar projeto</button></div>`;
    $('#vazioAdicionar').onclick = abrirProjetos;
    atualizarHero();
    return;
  }
  try {
    estado.dados = await api(`/api/projetos/${estado.indice}`);
    desenhar();
  } catch (erro) {
    $('#conteudo').innerHTML = `<p class="vazio">Falha ao ler projeto: ${esc(erro.message)}</p>`;
  }
}

const fase = (id) => estado.meta.fases.find((f) => f.id === id);
const pct = (s) => (s.progresso.total ? Math.round((100 * s.progresso.feitas) / s.progresso.total) : 0);

function etiquetasGit(s) {
  const g = estado.dados.git;
  if (!g.disponivel) return '';
  const b = g.porBranch[s.branch ?? s.id];
  const out = [];
  if (g.atual === (s.branch ?? s.id)) out.push('<span class="etiqueta azul">branch atual</span>');
  else if (b?.mesclada) out.push('<span class="etiqueta verde">mesclada</span>');
  else if (b && !b.existe) out.push('<span class="etiqueta">sem branch</span>');
  return out.join('');
}

function etiquetas(s) {
  const out = [];
  if (s.id === estado.dados.specAtiva) out.push('<span class="etiqueta azul">ativa no Spec Kit</span>');
  if (s.status) out.push(`<span class="etiqueta">${esc(s.status)}</span>`);
  if (s.pendenciasClarificacao) out.push(`<span class="etiqueta laranja">${s.pendenciasClarificacao} dúvida(s)</span>`);
  return out.join('') + etiquetasGit(s);
}

function bolinhasArtefatos(s) {
  return `<div class="artefatos" title="${ARTEFATOS.map((a) => `${a}: ${s.artefatos[a] ? 'sim' : 'não'}`).join('\n')}">${ARTEFATOS.map((a) => `<i class="${s.artefatos[a] ? 'sim' : ''}"></i>`).join('')}</div>`;
}

function barra(s) {
  if (!s.progresso.total) return '';
  return `<div class="barra"><i style="width:${pct(s)}%"></i></div><div class="progresso-texto">${s.progresso.feitas}/${s.progresso.total} tarefas · ${pct(s)}%</div>`;
}

function desenhar() {
  const d = estado.dados;
  document.querySelectorAll('.alternador button').forEach((b) => b.classList.toggle('ativo', b.dataset.visao === estado.visao));
  $('#infoProjeto').innerHTML = [
    d.versaoSpecKit && `Spec Kit ${esc(d.versaoSpecKit)}`,
    d.git.disponivel && `branch <code>${esc(d.git.atual)}</code>`,
    d.git.specsNaoCommitadas?.length && `<span title="${esc(d.git.specsNaoCommitadas.join('\n'))}">${d.git.specsNaoCommitadas.length} alteração(ões) em specs/ sem commit</span>`,
    d.temConstituicao && `<a href="#" id="abrirConstituicao">constituição</a>`,
  ].filter(Boolean).join(' · ');
  const link = $('#abrirConstituicao');
  if (link) link.onclick = (e) => (e.preventDefault(), abrirArquivo(`/api/projetos/${estado.indice}/constituicao`, 'constitution.md'));

  const totalT = d.specs.reduce((a, s) => a + s.progresso.total, 0);
  const feitasT = d.specs.reduce((a, s) => a + s.progresso.feitas, 0);
  const emAndamento = d.specs.filter((s) => s.fase !== 'implementada').length;
  $('#resumo').innerHTML = [
    [d.specs.length, 'specs'],
    [emAndamento, 'em andamento'],
    [d.specs.length - emAndamento, 'implementadas'],
    [`${feitasT}/${totalT}`, 'tarefas concluídas'],
  ].map(([v, r]) => `<div class="metrica"><b>${v}</b><span>${r}</span></div>`).join('');

  atualizarHero();
  if (estado.visao === 'git') redesenharGit();
  else $('#conteudo').innerHTML = estado.visao === 'quadro' ? htmlQuadro(d) : htmlLista(d);
  document.querySelectorAll('[data-spec]').forEach((el) => (el.onclick = () => abrirDetalhe(el.dataset.spec)));
  if (estado.specAberta) desenharDetalhe();
}

// ---------- Hero do Charlinho ----------

// Spec em foco: a aberta no detalhe; senão a ativa no Spec Kit; senão a mais recente em andamento.
function focoDoHero() {
  const specs = estado.dados?.specs ?? [];
  const spec =
    specs.find((s) => s.id === estado.specAberta) ??
    specs.find((s) => s.id === estado.dados?.specAtiva) ??
    [...specs].reverse().find((s) => s.fase !== 'implementada') ??
    specs.at(-1) ??
    null;
  let faseHero = spec ? spec.fase : 'dormindo';
  if (sessoesPendentes(estado.indice).length) faseHero = 'aguardando';
  return { spec, fase: faseHero };
}

function previsualizar(f) {
  estado.previa = f;
  clearTimeout(previsualizar.t);
  previsualizar.t = setTimeout(() => {
    estado.previa = null;
    atualizarHero();
  }, 9000);
  atualizarHero();
}

function atualizarHero() {
  if (!estado.projetos.length) {
    charlinho?.definir(estado.previa ?? 'dormindo');
    document.querySelector('.hero').style.setProperty('--cor-fase', 'var(--suave)');
    $('#heroFase').textContent = 'Sem projetos';
    $('#heroSpec').innerHTML = '';
    $('#heroFala').textContent = 'Ainda não conheço nenhum projeto… zzz. Me mostra uma pasta com Spec Kit?';
    $('#heroAcoes').innerHTML = '<button class="botao primario" id="heroAdicionar">+ Adicionar projeto</button>';
    $('#heroAdicionar').onclick = abrirProjetos;
    $('#trilha').innerHTML = '';
    return;
  }
  const { spec, fase: faseReal } = focoDoHero();
  const f = estado.previa ?? faseReal;
  const progresso = spec ? pct(spec) : 0;
  charlinho?.definir(f, { progresso });

  const hero = document.querySelector('.hero');
  const cor = f === 'aguardando' ? 'var(--perigo)' : f === 'dormindo' ? 'var(--suave)' : `var(--f-${f})`;
  hero.style.setProperty('--cor-fase', cor);
  const nomeFase = fase(f)?.nome ?? (f === 'aguardando' ? 'Aguardando você' : 'Sem specs');
  $('#heroFase').textContent = estado.previa ? `${nomeFase} · prévia` : nomeFase;
  $('#heroSpec').innerHTML = spec ? `${esc(spec.numero ?? '')} · <strong>${esc(spec.titulo ?? spec.id)}</strong>` : '';
  $('#heroFala').textContent = (FALAS[f] ?? '')
    .replace('{feitas}', spec?.progresso.feitas ?? 0)
    .replace('{total}', spec?.progresso.total ?? 0)
    .replace('{pct}', progresso);

  const acoes = [];
  const pendentes = sessoesPendentes(estado.indice);
  if (pendentes.length) acoes.push(`<button class="botao primario" data-hero="responder">Responder ao Claude (${pendentes.reduce((a, x) => a + x.pendentes, 0)})</button>`);
  if (spec && !estado.previa) {
    const comando = spec.proximoPasso?.split(' ')[0]?.slice(1);
    if (comando) acoes.push(`<button class="botao ${pendentes.length ? '' : 'primario'}" data-hero="comando" data-comando="${esc(comando)}">Executar /${esc(comando.replace('speckit-', ''))}</button>`);
    if (estado.specAberta !== spec.id) acoes.push('<button class="botao" data-hero="abrir">Ver spec</button>');
  }
  if (!spec) acoes.push('<button class="botao primario" data-hero="nova">+ Nova spec</button>');
  $('#heroAcoes').innerHTML = acoes.join('');
  $('#heroAcoes').querySelectorAll('[data-hero]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.hero === 'responder') abrirConsole(pendentes[0].id);
      if (b.dataset.hero === 'comando') abrirLancador({ spec: spec.id, comando: b.dataset.comando });
      if (b.dataset.hero === 'abrir') abrirDetalhe(spec.id);
      if (b.dataset.hero === 'nova') abrirLancador({ spec: null, comando: 'speckit-specify' });
    };
  });

  // Trilha das fases: feitas, atual e futuras; clique mostra a animação daquela fase.
  const ordem = estado.meta.fases.map((x) => x.id);
  const indiceReal = spec ? ordem.indexOf(spec.fase) : -1;
  $('#trilha').innerHTML = estado.meta.fases.map((x, i) => {
    const classe = x.id === f ? 'atual' : i < indiceReal || (spec?.fase === 'implementada' && i <= indiceReal) ? 'feita' : '';
    return `<li class="${classe}" data-fase="${x.id}"><button title="Ver o Charlinho em “${esc(x.nome)}”" data-previa="${x.id}"><b>${i < indiceReal || spec?.fase === 'implementada' ? '✓' : i + 1}</b>${esc(x.nome)}</button></li>`;
  }).join('');
  $('#trilha').querySelectorAll('[data-previa]').forEach((b) => (b.onclick = () => previsualizar(b.dataset.previa)));
}

function htmlQuadro(d) {
  return `<div class="quadro">${estado.meta.fases.map((f) => {
    const specs = d.specs.filter((s) => s.fase === f.id);
    return `<section class="coluna" data-fase="${f.id}"><h2>${esc(f.nome)}<span>${specs.length}</span></h2>${
      specs.map((s) => `<button class="cartao ${s.id === d.specAtiva ? 'ativa' : ''}" data-fase="${s.fase}" data-spec="${esc(s.id)}">
        <div class="num">${esc(s.numero ?? '')} · ${esc(s.criada ?? '')}</div>
        <div class="titulo">${esc(s.titulo ?? s.id)}</div>
        ${barra(s)}${bolinhasArtefatos(s)}
        <div class="etiquetas">${etiquetas(s)}</div>
      </button>`).join('') || '<div class="vazio">—</div>'
    }</section>`;
  }).join('')}</div>`;
}

function htmlLista(d) {
  return `<table class="lista"><thead><tr><th>#</th><th>Spec</th><th>Fase</th><th>Status</th><th>Progresso</th><th>Artefatos</th><th>Próximo passo</th><th>Atualizada</th></tr></thead><tbody>${
    d.specs.map((s) => `<tr class="clicavel" data-spec="${esc(s.id)}">
      <td>${esc(s.numero)}</td>
      <td><strong>${esc(s.titulo ?? s.id)}</strong><div class="etiquetas">${etiquetasGit(s)}</div></td>
      <td><span class="chip-fase" data-fase="${s.fase}">${esc(fase(s.fase).nome)}</span></td>
      <td>${esc(s.status ?? '—')}</td>
      <td>${barra(s) || '<span class="vazio">sem tarefas</span>'}</td>
      <td>${bolinhasArtefatos(s)}</td>
      <td>${s.proximoPasso ? `<code>${esc(s.proximoPasso)}</code>` : '—'}</td>
      <td>${s.atualizada ? new Date(s.atualizada).toLocaleString('pt-BR') : ''}</td>
    </tr>`).join('')
  }</tbody></table>`;
}

function abrirDetalhe(id) {
  estado.specAberta = id;
  $('#detalhe').hidden = false;
  desenharDetalhe();
  atualizarHero();
}
function fecharDetalhe() {
  if (!estado.specAberta) return;
  estado.specAberta = null;
  $('#detalhe').hidden = true;
  atualizarHero();
}

function desenharDetalhe() {
  const s = estado.dados.specs.find((x) => x.id === estado.specAberta);
  if (!s) return fecharDetalhe();
  const base = `/api/projetos/${estado.indice}/specs/${encodeURIComponent(s.id)}`;
  const git = estado.dados.git.porBranch?.[s.branch ?? s.id];
  const status = estado.meta.status.includes(s.status) ? estado.meta.status : [s.status, ...estado.meta.status].filter(Boolean);
  const comando = s.proximoPasso?.split(' ')[0];

  const fases = [];
  for (const t of s.tarefas) {
    let g = fases.find((f) => f.nome === t.fase);
    if (!g) fases.push((g = { nome: t.fase, tarefas: [] }));
    g.tarefas.push(t);
  }

  const rolagem = $('#detalhe').scrollTop;
  $('#corpoDetalhe').innerHTML = `
    <div class="num">${esc(s.id)}</div>
    <h2>${esc(s.titulo ?? s.id)}</h2>
    ${s.entrada ? `<p class="entrada">${esc(s.entrada.replace(/^User description:\s*/, ''))}</p>` : ''}
    <div class="etiquetas">${etiquetas(s)}</div>

    <h3>Situação</h3>
    <dl class="campos">
      <dt>Fase</dt><dd><span class="chip-fase" data-fase="${s.fase}">${esc(fase(s.fase).nome)}</span></dd>
      <dt>Status</dt><dd><select id="status">${status.map((x) => `<option ${x === s.status ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></dd>
      <dt>Criada</dt><dd>${esc(s.criada ?? '—')}</dd>
      <dt>Branch</dt><dd><code>${esc(s.branch ?? '—')}</code>${git?.ultimoCommit ? ` · último commit <code>${esc(git.ultimoCommit.hash)}</code> ${esc(git.ultimoCommit.assunto)}` : ''}</dd>
      <dt>Clarificações</dt><dd>${s.sessoesClarificacao} sessão(ões)${s.pendenciasClarificacao ? `, <strong>${s.pendenciasClarificacao} marcador(es) NEEDS CLARIFICATION</strong>` : ''}</dd>
    </dl>
    ${s.proximoPasso ? `<h3>Próximo passo</h3><div class="proximo"><code>${esc(s.proximoPasso)}</code><button class="botao" id="copiar">Copiar ${esc(comando)}</button></div>` : ''}

    <h3>Claude Code</h3>
    <div class="comandos">
      ${estado.meta.comandos.filter((c) => c !== 'speckit-specify' && c !== 'speckit-constitution').map((c) => `<button class="botao ${c === comando?.slice(1) ? 'primario' : ''}" data-comando="${c}">/${c.replace('speckit-', '')}</button>`).join('')}
    </div>
    ${sessoesDaSpec(estado.indice, s.id).length ? `<div class="sessoes-spec">${sessoesDaSpec(estado.indice, s.id).slice(0, 5).map(htmlItemSessao).join('')}</div>` : ''}

    <h3>Commits</h3>
    ${htmlCommitsDaSpec(s)}

    <h3>Artefatos</h3>
    <div class="arquivos">
      ${ARTEFATOS.map((a) => `<button class="botao" data-arquivo="${a}" ${s.artefatos[a] ? '' : 'disabled'}>${a}</button>`).join('')}
      ${s.contratos.map((c) => `<button class="botao" data-arquivo="contracts/${esc(c)}">contracts/${esc(c)}</button>`).join('')}
    </div>

    ${s.checklists.length ? `<h3>Checklists</h3>${s.checklists.map((c) => `
      <div style="margin-bottom:8px"><button class="botao" data-arquivo="checklists/${esc(c.nome)}">${esc(c.nome)}</button>
      <span class="progresso-texto">${c.feitos}/${c.total} itens</span>
      <div class="barra" style="margin-top:4px"><i style="width:${c.total ? (100 * c.feitos) / c.total : 0}%"></i></div></div>`).join('')}` : ''}

    <h3>Tarefas ${s.progresso.total ? `(${s.progresso.feitas}/${s.progresso.total})` : ''}</h3>
    ${s.progresso.total ? `${barra(s)}<label class="filtro"><input type="checkbox" id="soPendentes" ${estado.soPendentes ? 'checked' : ''}> só pendentes</label>
      ${fases.map((g) => {
        const visiveis = estado.soPendentes ? g.tarefas.filter((t) => !t.feita) : g.tarefas;
        if (!visiveis.length) return '';
        const feitas = g.tarefas.filter((t) => t.feita).length;
        return `<details class="fase-tarefas" ${feitas < g.tarefas.length ? 'open' : ''}><summary>${esc(g.nome ?? 'Sem fase')} — ${feitas}/${g.tarefas.length}</summary>
          ${visiveis.map((t) => `<label class="tarefa ${t.feita ? 'feita' : ''}">
            <input type="checkbox" data-tarefa="${esc(t.id)}" ${t.feita ? 'checked' : ''}>
            <span class="id">${esc(t.id)}</span>
            <span class="desc">${t.paralela ? '<span class="etiqueta">P</span> ' : ''}${t.historia ? `<span class="etiqueta azul">${esc(t.historia)}</span> ` : ''}${esc(t.descricao)}</span>
          </label>`).join('')}</details>`;
      }).join('')}` : '<p class="vazio">tasks.md ainda não gerado.</p>'}
  `;
  $('#detalhe').scrollTop = rolagem;

  $('#status').onchange = async (e) => {
    try {
      await postar(`${base}/status`, { status: e.target.value });
      avisar(`Status gravado em spec.md: ${e.target.value}`);
    } catch (erro) {
      avisar(erro.message);
    }
    carregar();
  };
  document.querySelectorAll('[data-comando]').forEach((b) => (b.onclick = () => abrirLancador({ spec: s.id, comando: b.dataset.comando })));
  ligarItensSessao($('#corpoDetalhe'));
  ligarCommits($('#corpoDetalhe'));
  const copiar = $('#copiar');
  if (copiar) copiar.onclick = async () => (await navigator.clipboard.writeText(comando), avisar(`${comando} copiado`));
  const filtro = $('#soPendentes');
  if (filtro) filtro.onchange = (e) => ((estado.soPendentes = e.target.checked), desenharDetalhe());
  document.querySelectorAll('[data-arquivo]').forEach((b) => (b.onclick = () => abrirArquivo(`${base}/arquivo?nome=${encodeURIComponent(b.dataset.arquivo)}`, b.dataset.arquivo)));
  document.querySelectorAll('[data-tarefa]').forEach((c) => {
    c.onchange = async () => {
      try {
        await postar(`${base}/tarefas/${c.dataset.tarefa}`, { feita: c.checked });
      } catch (erro) {
        avisar(erro.message);
      }
      carregar();
    };
  });
}

async function abrirArquivo(url, nome) {
  try {
    const { conteudo } = await api(url);
    $('#tituloArquivo').textContent = nome;
    $('#textoArquivo').textContent = conteudo;
    $('#visualizador').showModal();
    $('#textoArquivo').scrollTop = 0;
  } catch (erro) {
    avisar(erro.message);
  }
}

iniciar();
