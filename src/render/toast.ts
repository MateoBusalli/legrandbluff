// Toasts (succès, bonus, infos) : un panneau qui glisse depuis le haut, l'un après l'autre.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { drawText, textWidth } from './font';
import { cutRect, cutRectOutline } from './ui';
import { easeOutCubic } from '../util';

interface Toast {
  title: string;
  sub: string;
  t: number;
}

const DUR = 2.8;
const SLIDE = 0.25;

const queue: Toast[] = [];

export function toast(title: string, sub = ''): void {
  queue.push({ title, sub, t: 0 });
}

export function updateToasts(dt: number): void {
  if (queue.length === 0) return;
  queue[0].t += dt;
  if (queue[0].t > DUR) queue.shift();
}

export function drawToasts(ctx: CanvasRenderingContext2D): void {
  const t = queue[0];
  if (!t) return;
  const w = Math.max(textWidth(t.title), textWidth(t.sub)) + 20;
  const h = t.sub ? 24 : 15;
  const x = Math.floor((SCREEN.width - w) / 2);
  let k = 1;
  if (t.t < SLIDE) k = easeOutCubic(t.t / SLIDE);
  else if (t.t > DUR - SLIDE) k = easeOutCubic((DUR - t.t) / SLIDE);
  const y = Math.round(-h + (14 + h) * k);
  cutRect(ctx, x, y, w, h, PAL.night1);
  cutRectOutline(ctx, x, y, w, h, PAL.gold);
  drawText(ctx, t.title, x + Math.floor(w / 2), y + 4, PAL.gold, { align: 'center' });
  if (t.sub) drawText(ctx, t.sub, x + Math.floor(w / 2), y + 13, PAL.cream, { align: 'center' });
}
