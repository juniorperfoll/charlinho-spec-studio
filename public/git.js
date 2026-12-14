// Aba Git: situação da branch, linha do tempo de commits, branches, PRs, Actions e diff.
const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let ctx; // { api, postar, avisar, estado, sons, abrirDetalhe, visaoAtiva }
const git = { dados: null, github: null, projeto: null, filtro: '', ref: '--all', soNaoEnviados: false, carregando: false };
let relogio = null;

const tempoRelativo = (() => {
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  const passos = [[60, 'second'], [60, 'minute'], [24, 'hour'], [30, 'day'], [12, 'month'], [Infinity, 'year']];
  return (iso) => {
    if (!iso) return '';
    let v = (new Date(iso) - Date.now()) / 1000;
    for (const [lim, unidade] of passos) {
      if (Math.abs(v) < lim) return rtf.format(Math.round(v), unidade);
      v /= lim;
    }
    return '';
  };
})();

export function iniciarGit(contexto) {
  ctx = contexto;
  $('#fecharCommit').onclick = () => $('#dialogoCommit').close();
}

export function dadosGit() {
  return git.projeto === ctx.estado.indice ? git.dados : null;
}

// Carrega (ou recarrega) os dados de git do projeto atual e detecta novidades.
export async function carregarGit({ silencioso = false } = {}) {
  const indice = ctx.estado.indice;
  if (!ctx.estado.projetos.length) return;
  git.carregando = true;
  try {
    const anterior = git.projeto === indice ? git.dados : null;
    const ref = git.ref === '--all' ? '' : `&ref=${encodeURIComponent(git.ref)}`;
    const dados = await ctx.api(`/api/projetos/${indice}/git?limite=120${ref}`);
    if (indice !== ctx.estado.indice) return;
    git.dados = dados;
    git.projeto = indice;
    if (anterior && !silencioso) anunciarNovidades(anterior, dados);
    atualizarContador();
    if (ctx.visaoAtiva() === 'git') desenharGit();
    ctx.aoMudarGit?.();
  } catch (erro) {
    if (ctx.visaoAtiva() === 'git') $('#conteudo').innerHTML = `<p class="vazio">Falha ao ler o git: ${esc(erro.message)}</p>`;
  } finally {
    git.carregando = false;
  }
}

async function carregarGitHub(forcar = false) {
  const indice = ctx.estado.indice;
  git.github = { carregando: true };
  desenharLateralGitHub();
  try {
    git.github = await ctx.api(`/api/projetos/${indice}/git/github${forcar ? '?forcar' : ''}`);
  } catch (erro) {
    git.github = { erro: erro.message };
  }
  if (indice === ctx.estado.indice) desenharLateralGitHub();
}

const cabeca = (d) => d?.commits.find((c) => c.refs.some((r) => r === 'HEAD' || r.startsWith('HEAD ->'))) ?? null;
const branchAtual = (d) => d?.branches.find((b) => b.atual) ?? null;

function anunciarNovidades(antes, depois) {
  const hAntes = cabeca(antes);
  const hDepois = cabeca(depois);
  const bAntes = branchAtual(antes);
  const bDepois = branchAtual(depois);
  if (hDepois && hAntes && hDepois.hash !== hAntes.hash && !antes.commits.some((c) => c.hash === hDepois.hash)) {
    ctx.avisar(`Novo commit ${hDepois.curto}: ${hDepois.assunto}`);
    ctx.sons?.abrirJanela(1500);
    ctx.sons?.tocar('commit');
    return;
  }
  if (bAntes && bDepois && bAntes.nome === bDepois.nome && bAntes.naoPublicados > 0 && bDepois.naoPublicados === 0) {
    ctx.avisar(`Push enviado: ${bDepois.nome} está no remoto`);
    ctx.sons?.abrirJanela(1500);
    ctx.sons?.tocar('push');
    return;
  }
  if (bAntes && bDepois && bAntes.nome !== bDepois.nome) ctx.avisar(`Checkout: agora em ${bDepois.nome}`);
  else if (depois.ultimaBusca && depois.ultimaBusca !== antes.ultimaBusca) ctx.avisar('Referências remotas atualizadas (fetch)');
}

function atualizarContador() {
  const b = branchAtual(git.dados);
  const el = $('#contadorGit');
  const n = b?.naoPublicados ?? 0;
  el.hidden = !n;
  el.textContent = `↑${n}`;
  el.title = `${n} commit(s) da branch atual ainda não enviados ao remoto`;
}

