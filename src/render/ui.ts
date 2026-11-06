// Widgets communs v2 : panneaux, boutons à relief, plaques, jetons, dock.
// Style : sombre biseauté, bordures crème, l'action principale est un bouton OR plein.

import { pointer } from '../input';
import { PAL } from '../palette';
import { sfx } from '../audio/sfx';
import { drawText, textWidth } from './font';
import { requestHand } from './cursor';

export function inRect(x: number, y: number, rx: number, ry: number, rw: number, rh: number): boolean {
  return x >= rx && x < rx + rw && y >= ry && y < ry + rh;
}

/** Cercle plein net (balayage ligne à ligne, pas d'anticrénelage). */
export function pixelCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    ctx.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1);
  }
}

/** Rectangle à coins coupés d'un pixel (la forme de base de toute l'interface). */
export function cutRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y, w - 2, h);
  ctx.fillRect(x, y + 1, w, h - 2);
}

/** Contour à coins coupés. */
export function cutRectOutline(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y, w - 2, 1);
  ctx.fillRect(x + 1, y + h - 1, w - 2, 1);
  ctx.fillRect(x, y + 1, 1, h - 2);
  ctx.fillRect(x + w - 1, y + 1, 1, h - 2);
}

export interface PanelOpts {
  fill?: string;
  border?: string;
  title?: string;
  titleColor?: string;
}

export function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, opts: PanelOpts = {}): void {
  cutRect(ctx, x + 1, y + 2, w, h, PAL.black); // ombre portée
  cutRect(ctx, x, y, w, h, opts.fill ?? PAL.night1);
  // Biseau : liseré clair en haut, sombre en bas.
  ctx.fillStyle = PAL.night3;
  ctx.fillRect(x + 2, y + 1, w - 4, 1);
  ctx.fillStyle = PAL.black;
  ctx.fillRect(x + 2, y + h - 2, w - 4, 1);
  cutRectOutline(ctx, x, y, w, h, opts.border ?? PAL.night3);
  if (opts.title) {
    const tw = textWidth(opts.title);
    ctx.fillStyle = opts.fill ?? PAL.night1;
    ctx.fillRect(x + Math.floor((w - tw) / 2) - 4, y - 3, tw + 8, 8);
    drawText(ctx, opts.title, x + Math.floor(w / 2), y - 2, opts.titleColor ?? PAL.gold, { align: 'center' });
  }
}

/** Plaque-ruban : titre posé sur la table (nom du jeu, message central…). */
export function drawPlaque(ctx: CanvasRenderingContext2D, cx: number, y: number, text: string, opts: { color?: string; border?: string } = {}): void {
  const tw = textWidth(text);
  const w = tw + 22;
  const x = Math.round(cx - w / 2);
  const h = 13;
  cutRect(ctx, x + 1, y + 1, w, h, PAL.black);
  cutRect(ctx, x, y, w, h, PAL.night1);
  cutRectOutline(ctx, x, y, w, h, opts.border ?? PAL.goldDark);
  // Encoches latérales.
  ctx.fillStyle = opts.border ?? PAL.goldDark;
  ctx.fillRect(x - 3, y + 3, 3, h - 6);
  ctx.fillRect(x + w, y + 3, 3, h - 6);
  ctx.fillStyle = PAL.black;
  ctx.fillRect(x - 3, y + 5, 1, h - 10);
  ctx.fillRect(x + w + 2, y + 5, 1, h - 10);
  drawText(ctx, text, cx, y + 4, opts.color ?? PAL.cream, { align: 'center' });
}

// ---------------------------------------------------------------------------
// Dock : la bande d'actions commune en bas de chaque table.

export const DOCK_Y = 220;
export const DOCK_H = 46;

export function drawDock(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = PAL.night1;
  ctx.fillRect(0, DOCK_Y, 480, 270 - DOCK_Y);
  ctx.fillStyle = PAL.goldDark;
  ctx.fillRect(0, DOCK_Y, 480, 1);
  ctx.fillStyle = PAL.night3;
  ctx.fillRect(0, DOCK_Y + 1, 480, 1);
}

// ---------------------------------------------------------------------------
// Boutons

