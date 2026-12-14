// Sons do Charlinho, sintetizados na hora com Web Audio (sem arquivos de áudio).
// Regras para não incomodar:
//  - só toca depois da primeira interação com a página (exigência dos navegadores);
//  - cada mudança de fase abre uma "janela" de alguns segundos com som;
//    fora dela só o latido de "aguardando" continua, espaçado;
//  - aba em segundo plano fica muda; preferência salva no navegador.

const JANELA_MS = 7000;
const INTERVALO_FORA_DA_JANELA = { latido: 9000 };
const NOTAS = { do5: 523.25, mi5: 659.25, sol5: 783.99, si5: 987.77, re6: 1174.66, sol6: 1567.98, do6: 1046.5 };

export class Sons {
  constructor() {
    this.ligado = localStorage.getItem('charlinhoSom') !== 'desligado';
    this.ctx = null;
    this.janelaAte = 0;
    this.ultimo = {};
    this.aoMudar = () => {};
  }

  // Chamado no primeiro clique/tecla: cria (ou retoma) o contexto de áudio.
  desbloquear() {
    if (!this.ligado) return;
    if (!this.ctx) {
      const Contexto = window.AudioContext ?? window.webkitAudioContext;
      if (!Contexto) return;
      this.ctx = new Contexto();
      this.mestre = this.ctx.createGain();
      this.mestre.gain.value = 0.55;
      const compressor = this.ctx.createDynamicsCompressor();
      this.mestre.connect(compressor).connect(this.ctx.destination);
      this.ruidoBranco = this.criarRuido();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  alternar() {
    this.ligado = !this.ligado;
    localStorage.setItem('charlinhoSom', this.ligado ? 'ligado' : 'desligado');
    if (this.ligado) {
      this.desbloquear();
      this.abrirJanela();
      setTimeout(() => this.tocar('latido'), 60);
    } else {
      this.ctx?.suspend();
    }
    this.aoMudar(this.ligado);
  }

  abrirJanela(ms = JANELA_MS) {
    this.janelaAte = performance.now() + ms;
  }

  tocar(nome, dados = {}) {
    if (!this.ligado || !this.ctx || this.ctx.state !== 'running' || document.hidden) return;
    const agora = performance.now();
    if (agora > this.janelaAte) {
      const intervalo = INTERVALO_FORA_DA_JANELA[nome];
      if (!intervalo || agora - (this.ultimo[nome] ?? 0) < intervalo) return;
    }
    this.ultimo[nome] = agora;
    if (window.__depurarSons) console.debug('[charlinho] som', nome, Math.round(this.janelaAte - agora));
    const som = SONS[nome];
    if (som) som(this, dados);
  }

  // ---------- Blocos de síntese ----------
  criarRuido() {
    const duracao = 2;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * duracao, this.ctx.sampleRate);
    const dados = buffer.getChannelData(0);
    for (let i = 0; i < dados.length; i++) dados[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // Envelope simples: ataque linear, queda exponencial.
  envelope(inicio, duracao, volume, ataque = 0.005) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, inicio);
    g.gain.linearRampToValueAtTime(volume, inicio + ataque);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao);
    g.connect(this.mestre);
    return g;
  }

  tom({ freq, freqFim = freq, duracao = 0.15, tipo = 'sine', volume = 0.2, atraso = 0, ataque = 0.005, filtro = null }) {
    const t = this.ctx.currentTime + atraso;
    const osc = this.ctx.createOscillator();
    osc.type = tipo;
    osc.frequency.setValueAtTime(freq, t);
    if (freqFim !== freq) osc.frequency.exponentialRampToValueAtTime(freqFim, t + duracao);
    const saida = this.envelope(t, duracao, volume, ataque);
    if (filtro) {
      const f = this.ctx.createBiquadFilter();
      Object.assign(f, { type: filtro.tipo });
      f.frequency.value = filtro.freq;
      f.Q.value = filtro.q ?? 1;
      osc.connect(f).connect(saida);
    } else {
      osc.connect(saida);
    }
    osc.start(t);
    osc.stop(t + duracao + 0.05);
  }

