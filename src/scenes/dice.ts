// La cage aux dés (chuck-a-luck) : on mise sur un numéro, la cage tourne,
// trois dés en tombent. Chaque dé qui montre votre numéro paie 1:1 ; le
// TRIPLE paie 30 contre 1. Tout le plaisir est dans la dégringolade.

import { PAL } from '../palette';
import { SCREEN } from '../config';
import { profile } from '../save';
import { grant, spend, maxBet } from '../economy';
import { felts } from '../theme';
import { pointer } from '../input';
import { rint } from '../rng';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { drawText } from '../render/font';
import { panel, drawButton, clickButtons, inRect, cutRect, cutRectOutline, drawChipStack, drawDock, type Button } from '../render/ui';
import { ChipPicker } from '../render/chipPicker';
import { requestHand } from '../render/cursor';
import { settle, payoutFlight } from '../game/settle';
import { diceReturn, type DiceSpot } from '../game/dice';
import { unlock } from '../achievements';
import { fmtChips, Scheduler, clamp } from '../util';
import type { Scene } from './scene';

const CX = 160;
const CY = 84;
const R = 48;
/** Où les dés atterrissent, sous la cage. */
const LAND = [
  { x: 120, y: 138 },
  { x: 160, y: 138 },
  { x: 200, y: 138 },
];
const SPOT_W = 58;
const SPOT_H = 44;
const SPOT_Y = 156;
const spotX = (i: number): number => 46 + i * 66;
const TRIP = { x: 316, y: 40, w: 128, h: 36 };
const HIST = { x: 316, y: 86, w: 128, h: 58 };

const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [
    [0, 0],
    [2, 2],
  ],
  3: [
    [0, 0],
    [1, 1],
    [2, 2],
  ],
  4: [
    [0, 0],
    [0, 2],
    [2, 0],
    [2, 2],
  ],
  5: [
    [0, 0],
    [0, 2],
    [1, 1],
    [2, 0],
    [2, 2],
  ],
  6: [
    [0, 0],
    [0, 1],
    [0, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ],
};

/** Un dé vu de face, taille s (multiple de 4 conseillé). */
export function drawDie(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, face: number): void {
  cutRect(ctx, x + 1, y + 2, s, s, PAL.black);
  cutRect(ctx, x, y, s, s, PAL.cream);
  cutRectOutline(ctx, x, y, s, s, PAL.creamShade);
  const step = Math.round((s - 6) / 2);
  const pip = Math.max(2, Math.round(s / 8));
  ctx.fillStyle = PAL.ink;
  for (const [px, py] of PIPS[face] ?? []) {
    ctx.fillRect(x + 3 + px * step - (px === 1 ? Math.floor(pip / 2) - 1 : 0), y + 3 + py * step - (py === 1 ? Math.floor(pip / 2) - 1 : 0), pip, pip);
  }
}

interface Die {
  state: 'cage' | 'fall' | 'landed';
  x: number;
  y: number;
  vy: number;
  bounces: number;
  shown: number;
  cycleT: number;
  squashT: number;
}

class DiceScene implements Scene {
  title = 'LA CAGE · TROIS DÉS';
  parent = 'annexe' as const;

  private phase: 'bet' | 'roll' = 'bet';
  private bets = new Map<DiceSpot, number[]>();
  private lastBets: { spot: DiceSpot; amount: number }[] = [];
  private picker = new ChipPicker(36, 242, 'select');
  private sched = new Scheduler();
  private t = 0;
  private cageA = 0;
  private cageV = 0.4;
  private faces = [1, 1, 1];
  private dice: Die[] = [];
  private history: number[][] = [];
  private winSpots = new Set<DiceSpot>();
  private winCounts = new Map<DiceSpot, number>();
  private winFlashT = 0;
  private tickT = 0;
  private msg = 'POSEZ VOS JETONS SUR UN NUMÉRO';
  private msgColor: string = PAL.creamShade;

  enter(): void {
    this.picker.fixSelection();
    this.phase = 'bet';
  }

  exit(): void {
    this.sched.clear();
    if (this.phase === 'bet') this.refundAll(false);
    else this.resolve(true);
    this.dice = [];
  }

  // -------------------------------------------------------------- mises

  private spotAmount(s: DiceSpot): number {
    const chips = this.bets.get(s);
    return chips ? chips.reduce((a, b) => a + b, 0) : 0;
  }

  private totalBet(): number {
    let t = 0;
    for (const chips of this.bets.values()) for (const c of chips) t += c;
    return t;
  }

