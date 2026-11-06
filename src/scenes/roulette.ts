// Roulette européenne : une roue qui tourne vraiment, une bille qui cliquette,
// un tapis complet. Plein 35:1, douzaines/colonnes 2:1, chances simples 1:1.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { felts } from '../theme';
import { profile } from '../save';
import { maxBet, spend, grant } from '../economy';
import { WHEEL_ORDER, numberColor, spotKey, spotLabel, payoutMult, spotWins, type BetSpot } from '../game/roulette';
import { settle, payoutFlight } from '../game/settle';
import { ensureTicket, tryTicket, ticketReward } from '../game/missions';
import { unlock } from '../achievements';
import { rint, rfloat } from '../rng';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { toast } from '../render/toast';
import { pointer } from '../input';
import { drawText, drawTextScaled } from '../render/font';
import {
  drawButton,
  clickButtons,
  drawChip,
  pixelCircle,
  cutRectOutline,
  drawDock,
  drawPlaque,
  panel,
  type Button,
} from '../render/ui';
import { requestHand } from '../render/cursor';
import { ChipPicker } from '../render/chipPicker';
import { Scheduler, fmtChips } from '../util';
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
  /** Où le jeton est posé (centre de case, frontière ou croisement). */
  px: number;
  py: number;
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

const GRID = { x: 176, y: 28, cw: 23, rh: 18, cols: 12, rows: 3 };

interface SpotHit {
  spot: BetSpot;
  px: number;
  py: number;
}

/** Dans la grille des numéros : plein, à cheval (frontières) ou carré (croisements). */
function spotAtGrid(x: number, y: number): SpotHit | null {
  const u = x - GRID.x;
  const v = y - GRID.y;
  if (u < 0 || v < 0 || u >= GRID.cols * GRID.cw || v >= GRID.rows * GRID.rh) return null;
  const numAt = (c: number, r: number) => c * 3 + (3 - r);
  const kx = Math.round(u / GRID.cw);
  const ky = Math.round(v / GRID.rh);
  const nearV = kx >= 1 && kx <= GRID.cols - 1 && Math.abs(u - kx * GRID.cw) <= 2;
  const nearH = ky >= 1 && ky <= GRID.rows - 1 && Math.abs(v - ky * GRID.rh) <= 2;
  const c = Math.min(GRID.cols - 1, Math.max(0, Math.floor(u / GRID.cw)));
  const r = Math.min(GRID.rows - 1, Math.max(0, Math.floor(v / GRID.rh)));
  if (nearV && nearH) {
    const ns = [numAt(kx - 1, ky - 1), numAt(kx, ky - 1), numAt(kx - 1, ky), numAt(kx, ky)].sort((a, b) => a - b) as [
      number,
      number,
      number,
      number,
    ];
    return { spot: { kind: 'corner', ns }, px: GRID.x + kx * GRID.cw, py: GRID.y + ky * GRID.rh };
  }
  if (nearV) {
    const a = numAt(kx - 1, r);
    const b = numAt(kx, r);
    return {
      spot: { kind: 'split', a: Math.min(a, b), b: Math.max(a, b) },
      px: GRID.x + kx * GRID.cw,
      py: GRID.y + r * GRID.rh + (GRID.rh >> 1),
    };
  }
  if (nearH) {
    const a = numAt(c, ky - 1);
    const b = numAt(c, ky);
    return {
      spot: { kind: 'split', a: Math.min(a, b), b: Math.max(a, b) },
      px: GRID.x + c * GRID.cw + (GRID.cw >> 1),
      py: GRID.y + ky * GRID.rh,
    };
  }
  return {
    spot: { kind: 'num', n: numAt(c, r) },
    px: GRID.x + c * GRID.cw + (GRID.cw >> 1),
    py: GRID.y + r * GRID.rh + (GRID.rh >> 1),
  };
}

/** Case ou frontière sous le curseur : grille d'abord, zéro et extérieurs ensuite. */
function spotAt(x: number, y: number): SpotHit | null {
  const g = spotAtGrid(x, y);
  if (g) return g;
  for (const cell of CELLS) {
    if (cell.spot.kind === 'num' && cell.spot.n !== 0) continue;
    if (x >= cell.x && x < cell.x + cell.w && y >= cell.y && y < cell.y + cell.h) {
      return { spot: cell.spot, px: cell.x + (cell.w >> 1), py: cell.y + (cell.h >> 1) };
    }
  }
  return null;
}

