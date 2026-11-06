// Dessin des cartes à jouer et sprite animé (donne, retournement, surbrillance).

import { PAL, SUIT_COLORS } from '../palette';
import { rankLabel, SUIT_CH, type Card } from '../game/deck';
import { drawText, drawTextScaled } from './font';
import { cutRect, cutRectOutline } from './ui';
import { clamp, easeOutCubic } from '../util';

export const CARD_W = 24;
export const CARD_H = 34;
export const BIG_W = 34;
export const BIG_H = 48;

export interface CardDrawOpts {
  big?: boolean;
  /** Largeur écrasée pendant un retournement, dans [0, 1]. */
  wScale?: number;
  /** Couleur de surbrillance (contour). */
  glow?: string;
  /** Carte grisée (défausse au vidéo poker). */
  dim?: boolean;
}

function drawBack(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  cutRect(ctx, x, y, w, h, PAL.redDark);
  cutRectOutline(ctx, x, y, w, h, PAL.cream);
  ctx.fillStyle = PAL.red;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  // Treillis de losanges dorés.
  ctx.fillStyle = PAL.gold;
  for (let j = 4; j < h - 4; j += 4) {
    for (let i = 3 + ((j >> 2) % 2) * 2; i < w - 4; i += 4) {
      ctx.fillRect(x + i, y + j, 1, 1);
    }
  }
  ctx.fillStyle = PAL.redDark;
  ctx.fillRect(x + 2, y + 2, w - 4, 1);
}

/** Dessine une carte (coin haut-gauche). `card` null = dos. */
export function drawCard(ctx: CanvasRenderingContext2D, x: number, y: number, card: Card | null, opts: CardDrawOpts = {}): void {
  const W = opts.big ? BIG_W : CARD_W;
  const H = opts.big ? BIG_H : CARD_H;
  const ws = clamp(opts.wScale ?? 1, 0, 1);
  const w = Math.max(2, Math.round(W * ws));
  const ox = x + ((W - w) >> 1);

  // Ombre portée.
  cutRect(ctx, ox + 1, y + 2, w, H, PAL.black);

  if (opts.glow) cutRectOutline(ctx, ox - 1, y - 1, w + 2, H + 2, opts.glow);

  if (!card) {
    drawBack(ctx, ox, y, w, H);
    return;
  }

  cutRect(ctx, ox, y, w, H, PAL.cream);
  ctx.fillStyle = PAL.creamShade;
  ctx.fillRect(ox + 1, y + H - 1, w - 2, 1);
  ctx.fillRect(ox + w - 1, y + 1, 1, H - 2);

  // En plein retournement, pas de détails : la carte est trop écrasée.
  if (ws < 0.8) return;

  const col = SUIT_COLORS[card.s];
  const label = rankLabel(card.r);
  const suit = SUIT_CH[card.s];
  const pad = opts.big ? 3 : 2;
  drawText(ctx, label, ox + pad + 1, y + pad + 1, col);
  drawText(ctx, suit, ox + pad + 1, y + pad + 8, col);

  const cx = ox + (w >> 1);
  const cy = y + (H >> 1) + (opts.big ? 5 : 4);
  if (card.r >= 11) {
    // Figure : grande lettre encadrée.
    const fw = opts.big ? 16 : 13;
    const fh = opts.big ? 20 : 16;
    cutRectOutline(ctx, cx - (fw >> 1), cy - (fh >> 1), fw, fh, PAL.creamShade);
    drawTextScaled(ctx, label, cx, cy, col, 2);
    drawText(ctx, suit, ox + w - pad - 5, y + H - pad - 5, col);
  } else if (card.r === 1) {
    drawTextScaled(ctx, suit, cx, cy, col, opts.big ? 3 : 2);
    drawText(ctx, '★', cx - 2, y + H - pad - 6, PAL.gold);
  } else {
    drawTextScaled(ctx, suit, cx, cy, col, opts.big ? 3 : 2);
  }

  if (opts.dim) {
    ctx.globalAlpha = 0.55;
    cutRect(ctx, ox, y, w, H, PAL.night1);
    ctx.globalAlpha = 1;
  }
}

/** Sprite de carte : trajectoire avec easing + retournement. */
export class CardSprite {
  card: Card;
  big: boolean;
  x: number;
  y: number;
  faceUp = false;
  hold = false;

  private sx = 0;
  private sy = 0;
  private tx = 0;
  private ty = 0;
  private t = 0;
  private dur = 0;
  private delay = 0;
  private flipT = 1;
  private flipDelay = 0;
  private hop = 0;
  private k = 1;

  constructor(card: Card, x: number, y: number, big = false) {
    this.card = card;
    this.x = x;
    this.y = y;
    this.tx = x;
    this.ty = y;
    this.big = big;
  }

  /** `hop` : hauteur du petit saut en vol (la carte décolle de la table). */
  moveTo(tx: number, ty: number, dur: number, delay = 0, hop = 0): void {
    this.sx = this.x;
    this.sy = this.y;
    this.tx = tx;
    this.ty = ty;
    this.dur = dur;
    this.delay = delay;
    this.hop = hop;
    this.t = 0;
    this.k = 0;
  }

  /** Lance le retournement (dos ↔ face). */
  flip(delay = 0): void {
    this.flipT = 0;
    this.flipDelay = delay;
  }

  get settled(): boolean {
    return this.t >= this.dur + this.delay && this.flipT >= 1;
  }

  update(dt: number): void {
    if (this.t < this.dur + this.delay) {
      this.t += dt;
      this.k = easeOutCubic(clamp((this.t - this.delay) / Math.max(0.001, this.dur), 0, 1));
      this.x = this.sx + (this.tx - this.sx) * this.k;
      this.y = this.sy + (this.ty - this.sy) * this.k;
    } else {
      this.k = 1;
    }
    if (this.flipT < 1) {
      if (this.flipDelay > 0) this.flipDelay -= dt;
      else {
        const before = this.flipT;
        this.flipT = Math.min(1, this.flipT + dt * 5);
        if (before < 0.5 && this.flipT >= 0.5) this.faceUp = !this.faceUp;
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, opts: { glow?: string; dim?: boolean; lift?: number } = {}): void {
    const ws = this.flipT < 1 ? Math.abs(Math.cos(Math.PI * this.flipT)) : 1;
    const hopY = this.k < 1 ? Math.sin(Math.PI * this.k) * this.hop : 0;
    drawCard(ctx, Math.round(this.x), Math.round(this.y - hopY - (opts.lift ?? 0)), this.faceUp ? this.card : null, {
      big: this.big,
      wScale: ws,
      glow: opts.glow,
      dim: opts.dim,
    });
  }
}
