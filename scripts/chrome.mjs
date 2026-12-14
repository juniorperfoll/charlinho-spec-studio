// Abre um Chrome sem janela e devolve um cliente simples do DevTools Protocol.
// Usado pelos geradores de mídia (GIF, vídeo e prints do README).
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function abrirChrome({ largura = 1280, altura = 800, escala = 1, extras = [] } = {}) {
  const perfil = await mkdtemp(join(tmpdir(), 'charlinho-chrome-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--user-data-dir=${perfil}`, '--remote-debugging-port=0',
    `--window-size=${largura},${altura}`, `--force-device-scale-factor=${escala}`,
    '--hide-scrollbars', '--no-first-run', ...extras, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const endereco = await new Promise((resolve, reject) => {
    let texto = '';
    chrome.stderr.on('data', (d) => {
      texto += d;
      const m = texto.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    chrome.on('exit', () => reject(new Error(`Chrome não abriu (${CHROME}). Defina CHROME=/caminho/do/chrome.`)));
  });
  const base = endereco.replace(/^ws:/, 'http:').replace(/\/devtools\/.*/, '');
  const alvo = (await (await fetch(`${base}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pendentes = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pendentes.has(d.id)) {
      pendentes.get(d.id)(d);
      pendentes.delete(d.id);
    }
    if (d.method === 'Runtime.exceptionThrown') console.error('Erro na página:', d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  };
  const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pendentes.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Runtime.enable');
  await cmd('Page.enable');

  const avaliar = async (expressao) => {
    const r = await cmd('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  const esperar = async (expressao, limiteMs = 15_000) => {
    const fim = Date.now() + limiteMs;
    while (Date.now() < fim) {
      if (await avaliar(expressao).catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Tempo esgotado esperando: ${expressao}`);
  };
  return {
    cmd,
    avaliar,
    esperar,
    abrir: (url) => cmd('Page.navigate', { url }),
    print: async () => Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'),
    fechar: async () => {
      ws.close();
      chrome.kill();
      await rm(perfil, { recursive: true, force: true }).catch(() => {});
    },
  };
}
