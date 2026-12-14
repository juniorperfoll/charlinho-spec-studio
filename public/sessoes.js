// Sessões do Claude Code: lançar comandos, acompanhar a saída e responder pelo painel.
const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const MODOS = {
  default: 'Perguntar no painel antes de cada ação (recomendado)',
  acceptEdits: 'Aceitar edições de arquivo; perguntar comandos e o resto',
  plan: 'Só planejar, sem alterar nada',
  bypassPermissions: 'Sem perguntas — executa tudo (perigoso)',
};
const ESTADOS = { ocupada: 'trabalhando', aguardando: 'aguardando você', ociosa: 'pronta', encerrada: 'encerrada' };

let ctx; // { api, postar, avisar, estado }
const sessoes = new Map();
const consoleAtual = { id: null, ferramentas: new Map(), pedidos: new Map() };

export async function iniciarSessoes(contexto) {
  ctx = contexto;
  for (const s of await ctx.api('/api/sessoes')) sessoes.set(s.id, s);
  atualizarContador();

  $('#abrirSessoes').onclick = abrirLista;
  $('#novaSpec').onclick = () => {
    if (!ctx.estado.dados) return ctx.avisar('Adicione um projeto primeiro (botão Projetos).');
    abrirLancador({ spec: null, comando: 'speckit-specify' });
  };
  $('#fecharConsole').onclick = fecharConsole;
  $('#consoleInterromper').onclick = () => acao('interromper');
  $('#consoleEncerrar').onclick = () => acao('encerrar');
  document.querySelectorAll('dialog [data-fechar]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));
  $('#consoleForm').onsubmit = async (e) => {
    e.preventDefault();
    const texto = $('#consoleTexto').value.trim();
    if (!texto || !consoleAtual.id) return;
    try {
      await ctx.postar(`/api/sessoes/${consoleAtual.id}/mensagens`, { texto });
      $('#consoleTexto').value = '';
    } catch (erro) {
      ctx.avisar(erro.message);
    }
  };
  $('#consoleTexto').onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#consoleForm').requestSubmit();
  };
}

export async function recarregarSessoes() {
  const lista = await ctx.api('/api/sessoes');
  sessoes.clear();
  for (const s of lista) sessoes.set(s.id, s);
  atualizarContador();
  ctx.aoMudarSessoes?.();
}

export function sessoesPendentes(indiceProjeto) {
  return [...sessoes.values()].filter((s) => s.projeto === indiceProjeto && s.pendentes > 0).sort((a, b) => b.criada.localeCompare(a.criada));
}

export function sessoesDaSpec(indiceProjeto, specId) {
  return [...sessoes.values()].filter((s) => s.projeto === indiceProjeto && s.spec === specId).sort((a, b) => b.criada.localeCompare(a.criada));
}

export function htmlItemSessao(s) {
  return `<button class="botao" data-sessao="${esc(s.id)}">
    <span class="estado ${s.estado}">${ESTADOS[s.estado] ?? s.estado}${s.pendentes ? ` · ${s.pendentes} pendente(s)` : ''}</span>
    ${esc(s.titulo)} <small style="color:var(--suave)">${new Date(s.criada).toLocaleString('pt-BR')}</small>
  </button>`;
}

export function ligarItensSessao(raiz = document) {
  raiz.querySelectorAll('[data-sessao]').forEach((b) => (b.onclick = () => abrirConsole(b.dataset.sessao)));
}

// Mensagens do SSE do tipo "sessao".
export function tratarMensagem(msg) {
  const anterior = sessoes.get(msg.sessao.id);
  sessoes.set(msg.sessao.id, msg.sessao);
  atualizarContador();
  if (msg.sessao.id === consoleAtual.id) {
    desenharTopo(msg.sessao);
    if (msg.evento) adicionarEvento(msg.evento, true);
  } else if (msg.evento && (msg.evento.tipo === 'permissao' || msg.evento.tipo === 'pergunta')) {
    ctx.avisar(`Claude aguarda resposta: ${msg.sessao.titulo}`);
  }
  if (!anterior || anterior.estado !== msg.sessao.estado || anterior.pendentes !== msg.sessao.pendentes) ctx.aoMudarSessoes?.();
}

