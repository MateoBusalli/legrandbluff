// Texas hold'em en tête-à-tête contre le patron du Cercle.
// Cave de 20 blindes chacun, no-limit simplifié : passer/suivre, relance
// aux deux tiers du pot, tapis. Le patron réfléchit, parle, et bluffe parfois.

import { SCREEN } from '../config';
import { PAL, SUIT_COLORS } from '../palette';
import { felts } from '../theme';
import { profile } from '../save';
import { maxBet, spend, grant, vipMult } from '../economy';
import { newDeck, rankLabel, SUIT_CH, type Card } from '../game/deck';
import { bestOf, handStrength, aiDecide, CAT_NAMES, PATRON_LINES } from '../game/holdem';
import { settle, payoutFlight, celebrate } from '../game/settle';
import { unlock } from '../achievements';
import { go } from '../nav';
import { shuffle, pick } from '../rng';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { drawText, drawTextScaled } from '../render/font';
import { CardSprite, CARD_W, CARD_H } from '../render/cards';
import {
  drawButton,
  clickButtons,
  drawChipStack,
  cutRect,
  cutRectOutline,
  pixelCircle,
  panel,
  drawDock,
  drawPlaque,
  type Button,
} from '../render/ui';
import { Scheduler, fmtChips, clamp } from '../util';
import type { Scene } from './scene';

const BBS = [10, 25, 50, 100, 250, 500, 1000];
const STACK_BB = 20;
const AI_POS = { x: 214, y: 22 };
const BOARD_Y = 86;
const BOARD_X = (i: number) => 168 + i * 30;
const PLAYER_Y = 138;
const PLAYER_XS = [204, 246];
const DECK_POS = { x: 150, y: 16 };
const STREET_NAMES = ['PRÉFLOP', 'FLOP', 'TOURNANT', 'RIVIÈRE'];

type Phase = 'setup' | 'dealing' | 'acting' | 'ai' | 'reveal' | 'showdown' | 'end';

/** Arrondi d'une mise à 5 jetons près. */
function r5(n: number): number {
  return Math.max(5, Math.round(n / 5) * 5);
}

class HoldemScene implements Scene {
  title = "TEXAS HOLD'EM";

  private phase: Phase = 'setup';
  private handNo = 0;
  private bbIdx = 0;
  private bb = 10;
  private dealerIsPlayer = false;

  private deck: Card[] = [];
  private myHole: Card[] = [];
  private aiHole: Card[] = [];
  private board: Card[] = [];
  private mySprites: CardSprite[] = [];
  private aiSprites: CardSprite[] = [];
  private boardSprites: CardSprite[] = [];

  private street = 0;
  private pot = 0;
  /** Mises de la rue en cours : [joueur, patron]. */
  private bets = [0, 0];
  private stacks = [0, 0];
  private acted = [false, false];
  private raises = 0;
  private myCommit = 0;
  private wasAllin = false;
  private runout = false;

  private msg = 'CHOISISSEZ VOTRE CAVE';
  private msgColor: string = PAL.creamShade;
  /** Journal des mains : les cartes du patron y sont TOUJOURS révélées — même ses bluffs. */
  private log: { no: number; my: Card[]; his: Card[]; board: Card[]; label: string; net: number }[] = [];
  private logOpen = false;
  private logScroll = 0;
  private bubble = '';
  private bubbleT = 0;
  private sched = new Scheduler();
  private t = 0;

  enter(): void {
    this.phase = 'setup';
    this.msg = 'CHOISISSEZ VOTRE CAVE';
    this.msgColor = PAL.creamShade;
    this.fixBB();
  }

  exit(): void {
    // Une main interrompue rembourse tout ce que le joueur y avait engagé.
    if (this.phase !== 'setup' && this.phase !== 'end' && this.myCommit > 0) {
      grant(this.myCommit);
      this.myCommit = 0;
    }
    this.phase = 'setup';
    this.sched.clear();
  }

  private allowedBBs(): number[] {
    const cap = Math.max(10, maxBet() / 10);
    return BBS.map((b) => b * vipMult()).filter((b) => b <= cap);
  }