  ruido({ duracao = 0.1, tipo = 'bandpass', freq = 2000, freqFim = freq, q = 1, volume = 0.2, atraso = 0, ataque = 0.005, tremolo = 0 }) {
    const t = this.ctx.currentTime + atraso;
    const fonte = this.ctx.createBufferSource();
    fonte.buffer = this.ruidoBranco;
    const f = this.ctx.createBiquadFilter();
    f.type = tipo;
    f.frequency.setValueAtTime(freq, t);
    if (freqFim !== freq) f.frequency.exponentialRampToValueAtTime(freqFim, t + duracao);
    f.Q.value = q;
    const saida = this.envelope(t, duracao, volume, ataque);
    if (tremolo) {
      // Rabisco: liga e desliga o volume rapidamente.
      const trem = this.ctx.createGain();
      const passos = Math.floor(duracao * tremolo);
      for (let i = 0; i < passos; i++) trem.gain.setValueAtTime(i % 2 ? 0.25 : 1, t + i / tremolo);
      fonte.connect(f).connect(trem).connect(saida);
    } else {
      fonte.connect(f).connect(saida);
    }
    fonte.start(t, Math.random() * 1.5);
    fonte.stop(t + duracao + 0.05);
  }
}

// ---------- Catálogo: um som por comportamento ----------
const SONS = {
  // Especificada: farejadas curtas e a lâmpada da ideia acendendo.
  farejar: (s) => {
    for (let i = 0; i < 3; i++) s.ruido({ duracao: 0.06, freq: 2600, q: 2.5, volume: 0.22, atraso: i * 0.09 });
  },
  lampada: (s) => {
    s.tom({ freq: 1318.5, duracao: 1.1, volume: 0.13 });
    s.tom({ freq: 1977.7, duracao: 0.8, volume: 0.06 });
    s.tom({ freq: 659.25, duracao: 0.5, tipo: 'triangle', volume: 0.08 });
  },

  // Clarificada: assobio que sobe (pergunta) e "plim" (descoberta).
  duvida: (s) => s.tom({ freq: 420, freqFim: 780, duracao: 0.24, volume: 0.14, ataque: 0.02 }),
  exclamacao: (s) => {
    s.tom({ freq: 880, freqFim: 1320, duracao: 0.09, tipo: 'triangle', volume: 0.16 });
    s.tom({ freq: 1760, duracao: 0.25, volume: 0.07, atraso: 0.06 });
  },

  // Planejada: lápis rabiscando na planta.
  lapis: (s) => s.ruido({ duracao: 0.32, freq: 3800, freqFim: 3000, q: 1.2, volume: 0.12, tremolo: 22 }),

  // Tarefas: cada item marcado sobe uma nota.
  check: (s, { indice = 0 }) => {
    const escala = [NOTAS.sol5, NOTAS.si5, NOTAS.re6, NOTAS.sol6];
    const f = escala[indice % escala.length];
    s.tom({ freq: f, duracao: 0.14, tipo: 'triangle', volume: 0.14 });
    s.tom({ freq: f * 2, duracao: 0.1, volume: 0.04, atraso: 0.01 });
  },

  // Em implementação: patinhas batendo no chão e engrenagens.
  passo: (s, { alternado = false }) => {
    s.tom({ freq: alternado ? 150 : 125, freqFim: 55, duracao: 0.07, volume: 0.22 });
    s.ruido({ duracao: 0.03, tipo: 'highpass', freq: 3000, volume: 0.04 });
  },
  engrenagem: (s) => {
    for (let i = 0; i < 3; i++) s.ruido({ duracao: 0.015, tipo: 'highpass', freq: 5200, volume: 0.07, atraso: i * 0.07 });
  },

  // Implementada: fanfarra, pulo com "boing" e aterrissagem.
  fanfarra: (s) => {
    [NOTAS.do5, NOTAS.mi5, NOTAS.sol5, NOTAS.do6].forEach((f, i) => s.tom({ freq: f, duracao: 0.16, tipo: 'triangle', volume: 0.14, atraso: i * 0.11 }));
    [NOTAS.do5, NOTAS.mi5, NOTAS.sol5].forEach((f) => s.tom({ freq: f * 2, duracao: 0.7, tipo: 'triangle', volume: 0.07, atraso: 0.46 }));
  },
  pulo: (s) => s.tom({ freq: 260, freqFim: 720, duracao: 0.16, tipo: 'sine', volume: 0.12, ataque: 0.01 }),
  aterrissar: (s) => s.tom({ freq: 110, freqFim: 50, duracao: 0.08, volume: 0.16 }),

  // Aguardando: "Au!" — serra com queda de tom, filtrada como formante, mais um sopro de ar.
  latido: (s) => {
    for (const atraso of [0]) {
      s.ruido({ duracao: 0.05, freq: 1400, q: 1, volume: 0.18, atraso });
      s.tom({ freq: 620, freqFim: 280, duracao: 0.16, tipo: 'sawtooth', volume: 0.32, atraso, ataque: 0.008, filtro: { tipo: 'bandpass', freq: 950, q: 2.2 } });
      s.tom({ freq: 310, freqFim: 150, duracao: 0.14, tipo: 'square', volume: 0.06, atraso, filtro: { tipo: 'lowpass', freq: 700 } });
    }
  },

  // Git: commit novo (duas notas subindo) e push (sopro que sobe + nota).
  commit: (s) => {
    s.tom({ freq: NOTAS.mi5, duracao: 0.12, tipo: 'triangle', volume: 0.14 });
    s.tom({ freq: NOTAS.si5, duracao: 0.3, tipo: 'triangle', volume: 0.14, atraso: 0.1 });
  },
  push: (s) => {
    s.ruido({ duracao: 0.45, freq: 600, freqFim: 5000, q: 0.8, volume: 0.16, ataque: 0.15 });
    s.tom({ freq: NOTAS.sol5, freqFim: NOTAS.sol6, duracao: 0.35, volume: 0.08, atraso: 0.2 });
  },

  // Docker: contêiner encaixando (batida metálica), falha e tudo pronto.
  container: (s) => {
    s.tom({ freq: 140, freqFim: 70, duracao: 0.12, volume: 0.25 });
    s.ruido({ duracao: 0.18, tipo: 'bandpass', freq: 1800, q: 6, volume: 0.12 });
    s.tom({ freq: 620, duracao: 0.35, tipo: 'triangle', volume: 0.05, atraso: 0.02 });
  },
  erroContainer: (s) => {
    s.tom({ freq: 330, freqFim: 220, duracao: 0.22, tipo: 'square', volume: 0.08, filtro: { tipo: 'lowpass', freq: 1200 } });
    s.tom({ freq: 260, freqFim: 170, duracao: 0.3, tipo: 'square', volume: 0.08, atraso: 0.2, filtro: { tipo: 'lowpass', freq: 1200 } });
  },
  pronto: (s) => {
    [NOTAS.sol5, NOTAS.do6, NOTAS.mi5 * 2].forEach((f, i) => s.tom({ freq: f, duracao: 0.18, tipo: 'triangle', volume: 0.13, atraso: i * 0.1 }));
  },

  // Dormindo: ronco grave e o assobio de soltar o ar.
  ronco: (s) => {
    s.ruido({ duracao: 1.0, tipo: 'lowpass', freq: 260, freqFim: 420, q: 4, volume: 0.22, ataque: 0.45 });
    s.tom({ freq: 85, freqFim: 70, duracao: 1.0, tipo: 'sawtooth', volume: 0.05, ataque: 0.45, filtro: { tipo: 'lowpass', freq: 300 } });
    s.tom({ freq: 900, freqFim: 560, duracao: 0.5, volume: 0.035, atraso: 1.2, ataque: 0.1 });
  },
};

export const NOMES_SONS = Object.keys(SONS);
