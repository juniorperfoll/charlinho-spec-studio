#!/usr/bin/env node
// Simula `claude -p --input-format stream-json` para os testes do painel.
import { createInterface } from 'node:readline';

const sair = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const args = process.argv.slice(2);
const sessionId = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : 'sessao-falsa-1';
const modo = args[args.indexOf('--permission-mode') + 1];
let esperando = null;

createInterface({ input: process.stdin }).on('line', (linha) => {
  const msg = JSON.parse(linha);
  if (msg.type === 'control_request') {
    sair({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: {} } });
    return;
  }
  if (msg.type === 'control_response') {
    const r = msg.response.response;
    esperando?.(r);
    return;
  }
  if (msg.type === 'user') turno(msg.message.content);
});

const pedir = (id, tool_name, input) =>
  new Promise((ok) => {
    esperando = ok;
    sair({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name, input, permission_suggestions: [{ type: 'addRules' }] } });
  });

async function turno(texto) {
  sair({ type: 'system', subtype: 'init', session_id: sessionId, model: 'falso', permissionMode: modo });
  sair({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'text', text: `recebi: ${texto}` }, { type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'pnpm test' } }] } });
  const permissao = await pedir('p1', 'Bash', { command: 'pnpm test' });
  sair({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: permissao.behavior, is_error: permissao.behavior !== 'allow' }] } });
  const pergunta = await pedir('p2', 'AskUserQuestion', { questions: [{ question: 'Qual cor?', options: [{ label: 'Azul' }, { label: 'Verde' }] }] });
  sair({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'text', text: `resposta: ${pergunta.updatedInput?.answers?.['Qual cor?']}` }] } });
  sair({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.01, duration_ms: 5, session_id: sessionId });
}