  private fixBB(): void {
    const list = this.allowedBBs();
    this.bbIdx = Math.min(this.bbIdx, list.length - 1);
    this.bb = list[this.bbIdx];
  }

  private changeBB(dir: number): void {
    if (this.phase !== 'setup' && this.phase !== 'end') return;
    const list = this.allowedBBs();
    const next = this.bbIdx + dir;
    if (next < 0 || next >= list.length) {
      sfx.deny();
      return;
    }
    this.bbIdx = next;
    this.bb = list[this.bbIdx];
    sfx.click();
  }

  private record(label: string, net: number): void {
    this.log.unshift({ no: this.handNo, my: [...this.myHole], his: [...this.aiHole], board: [...this.board], label, net });
    if (this.log.length > 24) this.log.pop();
  }

  private say(line: string): void {
    this.bubble = line;
    this.bubbleT = 2.4;
  }

  // -------------------------------------------------------------- la main

  private startHand(): void {
    const buyIn = this.bb * STACK_BB;
    if (profile.chips < buyIn) {
      sfx.deny();
      this.msg = 'CAVE INSUFFISANTE (' + fmtChips(buyIn) + ')';
      this.msgColor = PAL.orange;
      return;
    }
    unlock('first-bet');
    this.sched.clear();
    this.phase = 'dealing';
    this.handNo++;
    this.dealerIsPlayer = !this.dealerIsPlayer;
    this.deck = shuffle(newDeck());
    this.myHole = [this.deck.pop()!, this.deck.pop()!];
    this.aiHole = [this.deck.pop()!, this.deck.pop()!];
    this.board = [];
    this.boardSprites = [];
    this.street = 0;
    this.pot = 0;
    this.bets = [0, 0];
    this.stacks = [buyIn, buyIn];
    this.acted = [false, false];
    this.raises = 0;
    this.myCommit = 0;
    this.wasAllin = false;
    this.runout = false;
    this.msg = '';
    this.bubble = '';

    // Blindes : le donneur paie la petite.
    const sb = this.bb / 2;
    if (this.dealerIsPlayer) {
      this.commit(0, sb);
      this.commit(1, this.bb);
    } else {
      this.commit(1, sb);
      this.commit(0, this.bb);
    }
    sfx.chipPut();

    // Donne : deux cartes chacun, en alternance.
    this.mySprites = [];
    this.aiSprites = [];
    for (let i = 0; i < 2; i++) {
      const ms = new CardSprite(this.myHole[i], DECK_POS.x, DECK_POS.y, true);
      this.mySprites.push(ms);
      const as = new CardSprite(this.aiHole[i], DECK_POS.x, DECK_POS.y);
      this.aiSprites.push(as);
      this.sched.after(0.1 + i * 0.22, () => {
        ms.moveTo(PLAYER_XS[i], PLAYER_Y, 0.3, 0, 18);
        ms.flip(0.24);
        sfx.cardDeal();
      });
      this.sched.after(0.2 + i * 0.22, () => {
        as.moveTo(AI_POS.x + i * 28, AI_POS.y, 0.3, 0, 18);
        sfx.cardDeal();
      });
    }
    this.sched.after(0.9, () => this.beginStreet());
  }

  /** Engage des jetons (0 = joueur, 1 = patron), borné par le tapis restant. */
  private commit(side: 0 | 1, amount: number): number {
    const amt = Math.min(amount, this.stacks[side]);
    this.stacks[side] -= amt;
    this.bets[side] += amt;
    if (side === 0) {
      spend(amt);
      this.myCommit += amt;
    }
    return amt;
  }

  private toCallOf(side: 0 | 1): number {
    return Math.max(0, this.bets[1 - side] - this.bets[side]);
  }

  private firstToAct(): 0 | 1 {
    // Tête-à-tête : le donneur parle en premier préflop, en dernier ensuite.
    const dealer: 0 | 1 = this.dealerIsPlayer ? 0 : 1;
    return this.street === 0 ? dealer : ((1 - dealer) as 0 | 1);
  }

