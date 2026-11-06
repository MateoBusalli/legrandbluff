// Roulette européenne : une roue qui tourne vraiment, une bille qui cliquette,
// un tapis complet. Plein 35:1, douzaines/colonnes 2:1, chances simples 1:1.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { profile } from '../save';
import { maxBet, spend, grant } from '../economy';
import { WHEEL_ORDER, numberColor, spotKey, spotLabel, payoutMult, spotWins, type BetSpot } from '../game/roulette';
import { settle, payoutFlight } from '../game/settle';
import { unlock } from '../achievements';
import { rint, rfloat } from '../rng';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { pointer } from '../input';
import { drawText, drawTextScaled } from '../render/font';
import {
  drawButton,
  clickButtons,
  drawChip,
  pixelCircle,
  cutRectOutline,
  inRect,
  drawDock,
  drawPlaque,
  panel,
  type Button,
} from '../render/ui';
import { requestHand } from '../render/cursor';
import { ChipPicker } from '../render/chipPicker';
import { Scheduler, fmtChips, lerp, easeOutCubic } from '../util';
import type { Scene } from './scene';

const CX = 80;
const CY = 92;
const STEP = (Math.PI * 2) / 37;

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  spot: BetSpot;
  label: string;
}

interface PlacedBet {
  spot: BetSpot;
  chips: number[];
}

function cellList(): Cell[] {
  const cells: Cell[] = [];
  cells.push({ x: 158, y: 28, w: 16, h: 53, spot: { kind: 'num', n: 0 }, label: '0' });
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 3; r++) {
      const n = c * 3 + (3 - r);
      cells.push({ x: 176 + c * 23, y: 28 + r * 18, w: 22, h: 17, spot: { kind: 'num', n }, label: String(n) });
    }
  }
  for (let r = 0; r < 3; r++) cells.push({ x: 453, y: 28 + r * 18, w: 18, h: 17, spot: { kind: 'col', i: r }, label: '2:1' });
  const dz = ['1-12', '13-24', '25-36'];
  for (let i = 0; i < 3; i++) cells.push({ x: 176 + i * 92, y: 82, w: 91, h: 13, spot: { kind: 'dozen', i }, label: dz[i] });
  const evens: { spot: BetSpot; label: string }[] = [
    { spot: { kind: 'low' }, label: '1-18' },
    { spot: { kind: 'even' }, label: 'PAIR' },
    { spot: { kind: 'red' }, label: '♦' },
    { spot: { kind: 'black' }, label: '♠' },
    { spot: { kind: 'odd' }, label: 'IMPAIR' },
    { spot: { kind: 'high' }, label: '19-36' },
  ];
  evens.forEach((e, i) => cells.push({ x: 176 + i * 46, y: 96, w: 45, h: 13, spot: e.spot, label: e.label }));
  return cells;
}

const CELLS = cellList();

class RouletteScene implements Scene {
  title = 'ROULETTE EUROPÉENNE';

  private phase: 'bet' | 'spin' = 'bet';
  private bets = new Map<string, PlacedBet>();
  private lastBets: { spot: BetSpot; amount: number }[] = [];
  private history: number[] = [];
  private seriesWins = 0;
  private sched = new Scheduler();
  private picker = new ChipPicker(36, 242, 'select');
  private msg = 'FAITES VOS JEUX';
  private msgColor: string = PAL.creamShade;

  // Roue. La bille vit en « modes » : piste → descente (rampe + déflecteurs)
  // → rebonds de case en case → logée. Le résultat est tiré d'avance, la
  // descente se pilote discrètement vers la case d'entrée des rebonds.
  private wheelA = 0;
  private wheelV = 0.35;
  private ballA = 2;
  private ballV = 0;
  private ballR = 53;
  private mode: 'idle' | 'launch' | 'descent' | 'hops' | 'settled' = 'idle';
  private hopSteps: number[] = [];
  private hopFrom = 0;
  private hopTo = 0;
  private hopT = 0;
  private hopDir = 1;
  private entryIdx = 0;
  private finalRel = 0;
  private deflected = false;
  private pocketFlashT = 0;
  private hasResult = false;
  private result = 0;
  private lastTickIdx = 0;
  private tickCooldown = 0;
  private winKeys = new Set<string>();
  private winFlashT = 0;
  private trail: { x: number; y: number; t: number }[] = [];