  private spotPos(s: DiceSpot): { x: number; y: number } {
    if (s === 'triple') return { x: TRIP.x + TRIP.w - 26, y: TRIP.y + (TRIP.h >> 1) };
    const i = Number(s) - 1;
    return { x: spotX(i) + (SPOT_W >> 1), y: SPOT_Y + 30 };
  }

  private place(s: DiceSpot): void {
    const d = this.picker.selected;
    const p = this.spotPos(s);
    if (this.spotAmount(s) + d > maxBet()) {
      sfx.deny();
      fx.floatText(p.x, p.y - 10, 'MAX ' + fmtChips(maxBet()), PAL.orange);
      return;
    }
    if (!spend(d)) {
      sfx.deny();
      return;
    }
    const cur = this.bets.get(s);
    if (cur) cur.push(d);
    else this.bets.set(s, [d]);
    const from = this.picker.posOf(d);
    fx.chipFly(from.x, from.y, p.x, p.y, d, { dur: 0.28, arc: 30, onArrive: () => sfx.chipPut() });
    unlock('first-bet');
  }

  private remove(s: DiceSpot): void {
    const cur = this.bets.get(s);
    if (!cur) return;
    const d = cur.pop()!;
    grant(d);
    if (cur.length === 0) this.bets.delete(s);
    const p = this.spotPos(s);
    const to = this.picker.posOf(d);
    fx.chipFly(p.x, p.y, to.x, to.y, d, { dur: 0.28, arc: 30 });
    sfx.chipTake();
  }

  private refundAll(sound: boolean): void {
    const t = this.totalBet();
    if (t > 0) {
      grant(t);
      if (sound) sfx.chipTake();
    }
    this.bets.clear();
  }

  private rebet(): void {
    if (this.lastBets.length === 0) return;
    let placed = false;
    for (const lb of this.lastBets) {
      const amount = Math.min(lb.amount, maxBet() - this.spotAmount(lb.spot));
      if (amount <= 0 || profile.chips < amount) continue;
      spend(amount);
      const cur = this.bets.get(lb.spot);
      if (cur) cur.push(amount);
      else this.bets.set(lb.spot, [amount]);
      placed = true;
    }
    if (placed) sfx.chipPut();
    else sfx.deny();
  }

  // -------------------------------------------------------------- lancer

  private roll(): void {
    if (this.totalBet() <= 0) {
      sfx.deny();
      this.msg = 'POSEZ AU MOINS UN JETON';
      this.msgColor = PAL.orange;
      return;
    }
    this.lastBets = [...this.bets.entries()].map(([spot, chips]) => ({ spot, amount: chips.reduce((a, b) => a + b, 0) }));
    this.sched.clear();
    this.phase = 'roll';
    this.msg = 'LA CAGE TOURNE…';
    this.msgColor = PAL.orange;
    this.faces = [rint(1, 6), rint(1, 6), rint(1, 6)];
    this.cageV = 13 + Math.random() * 3;
    this.winSpots.clear();
    this.winCounts.clear();
    this.winFlashT = 0;
    this.dice = LAND.map((_, i) => ({
      state: 'cage' as const,
      x: CX - 20 + i * 20,
      y: CY + 8,
      vy: 0,
      bounces: 0,
      shown: rint(1, 6),
      cycleT: 0,
      squashT: 0,
    }));
    [1.15, 1.5, 1.85].forEach((d, i) => this.sched.after(d, () => this.drop(i)));
  }

  private drop(i: number): void {
    const die = this.dice[i];
    die.state = 'fall';
    die.shown = this.faces[i];
    die.x = LAND[i].x;
    die.y = CY + R - 14;
    die.vy = 30;
  }