function atualizarContador() {
  const pendentes = [...sessoes.values()].reduce((a, s) => a + (s.pendentes || 0), 0);
  const el = $('#contadorPendentes');
  el.hidden = pendentes === 0;
  el.textContent = pendentes;
  document.title = `${pendentes ? `(${pendentes}) ` : ''}Charlinho Spec Studio`;
}

function abrirLista() {
  const lista = [...sessoes.values()].filter((s) => s.projeto === ctx.estado.indice).sort((a, b) => b.criada.localeCompare(a.criada));
  $('#listaSessoes').innerHTML = lista.length
    ? lista.map((s) => `<div class="item-sessao" data-sessao="${esc(s.id)}">
        <strong>${esc(s.titulo)}</strong><span class="estado ${s.estado}">${ESTADOS[s.estado]}${s.pendentes ? ` · ${s.pendentes}` : ''}</span>
        <small>${esc(s.spec ?? 'sem spec')} · ${esc(s.modoPermissao)}</small><small>${new Date(s.criada).toLocaleString('pt-BR')}</small>
      </div>`).join('')
    : '<p class="vazio" style="padding:16px">Nenhuma sessão ainda.</p>';
  ligarItensSessao($('#listaSessoes'));
  $('#listaSessoes').querySelectorAll('[data-sessao]').forEach((el) => el.addEventListener('click', () => $('#dialogoSessoes').close()));
  $('#dialogoSessoes').showModal();
}

export function abrirLancador({ spec, comando }) {
  const { meta, dados } = ctx.estado;
  const s = spec ? dados.specs.find((x) => x.id === spec) : null;
  const branchSpec = s?.branch ?? s?.id;
  const foraDaBranch = s && dados.git.disponivel && dados.git.atual !== branchSpec;
  const naoAtiva = s && dados.specAtiva && dados.specAtiva !== s.id;
  $('#tituloComando').textContent = s ? `Executar em ${s.id}` : 'Nova spec';
  $('#formComando').innerHTML = `
    <label>Comando
      <select name="comando">
        ${meta.comandos.map((c) => `<option value="${c}" ${c === comando ? 'selected' : ''}>/${c}</option>`).join('')}
        <option value="">mensagem livre</option>
      </select>
    </label>
    <label>Argumentos / mensagem
      <textarea name="argumentos" rows="4" placeholder="${spec ? 'Diretrizes opcionais para o comando' : 'Descrição da funcionalidade'}"></textarea>
    </label>
    <label>Permissões
      <select name="modo">${meta.modosPermissao.map((m) => `<option value="${m}">${esc(MODOS[m] ?? m)}</option>`).join('')}</select>
    </label>
    ${foraDaBranch || naoAtiva ? `<p class="alerta">Atenção: o Spec Kit atua sobre a branch/feature ativa
      (branch atual <code>${esc(dados.git.atual)}</code>, feature ativa <code>${esc(dados.specAtiva ?? '—')}</code>).
      Para agir em <code>${esc(s.id)}</code>, faça checkout de <code>${esc(branchSpec)}</code> antes.</p>` : ''}
    <p class="vazio">Roda <code>claude</code> em <code>${esc(dados.caminho)}</code>. Pedidos de permissão e perguntas aparecem no console para você responder.</p>
    <div class="rodape"><button type="button" class="botao" data-cancelar>Cancelar</button><button class="botao primario">Executar</button></div>`;
  const form = $('#formComando');
  form.querySelector('[data-cancelar]').onclick = () => $('#dialogoComando').close();
  form.modo.onchange = () => {
    if (form.modo.value === 'bypassPermissions') ctx.avisar('Sem perguntas: o Claude executa comandos e edita arquivos sem pedir aprovação.');
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const args = form.argumentos.value.trim();
    const texto = form.comando.value ? `/${form.comando.value}${args ? ` ${args}` : ''}` : args;
    if (!texto) return ctx.avisar('Escreva a mensagem.');
    try {
      const sessao = await ctx.postar('/api/sessoes', { projeto: ctx.estado.indice, spec, modoPermissao: form.modo.value, texto });
      sessoes.set(sessao.id, sessao);
      $('#dialogoComando').close();
      abrirConsole(sessao.id);
      ctx.aoMudarSessoes?.();
    } catch (erro) {
      ctx.avisar(erro.message);
    }
  };
  $('#dialogoComando').showModal();
}

