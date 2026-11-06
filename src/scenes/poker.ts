// Vidéo poker « Valets ou mieux » : 5 cartes, on garde, on tire, la table paie.
// Après un gain : quitte ou double contre la carte du croupier, jusqu'à 5 fois.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { profile } from '../save';
import { maxBet, spend, grant, vipMult } from '../economy';
import { newDeck, evalPoker, rankLabel, type Card, type PokerRank } from '../game/deck';
import { settle, payoutFlight } from '../game/settle';
import { unlock } from '../achievements';
import { shuffle } from '../rng';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { pointer } from '../input';
import { drawText, drawTextScaled } from '../render/font';
import { CardSprite, drawCard, BIG_W, BIG_H } from '../render/cards';
import { panel, drawButton, clickButtons, inRect, cutRect, cutRectOutline, drawDock, type Button } from '../render/ui';
import { requestHand } from '../render/cursor';
import { Scheduler, fmtChips, easeOutBack, clamp } from '../util';
import type { Scene } from './scene';

const ROWS: { rank: PokerRank; label: string; mult: number }[] = [
  { rank: 'royal', label: 'QUINTE FLUSH ROYALE', mult: 250 },
  { rank: 'straightFlush', label: 'QUINTE FLUSH', mult: 50 },
  { rank: 'quads', label: 'CARRÉ', mult: 25 },
  { rank: 'full', label: 'FULL', mult: 9 },
  { rank: 'flush', label: 'COULEUR', mult: 6 },
  { rank: 'straight', label: 'QUINTE', mult: 4 },
  { rank: 'trips', label: 'BRELAN', mult: 3 },
  { rank: 'twoPair', label: 'DOUBLE PAIRE', mult: 2 },
  { rank: 'jacks', label: 'VALETS OU MIEUX', mult: 1 },
];

const BETS = [5, 10, 25, 50, 100, 250, 500, 1000];
const CARD_XS = [139, 181, 223, 265, 307];
const CARD_Y = 104;
const DECK_POS = { x: 440, y: 196 };
const MAX_DOUBLES = 5;

type Phase = 'bet' | 'dealing' | 'hold' | 'drawing' | 'result' | 'gamble';

/** Rang « as en haut » pour le quitte-ou-double. */
function highRank(c: Card): number {
  return c.r === 1 ? 14 : c.r;
}

class PokerScene implements Scene {
  title = 'VIDÉO POKER';

  private phase: Phase = 'bet';
  private betIdx = 2;
  private bet = 25;
  private hand: Card[] = [];
  private sprites: CardSprite[] = [];
  private holds = [false, false, false, false, false];
  private stampT = [1, 1, 1, 1, 1];
  private resultRank: PokerRank = 'none';
  private resultT = 0;
  private pot = 0;
  private msg = 'CHOISISSEZ VOTRE MISE PUIS DISTRIBUEZ';
  private msgColor: string = PAL.creamShade;
  private sched = new Scheduler();
  private deck: Card[] = [];

  // Quitte ou double.
  private gDealer: Card | null = null;
  private gPicks: Card[] = [];
  private gChosen = -1;
  private gRevealed = false;
  private gStreak = 0;
  private gMsg = '';

  enter(): void {
    this.phase = 'bet';
    this.msg = 'CHOISISSEZ VOTRE MISE PUIS DISTRIBUEZ';
    this.msgColor = PAL.creamShade;
    this.fixBet();
  }

  exit(): void {
    // Un pot non encaissé est rendu au joueur (c'est son gain) ;
    // une main abandonnée en cours de tirage est remboursée.
    if ((this.phase === 'result' || this.phase === 'gamble') && this.pot > 0) {
      settle('poker', this.bet, this.pot);
      this.pot = 0;
    } else if (this.phase === 'dealing' || this.phase === 'hold' || this.phase === 'drawing') {
      grant(this.bet);
    }
    this.phase = 'bet';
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
    if (this.phase !== 'bet') return;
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
    if (this.phase !== 'bet') return;
    const list = this.allowedBets().filter((b) => b <= profile.chips);
    if (list.length === 0) {
      sfx.deny();
      return;
    }
    this.betIdx = this.allowedBets().indexOf(list[list.length - 1]);
    this.bet = list[list.length - 1];
    sfx.click();
  }

  // -------------------------------------------------------------- distribution

