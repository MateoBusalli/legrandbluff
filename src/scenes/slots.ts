// Machine à sous « LUCKY 7 » : 3 rouleaux, une ligne de paiement, un levier,
// du suspense quand deux gros symboles s'alignent. Table d'environ 101 % de
// retour : la machine est généreuse, c'est des jetons pour la gloire.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { profile, save } from '../save';
import { maxBet, spend, vipMult } from '../economy';
import { settle, payoutFlight } from '../game/settle';
import { unlock } from '../achievements';
import { weighted, pick, rint } from '../rng';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { hud, CHIP_TARGET } from '../render/hud';
import { pointer } from '../input';
import { drawText, drawTextScaled } from '../render/font';
import { panel, drawButton, clickButtons, cutRect, cutRectOutline, pixelCircle, inRect, drawDock, type Button } from '../render/ui';
import { requestHand } from '../render/cursor';
import { Scheduler, Roller, fmtChips, lerp, easeOutBack, easeOutCubic, clamp } from '../util';
import type { Scene } from './scene';

type Sym = 'cherry' | 'lemon' | 'bell' | 'bar' | 'star' | 'diamond' | 'seven';

const STRIP: Sym[] = [
  'lemon', 'cherry', 'bell', 'bar', 'lemon', 'star', 'cherry', 'seven', 'lemon', 'bell',
  'bar', 'cherry', 'diamond', 'lemon', 'bell', 'star', 'cherry', 'bar', 'lemon', 'bell',
];

const TRIP_MULT: Record<Sym, number> = {
  seven: 100,
  diamond: 50,
  star: 25,
  bar: 15,
  bell: 8,
  cherry: 5,
  lemon: 4,
};

const NON_CHERRY: Sym[] = ['lemon', 'bell', 'bar', 'star'];

/** Tirage du résultat (probabilités honnêtes et fixes, affichage fidèle ensuite).
 *  Retour ≈ 92 % hors jackpot : la maison prend sa part, le grind ne paie plus. */
function drawOutcome(): Sym[] {
  type Out = { kind: string };
  const o = weighted<Out>([
    { w: 0.0007, v: { kind: '777' } },
    { w: 0.0016, v: { kind: 'diamond' } },
    { w: 0.0035, v: { kind: 'star' } },
    { w: 0.0075, v: { kind: 'bar' } },
    { w: 0.013, v: { kind: 'bell' } },
    { w: 0.028, v: { kind: 'lemon' } },
    { w: 0.018, v: { kind: 'cherry3' } },
    { w: 0.075, v: { kind: 'cherry2' } },
    { w: 0.11, v: { kind: 'cherry1' } },
    { w: 0.7427, v: { kind: 'loss' } },
  ]);
  switch (o.kind) {
    case '777':
      return ['seven', 'seven', 'seven'];
    case 'cherry3':
      return ['cherry', 'cherry', 'cherry'];
    case 'cherry2': {
      const other = pick(NON_CHERRY);
      const line: Sym[] = ['cherry', 'cherry', other];
      const i = rint(0, 2);
      [line[2], line[i]] = [line[i], line[2]];
      return line;
    }
    case 'cherry1': {
      const line: Sym[] = [pick(NON_CHERRY), pick(NON_CHERRY), pick(NON_CHERRY)];
      line[rint(0, 2)] = 'cherry';
      if (line[0] === line[1] && line[1] === line[2]) line[2] = line[2] === 'bar' ? 'bell' : 'bar';
      return line;
    }
    case 'loss': {
      if (Math.random() < 0.25) {
        // Presque-jackpot : deux gros symboles puis la douche froide.
        const big = pick(['seven', 'diamond'] as Sym[]);
        const third = pick(NON_CHERRY);
        return [big, big, third];
      }
      const all: Sym[] = ['lemon', 'bell', 'bar', 'star', 'seven', 'diamond'];
      let line: Sym[];
      do {
        line = [pick(all), pick(all), pick(all)];
      } while (line[0] === line[1] && line[1] === line[2]);
      return line;
    }
    default:
      return [o.kind as Sym, o.kind as Sym, o.kind as Sym];
  }
}

/** Multiplicateur payé par une ligne (fidèle aux symboles affichés). */
function lineMult(line: Sym[]): number {
  if (line[0] === line[1] && line[1] === line[2]) return TRIP_MULT[line[0]];
  const cherries = line.filter((s) => s === 'cherry').length;
  if (cherries === 2) return 2;
  if (cherries === 1) return 1;
  return 0;
}

const BETS = [5, 10, 25, 50, 100, 250, 500, 1000];
const CAB = { x: 118, y: 24, w: 210, h: 188 };
const WIN_XS = [155, 203, 251];
const WIN_Y = 70;
const WIN_W = 40;
const WIN_H = 62;
const SYM_STEP = 22;
const LEN = STRIP.length;
const LEVER = { x: CAB.x + CAB.w + 10, y: 104, len: 26 };

