// Containers Docker do projeto: botão no topo, tela com o Charlinho empilhando os
// contêineres enquanto sobem (pelo painel, pelo Claude ou pelo terminal).
import { criarCharlinho } from './charlinho.js';

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ROTULOS = { pendente: 'sem container', iniciando: 'iniciando', rodando: 'rodando', saudavel: 'saudável', erro: 'erro', parado: 'parado' };

let ctx; // { api, postar, avisar, estado, sons }
const dk = { estado: null, projeto: null, charlinho: null, automatico: false, trabalhando: false, fecharEm: null };

export function iniciarDocker(contexto) {
  ctx = contexto;
  $('#abrirDocker').onclick = () => abrirOverlay({ automatico: false });
  $('#dockerFechar').onclick = fecharOverlay;
  $('#dockerOverlay').onclick = (e) => e.target.id === 'dockerOverlay' && fecharOverlay();
  $('#dockerSubir').onclick = () => executar('subir');
  $('#dockerParar').onclick = () => executar('parar');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#dockerOverlay').hidden) {
      e.stopPropagation();
      fecharOverlay();
    }
  }, true);
}

export async function carregarDocker() {
  const indice = ctx.estado.indice;
  if (!ctx.estado.projetos.length) {
    $('#abrirDocker').hidden = true;
    return;
  }
  try {
    const e = await ctx.api(`/api/projetos/${indice}/docker`);
    if (indice !== ctx.estado.indice) return;
    dk.estado = e;
    dk.projeto = indice;
    desenharBotao();
    if (!$('#dockerOverlay').hidden) desenharOverlay();
    if (e.trabalho && !dk.trabalhando) {
      // Operação já em andamento ao abrir o painel.
      dk.trabalhando = true;
      abrirOverlay({ automatico: true, titulo: tituloTrabalho(e.trabalho.tipo, e.trabalho.origem) });
      $('#dockerLog').textContent = e.trabalho.log.join('\n');
    }
  } catch {
    $('#abrirDocker').hidden = true;
  }
}

function desenharBotao() {
  const b = $('#abrirDocker');
  const e = dk.estado;
  b.hidden = !e?.compose;
  if (!e?.compose) return;
  const prontos = e.servicos.filter((s) => s.estado === 'rodando' || s.estado === 'saudavel').length;
  const ponto = b.querySelector('.ponto-docker');
  ponto.className = `ponto-docker ${dk.trabalhando ? 'trabalhando' : !e.disponivel ? '' : prontos === e.servicos.length && prontos ? 'ok' : prontos ? 'parcial' : ''}`;
  b.querySelector('span').textContent = !e.disponivel ? 'Docker parado' : `Containers ${prontos}/${e.servicos.length}`;
  b.title = !e.disponivel ? 'Docker indisponível (o Docker Desktop está aberto?)' : e.servicos.map((s) => `${s.servico}: ${ROTULOS[s.estado]}`).join('\n');
}

const tituloTrabalho = (tipo, origem) =>
  `${tipo === 'parar' ? 'Parando' : 'Subindo'} containers${origem === 'externo' ? ' (iniciado fora do painel)' : ''}`;

function abrirOverlay({ automatico, titulo }) {
  clearTimeout(dk.fecharEm);
  dk.automatico = automatico;
  const ov = $('#dockerOverlay');
  const nomeProjeto = ctx.estado.projetos[ctx.estado.indice]?.nome ?? '';
  $('#dockerTitulo').textContent = titulo ?? 'Containers do projeto';
  $('#dockerSub').textContent = `${nomeProjeto}${dk.estado?.arquivo ? ` · ${dk.estado.arquivo}` : ''}`;
  if (!dk.trabalhando) {
    $('#dockerMensagem').textContent = '';
    $('#dockerMensagem').className = 'docker-mensagem';
  }
  if (ov.hidden) {
    ov.hidden = false;
    dk.charlinho = criarCharlinho($('#dockerPalco'), { sons: ctx.sons });
  }
  desenharOverlay();
}