  private deal(): void {
    if (this.phase !== 'bet') return;
    if (!spend(this.bet)) {
      sfx.deny();
      this.msg = 'PAS ASSEZ DE JETONS';
      this.msgColor = PAL.orange;
      return;
    }
    unlock('first-bet');
    this.sched.clear();
    this.phase = 'dealing';
    this.msg = '';
    this.resultRank = 'none';
    this.pot = 0;
    this.gStreak = 0;
    this.holds = [false, false, false, false, false];
    this.stampT = [1, 1, 1, 1, 1];
    this.deck = shuffle(newDeck());
    this.hand = [];
    this.sprites = [];
    for (let i = 0; i < 5; i++) {
      const c = this.deck.pop()!;
      this.hand.push(c);
      const s = new CardSprite(c, DECK_POS.x, DECK_POS.y, true);
      this.sprites.push(s);
      this.sched.after(i * 0.11, () => {
        s.moveTo(CARD_XS[i], CARD_Y, 0.32, 0, 18);
        s.flip(0.24);
        sfx.cardDeal();
      });
      this.sched.after(i * 0.11 + 0.42, () => sfx.cardFlip());
    }
    this.sched.after(0.95, () => {
      this.phase = 'hold';
      this.msg = 'CLIQUEZ LES CARTES À GARDER (1-5) PUIS TIREZ';
      this.msgColor = PAL.creamShade;
      // Pré-sélection futée : on garde d'office une main déjà payante.
      if (evalPoker(this.hand) !== 'none') {
        this.holds = [true, true, true, true, true];
        this.stampT = [0.01, 0.06, 0.11, 0.16, 0.21].map((t) => -t);
      }
    });
  }

  private toggleHold(i: number): void {
    if (this.phase !== 'hold') return;
    this.holds[i] = !this.holds[i];
    if (this.holds[i]) {
      this.stampT[i] = 0.001;
      sfx.stamp();
    } else {
      sfx.click();
    }
  }

  private drawCards(): void {
    if (this.phase !== 'hold') return;
    this.phase = 'drawing';
    this.msg = '';
    let delay = 0;
    for (let i = 0; i < 5; i++) {
      if (this.holds[i]) continue;
      const s = this.sprites[i];
      const d = delay;
      this.sched.after(d, () => {
        s.flip();
        sfx.cardFlip();
      });
      this.sched.after(d + 0.22, () => {
        const c = this.deck.pop()!;
        this.hand[i] = c;
        s.card = c;
        s.flip();
      });
      delay += 0.14;
    }
    this.sched.after(delay + 0.55, () => this.evaluate());
  }

  private evaluate(): void {
    this.resultRank = evalPoker(this.hand);
    const row = ROWS.find((r) => r.rank === this.resultRank);
    this.resultT = 0;
    if (!row) {
      this.msg = 'RIEN… RETENTEZ';
      this.msgColor = PAL.gray;
      sfx.lose();
      settle('poker', this.bet, 0);
      this.phase = 'bet';
      return;
    }
    this.pot = this.bet * row.mult;
    this.phase = 'result';
    this.msg = row.label;
    this.msgColor = row.mult >= 25 ? PAL.yellow : PAL.green;
    if (this.resultRank === 'royal') {
      unlock('poker-royal');
      unlock('poker-full');
      banner('QUINTE FLUSH ROYALE', { big: true, color: PAL.yellow, sub: '+' + fmtChips(this.pot) });
      sfx.jackpot();
      fx.bigWin(240, 128, 3);
      fx.coinRain(40);
    } else {
      if (row.mult >= 9) unlock('poker-full');
      const tier = row.mult >= 25 ? 3 : row.mult >= 6 ? 2 : row.mult >= 2 ? 1 : 0;
      if (tier >= 2) banner(row.label, { big: tier >= 3, color: PAL.yellow, sub: '+' + fmtChips(this.pot) });
      sfx.win(tier);
      if (tier >= 2) {
        fx.bigWin(240, 128, tier as 2 | 3);
        fx.confettiBurst(240, 120, 26);
      }
    }
  }

  // -------------------------------------------------------------- encaisser / doubler