  private beginStreet(): void {
    this.acted = [false, false];
    this.raises = 0;
    if (this.stacks[0] === 0 && this.stacks[1] === 0) {
      // Les deux à tapis : plus personne ne parle.
      this.closeStreet();
      return;
    }
    this.giveTurn(this.firstToAct());
  }

  private giveTurn(side: 0 | 1): void {
    if (side === 0) {
      this.phase = 'acting';
      this.msg = 'À VOUS';
      this.msgColor = PAL.creamShade;
    } else {
      this.phase = 'ai';
      this.msg = 'LE PATRON RÉFLÉCHIT…';
      this.msgColor = PAL.grayLight;
      this.sched.after(0.7 + Math.random() * 0.8, () => this.aiTurn());
    }
  }

  private afterAction(actor: 0 | 1): void {
    const other = (1 - actor) as 0 | 1;
    const settledBets = this.bets[0] === this.bets[1];
    const someoneAllin = this.stacks[0] === 0 || this.stacks[1] === 0;
    if (settledBets && someoneAllin && this.acted[actor]) {
      this.startRunout();
      return;
    }
    if (settledBets && this.acted[0] && this.acted[1]) {
      this.closeStreet();
      return;
    }
    this.giveTurn(other);
  }

  private closeStreet(): void {
    this.pot += this.bets[0] + this.bets[1];
    this.bets = [0, 0];
    if (this.street >= 3) {
      this.sched.after(0.4, () => this.showdown());
      return;
    }
    this.street++;
    this.dealBoard(this.street === 1 ? 3 : 1, () => {
      if (this.runout) {
        if (this.street >= 3) this.sched.after(0.7, () => this.showdown());
        else this.sched.after(0.8, () => this.closeStreet());
      } else {
        this.beginStreet();
      }
    });
  }

  private dealBoard(n: number, then: () => void): void {
    this.phase = 'reveal';
    this.msg = STREET_NAMES[this.street];
    this.msgColor = PAL.creamShade;
    for (let i = 0; i < n; i++) {
      const c = this.deck.pop()!;
      const idx = this.board.length;
      this.board.push(c);
      const s = new CardSprite(c, DECK_POS.x, DECK_POS.y);
      this.boardSprites.push(s);
      this.sched.after(0.15 + i * 0.24, () => {
        s.moveTo(BOARD_X(idx), BOARD_Y, 0.3, 0, 16);
        s.flip(0.24);
        sfx.cardDeal();
      });
    }
    this.sched.after(0.3 + n * 0.24 + 0.3, then);
  }

  private startRunout(): void {
    // Tapis payé : on retourne les cartes et on déroule le tableau.
    this.runout = true;
    this.wasAllin = true;
    this.msg = 'TAPIS ! ON DÉROULE…';
    this.msgColor = PAL.orange;
    this.revealAi();
    this.sched.after(0.9, () => this.closeStreet());
  }

  private revealAi(): void {
    for (const s of this.aiSprites) if (!s.faceUp) s.flip();
    sfx.cardFlip();
  }

  // -------------------------------------------------------------- actions du joueur

  private betSize(): number {
    const potTotal = this.pot + this.bets[0] + this.bets[1];
    return r5(Math.max(this.bb, potTotal * 0.66));
  }

  private actFold(): void {
    if (this.phase !== 'acting') return;
    // BUG corrigé : les rôles étaient inversés — se coucher faisait gagner le
    // joueur, et le couchage du patron était annoncé comme le sien.
    this.finishFold(0);
  }

  private actCheckCall(): void {
    if (this.phase !== 'acting') return;
    const toCall = this.toCallOf(0);
    if (toCall > 0) {
      this.commit(0, toCall);
      sfx.chipPut();
    }
    this.acted[0] = true;
    this.afterAction(0);
  }