interface ReelState {
  pos: number; // position continue en symboles
  v: number;
  mode: 'idle' | 'spin' | 'stopping' | 'done';
  stopAt: number;
  target: number;
  stopStart: number;
  stopT: number;
  lastTick: number;
}

class SlotsScene implements Scene {
  title = 'MACHINE À SOUS';

  private phase: 'idle' | 'spin' | 'payout' = 'idle';
  private betIdx = 2;
  private bet = 25;
  private line: Sym[] = ['seven', 'seven', 'seven'];
  private reels: ReelState[] = [];
  private spinT = 0;
  private suspense = false;
  private winFlashT = 0;
  private gain = new Roller(0);
  private msg = '';
  private msgColor: string = PAL.creamShade;
  private sched = new Scheduler();
  private t = 0;
  private leverT = 99;
  private jackpotRoll = new Roller(profile.jackpot);
  /** Pièces physiques du tiroir : elles tombent, s'empilent, et se raflent d'un clic. */
  private tray: { x: number; y: number; vy: number; settled: boolean }[] = [];

  constructor() {
    for (let r = 0; r < 3; r++) {
      this.reels.push({ pos: r * 7, v: 0, mode: 'idle', stopAt: 0, target: 0, stopStart: 0, stopT: 0, lastTick: 0 });
    }
  }

  enter(): void {
    this.fixBet();
    this.msg = 'TENTEZ LE 777';
    this.msgColor = PAL.creamShade;
  }

  exit(): void {
    // Un tour en cours est réglé instantanément : rien ne se perd dans le vide.
    if (this.phase === 'spin') {
      const mult = lineMult(this.line);
      let ret = this.bet * mult;
      if (mult >= 100) {
        ret += profile.jackpot;
        profile.jackpot = 1000;
      }
      settle('slots', this.bet, ret);
      this.reels.forEach((reel) => {
        reel.pos = ((reel.target % LEN) + LEN) % LEN;
        reel.mode = 'idle';
      });
    }
    this.phase = 'idle';
    this.sched.clear();
  }

  private allowedBets(): number[] {
    return BETS.map((b) => b * vipMult()).filter((b) => b <= maxBet());
  }

  private fixBet(): void {
    const list = this.allowedBets();
    this.betIdx = Math.min(this.betIdx, list.length - 1);
    this.bet = list[this.betIdx];
  }

  private changeBet(dir: number): void {
    if (this.phase === 'spin') return;
    const list = this.allowedBets();
    const next = this.betIdx + dir;
    if (next < 0 || next >= list.length) {
      sfx.deny();
      return;
    }
    this.betIdx = next;
    this.bet = list[this.betIdx];
    sfx.click();
  }

  private maxBetNow(): void {
    if (this.phase === 'spin') return;
    const list = this.allowedBets().filter((b) => b <= profile.chips);
    if (list.length === 0) {
      sfx.deny();
      return;
    }
    this.betIdx = this.allowedBets().indexOf(list[list.length - 1]);
    this.bet = list[list.length - 1];
    sfx.click();
  }

  // -------------------------------------------------------------- lancer

  private spin(): void {
    if (this.phase === 'spin') return;
    if (!spend(this.bet)) {
      sfx.deny();
      this.msg = 'PAS ASSEZ DE JETONS';
      this.msgColor = PAL.orange;
      return;
    }
    unlock('first-bet');
    // BUG corrigé : relancer pendant la fenêtre de paiement laissait un
    // « phase = idle » planifié qui tombait au milieu du nouveau tour.
    this.sched.clear();
    this.phase = 'spin';
    this.spinT = 0;
    this.suspense = false;
    this.winFlashT = 0;
    this.gain.snap(0);
    this.msg = '';
    this.leverT = 0;
    sfx.lever();
    // Chaque tour nourrit le jackpot progressif (10 % de la mise).
    profile.jackpot += Math.ceil(this.bet * 0.1);
    save();
    this.line = drawOutcome();
    const stops = [0.75, 1.35, 2.0];
    this.reels.forEach((reel, r) => {
      reel.mode = 'spin';
      reel.v = 20 + r * 3;
      reel.stopAt = stops[r];
      const options: number[] = [];
      STRIP.forEach((s, i) => {
        if (s === this.line[r]) options.push(i);
      });
      reel.target = pick(options);
    });
  }

  private onReelDone(r: number): void {
    sfx.reelStop();
    fx.shake(0.7);
    // En plein suspense, chaque arrêt fige l'image un instant.
    if (this.suspense) fx.hitstop(0.08);
    // Suspense : les deux premiers rouleaux alignent un gros symbole.
    if (r === 1 && this.line[0] === this.line[1] && TRIP_MULT[this.line[0]] >= 15) {
      this.suspense = true;
      const third = this.reels[2];
      third.stopAt += 1.6;
      third.v = 7.5;
      this.msg = this.line[0] === 'seven' ? '7 · 7 · … ?' : 'ENCORE UN…';
      this.msgColor = PAL.orange;
    }
    if (r === 2) this.sched.after(0.25, () => this.evaluate());
  }

