// Charlinho, o mascote do painel: um cachorrinho desenhado em vetor com Phaser.
// Cada fase do Spec Kit tem uma animação própria; há também "aguardando" (latindo
// quando o Claude espera resposta) e "dormindo" (projeto sem specs).
const Phaser = window.Phaser;

const LARGURA = 720;
const ALTURA = 440;
const COR = {
  pelo: 0xe9a35f,
  peloSombra: 0xc9803f,
  creme: 0xfff1dc,
  orelha: 0x8a4b22,
  escuro: 0x2a1a12,
  lingua: 0xff7a93,
  bochecha: 0xff9db0,
  coleira: 0x7c5cff,
  medalha: 0xffd166,
  papel: 0xf8fafc,
  planta: 0x3b82f6,
};
const CORES_FASE = {
  especificada: 0xa78bfa,
  clarificada: 0x38bdf8,
  planejada: 0xfbbf24,
  tarefas: 0x2dd4bf,
  implementando: 0x60a5fa,
  implementada: 0x34d399,
  aguardando: 0xfb7185,
  dormindo: 0x94a3b8,
  docker: 0x0ea5e9,
};

class CenaCharlinho extends Phaser.Scene {
  constructor() {
    super('charlinho');
    this.fase = null;
    this.pendente = null;
    this.sons = null; // { tocar(nome, dados), abrirJanela() } — opcional
  }

  create() {
    this.criarTexturas();
    this.chao = this.add.ellipse(LARGURA / 2, 372, 260, 34, 0x000000, 0.18);
    this.brilho = this.add.circle(LARGURA / 2, 250, 190, CORES_FASE.especificada, 0.12);
    this.atras = this.add.container(0, 0); // adereços atrás do cachorro
    this.cao = this.montarCachorro();
    this.frente = this.add.container(0, 0); // adereços na frente
    this.pronta = true;
    if (this.pendente) this.definir(...this.pendente);
  }

