// Diálogo de projetos: listar, adicionar, descobrir, renomear, reordenar e remover.
const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let ctx; // { api, postar, avisar, estado, selecionar(indice), recarregarProjetos, sons }
const init = { cli: null, situacao: null, execucao: null, espera: null };

export function iniciarProjetos(contexto) {
  ctx = contexto;
  $('#abrirProjetos').onclick = abrirProjetos;

  $('#formProjeto').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    try {
      const novo = await ctx.postar('/api/projetos', { caminho: form.caminho.value, nome: form.nome.value });
      form.reset();
      ctx.avisar(`Projeto “${novo.nome}” adicionado`);
      await ctx.recarregarProjetos();
      ctx.selecionar(novo.indice);
      desenharLista();
    } catch (erro) {
      if (/\.specify/.test(erro.message) && confirm(`${erro.message}\n\nQuer inicializar o Spec Kit nessa pasta pelo painel?`)) {
        prepararInit(form.caminho.value);
        return;
      }
      ctx.avisar(erro.message);
    }
  };

  $('#formDescobrir').onsubmit = async (e) => {
    e.preventDefault();
    await descobrir(e.target.base.value);
  };
  ligarFormInit();
}

// ---------- Inicializar Spec Kit ----------

function ligarFormInit() {
  const f = $('#formInit');
  const aoMudarModo = () => {
    const nova = f.modo.value === 'nova';
    f.nome.hidden = !nova;
    f.nome.required = nova;
    f.caminho.placeholder = nova ? 'Pasta-mãe, ex.: ~/Projetos' : '~/Projetos/meu-repositorio';
    $('#initBotao').textContent = nova ? 'Criar pasta e inicializar' : 'Inicializar Spec Kit';
    agendarInspecao();
  };
  f.querySelectorAll('input[name=modo]').forEach((r) => (r.onchange = aoMudarModo));
  f.caminho.oninput = agendarInspecao;
  f.nome.oninput = agendarInspecao;
  f.onsubmit = async (e) => {
    e.preventDefault();
    await inicializar();
  };
}

async function carregarCli() {
  if (init.cli) return;
  try {
    init.cli = await ctx.api('/api/specify');
  } catch (erro) {
    init.cli = { disponivel: false, motivo: erro.message, integracoes: ['claude'] };
  }
  const f = $('#formInit');
  f.integracao.innerHTML = init.cli.integracoes.map((i) => `<option value="${esc(i)}">${i === 'claude' ? 'Claude Code' : esc(i)}</option>`).join('');
  const el = $('#initCli');
  el.className = `init-cli ${init.cli.disponivel ? '' : 'erro'}`;
  el.textContent = init.cli.disponivel ? `specify ${init.cli.versao}` : init.cli.motivo;
  $('#initBotao').disabled = !init.cli.disponivel;
}

function agendarInspecao() {
  clearTimeout(init.espera);
  init.espera = setTimeout(inspecionar, 400);
}