  private actRaise(): void {
    if (this.phase !== 'acting' || !this.canRaise()) return;
    const toCall = this.toCallOf(0);
    this.commit(0, toCall + this.betSize());
    sfx.chipPut();
    this.raises++;
    this.acted[0] = true;
    this.acted[1] = false;
    this.afterAction(0);
  }

  private actAllin(): void {
    if (this.phase !== 'acting') return;
    this.commit(0, this.stacks[0]);
    sfx.chipPut();
    fx.shake(1.5);
    if (this.bets[0] > this.bets[1]) this.acted[1] = false;
    this.acted[0] = true;
    this.afterAction(0);
  }

  private canRaise(): boolean {
    return this.raises < 4 && this.stacks[0] > this.toCallOf(0);
  }

  // -------------------------------------------------------------- le patron

  private aiTurn(): void {
    if (this.phase !== 'ai') return;
    const toCall = this.toCallOf(1);
    const strength = handStrength(this.aiHole, this.board);
    const action = aiDecide({
      strength,
      toCall,
      pot: this.pot + this.bets[0] + this.bets[1],
      stack: this.stacks[1],
      bb: this.bb,
      raisesThisStreet: this.raises,
    });

    if (action.type === 'fold') {
      this.say(pick(PATRON_LINES.fold));
      this.sched.after(0.5, () => this.finishFold(1));
      return;
    }
    if (action.type === 'check') {
      this.msg = 'LE PATRON CHECKE';
      this.msgColor = PAL.grayLight;
      this.acted[1] = true;
      this.afterAction(1);
      return;
    }
    if (action.type === 'call') {
      this.commit(1, toCall);
      sfx.chipPut();
      this.msg = 'LE PATRON SUIT';
      this.msgColor = PAL.grayLight;
      if (Math.random() < 0.3) this.say(pick(PATRON_LINES.call));
      this.acted[1] = true;
      this.afterAction(1);
      return;
    }
    if (action.type === 'allin' || (action.type === 'raise' && this.stacks[1] <= toCall + this.betSize())) {
      this.commit(1, this.stacks[1]);
      sfx.chipPut();
      fx.shake(1.5);
      this.msg = 'LE PATRON FAIT TAPIS !';
      this.msgColor = PAL.orange;
      this.say(pick(PATRON_LINES.allin));
      this.raises++;
      this.acted[1] = true;
      this.acted[0] = false;
      this.afterAction(1);
      return;
    }
    // Relance.
    this.commit(1, toCall + this.betSize());
    sfx.chipPut();
    this.msg = 'LE PATRON RELANCE';
    this.msgColor = PAL.orange;
    this.say(pick(PATRON_LINES.raise));
    this.raises++;
    this.acted[1] = true;
    this.acted[0] = false;
    this.afterAction(1);
  }

  // -------------------------------------------------------------- fins de main

  /** `folder` : 0 = le joueur se couche, 1 = le patron. */
  private finishFold(folder: 0 | 1): void {
    const potTotal = this.pot + this.bets[0] + this.bets[1];
    this.phase = 'end';
    if (folder === 1) {
      const returned = potTotal;
      const net = returned - this.myCommit;
      this.record('IL SE COUCHE', net);
      this.msg = 'LE PATRON SE COUCHE · +' + fmtChips(net);
      this.msgColor = PAL.green;
      if (net > 0) {
        banner('+' + fmtChips(net), { color: PAL.yellow });
        sfx.win(1);
        unlock('holdem-pot');
      }
      payoutFlight(240, BOARD_Y + 16, returned);
      settle('holdem', this.myCommit, returned);
      // Ses cartes repartent, face cachée : le doute reste.
      this.aiSprites.forEach((s, i) => s.moveTo(DECK_POS.x, DECK_POS.y, 0.35, i * 0.08));
    } else {
      this.record('VOUS COUCHEZ', -this.myCommit);
      this.msg = 'VOUS VOUS COUCHEZ · −' + fmtChips(this.myCommit);
      this.msgColor = PAL.red;
      this.say(pick(PATRON_LINES.win));
      sfx.lose();
      settle('holdem', this.myCommit, 0);
      this.mySprites.forEach((s, i) => s.moveTo(DECK_POS.x, DECK_POS.y + 120, 0.35, i * 0.08));
    }
    this.myCommit = 0;
  }

