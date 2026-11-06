// Post-traitement léger : vignette qui assombrit les bords, ambiance de salle enfumée.

import { SCREEN } from '../config';
import { createOffscreen } from './screen';

let vignette: HTMLCanvasElement | null = null;

function build(): HTMLCanvasElement {
  const { canvas, ctx } = createOffscreen(SCREEN.width, SCREEN.height);
  const g = ctx.createRadialGradient(240, 125, 90, 240, 135, 300);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.7, 'rgba(0,0,0,0.14)');
  g.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
  return canvas;
}

export function drawVignette(ctx: CanvasRenderingContext2D): void {
  if (!vignette) vignette = build();
  ctx.drawImage(vignette, 0, 0);
}