async function inspecionar() {
  const f = $('#formInit');
  const caixa = $('#initSituacao');
  init.situacao = null;
  if (!f.caminho.value.trim() || (f.modo.value === 'nova' && !f.nome.value.trim())) {
    caixa.hidden = true;
    return;
  }
  const q = new URLSearchParams({ caminho: f.caminho.value, modo: f.modo.value, nome: f.nome.value });
  try {
    const s = await ctx.api(`/api/specify/inspecionar?${q}`);
    init.situacao = s;
    const linhas = [`<span>Destino: <code>${esc(s.alvo)}</code></span>`];
    if (s.temSpecKit) linhas.push('<span class="erro-init">Já tem Spec Kit (.specify/). <a href="#" id="initAdicionar">Adicionar ao painel</a> em vez de inicializar.</span>');
    else if (f.modo.value === 'nova' && s.existe) linhas.push('<span class="erro-init">Já existe uma pasta com esse nome.</span>');
    else {
      if (f.modo.value === 'nova') linhas.push('<span class="ok-init">A pasta será criada e o Spec Kit inicializado nela.</span>');
      else if (s.vazia) linhas.push('<span class="ok-init">Pasta vazia: pronta para inicializar.</span>');
      else linhas.push(`<span class="aviso-init">Pasta com ${s.arquivos} item(ns): o specify mescla os arquivos do Spec Kit com os existentes${s.temClaudeMd ? ' (inclusive pode alterar o CLAUDE.md)' : ''}. Você vai confirmar antes.</span>`);
      if (s.temGit && s.alteracoesGit) linhas.push(`<span class="aviso-init">O repositório tem ${s.alteracoesGit} alteração(ões) sem commit. Recomendo commitar antes, para revisar o que o specify mudar.</span>`);
      else if (s.temGit) linhas.push('<span>Repositório git limpo: depois dá para ver tudo o que o specify criou com git status.</span>');
      else if (f.modo.value === 'existente') linhas.push(`<span>Sem git: ${f.git.checked ? 'um repositório será criado.' : 'nenhum repositório será criado.'}</span>`);
    }
    caixa.innerHTML = linhas.join('');
    caixa.hidden = false;
    const link = $('#initAdicionar');
    if (link) {
      link.onclick = async (ev) => {
        ev.preventDefault();
        await adicionarCaminho(s.alvo);
      };
    }
  } catch (erro) {
    caixa.innerHTML = `<span class="erro-init">${esc(erro.message)}</span>`;
    caixa.hidden = false;
  }
}

async function adicionarCaminho(caminho, nome) {
  try {
    const novo = await ctx.postar('/api/projetos', { caminho, nome });
    await ctx.recarregarProjetos();
    ctx.selecionar(novo.indice);
    ctx.avisar(`Projeto “${novo.nome}” adicionado`);
    desenharLista();
  } catch (erro) {
    ctx.avisar(erro.message);
  }
}

export function prepararInit(caminho) {
  const f = $('#formInit');
  f.querySelector('input[name=modo][value=existente]').checked = true;
  f.querySelector('input[name=modo][value=existente]').dispatchEvent(new Event('change'));
  f.caminho.value = caminho;
  inspecionar();
  f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  f.caminho.focus();
}

async function inicializar() {
  const f = $('#formInit');
  await inspecionar();
  const s = init.situacao;
  if (!s) return;
  if (s.temSpecKit || (f.modo.value === 'nova' && s.existe)) return ctx.avisar('Veja o aviso acima do botão.');
  if (f.modo.value === 'existente' && !s.vazia) {
    const extra = s.alteracoesGit ? `\n\nAtenção: há ${s.alteracoesGit} alteração(ões) sem commit neste repositório.` : '';
    if (!confirm(`Inicializar o Spec Kit em ${s.alvo}?\n\nA pasta não está vazia: o specify vai mesclar os arquivos dele (.specify/, .claude/, CLAUDE.md…) com os existentes.${extra}`)) return;
  }
  const log = $('#initLog');
  log.hidden = false;
  log.textContent = '';
  $('#initBotao').disabled = true;
  $('#initBotao').textContent = 'Inicializando…';
  try {
    init.execucao = await ctx.postar('/api/specify/init', {
      caminho: f.caminho.value,
      modo: f.modo.value,
      nome: f.nome.value,
      integracao: f.integracao.value,
      script: f.script.value,
      numeracao: f.numeracao.value,
      git: f.git.checked,
      adicionar: f.adicionar.checked,
      forcar: true,
    });
  } catch (erro) {
    ctx.avisar(erro.message);
    log.textContent = erro.message;
    restaurarBotao();
  }
}

function restaurarBotao() {
  const f = $('#formInit');
  $('#initBotao').disabled = !init.cli?.disponivel;
  $('#initBotao').textContent = f.modo.value === 'nova' ? 'Criar pasta e inicializar' : 'Inicializar Spec Kit';
}

