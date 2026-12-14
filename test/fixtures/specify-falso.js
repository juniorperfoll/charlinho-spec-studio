#!/usr/bin/env node
// Simula o CLI `specify` para os testes do painel.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log('specify 9.9.9');
  process.exit(0);
}
if (args[0] === 'init') {
  const destino = args.includes('--here') ? process.cwd() : join(process.cwd(), args[1]);
  mkdirSync(join(destino, '.specify', 'memory'), { recursive: true });
  writeFileSync(join(destino, '.specify', 'argumentos.json'), JSON.stringify(args));
  console.log('\x1b[32mSpec Kit inicializado\x1b[0m');
  process.exit(0);
}
process.exit(2);
