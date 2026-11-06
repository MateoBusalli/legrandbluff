// Curseur pixel maison : flèche crème, main quand un élément est cliquable.
// Les widgets appellent requestHand() pendant leur dessin ; main remet à zéro chaque frame.

import { pointer } from '../input';
import { PAL } from '../palette';

// '#' = contour (encre), 'o' = remplissage (crème).
const ARROW = [
  '#......',
  '##.....',
  '#o#....',
  '#oo#...',
  '#ooo#..',
  '#oooo#.',
  '#ooooo#',
  '#oo####',
  '#o#....',
  '##.....',
];

const HAND = [
  '..##...',
  '.#oo#..',
  '.#oo#..',
  '.#oo#..',
  '##oo###',
  '#ooooo#',
  '#ooooo#',
  '#ooooo#',
  '.#oooo#',
  '..####.',
];

let hand = false;

export function requestHand(): void {
  hand = true;
}

export function resetCursor(): void {
  hand = false;
}

export function drawCursor(ctx: CanvasRenderingContext2D): void {
  const x = Math.round(pointer.x);
  const y = Math.round(pointer.y);
  if (x < -10 || y < -10) return;
  const rows = hand ? HAND : ARROW;
  const ox = hand ? -3 : 0; // la main pointe avec l'index
  for (let ry = 0; ry < rows.length; ry++) {
    const row = rows[ry];
    for (let rx = 0; rx < row.length; rx++) {
      const ch = row[rx];
      if (ch === '.') continue;
      ctx.fillStyle = ch === '#' ? PAL.ink : PAL.cream;
      ctx.fillRect(x + rx + ox, y + ry, 1, 1);
    }
  }
}
