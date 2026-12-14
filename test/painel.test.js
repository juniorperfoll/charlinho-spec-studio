import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { request } from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerProjeto, lerTarefas } from '../src/leitor.js';
import { alternarTarefaTexto, definirStatusTexto } from '../src/editor.js';
import { criarServidor } from '../src/servidor.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'projeto');

async function copiaFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'painel-'));
  await cp(FIXTURE, dir, { recursive: true });
  return dir;
}

test('lê tarefas com fase, [P] e história', () => {
  const t = lerTarefas('## Phase 1: Setup\n- [X] T001 a\n- [ ] T002 [P] [US1] b\n');
  assert.deepEqual(t.map((x) => [x.id, x.feita, x.paralela, x.historia, x.fase, x.descricao]), [
    ['T001', true, false, null, 'Phase 1: Setup', 'a'],
    ['T002', false, true, 'US1', 'Phase 1: Setup', 'b'],
  ]);
});

test('deriva fase, progresso, checklists e spec ativa', async () => {
  const p = await lerProjeto(FIXTURE);
  assert.equal(p.specAtiva, '002-rascunho');
  const [a, b] = p.specs;
  assert.equal(a.fase, 'implementando');
  assert.deepEqual(a.progresso, { total: 3, feitas: 1 });
  assert.deepEqual(a.checklists, [{ nome: 'requirements.md', total: 2, feitos: 1 }]);
  assert.equal(a.sessoesClarificacao, 1);
  assert.equal(b.fase, 'especificada');
  assert.equal(b.pendenciasClarificacao, 1);
});

test('alterna tarefa e define status preservando o resto', () => {
  const texto = '- [ ] T001 a\n- [ ] T0010 b\n';
  assert.equal(alternarTarefaTexto(texto, 'T001', true), '- [X] T001 a\n- [ ] T0010 b\n');
  assert.throws(() => alternarTarefaTexto(texto, 'T999', true));
  assert.equal(definirStatusTexto('# T\n\n**Status**: Draft\n', 'Planejada'), '# T\n\n**Status**: Planejada\n');
  assert.throws(() => definirStatusTexto('x', 'Qualquer'));
});

test('API grava tarefa e recusa caminho fora da spec e host externo', async (t) => {
  const raiz = await copiaFixture();
  const servidor = criarServidor([{ nome: 'teste', caminho: raiz }]);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => servidor.close(r)));
  const base = `http://localhost:${servidor.address().port}`;

  const r = await fetch(`${base}/api/projetos/0/specs/001-exemplo/tarefas/T002`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ feita: true }),
  });
  assert.equal(r.status, 200);
  assert.match(await readFile(join(raiz, 'specs/001-exemplo/tasks.md'), 'utf8'), /- \[X\] T002/);

  const semJson = await fetch(`${base}/api/projetos/0/specs/001-exemplo/status`, { method: 'POST', body: '{"status":"Planejada"}' });
  assert.equal(semJson.status, 415);

  const fora = await fetch(`${base}/api/projetos/0/specs/001-exemplo/arquivo?nome=${encodeURIComponent('../../../etc/passwd')}`);
  assert.equal(fora.status, 400);
  const outraSpec = await fetch(`${base}/api/projetos/0/specs/..%2F..%2F/arquivo?nome=spec.md`);
  assert.equal(outraSpec.status, 404);

  const externo = await new Promise((ok, falha) =>
    request({ port: servidor.address().port, host: '127.0.0.1', path: '/api/projetos', headers: { host: 'malicioso.com' } }, (res) => {
      res.resume();
      ok(res.statusCode);
    }).on('error', falha).end(),
  );
  assert.equal(externo, 403);
});