  enter(): void {
    this.phase = 'bet';
    this.msg = 'FAITES VOS JEUX';
    this.msgColor = PAL.creamShade;
    this.picker.fixSelection();
  }

  exit(): void {
    this.refundAll(false);
    // Un lancer interrompu est annulé proprement : la bille ne reste pas en l'air.
    if (this.mode !== 'settled' && this.mode !== 'idle') {
      this.mode = 'idle';
      this.hasResult = false;
      this.ballR = 53;
    }
    this.phase = 'bet';
    this.sched.clear();
  }

  private totalBet(): number {
    let t = 0;
    for (const b of this.bets.values()) for (const c of b.chips) t += c;
    return t;
  }

  private refundAll(sound: boolean): void {
    const t = this.totalBet();
    if (t > 0) {
      grant(t);
      if (sound) sfx.chipTake();
    }
    this.bets.clear();
  }

  // -------------------------------------------------------------- mises

  private place(spot: BetSpot, cell: Cell): void {
    const key = spotKey(spot);
    const cur = this.bets.get(key);
    const already = cur ? cur.chips.reduce((a, b) => a + b, 0) : 0;
    const d = this.picker.selected;
    if (already + d > maxBet()) {
      sfx.deny();
      fx.floatText(cell.x + cell.w / 2, cell.y, 'MAX ' + fmtChips(maxBet()), PAL.orange);
      return;
    }
    if (!spend(d)) {
      sfx.deny();
      return;
    }
    if (cur) cur.chips.push(d);
    else this.bets.set(key, { spot, chips: [d] });
    const from = this.picker.posOf(d);
    fx.chipFly(from.x, from.y, cell.x + cell.w / 2, cell.y + cell.h / 2, d, { dur: 0.28, arc: 34, onArrive: () => sfx.chipPut() });
    unlock('first-bet');
  }

  private remove(spot: BetSpot, cell: Cell): void {
    const key = spotKey(spot);
    const cur = this.bets.get(key);
    if (!cur) return;
    const d = cur.chips.pop()!;
    grant(d);
    if (cur.chips.length === 0) this.bets.delete(key);
    const to = this.picker.posOf(d);
    fx.chipFly(cell.x + cell.w / 2, cell.y + cell.h / 2, to.x, to.y, d, { dur: 0.28, arc: 34 });
    sfx.chipTake();
  }

  private rebet(): void {
    if (this.lastBets.length === 0) return;
    let placedAny = false;
    for (const lb of this.lastBets) {
      const key = spotKey(lb.spot);
      const cur = this.bets.get(key);
      // Plafonné par case : REMISER sur des jetons déjà posés ne dépasse jamais la limite.
      const already = cur ? cur.chips.reduce((a, c) => a + c, 0) : 0;
      const amount = Math.min(lb.amount, maxBet() - already);
      if (amount <= 0 || profile.chips < amount) continue;
      spend(amount);
      if (cur) cur.chips.push(amount);
      else this.bets.set(key, { spot: lb.spot, chips: [amount] });
      placedAny = true;
    }
    if (placedAny) sfx.chipPut();
    else sfx.deny();
  }

  // -------------------------------------------------------------- lancer

  private spin(): void {
    if (this.totalBet() <= 0) {
      sfx.deny();
      this.msg = 'POSEZ AU MOINS UN JETON';
      return;
    }
    this.lastBets = [...this.bets.values()].map((b) => ({ spot: b.spot, amount: b.chips.reduce((a, c) => a + c, 0) }));
    this.sched.clear();
    this.phase = 'spin';
    this.msg = 'LA BILLE TOURNE…';
    this.msgColor = PAL.orange;
    banner('RIEN NE VA PLUS', { color: PAL.orange, dur: 1.1 });
    this.result = rint(0, 36);
    this.wheelV = 2.3;
    this.ballV = -(8.2 + rfloat(0, 1.6));
    this.ballR = 53;
    this.mode = 'launch';
    this.deflected = false;
    this.pocketFlashT = 0;
    this.winKeys.clear();
    this.winFlashT = 0;
  }

