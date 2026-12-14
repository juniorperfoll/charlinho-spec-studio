// Splash: na primeira vez que um projeto é aberto, o Charlinho apresenta todas as
// fases antes de entrar no painel. Pode ser revista clicando no logo.
import { criarCharlinho } from './charlinho.js';

const $ = (s) => document.querySelector(s);
const DURACAO_PASSO = 1700;

// [fase do Charlinho, cor (variável CSS), rótulo, fala]
const ROTEIRO = [
  ['dormindo', '--suave', 'Oi!', 'Zzz… Opa! Projeto novo? Deixa eu te mostrar como eu trabalho.'],
  ['especificada', '--f-especificada', 'Especificada', 'Farejo a ideia e viro uma spec.'],
  ['clarificada', '--f-clarificada', 'Clarificada', 'Tiro as dúvidas com você.'],
  ['planejada', '--f-planejada', 'Planejada', 'Desenho o plano técnico.'],
  ['tarefas', '--f-tarefas', 'Tarefas geradas', 'Quebro tudo em tarefas, uma a uma.'],
  ['implementando', '--f-implementando', 'Em implementação', 'E implemento tarefa por tarefa!'],
  ['aguardando', '--perigo', 'Aguardando você', 'Quando o Claude precisar de você, eu lato.'],
  ['docker', '--marca-2', 'Containers', 'Subo os containers do projeto e aviso quando estiverem prontos.'],
  ['implementada', '--f-implementada', 'Implementada', 'Spec entregue! Bora começar?'],
];

const chave = (caminho) => `splash:${caminho}`;
export const jaViu = (caminho) => localStorage.getItem(chave(caminho)) === 'visto';

let ativo = null;

export function mostrarSplash({ projeto, sons, aoTerminar = () => {} }) {
  if (ativo) return;
  const el = $('#splash');
  el.hidden = false;
  el.classList.remove('saindo');
  $('#splashProjeto').textContent = `para o GitHub Spec Kit${projeto?.nome ? ` · ${projeto.nome}` : ''}`;
  $('#splashEntrar').hidden = true;
  $('#splashPassos').innerHTML = ROTEIRO.map(([, cor]) => `<li style="--c: var(${cor})"></li>`).join('');
  const dica = () => ($('#splashDica').hidden = !sons?.ligado || sons.ctx?.state === 'running');
  dica();

  const charlinho = criarCharlinho($('#splashPalco'), { sons });
  const timers = [];
  const depois = (ms, fn) => timers.push(setTimeout(fn, ms));
  ativo = { charlinho, timers };

  const encerrar = () => {
    if (!ativo) return;
    timers.forEach(clearTimeout);
    if (projeto?.caminho) localStorage.setItem(chave(projeto.caminho), 'visto');
    document.removeEventListener('keydown', teclas, true);
    el.removeEventListener('pointerdown', aoClicar);
    el.classList.add('saindo');
    setTimeout(() => {
      el.hidden = true;
      charlinho.destruir();
      $('#splashPalco').innerHTML = '';
      ativo = null;
      aoTerminar();
    }, 450);
  };
  const teclas = (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      encerrar();
    }
  };
  const aoClicar = () => setTimeout(dica, 80);
  document.addEventListener('keydown', teclas, true);
  el.addEventListener('pointerdown', aoClicar);
  $('#splashPular').onclick = encerrar;
  $('#splashEntrar').onclick = encerrar;

  ROTEIRO.forEach(([fase, cor, rotulo, fala], i) => {
    depois(i * DURACAO_PASSO, () => {
      const chip = $('#splashFase');
      chip.textContent = rotulo;
      chip.style.setProperty('--c', `var(${cor})`);
      const texto = $('#splashTexto');
      texto.textContent = fala;
      texto.style.animation = 'none';
      void texto.offsetWidth; // reinicia a animação da legenda
      texto.style.animation = '';
      [...$('#splashPassos').children].forEach((li, j) => {
        li.classList.toggle('feito', j < i);
        li.classList.toggle('atual', j === i);
      });
      if (fase === 'implementando') {
        charlinho.definir('implementando', { progresso: 5 });
        [30, 60, 90].forEach((p, k) => depois(((k + 1) * DURACAO_PASSO) / 4, () => charlinho.definir('implementando', { progresso: p })));
      } else if (fase === 'docker') {
        const servicos = (estados) => ['banco', 'api', 'auth'].map((servico, k) => ({ servico, estado: estados[k] }));
        charlinho.definir('docker', { servicos: servicos(['pendente', 'pendente', 'pendente']) });
        depois(250, () => charlinho.definir('docker', { servicos: servicos(['iniciando', 'pendente', 'pendente']) }));
        depois(650, () => charlinho.definir('docker', { servicos: servicos(['saudavel', 'iniciando', 'pendente']) }));
        depois(1050, () => charlinho.definir('docker', { servicos: servicos(['saudavel', 'rodando', 'iniciando']) }));
        depois(1450, () => charlinho.definir('docker', { servicos: servicos(['saudavel', 'rodando', 'saudavel']) }));
      } else {
        charlinho.definir(fase);
      }
    });
  });
  depois(ROTEIRO.length * DURACAO_PASSO, () => {
    $('#splashEntrar').hidden = false;
    $('#splashEntrar').focus();
  });
  depois(ROTEIRO.length * DURACAO_PASSO + 2200, encerrar);
}
