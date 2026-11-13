// L'hippodrome de poche : six canassons, des cotes, une seule ligne droite.
// Le gagnant est tiré selon les vraies probabilités AVANT le départ ;
// l'animation (surges, remontées, photo finish) ne fait que le raconter.

import { PAL } from '../palette';
import { SCREEN } from '../config';
import { profile } from '../save';
import { grant, spend, maxBet } from '../economy';
import { pointer } from '../input';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { drawText, drawTextScaled } from '../render/font';
import { drawButton, clickButtons, inRect, cutRect, cutRectOutline, drawChipStack, drawDock, type Button } from '../render/ui';
import { ChipPicker } from '../render/chipPicker';
import { requestHand } from '../render/cursor';
import { settle, payoutFlight, celebrate } from '../game/settle';
import { makeField, drawWinner, finishTimes, type Runner } from '../game/race';
import { unlock } from '../achievements';
import { fmtChips, Scheduler, clamp } from '../util';
import type { Scene } from './scene';

const TRACK_Y = 26;
const LANE_H = 26;
const START_X = 56;
const FINISH_X = 436;

/**
 * Un canasson de 18 px, de profil, qui court vers la droite.
 * Partagé avec l'enseigne de l'annexe.
 */
export function drawHorse(ctx: CanvasRenderingContext2D, x: number, y: number, coat: string, silk: string, frame: number, running: boolean): void {
  // Queue, corps, encolure, tête.
  ctx.fillStyle = PAL.woodDark;
  ctx.fillRect(x - 9, y - 7, 2, 4);
  ctx.fillStyle = coat;
  ctx.fillRect(x - 7, y - 6, 12, 5);
  ctx.fillRect(x + 3, y - 9, 3, 4);
  ctx.fillRect(x + 5, y - 10, 5, 3);
  ctx.fillRect(x + 5, y - 11, 1, 1); // oreille
  ctx.fillStyle = PAL.woodDark;
  ctx.fillRect(x + 9, y - 8, 1, 1); // naseau
  ctx.fillRect(x + 3, y - 10, 2, 1); // crinière
  // Jockey : torse de casaque, tête crème, casquette.
  ctx.fillStyle = silk;
  ctx.fillRect(x - 2, y - 10, 4, 4);
  ctx.fillStyle = PAL.cream;
  ctx.fillRect(x - 1, y - 12, 2, 2);
  ctx.fillStyle = silk;
  ctx.fillRect(x - 2, y - 13, 4, 1);
  // Jambes : deux poses au galop, quatre à l'arrêt.
  ctx.fillStyle = coat;
  if (!running) {
    ctx.fillRect(x - 6, y - 1, 2, 4);
    ctx.fillRect(x + 3, y - 1, 2, 4);
    ctx.fillRect(x - 3, y - 1, 2, 3);
    ctx.fillRect(x + 1, y - 1, 2, 3);
  } else if (frame === 0) {
    // Extension : jambes jetées devant et derrière.
    ctx.fillRect(x + 4, y - 1, 2, 2);
    ctx.fillRect(x + 6, y, 2, 2);
    ctx.fillRect(x - 8, y - 1, 2, 2);
    ctx.fillRect(x - 10, y, 2, 2);
  } else {
    // Regroupé : jambes sous le corps.
    ctx.fillRect(x + 1, y - 1, 2, 3);
    ctx.fillRect(x - 4, y - 1, 2, 3);
  }
}

interface Dust {
  x: number;
  y: number;
  vx: number;
  t: number;
  dur: number;
}

class RaceScene implements Scene {
  title = 'LES COURSES · MISE × COTE';
  parent = 'annexe' as const;

  private field: Runner[] = [];
  private bets = new Map<number, number[]>();
  private lastBets: { i: number; amount: number }[] = [];
  private phase: 'bet' | 'run' | 'done' = 'bet';
  private picker = new ChipPicker(36, 242, 'select');
  private sched = new Scheduler();
  private t = 0;
  private clock = 0;
  private T: number[] = [];
  private winner = 0;
  private wob: { A: number; f: number; ph: number }[] = [];
  private crossed = false;
  private said35 = false;
  private said70 = false;
  private hoofT = 0;
  private msg = 'CLIQUEZ UN CANASSON POUR MISER';
  private msgColor: string = PAL.creamShade;
  private dust: Dust[] = [];
  private winFlashT = 0;