  private evaluate(): void {
    this.phase = 'payout';
    const mult = lineMult(this.line);
    let returned = this.bet * mult;
    let jp = 0;
    if (mult >= 100) {
      jp = profile.jackpot;
      returned += jp;
      profile.jackpot = 1000;
    }
    settle('slots', this.bet, returned);
    if (mult === 0) {
      const nearMiss = this.line[0] === this.line[1] && TRIP_MULT[this.line[0]] >= 50;
      this.msg = nearMiss ? 'SI PRÈS…' : 'RIEN. ENCORE !';
      this.msgColor = nearMiss ? PAL.orange : PAL.gray;
      sfx.lose();
      this.phase = 'idle';
      return;
    }
    this.winFlashT = 2.2;
    this.gain.set(returned);
    this.dropTrayCoins(Math.min(22, 2 + mult));
    this.msg = '+' + fmtChips(returned);
    this.msgColor = mult >= 15 ? PAL.yellow : PAL.green;
    const ticks = Math.min(14, 3 + mult);
    for (let i = 0; i < ticks; i++) this.sched.after(0.1 + i * 0.07, () => sfx.coin(i));
    payoutFlight(CAB.x + CAB.w / 2, 180, returned);
    if (mult >= 100) {
      unlock('slots-jackpot');
      banner('JACKPOT 777', { big: true, color: PAL.yellow, sub: '+' + fmtChips(returned) + ' DONT ' + fmtChips(jp) + ' DE JACKPOT' });
      sfx.jackpot();
      fx.bigWin(CAB.x + CAB.w / 2, WIN_Y + WIN_H / 2, 3);
      fx.coinRain(40);
    } else if (mult >= 15) {
      banner('GROS LOT !', { big: true, color: PAL.yellow, sub: '+' + fmtChips(returned) });
      sfx.win(3);
      fx.bigWin(CAB.x + CAB.w / 2, WIN_Y + WIN_H / 2, 3);
      fx.confettiBurst(CAB.x + CAB.w / 2, 100, 30);
    } else if (mult >= 4) {
      sfx.win(2);
      fx.bigWin(CAB.x + CAB.w / 2, 180, 1);
    } else {
      sfx.win(mult >= 2 ? 1 : 0);
      fx.coinBurst(CAB.x + CAB.w / 2, 180, 6);
    }
    this.sched.after(0.3, () => {
      this.phase = 'idle';
    });
  }

  // -------------------------------------------------------------- entrées

  private buttons(): Button[] {
    const idle = this.phase !== 'spin';
    return [
      { x: 30, y: 228, w: 26, h: 30, label: '-', enabled: idle && this.betIdx > 0, onClick: () => this.changeBet(-1) },
      {
        x: 138,
        y: 228,
        w: 26,
        h: 30,
        label: '+',
        enabled: idle && this.betIdx < this.allowedBets().length - 1,
        onClick: () => this.changeBet(1),
      },
      { x: 170, y: 228, w: 46, h: 30, label: 'MAX', enabled: idle, onClick: () => this.maxBetNow() },
      {
        x: 354,
        y: 224,
        w: 112,
        h: 38,
        label: 'TOURNER',
        hotkey: 'ESPACE',
        primary: true,
        enabled: idle && profile.chips >= this.bet,
        onClick: () => this.spin(),
      },
    ];
  }

  down(x: number, y: number): void {
    if (this.phase !== 'spin' && inRect(x, y, 163, 172, 120, 26) && this.tray.some((c) => c.settled)) {
      this.scoopTray();
      return;
    }
    // Le levier se tire aussi à la main.
    if (this.phase !== 'spin' && inRect(x, y, LEVER.x - 9, LEVER.y - LEVER.len - 6, 18, LEVER.len * 2 + 12)) {
      if (profile.chips >= this.bet) this.spin();
      else sfx.deny();
      return;
    }
    clickButtons(this.buttons(), x, y);
  }

  key(code: string): boolean {
    if (code === 'Space') {
      if (this.phase !== 'spin' && profile.chips >= this.bet) this.spin();
      return true;
    }
    return false;
  }

