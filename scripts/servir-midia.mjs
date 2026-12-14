// Servidor estático mínimo para as páginas de gravação (GIF e vídeo).
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVOS = {
  '/gravador.html': ['scripts/gravador.html', 'text/html'],
  '/video.html': ['scripts/video.html', 'text/html'],
  '/charlinho.js': ['public/charlinho.js', 'text/javascript'],
  '/sons.js': ['public/sons.js', 'text/javascript'],
  '/vendor/phaser.min.js': ['node_modules/phaser/dist/phaser.min.js', 'text/javascript'],
  '/vendor/gifenc.esm.js': ['node_modules/gifenc/dist/gifenc.esm.js', 'text/javascript'],
};

export async function servirMidia() {
  const servidor = createServer(async (req, res) => {
    const item = ARQUIVOS[new URL(req.url, 'http://x').pathname];
    if (!item) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': `${item[1]}; charset=utf-8` }).end(await readFile(join(RAIZ, item[0])));
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${servidor.address().port}`, fechar: () => servidor.close() };
}