  criarTexturas() {
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0xffffff).fillRect(0, 0, 14, 9).generateTexture('confete', 14, 9).clear();
    g.fillStyle(0xffffff).fillCircle(10, 10, 10).generateTexture('poeira', 20, 20).clear();
    g.fillStyle(0xffffff);
    const estrela = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 6 : 15;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      estrela.push({ x: 16 + r * Math.cos(a), y: 16 + r * Math.sin(a) });
    }
    g.fillPoints(estrela, true).generateTexture('estrela', 32, 32).destroy();
  }

  // ---------- Montagem do cachorro (cada parte gira em torno do próprio pivô) ----------
  montarCachorro() {
    const cao = this.add.container(LARGURA / 2 - 20, 280);
    const parte = (x, y, desenhar) => {
      const g = this.add.graphics({ x, y });
      desenhar(g);
      return g;
    };
    const perna = (cor) => (g) => {
      g.fillStyle(cor).fillRoundedRect(-17, 0, 34, 72, 16);
      g.fillStyle(COR.creme).fillRoundedRect(-19, 52, 38, 22, 11);
    };

    this.rabo = parte(-98, -18, (g) => {
      g.fillStyle(COR.pelo).fillRoundedRect(-12, -78, 24, 84, 12);
      g.fillStyle(COR.creme).fillCircle(0, -70, 13);
    });
    this.pernaTrasA = parte(-62, 30, perna(COR.peloSombra));
    this.pernaFrenteA = parte(52, 30, perna(COR.peloSombra));
    this.corpo = parte(0, 0, (g) => {
      g.fillStyle(COR.pelo).fillEllipse(0, 0, 220, 130);
      g.fillStyle(COR.creme).fillEllipse(18, 30, 140, 62);
      g.fillStyle(COR.peloSombra, 0.5).fillEllipse(-40, -38, 70, 26);
    });
    this.pernaTrasB = parte(-40, 36, perna(COR.pelo));
    this.pernaFrenteB = parte(76, 36, perna(COR.pelo));

    // Cabeça: um container para inclinar, balançar e trocar a expressão.
    this.cabeca = this.add.container(92, -72);
    this.orelhaTras = parte(26, -52, (g) => {
      g.fillStyle(COR.orelha).fillEllipse(0, 34, 44, 84);
    });
    const cranio = parte(0, 0, (g) => {
      g.fillStyle(COR.pelo).fillCircle(0, 0, 74);
      g.fillStyle(COR.creme).fillEllipse(46, 30, 96, 66);
      g.fillStyle(COR.creme).fillEllipse(-6, -50, 34, 22);
    });
    this.bochechas = parte(0, 0, (g) => {
      g.fillStyle(COR.bochecha, 0.55).fillCircle(-10, 26, 11).fillCircle(64, 22, 9);
    });
    this.olhos = this.add.container(0, 0);
    for (const [x, y, r] of [[6, -10, 12], [48, -14, 11]]) {
      const olho = parte(x, y, (g) => {
        g.fillStyle(COR.escuro).fillCircle(0, 0, r);
        g.fillStyle(0xffffff).fillCircle(r * 0.35, -r * 0.4, r * 0.38);
      });
      this.olhos.add(olho);
    }
    this.olhosFelizes = parte(0, 0, (g) => {
      g.lineStyle(7, COR.escuro).beginPath().arc(6, -6, 12, Math.PI * 1.1, Math.PI * 1.9).strokePath();
      g.beginPath().arc(48, -10, 11, Math.PI * 1.1, Math.PI * 1.9).strokePath();
    }).setVisible(false);
    this.olhosFechados = parte(0, 0, (g) => {
      g.lineStyle(6, COR.escuro).beginPath().arc(6, -14, 12, Math.PI * 0.15, Math.PI * 0.85).strokePath();
      g.beginPath().arc(48, -18, 11, Math.PI * 0.15, Math.PI * 0.85).strokePath();
    }).setVisible(false);
    const focinho = parte(0, 0, (g) => {
      g.fillStyle(COR.escuro).fillEllipse(84, 14, 32, 23);
      g.fillStyle(0xffffff, 0.6).fillEllipse(78, 9, 10, 6);
      g.lineStyle(5, COR.escuro).beginPath().moveTo(84, 24).lineTo(84, 36).strokePath();
    });
    this.boca = parte(0, 0, (g) => {
      g.lineStyle(5, COR.escuro).beginPath().arc(72, 36, 12, 0.1, Math.PI * 0.9).strokePath();
      g.beginPath().arc(96, 36, 12, 0.1, Math.PI * 0.9).strokePath();
    });
    this.bocaAberta = parte(84, 44, (g) => {
      g.fillStyle(COR.escuro).fillEllipse(0, 0, 34, 26);
      g.fillStyle(COR.lingua).fillEllipse(0, 7, 22, 12);
    }).setVisible(false);
    this.lingua = parte(86, 44, (g) => {
      g.fillStyle(COR.lingua).fillRoundedRect(-11, 0, 22, 34, 11);
      g.lineStyle(3, 0xe0526e).beginPath().moveTo(0, 6).lineTo(0, 24).strokePath();
    }).setVisible(false);
    this.orelhaFrente = parte(-40, -46, (g) => {
      g.fillStyle(COR.orelha).fillEllipse(0, 38, 50, 92);
      g.fillStyle(0xa25a2c).fillEllipse(4, 44, 24, 58);
    });
    this.cabeca.add([this.orelhaTras, cranio, this.bochechas, this.olhos, this.olhosFelizes, this.olhosFechados, focinho, this.boca, this.bocaAberta, this.lingua, this.orelhaFrente]);

    this.coleira = parte(66, -36, (g) => {
      g.fillStyle(COR.coleira).fillRoundedRect(-42, -12, 84, 24, 12);
      g.fillStyle(COR.medalha).fillCircle(6, 22, 13);
      g.fillStyle(0xe0a800).fillCircle(6, 22, 6);
    });
    this.coleira.rotation = 0.5;

    cao.add([this.rabo, this.pernaTrasA, this.pernaFrenteA, this.corpo, this.pernaTrasB, this.pernaFrenteB, this.coleira, this.cabeca]);
    this.pernas = [this.pernaTrasA, this.pernaTrasB, this.pernaFrenteA, this.pernaFrenteB];
    this.posePadrao = new Map(
      [cao, this.cabeca, this.rabo, this.corpo, this.orelhaFrente, this.orelhaTras, this.olhos, this.coleira, ...this.pernas].map((o) => [
        o,
        { x: o.x, y: o.y, rotation: o.rotation, scaleX: o.scaleX, scaleY: o.scaleY },
      ]),
    );
    return cao;
  }

  // ---------- Controle ----------
  definir(fase, opcoes = {}) {
    if (!this.pronta) {
      this.pendente = [fase, opcoes];
      return;
    }
    // Docker: mesma fase só atualiza os contêineres, sem reiniciar a cena.
    if (fase === 'docker' && this.fase === 'docker') return this.atualizarDocker(opcoes.servicos ?? []);
    const chave = `${fase}:${opcoes.progresso ?? ''}`;
    if (chave === this.chaveAtual) return;
    const mesmaFase = fase === this.fase;
    this.chaveAtual = chave;
    this.fase = fase;
    if (mesmaFase && fase === 'implementando') return this.atualizarProgresso(opcoes.progresso ?? 0);
    this.reiniciar();
    this.sons?.abrirJanela();
    this.brilho.setFillStyle(CORES_FASE[fase] ?? CORES_FASE.especificada, 0.14);
    this.tweens.add({ targets: this.brilho, scale: { from: 0.94, to: 1.04 }, yoyo: true, repeat: -1, duration: 1800, ease: 'Sine.inOut' });
    const animacao = {
      especificada: () => this.animarFarejando(),
      clarificada: () => this.animarDuvida(),
      planejada: () => this.animarPlanejando(),
      tarefas: () => this.animarTarefas(),
      implementando: () => this.animarCorrendo(opcoes.progresso ?? 0),
      implementada: () => this.animarFesta(),
      aguardando: () => this.animarLatindo(),
      dormindo: () => this.animarDormindo(),
      docker: () => this.animarDocker(opcoes.servicos ?? []),
    };
    (animacao[fase] ?? animacao.especificada)();
    if (fase !== 'dormindo') this.piscar();
  }

  som(nome, dados) {
    this.sons?.tocar(nome, dados);
  }

  reiniciar() {
    this.tweens.killAll();
    this.time.removeAllEvents();
    for (const [obj, pose] of this.posePadrao) Object.assign(obj, pose);
    this.atras.removeAll(true);
    this.frente.removeAll(true);
    this.children.list.filter((c) => c.type === 'ParticleEmitter').forEach((c) => c.destroy());
    this.expressao('normal');
    this.chao.setScale(1).setAlpha(1);
    this.barraProgresso = null;
    this.containersDocker = new Map();
    this.dockerPronto = false;
    this.cao.x = this.posePadrao.get(this.cao).x;
  }

  expressao(tipo) {
    this.olhos.setVisible(tipo === 'normal' || tipo === 'boca');
    this.olhosFelizes.setVisible(tipo === 'feliz' || tipo === 'latindo');
    this.olhosFechados.setVisible(tipo === 'dormindo');
    this.lingua.setVisible(tipo === 'feliz' || tipo === 'correndo');
    this.bocaAberta.setVisible(tipo === 'latindo' || tipo === 'boca');
    this.boca.setVisible(!this.bocaAberta.visible);
    if (tipo === 'correndo') this.olhos.setVisible(true);
  }

  piscar() {
    const piscada = () => {
      if (!this.olhos.visible) return;
      this.tweens.add({ targets: this.olhos, scaleY: 0.1, duration: 80, yoyo: true, ease: 'Quad.in' });
    };
    this.time.addEvent({ delay: 3200, loop: true, callback: piscada });
  }

  abanar(velocidade = 420, amplitude = 0.35) {
    this.rabo.rotation = -0.5 - amplitude;
    this.tweens.add({ targets: this.rabo, rotation: -0.5 + amplitude, duration: velocidade, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
  }

  respirar() {
    this.tweens.add({ targets: this.corpo, scaleY: 1.035, scaleX: 0.99, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
  }

  texto(container, x, y, conteudo, tamanho, cor = '#ffffff') {
    const t = this.add.text(x, y, conteudo, {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: `${tamanho}px`,
      fontStyle: '800',
      color: cor,
      stroke: '#00000055',
      strokeThickness: 6,
    }).setOrigin(0.5);
    container.add(t);
    return t;
  }

  // ---------- Fases ----------

  // Especificada: fareja o chão e uma lâmpada (a ideia) acende.
  animarFarejando() {
    this.respirar();
    this.abanar(700, 0.2);
    this.cabeca.rotation = 0.35;
    this.cabeca.y += 18;
    this.tweens.add({
      targets: this.cabeca, rotation: 0.45, y: this.cabeca.y + 8, duration: 260, yoyo: true, repeat: -1, repeatDelay: 500,
      onStart: () => this.som('farejar'), onRepeat: () => this.som('farejar'),
    });
    const lampada = this.add.container(520, 120);
    const luz = this.add.circle(0, 0, 54, 0xfff3b0, 0.35);
    const g = this.add.graphics();
    g.fillStyle(0xffd84d).fillCircle(0, 0, 30);
    g.fillStyle(0xcbd5e1).fillRoundedRect(-15, 26, 30, 22, 6);
    g.lineStyle(4, 0xb45309).beginPath().moveTo(-8, 4).lineTo(0, 14).lineTo(8, 4).strokePath();
    lampada.add([luz, g]).setScale(0);
    this.frente.add(lampada);
    this.tweens.add({ targets: lampada, scale: 1, duration: 600, ease: 'Back.out', delay: 400, onStart: () => this.som('lampada') });
    this.tweens.add({ targets: lampada, y: 104, duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    this.tweens.add({ targets: luz, alpha: { from: 0.15, to: 0.55 }, scale: { from: 0.9, to: 1.25 }, duration: 900, yoyo: true, repeat: -1 });
    const faro = this.add.particles(0, 0, 'poeira', {
      x: { min: 470, max: 500 }, y: 330, speedY: { min: -40, max: -80 }, speedX: { min: -20, max: 20 },
      scale: { start: 0.5, end: 0 }, alpha: { start: 0.5, end: 0 }, lifespan: 900, frequency: 260, tint: 0xd6b48a,
    });
    this.atras.add(faro);
  }

  // Clarificada: inclina a cabeça; interrogações viram exclamações.
  animarDuvida() {
    this.respirar();
    this.abanar(520, 0.28);
    this.tweens.add({ targets: this.cabeca, rotation: { from: -0.22, to: 0.22 }, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    this.tweens.add({ targets: [this.orelhaFrente, this.orelhaTras], rotation: { from: -0.25, to: 0.1 }, duration: 450, yoyo: true, repeat: -1 });
    const sinais = ['?', '?', '!'];
    let i = 0;
    this.time.addEvent({
      delay: 650, loop: true,
      callback: () => {
        const s = sinais[i++ % sinais.length];
        this.som(s === '!' ? 'exclamacao' : 'duvida');
        const t = this.texto(this.frente, 500 + Phaser.Math.Between(-30, 80), 200, s, s === '!' ? 64 : 54, s === '!' ? '#facc15' : '#7dd3fc');
        t.setScale(0.3).setAlpha(0);
        this.tweens.add({ targets: t, y: 90, alpha: { from: 1, to: 0.15 }, scale: 1.2, angle: Phaser.Math.Between(-20, 20), duration: 1600, ease: 'Cubic.out', onComplete: () => t.destroy() });
      },
    });
  }

  // Planejada: sentado, lendo a planta enquanto o lápis traça o plano.
  animarPlanejando() {
    this.respirar();
    this.abanar(800, 0.18);
    this.cao.y += 8;
    this.pernaTrasA.rotation = this.pernaTrasB.rotation = -1.1;
    this.cabeca.rotation = 0.25;
    this.tweens.add({ targets: this.cabeca, rotation: 0.33, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    const planta = this.add.container(612, 296).setAngle(-8);
    const g = this.add.graphics();
    g.fillStyle(COR.planta).fillRoundedRect(-90, -70, 180, 130, 12);
    g.lineStyle(2, 0xffffff, 0.25);
    for (let x = -80; x <= 80; x += 20) g.lineBetween(x, -64, x, 54);
    for (let y = -60; y <= 50; y += 20) g.lineBetween(-84, y, 84, y);
    planta.add(g);
    const traco = this.add.graphics();
    planta.add(traco);
    const lapis = this.add.container(0, 0);
    const lg = this.add.graphics();
    lg.fillStyle(0xfbbf24).fillRect(-5, -40, 10, 40);
    lg.fillStyle(0xfde68a).fillTriangle(-5, 0, 5, 0, 0, 12);
    lg.fillStyle(0xf472b6).fillRect(-5, -48, 10, 8);
    lapis.add(lg).setAngle(25);
    planta.add(lapis);
    this.frente.add(planta);
    const pontos = [[-60, 30], [-60, -30], [0, -30], [0, 10], [55, 10], [55, -45]];
    let passo = 0;
    const desenhar = () => {
      if (passo >= pontos.length) {
        passo = 0;
        traco.clear();
      }
      const [x, y] = pontos[passo];
      this.tweens.add({
        targets: lapis, x, y: y - 12, duration: 420, ease: 'Sine.inOut',
        onComplete: () => {
          if (passo > 0) {
            const [ax, ay] = pontos[passo - 1];
            traco.lineStyle(5, 0xffffff, 0.95).lineBetween(ax, ay, x, y);
            this.som('lapis');
          }
          passo++;
        },
      });
    };
    this.time.addEvent({ delay: 520, loop: true, callback: desenhar });
  }

  // Tarefas: prancheta com a lista; Charlinho confere item a item.
  animarTarefas() {
    this.respirar();
    this.abanar(380, 0.3);
    this.tweens.add({ targets: this.cabeca, rotation: { from: 0.02, to: 0.16 }, duration: 420, yoyo: true, repeat: -1 });
    const prancheta = this.add.container(616, 250).setAngle(6);
    const g = this.add.graphics();
    g.fillStyle(0x92400e).fillRoundedRect(-80, -100, 160, 200, 14);
    g.fillStyle(COR.papel).fillRoundedRect(-68, -84, 136, 176, 8);
    g.fillStyle(0x94a3b8).fillRoundedRect(-30, -110, 60, 24, 8);
    prancheta.add(g);
    const marcas = [];
    for (let i = 0; i < 4; i++) {
      const y = -50 + i * 38;
      const linha = this.add.graphics();
      linha.lineStyle(3, 0x94a3b8).strokeRoundedRect(-54, y - 12, 24, 24, 6);
      linha.fillStyle(0xcbd5e1).fillRoundedRect(-20, y - 5, 74 - (i % 2) * 20, 10, 5);
      const marca = this.add.graphics();
      marca.lineStyle(6, 0x10b981).beginPath().moveTo(-50, y).lineTo(-43, y + 8).lineTo(-30, y - 10).strokePath();
      marca.setAlpha(0);
      prancheta.add([linha, marca]);
      marcas.push(marca);
    }
    this.frente.add(prancheta);
    let i = 0;
    this.time.addEvent({
      delay: 700, loop: true,
      callback: () => {
        if (i === marcas.length) {
          marcas.forEach((m) => m.setAlpha(0));
          i = 0;
          return;
        }
        this.som('check', { indice: i });
        const m = marcas[i++];
        m.setScale(1.6);
        this.tweens.add({ targets: m, alpha: 1, scale: 1, duration: 250, ease: 'Back.out' });
      },
    });
  }

  // Em implementação: corre em disparada com engrenagens girando e a barra real de progresso.
  animarCorrendo(progresso) {
    this.expressao('correndo');
    this.abanar(160, 0.4);
    this.orelhaFrente.rotation = -0.9;
    this.orelhaTras.rotation = -0.7;
    this.cabeca.rotation = -0.08;
    const passo = 170;
    this.pernas.forEach((p, i) => {
      p.rotation = i % 2 ? 0.7 : -0.7;
      this.tweens.add({
        targets: p, rotation: i % 2 ? -0.7 : 0.7, duration: passo, yoyo: true, repeat: -1, ease: 'Sine.inOut',
        // Uma perna marca o ritmo das patinhas: um passo na ida e outro na volta.
        ...(i === 0 ? { onYoyo: () => this.som('passo', { alternado: true }), onRepeat: () => this.som('passo') } : {}),
      });
    });
    this.tweens.add({ targets: this.cao, y: this.cao.y - 16, duration: passo, yoyo: true, repeat: -1, ease: 'Sine.out' });
    this.tweens.add({ targets: this.chao, scaleX: 0.85, duration: passo, yoyo: true, repeat: -1 });
    this.tweens.add({ targets: this.orelhaFrente, rotation: -1.15, duration: passo, yoyo: true, repeat: -1 });
    const poeira = this.add.particles(0, 0, 'poeira', {
      x: 210, y: 360, speedX: { min: -260, max: -140 }, speedY: { min: -60, max: -10 },
      scale: { start: 0.9, end: 0 }, alpha: { start: 0.45, end: 0 }, lifespan: 650, frequency: 90, tint: 0xcbd5e1,
    });
    this.atras.add(poeira);
    for (let i = 0; i < 4; i++) {
      const linha = this.add.rectangle(LARGURA + i * 200, 392, 70, 6, 0xffffff, 0.25).setOrigin(0, 0.5);
      this.atras.add(linha);
      this.tweens.add({ targets: linha, x: -100, duration: 1100, repeat: -1, delay: i * 275 });
    }
    [[130, 90, 36, 1], [188, 132, 24, -1]].forEach(([x, y, r, sentido]) => {
      const eng = this.add.graphics({ x, y });
      eng.fillStyle(0x60a5fa);
      for (let d = 0; d < 8; d++) {
        const a = (Math.PI / 4) * d;
        eng.fillCircle(Math.cos(a) * r, Math.sin(a) * r, r * 0.28);
      }
      eng.fillCircle(0, 0, r * 0.85).fillStyle(0x0f172a, 0.6).fillCircle(0, 0, r * 0.35);
      this.atras.add(eng);
      this.tweens.add({ targets: eng, angle: 360 * sentido, duration: 2200, repeat: -1 });
    });
    this.time.addEvent({ delay: 1100, loop: true, callback: () => this.som('engrenagem') });
    const fundo = this.add.rectangle(LARGURA / 2, 420, 360, 14, 0xffffff, 0.15).setOrigin(0.5);
    this.barraProgresso = this.add.rectangle(LARGURA / 2 - 180, 420, 0, 14, 0x34d399).setOrigin(0, 0.5);
    this.frente.add([fundo, this.barraProgresso]);
    this.atualizarProgresso(progresso);
  }

  atualizarProgresso(progresso) {
    if (!this.barraProgresso) return;
    this.tweens.add({ targets: this.barraProgresso, width: (360 * Math.max(0, Math.min(100, progresso))) / 100, duration: 600, ease: 'Cubic.out' });
  }

  // Implementada: pula de alegria com confete e estrelas.
  animarFesta() {
    this.expressao('feliz');
    this.abanar(110, 0.45);
    const salto = 600;
    this.som('fanfarra');
    this.tweens.add({
      targets: this.cao, y: this.cao.y - 70, duration: salto / 2, yoyo: true, repeat: -1, ease: 'Quad.out', repeatDelay: 120,
      onStart: () => this.som('pulo'),
      onRepeat: () => this.som('pulo'),
      onYoyo: () => this.time.delayedCall(salto / 2, () => this.som('aterrissar')),
    });
    this.tweens.add({ targets: this.chao, scale: 0.6, alpha: 0.5, duration: salto / 2, yoyo: true, repeat: -1, ease: 'Quad.out', repeatDelay: 120 });
    this.tweens.add({ targets: [this.pernaFrenteA, this.pernaFrenteB], rotation: -0.8, duration: salto / 2, yoyo: true, repeat: -1, repeatDelay: 120 });
    this.tweens.add({ targets: [this.pernaTrasA, this.pernaTrasB], rotation: 0.6, duration: salto / 2, yoyo: true, repeat: -1, repeatDelay: 120 });
    this.tweens.add({ targets: [this.orelhaFrente, this.orelhaTras], rotation: -0.6, duration: salto / 2, yoyo: true, repeat: -1, repeatDelay: 120 });
    const confete = this.add.particles(0, 0, 'confete', {
      x: { min: 0, max: LARGURA }, y: -20, speedY: { min: 120, max: 260 }, speedX: { min: -60, max: 60 },
      rotate: { min: 0, max: 360 }, lifespan: 3200, frequency: 70, quantity: 2,
      tint: [0x7c5cff, 0x22d3ee, 0x34d399, 0xfbbf24, 0xfb7185],
    });
    this.atras.add(confete);
    const osso = this.add.graphics({ x: 560, y: 110 });
    osso.fillStyle(0xfff7ed);
    osso.fillRoundedRect(-40, -10, 80, 20, 10).fillCircle(-40, -10, 14).fillCircle(-40, 10, 14).fillCircle(40, -10, 14).fillCircle(40, 10, 14);
    this.frente.add(osso);
    this.tweens.add({ targets: osso, angle: { from: -15, to: 15 }, y: 96, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    const brilho = this.add.particles(0, 0, 'estrela', {
      x: 560, y: 110, speed: { min: 40, max: 120 }, scale: { start: 0.9, end: 0 }, lifespan: 900, frequency: 260, tint: 0xffd166,
    });
    this.frente.add(brilho);
  }

  // Aguardando: late chamando o usuário (há resposta pendente no Claude).
  animarLatindo() {
    this.abanar(200, 0.4);
    const latir = () => {
      this.som('latido');
      this.expressao('latindo');
      this.tweens.add({ targets: this.cabeca, rotation: -0.18, y: this.cabeca.y - 10, duration: 110, yoyo: true });
      this.tweens.add({ targets: this.cao, scaleY: 0.96, duration: 110, yoyo: true });
      const t = this.texto(this.frente, 520, 120, 'Au!', 60, '#fda4af');
      t.setScale(0.4);
      this.tweens.add({ targets: t, scale: 1.15, y: 70, alpha: { from: 1, to: 0 }, duration: 900, ease: 'Back.out', onComplete: () => t.destroy() });
      this.time.delayedCall(240, () => this.expressao('normal'));
    };
    latir();
    this.time.addEvent({ delay: 520, repeat: 0, callback: latir });
    this.time.addEvent({
      delay: 2200, loop: true,
      callback: () => {
        latir();
        this.time.delayedCall(420, latir);
      },
    });
  }

  // Docker: um guindaste empilha um contêiner por serviço; cada um muda de cor
  // conforme o estado (iniciando, rodando, saudável, erro). Tudo pronto: festa.
  animarDocker(servicos) {
    this.respirar();
    this.abanar(320, 0.3);
    this.cao.x -= 90;
    this.cabeca.rotation = -0.2;
    this.tweens.add({ targets: this.cabeca, rotation: -0.32, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    const guindaste = this.add.graphics();
    guindaste.lineStyle(10, 0xfbbf24, 1).lineBetween(706, 400, 706, 34).lineBetween(470, 34, 716, 34);
    guindaste.lineStyle(4, 0xfbbf24, 0.8);
    for (let y = 60; y < 400; y += 34) guindaste.lineBetween(700, y, 712, y + 26);
    guindaste.fillStyle(0x334155).fillRoundedRect(450, 22, 40, 26, 6);
    this.atras.add(guindaste);
    this.gancho = this.add.graphics();
    this.atras.add(this.gancho);
    this.desenharGancho(560, 120);
    this.atualizarDocker(servicos);
  }

  desenharGancho(x, y) {
    this.gancho.clear();
    this.gancho.lineStyle(3, 0xcbd5e1).lineBetween(x, 34, x, y);
    this.gancho.lineStyle(5, 0xcbd5e1).beginPath().arc(x, y + 10, 10, Math.PI * 1.1, Math.PI * 0.2, true).strokePath();
  }

  slotDocker(i) {
    const coluna = i % 2;
    const linha = Math.floor(i / 2);
    return { x: 520 + coluna * 120, y: 372 - linha * 54 };
  }

  atualizarDocker(servicos) {
    if (!this.containersDocker) this.containersDocker = new Map();
    const cores = { pendente: 0x64748b, iniciando: 0xf59e0b, rodando: 0x3b82f6, saudavel: 0x10b981, erro: 0xef4444, parado: 0x475569 };
    const icones = { pendente: '', iniciando: '…', rodando: '▶', saudavel: '✓', erro: '!', parado: '■' };
    servicos.slice(0, 6).forEach((s, i) => {
      let c = this.containersDocker.get(s.servico);
      const { x, y } = this.slotDocker(i);
      if (!c) {
        c = this.add.container(x, y);
        c.caixa = this.add.graphics();
        c.rotulo = this.add.text(-8, 0, s.servico.slice(0, 11), { fontFamily: 'Inter, system-ui, sans-serif', fontSize: '16px', fontStyle: '700', color: '#ffffff' }).setOrigin(0.5);
        c.icone = this.add.text(40, -1, '', { fontFamily: 'Inter, system-ui, sans-serif', fontSize: '20px', fontStyle: '800', color: '#ffffff' }).setOrigin(0.5);
        c.add([c.caixa, c.rotulo, c.icone]);
        c.estado = null;
        this.frente.add(c);
        this.containersDocker.set(s.servico, c);
      }
      if (c.estado === s.estado) return;
      const anterior = c.estado;
      c.estado = s.estado;
      const cor = cores[s.estado] ?? cores.pendente;
      c.caixa.clear();
      if (s.estado === 'pendente') {
        c.caixa.lineStyle(3, 0x94a3b8, 0.7).strokeRoundedRect(-55, -23, 110, 46, 6);
        c.setAlpha(0.45);
      } else {
        c.caixa.fillStyle(cor).fillRoundedRect(-55, -23, 110, 46, 6);
        c.caixa.lineStyle(2, 0x000000, 0.18);
        for (let lx = -44; lx <= 44; lx += 11) c.caixa.lineBetween(lx, -17, lx, 17);
        c.caixa.lineStyle(3, 0x000000, 0.25).strokeRoundedRect(-55, -23, 110, 46, 6);
        c.setAlpha(1);
      }
      c.icone.setText(icones[s.estado] ?? '');
      this.tweens.killTweensOf(c);
      c.x = x;
      const subindo = ['iniciando', 'rodando', 'saudavel'].includes(s.estado) && (anterior === null || anterior === 'pendente' || anterior === 'parado');
      if (subindo) {
        // O guindaste desce o contêiner até o lugar dele.
        c.y = -60;
        this.tweens.add({
          targets: c, y, duration: 750, ease: 'Bounce.out',
          onUpdate: () => this.desenharGancho(x, Math.max(60, c.y - 34)),
          onComplete: () => {
            this.som('container');
            this.desenharGancho(560, 120);
            if (c.estado === 'iniciando') this.tweens.add({ targets: c, alpha: 0.55, duration: 450, yoyo: true, repeat: -1 });
          },
        });
      } else {
        c.y = y;
        if (s.estado === 'iniciando') this.tweens.add({ targets: c, alpha: 0.55, duration: 450, yoyo: true, repeat: -1 });
        if (s.estado === 'erro') {
          this.tweens.add({ targets: c, x: x + 8, duration: 60, yoyo: true, repeat: 5 });
          this.som('erroContainer');
        }
        if (s.estado === 'saudavel' && anterior === 'iniciando') this.som('check', { indice: 3 });
      }
    });
    const todos = servicos.length > 0 && servicos.every((s) => s.estado === 'rodando' || s.estado === 'saudavel');
    if (todos && !this.dockerPronto) {
      this.dockerPronto = true;
      this.expressao('feliz');
      this.som('pronto');
      this.tweens.add({ targets: this.cao, y: this.cao.y - 50, duration: 260, yoyo: true, repeat: 2, ease: 'Quad.out' });
    } else if (!todos && this.dockerPronto) {
      this.dockerPronto = false;
      this.expressao('normal');
    }
  }

  // Dormindo: sem specs no projeto.
  animarDormindo() {
    this.time.delayedCall(400, () => this.som('ronco'));
    this.time.addEvent({ delay: 3200, loop: true, callback: () => this.som('ronco') });
    this.expressao('dormindo');
    this.cao.y += 30;
    this.pernas.forEach((p) => (p.rotation = -1.4));
    this.cabeca.rotation = 0.5;
    this.cabeca.y += 40;
    this.rabo.rotation = -1.8;
    this.tweens.add({ targets: this.corpo, scaleY: 1.06, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    this.tweens.add({ targets: this.cabeca, y: this.cabeca.y + 5, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    this.time.addEvent({
      delay: 1100, loop: true,
      callback: () => {
        const t = this.texto(this.frente, 470, 170, 'z', 36 + Phaser.Math.Between(0, 20), '#cbd5e1');
        this.tweens.add({ targets: t, x: t.x + 70, y: 50, alpha: { from: 1, to: 0 }, duration: 2400, onComplete: () => t.destroy() });
      },
    });
  }
}

export function criarCharlinho(elemento, { sons = null } = {}) {
  const cena = new CenaCharlinho();
  cena.sons = sons;
  const jogo = new Phaser.Game({
    type: Phaser.AUTO,
    parent: elemento,
    width: LARGURA,
    height: ALTURA,
    transparent: true,
    scene: cena,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    banner: false,
    audio: { noAudio: true },
  });
  return {
    definir: (fase, opcoes) => cena.definir(fase, opcoes),
    destruir: () => jogo.destroy(true),
    jogo,
  };
}