  demo(): void {
    this.spin();
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.t += dt;
    this.leverT += dt;
    this.sched.update(dt);
    this.gain.update(dt);
    this.jackpotRoll.update(dt);
    this.updateTray(dt);
    this.winFlashT = Math.max(0, this.winFlashT - dt);
    if (this.phase !== 'spin') return;
    this.spinT += dt;
    this.reels.forEach((reel, r) => {
      if (reel.mode === 'spin') {
        reel.pos += reel.v * dt;
        if (Math.floor(reel.pos) !== reel.lastTick) {
          reel.lastTick = Math.floor(reel.pos);
          if (r === 2 && this.suspense) sfx.reelTick();
          else if (Math.floor(reel.pos) % 2 === 0) sfx.reelTick();
        }
        if (this.spinT >= reel.stopAt) {
          reel.mode = 'stopping';
          reel.stopStart = reel.pos;
          reel.stopT = 0;
          const cur = reel.pos;
          let target = Math.ceil(cur) + (((reel.target - Math.ceil(cur)) % LEN) + LEN) % LEN;
          while (target < cur + 2) target += LEN;
          reel.target = target;
        }
      } else if (reel.mode === 'stopping') {
        reel.stopT += dt;
        const k = clamp(reel.stopT / 0.5, 0, 1);
        reel.pos = lerp(reel.stopStart, reel.target, easeOutBack(k));
        if (k >= 1) {
          reel.pos = reel.target;
          reel.mode = 'done';
          this.onReelDone(r);
        }
      }
    });
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // La salle : mur dégradé, sol, halo au pied de la machine.
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.fillStyle = PAL.black;
    ctx.fillRect(0, 0, SCREEN.width, 60);
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, 60, SCREEN.width, 50);
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAL.night1;
    ctx.fillRect(0, 206, SCREEN.width, 64);
    ctx.fillStyle = PAL.night3;
    ctx.fillRect(0, 206, SCREEN.width, 1);
    ctx.globalAlpha = 0.06;
    for (let r = 120; r > 40; r -= 26) pixelCircle(ctx, CAB.x + (CAB.w >> 1), 212, r, PAL.gold);
    ctx.globalAlpha = 1;

    // La voisine, éteinte, en silhouette.
    cutRect(ctx, 16, 58, 86, 150, PAL.night1);
    cutRectOutline(ctx, 16, 58, 86, 150, PAL.night2);
    ctx.fillStyle = PAL.black;
    ctx.fillRect(26, 78, 66, 44);
    drawText(ctx, 'HORS SERVICE', 59, 140, PAL.night3, { align: 'center' });

    // Carcasse de la machine.
    cutRect(ctx, CAB.x + 3, CAB.y + 4, CAB.w, CAB.h, PAL.black);
    cutRect(ctx, CAB.x, CAB.y, CAB.w, CAB.h, PAL.night2);
    ctx.fillStyle = PAL.night3;
    ctx.fillRect(CAB.x + 2, CAB.y + 1, CAB.w - 4, 1);
    cutRectOutline(ctx, CAB.x, CAB.y, CAB.w, CAB.h, PAL.goldDark);
    this.drawHeader(ctx);
    this.drawMarquee(ctx);
    this.drawLever(ctx);

    // Bezel chromé autour des trois rouleaux, vissé aux quatre coins.
    const bzX = WIN_XS[0] - 8;
    const bzW = WIN_XS[2] + WIN_W + 8 - bzX;
    cutRect(ctx, bzX, WIN_Y - 7, bzW, WIN_H + 14, PAL.goldDark);
    cutRect(ctx, bzX + 2, WIN_Y - 5, bzW - 4, WIN_H + 10, PAL.night1);
    [
      [bzX + 3, WIN_Y - 4],
      [bzX + bzW - 5, WIN_Y - 4],
      [bzX + 3, WIN_Y + WIN_H + 2],
      [bzX + bzW - 5, WIN_Y + WIN_H + 2],
    ].forEach(([sx, sy]) => {
      ctx.fillStyle = PAL.grayLight;
      ctx.fillRect(sx, sy, 2, 2);
      ctx.fillStyle = PAL.gray;
      ctx.fillRect(sx + 1, sy + 1, 1, 1);
    });

    // Ligne de paiement, toujours marquée, flamboyante sur un gain.
    const lineY = Math.round(WIN_Y + WIN_H / 2);
    const flash = this.winFlashT > 0 && Math.floor(this.winFlashT * 8) % 2 === 0;
    ctx.globalAlpha = flash ? 0.9 : 0.3;
    ctx.fillStyle = flash ? PAL.yellow : PAL.goldDark;
    ctx.fillRect(bzX - 2, lineY, bzW + 4, 1);
    ctx.globalAlpha = 1;
    drawText(ctx, '→', WIN_XS[0] - 15, lineY - 2, flash ? PAL.yellow : PAL.goldDark);
    drawText(ctx, '←', WIN_XS[2] + WIN_W + 9, lineY - 2, flash ? PAL.yellow : PAL.goldDark);

    // Fenêtres des rouleaux + reflet de vitre en travers.
    this.reels.forEach((reel, r) => this.drawReel(ctx, reel, r));
    ctx.save();
    ctx.beginPath();
    ctx.rect(bzX + 2, WIN_Y - 5, bzW - 4, WIN_H + 10);
    ctx.clip();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = PAL.white;
    for (let d = 0; d < 10; d++) ctx.fillRect(bzX + 18 + d * 7, WIN_Y - 6 + d * 8, 14, 8);
    ctx.globalAlpha = 1;
    ctx.restore();