// Eventos SSE `{ tipo: 'specify' }`.
export async function tratarEventoSpecify(msg) {
  const log = $('#initLog');
  if (msg.fase === 'log') {
    if (init.execucao?.id !== msg.id) return;
    log.textContent += `${log.textContent ? '\n' : ''}${msg.linha}`;
    log.scrollTop = log.scrollHeight;
    return;
  }
  if (msg.fase !== 'fim') return;
  const minha = init.execucao?.id === msg.id;
  if (minha) {
    init.execucao = null;
    restaurarBotao();
  }
  if (msg.ok) {
    ctx.sons?.abrirJanela(2000);
    ctx.sons?.tocar('pronto');
    ctx.avisar(msg.projeto ? `Spec Kit inicializado e “${msg.projeto.nome}” adicionado ao painel` : 'Spec Kit inicializado');
    if (msg.projeto) {
      await ctx.recarregarProjetos();
      ctx.selecionar(msg.projeto.indice);
      if (minha) $('#dialogoProjetos').close();
    }
    if (minha) {
      $('#initSituacao').hidden = true;
      $('#formInit').caminho.value = '';
    }
  } else {
    ctx.avisar(`Falha ao inicializar: ${msg.erro ?? 'erro desconhecido'}`);
  }
}

export async function abrirProjetos() {
  desenharLista();
  carregarCli();
  $('#listaDescobertos').innerHTML = '';
  try {
    const { sugestoes } = await ctx.api('/api/descobrir');
    $('#basesSugeridas').innerHTML = sugestoes.map((b) => `<option value="${esc(b)}">`).join('');
    const campo = $('#formDescobrir').base;
    if (!campo.value && sugestoes[0]) campo.value = sugestoes[0];
  } catch {
    /* sem sugestões */
  }
  if (!$('#dialogoProjetos').open) $('#dialogoProjetos').showModal();
}

function etiquetasPasta(p) {
  return [
    p.temSpecKit ? '<span class="etiqueta verde">Spec Kit</span>' : p.podeInicializar ? '<span class="etiqueta">sem Spec Kit</span>' : '<span class="etiqueta laranja">sem .specify</span>',
    p.temGit ? '<span class="etiqueta">git</span>' : '',
    p.totalSpecs != null && !p.podeInicializar ? `<span class="etiqueta">${p.totalSpecs} spec(s)</span>` : '',
  ].join('');
}

