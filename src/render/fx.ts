// Le jus : particules, textes flottants, secousses d'écran, flashs.
// Tout passe par le singleton `fx`, mis à jour et dessiné par la boucle principale.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { settings } from '../settings';
import { rfloat, rint, pick } from '../rng';
import { easeOutBack, easeInOutCubic, qBezier, clamp } from '../util';
import { drawTextScaled } from './font';
import { drawChip } from './ui';

type ParticleKind = 'px' | 'coin' | 'confetti' | 'spark';

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  t: number;
  dur: number;
  color: string;
  size: number;
  spin: number;
}

interface FloatText {
  x: number;
  y: number;
  str: string;
  color: string;
  t: number;
  dur: number;
  scale: number;
  rise: number;
}

const CONFETTI_COLORS = [PAL.red, PAL.gold, PAL.cyan, PAL.green, PAL.pink, PAL.violet, PAL.cream];

/** Jeton qui vole en arc (mise posée, gain qui rejoint le compteur). */
interface ChipFlight {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  denom: number;
  t: number;
  dur: number;
  delay: number;
  onArrive?: () => void;
}

/** Onde de choc : un anneau qui s'étend et s'efface. */
interface Ring {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
  color: string;
}

class Fx {
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private flights: ChipFlight[] = [];
  private rings: Ring[] = [];
  private shakeMag = 0;
  private flashColor = '';
  private flashAlpha = 0;
  private punchK = 0;
  private hitstopT = 0;
  private slowmoT = 0;
  // La fête : survit aux changements de scène (l'enseigne de la salle y participe).
  private partyT = 0;

  reset(): void {
    this.particles.length = 0;
    this.texts.length = 0;
    this.flights.length = 0;
    this.rings.length = 0;
    this.shakeMag = 0;
    this.flashAlpha = 0;
    this.punchK = 0;
    this.hitstopT = 0;
    this.slowmoT = 0;
  }

  // ---- Animations « abusées » (façon CloverPit), coupables via les options ----

  /** Gel d'image : le jeu se fige un instant sur l'impact. */
  hitstop(d: number): void {
    if (!settings.juice) return;
    this.hitstopT = Math.max(this.hitstopT, d);
  }

  /** À appeler chaque frame avec le dt réel. Renvoie true si l'image est gelée. */
  tickHitstop(dt: number): boolean {
    if (this.hitstopT <= 0) return false;
    this.hitstopT -= dt;
    return true;
  }

  /** Ralenti : le temps du jeu s'écoule à 35 % pendant d secondes. */
  slowmo(d: number): void {
    if (!settings.juice) return;
    this.slowmoT = Math.max(this.slowmoT, d);
  }

  /** À appeler chaque frame avec le dt réel : décompte et renvoie l'échelle de temps. */
  timeScale(dt: number): number {
    this.partyT = Math.max(0, this.partyT - dt);
    if (this.slowmoT <= 0) return 1;
    this.slowmoT -= dt;
    return 0.35;
  }

  /** Mode fête : la salle entière célèbre (enseigne, chenillard de bord d'écran). */
  party(d: number): void {
    this.partyT = Math.max(this.partyT, d);
  }

  partyActive(): boolean {
    return this.partyT > 0;
  }

  /** Coup de zoom : l'écran pousse vers l'avant puis se replace. */
  punch(m: number): void {
    if (!settings.juice) return;
    this.punchK = Math.min(1, this.punchK + m);
  }

  zoomScale(): number {
    return 1 + this.punchK * 0.08;
  }

  shockwave(x: number, y: number, color: string, delay = 0): void {
    if (!settings.juice) return;
    this.rings.push({ x, y, r: 4, t: -delay, dur: 0.38, color });
  }

  /**
   * Le paquet complet pour un gros gain : gel, zoom, flash, secousse, onde,
   * pièces. Les scènes gardent leurs sons et leurs bannières.
   */
  bigWin(x: number, y: number, tier: 1 | 2 | 3): void {
    if (!settings.juice) {
      this.flash(PAL.gold, 0.12 + tier * 0.08);
      this.shake(tier);
      this.coinBurst(x, y, 6 + tier * 6);
      return;
    }
    this.hitstop(tier >= 3 ? 0.18 : tier === 2 ? 0.1 : 0.06);
    this.punch(0.35 + tier * 0.2);
    this.flash(PAL.gold, 0.15 + tier * 0.1);
    this.shake(1.5 + tier);
    this.shockwave(x, y, PAL.gold);
    if (tier >= 2) this.shockwave(x, y, PAL.yellow, 0.1);
    this.coinBurst(x, y, 8 + tier * 10);
    if (tier >= 3) {
      this.shockwave(x, y, PAL.white, 0.2);
      this.coinRain(28);
    }
  }