    // Message.
    if (this.msg) {
      drawTextScaled(ctx, this.msg, CAB.x + CAB.w / 2, 144, this.msgColor, 1.2, { outline: PAL.black });
    }

    // Afficheur de gains, verre rouge.
    this.drawGlass(ctx, 155, 152, 136, 16, 'GAIN', fmtChips(this.gain.value), this.gain.rolling || this.winFlashT > 0);

    // Bac à pièces : fente sombre, rebord doré, pièces qui brillent.
    const trayY = 172;
    cutRect(ctx, 163, trayY, 120, 26, PAL.woodDark);
    cutRectOutline(ctx, 163, trayY, 120, 26, PAL.goldDark);
    ctx.fillStyle = PAL.black;
    ctx.fillRect(167, trayY + 3, 112, 8);
    ctx.fillStyle = PAL.night3;
    ctx.fillRect(167, trayY + 3, 112, 1);
    // Les pièces gagnées s'y empilent pour de vrai — un clic les rafle.
    for (const c of this.tray) {
      const cx2 = Math.round(c.x);
      const cy2 = Math.round(c.y);
      ctx.fillStyle = PAL.goldDark;
      ctx.fillRect(cx2 - 3, cy2 + 1, 7, 3);
      ctx.fillStyle = PAL.gold;
      ctx.fillRect(cx2 - 3, cy2, 7, 3);
      ctx.fillStyle = PAL.yellow;
      ctx.fillRect(cx2 - 2, cy2, 2, 1);
    }
    const scoopable = this.phase !== 'spin' && this.tray.some((c) => c.settled);
    if (scoopable) {
      if (inRect(pointer.x, pointer.y, 163, 172, 120, 26)) requestHand();
      if (Math.floor(this.t * 2) % 2 === 0) drawText(ctx, 'RAFLER !', 223, 164, PAL.yellow, { align: 'center', outline: PAL.black });
    }

    drawDock(ctx);
    drawText(ctx, 'MISE', 97, 223, PAL.gray, { align: 'center' });
    cutRect(ctx, 60, 228, 74, 30, PAL.night0);
    cutRectOutline(ctx, 60, 228, 74, 30, PAL.creamShade);
    drawTextScaled(ctx, fmtChips(this.bet), 97, 243, PAL.gold, 1.4);
    drawText(ctx, 'ESPACE OU LEVIER', 285, 243, PAL.gray, { align: 'center' });