function desenharLista() {
  const projetos = ctx.estado.projetos;
  $('#listaProjetos').innerHTML = projetos.length
    ? projetos.map((p, i) => `<li class="projeto-item ${i === ctx.estado.indice ? 'atual' : ''}" data-indice="${i}">
        <span class="avatar">${esc((p.nome[0] ?? '?').toUpperCase())}</span>
        <input class="nome" value="${esc(p.nome)}" aria-label="Nome do projeto" maxlength="80">
        <span class="caminho" title="${esc(p.caminho)}">${esc(p.caminho)}</span>
        <div class="etiquetas">${etiquetasPasta(p)}</div>
        <div class="acoes">
          ${i === ctx.estado.indice ? '<span class="etiqueta azul">aberto</span>' : '<button class="botao" data-a="abrir">Abrir</button>'}
          <button class="botao" data-a="subir" title="Mover para cima" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="botao" data-a="descer" title="Mover para baixo" ${i === projetos.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="botao perigo" data-a="remover">Remover</button>
        </div>
      </li>`).join('')
    : '<li class="vazio">Nenhum projeto ainda. Adicione pelo caminho ou procure numa pasta.</li>';

  $('#listaProjetos').querySelectorAll('.projeto-item').forEach((li) => {
    const i = Number(li.dataset.indice);
    const nome = li.querySelector('.nome');
    const salvarNome = async () => {
      const novo = nome.value.trim();
      if (!novo || novo === projetos[i].nome) return (nome.value = projetos[i].nome);
      try {
        await ctx.postar(`/api/projetos/${i}/renomear`, { nome: novo });
        await ctx.recarregarProjetos();
        ctx.avisar('Nome atualizado');
      } catch (erro) {
        ctx.avisar(erro.message);
      }
    };
    nome.onblur = salvarNome;
    nome.onkeydown = (e) => {
      if (e.key === 'Enter') nome.blur();
      if (e.key === 'Escape') {
        e.stopPropagation();
        nome.value = projetos[i].nome;
        nome.blur();
      }
    };
    li.querySelectorAll('[data-a]').forEach((b) => {
      b.onclick = async () => {
        try {
          if (b.dataset.a === 'abrir') {
            ctx.selecionar(i);
            $('#dialogoProjetos').close();
            return;
          }
          if (b.dataset.a === 'subir' || b.dataset.a === 'descer') {
            await ctx.postar(`/api/projetos/${i}/mover`, { direcao: b.dataset.a === 'subir' ? -1 : 1 });
            const atual = ctx.estado.indice;
            const destino = i + (b.dataset.a === 'subir' ? -1 : 1);
            await ctx.recarregarProjetos();
            if (atual === i) ctx.selecionar(destino);
            else if (atual === destino) ctx.selecionar(i);
          }
          if (b.dataset.a === 'remover') {
            if (!confirm(`Remover “${projetos[i].nome}” do painel?\n\nOs arquivos do projeto não são apagados. Sessões do Claude abertas nele serão encerradas.`)) return;
            const atual = ctx.estado.indice;
            await ctx.postar(`/api/projetos/${i}/remover`, {});
            await ctx.recarregarProjetos();
            ctx.selecionar(atual === i ? 0 : atual > i ? atual - 1 : atual);
            ctx.avisar('Projeto removido do painel');
          }
          desenharLista();
        } catch (erro) {
          ctx.avisar(erro.message);
        }
      };
    });
  });
}

async function descobrir(base) {
  const alvo = $('#listaDescobertos');
  alvo.innerHTML = '<li class="vazio">Procurando…</li>';
  try {
    const r = await ctx.api(`/api/descobrir?base=${encodeURIComponent(base)}`);
    if (!r.projetos.length) {
      alvo.innerHTML = `<li class="vazio">Nenhum repositório git nem pasta com <code>.specify/</code> em ${esc(r.base)}.</li>`;
      return;
    }
    alvo.innerHTML = r.projetos.map((p) => `<li class="projeto-item">
        <span class="avatar">${esc((p.nome[0] ?? '?').toUpperCase())}</span>
        <strong>${esc(p.nome)}</strong>
        <span class="caminho" title="${esc(p.caminho)}">${esc(p.caminho)}</span>
        <div class="etiquetas">${etiquetasPasta(p)}</div>
        <div class="acoes">${p.jaAdicionado
          ? '<span class="etiqueta verde">já no painel</span>'
          : p.podeInicializar
            ? `<button class="botao" data-inicializar="${esc(p.caminho)}">Inicializar Spec Kit</button>`
            : `<button class="botao primario" data-caminho="${esc(p.caminho)}" data-nome="${esc(p.nome)}">Adicionar</button>`}</div>
      </li>`).join('');
    alvo.querySelectorAll('[data-inicializar]').forEach((b) => (b.onclick = () => prepararInit(b.dataset.inicializar)));
    alvo.querySelectorAll('[data-caminho]').forEach((b) => {
      b.onclick = async () => {
        try {
          const novo = await ctx.postar('/api/projetos', { caminho: b.dataset.caminho, nome: b.dataset.nome });
          await ctx.recarregarProjetos();
          ctx.selecionar(novo.indice);
          ctx.avisar(`Projeto “${novo.nome}” adicionado`);
          desenharLista();
          await descobrir(base);
        } catch (erro) {
          ctx.avisar(erro.message);
        }
      };
    });
  } catch (erro) {
    alvo.innerHTML = `<li class="vazio">${esc(erro.message)}</li>`;
  }
}

export function aoMudarProjetos() {
  if ($('#dialogoProjetos').open) desenharLista();
}