test('sessão: envia comando, responde permissão e pergunta pelo painel', async (t) => {
  const { GerenciadorSessoes } = await import('../src/sessoes.js');
  const raiz = await copiaFixture();
  const diretorio = await mkdtemp(join(tmpdir(), 'sessoes-'));
  const sessoes = new GerenciadorSessoes({ diretorio, binario: join(dirname(FIXTURE), 'claude-falso.js') });
  const servidor = criarServidor([{ nome: 'teste', caminho: raiz }], { sessoes });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => servidor.close(r)));
  const base = `http://localhost:${servidor.address().port}`;
  const postar = (caminho, corpo) =>
    fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }).then(async (r) => ({ status: r.status, corpo: await r.json() }));
  const esperarEvento = async (id, tipo, n = 1) => {
    for (let i = 0; i < 100; i++) {
      const s = await fetch(`${base}/api/sessoes/${id}`).then((r) => r.json());
      if (s.eventos.filter((e) => e.tipo === tipo).length >= n) return s;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error(`evento ${tipo} não chegou`);
  };

  const invalida = await postar('/api/sessoes', { projeto: 0, spec: '001-exemplo', modoPermissao: 'qualquer', texto: '/speckit-plan' });
  assert.equal(invalida.status, 400);

  const { corpo: criada } = await postar('/api/sessoes', { projeto: 0, spec: '001-exemplo', modoPermissao: 'default', texto: '/speckit-plan' });
  let s = await esperarEvento(criada.id, 'permissao');
  assert.equal(s.estado, 'aguardando');
  const permissao = s.eventos.find((e) => e.tipo === 'permissao');
  assert.equal(permissao.resumo, 'pnpm test');

  assert.equal((await postar(`/api/sessoes/${criada.id}/pedidos/${permissao.idPedido}`, { permitir: true })).status, 200);
  assert.equal((await postar(`/api/sessoes/${criada.id}/pedidos/${permissao.idPedido}`, { permitir: true })).status, 409);

  s = await esperarEvento(criada.id, 'pergunta');
  const pergunta = s.eventos.find((e) => e.tipo === 'pergunta');
  await postar(`/api/sessoes/${criada.id}/pedidos/${pergunta.idPedido}`, { permitir: true, respostas: { 'Qual cor?': 'Verde' } });

  s = await esperarEvento(criada.id, 'fim');
  assert.equal(s.estado, 'ociosa');
  assert.ok(s.eventos.some((e) => e.tipo === 'assistente' && e.texto === 'resposta: Verde'));
  assert.ok(s.eventos.some((e) => e.tipo === 'resultado' && e.texto === 'allow'));
  assert.equal(s.claudeSessionId, 'sessao-falsa-1');

  // Encerra e continua: o painel retoma com --resume.
  await postar(`/api/sessoes/${criada.id}/encerrar`, {});
  await esperarEvento(criada.id, 'sistema', 2);
  await postar(`/api/sessoes/${criada.id}/mensagens`, { texto: 'continua' });
  s = await esperarEvento(criada.id, 'permissao', 2);
  assert.ok(s.eventos.some((e) => e.tipo === 'assistente' && e.texto === 'recebi: continua'));
  assert.equal((await fetch(`${base}/api/sessoes?projeto=0`).then((r) => r.json())).length, 1);

  const externa = await fetch(`${base}/api/sessoes`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://malicioso.com' }, body: '{}' });
  assert.equal(externa.status, 403);
});