  private showdown(): void {
    this.phase = 'showdown';
    this.revealAi();
    const mine = bestOf([...this.myHole, ...this.board]);
    const his = bestOf([...this.aiHole, ...this.board]);
    const potTotal = this.pot;
    this.sched.after(0.8, () => {
      this.phase = 'end';
      let returned = 0;
      if (mine.score > his.score) {
        returned = potTotal;
        const net = returned - this.myCommit;
        this.record(CAT_NAMES[mine.cat], net);
        this.msg = CAT_NAMES[mine.cat] + ' · +' + fmtChips(net);
        this.msgColor = PAL.green;
        banner(CAT_NAMES[mine.cat] + ' !', { big: net >= this.bb * 10, color: PAL.yellow, sub: '+' + fmtChips(net) });
        sfx.win(net >= this.bb * 10 ? 3 : 2);
        // Le palier suit la taille du pot en blindes : le tapis doublé fait péter les canons.
        celebrate(240, BOARD_Y + 16, net / this.bb);
        payoutFlight(240, BOARD_Y + 16, returned);
        unlock('holdem-pot');
        if (this.wasAllin) unlock('holdem-allin');
        this.say(pick(PATRON_LINES.lose));
      } else if (mine.score === his.score) {
        returned = Math.round(potTotal / 2);
        this.record('ÉGALITÉ · ' + CAT_NAMES[mine.cat], returned - this.myCommit);
        this.msg = 'ÉGALITÉ · ' + CAT_NAMES[mine.cat];
        this.msgColor = PAL.grayLight;
        sfx.push();
        payoutFlight(240, BOARD_Y + 16, returned);
      } else {
        this.record(CAT_NAMES[his.cat] + ' À LUI', -this.myCommit);
        this.msg = CAT_NAMES[his.cat] + ' POUR LE PATRON · −' + fmtChips(this.myCommit);
        this.msgColor = PAL.red;
        sfx.lose();
        this.say(pick(PATRON_LINES.win));
      }
      settle('holdem', this.myCommit, returned);
      this.myCommit = 0;
    });
  }

  // -------------------------------------------------------------- boutons

  private buttons(): Button[] {
    const btns: Button[] = [];
    if (this.phase === 'setup' || this.phase === 'end') {
      btns.push({ x: 30, y: 228, w: 26, h: 30, label: '-', enabled: this.bbIdx > 0, onClick: () => this.changeBB(-1) });
      btns.push({
        x: 138,
        y: 228,
        w: 26,
        h: 30,
        label: '+',
        enabled: this.bbIdx < this.allowedBBs().length - 1,
        onClick: () => this.changeBB(1),
      });
      btns.push({
        x: 354,
        y: 224,
        w: 112,
        h: 38,
        label: this.phase === 'end' ? 'REJOUER' : 'JOUER',
        hotkey: 'ESPACE',
        primary: true,
        enabled: profile.chips >= this.bb * STACK_BB,
        onClick: () => this.startHand(),
      });
      btns.push({
        x: 172,
        y: 228,
        w: 104,
        h: 30,
        label: 'DUEL EN LIGNE',
        accent: PAL.violet,
        onClick: () => go('duelLobby'),
      });
      btns.push({
        x: 280,
        y: 228,
        w: 68,
        h: 30,
        label: 'JOURNAL',
        enabled: this.log.length > 0,
        visible: this.log.length > 0,
        onClick: () => {
          this.logOpen = true;
          this.logScroll = 0;
        },
      });
    } else if (this.phase === 'acting') {
      const toCall = this.toCallOf(0);
      const callAll = toCall >= this.stacks[0];
      btns.push({ x: 24, y: 228, w: 100, h: 30, label: 'SE COUCHER', hotkey: 'C', accent: PAL.red, onClick: () => this.actFold() });
      btns.push({
        x: 136,
        y: 228,
        w: 104,
        h: 30,
        label: toCall === 0 ? 'PASSER' : callAll ? 'SUIVRE TAPIS' : 'SUIVRE ' + fmtChips(toCall),
        hotkey: 'S',
        accent: PAL.cyan,
        onClick: () => this.actCheckCall(),
      });
      btns.push({
        x: 252,
        y: 228,
        w: 104,
        h: 30,
        label: (toCall === 0 ? 'MISER ' : 'RELANCER ') + fmtChips(Math.min(this.betSize() + toCall, this.stacks[0])),
        hotkey: 'R',
        accent: PAL.orange,
        enabled: this.canRaise(),
        visible: !callAll,
        onClick: () => this.actRaise(),
      });
      btns.push({
        x: 368,
        y: 228,
        w: 100,
        h: 30,
        label: 'TAPIS ' + fmtChips(this.stacks[0]),
        hotkey: 'T',
        accent: PAL.violet,
        enabled: this.stacks[0] > 0,
        onClick: () => this.actAllin(),
      });
    }
    return btns;
  }