// Liga/desliga atualização periódica (a árvore de trabalho não é observada).
export function aoMostrarGit(ativo) {
  clearInterval(relogio);
  relogio = null;
  if (!ativo) return;
  relogio = setInterval(() => !document.hidden && carregarGit(), 20_000);
  if (!git.dados || git.projeto !== ctx.estado.indice) {
    $('#conteudo').innerHTML = '<p class="vazio">Lendo o git…</p>';
    carregarGit({ silencioso: true });
  } else desenharGit();
  carregarGitHub();
}

export function aoTrocarProjeto() {
  git.dados = null;
  git.github = null;
  git.ref = '--all';
  git.filtro = '';
  carregarGit({ silencioso: true });
}

// ---------- Desenho ----------

function chipsRefs(refs) {
  return refs.map((r) => {
    const nome = r.replace(/^HEAD -> /, '');
    const classe = r.startsWith('tag: ') ? 'ref-tag' : r === 'HEAD' || r.startsWith('HEAD ->') ? 'ref-head' : nome.includes('/') ? 'ref-remota' : 'ref-local';
    return `<span class="ref ${classe}">${r.startsWith('HEAD ->') ? '<b>HEAD</b> → ' : ''}${esc(nome.replace(/^tag: /, '🏷 '))}</span>`;
  }).join('');
}

function chipSpec(numero) {
  if (!numero) return '';
  const spec = ctx.estado.dados?.specs.find((s) => s.numero === numero);
  return spec
    ? `<button class="chip-fase" data-fase="${spec.fase}" data-abrir-spec="${esc(spec.id)}" title="${esc(spec.titulo ?? spec.id)}">spec ${esc(numero)}</button>`
    : `<span class="chip-fase">spec ${esc(numero)}</span>`;
}

function htmlCommit(c) {
  const enviado = c.publicado === null ? '' : c.publicado ? '<span class="pub sim" title="Já está no remoto">enviado</span>' : '<span class="pub nao" title="Ainda não enviado (push)">local</span>';
  return `<li class="commit ${c.publicado === false ? 'nao-enviado' : ''} ${c.pais.length > 1 ? 'merge' : ''}" data-commit="${esc(c.hash)}">
    <i class="no"></i>
    <div class="commit-corpo">
      <div class="commit-titulo">${esc(c.assunto)}</div>
      <div class="commit-meta">
        <code>${esc(c.curto)}</code> ${esc(c.autor)} · <time datetime="${esc(c.data)}" title="${new Date(c.data).toLocaleString('pt-BR')}">${tempoRelativo(c.data)}</time>
        ${c.arquivos ? `· ${c.arquivos} arquivo(s) <span class="ins">+${c.insercoes}</span> <span class="rem">−${c.remocoes}</span>` : ''}
        ${c.pais.length > 1 ? '· merge' : ''}
      </div>
      <div class="commit-chips">${enviado}${chipSpec(c.spec)}${chipsRefs(c.refs)}</div>
    </div>
  </li>`;
}

function htmlCartoes(d) {
  const s = d.status;
  const b = branchAtual(d);
  const alteracoes = s.preparados.length + s.modificados.length + s.naoRastreados.length + s.conflitos.length;
  const remoto = d.remoto
    ? `<a href="${esc(d.remoto.web ?? '#')}" target="_blank" rel="noopener">${esc((d.remoto.web ?? d.remoto.url).replace(/^https:\/\//, ''))}</a>`
    : '<span class="vazio">sem remoto</span>';
  const enviar = s.upstream ? s.aFrente : b?.naoPublicados ?? 0;
  return `<div class="git-cartoes">
    <div class="git-cartao destaque">
      <span class="rotulo">Branch atual</span>
      <b>${esc(s.branch ?? '—')}</b>
      <small>${s.upstream ? `acompanha <code>${esc(s.upstream)}</code>` : d.temRemoto ? '<span class="alerta-texto">ainda não publicada no remoto</span>' : 'sem remoto'}</small>
    </div>
    <div class="git-cartao ${enviar ? 'atencao' : ''}">
      <span class="rotulo">A enviar (push)</span><b>↑ ${enviar}</b><small>${enviar ? 'commit(s) só na sua máquina' : 'tudo enviado'}</small>
    </div>
    <div class="git-cartao ${s.atras ? 'atencao' : ''}">
      <span class="rotulo">A receber (pull)</span><b>↓ ${s.atras}</b><small>${d.ultimaBusca ? `último fetch ${tempoRelativo(d.ultimaBusca)}` : 'fetch nunca feito'}</small>
    </div>
    <div class="git-cartao ${s.conflitos.length ? 'perigo' : alteracoes ? 'atencao' : ''}">
      <span class="rotulo">Alterações locais</span><b>${alteracoes}</b>
      <small>${s.preparados.length} preparada(s) · ${s.modificados.length} modificada(s) · ${s.naoRastreados.length} nova(s)${s.conflitos.length ? ` · <b>${s.conflitos.length} conflito(s)</b>` : ''}${d.stash ? ` · ${d.stash} stash` : ''}</small>
    </div>
    <div class="git-cartao">
      <span class="rotulo">Remoto</span><b class="remoto">${remoto}</b>
      <div class="git-acoes">
        <button class="botao" data-git="fetch" ${d.remoto ? '' : 'disabled'} title="git fetch --all --prune (não altera seus arquivos)">⟳ git fetch</button>
        <button class="botao" data-git="atualizar">Atualizar</button>
      </div>
    </div>
  </div>`;
}

