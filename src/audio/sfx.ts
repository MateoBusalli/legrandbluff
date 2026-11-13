// Tous les sons du casino, construits sur le synthé. Règle d'or : chaque action a un son,
// et les gains montent en gamme — plus c'est gros, plus ça chante.

import { settings } from '../settings';
import { synth } from './synth';

export const sfx = {
  /** Clic d'interface. */
  click(): void {
    synth.tone(660, 0.045, 0.05, { type: 'square', to: 520 });
  },

  /** Action refusée (pas assez de jetons, mise max…). */
  deny(): void {
    synth.tone(140, 0.12, 0.06, { type: 'square', to: 100 });
  },

  /** Jeton posé : double claquement d'argile. */
  chipPut(): void {
    synth.noise(0.03, 0.1, { filter: 'highpass', freq: 2600, q: 2 });
    synth.tone(190, 0.035, 0.05, { type: 'triangle' });
    synth.noise(0.025, 0.07, { filter: 'highpass', freq: 3200, q: 2, delay: 0.045 });
  },

  /** Jeton repris. */
  chipTake(): void {
    synth.noise(0.03, 0.06, { filter: 'highpass', freq: 2200, q: 2 });
    synth.tone(150, 0.04, 0.035, { type: 'triangle' });
  },

  /** Carte qui glisse sur le tapis. */
  cardDeal(): void {
    synth.noise(0.09, 0.07, { filter: 'bandpass', freq: 900, to: 2800, q: 1.2 });
  },

  /** Carte retournée : petit claquement sec. */
  cardFlip(): void {
    synth.noise(0.04, 0.09, { filter: 'bandpass', freq: 1600, q: 3 });
    synth.tone(240, 0.05, 0.04, { type: 'triangle', to: 180 });
  },

  /** Mélange du sabot. */
  shuffle(): void {
    for (let i = 0; i < 7; i++) synth.noise(0.05, 0.05, { filter: 'bandpass', freq: 1200 + i * 220, q: 2, delay: i * 0.07 });
  },

  /** Une pièce qui tinte (compteur de gains). L'index fait monter la hauteur. */
  coin(i = 0): void {
    const f = 1150 * Math.pow(1.03, Math.min(i, 24));
    synth.tone(f, 0.14, 0.045, { type: 'sine', detune: Math.random() * 18 - 9 });
    synth.tone(f * 1.504, 0.1, 0.02, { type: 'sine', delay: 0.012 });
  },

  /**
   * Gain, par palier : 0 = petit, 1 = correct, 2 = gros, 3 = énorme.
   * Arpèges majeurs de plus en plus longs et brillants.
   */
  win(tier: number): void {
    const base = 392; // sol
    const runs = [
      [0, 4],
      [0, 4, 7],
      [0, 4, 7, 12, 16],
      [0, 7, 12, 16, 19, 24, 28],
    ];
    const run = runs[Math.max(0, Math.min(3, tier))];
    run.forEach((semi, i) => {
      const f = base * Math.pow(2, semi / 12);
      synth.tone(f, 0.22, 0.07, { type: 'square', delay: i * 0.07 });
      synth.tone(f * 2, 0.18, 0.025, { type: 'sine', delay: i * 0.07 + 0.01 });
    });
    if (tier >= 3) {
      // Accord final tenu + scintillement.
      for (const m of [1, 1.26, 1.5, 2]) synth.tone(base * 2 * m, 0.9, 0.035, { delay: run.length * 0.07 + 0.05 });
      for (let i = 0; i < 8; i++) synth.tone(1800 + Math.random() * 1400, 0.1, 0.02, { delay: 0.3 + i * 0.09 });
    }
  },

  /** Perte : soupir grave, jamais punitif. */
  lose(): void {
    synth.tone(170, 0.28, 0.05, { type: 'triangle', to: 95 });
  },

  /** Égalité. */
  push(): void {
    synth.tone(330, 0.1, 0.04, { type: 'triangle' });
    synth.tone(330, 0.1, 0.04, { type: 'triangle', delay: 0.13 });
  },

  /** Dépassement au blackjack : la chute. */
  bust(): void {
    synth.tone(300, 0.1, 0.06, { type: 'square', to: 240 });
    synth.tone(220, 0.1, 0.06, { type: 'square', to: 170, delay: 0.1 });
    synth.tone(140, 0.22, 0.06, { type: 'square', to: 80, delay: 0.2 });
  },

  /** Cliquetis de la bille de roulette (fréquence selon la vitesse). */
  rouletteTick(speed: number): void {
    synth.noise(0.018, 0.05 + speed * 0.03, { filter: 'highpass', freq: 3600 + speed * 600, q: 3 });
  },

  /** La bille tombe dans une case. */
  ballSettle(): void {
    synth.noise(0.05, 0.1, { filter: 'bandpass', freq: 1900, q: 2 });
    synth.tone(95, 0.09, 0.07, { type: 'triangle' });
    synth.noise(0.03, 0.05, { filter: 'bandpass', freq: 2400, q: 2, delay: 0.07 });
  },

  /** Rouleau de machine à sous qui défile. */
  reelTick(): void {
    synth.noise(0.015, 0.03, { filter: 'highpass', freq: 2800, q: 2 });
  },

  /** Arrêt d'un rouleau. */
  reelStop(): void {
    synth.tone(130, 0.07, 0.08, { type: 'square', to: 100 });
    synth.noise(0.04, 0.06, { filter: 'lowpass', freq: 500 });
  },

  /** JACKPOT : sirène + pluie de pièces. */
  jackpot(): void {
    for (let i = 0; i < 6; i++) {
      synth.tone(i % 2 ? 660 : 880, 0.16, 0.06, { type: 'square', delay: i * 0.17 });
    }
    for (let i = 0; i < 14; i++) {
      synth.tone(1300 + Math.random() * 1500, 0.12, 0.03, { delay: 0.4 + i * 0.08 });
    }
  },

  /** Montée de niveau. */
  levelUp(): void {
    const notes = [262, 330, 392, 523, 659, 784];
    notes.forEach((f, i) => synth.tone(f, 0.2, 0.06, { type: 'square', delay: i * 0.08 }));
    synth.tone(1047, 0.6, 0.05, { delay: notes.length * 0.08 });
  },

  /** Bonus quotidien réclamé. */
  bonus(): void {
    [880, 1109, 1319, 1760].forEach((f, i) => synth.tone(f, 0.18, 0.05, { delay: i * 0.06 }));
  },

  /** Succès débloqué. */
  achievement(): void {
    synth.tone(523, 0.25, 0.05, { type: 'triangle' });
    synth.tone(784, 0.35, 0.05, { type: 'triangle', delay: 0.12 });
    synth.tone(1047, 0.4, 0.035, { delay: 0.24 });
  },

  /** Balayage (bannière, transition de scène). */
  whoosh(): void {
    synth.noise(0.2, 0.09, { filter: 'bandpass', freq: 2600, to: 320, q: 1.3 });
  },

  /** Canon à confettis : POP sourd puis sifflement qui monte. */
  cannon(): void {
    synth.noise(0.06, 0.12, { filter: 'lowpass', freq: 420 });
    synth.tone(90, 0.08, 0.09, { type: 'square', to: 60 });
    synth.noise(0.3, 0.05, { filter: 'bandpass', freq: 900, to: 4200, q: 2, delay: 0.05 });
    synth.noise(0.06, 0.1, { filter: 'lowpass', freq: 420, delay: 0.16 });
    synth.tone(90, 0.08, 0.08, { type: 'square', to: 60, delay: 0.16 });
  },

  /** La flamme de série s'éteint : pschitt mouillé, descendant. */
  fizzle(): void {
    synth.noise(0.35, 0.07, { filter: 'bandpass', freq: 3800, to: 600, q: 1.2 });
    synth.tone(220, 0.3, 0.035, { type: 'triangle', to: 70 });
  },

  /** Tampon « GARDÉE » au poker. */
  stamp(): void {
    synth.tone(220, 0.05, 0.08, { type: 'square', to: 150 });
    synth.noise(0.04, 0.07, { filter: 'lowpass', freq: 900 });
  },

  /** Levier de la machine à sous : cliquet puis claquement. */
  lever(): void {
    for (let i = 0; i < 3; i++) synth.noise(0.02, 0.06, { filter: 'highpass', freq: 3000, delay: i * 0.035 });
    synth.tone(120, 0.08, 0.08, { type: 'square', to: 90, delay: 0.12 });
  },

  /** Grattage : la pièce racle le ticket. */
  scratch(): void {
    synth.noise(0.035, 0.05, { filter: 'bandpass', freq: 2100 + Math.random() * 900, q: 1.4 });
  },

  /** Sabots sur la piste : deux coups sourds rapprochés. */
  hoof(): void {
    synth.noise(0.035, 0.05, { filter: 'lowpass', freq: 260 });
    synth.tone(72, 0.045, 0.045, { type: 'triangle', to: 55 });
    synth.noise(0.03, 0.035, { filter: 'lowpass', freq: 220, delay: 0.07 });
  },

  /** Appel au départ des courses : la petite trompette. */
  trumpet(): void {
    const notes = [392, 523, 659, 784, 659, 784];
    notes.forEach((f, i) => synth.tone(f, i === notes.length - 1 ? 0.3 : 0.13, 0.055, { type: 'square', delay: i * 0.13 }));
  },

  /** La cage aux dés qui tourne : cliquetis métallique. */
  cageTick(): void {
    synth.noise(0.02, 0.045, { filter: 'highpass', freq: 4200, q: 3 });
    synth.tone(1900 + Math.random() * 400, 0.03, 0.015, { type: 'triangle' });
  },

  /** Un dé tombe sur le tapis. */
  dieLand(): void {
    synth.noise(0.04, 0.09, { filter: 'lowpass', freq: 700 });
    synth.tone(160, 0.06, 0.06, { type: 'triangle', to: 120 });
  },
};