  private resolve(silent: boolean): void {
    const dice = this.faces;
    let wagered = 0;
    let returned = 0;
    let delay = 0.1;
    for (const [spot, chips] of this.bets) {
      const amount = chips.reduce((a, b) => a + b, 0);
      wagered += amount;
      const ret = diceReturn(spot, amount, dice);
      if (ret > 0) {
        returned += ret;
        this.winSpots.add(spot);
        if (spot !== 'triple') {
          const c = dice.filter((d) => d === Number(spot)).length;
          this.winCounts.set(spot, c);
          if (c === 3) unlock('dice-three');
        } else {
          unlock('dice-triple');
        }
        if (!silent) {
          const p = this.spotPos(spot);
          const dd = delay;
          this.sched.after(dd, () => fx.floatText(p.x, p.y - 12, '+' + fmtChips(ret - amount), PAL.yellow));
          delay += 0.16;
        }
      }
    }
    const triple = dice[0] === dice[1] && dice[1] === dice[2];
    this.history.unshift([...dice]);
    if (this.history.length > 4) this.history.pop();
    const net = returned - wagered;
    this.msg = `${dice[0]} · ${dice[1]} · ${dice[2]}` + (triple ? ' · TRIPLE !' : '');
    this.msgColor = triple ? PAL.gold : PAL.cream;
    if (!silent) {
      if (triple) {
        fx.flash(PAL.gold, 0.2);
        fx.floatText(CX, CY - 10, 'TRIPLE !', PAL.gold, { scale: 2 });
      }
      if (net > 0) {
        const ratio = returned / Math.max(1, wagered);
        const tier = (ratio >= 10 ? 3 : ratio >= 3 ? 2 : 1) as 1 | 2 | 3;
        banner('+' + fmtChips(net), { big: tier >= 2, color: PAL.yellow, sub: triple ? 'TRIPLE · 30:1' : undefined });
        sfx.win(tier);
        payoutFlight(CX, CY + 40, returned);
        fx.bigWin(CX, CY + 40, tier);
        this.winFlashT = 2.2;
      } else if (net === 0 && returned > 0) {
        sfx.push();
        payoutFlight(CX, CY + 40, returned);
      } else {
        sfx.lose();
      }
    }
    settle('dice', wagered, returned);
    this.bets.clear();
    this.phase = 'bet';
    this.picker.fixSelection();
  }

  // -------------------------------------------------------------- entrées

  private buttons(): Button[] {
    const betting = this.phase === 'bet';
    return [
      {
        x: 354,
        y: 224,
        w: 112,
        h: 38,
        label: 'LANCER',
        hotkey: 'ESPACE',
        primary: true,
        enabled: betting && this.totalBet() > 0,
        onClick: () => this.roll(),
      },
      { x: 266, y: 224, w: 82, h: 17, label: 'EFFACER', enabled: betting && this.totalBet() > 0, onClick: () => this.refundAll(true) },
      { x: 266, y: 245, w: 82, h: 17, label: 'REMISER', enabled: betting && this.lastBets.length > 0, onClick: () => this.rebet() },
    ];
  }

  down(x: number, y: number, right: boolean): void {
    if (this.phase === 'bet') {
      if (this.picker.click(x, y)) return;
      for (let i = 0; i < 6; i++) {
        if (inRect(x, y, spotX(i), SPOT_Y, SPOT_W, SPOT_H)) {
          const s = String(i + 1) as DiceSpot;
          if (right) this.remove(s);
          else this.place(s);
          return;
        }
      }
      if (inRect(x, y, TRIP.x, TRIP.y, TRIP.w, TRIP.h)) {
        if (right) this.remove('triple');
        else this.place('triple');
        return;
      }
    }
    if (!right) clickButtons(this.buttons(), x, y);
  }

  key(code: string): boolean {
    if (code === 'Space' && this.phase === 'bet') {
      if (this.totalBet() > 0) this.roll();
      else this.rebet();
      return true;
    }
    return false;
  }

  demo(): void {
    this.picker.selected = 25;
    this.place('3');
    this.place('triple');
    this.roll();
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.t += dt;
    this.sched.update(dt);
    this.winFlashT = Math.max(0, this.winFlashT - dt);
    this.tickT -= dt;
    // La cage ralentit d'elle-même ; au repos elle tourne à peine.
    this.cageV = Math.max(0.4, this.cageV * (1 - 1.1 * dt));
    this.cageA += this.cageV * dt;
    if (this.phase === 'roll' && this.cageV > 2 && this.tickT <= 0) {
      sfx.cageTick();
      this.tickT = clamp(2.2 / this.cageV, 0.06, 0.3);
    }

    let allLanded = this.phase === 'roll' && this.dice.length > 0;
    this.dice.forEach((die, i) => {
      die.squashT = Math.max(0, die.squashT - dt);
      if (die.state === 'cage') {
        // Ballotté dans la cage : positions chahutées, faces qui défilent.
        die.x = CX - 20 + i * 20 + Math.sin(this.t * 7 + i * 2.1) * 11;
        die.y = CY + 8 + Math.cos(this.t * 9.3 + i * 1.3) * 9;
        die.cycleT += dt;
        if (die.cycleT > 0.09) {
          die.cycleT = 0;
          die.shown = rint(1, 6);
        }
        allLanded = false;
      } else if (die.state === 'fall') {
        die.vy += 620 * dt;
        die.y += die.vy * dt;
        if (die.y >= LAND[i].y) {
          die.y = LAND[i].y;
          die.bounces++;
          die.squashT = 0.12;
          if (die.bounces >= 2 || Math.abs(die.vy) < 70) {
            die.state = 'landed';
            sfx.dieLand();
            fx.sparkBurst(die.x, die.y + 8, PAL.creamShade, 4);
          } else {
            sfx.dieLand();
            die.vy = -die.vy * 0.42;
          }
        }
        if (die.state !== 'landed') allLanded = false;
      }
    });
    if (allLanded && this.phase === 'roll' && !this.sched.pending) {
      this.sched.after(0.45, () => this.resolve(false));
    }
  }