function fecharOverlay() {
  clearTimeout(dk.fecharEm);
  $('#dockerOverlay').hidden = true;
  dk.charlinho?.destruir();
  dk.charlinho = null;
  $('#dockerPalco').innerHTML = '';
  if (dk.trabalhando) ctx.avisar('Os containers continuam subindo; o botão Containers mostra o andamento.');
}

function desenharOverlay(servicos = dk.estado?.servicos ?? []) {
  const e = dk.estado;
  dk.charlinho?.definir('docker', { servicos });
  $('#dockerServicos').innerHTML = servicos.length
    ? servicos.map((s) => `<li><b title="${esc(s.container ?? '')}">${esc(s.servico)}<small>${esc(s.status ?? '')}</small></b><span class="ds ${s.estado}">${ROTULOS[s.estado] ?? s.estado}</span></li>`).join('')
    : `<li class="vazio">${e?.disponivel === false ? 'Docker indisponível — abra o Docker Desktop.' : 'Nenhum serviço no compose.'}</li>`;
  const estadoEl = $('#dockerEstado');
  estadoEl.className = `estado ${dk.trabalhando ? 'ocupada' : 'ociosa'}`;
  estadoEl.textContent = dk.trabalhando ? 'trabalhando' : 'pronto';
  $('#dockerSubir').disabled = dk.trabalhando || !e?.disponivel;
  $('#dockerParar').disabled = dk.trabalhando || !e?.disponivel || !servicos.some((s) => ['rodando', 'saudavel', 'iniciando'].includes(s.estado));
}

async function executar(acao) {
  try {
    $('#dockerLog').textContent = '';
    $('#dockerDetalhesLog').open = false;
    await ctx.postar(`/api/projetos/${ctx.estado.indice}/docker/${acao}`, {});
  } catch (erro) {
    ctx.avisar(erro.message);
  }
}

// Eventos SSE `{ tipo: 'docker' }`.
export function tratarEventoDocker(msg) {
  if (msg.projeto !== ctx.estado.indice) {
    if (msg.fase === 'inicio') ctx.avisar(`Containers ${msg.tipoTrabalho === 'parar' ? 'parando' : 'subindo'} em ${ctx.estado.projetos[msg.projeto]?.nome ?? 'outro projeto'}`);
    return;
  }
  if (msg.fase === 'inicio') {
    dk.trabalhando = true;
    $('#dockerLog').textContent = '';
    $('#dockerMensagem').textContent = msg.tipoTrabalho === 'parar' ? 'Parando…' : 'Subindo… o Charlinho empilha cada contêiner quando ele inicia.';
    $('#dockerMensagem').className = 'docker-mensagem';
    desenharBotao();
    abrirOverlay({ automatico: $('#dockerOverlay').hidden || dk.automatico, titulo: tituloTrabalho(msg.tipoTrabalho, msg.origem) });
    return;
  }
  if (msg.fase === 'log') {
    const pre = $('#dockerLog');
    pre.textContent += `${pre.textContent ? '\n' : ''}${msg.linha}`;
    pre.scrollTop = pre.scrollHeight;
    return;
  }
  if (msg.fase === 'status') {
    if (dk.estado) {
      // Mescla os serviços acompanhados com os demais.
      const porNome = new Map(dk.estado.servicos.map((s) => [s.servico, s]));
      for (const s of msg.servicos) porNome.set(s.servico, s);
      dk.estado.servicos = [...porNome.values()];
    }
    desenharBotao();
    if (!$('#dockerOverlay').hidden) desenharOverlay();
    return;
  }
  if (msg.fase === 'fim') {
    dk.trabalhando = false;
    const m = $('#dockerMensagem');
    m.className = `docker-mensagem ${msg.ok ? 'ok' : 'erro'}`;
    m.textContent = msg.ok
      ? msg.tipoTrabalho === 'parar' ? 'Containers parados.' : 'Tudo no ar! Containers prontos.'
      : msg.erro ?? 'Falhou.';
    if (!msg.ok) $('#dockerDetalhesLog').open = true;
    carregarDocker();
    if ($('#dockerOverlay').hidden) ctx.avisar(m.textContent);
    else if (msg.ok && dk.automatico) dk.fecharEm = setTimeout(fecharOverlay, 3500);
  }
}