  private collect(): void {
    if (this.pot <= 0) return;
    settle('poker', this.bet, this.pot);
    payoutFlight(240, 150, this.pot);
    fx.coinBurst(240, 160, Math.min(30, 6 + Math.floor(this.pot / 30)));
    sfx.win(1);
    this.msg = '+' + fmtChips(this.pot) + ' ENCAISSÉS';
    this.msgColor = PAL.yellow;
    this.pot = 0;
    this.phase = 'bet';
  }

  private startGamble(): void {
    if (this.pot <= 0) return;
    this.phase = 'gamble';
    this.newGambleRound();
  }

  private newGambleRound(): void {
    const deck = shuffle(newDeck());
    this.gDealer = deck.pop()!;
    this.gPicks = [deck.pop()!, deck.pop()!, deck.pop()!, deck.pop()!];
    this.gChosen = -1;
    this.gRevealed = false;
    this.gMsg = 'TIREZ PLUS HAUT QUE LE CROUPIER';
    sfx.cardFlip();
  }

  private pickGamble(i: number): void {
    if (this.phase !== 'gamble' || this.gRevealed || !this.gDealer) return;
    this.gChosen = i;
    this.gRevealed = true;
    sfx.cardFlip();
    const mine = highRank(this.gPicks[i]);
    const his = highRank(this.gDealer);
    if (mine > his) {
      this.pot *= 2;
      this.gStreak++;
      if (this.gStreak >= 3) unlock('gamble-3');
      this.gMsg = 'GAGNÉ ! POT : ' + fmtChips(this.pot);
      sfx.win(2);
      fx.confettiBurst(240, 120, 18);
      if (this.gStreak >= MAX_DOUBLES) {
        this.gMsg = 'LA MAISON DIT STOP — ENCAISSEZ !';
        this.sched.after(1.3, () => this.collect());
      } else {
        this.sched.after(1.5, () => {
          if (this.phase === 'gamble') this.newGambleRound();
        });
      }
    } else if (mine === his) {
      this.gMsg = 'ÉGALITÉ — ON REJOUE';
      sfx.push();
      this.sched.after(1.3, () => {
        if (this.phase === 'gamble') this.newGambleRound();
      });
    } else {
      this.gMsg = "PERDU… LE POT S'ENVOLE";
      sfx.bust();
      fx.shake(3);
      // BUG corrigé : le pot est perdu TOUT DE SUITE — quitter la scène pendant
      // l'animation ne permettait plus de le récupérer par la sortie.
      this.pot = 0;
      settle('poker', this.bet, 0);
      this.sched.after(1.5, () => {
        if (this.phase !== 'gamble') return;
        this.phase = 'bet';
        this.msg = 'TOUT PERDU AU QUITTE OU DOUBLE…';
        this.msgColor = PAL.red;
      });
    }
  }

  // -------------------------------------------------------------- entrées

  private buttons(): Button[] {
    const btns: Button[] = [];
    if (this.phase === 'bet') {
      btns.push({ x: 30, y: 228, w: 26, h: 30, label: '-', enabled: this.betIdx > 0, onClick: () => this.changeBet(-1) });
      btns.push({
        x: 138,
        y: 228,
        w: 26,
        h: 30,
        label: '+',
        enabled: this.betIdx < this.allowedBets().length - 1,
        onClick: () => this.changeBet(1),
      });
      btns.push({ x: 170, y: 228, w: 46, h: 30, label: 'MAX', onClick: () => this.maxBetNow() });
      btns.push({
        x: 354,
        y: 224,
        w: 112,
        h: 38,
        label: 'DISTRIBUER',
        hotkey: 'ESPACE',
        primary: true,
        enabled: profile.chips >= this.bet,
        onClick: () => this.deal(),
      });
    } else if (this.phase === 'hold') {
      btns.push({ x: 354, y: 224, w: 112, h: 38, label: 'TIRER', hotkey: 'ESPACE', primary: true, onClick: () => this.drawCards() });
    } else if (this.phase === 'result') {
      btns.push({ x: 354, y: 224, w: 112, h: 38, label: 'ENCAISSER', hotkey: 'ESPACE', primary: true, onClick: () => this.collect() });
      btns.push({
        x: 222,
        y: 224,
        w: 124,
        h: 38,
        label: 'QUITTE OU DOUBLE',
        accent: PAL.violet,
        onClick: () => this.startGamble(),
      });
    } else if (this.phase === 'gamble' && (!this.gRevealed || (this.gStreak > 0 && this.gStreak < MAX_DOUBLES))) {
      btns.push({
        x: 185,
        y: 188,
        w: 110,
        h: 18,
        label: 'ENCAISSER ' + fmtChips(this.pot),
        primary: true,
        enabled: !this.gRevealed || this.gMsg.startsWith('GAGNÉ'),
        onClick: () => this.collect(),
      });
    }
    return btns;
  }