  down(x: number, y: number): void {
    if (this.logOpen) {
      if (clickButtons([{ x: 190, y: 232, w: 100, h: 17, label: 'RETOUR', onClick: () => (this.logOpen = false) }], x, y)) return;
      if (!(x >= 40 && x < 440 && y >= 24 && y < 256)) {
        this.logOpen = false;
        sfx.click();
      }
      return;
    }
    clickButtons(this.buttons(), x, y);
  }

  wheel(dy: number): void {
    if (this.logOpen) {
      const max = Math.max(0, this.log.length * 24 - 180);
      this.logScroll = Math.max(0, Math.min(max, this.logScroll + dy * 0.4));
    }
  }

  key(code: string): boolean {
    if (this.logOpen) {
      if (code === 'Escape') {
        this.logOpen = false;
        return true;
      }
      return false;
    }
    if (code === 'Space' && (this.phase === 'setup' || this.phase === 'end')) {
      this.startHand();
      return true;
    }
    if (this.phase === 'acting') {
      if (code === 'KeyC') {
        this.actFold();
        return true;
      }
      if (code === 'KeyS') {
        this.actCheckCall();
        return true;
      }
      if (code === 'KeyR' && this.canRaise()) {
        this.actRaise();
        return true;
      }
      if (code === 'KeyT') {
        this.actAllin();
        return true;
      }
    }
    return false;
  }