function commitsFiltrados(d) {
  const f = git.filtro.trim().toLowerCase();
  return d.commits.filter((c) => {
    if (git.soNaoEnviados && c.publicado !== false) return false;
    if (!f) return true;
    return [c.assunto, c.curto, c.hash, c.autor, c.spec && `spec ${c.spec}`, ...c.refs].some((x) => x?.toLowerCase().includes(f));
  });
}

export function redesenharGit() {
  if (git.dados && git.projeto === ctx.estado.indice) desenharGit();
  else aoMostrarGit(true);
}

function desenharGit() {
  const d = git.dados;
  if (!d) return;
  if (!d.disponivel) {
    $('#conteudo').innerHTML = '<div class="vazio-projetos"><h2>Sem repositório git</h2><p>Esta pasta não é um repositório git (ou o git não está instalado).</p></div>';
    return;
  }
  const lista = commitsFiltrados(d);
  const refs = ['--all', ...d.branches.map((b) => b.nome), ...d.remotas.map((r) => r.nome)];
  $('#conteudo').innerHTML = `<div class="git">
    ${htmlCartoes(d)}
    <div class="git-grade">
      <section class="git-painel">
        <header class="git-cab">
          <h2>Commits</h2>
          <input type="search" id="gitFiltro" placeholder="Filtrar por mensagem, hash, autor, spec 003…" value="${esc(git.filtro)}">
          <select id="gitRef" title="Branch">${refs.map((r) => `<option value="${esc(r)}" ${r === git.ref ? 'selected' : ''}>${r === '--all' ? 'Todas as branches' : esc(r)}</option>`).join('')}</select>
          <label class="filtro"><input type="checkbox" id="gitNaoEnviados" ${git.soNaoEnviados ? 'checked' : ''}> só não enviados</label>
        </header>
        <ol class="linha-tempo">${lista.map(htmlCommit).join('') || '<li class="vazio">Nenhum commit com esse filtro.</li>'}</ol>
      </section>
      <aside class="git-lateral">
        <section class="git-painel">
          <h2>Branches</h2>
          <ul class="git-lista">${d.branches.map((b) => `<li class="${b.atual ? 'atual' : ''}">
            <div><b>${esc(b.nome)}</b>${b.atual ? ' <span class="etiqueta azul">atual</span>' : ''}${b.mesclada ? ' <span class="etiqueta verde">mesclada</span>' : ''}</div>
            <small>${b.upstream ? `↔ ${esc(b.upstream)}${b.upstreamSumiu ? ' (sumiu do remoto)' : ''}` : d.temRemoto ? 'não publicada' : 'local'}
              ${b.aFrente || (!b.upstream && b.naoPublicados) ? ` · <span class="alerta-texto">↑${b.upstream ? b.aFrente : b.naoPublicados}</span>` : ''}${b.atras ? ` · ↓${b.atras}` : ''}
              · ${tempoRelativo(b.data)}</small>
          </li>`).join('')}</ul>
          ${d.remotas.length ? `<details><summary>${d.remotas.length} branch(es) remota(s)</summary><ul class="git-lista">${d.remotas.map((r) => `<li><b>${esc(r.nome)}</b><small><code>${esc(r.hash)}</code> · ${tempoRelativo(r.data)}</small></li>`).join('')}</ul></details>` : ''}
        </section>
        <div id="gitGitHub"></div>
        ${htmlArvore(d.status)}
        ${d.tags.length ? `<section class="git-painel"><h2>Tags</h2><ul class="git-lista">${d.tags.map((t) => `<li><b>🏷 ${esc(t.nome)}</b><small><code>${esc(t.hash)}</code> · ${tempoRelativo(t.data)}</small></li>`).join('')}</ul></section>` : ''}
      </aside>
    </div>
  </div>`;
  desenharLateralGitHub();

  const filtro = $('#gitFiltro');
  filtro.oninput = () => {
    git.filtro = filtro.value;
    const pos = filtro.selectionStart;
    desenharGit();
    const novo = $('#gitFiltro');
    novo.focus();
    novo.setSelectionRange(pos, pos);
  };
  $('#gitRef').onchange = (e) => {
    git.ref = e.target.value;
    carregarGit({ silencioso: true });
  };
  $('#gitNaoEnviados').onchange = (e) => {
    git.soNaoEnviados = e.target.checked;
    desenharGit();
  };
  ligarCommits($('#conteudo'));
  document.querySelectorAll('[data-git]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.git === 'atualizar') {
        await carregarGit();
        carregarGitHub(true);
        return;
      }
      b.disabled = true;
      b.textContent = 'buscando…';
      try {
        await ctx.postar(`/api/projetos/${ctx.estado.indice}/git/fetch`, {});
        await carregarGit();
        ctx.avisar('git fetch concluído');
      } catch (erro) {
        ctx.avisar(erro.message);
        desenharGit();
      }
    };
  });
}