    this.drawPaytable(ctx);
    for (const b of this.buttons()) drawButton(ctx, b);
  }

  private drawLever(ctx: CanvasRenderingContext2D): void {
    // Position du bras : tiré d'un coup sec, remonte en ressort.
    const t = this.leverT;
    let k: number;
    if (t < 0.12) k = easeOutCubic(t / 0.12);
    else if (t < 0.3) k = 1;
    else k = 1 - Math.min(1, easeOutBack(clamp((t - 0.3) / 0.45, 0, 1)));
    const hover = this.phase !== 'spin' && inRect(pointer.x, pointer.y, LEVER.x - 9, LEVER.y - LEVER.len - 6, 18, LEVER.len * 2 + 12);
    if (hover) requestHand();
    // Fixation sur la caisse.
    cutRect(ctx, LEVER.x - 7, LEVER.y - 5, 8, 10, PAL.night3);
    // Glissière.
    ctx.fillStyle = PAL.night3;
    ctx.fillRect(LEVER.x - 1, LEVER.y - LEVER.len, 3, LEVER.len * 2);
    ctx.fillStyle = PAL.black;
    ctx.fillRect(LEVER.x, LEVER.y - LEVER.len + 1, 1, LEVER.len * 2 - 2);
    // Bras.
    const endY = Math.round(LEVER.y + lerp(-LEVER.len, LEVER.len, k));
    const bulge = Math.round(Math.sin(k * Math.PI) * 5);
    const steps = Math.abs(endY - LEVER.y);
    ctx.fillStyle = PAL.grayLight;
    for (let i = 0; i <= steps; i++) {
      const yy = LEVER.y + Math.sign(endY - LEVER.y) * i;
      const xx = LEVER.x + Math.round(Math.sin((i / Math.max(1, steps)) * Math.PI * 0.5) * bulge * 0.4);
      ctx.fillRect(xx, yy, 2, 1);
    }
    // Pommeau.
    pixelCircle(ctx, LEVER.x + 1, endY + 1, 5, PAL.black);
    pixelCircle(ctx, LEVER.x + 1, endY, 5, hover ? PAL.orange : PAL.red);
    ctx.fillStyle = PAL.white;
    ctx.fillRect(LEVER.x - 1, endY - 2, 2, 1);
  }

  private dropTrayCoins(n: number): void {
    for (let i = 0; i < n; i++) {
      this.tray.push({ x: 172 + Math.random() * 100, y: 150 + Math.random() * 10, vy: 30 + Math.random() * 50, settled: false });
    }
    // Le tiroir déborde : les plus vieilles pièces fusionnent avec le fond.
    while (this.tray.length > 36) this.tray.shift();
  }

  /** Hauteur de pile par tranche de 10 px : les pièces s'empilent vraiment. */
  private trayFloor(x: number): number {
    const bucket = Math.floor((x - 167) / 10);
    let count = 0;
    for (const c of this.tray) {
      if (c.settled && Math.floor((c.x - 167) / 10) === bucket) count++;
    }
    return 192 - Math.min(4, count) * 3;
  }

  private updateTray(dt: number): void {
    for (const c of this.tray) {
      if (c.settled) continue;
      c.vy += 260 * dt;
      c.y += c.vy * dt;
      const floor = this.trayFloor(c.x);
      if (c.y >= floor) {
        c.y = floor;
        c.settled = true;
        sfx.coin(0);
      }
    }
  }

  /** Rafler le tiroir : pur plaisir, les jetons sont déjà crédités. */
  private scoopTray(): void {
    const settled = this.tray.filter((c) => c.settled);
    if (settled.length === 0) return;
    settled.slice(0, 14).forEach((c, i) => {
      fx.chipFly(c.x, c.y, CHIP_TARGET.x, CHIP_TARGET.y, 1000, {
        delay: i * 0.04,
        dur: 0.45,
        arc: 40,
        onArrive: () => {
          sfx.coin(i);
          hud.bump();
        },
      });
    });
    this.tray = [];
    sfx.chipTake();
  }

  /** Fronton : soleil levant derrière le titre, afficheur de jackpot en verre rouge. */
  private drawHeader(ctx: CanvasRenderingContext2D): void {
    const cx = CAB.x + (CAB.w >> 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(CAB.x + 6, CAB.y + 4, CAB.w - 12, 20);
    ctx.clip();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = PAL.gold;
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + ((i + 0.5) / 9) * Math.PI + Math.sin(this.t * 0.7 + i) * 0.03;
      ctx.beginPath();
      ctx.moveTo(cx, CAB.y + 24);
      ctx.lineTo(cx + Math.cos(a) * 160, CAB.y + 24 + Math.sin(a) * 160);
      ctx.lineTo(cx + Math.cos(a + 0.14) * 160, CAB.y + 24 + Math.sin(a + 0.14) * 160);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    drawTextScaled(ctx, 'LUCKY 7', cx + 1, CAB.y + 13, PAL.redDark, 2);
    drawTextScaled(ctx, 'LUCKY 7', cx, CAB.y + 12, PAL.gold, 2, { outline: PAL.black });
    this.jackpotRoll.set(profile.jackpot);
    const jpHot = profile.jackpot > 5000;
    this.drawGlass(
      ctx,
      cx - 62,
      CAB.y + 24,
      124,
      13,
      'JACKPOT',
      fmtChips(this.jackpotRoll.value),
      jpHot ? Math.floor(this.t * 8) % 2 === 0 : Math.floor(this.t * 3) % 2 === 0,
    );
  }

  /** Afficheur « verre rouge » : un fantôme de digits éteints derrière les vrais. */
  private drawGlass(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    value: string,
    hot: boolean,
  ): void {
    cutRect(ctx, x, y, w, h, PAL.night0);
    cutRectOutline(ctx, x, y, w, h, PAL.goldDark);
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = PAL.redDark;
    ctx.fillRect(x + 1, y + h - 3, w - 2, 2);
    ctx.globalAlpha = 1;
    const ty = y + ((h - 5) >> 1);
    drawText(ctx, label, x + 5, ty, PAL.goldDark);
    ctx.globalAlpha = 0.18;
    drawText(ctx, '8888888', x + w - 5, ty, PAL.redDark, { align: 'right' });
    ctx.globalAlpha = 1;
    drawText(ctx, value, x + w - 5, ty, hot ? PAL.yellow : PAL.red, { align: 'right' });
  }

  private drawReel(ctx: CanvasRenderingContext2D, reel: ReelState, r: number): void {
    const x = WIN_XS[r];
    cutRect(ctx, x - 2, WIN_Y - 2, WIN_W + 4, WIN_H + 4, PAL.goldDark);
    ctx.fillStyle = PAL.cream;
    ctx.fillRect(x, WIN_Y, WIN_W, WIN_H);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, WIN_Y, WIN_W, WIN_H);
    ctx.clip();
    const center = WIN_Y + WIN_H / 2;
    const base = Math.floor(reel.pos);
    const frac = reel.pos - base;
    const blur = reel.mode === 'spin' && reel.v > 12;
    for (let k = -2; k <= 2; k++) {
      const idx = (((base + k) % LEN) + LEN) % LEN;
      const y = Math.round(center - (k - frac) * SYM_STEP);
      const isPayline = reel.mode === 'done' && k - frac > -0.5 && k - frac < 0.5;
      let scale = 1;
      if (isPayline && this.winFlashT > 0) scale = 1 + 0.25 * Math.abs(Math.sin(this.t * 9));
      if (blur) {
        ctx.globalAlpha = 0.45;
        drawSym(ctx, STRIP[idx], x + WIN_W / 2, y - 5);
        drawSym(ctx, STRIP[idx], x + WIN_W / 2, y + 5);
        ctx.globalAlpha = 1;
      } else {
        drawSym(ctx, STRIP[idx], x + WIN_W / 2, y, scale);
      }
    }
    // Ombres haut/bas pour l'effet cylindre.
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = PAL.night1;
    ctx.fillRect(x, WIN_Y, WIN_W, 8);
    ctx.fillRect(x, WIN_Y + WIN_H - 8, WIN_W, 8);
    ctx.globalAlpha = 1;
    ctx.restore();
    // Ligne de gain en surbrillance.
    if (this.winFlashT > 0 && Math.floor(this.winFlashT * 8) % 2 === 0) {
      cutRectOutline(ctx, x - 1, Math.round(center - SYM_STEP / 2), WIN_W + 2, SYM_STEP, PAL.yellow);
    }
  }

  private drawMarquee(ctx: CanvasRenderingContext2D): void {
    const fast = this.winFlashT > 0 || profile.jackpot > 5000;
    const step = fast ? Math.floor(this.t * 16) : Math.floor(this.t * 6);
    let i = 0;
    const bulb = (bx: number, by: number) => {
      const on = fast ? (i + step) % 2 === 0 : (i + step) % 4 === 0;
      ctx.fillStyle = on ? (fast && (i + step) % 4 < 2 ? PAL.red : PAL.yellow) : PAL.goldDark;
      ctx.fillRect(bx - 1, by - 1, 3, 3);
      i++;
    };
    for (let x = CAB.x + 6; x < CAB.x + CAB.w; x += 12) bulb(x, CAB.y + 3);
    for (let y = CAB.y + 15; y < CAB.y + CAB.h; y += 12) bulb(CAB.x + CAB.w - 3, y);
    for (let x = CAB.x + CAB.w - 6; x > CAB.x; x -= 12) bulb(x, CAB.y + CAB.h - 3);
    for (let y = CAB.y + CAB.h - 15; y > CAB.y; y -= 12) bulb(CAB.x + 3, y);
    // Quatre grosses ampoules d'angle, toujours chaudes.
    const warm = Math.floor(this.t * 4) % 2 === 0;
    for (const [bx, by] of [
      [CAB.x + 3, CAB.y + 3],
      [CAB.x + CAB.w - 3, CAB.y + 3],
      [CAB.x + 3, CAB.y + CAB.h - 3],
      [CAB.x + CAB.w - 3, CAB.y + CAB.h - 3],
    ]) {
      pixelCircle(ctx, bx, by, 3, warm ? PAL.yellow : PAL.gold);
      ctx.fillStyle = PAL.white;
      ctx.fillRect(bx - 1, by - 1, 1, 1);
    }
  }

  private drawPaytable(ctx: CanvasRenderingContext2D): void {
    panel(ctx, 352, 28, 116, 180, { title: 'GAINS ×MISE', border: PAL.goldDark });
    const rows: { sym: Sym; label: string; mult: string }[] = [
      { sym: 'seven', label: '7 7 7', mult: '×100' },
      { sym: 'diamond', label: '♦ ♦ ♦', mult: '×50' },
      { sym: 'star', label: '★ ★ ★', mult: '×25' },
      { sym: 'bar', label: 'BAR ×3', mult: '×15' },
      { sym: 'bell', label: 'CLOCHE ×3', mult: '×8' },
      { sym: 'cherry', label: 'CERISE ×3', mult: '×5' },
      { sym: 'lemon', label: 'CITRON ×3', mult: '×4' },
      { sym: 'cherry', label: '2 CERISES', mult: '×2' },
      { sym: 'cherry', label: '1 CERISE', mult: '×1' },
    ];
    rows.forEach((row, k) => {
      const y = 44 + k * 17;
      drawSym(ctx, row.sym, 366, y, 0.6);
      drawText(ctx, row.label, 380, y - 3, PAL.grayLight);
      drawText(ctx, row.mult, 458, y - 3, PAL.gold, { align: 'right' });
    });
    drawText(ctx, '777 REMPORTE AUSSI LE JACKPOT', 410, 196, PAL.goldDark, { align: 'center' });
  }
}

