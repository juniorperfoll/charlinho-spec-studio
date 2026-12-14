#!/usr/bin/env node
// Gera docs/charlinho.gif gravando as animações reais do Charlinho num Chrome sem janela.
// Uso: npm run gif   (CHROME=/caminho/do/chrome para outro navegador)
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = join(RAIZ, 'docs', 'charlinho.gif');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ARQUIVOS = {
  '/': ['scripts/gravador.html', 'text/html'],
  '/charlinho.js': ['public/charlinho.js', 'text/javascript'],
  '/vendor/phaser.min.js': ['node_modules/phaser/dist/phaser.min.js', 'text/javascript'],
  '/vendor/gifenc.esm.js': ['node_modules/gifenc/dist/gifenc.esm.js', 'text/javascript'],
};

const servidor = createServer(async (req, res) => {
  const item = ARQUIVOS[new URL(req.url, 'http://x').pathname];
  if (!item) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': `${item[1]}; charset=utf-8` }).end(await readFile(join(RAIZ, item[0])));
});
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const porta = servidor.address().port;

const perfil = await mkdtemp(join(tmpdir(), 'charlinho-gif-'));
const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${perfil}`, '--remote-debugging-port=0', '--window-size=900,700', '--force-device-scale-factor=1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const endereco = await new Promise((resolve, reject) => {
  let texto = '';
  chrome.stderr.on('data', (d) => {
    texto += d;
    const m = texto.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) resolve(m[1]);
  });
  chrome.on('exit', () => reject(new Error(`Chrome não abriu (${CHROME}). Defina CHROME=/caminho/do/chrome.`)));
});

try {
  const base = endereco.replace(/^ws:/, 'http:').replace(/\/devtools\/.*/, '');
  const alvo = (await (await fetch(`${base}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pendentes = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pendentes.has(d.id)) pendentes.get(d.id)(d);
    if (d.method === 'Runtime.exceptionThrown') console.error('Erro na página:', d.params.exceptionDetails.exception?.description);
  };
  const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pendentes.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Runtime.enable');
  await cmd('Page.navigate', { url: `http://127.0.0.1:${porta}/` });
  for (let i = 0; i < 100; i++) {
    const r = await cmd('Runtime.evaluate', { expression: 'window.gravadorPronto === true', returnByValue: true });
    if (r.result?.result?.value) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  console.log('Gravando as fases do Charlinho…');
  const r = await cmd('Runtime.evaluate', { expression: 'gravar()', awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'falha ao gravar');
  const { quadros, base64 } = r.result.result.value;
  await mkdir(dirname(SAIDA), { recursive: true });
  const bytes = Buffer.from(base64, 'base64');
  await writeFile(SAIDA, bytes);
  console.log(`${SAIDA}: ${quadros} quadros, ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);
  ws.close();
} finally {
  chrome.kill();
  servidor.close();
  await rm(perfil, { recursive: true, force: true }).catch(() => {});
}