  demo(): void {
    this.startHand();
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.t += dt;
    this.sched.update(dt);
    this.bubbleT = Math.max(0, this.bubbleT - dt);
    for (const s of this.mySprites) s.update(dt);
    for (const s of this.aiSprites) s.update(dt);
    for (const s of this.boardSprites) s.update(dt);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // Tapis.
    ctx.fillStyle = felts().felt;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.globalAlpha = 0.14;
    for (let r = 150; r > 0; r -= 50) pixelCircle(ctx, 240, 100, r, felts().light);
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(0, 13, SCREEN.width, 5);
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(0, 13, SCREEN.width, 1);
    drawText(ctx, "HOLD'EM TÊTE-À-TÊTE · CAVE " + fmtChips(this.bb * STACK_BB) + ' · BLINDE ' + fmtChips(this.bb), 240, 64, felts().lamp, {
      align: 'center',
    });

    this.drawPatron(ctx);

    // Emplacements du tableau (cadres des cartes à venir) + cartes.
    for (let i = 0; i < 5; i++) {
      if (i >= this.board.length) cutRectOutline(ctx, BOARD_X(i), BOARD_Y, CARD_W, CARD_H, felts().lamp);
    }
    for (const s of this.boardSprites) s.draw(ctx);

    // Pot et mises en cours.
    const potTotal = this.pot + this.bets[0] + this.bets[1];
    if (potTotal > 0 && this.phase !== 'setup') {
      drawTextScaled(ctx, 'POT ' + fmtChips(potTotal), 240, 76, PAL.gold, 1.3, { outline: felts().dark });
    }
    if (this.bets[1] > 0) {
      drawChipStack(ctx, 310, 34, this.bets[1]);
      drawText(ctx, fmtChips(this.bets[1]), 310, 42, PAL.gold, { align: 'center', outline: felts().dark });
    }
    if (this.bets[0] > 0) {
      drawChipStack(ctx, 310, 152, this.bets[0]);
      drawText(ctx, fmtChips(this.bets[0]), 310, 160, PAL.gold, { align: 'center', outline: felts().dark });
    }

    // Cartes du patron et du joueur.
    for (const s of this.aiSprites) s.draw(ctx);
    for (const s of this.mySprites) s.draw(ctx);

    // Bouton du donneur.
    const dealerY = this.dealerIsPlayer ? PLAYER_Y + 18 : AI_POS.y + 12;
    pixelCircle(ctx, 186, dealerY, 6, PAL.cream);
    drawText(ctx, 'D', 186, dealerY - 2, PAL.ink, { align: 'center' });

    // Tapis restants.
    if (this.phase !== 'setup') {
      drawText(ctx, 'PATRON', 80, 34, PAL.cream, { align: 'center', outline: felts().dark });
      drawText(ctx, 'TAPIS ' + fmtChips(this.stacks[1]), 80, 44, PAL.gold, { align: 'center', outline: felts().dark });
      drawText(ctx, 'VOUS', 80, 150, PAL.cream, { align: 'center', outline: felts().dark });
      drawText(ctx, 'TAPIS ' + fmtChips(this.stacks[0]), 80, 160, PAL.gold, { align: 'center', outline: felts().dark });
      // Votre main faite, dès le flop.
      if (this.board.length >= 3 && this.myHole.length === 2) {
        const mine = bestOf([...this.myHole, ...this.board]);
        drawText(ctx, CAT_NAMES[mine.cat], 240, PLAYER_Y + 54, felts().lamp, { align: 'center' });
      }
      drawText(ctx, STREET_NAMES[this.street], 130, 86, felts().lamp, { align: 'center' });
    }

    // Message central.
    if (this.msg) drawPlaque(ctx, 240, 124, this.msg, { color: this.msgColor });

    drawDock(ctx);
    if (this.phase === 'setup' || this.phase === 'end') {
      drawText(ctx, 'BLINDE', 97, 223, PAL.gray, { align: 'center' });
      cutRect(ctx, 60, 228, 74, 30, PAL.night0);
      cutRectOutline(ctx, 60, 228, 74, 30, PAL.creamShade);
      drawTextScaled(ctx, fmtChips(this.bb), 97, 243, PAL.gold, 1.4);
      drawText(ctx, 'CAVE ' + fmtChips(this.bb * STACK_BB), 314, 240, PAL.gray, { align: 'center' });
    }
    for (const b of this.buttons()) drawButton(ctx, b);
    if (this.logOpen) this.drawLog(ctx);
  }

  /** Une carte miniature pour le journal. */
  private microCard(ctx: CanvasRenderingContext2D, x: number, y: number, c: Card): void {
    cutRect(ctx, x, y, 11, 15, PAL.cream);
    const col = SUIT_COLORS[c.s];
    drawText(ctx, rankLabel(c.r), x + 6, y + 1, col, { align: 'center' });
    drawText(ctx, SUIT_CH[c.s], x + 6, y + 8, col, { align: 'center' });
  }

