// L'annexe : l'arrière-salle foraine du Grand Bluff. Guirlandes, plancher de
// bois, trois échoppes à auvent rayé — grattage, courses, cage aux dés.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { profile, type GameId } from '../save';
import { pointer } from '../input';
import { go, type SceneName } from '../nav';
import { sfx } from '../audio/sfx';
import { drawText, drawTextScaled } from '../render/font';
import { createOffscreen } from '../render/screen';
import { drawButton, clickButtons, inRect, cutRect, cutRectOutline, pixelCircle, type Button } from '../render/ui';
import { requestHand } from '../render/cursor';
import { unlock } from '../achievements';
import { drawHorse } from './race';
import { drawDie } from './dice';
import { fmtChips, easeOutBack, clamp } from '../util';
import type { Scene } from './scene';

interface Stall {
  id: SceneName;
  game: GameId;
  name: string;
  tag: string;
  x: number;
  accent: string;
}

const STALLS: Stall[] = [
  { id: 'scratch', game: 'scratch', name: 'GRATTAGE', tag: 'TROIS PAREILS GAGNENT', x: 24, accent: PAL.orange },
  { id: 'race', game: 'race', name: 'LES COURSES', tag: 'SIX CANASSONS, UNE COTE', x: 175, accent: PAL.green },
  { id: 'dice', game: 'dice', name: 'LA CAGE', tag: 'TROIS DÉS, PAIE 30:1', x: 326, accent: PAL.violet },
];

const STALL_Y = 82;
const STALL_W = 130;
const STALL_H = 112;

const LIGHT_COLORS = [PAL.red, PAL.gold, PAL.cyan, PAL.green, PAL.pink];

/** Plancher de bois : lattes horizontales, nœuds et rainures. Construit une fois. */
let floor: HTMLCanvasElement | null = null;
function buildFloor(): HTMLCanvasElement {
  const h = 200;
  const { canvas, ctx } = createOffscreen(SCREEN.width, h);
  ctx.fillStyle = PAL.woodDark;
  ctx.fillRect(0, 0, SCREEN.width, h);
  for (let y = 0; y < h; y += 10) {
    ctx.fillStyle = PAL.wood;
    ctx.fillRect(0, y, SCREEN.width, 9);
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(0, y + 9, SCREEN.width, 1);
    // Jointures décalées une rangée sur deux + quelques nœuds.
    const off = (y / 10) % 2 === 0 ? 40 : 100;
    for (let x = off; x < SCREEN.width; x += 120) {
      ctx.fillRect(x, y, 1, 9);
      const kx = (x * 31 + y * 17) % SCREEN.width;
      ctx.fillStyle = PAL.woodLight;
      ctx.fillRect(kx, y + 3, 2, 1);
      ctx.fillStyle = PAL.woodDark;
    }
  }
  return canvas;
}

class AnnexeScene implements Scene {
  title = '';
  private t = 0;
  private buttons: Button[] = [];

  enter(): void {
    this.t = 0;
    unlock('annexe');
    this.buttons = [{ x: 170, y: 234, w: 140, h: 26, label: '← LA GRANDE SALLE', onClick: () => go('lobby') }];
  }

  update(dt: number): void {
    this.t += dt;
  }

  down(x: number, y: number): void {
    if (clickButtons(this.buttons, x, y)) return;
    for (const s of STALLS) {
      if (inRect(x, y, s.x, STALL_Y - 4, STALL_W, STALL_H + 8)) {
        sfx.click();
        go(s.id);
        return;
      }
    }
  }

  key(code: string): boolean {
    const idx = ['Digit1', 'Digit2', 'Digit3'].indexOf(code);
    if (idx >= 0) {
      go(STALLS[idx].id);
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------- dessin

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, 78);
    if (!floor) floor = buildFloor();
    ctx.drawImage(floor, 0, 78);
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(0, 78, SCREEN.width, 1);

    this.drawLights(ctx);

    const k = easeOutBack(clamp((this.t - 0.1) / 0.5, 0, 1));
    if (k > 0.01) {
      drawTextScaled(ctx, "L'ANNEXE", 240, 40, PAL.gold, 3 * k, { outline: PAL.black });
      if (this.t > 0.7) drawText(ctx, '★ LA FOIRE AUX JETONS ★', 240, 58, PAL.cyan, { align: 'center' });
    }

    STALLS.forEach((s, i) => this.drawStall(ctx, s, i));

    for (const b of this.buttons) drawButton(ctx, b);
    drawText(ctx, 'MÊMES JETONS, MÊMES MISSIONS, MÊME GLOIRE', 240, 263, PAL.gray, { align: 'center' });
  }