  chipFly(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    denom: number,
    opts: { delay?: number; dur?: number; arc?: number; onArrive?: () => void } = {},
  ): void {
    const arc = opts.arc ?? 28;
    this.flights.push({
      x0,
      y0,
      cx: (x0 + x1) / 2 + rfloat(-8, 8),
      cy: Math.min(y0, y1) - arc,
      x1,
      y1,
      denom,
      t: 0,
      dur: opts.dur ?? 0.45,
      delay: opts.delay ?? 0,
      onArrive: opts.onArrive,
    });
  }

  shake(m: number): void {
    if (!settings.shake) return;
    this.shakeMag = Math.min(8, this.shakeMag + m);
  }

  offset(): [number, number] {
    if (this.shakeMag < 0.3) return [0, 0];
    return [Math.round(rfloat(-this.shakeMag, this.shakeMag)), Math.round(rfloat(-this.shakeMag, this.shakeMag))];
  }

  flash(color: string, alpha: number): void {
    this.flashColor = color;
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
  }

  sparkBurst(x: number, y: number, color: string, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = rfloat(0, Math.PI * 2);
      const v = rfloat(20, 90);
      this.particles.push({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        g: 40,
        t: 0,
        dur: rfloat(0.25, 0.6),
        color,
        size: 1,
        spin: 0,
      });
    }
  }

  /** Fontaine de pièces d'or (gains). */
  coinBurst(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind: 'coin',
        x: x + rfloat(-6, 6),
        y,
        vx: rfloat(-55, 55),
        vy: rfloat(-150, -60),
        g: 260,
        t: 0,
        dur: rfloat(1.0, 1.8),
        color: PAL.gold,
        size: rint(2, 3),
        spin: rfloat(2, 7),
      });
    }
  }

  /** Pluie de pièces depuis le haut de l'écran (jackpot). */
  coinRain(n: number): void {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind: 'coin',
        x: rfloat(10, SCREEN.width - 10),
        y: rfloat(-60, -4),
        vx: rfloat(-15, 15),
        vy: rfloat(30, 90),
        g: 230,
        t: 0,
        dur: rfloat(1.6, 2.6),
        color: PAL.gold,
        size: rint(2, 3),
        spin: rfloat(2, 7),
      });
    }
  }

  confettiBurst(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind: 'confetti',
        x,
        y,
        vx: rfloat(-80, 80),
        vy: rfloat(-140, -40),
        g: 150,
        t: 0,
        dur: rfloat(0.9, 1.9),
        color: pick(CONFETTI_COLORS),
        size: 2,
        spin: rfloat(4, 11),
      });
    }
  }

  /** Canons à confettis : deux salves croisées depuis les coins bas de l'écran. */
  confettiCannons(n: number): void {
    for (let i = 0; i < n; i++) {
      const left = i % 2 === 0;
      this.particles.push({
        kind: 'confetti',
        x: left ? 4 : SCREEN.width - 4,
        y: SCREEN.height - 6,
        vx: (left ? 1 : -1) * rfloat(60, 190),
        vy: rfloat(-290, -170),
        g: 210,
        t: -rfloat(0, 0.25), // salve étalée, pas un bloc
        dur: rfloat(1.4, 2.4),
        color: pick(CONFETTI_COLORS),
        size: 2,
        spin: rfloat(4, 11),
      });
    }
  }

  /** Volutes de fumée : pixels gris qui montent en dérivant (flamme éteinte, cigare). */
  smoke(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind: 'px',
        x: x + rfloat(-3, 3),
        y: y + rfloat(-2, 2),
        vx: rfloat(-6, 6),
        vy: rfloat(-18, -8),
        g: -14, // la fumée accélère vers le haut
        t: -i * 0.06,
        dur: rfloat(0.5, 1.1),
        color: pick([PAL.gray, PAL.grayLight]),
        size: 1,
        spin: 0,
      });
    }
  }

  /** Texte qui surgit (pop) puis monte en s'effaçant. */
  floatText(x: number, y: number, str: string, color: string, opts: { scale?: number; dur?: number; rise?: number } = {}): void {
    this.texts.push({
      x,
      y,
      str,
      color,
      t: 0,
      dur: opts.dur ?? 1.2,
      scale: opts.scale ?? 1,
      rise: opts.rise ?? 14,
    });
  }

  update(dt: number): void {
    this.shakeMag = Math.max(0, this.shakeMag - dt * 14);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.4);
    this.punchK = Math.max(0, this.punchK - dt * 5);
    for (const r of this.rings) {
      r.t += dt;
      if (r.t > 0) r.r += 190 * dt;
    }
    this.rings = this.rings.filter((r) => r.t < r.dur);
    // Vols de jetons : les callbacks d'arrivée sont appelés après la boucle.
    const arrived: (() => void)[] = [];
    for (const f of this.flights) {
      if (f.delay > 0) {
        f.delay -= dt;
        continue;
      }
      f.t += dt;
      if (f.t >= f.dur && f.onArrive) arrived.push(f.onArrive);
    }
    this.flights = this.flights.filter((f) => f.t < f.dur);
    for (const cb of arrived) cb();
    for (const p of this.particles) {
      p.t += dt;
      if (p.t < 0) continue; // salve différée : la particule attend son tour
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'confetti') p.vx *= 1 - dt * 1.6;
      if (p.kind === 'spark') {
        p.vx *= 1 - dt * 3;
        p.vy *= 1 - dt * 3;
      }
    }
    this.particles = this.particles.filter((p) => p.t < p.dur && p.y < SCREEN.height + 8 && p.y > -12);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < t.dur);
  }

  /** Particules et textes, dessinés dans le repère secoué. */
  drawWorld(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      if (p.t < 0) continue;
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      const left = 1 - p.t / p.dur;
      if (p.kind === 'coin') {
        // La pièce "tourne" : sa largeur oscille.
        const w = Math.max(1, Math.round(Math.abs(Math.cos(p.t * p.spin)) * p.size * 2));
        ctx.fillStyle = PAL.goldDark;
        ctx.fillRect(x - (w >> 1), y - p.size + 1, w, p.size * 2);
        ctx.fillStyle = p.color;
        ctx.fillRect(x - (w >> 1), y - p.size, w, p.size * 2);
        if (w > 2) {
          ctx.fillStyle = PAL.yellow;
          ctx.fillRect(x - (w >> 1) + 1, y - p.size + 1, 1, p.size);
        }
      } else if (p.kind === 'confetti') {
        const flat = Math.abs(Math.sin(p.t * p.spin)) < 0.4;
        ctx.fillStyle = p.color;
        if (flat) ctx.fillRect(x - 1, y, 3, 1);
        else ctx.fillRect(x, y - 1, 1, 3);
      } else {
        if (left < 0.4 && Math.floor(p.t * 30) % 2 === 0) continue; // scintille en mourant
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, p.size, p.size);
      }
    }
    for (const r of this.rings) {
      if (r.t < 0) continue;
      const a = 1 - r.t / r.dur;
      ctx.globalAlpha = a * 0.8;
      ctx.fillStyle = r.color;
      const steps = Math.max(24, Math.round(r.r * 0.9));
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        ctx.fillRect(Math.round(r.x + Math.cos(ang) * r.r), Math.round(r.y + Math.sin(ang) * r.r), 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    for (const f of this.flights) {
      if (f.delay > 0) continue;
      const k = easeInOutCubic(clamp(f.t / f.dur, 0, 1));
      const x = Math.round(qBezier(f.x0, f.cx, f.x1, k));
      const y = Math.round(qBezier(f.y0, f.cy, f.y1, k));
      drawChip(ctx, x, y, 6, f.denom);
    }
    for (const t of this.texts) {
      const pop = easeOutBack(Math.min(1, t.t * 4));
      const fade = t.t / t.dur;
      const y = t.y - fade * t.rise;
      if (fade > 0.75 && Math.floor(t.t * 24) % 2 === 0) continue; // clignote en fin de vie
      drawTextScaled(ctx, t.str, t.x, y, t.color, t.scale * pop, { outline: PAL.black });
    }
  }

  /** Flash plein écran, hors secousse. */
  drawOverlay(ctx: CanvasRenderingContext2D): void {
    // Mode fête : chenillard coloré sur le pourtour de l'écran, qui s'estompe à la fin.
    if (this.partyT > 0) {
      const a = Math.min(1, this.partyT / 1.5);
      const tick = Math.floor(performance.now() / 110);
      ctx.globalAlpha = 0.9 * a;
      const step = 16;
      const perim = (SCREEN.width + SCREEN.height) * 2;
      for (let d = 0; d < perim; d += step) {
        let x: number;
        let y: number;
        if (d < SCREEN.width) {
          x = d;
          y = 14; // sous la barre du haut
        } else if (d < SCREEN.width + SCREEN.height) {
          x = SCREEN.width - 3;
          y = d - SCREEN.width;
        } else if (d < SCREEN.width * 2 + SCREEN.height) {
          x = SCREEN.width - (d - SCREEN.width - SCREEN.height);
          y = SCREEN.height - 3;
        } else {
          x = 1;
          y = SCREEN.height - (d - SCREEN.width * 2 - SCREEN.height);
        }
        ctx.fillStyle = CONFETTI_COLORS[(Math.floor(d / step) + tick) % CONFETTI_COLORS.length];
        ctx.fillRect(Math.round(x), Math.round(y), 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    if (this.flashAlpha > 0.01) {
      ctx.globalAlpha = Math.min(0.85, this.flashAlpha);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
      ctx.globalAlpha = 1;
    }
  }
}

export const fx = new Fx();