  // -------------------------------------------------------------- dessin

  draw(ctx: CanvasRenderingContext2D): void {
    const F = felts();
    ctx.fillStyle = F.felt;
    ctx.fillRect(0, 13, SCREEN.width, SCREEN.height - 13);
    ctx.fillStyle = F.light;
    ctx.fillRect(0, 13, SCREEN.width, 1);
    // Halo de lampe au-dessus de la cage.
    ctx.globalAlpha = 0.18;
    for (let r = 86; r > 0; r -= 6) {
      ctx.fillStyle = F.lamp;
      ctx.fillRect(CX - r, CY - Math.round(r * 0.55), r * 2, Math.round(r * 1.1));
    }
    ctx.globalAlpha = 1;

    this.drawLegend(ctx);
    this.drawTriple(ctx);
    this.drawHistory(ctx);
    this.drawCage(ctx);
    for (let i = 0; i < 6; i++) this.drawSpot(ctx, i);

    drawText(ctx, this.msg, 240, 208, this.msgColor, { align: 'center', outline: PAL.black });

    drawDock(ctx);
    if (this.phase === 'bet') {
      this.picker.draw(ctx);
      drawText(ctx, 'MISE ' + fmtChips(this.totalBet()), 36, 226, this.totalBet() > 0 ? PAL.gold : PAL.gray);
      drawText(ctx, 'CLIC = MISER · DROIT = REPRENDRE', 36, 256, PAL.night3);
    }
    for (const b of this.buttons()) drawButton(ctx, b);
  }

  private drawLegend(ctx: CanvasRenderingContext2D): void {
    panel(ctx, 14, 44, 112, 64, { title: 'LA PAIE', border: PAL.goldDark });
    const rows: [string, string][] = [
      ['UN DÉ', '×2'],
      ['DEUX DÉS', '×3'],
      ['TROIS DÉS', '×4'],
      ['TRIPLE', '×31'],
    ];
    rows.forEach(([l, v], i) => {
      drawText(ctx, l, 22, 54 + i * 12, PAL.cream);
      drawText(ctx, v, 118, 54 + i * 12, PAL.gold, { align: 'right' });
    });
  }

  private drawCage(ctx: CanvasRenderingContext2D): void {
    const F = felts();
    // Pied et socle.
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(CX - 2, CY + R, 4, 10);
    ctx.fillRect(CX - 22, CY + R + 8, 44, 3);
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(CX - 22, CY + R + 8, 44, 1);

    // Barreaux arrière (sombres), dés, barreaux avant (dorés) : la profondeur.
    const bars = 5;
    const ring = (rx: number, color: string): void => {
      ctx.fillStyle = color;
      const steps = 72;
      for (let s = 0; s < steps; s++) {
        const u = (s / steps) * Math.PI * 2;
        ctx.fillRect(Math.round(CX + Math.sin(u) * rx), Math.round(CY - Math.cos(u) * R), 1, 1);
      }
    };
    for (let k = 0; k < bars; k++) {
      const a = this.cageA + (k * Math.PI) / bars;
      const rx = Math.cos(a) * R;
      if (Math.sin(a) < 0) ring(rx, F.dark);
    }
    for (const die of this.dice) {
      if (die.state !== 'cage') continue;
      drawDie(ctx, Math.round(die.x) - 7, Math.round(die.y) - 7, 14, die.shown);
    }
    for (let k = 0; k < bars; k++) {
      const a = this.cageA + (k * Math.PI) / bars;
      const rx = Math.cos(a) * R;
      if (Math.sin(a) >= 0) ring(rx, PAL.goldDark);
    }
    // Cerclage fixe + axe.
    ctx.fillStyle = PAL.gold;
    const steps = 70;
    for (let s = 0; s < steps; s++) {
      const u = (s / steps) * Math.PI * 2;
      ctx.fillRect(Math.round(CX + Math.cos(u) * R), Math.round(CY + Math.sin(u) * R), 1, 1);
    }
    ctx.fillRect(CX - 1, CY - R - 4, 2, 4);
    ctx.fillRect(CX - 1, CY + R, 2, 2);

    // Les dés tombés (hors cage).
    for (const die of this.dice) {
      if (die.state === 'cage') continue;
      const squash = die.squashT > 0 ? 2 : 0;
      drawDie(ctx, Math.round(die.x) - 8, Math.round(die.y) - 8 + squash, 16, die.shown);
    }
  }

