#!/usr/bin/env node
// Gera docs/charlinho.gif gravando as animações reais do Charlinho num Chrome sem janela.
// Uso: npm run gif   (CHROME=/caminho/do/chrome para outro navegador)
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { abrirChrome } from './chrome.mjs';
import { RAIZ, servirMidia } from './servir-midia.mjs';

const SAIDA = join(RAIZ, 'docs', 'charlinho.gif');
const servidor = await servirMidia();
const chrome = await abrirChrome({ largura: 900, altura: 700 });
try {
  await chrome.abrir(`${servidor.url}/gravador.html`);
  await chrome.esperar('window.gravadorPronto === true');
  console.log('Gravando as fases do Charlinho…');
  const { quadros, base64 } = await chrome.avaliar('gravar()');
  const bytes = Buffer.from(base64, 'base64');
  await mkdir(dirname(SAIDA), { recursive: true });
  await writeFile(SAIDA, bytes);
  console.log(`${SAIDA}: ${quadros} quadros, ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);
} finally {
  await chrome.fechar();
  servidor.fechar();
}