test('projetos: adiciona, recusa inválidos, descobre, renomeia, reordena e remove pela API', async (t) => {
  const { RegistroProjetos } = await import('../src/projetos.js');
  const { mkdir } = await import('node:fs/promises');
  const base = await mkdtemp(join(tmpdir(), 'base-'));
  await cp(FIXTURE, join(base, 'alfa'), { recursive: true });
  await cp(FIXTURE, join(base, 'beta'), { recursive: true });
  await mkdir(join(base, 'sem-spec-kit'));
  const arquivo = join(base, 'projetos.json');
  const registro = new RegistroProjetos([], { arquivo });
  const servidor = criarServidor(registro, { sessoes: new (await import('../src/sessoes.js')).GerenciadorSessoes({ diretorio: await mkdtemp(join(tmpdir(), 's-')) }) });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => servidor.close(r)));
  const url = `http://localhost:${servidor.address().port}`;
  const postar = (caminho, corpo) =>
    fetch(`${url}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }).then(async (r) => ({ status: r.status, corpo: await r.json() }));

  assert.deepEqual(await fetch(`${url}/api/projetos`).then((r) => r.json()), []);
  assert.equal((await postar('/api/projetos', { caminho: join(base, 'nao-existe') })).status, 404);
  assert.equal((await postar('/api/projetos', { caminho: join(base, 'sem-spec-kit') })).status, 422);
  assert.equal((await postar('/api/projetos', { caminho: '' })).status, 400);

  const alfa = await postar('/api/projetos', { caminho: join(base, 'alfa'), nome: 'Alfa' });
  assert.equal(alfa.status, 200);
  assert.equal(alfa.corpo.indice, 0);
  assert.equal((await postar('/api/projetos', { caminho: join(base, 'alfa') + '/' })).status, 409);

  const achados = await fetch(`${url}/api/descobrir?base=${encodeURIComponent(base)}`).then((r) => r.json());
  assert.deepEqual(achados.projetos.map((p) => [p.nome, p.jaAdicionado, p.totalSpecs]), [['alfa', true, 2], ['beta', false, 2]]);

  await postar('/api/projetos', { caminho: join(base, 'beta') });
  await postar('/api/projetos/1/renomear', { nome: 'Beta' });
  await postar('/api/projetos/1/mover', { direcao: -1 });
  let lista = await fetch(`${url}/api/projetos`).then((r) => r.json());
  assert.deepEqual(lista.map((p) => p.nome), ['Beta', 'Alfa']);
  assert.equal((await fetch(`${url}/api/projetos/1`).then((r) => r.json())).specs.length, 2);

  assert.equal((await postar('/api/projetos/0/remover', {})).status, 200);
  lista = await fetch(`${url}/api/projetos`).then((r) => r.json());
  assert.deepEqual(lista.map((p) => p.nome), ['Alfa']);
  const salvo = JSON.parse(await readFile(arquivo, 'utf8'));
  assert.deepEqual(salvo, [{ nome: 'Alfa', caminho: join(base, 'alfa') }]);
});

test('git: lê status, log, limpa credencial do remoto e monta URL web', async () => {
  const { lerStatusPorcelana, lerLog, limparUrlRemoto, urlWeb } = await import('../src/git.js');
  const st = lerStatusPorcelana([
    '# branch.oid abc', '# branch.head 003-x', '# branch.upstream origin/003-x', '# branch.ab +2 -1',
    '1 M. N... 100644 100644 100644 a b src/a.js', '1 .M N... 100644 100644 100644 a b src/b.js', '? novo.txt',
  ].join('\n'));
  assert.deepEqual([st.branch, st.upstream, st.aFrente, st.atras, st.preparados.length, st.modificados.length, st.naoRastreados[0].caminho], ['003-x', 'origin/003-x', 2, 1, 1, 1, 'novo.txt']);
  const log = lerLog('\x1eaaa\x1fa1\x1fAna\x1f2026-12-01T10:00:00Z\x1fspec 003: faz algo\x1fHEAD -> main, origin/main\x1fp1\n\n 3 files changed, 10 insertions(+), 2 deletions(-)');
  assert.deepEqual([log[0].spec, log[0].refs, log[0].arquivos, log[0].insercoes, log[0].remocoes], ['003', ['HEAD -> main', 'origin/main'], 3, 10, 2]);
  assert.equal(limparUrlRemoto('https://x-access-token:SEGREDO@github.com/o/r.git'), 'https://github.com/o/r.git');
  assert.equal(urlWeb('git@github.com:o/r.git'), 'https://github.com/o/r');
  assert.equal(urlWeb('https://token@gitlab.com/g/r.git'), 'https://gitlab.com/g/r');
});

test('git: API lista commits, detalhe com diff e recusa hash inválido', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const raiz = await copiaFixture();
  const g = (...a) => execFileSync('git', ['-C', raiz, ...a], { env: { ...process.env, GIT_AUTHOR_NAME: 'Teste', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 'Teste', GIT_COMMITTER_EMAIL: 't@t' } });
  g('init', '-q', '-b', 'main');
  g('add', '.');
  g('commit', '-q', '-m', 'spec 001: primeira versão');
  const servidor = criarServidor([{ nome: 'teste', caminho: raiz }]);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => servidor.close(r)));
  const base = `http://localhost:${servidor.address().port}`;
  const d = await fetch(`${base}/api/projetos/0/git`).then((r) => r.json());
  assert.equal(d.status.branch, 'main');
  assert.equal(d.commits.length, 1);
  assert.equal(d.commits[0].spec, '001');
  assert.equal(d.commits[0].publicado, null); // sem remoto
  const c = await fetch(`${base}/api/projetos/0/git/commits/${d.commits[0].hash}`).then((r) => r.json());
  assert.ok(c.arquivos.some((a) => a.caminho === 'specs/001-exemplo/tasks.md'));
  assert.match(c.diff, /\+- \[X\] T001/);
  assert.equal((await fetch(`${base}/api/projetos/0/git/commits/zzzzzzz`)).status, 404);
  assert.equal((await fetch(`${base}/api/projetos/0/git?ref=${encodeURIComponent('main;rm')}`)).status, 400);
});

