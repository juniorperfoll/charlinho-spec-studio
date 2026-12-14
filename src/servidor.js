// Servidor local do painel: API JSON, eventos (SSE) e arquivos estáticos.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, watch } from 'node:fs';
import { join, resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerProjeto, FASES } from './leitor.js';
import { lerGit, lerPainelGit, lerCommit, buscarRemoto, lerGitHub } from './git.js';
import { alternarTarefa, definirStatus, ErroPainel, STATUS_PERMITIDOS } from './editor.js';
import { GerenciadorSessoes, MODOS_PERMISSAO } from './sessoes.js';
import { RegistroProjetos } from './projetos.js';
import { Docker } from './docker.js';
import { Specify } from './specify.js';

const RAIZ_PAINEL = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLICO = join(RAIZ_PAINEL, 'public');
// Bibliotecas de terceiros servidas a partir de node_modules (lista fechada).
const FORNECEDORES = { 'vendor/phaser.min.js': join(RAIZ_PAINEL, 'node_modules', 'phaser', 'dist', 'phaser.min.js') };
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const RE_NOME = /^[\w.-]+$/;
const RE_ID = '([0-9a-f-]{36})';
export const COMANDOS = ['speckit-specify', 'speckit-clarify', 'speckit-plan', 'speckit-tasks', 'speckit-analyze', 'speckit-implement', 'speckit-converge', 'speckit-checklist', 'speckit-constitution'];
const RE_ARQUIVO = /^((contracts|checklists)\/)?[\w.-]+\.md$/;

export const ARQUIVO_PROJETOS = join(RAIZ_PAINEL, 'projetos.json');

function responderJson(res, codigo, corpo) {
  res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(corpo));
}

async function lerCorpo(req) {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new ErroPainel(415, 'Use application/json');
  let texto = '';
  for await (const parte of req) {
    texto += parte;
    if (texto.length > 10_000) throw new ErroPainel(413, 'Corpo grande demais');
  }
  try {
    return JSON.parse(texto || '{}');
  } catch {
    throw new ErroPainel(400, 'JSON inválido');
  }
}