  private resolve(): void {
    this.hasResult = true;
    let wagered = 0;
    let returned = 0;
    let wonNum = false;
    let delay = 0.1;
    for (const b of this.bets.values()) {
      const amt = b.chips.reduce((a, c) => a + c, 0);
      wagered += amt;
      if (spotWins(b.spot, this.result)) {
        const ret = amt * payoutMult(b.spot);
        returned += ret;
        this.winKeys.add(spotKey(b.spot));
        if (b.spot.kind === 'num') wonNum = true;
        const cell = CELLS.find((c) => spotKey(c.spot) === spotKey(b.spot));
        if (cell) {
          const d = delay;
          this.sched.after(d, () => fx.floatText(cell.x + cell.w / 2, cell.y, '+' + fmtChips(ret - amt), PAL.yellow));
          delay += 0.18;
        }
      }
    }
    // La case du numéro sorti clignote aussi, même sans mise dessus.
    this.winKeys.add('n' + this.result);
    this.winFlashT = 2.2;
    this.history.unshift(this.result);
    if (this.history.length > 10) this.history.pop();

    const colName = numberColor(this.result) === 'red' ? 'ROUGE' : numberColor(this.result) === 'black' ? 'NOIR' : 'VERT';
    const net = returned - wagered;
    this.msg = `${this.result} ${colName}`;
    this.msgColor = numberColor(this.result) === 'red' ? PAL.red : numberColor(this.result) === 'green' ? PAL.green : PAL.grayLight;
    if (net > 0) {
      this.seriesWins++;
      if (this.seriesWins >= 3) unlock('roulette-serie');
      if (wonNum) unlock('roulette-plein');
      const ratio = returned / Math.max(1, wagered);
      const tier = ratio >= 12 ? 3 : ratio >= 4 ? 2 : ratio >= 2 ? 1 : 0;
      banner('+' + fmtChips(net), { big: tier >= 2, color: PAL.yellow, sub: wonNum ? 'NUMÉRO PLEIN !' : undefined });
      sfx.win(tier);
      payoutFlight(CX, CY, returned);
      fx.bigWin(CX, CY, Math.max(1, tier) as 1 | 2 | 3);
    } else if (net === 0 && returned > 0) {
      sfx.push();
      payoutFlight(CX, CY, returned);
    } else {
      this.seriesWins = 0;
      sfx.lose();
    }
    settle('roulette', wagered, returned);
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
        label: 'TOURNEZ',
        hotkey: 'ESPACE',
        primary: true,
        enabled: betting && this.totalBet() > 0,
        onClick: () => this.spin(),
      },
      { x: 266, y: 224, w: 82, h: 17, label: 'EFFACER', enabled: betting && this.totalBet() > 0, onClick: () => this.refundAll(true) },
      {
        x: 266,
        y: 245,
        w: 82,
        h: 17,
        label: 'REMISER',
        enabled: betting && this.lastBets.length > 0,
        onClick: () => this.rebet(),
      },
    ];
  }

  down(x: number, y: number, right: boolean): void {
    if (this.phase === 'bet') {
      if (this.picker.click(x, y)) return;
      for (const c of CELLS) {
        if (inRect(x, y, c.x, c.y, c.w, c.h)) {
          if (right) this.remove(c.spot, c);
          else this.place(c.spot, c);
          return;
        }
      }
    }
    if (!right) clickButtons(this.buttons(), x, y);
  }

  key(code: string): boolean {
    if (code === 'Space' && this.phase === 'bet') {
      if (this.totalBet() > 0) this.spin();
      else this.rebet();
      return true;
    }
    return false;
  }

  demo(): void {
    this.picker.selected = 25;
    const red = CELLS.find((c) => c.spot.kind === 'red')!;
    const n17 = CELLS.find((c) => c.spot.kind === 'num' && c.spot.n === 17)!;
    const dz = CELLS.find((c) => c.spot.kind === 'dozen' && c.spot.i === 1)!;
    this.place(red.spot, red);
    this.place(n17.spot, n17);
    this.place(dz.spot, dz);
    this.spin();
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.sched.update(dt);
    this.winFlashT = Math.max(0, this.winFlashT - dt);
    this.tickCooldown = Math.max(0, this.tickCooldown - dt);
    for (const p of this.trail) p.t += dt;
    this.trail = this.trail.filter((p) => p.t < 0.3);

    // La roue tourne toujours un peu (vie de la salle).
    this.wheelA += this.wheelV * dt;
    if (this.phase === 'spin' || this.wheelV > 0.35) this.wheelV = Math.max(0.35, this.wheelV * (1 - 0.22 * dt));

    this.pocketFlashT = Math.max(0, this.pocketFlashT - dt);

    if (this.phase === 'spin') {
      if (this.mode === 'launch') {
        // La bille file sur la piste, le frottement la ralentit.
        this.ballA += this.ballV * dt;
        this.ballV *= 1 - 0.32 * dt;
        if (Math.abs(this.ballV) < 3.3) {
          this.mode = 'descent';
          this.hopDir = Math.sign(this.ballV - this.wheelV) || 1;
          const plans = [
            [2, 1],
            [3, 1],
            [2, 1, 1],
            [1, 1],
          ];
          this.hopSteps = [...plans[rint(0, plans.length - 1)]];
          const total = this.hopSteps.reduce((a, b) => a + b, 0) * this.hopDir;
          const resIdx = WHEEL_ORDER.indexOf(this.result);
          this.entryIdx = (((resIdx - total) % 37) + 37) % 37;
        }
      } else if (this.mode === 'descent') {
        // La rampe : la bille perd de la hauteur, pilotée vers sa case d'entrée.
        this.ballR -= 9.5 * dt;
        this.ballV *= 1 - 0.2 * dt;
        this.ballA += this.ballV * dt;
        const target = this.wheelA + this.entryIdx * STEP;
        const diff = Math.atan2(Math.sin(target - this.ballA), Math.cos(target - this.ballA));
        this.ballA += diff * Math.min(1, dt * 5);
        // Un déflecteur doré peut la cueillir au passage.
        if (!this.deflected && this.ballR <= 51) {
          this.deflected = true;
          const k = Math.round((this.ballA - Math.PI / 8) / (Math.PI / 4));
          const da = k * (Math.PI / 4) + Math.PI / 8 - this.ballA;
          if (Math.abs(da) < 0.16) {
            this.ballV *= 0.5;
            this.ballR += 2.5;
            sfx.rouletteTick(1);
            fx.sparkBurst(CX + Math.cos(this.ballA) * this.ballR, CY + Math.sin(this.ballA) * this.ballR, PAL.ghost, 4);
          }
        }
        if (this.ballR <= 46) {
          this.mode = 'hops';
          // Zéro téléportation : le premier rebond part de la position RÉELLE de
          // la bille et atterrit dans la case d'entrée prévue (au tour de roue près).
          const relNow = (this.ballA - this.wheelA) / STEP;
          const k = Math.round((relNow - this.entryIdx) / 37);
          this.hopFrom = relNow;
          this.hopTo = this.entryIdx + 37 * k;
          this.hopT = 0;
          sfx.rouletteTick(1);
        }
      } else if (this.mode === 'hops') {
        // Rebonds de case en case, de moins en moins loin.
        this.hopT += dt / 0.16;
        const k = Math.min(1, this.hopT);
        const rel = lerp(this.hopFrom, this.hopTo, easeOutCubic(k));
        this.ballA = this.wheelA + rel * STEP;
        this.ballR = 41 + Math.sin(Math.PI * k) * 5;
        if (this.hopT >= 1) {
          if (this.hopSteps.length > 0) {
            sfx.rouletteTick(0.9);
            fx.shake(0.4);
            this.hopFrom = this.hopTo;
            this.hopTo += this.hopSteps[0] * this.hopDir;
            this.hopSteps.shift();
            this.hopT = 0;
          } else {
            this.mode = 'settled';
            this.finalRel = this.hopTo;
            this.pocketFlashT = 1.6;
            sfx.ballSettle();
            fx.shake(1.2);
            fx.sparkBurst(CX + Math.cos(this.ballA) * this.ballR, CY + Math.sin(this.ballA) * this.ballR, PAL.white, 6);
            this.sched.after(0.7, () => this.resolve());
          }
        }
      }
      // Traînée de bille quand elle va vite.
      if ((this.mode === 'launch' || this.mode === 'descent') && Math.abs(this.ballV) > 2.2) {
        this.trail.push({ x: CX + Math.cos(this.ballA) * this.ballR, y: CY + Math.sin(this.ballA) * this.ballR, t: 0 });
      }
      // Cliquetis au passage des cases.
      if (this.mode === 'launch' || this.mode === 'descent') {
        const rel = this.ballA - this.wheelA;
        const idxNow = Math.floor(rel / STEP);
        if (idxNow !== this.lastTickIdx && this.tickCooldown <= 0) {
          this.lastTickIdx = idxNow;
          this.tickCooldown = 0.03;
          sfx.rouletteTick(Math.min(1, Math.abs(this.ballV - this.wheelV) / 8));
        }
      }
    }
    if (this.mode === 'settled') {
      // La bille suit la roue dans sa case (angle continu, pas de saut).
      this.ballA = this.wheelA + this.finalRel * STEP;
      this.ballR = 41;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    // Coin de tapis sous le plateau.
    ctx.fillStyle = PAL.felt;
    ctx.fillRect(150, 16, 330, 100);
    ctx.fillStyle = PAL.feltDark;
    ctx.fillRect(150, 114, 330, 2);

    this.drawWheel(ctx);
    this.drawResultPanel(ctx);
    this.drawHistory(ctx);
    this.drawBoard(ctx);

    // Message + mise totale, dans la zone centrale.
    drawPlaque(ctx, 315, 126, this.msg, { color: this.msgColor });
    drawText(ctx, 'MISE TOTALE : ' + fmtChips(this.totalBet()) + ' · MAX ' + fmtChips(maxBet()) + ' PAR CASE', 315, 148, PAL.grayLight, {
      align: 'center',
    });
    if (this.phase === 'bet') {
      // Infobulle de la case survolée.
      for (const c of CELLS) {
        if (inRect(pointer.x, pointer.y, c.x, c.y, c.w, c.h)) {
          const mult = payoutMult(c.spot);
          drawText(ctx, spotLabel(c.spot) + ' · PAIE ' + (mult - 1) + ':1', 315, 160, PAL.cyan, { align: 'center' });
          break;
        }
      }
    }

    drawDock(ctx);
    if (this.phase === 'bet') {
      this.picker.draw(ctx);
      drawText(ctx, 'CLIC : MISER', 222, 230, PAL.gray, { align: 'center' });
      drawText(ctx, 'CLIC DROIT :', 222, 240, PAL.gray, { align: 'center' });
      drawText(ctx, 'REPRENDRE', 222, 249, PAL.gray, { align: 'center' });
    }
    for (const b of this.buttons()) drawButton(ctx, b);
  }

  private drawWheel(ctx: CanvasRenderingContext2D): void {
    // Bois extérieur + piste où court la bille.
    pixelCircle(ctx, CX, CY + 2, 60, PAL.black);
    pixelCircle(ctx, CX, CY, 59, PAL.woodDark);
    pixelCircle(ctx, CX, CY, 56, PAL.woodLight);
    pixelCircle(ctx, CX, CY, 54, PAL.woodHi);
    pixelCircle(ctx, CX, CY, 53, PAL.night0);
    pixelCircle(ctx, CX, CY, 48, PAL.woodDark);
    // Cases (elles tournent avec la roue).
    for (let i = 0; i < 37; i++) {
      const a0 = this.wheelA + i * STEP - STEP / 2;
      const col = numberColor(WHEEL_ORDER[i]);
      ctx.fillStyle = col === 'green' ? PAL.greenDark : col === 'red' ? PAL.red : PAL.night2;
      ctx.beginPath();
      ctx.arc(CX, CY, 47, a0, a0 + STEP);
      ctx.arc(CX, CY, 34, a0 + STEP, a0, true);
      ctx.closePath();
      ctx.fill();
    }
    // La case gagnante clignote quand la bille se loge.
    if (this.pocketFlashT > 0 && Math.floor(this.pocketFlashT * 10) % 2 === 0) {
      const idx = WHEEL_ORDER.indexOf(this.result);
      const a0 = this.wheelA + idx * STEP - STEP / 2;
      ctx.fillStyle = PAL.yellow;
      ctx.beginPath();
      ctx.arc(CX, CY, 47, a0, a0 + STEP);
      ctx.arc(CX, CY, 34, a0 + STEP, a0, true);
      ctx.closePath();
      ctx.fill();
    }
    // Séparateurs dorés entre les cases.
    ctx.fillStyle = PAL.goldDark;
    for (let i = 0; i < 37; i++) {
      const a = this.wheelA + (i + 0.5) * STEP;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let r = 36; r <= 46; r += 3) {
        ctx.fillRect(Math.round(CX + ca * r), Math.round(CY + sa * r), 1, 1);
      }
    }
    // Repère du zéro : point crème sur la case verte.
    ctx.fillStyle = PAL.cream;
    ctx.fillRect(Math.round(CX + Math.cos(this.wheelA) * 44) - 1, Math.round(CY + Math.sin(this.wheelA) * 44) - 1, 2, 2);
    // Ombrage en cône vers le moyeu.
    ctx.globalAlpha = 0.16;
    pixelCircle(ctx, CX, CY, 41, PAL.black);
    pixelCircle(ctx, CX, CY, 38, PAL.black);
    ctx.globalAlpha = 1;
    // Déflecteurs dorés : fixes, posés sur la rampe.
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 + Math.PI / 8;
      const dx = Math.round(CX + Math.cos(a) * 51);
      const dy = Math.round(CY + Math.sin(a) * 51);
      ctx.fillStyle = PAL.goldDark;
      ctx.fillRect(dx - 1, dy, 3, 1);
      ctx.fillRect(dx, dy - 1, 1, 3);
      ctx.fillStyle = PAL.gold;
      ctx.fillRect(dx, dy, 1, 1);
    }
    // Moyeu.
    pixelCircle(ctx, CX, CY, 33, PAL.night1);
    for (let k = 0; k < 4; k++) {
      const a = this.wheelA + (k * Math.PI) / 2;
      ctx.fillStyle = PAL.goldDark;
      ctx.fillRect(Math.round(CX + Math.cos(a) * 16) - 1, Math.round(CY + Math.sin(a) * 16) - 1, 3, 3);
    }
    pixelCircle(ctx, CX, CY, 8, PAL.goldDark);
    pixelCircle(ctx, CX, CY, 6, PAL.gold);

    // Numéro courant sous la bille (gros, au centre du moyeu).
    if (this.phase === 'spin' || this.hasResult) {
      const rel = this.ballA - this.wheelA;
      const idx = ((Math.round(rel / STEP) % 37) + 37) % 37;
      const n = this.mode === 'settled' ? this.result : WHEEL_ORDER[idx];
      const col = numberColor(n);
      drawTextScaled(ctx, String(n), CX, CY, col === 'red' ? PAL.red : col === 'green' ? PAL.green : PAL.grayLight, 2, {
        outline: PAL.black,
      });
    }

    // Traînée puis bille (avec son ombre, surtout pendant les rebonds).
    for (const p of this.trail) {
      ctx.globalAlpha = 1 - p.t / 0.3;
      ctx.fillStyle = PAL.ghost;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    ctx.globalAlpha = 1;
    const lift = this.mode === 'hops' ? Math.max(0, this.ballR - 41) : 0;
    const bx = Math.round(CX + Math.cos(this.ballA) * (this.mode === 'hops' ? 41 : this.ballR));
    const by = Math.round(CY + Math.sin(this.ballA) * (this.mode === 'hops' ? 41 : this.ballR));
    ctx.fillStyle = PAL.black;
    ctx.fillRect(bx - 1, by, 3, 3);
    ctx.fillStyle = PAL.white;
    ctx.fillRect(bx - 1, by - 1 - Math.round(lift), 3, 3);
  }

  private drawResultPanel(ctx: CanvasRenderingContext2D): void {
    const flash = this.winFlashT > 0 && Math.floor(this.winFlashT * 8) % 2 === 0;
    panel(ctx, 30, 156, 100, 42, { title: 'SORTI', border: flash ? PAL.yellow : PAL.goldDark });
    if (!this.hasResult) {
      drawText(ctx, '· · ·', 80, 174, PAL.gray, { align: 'center' });
      return;
    }
    const col = numberColor(this.result);
    const color = col === 'red' ? PAL.red : col === 'green' ? PAL.green : PAL.grayLight;
    drawTextScaled(ctx, String(this.result), 68, 177, color, 2.4, { outline: PAL.black });
    drawText(ctx, col === 'red' ? 'ROUGE' : col === 'green' ? 'ZÉRO' : 'NOIR', 102, 174, color, { align: 'center' });
  }

  private drawHistory(ctx: CanvasRenderingContext2D): void {
    if (this.history.length === 0) return;
    this.history.forEach((n, i) => {
      const x = 30 + i * 10;
      const col = numberColor(n);
      ctx.fillStyle = col === 'green' ? PAL.greenDark : col === 'red' ? PAL.red : PAL.night2;
      ctx.fillRect(x, 204, 9, 11);
      if (i === 0) cutRectOutline(ctx, x - 1, 203, 11, 13, PAL.gold);
      drawText(ctx, String(n), x + 5, 207, PAL.cream, { align: 'center' });
    });
  }

  private drawBoard(ctx: CanvasRenderingContext2D): void {
    const flashOn = this.winFlashT > 0 && Math.floor(this.winFlashT * 8) % 2 === 0;
    for (const c of CELLS) {
      const key = spotKey(c.spot);
      let bg: string = PAL.night2;
      let txt: string = PAL.cream;
      if (c.spot.kind === 'num') {
        const col = numberColor(c.spot.n);
        bg = col === 'green' ? PAL.greenDark : col === 'red' ? PAL.redDark : PAL.night2;
      }
      if (c.spot.kind === 'red') txt = PAL.red;
      if (c.spot.kind === 'black') txt = PAL.grayLight;
      const isWin = this.winKeys.has(key) && flashOn;
      if (isWin) {
        bg = PAL.gold;
        txt = PAL.ink;
      }
      ctx.fillStyle = bg;
      ctx.fillRect(c.x, c.y, c.w, c.h);
      const hover = this.phase === 'bet' && inRect(pointer.x, pointer.y, c.x, c.y, c.w, c.h);
      if (hover) requestHand();
      cutRectOutline(ctx, c.x, c.y, c.w, c.h, hover ? PAL.gold : PAL.night3);
      drawText(ctx, c.label, c.x + (c.w >> 1), c.y + 3, txt, { align: 'center' });
      // Jetons posés.
      const bet = this.bets.get(key);
      if (bet) {
        const amt = bet.chips.reduce((a, b) => a + b, 0);
        const cx = c.x + (c.w >> 1);
        const cy = c.y + (c.h >> 1) + 2;
        drawChip(ctx, cx, cy, 5, bet.chips[bet.chips.length - 1]);
        drawText(ctx, fmtChips(amt), cx, cy - 2, PAL.white, { align: 'center', outline: PAL.black });
      }
    }
  }
}

export const rouletteScene = new RouletteScene();