test('docker: traduz estados, lê ps nos dois formatos e filtra eventos do projeto', async () => {
  const { estadoDoServico, lerPs, Docker } = await import('../src/docker.js');
  assert.equal(estadoDoServico(undefined), 'pendente');
  assert.equal(estadoDoServico({ State: 'running', Health: '' }), 'rodando');
  assert.equal(estadoDoServico({ State: 'running', Health: 'starting' }), 'iniciando');
  assert.equal(estadoDoServico({ State: 'running', Health: 'healthy' }), 'saudavel');
  assert.equal(estadoDoServico({ State: 'running', Health: 'unhealthy' }), 'erro');
  assert.equal(estadoDoServico({ State: 'exited', ExitCode: 0 }), 'parado');
  assert.equal(estadoDoServico({ State: 'exited', ExitCode: 137 }), 'erro');
  assert.deepEqual(lerPs('{"Service":"a"}\n{"Service":"b"}').map((c) => c.Service), ['a', 'b']);
  assert.deepEqual(lerPs('[{"Service":"a"}]').map((c) => c.Service), ['a']);
  assert.deepEqual(lerPs(''), []);

  const emitidos = [];
  const d = new Docker({ emitir: (m) => emitidos.push(m), projetos: () => [{ caminho: '/proj/a' }] });
  d.acompanhar = async () => {}; // sem docker real
  const evento = (acao, pasta, servico, extra = {}) => d.tratarEvento({ Action: acao, Actor: { Attributes: { 'com.docker.compose.project.working_dir': pasta, 'com.docker.compose.service': servico, ...extra } } });
  evento('exec_create: pg_isready', '/proj/a', 'postgres'); // healthcheck: ignora
  evento('start', '/outro', 'x'); // outro projeto: ignora
  evento('start', '/proj/a', 'db', { 'com.docker.compose.oneoff': 'True' }); // docker compose run: ignora
  assert.equal(emitidos.length, 0);
  evento('create', '/proj/a', 'postgres');
  evento('start', '/proj/a', 'keycloak');
  assert.equal(emitidos.length, 1);
  assert.deepEqual([emitidos[0].fase, emitidos[0].origem, emitidos[0].projeto], ['inicio', 'externo', 0]);
  assert.deepEqual(d.trabalhos.get('/proj/a').alvo, ['postgres', 'keycloak']);
  d.encerrar();
});

test('specify: inspeciona, exige confirmação em pasta não vazia, inicializa e adiciona ao painel', async (t) => {
  const { writeFile, mkdir } = await import('node:fs/promises');
  const { RegistroProjetos } = await import('../src/projetos.js');
  process.env.SPECIFY_BIN = join(dirname(FIXTURE), 'specify-falso.js');
  t.after(() => delete process.env.SPECIFY_BIN);
  const base = await mkdtemp(join(tmpdir(), 'init-'));
  await mkdir(join(base, 'existente'));
  await writeFile(join(base, 'existente', 'README.md'), '# oi');
  await mkdir(join(base, 'ja-tem', '.specify'), { recursive: true });
  const registro = new RegistroProjetos([]);
  const servidor = criarServidor(registro);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => servidor.close(r)));
  const url = `http://localhost:${servidor.address().port}`;
  const postar = (corpo) => fetch(`${url}/api/specify/init`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }).then(async (r) => ({ status: r.status, corpo: await r.json() }));
  const esperarProjetos = async (n) => {
    for (let i = 0; i < 100; i++) {
      const l = await fetch(`${url}/api/projetos`).then((r) => r.json());
      if (l.length >= n) return l;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error('projeto não foi adicionado');
  };

  assert.equal((await fetch(`${url}/api/specify`).then((r) => r.json())).versao, '9.9.9');
  const s = await fetch(`${url}/api/specify/inspecionar?caminho=${encodeURIComponent(join(base, 'existente'))}`).then((r) => r.json());
  assert.deepEqual([s.vazia, s.arquivos, s.temSpecKit], [false, 1, false]);

  assert.equal((await postar({ caminho: join(base, 'existente') })).status, 428);
  assert.equal((await postar({ caminho: join(base, 'ja-tem') })).status, 409);
  assert.equal((await postar({ caminho: base, modo: 'nova', nome: '../fora' })).status, 400);
  assert.equal((await postar({ caminho: join(base, 'existente'), integracao: 'claude; rm -rf', forcar: true })).status, 400);

  const r = await postar({ caminho: join(base, 'existente'), forcar: true, integracao: 'claude', git: false });
  assert.equal(r.status, 200);
  assert.match(r.corpo.comando, /init --here --force --integration claude --script sh --branch-numbering sequential --no-git/);
  let lista = await esperarProjetos(1);
  assert.equal(lista[0].caminho, join(base, 'existente'));

  const nova = await postar({ caminho: base, modo: 'nova', nome: 'projeto-novo', adicionar: true, numeracao: 'timestamp' });
  assert.equal(nova.status, 200);
  lista = await esperarProjetos(2);
  assert.equal(lista[1].nome, 'projeto-novo');
  const argumentos = JSON.parse(await readFile(join(base, 'projeto-novo', '.specify', 'argumentos.json'), 'utf8'));
  assert.deepEqual(argumentos.slice(0, 2), ['init', 'projeto-novo']);
  assert.ok(argumentos.includes('timestamp'));
});