class RouletteScene implements Scene {
  title = 'ROULETTE EUROPÉENNE';

  private phase: 'bet' | 'spin' = 'bet';
  private bets = new Map<string, PlacedBet>();
  private lastBets: { spot: BetSpot; amount: number; px: number; py: number }[] = [];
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
  private mode: 'idle' | 'launch' | 'descent' | 'rattle' | 'settled' = 'idle';
  /** Crépitement : position et vitesse RELATIVES à la roue, en cases (continues). */
  private relPos = 0;
  private relV = 0;
  private relA = 0;
  private targetRel = 0;
  private finalRel = 0;
  private deflected = false;
  private lastRimTick = 0;
  private pocketFlashT = 0;
  private hasResult = false;
  private result = 0;
  private lastTickIdx = 0;
  private tickCooldown = 0;
  private winKeys = new Set<string>();
  private winNumbers = new Set<number>();
  private winFlashT = 0;
  private hoverHit: SpotHit | null = null;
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

  private place(hit: SpotHit): void {
    const key = spotKey(hit.spot);
    const cur = this.bets.get(key);
    const already = cur ? cur.chips.reduce((a, b) => a + b, 0) : 0;
    const d = this.picker.selected;
    if (already + d > maxBet()) {
      sfx.deny();
      fx.floatText(hit.px, hit.py - 8, 'MAX ' + fmtChips(maxBet()), PAL.orange);
      return;
    }
    if (!spend(d)) {
      sfx.deny();
      return;
    }
    if (cur) cur.chips.push(d);
    else this.bets.set(key, { spot: hit.spot, chips: [d], px: hit.px, py: hit.py });
    const from = this.picker.posOf(d);
    fx.chipFly(from.x, from.y, hit.px, hit.py, d, { dur: 0.28, arc: 34, onArrive: () => sfx.chipPut() });
    unlock('first-bet');
  }