export function criarServidor(projetosOuRegistro, { sessoes, monitorDocker = false } = {}) {
  const registro = projetosOuRegistro instanceof RegistroProjetos ? projetosOuRegistro : new RegistroProjetos(projetosOuRegistro);
  const clientes = new Set();
  const emitir = (mensagem) => {
    const linha = `data: ${JSON.stringify(mensagem)}\n\n`;
    for (const res of clientes) res.write(linha);
  };
  const avisar = (indice) => emitir({ tipo: 'projeto', projeto: indice });
  const gerenciador = sessoes ?? new GerenciadorSessoes({ diretorio: join(RAIZ_PAINEL, 'dados', 'sessoes') });
  gerenciador.emitir = emitir;

  // Observa specs/ e .specify/ de cada projeto; agrupa rajadas de eventos.
  // Recriado sempre que a lista de projetos muda (índices podem mudar).
  let observadores = [];
  const observar = () => {
    observadores.forEach((o) => o.close());
    observadores = [];
    registro.lista.forEach((p, indice) => {
      let espera = null;
      for (const sub of ['specs', '.specify']) {
        const dir = join(p.caminho, sub);
        if (!existsSync(dir)) continue;
        try {
          observadores.push(
            watch(dir, { recursive: true }, () => {
              clearTimeout(espera);
              espera = setTimeout(() => avisar(indice), 250);
            }),
          );
        } catch {
          /* pasta sem permissão de leitura: segue sem atualização ao vivo */
        }
      }
      // Git: commits, checkout, push, fetch e merge mexem em HEAD, logs e refs.
      // Não observa o índice nem objects (mudam demais).
      let esperaGit = null;
      const avisarGit = () => {
        clearTimeout(esperaGit);
        esperaGit = setTimeout(() => {
          emitir({ tipo: 'git', projeto: indice });
          avisar(indice);
        }, 400);
      };
      for (const [alvo, recursivo] of [['.git/HEAD', false], ['.git/logs', true], ['.git/refs', true], ['.git/packed-refs', false], ['.git/FETCH_HEAD', false]]) {
        const caminho = join(p.caminho, alvo);
        if (!existsSync(caminho)) continue;
        try {
          observadores.push(watch(caminho, { recursive: recursivo }, avisarGit));
        } catch {
          /* ignora */
        }
      }
    });
  };
  observar();
  registro.aoMudar = () => {
    observar();
    gerenciador.associarProjetos(registro.lista);
    emitir({ tipo: 'projetos', projetos: registro.resumo() });
  };

  const projetoPorIndice = (texto) => registro.obter(texto);
  const docker = new Docker({ emitir, projetos: () => registro.lista });
  const specify = new Specify({ emitir });
  if (monitorDocker) docker.iniciarMonitor();
  const validarSpec = (p, spec) => {
    if (!RE_NOME.test(spec) || !existsSync(join(p.caminho, 'specs', spec))) throw new ErroPainel(404, 'Spec não encontrada');
    return spec;
  };

  const rotas = [
    ['GET', /^\/api\/projetos$/, async () => registro.resumo()],
    [
      'POST',
      /^\/api\/projetos$/,
      async (_m, _url, req) => {
        const corpo = await lerCorpo(req);
        return registro.adicionar({ caminho: corpo.caminho, nome: corpo.nome });
      },
    ],
    ['POST', /^\/api\/projetos\/(\d+)\/renomear$/, async ([i], _url, req) => {
      const corpo = await lerCorpo(req);
      await registro.renomear(i, corpo.nome);
      return { ok: true };
    }],
    ['POST', /^\/api\/projetos\/(\d+)\/mover$/, async ([i], _url, req) => {
      const corpo = await lerCorpo(req);
      await registro.mover(i, Number(corpo.direcao));
      return { ok: true };
    }],
    ['POST', /^\/api\/projetos\/(\d+)\/remover$/, async ([i], _url, req) => {
      await lerCorpo(req);
      const p = registro.obter(i);
      gerenciador.encerrarDoProjeto(p.caminho);
      await registro.remover(i);
      return { ok: true };
    }],
    ['GET', /^\/api\/projetos\/(\d+)\/git$/, async ([i], url) => {
      const ref = url.searchParams.get('ref');
      if (ref && ref !== '--all' && !/^[\w./-]+$/.test(ref)) throw new ErroPainel(400, 'Referência inválida');
      const limite = Math.min(300, Math.max(10, Number(url.searchParams.get('limite') ?? 80)));
      return lerPainelGit(projetoPorIndice(i).caminho, { limite, ref: ref || '--all' });
    }],
    ['GET', /^\/api\/projetos\/(\d+)\/git\/commits\/([0-9a-f]{7,40})$/, async ([i, hash]) => lerCommit(projetoPorIndice(i).caminho, hash)],
    ['GET', /^\/api\/projetos\/(\d+)\/git\/github$/, async ([i], url) => lerGitHub(projetoPorIndice(i).caminho, { forcar: url.searchParams.has('forcar') })],
    ['POST', /^\/api\/projetos\/(\d+)\/git\/fetch$/, async ([i], _url, req) => {
      await lerCorpo(req);
      return buscarRemoto(projetoPorIndice(i).caminho);
    }],
    ['GET', /^\/api\/projetos\/(\d+)\/docker$/, async ([i]) => docker.estado(projetoPorIndice(i).caminho)],
    ['POST', /^\/api\/projetos\/(\d+)\/docker\/(subir|parar)$/, async ([i, acao], _url, req) => {
      const corpo = await lerCorpo(req);
      const servicos = Array.isArray(corpo.servicos) ? corpo.servicos.map(String) : [];
      return docker.executar(projetoPorIndice(i).caminho, acao, servicos);
    }],
    ['GET', /^\/api\/specify$/, async () => specify.verificar()],
    ['GET', /^\/api\/specify\/inspecionar$/, async (_m, url) =>
      specify.inspecionar(url.searchParams.get('caminho') ?? '', { modo: url.searchParams.get('modo') ?? 'existente', nome: url.searchParams.get('nome') ?? '' })],
    ['POST', /^\/api\/specify\/init$/, async (_m, _url, req) => {
      const corpo = await lerCorpo(req);
      return specify.inicializar(corpo, { aoConcluir: (caminho) => registro.adicionar({ caminho, nome: corpo.nomeProjeto }) });
    }],
    ['GET', /^\/api\/specify\/execucoes\/([0-9a-f-]{36})$/, async ([id]) => specify.obter(id)],
    ['GET', /^\/api\/descobrir$/, async (_m, url) => {
      const base = url.searchParams.get('base');
      if (!base) return { sugestoes: registro.basesSugeridas() };
      return { sugestoes: registro.basesSugeridas(), ...(await registro.descobrir(base)) };
    }],
    ['GET', /^\/api\/meta$/, async () => ({ fases: FASES, status: STATUS_PERMITIDOS, comandos: COMANDOS, modosPermissao: MODOS_PERMISSAO })],
    ['GET', /^\/api\/sessoes$/, async (_m, url) => gerenciador.listar(url.searchParams.has('projeto') ? Number(url.searchParams.get('projeto')) : undefined)],
    [
      'POST',
      /^\/api\/sessoes$/,
      async (_m, _url, req) => {
        const corpo = await lerCorpo(req);
        const indice = Number(corpo.projeto);
        const p = projetoPorIndice(indice);
        if (corpo.spec) validarSpec(p, corpo.spec);
        const texto = String(corpo.texto ?? '').trim();
        if (!texto) throw new ErroPainel(400, 'Informe o comando ou a mensagem');
        const sessao = await gerenciador.criar({ projeto: indice, caminho: p.caminho, spec: corpo.spec ?? null, modoPermissao: String(corpo.modoPermissao ?? 'default'), texto });
        return sessao.resumo();
      },
    ],
    ['GET', new RegExp(`^/api/sessoes/${RE_ID}$`), async ([id]) => {
      const s = gerenciador.obter(id);
      return { ...s.resumo(), eventos: s.eventos };
    }],
    ['POST', new RegExp(`^/api/sessoes/${RE_ID}/mensagens$`), async ([id], _url, req) => {
      const corpo = await lerCorpo(req);
      await gerenciador.obter(id).enviarMensagem(String(corpo.texto ?? ''));
      return { ok: true };
    }],
    ['POST', new RegExp(`^/api/sessoes/${RE_ID}/pedidos/([\\w-]+)$`), async ([id, pedido], _url, req) => {
      const corpo = await lerCorpo(req);
      await gerenciador.obter(id).responder(pedido, {
        permitir: Boolean(corpo.permitir),
        lembrar: Boolean(corpo.lembrar),
        respostas: corpo.respostas && typeof corpo.respostas === 'object' ? corpo.respostas : undefined,
        motivo: corpo.motivo ? String(corpo.motivo) : undefined,
      });
      return { ok: true };
    }],
    ['POST', new RegExp(`^/api/sessoes/${RE_ID}/interromper$`), async ([id], _url, req) => {
      await lerCorpo(req);
      gerenciador.obter(id).interromper();
      return { ok: true };
    }],
    ['POST', new RegExp(`^/api/sessoes/${RE_ID}/encerrar$`), async ([id], _url, req) => {
      await lerCorpo(req);
      gerenciador.obter(id).encerrar();
      return { ok: true };
    }],
    [
      'GET',
      /^\/api\/projetos\/(\d+)$/,
      async ([i]) => {
        const p = projetoPorIndice(i);
        const projeto = await lerProjeto(p.caminho);
        const git = await lerGit(p.caminho, projeto.specs.map((s) => s.branch ?? s.id));
        return { indice: Number(i), nome: p.nome, caminho: p.caminho, ...projeto, git };
      },
    ],
    [
      'GET',
      /^\/api\/projetos\/(\d+)\/specs\/([^/]+)\/arquivo$/,
      async ([i, spec], url) => {
        const p = projetoPorIndice(i);
        validarSpec(p, spec);
        const nome = url.searchParams.get('nome') ?? '';
        if (!RE_ARQUIVO.test(nome)) throw new ErroPainel(400, 'Arquivo inválido');
        try {
          return { nome, conteudo: await readFile(join(p.caminho, 'specs', spec, nome), 'utf8') };
        } catch {
          throw new ErroPainel(404, 'Arquivo não encontrado');
        }
      },
    ],
    [
      'GET',
      /^\/api\/projetos\/(\d+)\/constituicao$/,
      async ([i]) => {
        const p = projetoPorIndice(i);
        try {
          return { nome: 'constitution.md', conteudo: await readFile(join(p.caminho, '.specify', 'memory', 'constitution.md'), 'utf8') };
        } catch {
          throw new ErroPainel(404, 'Constituição não encontrada');
        }
      },
    ],
    [
      'POST',
      /^\/api\/projetos\/(\d+)\/specs\/([^/]+)\/tarefas\/(T\d+)$/,
      async ([i, spec, tarefa], _url, req) => {
        const p = projetoPorIndice(i);
        const corpo = await lerCorpo(req);
        await alternarTarefa(p.caminho, validarSpec(p, spec), tarefa, Boolean(corpo.feita));
        return { ok: true };
      },
    ],
    [
      'POST',
      /^\/api\/projetos\/(\d+)\/specs\/([^/]+)\/status$/,
      async ([i, spec], _url, req) => {
        const p = projetoPorIndice(i);
        const corpo = await lerCorpo(req);
        await definirStatus(p.caminho, validarSpec(p, spec), String(corpo.status ?? ''));
        return { ok: true };
      },
    ],
  ];

  const servidor = createServer(async (req, res) => {
    // Só aceita acesso local (evita DNS rebinding).
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
      res.writeHead(403).end();
      return;
    }
    // Recusa requisições vindas de páginas de outra origem.
    const origem = req.headers.origin;
    if (origem && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origem)) {
      res.writeHead(403).end();
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/eventos') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': ok\n\n');
        clientes.add(res);
        req.on('close', () => clientes.delete(res));
        return;
      }
      for (const [metodo, re, tratar] of rotas) {
        const m = url.pathname.match(re);
        if (m && req.method === metodo) {
          responderJson(res, 200, await tratar(m.slice(1).map(decodeURIComponent), url, req));
          return;
        }
      }
      if (url.pathname.startsWith('/api/')) throw new ErroPainel(404, 'Rota não encontrada');
      const arquivo = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const caminhoFornecedor = FORNECEDORES[arquivo];
      if (!caminhoFornecedor && (!/^[\w.-]+$/.test(arquivo) || !TIPOS[extname(arquivo)])) throw new ErroPainel(404, 'Não encontrado');
      const conteudo = await readFile(caminhoFornecedor ?? join(PUBLICO, arquivo)).catch(() => {
        throw new ErroPainel(404, 'Não encontrado');
      });
      res.writeHead(200, { 'content-type': TIPOS[extname(arquivo)] });
      res.end(conteudo);
    } catch (erro) {
      const codigo = erro instanceof ErroPainel ? erro.codigoHttp : 500;
      if (codigo === 500) console.error(erro);
      responderJson(res, codigo, { erro: erro instanceof ErroPainel ? erro.message : 'Erro interno' });
    }
  });
  servidor.on('close', () => {
    observadores.forEach((o) => o.close());
    gerenciador.encerrarTodas();
    docker.encerrar();
    for (const res of clientes) res.end();
  });
  return servidor;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const projetos = await RegistroProjetos.carregar({ argumentos: process.argv.slice(2), arquivo: ARQUIVO_PROJETOS });
  const porta = Number(process.env.PORTA ?? 4321);
  const sessoes = new GerenciadorSessoes({ diretorio: join(RAIZ_PAINEL, 'dados', 'sessoes') });
  await sessoes.carregar();
  sessoes.associarProjetos(projetos.lista);
  const servidor = criarServidor(projetos, { sessoes, monitorDocker: true });
  const sair = () => (sessoes.encerrarTodas(), process.exit(0));
  process.on('SIGINT', sair);
  process.on('SIGTERM', sair);
  servidor.listen(porta, '127.0.0.1', () => {
    console.log(`Charlinho Spec Studio em http://localhost:${porta}`);
    projetos.lista.forEach((p) => console.log(`  • ${p.nome}: ${p.caminho}`));
    if (projetos.lista.length === 0) console.log('  Nenhum projeto ainda: adicione pela interface (botão Projetos).');
  });
}