  enter(): void {
    this.picker.fixSelection();
    if (this.field.length === 0) this.newRace();
  }

  exit(): void {
    this.sched.clear();
    this.dust.length = 0;
    if (this.phase === 'bet') {
      // Mises rendues : on ne garde pas de jetons en l'air entre deux scènes.
      let total = 0;
      for (const chips of this.bets.values()) for (const c of chips) total += c;
      if (total > 0) grant(total);
      this.bets.clear();
    } else if (this.phase === 'run') {
      // Course abandonnée : le verdict existe déjà, il se règle sans fanfare.
      this.resolve(true);
    }
  }

  private newRace(): void {
    this.field = makeField();
    this.bets.clear();
    this.phase = 'bet';
    this.crossed = false;
    this.winFlashT = 0;
    this.msg = 'CLIQUEZ UN CANASSON POUR MISER';
    this.msgColor = PAL.creamShade;
  }

  // -------------------------------------------------------------- mises

  private betOn(i: number): number {
    const chips = this.bets.get(i);
    return chips ? chips.reduce((a, b) => a + b, 0) : 0;
  }

  private totalBet(): number {
    let t = 0;
    for (const chips of this.bets.values()) for (const c of chips) t += c;
    return t;
  }

  private laneY(i: number): number {
    return TRACK_Y + i * LANE_H;
  }

  private place(i: number): void {
    const d = this.picker.selected;
    if (this.betOn(i) + d > maxBet()) {
      sfx.deny();
      fx.floatText(100, this.laneY(i) + 8, 'MAX ' + fmtChips(maxBet()), PAL.orange);
      return;
    }
    if (!spend(d)) {
      sfx.deny();
      return;
    }
    const cur = this.bets.get(i);
    if (cur) cur.push(d);
    else this.bets.set(i, [d]);
    const from = this.picker.posOf(d);
    fx.chipFly(from.x, from.y, 96, this.laneY(i) + 18, d, { dur: 0.28, arc: 30, onArrive: () => sfx.chipPut() });
    unlock('first-bet');
  }

  private remove(i: number): void {
    const cur = this.bets.get(i);
    if (!cur) return;
    const d = cur.pop()!;
    grant(d);
    if (cur.length === 0) this.bets.delete(i);
    const to = this.picker.posOf(d);
    fx.chipFly(96, this.laneY(i) + 18, to.x, to.y, d, { dur: 0.28, arc: 30 });
    sfx.chipTake();
  }

  private refundAll(): void {
    let total = 0;
    for (const chips of this.bets.values()) for (const c of chips) total += c;
    if (total > 0) {
      grant(total);
      sfx.chipTake();
    }
    this.bets.clear();
  }

  private rebet(): void {
    if (this.lastBets.length === 0) return;
    let placed = false;
    for (const lb of this.lastBets) {
      const amount = Math.min(lb.amount, maxBet() - this.betOn(lb.i));
      if (amount <= 0 || profile.chips < amount) continue;
      spend(amount);
      const cur = this.bets.get(lb.i);
      if (cur) cur.push(amount);
      else this.bets.set(lb.i, [amount]);
      placed = true;
    }
    if (placed) sfx.chipPut();
    else sfx.deny();
  }

  // -------------------------------------------------------------- course

  private start(): void {
    if (this.totalBet() <= 0) {
      sfx.deny();
      this.msg = 'POSEZ AU MOINS UN JETON';
      this.msgColor = PAL.orange;
      return;
    }
    this.lastBets = [...this.bets.entries()].map(([i, chips]) => ({ i, amount: chips.reduce((a, b) => a + b, 0) }));
    this.sched.clear();
    this.phase = 'run';
    this.clock = -1.1; // le temps que la trompette sonne
    this.winner = drawWinner(this.field);
    this.T = finishTimes(this.field.length, this.winner);
    this.wob = this.field.map(() => ({ A: 0.025 + Math.random() * 0.035, f: 0.9 + Math.random() * 0.8, ph: Math.random() * 6.28 }));
    this.crossed = false;
    this.said35 = false;
    this.said70 = false;
    this.msg = 'SOUS LES ORDRES DU STARTER…';
    this.msgColor = PAL.cream;
    sfx.trumpet();
  }