  private remove(hit: SpotHit): void {
    const key = spotKey(hit.spot);
    const cur = this.bets.get(key);
    if (!cur) return;
    const d = cur.chips.pop()!;
    grant(d);
    if (cur.chips.length === 0) this.bets.delete(key);
    const to = this.picker.posOf(d);
    fx.chipFly(hit.px, hit.py, to.x, to.y, d, { dur: 0.28, arc: 34 });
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
      else this.bets.set(key, { spot: lb.spot, chips: [amount], px: lb.px, py: lb.py });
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
    this.lastBets = [...this.bets.values()].map((b) => ({ spot: b.spot, amount: b.chips.reduce((a, c) => a + c, 0), px: b.px, py: b.py }));
    this.sched.clear();
    this.phase = 'spin';
    this.msg = 'LA BILLE TOURNE…';
    this.msgColor = PAL.orange;
    banner('RIEN NE VA PLUS', { color: PAL.orange, dur: 1.1 });
    this.result = rint(0, 36);
    this.wheelV = 2.3;
    this.ballV = -(7.5 + rfloat(0, 1.2));
    this.ballR = 53;
    this.mode = 'launch';
    this.deflected = false;
    this.pocketFlashT = 0;
    this.winKeys.clear();
    this.winNumbers.clear();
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
        if (b.spot.kind === 'split' || b.spot.kind === 'corner') unlock('roulette-cheval');
        if (b.spot.kind === 'num') this.winNumbers.add(b.spot.n);
        if (b.spot.kind === 'split') {
          this.winNumbers.add(b.spot.a);
          this.winNumbers.add(b.spot.b);
        }
        if (b.spot.kind === 'corner') for (const n of b.spot.ns) this.winNumbers.add(n);
        const d = delay;
        const bx = b.px;
        const by = b.py;
        this.sched.after(d, () => fx.floatText(bx, by - 8, '+' + fmtChips(ret - amt), PAL.yellow));
        delay += 0.18;
      }
    }
    // La case du numéro sorti clignote aussi, même sans mise dessus.
    this.winNumbers.add(this.result);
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
    // Le quinté du jour : si le numéro figure sur le ticket, prime offerte.
    const prize = tryTicket(this.result);
    if (prize > 0) {
      toast('QUINTÉ DU JOUR !', 'LE ' + this.result + ' EST SORTI · +' + fmtChips(prize));
      sfx.bonus();
      fx.confettiBurst(CX, CY, 30);
      unlock('ticket-win');
    }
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
      const hit = spotAt(x, y);
      if (hit) {
        if (right) this.remove(hit);
        else this.place(hit);
        return;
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
    const dz = CELLS.find((c) => c.spot.kind === 'dozen' && c.spot.i === 1)!;
    this.place({ spot: red.spot, px: red.x + (red.w >> 1), py: red.y + (red.h >> 1) });
    this.place({ spot: dz.spot, px: dz.x + (dz.w >> 1), py: dz.y + (dz.h >> 1) });
    this.place(spotAtGrid(GRID.x + 5 * GRID.cw + 11, GRID.y + 27)!); // plein
    this.place(spotAtGrid(GRID.x + 6 * GRID.cw, GRID.y + 27)!); // à cheval
    this.place(spotAtGrid(GRID.x + 8 * GRID.cw, GRID.y + GRID.rh)!); // carré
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
        // La bille file sur la piste. Physique pure : aucune visée ici.
        this.ballA += this.ballV * dt;
        this.ballV *= 1 - 0.38 * dt;
        // Elle frôle les déflecteurs en passant : petit tic régulier qui ralentit.
        const rim = Math.floor((this.ballA - Math.PI / 8) / (Math.PI / 4));
        if (rim !== this.lastRimTick) {
          this.lastRimTick = rim;
          sfx.rouletteTick(0.25);
        }
        if (Math.abs(this.ballV) < 3.6) this.mode = 'descent';
      } else if (this.mode === 'descent') {
        // La rampe : elle perd de la hauteur en spirale, toujours sans visée.
        this.ballR -= (7 + (53 - this.ballR) * 1.1) * dt;
        this.ballV *= 1 - 0.15 * dt;
        this.ballA += this.ballV * dt;
        // Un déflecteur doré peut la cueillir au passage (purement physique).
        if (!this.deflected && this.ballR <= 51) {
          this.deflected = true;
          const k = Math.round((this.ballA - Math.PI / 8) / (Math.PI / 4));
          const da = k * (Math.PI / 4) + Math.PI / 8 - this.ballA;
          if (Math.abs(da) < 0.16) {
            this.ballV *= 0.55;
            this.ballR += 2;
            sfx.rouletteTick(1);
            fx.sparkBurst(CX + Math.cos(this.ballA) * this.ballR, CY + Math.sin(this.ballA) * this.ballR, PAL.ghost, 4);
          }
        }
        if (this.ballR <= 46) {
          // Entrée du CRÉPITEMENT : la bille garde son erre relative à la roue et
          // décélère d'un mouvement uniformément retardé calculé pour s'arrêter
          // EXACTEMENT sur le numéro tiré. Continu par construction : aucun saut.
          this.ballR = 46;
          this.mode = 'rattle';
          this.relPos = (this.ballA - this.wheelA) / STEP;
          this.relV = (this.ballV - this.wheelV) / STEP; // cases par seconde (négatif)
          if (Math.abs(this.relV) < 8) this.relV = -8 * (Math.sign(this.relV) || -1);
          const dir = Math.sign(this.relV);
          const resIdx = WHEEL_ORDER.indexOf(this.result);
          // Première occurrence du numéro dans le sens du mouvement (au moins 3 cases),
          // ou un tour de plus : on garde celle qui donne ~1,1 s de crépitement.
          let d0 = ((((resIdx - this.relPos) * dir) % 37) + 37) % 37; // distance positive dans le sens du mouvement
          if (d0 < 3) d0 += 37;
          const v0 = Math.abs(this.relV);
          const pickT = (dist: number) => {
            const vFit = (2 * dist) / 1.1;
            const v = Math.max(v0 * 0.85, Math.min(v0 * 1.15, vFit));
            return { dist, v, T: (2 * dist) / v };
          };
          let best = pickT(d0);
          for (let k = 1; k <= 3; k++) {
            const cand = pickT(d0 + 37 * k);
            if (Math.abs(cand.T - 1.1) < Math.abs(best.T - 1.1)) best = cand;
          }
          // L'impact sur l'anneau ajuste un peu l'erre : crédible, et la durée reste bornée.
          this.relV = dir * best.v;
          this.targetRel = this.relPos + dir * best.dist;
          this.relA = (best.v * best.v) / (2 * best.dist);
          this.lastTickIdx = Math.floor(this.relPos);
        }
      } else if (this.mode === 'rattle') {
        // Mouvement uniformément retardé, rebond à chaque case traversée.
        const dir = Math.sign(this.relV);
        this.relV -= dir * this.relA * dt;
        this.relPos += this.relV * dt;
        const arrived = dir > 0 ? this.relPos >= this.targetRel : this.relPos <= this.targetRel;
        if (arrived || Math.sign(this.relV) !== dir || Math.abs(this.relV) < 0.4) {
          this.relPos = this.targetRel;
          this.mode = 'settled';
          this.finalRel = this.targetRel;
          this.ballA = this.wheelA + this.relPos * STEP;
          this.ballR = 41;
          this.pocketFlashT = 1.6;
          sfx.ballSettle();
          fx.shake(1.2);
          fx.sparkBurst(CX + Math.cos(this.ballA) * this.ballR, CY + Math.sin(this.ballA) * this.ballR, PAL.white, 6);
          this.sched.after(0.7, () => this.resolve());
        } else {
          this.ballA = this.wheelA + this.relPos * STEP;
          // Vite = elle RASE les cases ; lente = elle tombe dedans et rebondit.
          const amp = Math.max(0, Math.min(4.5, (9 - Math.abs(this.relV)) * 0.7));
          this.ballR = 41 + amp * Math.abs(Math.sin(Math.PI * this.relPos));
          const idxNow = Math.floor(this.relPos);
          if (idxNow !== this.lastTickIdx && this.tickCooldown <= 0) {
            this.lastTickIdx = idxNow;
            // À grande vitesse, un tic sur deux : crépitement, pas mitraillette.
            if (Math.abs(this.relV) <= 14 || idxNow % 2 === 0) {
              this.tickCooldown = 0.02;
              sfx.rouletteTick(Math.min(1, Math.abs(this.relV) / 18));
              if (Math.abs(this.relV) > 10) fx.shake(0.25);
            }
          }
        }
      }
      // Traînée de bille quand elle va vite.
      if ((this.mode === 'launch' || this.mode === 'descent') && Math.abs(this.ballV) > 2.2) {
        this.trail.push({ x: CX + Math.cos(this.ballA) * this.ballR, y: CY + Math.sin(this.ballA) * this.ballR, t: 0 });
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
    ctx.fillStyle = felts().felt;
    ctx.fillRect(150, 16, 330, 100);
    ctx.fillStyle = felts().dark;
    ctx.fillRect(150, 114, 330, 2);

    this.hoverHit = this.phase === 'bet' ? spotAt(pointer.x, pointer.y) : null;
    this.drawWheel(ctx);
    this.drawResultPanel(ctx);
    this.drawHistory(ctx);
    this.drawBoard(ctx);

    // Message + mise totale, dans la zone centrale.
    drawPlaque(ctx, 315, 126, this.msg, { color: this.msgColor });
    drawText(ctx, 'MISE TOTALE : ' + fmtChips(this.totalBet()) + ' · MAX ' + fmtChips(maxBet()) + ' PAR CASE', 315, 148, PAL.grayLight, {
      align: 'center',
    });
    if (this.phase === 'bet' && this.hoverHit) {
      const mult = payoutMult(this.hoverHit.spot);
      drawText(ctx, spotLabel(this.hoverHit.spot) + ' · PAIE ' + (mult - 1) + ':1', 315, 160, PAL.cyan, { align: 'center' });
    }
    this.drawTicket(ctx);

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
    const lift = this.mode === 'rattle' ? Math.max(0, this.ballR - 41) : 0;
    const bx = Math.round(CX + Math.cos(this.ballA) * (this.mode === 'rattle' ? 41 : this.ballR));
    const by = Math.round(CY + Math.sin(this.ballA) * (this.mode === 'rattle' ? 41 : this.ballR));
    // Ombre au sol, puis la bille avec son liseré : lisible même sur la case qui clignote.
    ctx.fillStyle = PAL.black;
    ctx.fillRect(bx - 1, by, 3, 3);
    const byv = by - 1 - Math.round(lift);
    ctx.fillRect(bx - 2, byv - 1, 5, 5);
    ctx.fillStyle = PAL.white;
    ctx.fillRect(bx - 1, byv, 3, 3);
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

  /** Le quinté du jour : cinq numéros offerts, une prime au premier qui sort. */
  private drawTicket(ctx: CanvasRenderingContext2D): void {
    const t = ensureTicket();
    panel(ctx, 316, 170, 152, 42, { title: 'QUINTÉ DU JOUR', border: t.won ? PAL.gold : PAL.night3 });
    t.numbers.forEach((n, i) => {
      const x = 324 + i * 29;
      const col = numberColor(n);
      ctx.fillStyle = col === 'green' ? PAL.greenDark : col === 'red' ? PAL.redDark : PAL.night2;
      ctx.fillRect(x, 180, 24, 14);
      cutRectOutline(ctx, x, 180, 24, 14, n === this.result && t.won ? PAL.yellow : PAL.night3);
      drawText(ctx, String(n), x + 12, 184, t.won && n === this.result ? PAL.yellow : PAL.cream, { align: 'center' });
    });
    drawText(
      ctx,
      t.won ? '★ GAGNÉ AUJOURD\'HUI !' : "L'UN SORT → +" + fmtChips(ticketReward()),
      392,
      200,
      t.won ? PAL.yellow : PAL.gray,
      { align: 'center' },
    );
  }

  private drawHistory(ctx: CanvasRenderingContext2D): void {
    if (this.history.length === 0) return;
    // Numéro chaud : celui qui insiste dans les derniers tirages.
    const counts = new Map<number, number>();
    for (const n of this.history) counts.set(n, (counts.get(n) ?? 0) + 1);
    let hot = -1;
    let hc = 1;
    for (const [n, c] of counts) {
      if (c > hc) {
        hot = n;
        hc = c;
      }
    }
    if (hot >= 0) drawText(ctx, 'CHAUD : ' + hot + ' (×' + hc + ')', 150, 207, PAL.orange);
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
    // Le groupe éclairé par le survol : survoler NOIR allume tous les noirs,
    // une frontière allume ses deux numéros, un carré ses quatre.
    const hl = new Set<number>();
    const hs = this.hoverHit?.spot;
    if (hs && hs.kind !== 'num') {
      for (let n = 1; n <= 36; n++) if (spotWins(hs, n)) hl.add(n);
    }
    const hoverKey = hs ? spotKey(hs) : '';
    if (this.hoverHit) requestHand();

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
      const isWin = flashOn && (this.winKeys.has(key) || (c.spot.kind === 'num' && this.winNumbers.has(c.spot.n)));
      if (isWin) {
        bg = PAL.gold;
        txt = PAL.ink;
      }
      ctx.fillStyle = bg;
      ctx.fillRect(c.x, c.y, c.w, c.h);
      const lit = c.spot.kind === 'num' && hl.has(c.spot.n);
      if (lit && !isWin) {
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = PAL.white;
        ctx.fillRect(c.x, c.y, c.w, c.h);
        ctx.globalAlpha = 1;
      }
      const hover = hoverKey === key;
      cutRectOutline(ctx, c.x, c.y, c.w, c.h, hover || lit ? PAL.gold : PAL.night3);
      drawText(ctx, c.label, c.x + (c.w >> 1), c.y + 3, txt, { align: 'center' });
    }

    // Marqueur du survol d'une frontière ou d'un croisement.
    if (hs && (hs.kind === 'split' || hs.kind === 'corner')) {
      const { px, py } = this.hoverHit!;
      ctx.fillStyle = PAL.gold;
      ctx.fillRect(px - 3, py - 1, 7, 3);
      ctx.fillRect(px - 1, py - 3, 3, 7);
      ctx.fillStyle = PAL.white;
      ctx.fillRect(px, py, 1, 1);
    }

    // Les jetons posés, par-dessus tout (cases, frontières, croisements).
    for (const bet of this.bets.values()) {
      const amt = bet.chips.reduce((a, b) => a + b, 0);
      drawChip(ctx, bet.px, bet.py + 2, 5, bet.chips[bet.chips.length - 1]);
      drawText(ctx, fmtChips(amt), bet.px, bet.py - 2, PAL.white, { align: 'center', outline: PAL.black });
    }
  }
}

export const rouletteScene = new RouletteScene();
