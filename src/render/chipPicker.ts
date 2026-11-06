// Sélecteur de jetons partagé : rangée de gros jetons cliquables, valeur imprimée.
// Mode 'select' (roulette : on choisit sa valeur) ou 'tap' (blackjack : chaque clic mise).

import { CHIP_DENOMS } from '../config';
import { PAL } from '../palette';
import { profile } from '../save';
import { maxBet, vipMult } from '../economy';
import { pointer } from '../input';
import { sfx } from '../audio/sfx';
import { drawChip, inRect, pixelCircle } from './ui';
import { requestHand } from './cursor';

const SPACING = 30;
const R = 10;

export class ChipPicker {
  x: number;
  y: number;
  mode: 'select' | 'tap';
  selected: number = 5;
  onTap?: (d: number) => void;

  constructor(x: number, y: number, mode: 'select' | 'tap', onTap?: (d: number) => void) {
    this.x = x;
    this.y = y;
    this.mode = mode;
    this.onTap = onTap;
  }

  /** Valeurs proposées : ×10 en salle VIP, bornées par la limite de table. */
  denoms(): number[] {
    const mb = maxBet();
    return CHIP_DENOMS.map((d) => d * vipMult()).filter((d) => d <= mb);
  }

  /** Position du jeton d'une valeur (point de départ des vols de jetons). */
  posOf(denom: number): { x: number; y: number } {
    const i = Math.max(0, this.denoms().indexOf(denom));
    return { x: this.x + i * SPACING, y: this.y };
  }

  /** Si la valeur sélectionnée n'est plus abordable, retombe sur la plus grosse possible. */
  fixSelection(): void {
    if (this.mode !== 'select') return;
    if (this.selected <= profile.chips && this.denoms().includes(this.selected)) return;
    const ok = this.denoms().filter((d) => d <= profile.chips);
    if (ok.length > 0) this.selected = ok[ok.length - 1];
  }

  get width(): number {
    return this.denoms().length * SPACING;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const ds = this.denoms();
    ds.forEach((d, i) => {
      const cx = this.x + i * SPACING;
      const afford = d <= profile.chips;
      const sel = this.mode === 'select' && this.selected === d;
      const hover = afford && inRect(pointer.x, pointer.y, cx - 12, this.y - 12, 24, 24);
      if (hover) requestHand();
      const cy = this.y - (sel ? 3 : hover ? 1 : 0);
      if (sel) pixelCircle(ctx, cx, cy, R + 2, PAL.gold);
      drawChip(ctx, cx, cy, R, d);
      if (!afford) {
        ctx.globalAlpha = 0.65;
        pixelCircle(ctx, cx, cy, R, PAL.night0);
        ctx.globalAlpha = 1;
      }
    });
  }

  /** Renvoie true si le clic a touché le sélecteur. */
  click(x: number, y: number): boolean {
    const ds = this.denoms();
    for (let i = 0; i < ds.length; i++) {
      const cx = this.x + i * SPACING;
      if (!inRect(x, y, cx - 13, this.y - 14, 27, 28)) continue;
      const d = ds[i];
      if (d > profile.chips) {
        sfx.deny();
        return true;
      }
      if (this.mode === 'select') {
        this.selected = d;
        sfx.click();
      } else {
        this.onTap?.(d);
      }
      return true;
    }
    return false;
  }
}