/** Dessine un symbole centré sur (cx, cy). */
function drawSym(ctx: CanvasRenderingContext2D, sym: Sym, cx: number, cy: number, scale = 1): void {
  const s = scale;
  if (sym === 'cherry') {
    ctx.fillStyle = PAL.greenDark;
    ctx.fillRect(Math.round(cx - 1 * s), Math.round(cy - 8 * s), Math.max(1, Math.round(2 * s)), Math.max(1, Math.round(3 * s)));
    ctx.fillRect(Math.round(cx - 4 * s), Math.round(cy - 6 * s), Math.max(1, Math.round(2 * s)), Math.max(1, Math.round(4 * s)));
    ctx.fillRect(Math.round(cx + 2 * s), Math.round(cy - 6 * s), Math.max(1, Math.round(2 * s)), Math.max(1, Math.round(5 * s)));
    ctx.fillStyle = PAL.green;
    ctx.fillRect(Math.round(cx), Math.round(cy - 9 * s), Math.max(1, Math.round(3 * s)), Math.max(1, Math.round(2 * s)));
    pixelCircle(ctx, Math.round(cx - 4 * s), Math.round(cy + 1 * s), Math.max(1, Math.round(3 * s)), PAL.red);
    pixelCircle(ctx, Math.round(cx + 3 * s), Math.round(cy + 3 * s), Math.max(1, Math.round(3 * s)), PAL.red);
    ctx.fillStyle = PAL.white;
    ctx.fillRect(Math.round(cx - 5 * s), Math.round(cy), 1, 1);
    ctx.fillRect(Math.round(cx + 2 * s), Math.round(cy + 2 * s), 1, 1);
  } else if (sym === 'lemon') {
    for (let dy = -4; dy <= 4; dy++) {
      const w = Math.floor(Math.sqrt(Math.max(0, 1 - (dy / 4.6) * (dy / 4.6))) * 7 * s);
      ctx.fillStyle = PAL.yellow;
      ctx.fillRect(Math.round(cx - w), Math.round(cy + dy * s), w * 2 + 1, Math.max(1, Math.round(s)));
    }
    ctx.fillStyle = PAL.orange;
    ctx.fillRect(Math.round(cx - 8 * s), Math.round(cy - 1), Math.max(1, Math.round(2 * s)), 2);
    ctx.fillRect(Math.round(cx + 7 * s), Math.round(cy - 1), Math.max(1, Math.round(2 * s)), 2);
    ctx.fillStyle = PAL.cream;
    ctx.fillRect(Math.round(cx - 3 * s), Math.round(cy - 3 * s), Math.max(1, Math.round(2 * s)), 1);
  } else if (sym === 'bell') {
    ctx.fillStyle = PAL.goldDark;
    ctx.fillRect(Math.round(cx - 1 * s), Math.round(cy - 9 * s), Math.max(1, Math.round(3 * s)), Math.max(1, Math.round(2 * s)));
    ctx.fillStyle = PAL.gold;
    ctx.fillRect(Math.round(cx - 2 * s), Math.round(cy - 7 * s), Math.max(1, Math.round(5 * s)), Math.max(1, Math.round(2 * s)));
    ctx.fillRect(Math.round(cx - 4 * s), Math.round(cy - 5 * s), Math.max(1, Math.round(9 * s)), Math.max(1, Math.round(4 * s)));
    ctx.fillRect(Math.round(cx - 6 * s), Math.round(cy - 1 * s), Math.max(1, Math.round(13 * s)), Math.max(1, Math.round(3 * s)));
    ctx.fillStyle = PAL.yellow;
    ctx.fillRect(Math.round(cx - 3 * s), Math.round(cy - 5 * s), Math.max(1, Math.round(2 * s)), Math.max(1, Math.round(4 * s)));
    ctx.fillStyle = PAL.goldDark;
    ctx.fillRect(Math.round(cx - 1 * s), Math.round(cy + 2 * s), Math.max(1, Math.round(3 * s)), Math.max(1, Math.round(2 * s)));
  } else if (sym === 'bar') {
    const w = Math.round(10 * s);
    const h = Math.round(5 * s);
    cutRect(ctx, Math.round(cx - w), Math.round(cy - h), w * 2 + 1, h * 2, PAL.ink);
    cutRectOutline(ctx, Math.round(cx - w), Math.round(cy - h), w * 2 + 1, h * 2, PAL.cream);
    if (s >= 1) drawText(ctx, 'BAR', cx + 1, cy - 2, PAL.cream, { align: 'center' });
    else drawText(ctx, 'B', cx + 1, cy - 2, PAL.cream, { align: 'center' });
  } else if (sym === 'star') {
    drawTextScaled(ctx, '★', cx + 1, cy, PAL.yellow, 2.6 * s);
  } else if (sym === 'diamond') {
    drawTextScaled(ctx, '♦', cx + 1, cy, PAL.cyan, 2.6 * s);
  } else {
    drawTextScaled(ctx, '7', cx + 1, cy, PAL.red, 3 * s, { outline: PAL.redDark });
  }
}

export const slotsScene = new SlotsScene();