  /** Le journal : chaque main rejouée, cartes du patron comprises — ses bluffs n'ont qu'à bien se tenir. */
  private drawLog(ctx: CanvasRenderingContext2D): void {
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = PAL.black;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.globalAlpha = 1;
    panel(ctx, 40, 24, 400, 232, { title: 'JOURNAL DES MAINS', border: PAL.gold });
    drawText(ctx, 'VOUS', 92, 36, PAL.gray, { align: 'center' });
    drawText(ctx, 'PATRON', 148, 36, PAL.gray, { align: 'center' });
    drawText(ctx, 'TABLEAU', 230, 36, PAL.gray, { align: 'center' });
    ctx.save();
    ctx.beginPath();
    ctx.rect(46, 44, 388, 182);
    ctx.clip();
    this.log.forEach((h, i) => {
      const y = Math.round(48 + i * 24 - this.logScroll);
      if (y < 24 || y > 230) return;
      drawText(ctx, '#' + h.no, 52, y + 5, PAL.gray);
      this.microCard(ctx, 74, y, h.my[0]);
      this.microCard(ctx, 87, y, h.my[1]);
      this.microCard(ctx, 130, y, h.his[0]);
      this.microCard(ctx, 143, y, h.his[1]);
      h.board.forEach((c, k) => this.microCard(ctx, 172 + k * 13, y, c));
      if (h.board.length === 0) drawText(ctx, 'PRÉFLOP', 204, y + 5, PAL.night3, { align: 'center' });
      drawText(ctx, h.label, 300, y + 5, h.net > 0 ? PAL.green : h.net < 0 ? PAL.grayLight : PAL.gray);
      drawText(ctx, (h.net >= 0 ? '+' : '') + fmtChips(h.net), 428, y + 5, h.net > 0 ? PAL.green : h.net < 0 ? PAL.red : PAL.gray, {
        align: 'right',
      });
    });
    ctx.restore();
    if (this.log.length * 24 > 180) drawText(ctx, 'MOLETTE POUR DÉFILER', 52, 246, PAL.night3);
    drawButton(ctx, { x: 190, y: 232, w: 100, h: 17, label: 'RETOUR', accent: PAL.gold, onClick: () => {} });
  }

  /** Le patron : feutre, lunettes noires, cigare qui fume. */
  private drawPatron(ctx: CanvasRenderingContext2D): void {
    const x = 150;
    const y = 22;
    // Chapeau.
    cutRect(ctx, x + 2, y, 20, 5, PAL.violetDark);
    ctx.fillStyle = PAL.night1;
    ctx.fillRect(x - 2, y + 5, 28, 3);
    // Visage.
    ctx.fillStyle = PAL.creamShade;
    ctx.fillRect(x + 3, y + 8, 18, 14);
    // Lunettes.
    ctx.fillStyle = PAL.ink;
    ctx.fillRect(x + 4, y + 10, 7, 4);
    ctx.fillRect(x + 13, y + 10, 7, 4);
    ctx.fillRect(x + 11, y + 11, 2, 1);
    // Cigare.
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(x + 16, y + 18, 9, 3);
    ctx.fillStyle = PAL.orange;
    ctx.fillRect(x + 25, y + 18, 2, 3);
    // Fumée.
    const sm = (this.t * 8) % 14;
    ctx.globalAlpha = clamp(1 - sm / 14, 0, 0.5);
    ctx.fillStyle = PAL.grayLight;
    ctx.fillRect(x + 26 + Math.round(Math.sin(this.t * 3) * 2), y + 16 - Math.round(sm), 2, 2);
    ctx.globalAlpha = 1;
    // Costume.
    ctx.fillStyle = PAL.night2;
    ctx.fillRect(x + 1, y + 22, 22, 6);
    drawText(ctx, 'LE PATRON', x + 12, y + 32, felts().lamp, { align: 'center' });

    // Réflexion ou réplique.
    if (this.phase === 'ai') {
      const dots = '·'.repeat(1 + (Math.floor(this.t * 3) % 3));
      drawText(ctx, dots, x + 12, y - 8, PAL.cream, { align: 'center' });
    }
    if (this.bubbleT > 0 && this.bubble) {
      const w = this.bubble.length * 4 + 12;
      const bx = x + 30;
      const by = y - 10;
      cutRect(ctx, bx, by, w, 13, PAL.cream);
      ctx.fillStyle = PAL.cream;
      ctx.fillRect(bx - 2, by + 10, 3, 3);
      drawText(ctx, this.bubble, bx + (w >> 1), by + 4, PAL.ink, { align: 'center' });
    }
  }
}

export const holdemScene = new HoldemScene();