  down(x: number, y: number): void {
    if (this.phase === 'hold') {
      for (let i = 0; i < 5; i++) {
        if (inRect(x, y, CARD_XS[i], CARD_Y - 12, BIG_W, BIG_H + 12)) {
          this.toggleHold(i);
          return;
        }
      }
    }
    if (this.phase === 'gamble' && !this.gRevealed) {
      for (let i = 0; i < 4; i++) {
        if (inRect(x, y, 190 + i * 46, 92, BIG_W, BIG_H)) {
          this.pickGamble(i);
          return;
        }
      }
    }
    clickButtons(this.buttons(), x, y);
  }

  key(code: string): boolean {
    if (code === 'Space') {
      if (this.phase === 'bet' && profile.chips >= this.bet) this.deal();
      else if (this.phase === 'hold') this.drawCards();
      else if (this.phase === 'result') this.collect();
      else return false;
      return true;
    }
    if (this.phase === 'hold') {
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code);
      if (idx >= 0) {
        this.toggleHold(idx);
        return true;
      }
    }
    if (this.phase === 'gamble' && !this.gRevealed) {
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code);
      if (idx >= 0) {
        this.pickGamble(idx);
        return true;
      }
    }
    return false;
  }

  demo(): void {
    this.deal();
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.sched.update(dt);
    this.resultT += dt;
    for (let i = 0; i < 5; i++) if (this.stampT[i] < 1) this.stampT[i] += dt;
    for (const s of this.sprites) s.update(dt);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    // Borne.
    cutRect(ctx, 20, 17, 440, 198, PAL.night2);
    cutRectOutline(ctx, 20, 17, 440, 198, PAL.goldDark);
    ctx.fillStyle = PAL.night3;
    ctx.fillRect(22, 18, 436, 1);
    drawText(ctx, '♦ ROYAL PIXEL · VALETS OU MIEUX ♦', 240, 205, PAL.goldDark, { align: 'center' });
    // Écran.
    cutRect(ctx, 30, 25, 420, 172, PAL.night0);
    cutRectOutline(ctx, 30, 25, 420, 172, PAL.night3);
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = PAL.cyan;
    for (let y = 27; y < 195; y += 3) ctx.fillRect(31, y, 418, 1);
    ctx.globalAlpha = 1;

    this.drawPaytable(ctx);

    // Message / résultat.
    if (this.msg) {
      const pop = this.phase === 'result' ? easeOutBack(clamp(this.resultT * 3, 0, 1)) : 1;
      drawTextScaled(ctx, this.msg, 240, 96, this.msgColor, (this.phase === 'result' ? 1.6 : 1) * pop, { outline: PAL.black });
    }

    // Cartes.
    for (let i = 0; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      const held = this.holds[i] && (this.phase === 'hold' || this.phase === 'drawing');
      const hover = this.phase === 'hold' && inRect(pointer.x, pointer.y, CARD_XS[i], CARD_Y - 12, BIG_W, BIG_H + 12);
      if (hover) requestHand();
      s.draw(ctx, { glow: held ? PAL.gold : hover ? PAL.cyan : undefined, lift: held ? 4 : hover ? 2 : 0 });
      if (held) {
        const pop = easeOutBack(clamp(Math.max(0, this.stampT[i]) * 4, 0, 1));
        if (pop > 0.05) {
          const w = Math.round(30 * pop);
          cutRect(ctx, CARD_XS[i] + 17 - (w >> 1), CARD_Y - 13, w, 9, PAL.gold);
          if (pop > 0.6) drawText(ctx, 'GARDÉE', CARD_XS[i] + 17, CARD_Y - 11, PAL.ink, { align: 'center' });
        }
      }
      if (this.phase === 'hold') drawText(ctx, String(i + 1), CARD_XS[i] + 17, CARD_Y + BIG_H + 4, PAL.night3, { align: 'center' });
    }

    // Pot courant.
    if (this.pot > 0 && this.phase === 'result') {
      drawTextScaled(ctx, 'GAIN : ' + fmtChips(this.pot), 240, 172, PAL.yellow, 1.5, { outline: PAL.black });
    }

    if (this.phase === 'gamble') this.drawGamble(ctx);

    drawDock(ctx);
    if (this.phase === 'bet') {
      drawText(ctx, 'MISE', 97, 223, PAL.gray, { align: 'center' });
      cutRect(ctx, 60, 228, 74, 30, PAL.night0);
      cutRectOutline(ctx, 60, 228, 74, 30, PAL.creamShade);
      drawTextScaled(ctx, fmtChips(this.bet), 97, 243, PAL.gold, 1.4);
      drawText(ctx, 'VALETS OU MIEUX POUR GAGNER', 285, 238, PAL.gray, { align: 'center' });
      drawText(ctx, 'PUIS QUITTE OU DOUBLE…', 285, 248, PAL.gray, { align: 'center' });
    } else {
      drawText(ctx, 'MISE : ' + fmtChips(this.bet), 30, 240, PAL.grayLight);
    }
    for (const b of this.buttons()) drawButton(ctx, b);
  }

  private drawPaytable(ctx: CanvasRenderingContext2D): void {
    const flashOn = Math.floor(this.resultT * 6) % 2 === 0;
    drawText(ctx, 'TABLE DES GAINS', 240, 32, PAL.goldDark, { align: 'center' });
    ctx.fillStyle = PAL.night3;
    ctx.fillRect(239, 44, 1, 40);
    ROWS.forEach((row, i) => {
      const col = i < 5 ? 0 : 1;
      const r = col === 0 ? i : i - 5;
      const x = 42 + col * 206;
      const y = 44 + r * 9;
      const isHit = this.resultRank === row.rank && (this.phase === 'result' || this.phase === 'gamble');
      if (isHit && flashOn) {
        ctx.fillStyle = PAL.gold;
        ctx.fillRect(x - 3, y - 1, 196, 8);
      }
      const base = isHit ? (flashOn ? PAL.ink : PAL.yellow) : PAL.grayLight;
      drawText(ctx, row.label, x, y, base);
      drawText(ctx, '×' + row.mult, x + 190, y, isHit ? (flashOn ? PAL.ink : PAL.yellow) : PAL.gold, { align: 'right' });
    });
  }

  private drawGamble(ctx: CanvasRenderingContext2D): void {
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = PAL.black;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.globalAlpha = 1;
    panel(ctx, 90, 48, 300, 166, { title: 'QUITTE OU DOUBLE', border: PAL.violet });
    drawTextScaled(ctx, 'POT : ' + fmtChips(this.pot), 240, 66, PAL.yellow, 1.5, { outline: PAL.black });
    drawText(ctx, this.gMsg, 240, 78, PAL.cream, { align: 'center' });
    drawText(ctx, 'CROUPIER', 125, 86, PAL.gray, { align: 'center' });
    if (this.gDealer) drawCard(ctx, 108, 92, this.gDealer, { big: true });
    for (let i = 0; i < 4; i++) {
      const revealed = this.gRevealed;
      const card = revealed ? this.gPicks[i] : null;
      const hover = !revealed && inRect(pointer.x, pointer.y, 190 + i * 46, 92, BIG_W, BIG_H);
      if (hover) requestHand();
      drawCard(ctx, 190 + i * 46, 92 - (hover ? 3 : 0), card, {
        big: true,
        glow: this.gChosen === i ? PAL.gold : hover ? PAL.violet : undefined,
        dim: revealed && this.gChosen !== i,
      });
      if (!revealed) drawText(ctx, String(i + 1), 190 + i * 46 + (BIG_W >> 1), 144, PAL.gray, { align: 'center' });
    }
    if (this.gDealer && this.gRevealed && this.gChosen >= 0) {
      const mine = this.gPicks[this.gChosen];
      drawText(ctx, rankLabel(mine.r) + ' CONTRE ' + rankLabel(this.gDealer.r), 240, 152, PAL.creamShade, { align: 'center' });
    }
    drawText(ctx, 'PLUS HAUT = POT ×2 · PLUS BAS = PLUS RIEN', 240, 168, PAL.gray, { align: 'center' });
  }
}

export const pokerScene = new PokerScene();