export interface Button {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  onClick: () => void;
  enabled?: boolean;
  visible?: boolean;
  /** Bouton d'action principale : plein or, texte encre. */
  primary?: boolean;
  /** Couleur du libellé (boutons secondaires). */
  accent?: string;
  /** Raccourci affiché en petit. */
  hotkey?: string;
}

export function buttonHover(b: Button): boolean {
  return b.visible !== false && b.enabled !== false && inRect(pointer.x, pointer.y, b.x, b.y, b.w, b.h);
}

export function drawButton(ctx: CanvasRenderingContext2D, b: Button): void {
  if (b.visible === false) return;
  const enabled = b.enabled !== false;
  const hover = enabled && buttonHover(b);
  if (hover) requestHand();
  const press = hover && pointer.down ? 2 : 0;
  const y = b.y + press;
  // Ombre (écrasée quand on appuie).
  cutRect(ctx, b.x + 1, b.y + 3, b.w, b.h, PAL.black);

  if (b.primary && enabled) {
    cutRect(ctx, b.x, y, b.w, b.h, hover ? PAL.yellow : PAL.gold);
    ctx.fillStyle = PAL.yellow;
    ctx.fillRect(b.x + 2, y + 1, b.w - 4, 1);
    ctx.fillStyle = PAL.goldDark;
    ctx.fillRect(b.x + 2, y + b.h - 2, b.w - 4, 1);
    cutRectOutline(ctx, b.x, y, b.w, b.h, PAL.goldDark);
  } else {
    cutRect(ctx, b.x, y, b.w, b.h, !enabled ? PAL.night1 : hover ? PAL.night3 : PAL.night2);
    ctx.fillStyle = enabled ? PAL.night3 : PAL.night2;
    ctx.fillRect(b.x + 2, y + 1, b.w - 4, 1);
    ctx.fillStyle = PAL.black;
    ctx.fillRect(b.x + 2, y + b.h - 2, b.w - 4, 1);
    cutRectOutline(ctx, b.x, y, b.w, b.h, !enabled ? PAL.night3 : hover ? PAL.gold : PAL.gray);
  }

  const col = !enabled ? PAL.gray : b.primary ? PAL.ink : (b.accent ?? PAL.cream);
  const hasHotkey = !!b.hotkey && b.h >= 24;
  const cy = y + Math.floor((b.h - (hasHotkey ? 13 : 5)) / 2);
  drawText(ctx, b.label, b.x + Math.floor(b.w / 2), cy, col, { align: 'center' });
  if (hasHotkey) {
    drawText(ctx, b.hotkey!, b.x + Math.floor(b.w / 2), cy + 9, b.primary && enabled ? PAL.goldDark : PAL.gray, { align: 'center' });
  } else if (b.hotkey && b.w > textWidth(b.label) + textWidth(b.hotkey) + 16) {
    drawText(ctx, b.hotkey, b.x + b.w - 4, cy, b.primary && enabled ? PAL.goldDark : PAL.gray, { align: 'right' });
  }
}

