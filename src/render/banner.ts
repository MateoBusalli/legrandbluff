// Bannière de résultat : un bandeau qui claque au milieu de l'écran, avec
// rayons tournants pour les gros gains. Un seul à la fois, le dernier gagne.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { drawText, drawTextScaled } from './font';
import { easeOutBack, clamp } from '../util';
import { sfx } from '../audio/sfx';

interface BannerState {
  text: string;
  sub: string;
  color: string;
  big: boolean;
  t: number;
  dur: number;
}

let state: BannerState | null = null;

export function banner(text: string, opts: { sub?: string; color?: string; big?: boolean; dur?: number } = {}): void {
  state = {
    text,
    sub: opts.sub ?? '',
    color: opts.color ?? PAL.yellow,
    big: !!opts.big,
    t: 0,
    dur: opts.dur ?? (opts.big ? 2.2 : 1.5),
  };
  sfx.whoosh();
}

export function clearBanner(): void {
  state = null;
}

export function updateBanner(dt: number): void {
  if (!state) return;
  state.t += dt;
  if (state.t > state.dur) state = null;
}

export function drawBanner(ctx: CanvasRenderingContext2D): void {
  if (!state) return;
  const s = state;
  const cy = 104;
  const h = s.big ? 46 : 32;
  const inK = easeOutBack(clamp(s.t / 0.22, 0, 1));
  const outK = clamp((s.dur - s.t) / 0.2, 0, 1);
  const k = Math.min(inK, 1) * outK;

  // Bandeau : deux volets qui se rejoignent depuis les bords.
  const half = Math.round((SCREEN.width / 2) * Math.min(1, inK) * outK);
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = PAL.night0;
  ctx.fillRect(240 - half, cy - (h >> 1), half, h);
  ctx.fillRect(240, cy - (h >> 1), half, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = PAL.gold;
  ctx.fillRect(240 - half, cy - (h >> 1), half * 2, 1);
  ctx.fillRect(240 - half, cy + (h >> 1) - 1, half * 2, 1);
  ctx.fillStyle = PAL.goldDark;
  ctx.fillRect(240 - half, cy - (h >> 1) + 2, half * 2, 1);
  ctx.fillRect(240 - half, cy + (h >> 1) - 3, half * 2, 1);

  // Rayons tournants derrière le texte (gros gains).
  if (s.big) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, cy - (h >> 1) + 3, SCREEN.width, h - 6);
    ctx.clip();
    ctx.globalAlpha = 0.14 * k;
    ctx.fillStyle = s.color;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + s.t * 0.7;
      ctx.beginPath();
      ctx.moveTo(240, cy);
      ctx.lineTo(240 + Math.cos(a) * 300, cy + Math.sin(a) * 300);
      ctx.lineTo(240 + Math.cos(a + 0.16) * 300, cy + Math.sin(a + 0.16) * 300);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  const pop = easeOutBack(clamp(s.t / 0.3, 0, 1)) * outK;
  const ty = s.sub ? cy - 5 : cy;
  drawTextScaled(ctx, s.text, 240, ty, s.color, (s.big ? 2.6 : 1.8) * pop, { outline: PAL.black });
  if (s.sub && s.t > 0.18) drawText(ctx, s.sub, 240, cy + 10, PAL.cream, { align: 'center', outline: PAL.black });
}