function htmlArvore(s) {
  const grupos = [
    ['Conflitos', s.conflitos, 'perigo'],
    ['Preparadas (staged)', s.preparados, 'verde'],
    ['Modificadas', s.modificados, 'laranja'],
    ['Novas (não rastreadas)', s.naoRastreados, ''],
  ].filter(([, l]) => l.length);
  if (!grupos.length) return '<section class="git-painel"><h2>Árvore de trabalho</h2><p class="vazio">Limpa — nada para commitar.</p></section>';
  return `<section class="git-painel"><h2>Árvore de trabalho</h2>${grupos.map(([nome, l, cor]) => `<details ${l.length <= 12 ? 'open' : ''}><summary>${nome} <span class="etiqueta ${cor}">${l.length}</span></summary>
    <ul class="arquivos-git">${l.slice(0, 200).map((a) => `<li><code>${esc(a.codigo ?? '?')}</code> ${esc(a.caminho)}</li>`).join('')}</ul></details>`).join('')}</section>`;
}

const ROTULO_PR = { OPEN: ['aberto', 'verde'], DRAFT: ['rascunho', ''], MERGED: ['mesclado', 'azul'], CLOSED: ['fechado', 'laranja'] };
const iconeExecucao = (r) => (r.status !== 'completed' ? '◌' : r.conclusao === 'success' ? '✓' : r.conclusao === 'skipped' || r.conclusao === 'neutral' ? '–' : '✕');
const classeExecucao = (r) => (r.status !== 'completed' ? 'pendente' : r.conclusao === 'success' ? 'ok' : r.conclusao === 'skipped' || r.conclusao === 'neutral' ? '' : 'falha');

