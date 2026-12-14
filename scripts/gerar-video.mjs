#!/usr/bin/env node
// Gera um vídeo quadrado do Charlinho (1080x1080, com som) para divulgar em redes sociais.
// Uso: npm run video   (saída em midia/, fora do git)
import { execFile } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { abrirChrome } from './chrome.mjs';
import { RAIZ, servirMidia } from './servir-midia.mjs';

const servidor = await servirMidia();
const chrome = await abrirChrome({ largura: 1200, altura: 900, extras: ['--autoplay-policy=no-user-gesture-required'] });
try {
  await chrome.abrir(`${servidor.url}/video.html`);
  await chrome.esperar('window.gravadorPronto === true');
  console.log('Gravando o vídeo do Charlinho (~30 s)…');
  const { ext, tipo, comSom, base64, pedacos } = await chrome.avaliar('gravar()');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length < 10_000) throw new Error(`Gravação vazia (${pedacos} pedaços, ${bytes.length} bytes)`);
  await mkdir(join(RAIZ, 'midia'), { recursive: true });
  const bruto = join(RAIZ, 'midia', `charlinho-bruto.${ext}`);
  const saida = join(RAIZ, 'midia', `charlinho-linkedin.${ext}`);
  await writeFile(bruto, bytes);
  // O MediaRecorder grava MP4 fragmentado, com um único quadro-chave e sem duração no
  // cabeçalho. No macOS, o avconvert regrava num MP4 comum, aceito por qualquer rede social.
  try {
    await promisify(execFile)('avconvert', ['-p', 'Preset1920x1080', '-s', bruto, '-o', saida, '--replace'], { timeout: 300_000 });
    await rm(bruto);
  } catch {
    console.warn('avconvert indisponível: mantendo o arquivo do MediaRecorder (pode ser preciso converter antes de publicar).');
    await rm(saida, { force: true });
    await promisify(execFile)('mv', [bruto, saida]);
  }
  console.log(`${saida}: ${tipo}, ${comSom ? 'com som' : 'SEM som'}`);
} finally {
  await chrome.fechar();
  servidor.fechar();
}