/** Gère un clic sur une liste de boutons. Renvoie true si un bouton a réagi. */
export function clickButtons(btns: Button[], x: number, y: number): boolean {
  for (const b of btns) {
    if (b.visible === false) continue;
    if (!inRect(x, y, b.x, b.y, b.w, b.h)) continue;
    if (b.enabled === false) {
      sfx.deny();
      return true;
    }
    sfx.click();
    b.onClick();
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Réglages (recettes d'Overcue)

/** Interrupteur : une piste et un bouton qui glisse. `on` est animé (0 → 1). */
export function drawSwitch(ctx: CanvasRenderingContext2D, x: number, y: number, on: number, hover: boolean): void {
  const w = 26;
  const h = 11;
  cutRect(ctx, x, y, w, h, on > 0.5 ? PAL.feltLamp : PAL.night2);
  cutRectOutline(ctx, x, y, w, h, on > 0.5 ? PAL.green : PAL.night3);
  const kx = Math.round(x + 1 + on * (w - 11));
  cutRect(ctx, kx, y + 1, 9, h - 2, on > 0.5 ? PAL.green : PAL.gray);
  cutRectOutline(ctx, kx, y + 1, 9, h - 2, hover ? PAL.white : on > 0.5 ? PAL.cream : PAL.grayLight);
}

/** Piste de réglage continu (volume) : la part remplie, et un curseur. */
export function drawSlider(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, value: number, hover: boolean): void {
  const cy = y + 5;
  ctx.fillStyle = PAL.night2;
  ctx.fillRect(x, cy, w, 3);
  ctx.fillStyle = PAL.gold;
  ctx.fillRect(x, cy, Math.round(w * value), 3);
  const kx = Math.round(x + (w - 5) * value);
  cutRect(ctx, kx, y, 5, 11, hover ? PAL.cream : PAL.gold);
  cutRectOutline(ctx, kx, y, 5, 11, hover ? PAL.white : PAL.goldDark);
}

// ---------------------------------------------------------------------------
// Jetons

export interface ChipStyle {
  base: string;
  stripe: string;
  hi: string;
  text: string;
}

export function chipStyle(denom: number): ChipStyle {
  if (denom >= 1000) return { base: PAL.gold, stripe: PAL.ink, hi: PAL.yellow, text: PAL.ink };
  if (denom >= 500) return { base: PAL.violetDark, stripe: PAL.cream, hi: PAL.violet, text: PAL.white };
  if (denom >= 100) return { base: PAL.blue, stripe: PAL.cream, hi: PAL.cyan, text: PAL.white };
  if (denom >= 25) return { base: PAL.greenDark, stripe: PAL.cream, hi: PAL.green, text: PAL.white };
  if (denom >= 5) return { base: PAL.red, stripe: PAL.cream, hi: PAL.orange, text: PAL.white };
  return { base: PAL.creamShade, stripe: PAL.gray, hi: PAL.cream, text: PAL.ink };
}

export function chipLabel(denom: number): string {
  return denom >= 1000 ? denom / 1000 + 'K' : String(denom);
}

/** Un jeton vu de dessus, valeur imprimée si assez grand. */
export function drawChip(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, denom: number): void {
  const st = chipStyle(denom);
  pixelCircle(ctx, cx, cy + 1, r, PAL.black);
  pixelCircle(ctx, cx, cy, r, st.base);
  ctx.fillStyle = st.stripe;
  const d = r - 1;
  ctx.fillRect(cx - 1, cy - r, 2, 2);
  ctx.fillRect(cx - 1, cy + r - 1, 2, 2);
  ctx.fillRect(cx - r, cy - 1, 2, 2);
  ctx.fillRect(cx + r - 1, cy - 1, 2, 2);
  if (r >= 7) {
    const k = Math.round(d * 0.71);
    ctx.fillRect(cx - k, cy - k, 2, 2);
    ctx.fillRect(cx + k - 1, cy - k, 2, 2);
    ctx.fillRect(cx - k, cy + k - 1, 2, 2);
    ctx.fillRect(cx + k - 1, cy + k - 1, 2, 2);
  }
  pixelCircle(ctx, cx, cy, r - 3, st.hi);
  pixelCircle(ctx, cx, cy, r - 4, st.base);
  if (r >= 9) drawText(ctx, chipLabel(denom), cx + 1, cy - 2, st.text, { align: 'center' });
}

/** Décompose un montant en jetons (plus gros d'abord). */
export function chipsFor(amount: number): number[] {
  const out: number[] = [];
  let rest = Math.floor(amount);
  for (const d of [1000, 500, 100, 25, 5, 1]) {
    while (rest >= d && out.length < 40) {
      out.push(d);
      rest -= d;
    }
  }
  return out;
}

/** Une pile de jetons représentant un montant (8 jetons visibles max). */
export function drawChipStack(ctx: CanvasRenderingContext2D, cx: number, cy: number, amount: number, r = 6): void {
  const chips = chipsFor(amount).reverse();
  const shown = chips.slice(Math.max(0, chips.length - 8));
  shown.forEach((d, i) => {
    const st = chipStyle(d);
    const y = cy - i * 2;
    ctx.fillStyle = PAL.black;
    ctx.fillRect(cx - r, y + 1, r * 2 + 1, 3);
    ctx.fillStyle = st.base;
    ctx.fillRect(cx - r, y, r * 2 + 1, 3);
    ctx.fillStyle = st.stripe;
    ctx.fillRect(cx - r + 1, y, 2, 3);
    ctx.fillRect(cx + r - 2, y, 2, 3);
    ctx.fillStyle = st.hi;
    ctx.fillRect(cx - r + 4, y, r * 2 - 7, 1);
  });
}