async function acao(nome) {
  if (!consoleAtual.id) return;
  if (nome === 'encerrar' && !confirm('Encerrar o processo do Claude desta sessão? Dá para continuar depois enviando nova mensagem.')) return;
  try {
    await ctx.postar(`/api/sessoes/${consoleAtual.id}/${nome}`, {});
  } catch (erro) {
    ctx.avisar(erro.message);
  }
}

function desenharTopo(s) {
  $('#consoleTitulo').textContent = s.titulo;
  $('#consoleSub').textContent = `${s.spec ?? 'sem spec'} · modo ${s.modoPermissao}`;
  const estado = $('#consoleEstado');
  estado.className = `estado ${s.estado}`;
  estado.textContent = ESTADOS[s.estado] ?? s.estado;
  $('#consoleInterromper').disabled = s.estado === 'encerrada';
  $('#consoleEncerrar').disabled = s.estado === 'encerrada';
}

export async function abrirConsole(id) {
  try {
    const s = await ctx.api(`/api/sessoes/${id}`);
    consoleAtual.id = id;
    consoleAtual.ferramentas.clear();
    consoleAtual.pedidos.clear();
    $('#consoleEventos').innerHTML = '';
    desenharTopo(s);
    s.eventos.forEach((e) => adicionarEvento(e, false));
    $('#console').hidden = false;
    rolarFim(true);
    $('#consoleTexto').focus();
  } catch (erro) {
    ctx.avisar(erro.message);
  }
}

function fecharConsole() {
  consoleAtual.id = null;
  $('#console').hidden = true;
}