  /** Deux guirlandes d'ampoules qui pendent et clignotent en vague. */
  private drawLights(ctx: CanvasRenderingContext2D): void {
    for (let g = 0; g < 2; g++) {
      const y0 = 16 + g * 6;
      const sag = 7 + g * 3;
      for (let x = 8; x < SCREEN.width; x += 13) {
        const u = x / SCREEN.width;
        const y = Math.round(y0 + Math.sin(u * Math.PI * (3 + g)) * sag + sag);
        const idx = (x / 13 + g * 2) | 0;
        const on = Math.floor(this.t * 2.5 + idx * 0.7) % 3 !== 0;
        const col = LIGHT_COLORS[idx % LIGHT_COLORS.length];
        ctx.fillStyle = PAL.night3;
        ctx.fillRect(x, y - 2, 1, 2);
        ctx.fillStyle = on ? col : PAL.night2;
        ctx.fillRect(x - 1, y, 3, 3);
        if (on) {
          ctx.globalAlpha = 0.25;
          ctx.fillStyle = col;
          ctx.fillRect(x - 2, y - 1, 5, 5);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  private drawStall(ctx: CanvasRenderingContext2D, s: Stall, i: number): void {
    const intro = easeOutBack(clamp((this.t - 0.3 - i * 0.12) / 0.5, 0, 1));
    if (intro <= 0.01) return;
    const introY = Math.round((1 - intro) * 90);
    const hover = intro >= 1 && inRect(pointer.x, pointer.y, s.x, STALL_Y - 4, STALL_W, STALL_H + 8);
    if (hover) requestHand();
    const y = STALL_Y - (hover ? 3 : 0) + introY;

    // Ombre portée et caisse.
    ctx.fillStyle = PAL.black;
    ctx.fillRect(s.x + 6, STALL_Y + STALL_H + 2, STALL_W - 12, 2);
    cutRect(ctx, s.x + 2, y + 3, STALL_W, STALL_H, PAL.black);
    cutRect(ctx, s.x, y, STALL_W, STALL_H, PAL.night2);
    cutRectOutline(ctx, s.x, y, STALL_W, STALL_H, hover ? PAL.gold : PAL.night3);

    // Auvent rayé à festons.
    for (let c = 0; c < STALL_W - 4; c += 10) {
      ctx.fillStyle = (c / 10) % 2 === 0 ? s.accent : PAL.cream;
      ctx.fillRect(s.x + 2 + c, y + 2, Math.min(10, STALL_W - 4 - c), 10);
      ctx.fillRect(s.x + 2 + c + 2, y + 12, Math.min(6, STALL_W - 8 - c), 2);
    }
    ctx.fillStyle = PAL.black;
    ctx.fillRect(s.x + 2, y + 14, STALL_W - 4, 1);

    drawText(ctx, s.name, s.x + (STALL_W >> 1), y + 19, hover ? PAL.yellow : PAL.gold, { align: 'center' });
    ctx.fillStyle = hover ? PAL.gold : PAL.goldDark;
    ctx.fillRect(s.x + 6, y + 27, STALL_W - 12, 1);

    // Vitrine animée.
    const wx = s.x + 8;
    const wy = y + 31;
    const ww = STALL_W - 16;
    const wh = 48;
    cutRect(ctx, wx, wy, ww, wh, PAL.night0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(wx + 1, wy + 1, ww - 2, wh - 2);
    ctx.clip();
    this.drawIcon(ctx, s.id, wx + (ww >> 1), wy + (wh >> 1), hover);
    ctx.restore();
    cutRectOutline(ctx, wx, wy, ww, wh, PAL.night3);

    drawText(ctx, s.tag, s.x + (STALL_W >> 1), y + 85, PAL.gray, { align: 'center' });
    const st = profile.stats[s.game];
    const line = st.played > 0 ? `${st.played}P · ${st.net >= 0 ? '+' : ''}${fmtChips(st.net)}` : 'JAMAIS JOUÉ';
    drawText(ctx, line, s.x + (STALL_W >> 1), y + 97, st.net > 0 ? PAL.green : PAL.grayLight, { align: 'center' });
    drawText(ctx, String(STALLS.indexOf(s) + 1), s.x + 5, y + STALL_H - 10, PAL.night3);
  }

  private drawIcon(ctx: CanvasRenderingContext2D, id: SceneName, cx: number, cy: number, hover: boolean): void {
    if (id === 'scratch') {
      // Un ticket à moitié gratté, une pièce qui frotte.
      cutRect(ctx, cx - 24, cy - 14, 48, 28, PAL.cream);
      cutRectOutline(ctx, cx - 24, cy - 14, 48, 28, PAL.goldDark);
      drawTextScaled(ctx, '7', cx + 11, cy, PAL.red, 2);
      ctx.fillStyle = PAL.grayLight;
      ctx.fillRect(cx - 21, cy - 11, 22, 22);
      ctx.fillStyle = PAL.gray;
      ctx.fillRect(cx - 17, cy - 7, 4, 4);
      ctx.fillRect(cx - 9, cy + 1, 4, 4);
      if (hover) {
        const k = Math.sin(this.t * 7);
        pixelCircle(ctx, cx - 10 + Math.round(k * 9), cy - 2 + Math.round(Math.cos(this.t * 7) * 4), 5, PAL.gold);
        ctx.fillStyle = PAL.grayLight;
        for (let d = 0; d < 3; d++) ctx.fillRect(cx - 12 + d * 5, cy + 10 + ((Math.floor(this.t * 10) + d) % 3), 2, 2);
      } else {
        const blink = Math.floor(this.t * 2) % 2 === 0;
        if (blink) drawText(ctx, '★', cx + 11, cy - 12, PAL.yellow, { align: 'center' });
      }
    } else if (id === 'race') {
      // Un canasson au galop sur place, poussière derrière.
      const frame = Math.floor(this.t * (hover ? 10 : 5)) % 2;
      ctx.fillStyle = PAL.woodDark;
      ctx.fillRect(cx - 44, cy + 12, 88, 3);
      drawHorse(ctx, cx + (hover ? 4 : 0), cy + 10, PAL.woodLight, PAL.red, frame, true);
      if (hover) {
        ctx.fillStyle = PAL.woodLight;
        for (let d = 0; d < 4; d++) {
          const dx = cx - 14 - ((Math.floor(this.t * 16) * 3 + d * 7) % 24);
          ctx.fillRect(dx, cy + 8 - (d % 2) * 3, 2, 2);
        }
      }
      drawText(ctx, 'COTE 4.5', cx, cy - 16, hover ? PAL.gold : PAL.goldDark, { align: 'center' });
    } else {
      // La cage qui tourne, un dé qui saute.
      const a = this.t * (hover ? 5 : 1.2);
      const r = 17;
      ctx.fillStyle = PAL.goldDark;
      for (let s2 = 0; s2 < 26; s2++) {
        const u = (s2 / 26) * Math.PI * 2;
        ctx.fillRect(Math.round(cx + Math.cos(u) * r), Math.round(cy - 2 + Math.sin(u) * r), 1, 1);
      }
      for (let k = 0; k < 3; k++) {
        const rx = Math.cos(a + (k * Math.PI) / 3) * r;
        ctx.fillStyle = Math.sin(a + (k * Math.PI) / 3) >= 0 ? PAL.gold : PAL.night3;
        for (let s2 = 0; s2 < 18; s2++) {
          const u = (s2 / 18) * Math.PI * 2;
          ctx.fillRect(Math.round(cx + Math.sin(u) * rx), Math.round(cy - 2 - Math.cos(u) * r), 1, 1);
        }
      }
      const hop = hover ? Math.abs(Math.sin(this.t * 6)) * 6 : 0;
      drawDie(ctx, cx - 6, cy - 7 - Math.round(hop), 12, 1 + (Math.floor(this.t * (hover ? 8 : 1)) % 6));
    }
  }
}

export const annexeScene = new AnnexeScene();