  /** Avancement [0..1+] du canasson i : ligne tenue à l'arrivée, chahutée au milieu. */
  private pos(i: number): number {
    if (this.clock <= 0) return 0;
    const base = this.clock / this.T[i];
    const w = this.wob[i];
    return base + w.A * Math.sin(w.f * this.clock + w.ph) * Math.sin(Math.PI * clamp(base, 0, 1));
  }

  private horseX(i: number): number {
    return Math.round(START_X + Math.min(this.pos(i), 1.06) * (FINISH_X - START_X));
  }

  private leader(): number {
    let best = 0;
    for (let i = 1; i < this.field.length; i++) if (this.pos(i) > this.pos(best)) best = i;
    return best;
  }

  private reveal(silent: boolean): void {
    const w = this.field[this.winner];
    const order = this.field
      .map((_, i) => i)
      .sort((a, b) => this.T[a] - this.T[b])
      .slice(0, 3);
    this.msg = 'ARRIVÉE : ' + order.map((i) => i + 1).join(' · ') + ` → ${w.name} GAGNE`;
    this.msgColor = PAL.cream;
    this.winFlashT = 2.5;

    const wagered = this.lastBets.reduce((a, b) => a + b.amount, 0);
    const winBet = this.betOn(this.winner);
    const returned = Math.floor(winBet * w.cote);
    if (!silent) {
      fx.confettiBurst(FINISH_X, this.laneY(this.winner) + 10, 24);
      if (returned > 0) {
        const ratio = returned / Math.max(1, wagered);
        const tier = Math.max(1, celebrate(FINISH_X - 40, this.laneY(this.winner) + 12, ratio));
        banner(`${w.name} GAGNE !`, { big: tier >= 2, color: PAL.yellow, sub: `COTE ${w.cote} · +${fmtChips(returned)}` });
        sfx.win(Math.min(3, tier));
        payoutFlight(FINISH_X - 40, this.laneY(this.winner) + 12, returned);
        unlock('race-win');
        if (w.cote >= 8) unlock('race-outsider');
      } else {
        banner(`${w.name} GAGNE`, { color: PAL.grayLight, sub: 'PAS VOTRE TICKET…' });
        sfx.lose();
      }
    }
    settle('race', wagered, returned);
    this.bets.clear();
    this.phase = 'done';
    this.picker.fixSelection();
  }