  private drawSpot(ctx: CanvasRenderingContext2D, i: number): void {
    const x = spotX(i);
    const s = String(i + 1) as DiceSpot;
    const amount = this.spotAmount(s);
    const hover = this.phase === 'bet' && inRect(pointer.x, pointer.y, x, SPOT_Y, SPOT_W, SPOT_H);
    if (hover) requestHand();
    const isWin = this.winSpots.has(s) && this.winFlashT > 0;
    const blink = Math.floor(this.t * 7) % 2 === 0;
    cutRect(ctx, x, SPOT_Y, SPOT_W, SPOT_H, isWin && blink ? PAL.night3 : PAL.night1);
    cutRectOutline(ctx, x, SPOT_Y, SPOT_W, SPOT_H, isWin ? PAL.gold : hover ? PAL.gold : PAL.night3);
    drawDie(ctx, x + (SPOT_W >> 1) - 7, SPOT_Y + 4, 14, i + 1);
    if (amount > 0) {
      drawChipStack(ctx, x + (SPOT_W >> 1) - 10, SPOT_Y + 34, amount, 5);
      drawText(ctx, fmtChips(amount), x + (SPOT_W >> 1) + 2, SPOT_Y + 29, PAL.gold);
    } else {
      drawText(ctx, 'MISER', x + (SPOT_W >> 1), SPOT_Y + 31, hover ? PAL.grayLight : PAL.night3, { align: 'center' });
    }
    if (isWin) {
      const c = this.winCounts.get(s) ?? 0;
      if (c > 0) drawText(ctx, c + (c > 1 ? ' DÉS !' : ' DÉ !'), x + (SPOT_W >> 1), SPOT_Y - 8, PAL.yellow, { align: 'center', outline: PAL.black });
    }
  }

  private drawTriple(ctx: CanvasRenderingContext2D): void {
    const amount = this.spotAmount('triple');
    const hover = this.phase === 'bet' && inRect(pointer.x, pointer.y, TRIP.x, TRIP.y, TRIP.w, TRIP.h);
    if (hover) requestHand();
    const isWin = this.winSpots.has('triple') && this.winFlashT > 0;
    cutRect(ctx, TRIP.x, TRIP.y, TRIP.w, TRIP.h, PAL.night1);
    cutRectOutline(ctx, TRIP.x, TRIP.y, TRIP.w, TRIP.h, isWin ? PAL.gold : hover ? PAL.gold : PAL.violetDark);
    for (let k = 0; k < 3; k++) drawDie(ctx, TRIP.x + 8 + k * 13, TRIP.y + 6, 10, 6);
    drawText(ctx, 'TRIPLE', TRIP.x + 52, TRIP.y + 7, isWin ? PAL.yellow : PAL.violet);
    drawText(ctx, '30:1', TRIP.x + 52, TRIP.y + 17, PAL.gold);
    if (amount > 0) {
      drawChipStack(ctx, TRIP.x + TRIP.w - 26, TRIP.y + 24, amount, 5);
      drawText(ctx, fmtChips(amount), TRIP.x + TRIP.w - 8, TRIP.y + 12, PAL.gold, { align: 'right' });
    } else {
      drawText(ctx, 'MISER', TRIP.x + TRIP.w - 8, TRIP.y + 14, hover ? PAL.grayLight : PAL.night3, { align: 'right' });
    }
  }

  private drawHistory(ctx: CanvasRenderingContext2D): void {
    panel(ctx, HIST.x, HIST.y, HIST.w, HIST.h, { title: 'DERNIERS LANCERS', border: PAL.night3 });
    if (this.history.length === 0) {
      drawText(ctx, 'LA CAGE ATTEND', HIST.x + (HIST.w >> 1), HIST.y + 24, PAL.night3, { align: 'center' });
      return;
    }
    this.history.forEach((roll, k) => {
      const y = HIST.y + 8 + k * 12;
      if (y + 10 > HIST.y + HIST.h) return;
      roll.forEach((f, j) => drawDie(ctx, HIST.x + 10 + j * 14, y, 10, f));
      const triple = roll[0] === roll[1] && roll[1] === roll[2];
      if (triple) drawText(ctx, 'TRIPLE !', HIST.x + HIST.w - 10, y + 2, PAL.gold, { align: 'right' });
    });
  }
}

export const diceScene = new DiceScene();