// ---------------------------------------------------------------------------
// Musique d'ambiance générative : lounge discret, basse + balais + vibraphone.
// Rien n'est enregistré : on planifie quelques notes d'avance à chaque frame.

const SPB = 60 / 88; // secondes par temps (88 bpm)

class Music {
  private nextBeat = 0;
  private beat = 0;

  update(): void {
    if (!synth.ready || !settings.music) {
      this.nextBeat = 0;
      return;
    }
    const now = synth.now;
    if (this.nextBeat === 0 || this.nextBeat < now - 1) this.nextBeat = now + 0.1;
    while (this.nextBeat < now + 0.35) {
      this.scheduleBeat(this.beat, this.nextBeat - now);
      this.beat++;
      this.nextBeat += SPB;
    }
  }

  private scheduleBeat(beat: number, delay: number): void {
    const bar = Math.floor(beat / 4) % 4;
    const b = beat % 4;
    // ii-V-I-vi en do : ré, sol, do, la.
    const roots = [146.83, 98.0, 130.81, 110.0];
    if (b === 0) synth.tone(roots[bar], 0.5, 0.05, { type: 'triangle', delay });
    if (b === 2) synth.tone(roots[bar] * (Math.random() < 0.3 ? 1.5 : 1.189), 0.4, 0.04, { type: 'triangle', delay });
    if (b === 1 || b === 3) synth.noise(0.07, 0.013, { filter: 'highpass', freq: 6000, delay });
    if (b === 0 && bar % 2 === 0 && Math.random() < 0.8) {
      const base = roots[bar] * 2;
      for (const m of [1, 1.1892, 1.4983, 1.7818]) synth.tone(base * m, 1.6, 0.01, { delay: delay + 0.02 });
    }
    if (Math.random() < 0.1) {
      const pent = [523.25, 587.33, 659.25, 783.99, 880];
      synth.tone(pent[Math.floor(Math.random() * pent.length)], 0.5, 0.016, { delay: delay + (Math.random() < 0.5 ? SPB / 2 : 0) });
    }
  }
}

export const music = new Music();