function desenharLateralGitHub() {
  const alvo = $('#gitGitHub');
  if (!alvo) return;
  const g = git.github;
  if (!g || g.carregando) {
    alvo.innerHTML = '<section class="git-painel"><h2>GitHub</h2><p class="vazio">Consultando o gh…</p></section>';
    return;
  }
  if (g.erro) {
    alvo.innerHTML = `<section class="git-painel"><h2>GitHub</h2><p class="vazio">${esc(g.erro)}</p></section>`;
    return;
  }
  const prs = g.prs.disponivel
    ? g.prs.itens.length
      ? `<ul class="git-lista">${g.prs.itens.map((p) => {
          const [rot, cor] = ROTULO_PR[p.estado] ?? [p.estado, ''];
          const checks = p.checks ? ` · checks <span class="${p.checks.falha ? 'falha' : p.checks.pendente ? 'pendente' : 'ok'}">${p.checks.sucesso}/${p.checks.total}${p.checks.falha ? ` (${p.checks.falha} falha)` : ''}</span>` : '';
          return `<li><a href="${esc(p.url)}" target="_blank" rel="noopener"><b>#${p.numero}</b> ${esc(p.titulo)}</a>
            <small><span class="etiqueta ${cor}">${rot}</span> ${esc(p.branch)} → ${esc(p.base)}${checks}${p.revisao ? ` · ${esc(p.revisao.toLowerCase().replace('_', ' '))}` : ''} · ${tempoRelativo(p.atualizado)}</small></li>`;
        }).join('')}</ul>`
      : '<p class="vazio">Nenhum pull request.</p>'
    : `<p class="vazio">${esc(g.prs.motivo)}</p>`;
  const execucoes = g.execucoes.disponivel
    ? g.execucoes.itens.length
      ? `<ul class="git-lista">${g.execucoes.itens.map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener"><span class="exec ${classeExecucao(r)}">${iconeExecucao(r)}</span> <b>${esc(r.workflow)}</b> ${esc(r.titulo)}</a>
          <small>${esc(r.branch)} · ${esc(r.evento)} · ${r.status === 'completed' ? esc(r.conclusao ?? '') : esc(r.status.replace('_', ' '))} · ${tempoRelativo(r.criada)}</small></li>`).join('')}</ul>`
      : '<p class="vazio">Nenhuma execução.</p>'
    : `<p class="vazio">${esc(g.execucoes.motivo)}</p>`;
  alvo.innerHTML = `<section class="git-painel"><h2>Pull requests <button class="botao mini" id="gitRecarregarGh" title="Consultar o GitHub de novo">⟳</button></h2>${prs}</section>
    <section class="git-painel"><h2>GitHub Actions</h2>${execucoes}</section>`;
  $('#gitRecarregarGh').onclick = () => carregarGitHub(true);
}

export function ligarCommits(raiz) {
  raiz.querySelectorAll('[data-commit]').forEach((li) => {
    li.onclick = (e) => {
      if (e.target.closest('[data-abrir-spec]')) return;
      abrirCommit(li.dataset.commit);
    };
  });
  raiz.querySelectorAll('[data-abrir-spec]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      ctx.abrirDetalhe(b.dataset.abrirSpec);
    };
  });
}

// Commits de uma spec: mensagem "spec NNN" ou na branch da spec.
export function htmlCommitsDaSpec(spec) {
  const d = dadosGit();
  if (!d?.disponivel) return '<p class="vazio">Carregando git…</p>';
  const branch = spec.branch ?? spec.id;
  const lista = d.commits.filter((c) => c.spec === spec.numero || c.refs.some((r) => r.replace(/^HEAD -> /, '') === branch));
  if (!lista.length) return '<p class="vazio">Nenhum commit desta spec entre os últimos carregados.</p>';
  return `<ol class="linha-tempo compacta">${lista.slice(0, 12).map(htmlCommit).join('')}</ol>`;
}

async function abrirCommit(hash) {
  try {
    const c = await ctx.api(`/api/projetos/${ctx.estado.indice}/git/commits/${hash}`);
    // Link para o remoto só se o commit já foi enviado (senão daria 404).
    const publicado = git.dados?.commits.find((x) => x.hash === c.hash)?.publicado;
    const web = publicado ? git.dados?.remoto?.web : null;
    $('#tituloCommit').textContent = c.assunto;
    $('#corpoCommit').innerHTML = `
      <div class="commit-meta"><code>${esc(c.hash.slice(0, 12))}</code> ${esc(c.autor)} · ${new Date(c.data).toLocaleString('pt-BR')}
        ${web ? ` · <a href="${esc(web)}/commit/${esc(c.hash)}" target="_blank" rel="noopener">ver no remoto ↗</a>` : publicado === false ? ' · <span class="pub nao">ainda não enviado</span>' : ''}</div>
      <div class="commit-chips">${chipsRefs(c.refs)}</div>
      ${c.corpo ? `<pre class="commit-mensagem">${esc(c.corpo)}</pre>` : ''}
      <h3>${c.arquivos.length} arquivo(s)</h3>
      <ul class="arquivos-git">${c.arquivos.map((a) => `<li><span class="ins">${a.insercoes ?? 'bin'}</span> <span class="rem">${a.remocoes ?? ''}</span> ${esc(a.caminho)}</li>`).join('')}</ul>
      <h3>Diff${c.diffCortado ? ' (cortado — muito grande)' : ''}</h3>
      <pre class="diff">${c.diff.split('\n').map((l) => {
        const cls = l.startsWith('+++') || l.startsWith('---') ? 'd-arq' : l.startsWith('+') ? 'd-ins' : l.startsWith('-') ? 'd-rem' : l.startsWith('@@') ? 'd-bloco' : l.startsWith('diff --git') ? 'd-cab' : '';
        return `<span class="${cls}">${esc(l) || ' '}</span>`;
      }).join('')}</pre>`;
    $('#dialogoCommit').showModal();
    $('#corpoCommit').scrollTop = 0;
  } catch (erro) {
    ctx.avisar(erro.message);
  }
}