function rolarFim(forcar) {
  const el = $('#consoleEventos');
  if (forcar || el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
}

function novoElemento(classe, html) {
  const el = document.createElement('div');
  el.className = `ev ${classe}`;
  el.innerHTML = html;
  $('#consoleEventos').append(el);
  return el;
}

function adicionarEvento(e, aoVivo) {
  switch (e.tipo) {
    case 'usuario':
      novoElemento('usuario', esc(e.texto));
      break;
    case 'assistente':
      novoElemento('assistente', esc(e.texto));
      break;
    case 'sistema':
      novoElemento('sistema', esc(e.texto));
      break;
    case 'erro':
      novoElemento('erro', esc(e.texto));
      break;
    case 'ferramenta':
      consoleAtual.ferramentas.set(e.idUso, novoElemento('ferramenta', `▸ <b>${esc(e.nome)}</b> ${esc(e.resumo)}`));
      break;
    case 'resultado': {
      const alvo = consoleAtual.ferramentas.get(e.idUso);
      if (!alvo || !e.texto) break;
      alvo.classList.toggle('erro', e.erro);
      alvo.insertAdjacentHTML('beforeend', `<details><summary>${e.erro ? 'erro' : 'saída'}</summary><pre>${esc(e.texto)}</pre></details>`);
      break;
    }
    case 'fim':
      novoElemento(`fim ${e.erro ? 'erro' : ''}`, `— ${e.erro ? `terminou com erro (${esc(e.subtipo)}) ${esc(e.texto ?? '')}` : 'turno concluído'}${e.duracaoMs ? ` · ${(e.duracaoMs / 1000).toFixed(0)} s` : ''}${e.custo != null ? ` · US$ ${e.custo.toFixed(4)}` : ''} —`);
      break;
    case 'permissao':
      consoleAtual.pedidos.set(e.idPedido, cartaoPermissao(e));
      break;
    case 'pergunta':
      consoleAtual.pedidos.set(e.idPedido, cartaoPergunta(e));
      break;
    case 'resolvido': {
      const cartao = consoleAtual.pedidos.get(e.idPedido);
      if (!cartao) break;
      cartao.classList.add('resolvido');
      cartao.querySelectorAll('button, input').forEach((x) => (x.disabled = true));
      const respostas = e.respostas ? ` — ${Object.values(e.respostas).map(esc).join('; ')}` : '';
      cartao.insertAdjacentHTML('beforeend', `<div class="decisao">${esc(e.decisao)}${respostas}</div>`);
      break;
    }
  }
  if (aoVivo) rolarFim(e.tipo === 'permissao' || e.tipo === 'pergunta' || e.tipo === 'usuario');
}

async function responder(idPedido, corpo) {
  try {
    await ctx.postar(`/api/sessoes/${consoleAtual.id}/pedidos/${idPedido}`, corpo);
  } catch (erro) {
    ctx.avisar(erro.message);
  }
}

function cartaoPermissao(e) {
  const el = novoElemento('pedido', `
    <h4>Permitir ${esc(e.ferramenta)}?</h4>
    ${e.descricao ? `<div>${esc(e.descricao)}</div>` : ''}
    <pre>${esc(e.resumo)}</pre>
    ${e.motivo ? `<div class="decisao">${esc(typeof e.motivo === 'string' ? e.motivo : JSON.stringify(e.motivo))}</div>` : ''}
    <div class="acoes">
      <button class="botao primario" data-a="permitir">Permitir</button>
      ${e.podeLembrar ? '<button class="botao" data-a="sempre">Permitir sempre</button>' : ''}
      <input type="text" placeholder="motivo / instrução (opcional)">
      <button class="botao perigo" data-a="negar">Negar</button>
    </div>`);
  el.querySelector('[data-a=permitir]').onclick = () => responder(e.idPedido, { permitir: true });
  el.querySelector('[data-a=sempre]')?.addEventListener('click', () => responder(e.idPedido, { permitir: true, lembrar: true }));
  el.querySelector('[data-a=negar]').onclick = () => responder(e.idPedido, { permitir: false, motivo: el.querySelector('input[type=text]').value });
  return el;
}

function cartaoPergunta(e) {
  const nome = (i) => `q-${e.idPedido}-${i}`;
  const el = novoElemento('pedido', `
    <h4>Claude pergunta</h4>
    ${e.perguntas.map((q, i) => `<fieldset data-i="${i}">
      <legend>${esc(q.question)}</legend>
      ${(q.options ?? []).map((o) => `<label class="opcao"><input type="${q.multiSelect ? 'checkbox' : 'radio'}" name="${nome(i)}" value="${esc(o.label)}">
        <span>${esc(o.label)}${o.description ? `<small>${esc(o.description)}</small>` : ''}</span></label>`).join('')}
      <label class="opcao"><input type="${q.multiSelect ? 'checkbox' : 'radio'}" name="${nome(i)}" value="__outro"><span>Outro:</span>
        <input type="text" data-outro placeholder="sua resposta"></label>
    </fieldset>`).join('')}
    <div class="acoes"><button class="botao primario" data-a="responder">Responder</button><button class="botao perigo" data-a="recusar">Recusar</button></div>`);
  el.querySelectorAll('[data-outro]').forEach((t) => (t.oninput = () => (t.closest('label').querySelector('input[value="__outro"]').checked = true)));
  el.querySelector('[data-a=responder]').onclick = () => {
    const respostas = {};
    for (const [i, q] of e.perguntas.entries()) {
      const fs = el.querySelector(`fieldset[data-i="${i}"]`);
      const escolhidas = [...fs.querySelectorAll('input:checked')].map((x) => (x.value === '__outro' ? fs.querySelector('[data-outro]').value.trim() : x.value)).filter(Boolean);
      if (!escolhidas.length) return ctx.avisar(`Responda: ${q.question}`);
      respostas[q.question] = escolhidas.join(', ');
    }
    responder(e.idPedido, { permitir: true, respostas });
  };
  el.querySelector('[data-a=recusar]').onclick = () => responder(e.idPedido, { permitir: false, motivo: 'O usuário preferiu não responder pelas opções; pergunte em texto.' });
  return el;
}