  private resolve(silent: boolean): void {
    if (this.phase !== 'run') return;
    this.sched.clear();
    this.reveal(silent);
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
        label: this.phase === 'done' ? 'NOUVELLE COURSE' : 'DÉPART !',
        hotkey: 'ESPACE',
        primary: true,
        enabled: this.phase === 'done' || (betting && this.totalBet() > 0),
        onClick: () => (this.phase === 'done' ? this.newRace() : this.start()),
      },
      { x: 266, y: 224, w: 82, h: 17, label: 'EFFACER', enabled: betting && this.totalBet() > 0, onClick: () => this.refundAll() },
      { x: 266, y: 245, w: 82, h: 17, label: 'REMISER', enabled: betting && this.lastBets.length > 0, onClick: () => this.rebet() },
    ];
  }

  down(x: number, y: number, right: boolean): void {
    if (this.phase === 'bet') {
      if (this.picker.click(x, y)) return;
      for (let i = 0; i < this.field.length; i++) {
        if (inRect(x, y, 20, this.laneY(i), FINISH_X + 24 - 20, LANE_H)) {
          if (right) this.remove(i);
          else this.place(i);
          return;
        }
      }
    }
    if (!right) clickButtons(this.buttons(), x, y);
  }

  key(code: string): boolean {
    if (code === 'Space') {
      if (this.phase === 'done') this.newRace();
      else if (this.phase === 'bet' && this.totalBet() > 0) this.start();
      else if (this.phase === 'bet') this.rebet();
      else return false;
      return true;
    }
    return false;
  }

  demo(): void {
    // Mise sur le favori, et c'est parti.
    let fav = 0;
    for (let i = 1; i < this.field.length; i++) if (this.field[i].cote < this.field[fav].cote) fav = i;
    this.picker.selected = 25;
    this.place(fav);
    this.start();
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.t += dt;
    this.sched.update(dt);
    this.winFlashT = Math.max(0, this.winFlashT - dt);
    for (const d of this.dust) {
      d.t += dt;
      d.x += d.vx * dt;
    }
    this.dust = this.dust.filter((d) => d.t < d.dur);

    if (this.phase !== 'run') return;
    const was = this.clock;
    this.clock += dt;
    if (was < 0 && this.clock >= 0) {
      this.msg = "ET C'EST PARTI !";
      this.msgColor = PAL.yellow;
      fx.flash(PAL.white, 0.12);
    }
    if (this.clock <= 0) return;

    // Sabots et poussière.
    this.hoofT -= dt;
    if (this.hoofT <= 0 && !this.crossed) {
      sfx.hoof();
      this.hoofT = 0.17;
    }
    for (let i = 0; i < this.field.length; i++) {
      if (this.pos(i) < 1 && Math.random() < dt * 14 && this.dust.length < 70) {
        this.dust.push({ x: this.horseX(i) - 10, y: this.laneY(i) + 22, vx: -22 - Math.random() * 18, t: 0, dur: 0.5 });
      }
    }

    // Commentaires de champ de courses.
    const tw = this.T[this.winner];
    if (!this.said35 && this.clock > tw * 0.35) {
      this.said35 = true;
      this.msg = `${this.field[this.leader()].name} PREND LA TÊTE !`;
      this.msgColor = PAL.cream;
    }
    if (!this.said70 && this.clock > tw * 0.72) {
      this.said70 = true;
      this.msg = 'DERNIÈRE LIGNE DROITE !';
      this.msgColor = PAL.orange;
    }

    if (!this.crossed && this.clock >= tw) {
      this.crossed = true;
      const second = Math.min(...this.T.filter((_, i) => i !== this.winner));
      if (second - tw < 0.12) {
        // Trop serré pour l'œil nu : la photo tranche.
        fx.flash(PAL.white, 0.55);
        fx.hitstop(0.22);
        sfx.cardFlip();
        this.msg = 'PHOTO FINISH…';
        this.msgColor = PAL.cyan;
        this.sched.after(1.5, () => this.reveal(false));
      } else {
        this.sched.after(0.6, () => this.reveal(false));
      }
    }
  }

  // -------------------------------------------------------------- dessin

  draw(ctx: CanvasRenderingContext2D): void {
    // Fond complet d'abord : la bande des messages (sous la piste) doit se
    // repeindre à chaque image, sinon textes et particules y laissent des traces.
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    // Tribunes : une foule de points colorés sous un ciel de nuit.
    ctx.fillStyle = PAL.night1;
    ctx.fillRect(0, 13, SCREEN.width, TRACK_Y - 13);
    for (let x = 4; x < SCREEN.width; x += 4) {
      const h = Math.sin(x * 12.9898) * 43758.5453;
      const r = h - Math.floor(h);
      ctx.fillStyle = r < 0.2 ? PAL.red : r < 0.4 ? PAL.cyan : r < 0.6 ? PAL.gold : r < 0.8 ? PAL.night3 : PAL.violet;
      ctx.fillRect(x, 16 + Math.floor(r * 5), 2, 2);
    }
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(0, TRACK_Y - 2, SCREEN.width, 2);

    // La piste : terre battue, lignes de couloir, départ et arrivée.
    for (let i = 0; i < 6; i++) {
      const ly = this.laneY(i);
      ctx.fillStyle = i % 2 === 0 ? PAL.woodDark : '#241209';
      ctx.fillRect(0, ly, SCREEN.width, LANE_H);
      ctx.fillStyle = PAL.night3;
      for (let x = 0; x < SCREEN.width; x += 12) ctx.fillRect(x, ly + LANE_H - 1, 6, 1);
    }
    ctx.fillStyle = PAL.cream;
    ctx.fillRect(START_X - 14, TRACK_Y, 1, LANE_H * 6);
    // Poteau d'arrivée en damier.
    for (let y = TRACK_Y; y < TRACK_Y + LANE_H * 6; y += 4) {
      for (let x = 0; x < 2; x++) {
        ctx.fillStyle = (Math.floor(y / 4) + x) % 2 === 0 ? PAL.white : PAL.black;
        ctx.fillRect(FINISH_X + 12 + x * 4, y, 4, 4);
      }
    }
    ctx.fillStyle = PAL.greenDark;
    ctx.fillRect(0, TRACK_Y + LANE_H * 6, SCREEN.width, 4);

    // Poussière sous les sabots.
    for (const d of this.dust) {
      ctx.fillStyle = PAL.woodLight;
      ctx.globalAlpha = 1 - d.t / d.dur;
      ctx.fillRect(Math.round(d.x), Math.round(d.y - d.t * 14), 2, 2);
      ctx.globalAlpha = 1;
    }

    for (let i = 0; i < this.field.length; i++) this.drawLane(ctx, i);

    drawTextScaled(ctx, this.msg, 240, 198, this.msgColor, 1.2, { outline: PAL.black });

    drawDock(ctx);
    if (this.phase === 'bet') {
      this.picker.draw(ctx);
      drawText(ctx, 'MISE ' + fmtChips(this.totalBet()), 36, 226, this.totalBet() > 0 ? PAL.gold : PAL.gray);
      drawText(ctx, 'CLIC = MISER · DROIT = REPRENDRE', 36, 256, PAL.night3);
    } else {
      drawText(ctx, 'MISE ' + fmtChips(this.lastBets.reduce((a, b) => a + b.amount, 0)), 36, 226, PAL.grayLight);
    }
    for (const b of this.buttons()) drawButton(ctx, b);
  }

  private drawLane(ctx: CanvasRenderingContext2D, i: number): void {
    const r = this.field[i];
    const ly = this.laneY(i);
    const betting = this.phase === 'bet';
    const hover = betting && inRect(pointer.x, pointer.y, 20, ly, FINISH_X + 4, LANE_H);
    if (hover) {
      requestHand();
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = PAL.white;
      ctx.fillRect(0, ly, SCREEN.width, LANE_H);
      ctx.globalAlpha = 1;
    }
    const isWin = this.phase === 'done' && i === this.winner;
    if (isWin && this.winFlashT > 0 && Math.floor(this.t * 6) % 2 === 0) {
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = PAL.gold;
      ctx.fillRect(0, ly, SCREEN.width, LANE_H);
      ctx.globalAlpha = 1;
    }

    // Plaque de numéro aux couleurs de la casaque.
    cutRect(ctx, 24, ly + 5, 14, 14, r.silk);
    cutRectOutline(ctx, 24, ly + 5, 14, 14, PAL.black);
    drawText(ctx, String(i + 1), 31, ly + 9, PAL.black, { align: 'center' });

    // Le canasson : à l'arrêt au départ, au galop pendant la course.
    const running = this.phase === 'run' && this.clock > 0 && this.pos(i) < 1.05;
    const hx = this.phase === 'bet' ? START_X : this.horseX(i);
    const bob = running ? Math.abs(Math.floor(this.clock * 9 + i * 2) % 2) : 0;
    const frame = Math.floor(this.clock * 9 + i * 1.7) % 2;
    drawHorse(ctx, hx, ly + 20 - bob, r.coat, r.silk, frame, running);

    // Nom, cote, mise posée.
    const nameCol = isWin ? PAL.yellow : this.phase === 'run' ? PAL.gray : PAL.cream;
    drawText(ctx, r.name, 114, ly + 4, nameCol, { outline: PAL.black });
    const coteCol = r.cote <= 2.5 ? PAL.green : r.cote >= 8 ? PAL.orange : PAL.gold;
    drawText(ctx, 'COTE ' + r.cote, FINISH_X - 2, ly + 4, this.phase === 'run' ? PAL.night3 : coteCol, { align: 'right', outline: PAL.black });
    const amount = this.betOn(i) || (this.phase !== 'bet' ? (this.lastBets.find((b) => b.i === i)?.amount ?? 0) : 0);
    if (amount > 0) {
      drawChipStack(ctx, 96, ly + 18, amount, 5);
      drawText(ctx, fmtChips(amount), 108, ly + 13, PAL.gold, { outline: PAL.black });
    }
  }
}

export const raceScene = new RaceScene();
