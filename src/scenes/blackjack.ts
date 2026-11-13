// Blackjack : sabot de 6 jeux, double, séparation, croupier qui reste à 17.
// Le blackjack naturel paie 3:2. Tout est animé : la donne, les flips, les paiements.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { felts } from '../theme';
import { profile } from '../save';
import { maxBet, spend, grant } from '../economy';
import { Shoe, bjValue, isBlackjack, type Card } from '../game/deck';
import { settle, payoutFlight, celebrate } from '../game/settle';
import { unlock } from '../achievements';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { toast } from '../render/toast';
import { banner } from '../render/banner';
import { drawText, drawTextScaled, textWidth } from '../render/font';
import { CardSprite, drawCard, CARD_W } from '../render/cards';
import {
  drawButton,
  clickButtons,
  drawChipStack,
  cutRect,
  cutRectOutline,
  drawDock,
  drawPlaque,
  type Button,
} from '../render/ui';
import { ChipPicker } from '../render/chipPicker';
import { Scheduler, fmtChips, easeOutBack, clamp } from '../util';
import type { Scene } from './scene';

const SHOE_POS = { x: 436, y: 22 };
const DEALER_Y = 26;
const PLAYER_Y = 128;
const SPOT = { x: 240, y: 146 };
const STRIDE = 18;

type Phase = 'bet' | 'dealing' | 'player' | 'dealer' | 'end';

class BJHand {
  cards: Card[] = [];
  sprites: CardSprite[] = [];
  bet: number;
  doubled = false;
  done = false;
  busted = false;
  fromSplit = false;
  returned = 0;
  resultLabel = '';
  resultColor: string = PAL.cream;

  constructor(bet: number) {
    this.bet = bet;
  }
}

class BlackjackScene implements Scene {
  title = 'BLACKJACK · PAIE 3:2';

  private shoe = new Shoe(6);
  private phase: Phase = 'bet';
  private bet = 0;
  private placed: number[] = [];
  private lastBet = 0;
  private hands: BJHand[] = [];
  private active = 0;
  private dealer: Card[] = [];
  private dealerSprites: CardSprite[] = [];
  private holeHidden = true;
  private sched = new Scheduler();
  private msg = 'PLACEZ VOTRE MISE';
  private msgColor: string = PAL.creamShade;
  private endT = 0;
  private picker = new ChipPicker(36, 242, 'tap', (d) => this.addChip(d));

  enter(): void {
    this.toBetPhase();
  }

  exit(): void {
    // On rend toute mise d'une manche non résolue (pas de jetons perdus dans le vide).
    if (this.phase !== 'end') {
      const refund = this.phase === 'bet' ? this.bet : this.hands.reduce((s, h) => s + h.bet, 0);
      if (refund > 0) grant(refund);
    }
    this.sched.clear();
  }

  private toBetPhase(): void {
    this.phase = 'bet';
    this.bet = 0;
    this.placed = [];
    this.hands = [];
    this.dealer = [];
    this.dealerSprites = [];
    this.holeHidden = true;
    this.sched.clear();
    this.msg = 'PLACEZ VOTRE MISE';
    this.msgColor = PAL.creamShade;
    this.endT = 0;
  }

  // -------------------------------------------------------------- mise

  private addChip(d: number): void {
    if (this.phase !== 'bet') return;
    if (this.bet + d > maxBet()) {
      sfx.deny();
      fx.floatText(SPOT.x, SPOT.y - 24, 'MISE MAX ' + fmtChips(maxBet()), PAL.orange);
      return;
    }
    if (!spend(d)) {
      sfx.deny();
      return;
    }
    this.placed.push(d);
    this.bet += d;
    const from = this.picker.posOf(d);
    fx.chipFly(from.x, from.y, SPOT.x, SPOT.y, d, { dur: 0.3, arc: 40, onArrive: () => sfx.chipPut() });
    unlock('first-bet');
  }

  private undoChip(): void {
    const d = this.placed.pop();
    if (!d) return;
    this.bet -= d;
    grant(d);
    const to = this.picker.posOf(d);
    fx.chipFly(SPOT.x, SPOT.y, to.x, to.y, d, { dur: 0.3, arc: 40 });
    sfx.chipTake();
  }

  private clearBet(): void {
    if (this.bet > 0) {
      grant(this.bet);
      sfx.chipTake();
    }
    this.bet = 0;
    this.placed = [];
  }

  private rebet(): void {
    // BUG corrigé : REMISER depuis la phase de mise avalait les jetons déjà posés.
    if (this.phase === 'bet') this.clearBet();
    this.toBetPhase();
    const amount = Math.min(this.lastBet, maxBet());
    if (amount <= 0 || profile.chips < amount) {
      sfx.deny();
      return;
    }
    spend(amount);
    this.bet = amount;
    this.placed = [amount];
    sfx.chipPut();
    this.deal();
  }

  // -------------------------------------------------------------- donne

  private handCx(i: number): number {
    return this.hands.length > 1 ? (i === 0 ? 150 : 330) : 240;
  }

  /** Replace toutes les cartes d'une main (sauf éventuellement la dernière). */
  private layout(owner: 'dealer' | number, skipLast: boolean): void {
    const list = owner === 'dealer' ? this.dealerSprites : this.hands[owner].sprites;
    const cx = owner === 'dealer' ? 240 : this.handCx(owner);
    const y = owner === 'dealer' ? DEALER_Y : PLAYER_Y;
    const n = list.length;
    const x0 = cx - Math.round((CARD_W + (n - 1) * STRIDE) / 2);
    list.forEach((s, i) => {
      if (skipLast && i === n - 1) return;
      s.moveTo(x0 + i * STRIDE, y, 0.16);
    });
  }

  private targetOf(owner: 'dealer' | number, idx: number, n: number): { x: number; y: number } {
    const cx = owner === 'dealer' ? 240 : this.handCx(owner as number);
    const y = owner === 'dealer' ? DEALER_Y : PLAYER_Y;
    const x0 = cx - Math.round((CARD_W + (n - 1) * STRIDE) / 2);
    return { x: x0 + idx * STRIDE, y };
  }

  private dealCardTo(owner: 'dealer' | number, faceUp: boolean): void {
    const card = this.shoe.draw();
    const sprite = new CardSprite(card, SHOE_POS.x, SHOE_POS.y);
    let idx: number;
    let n: number;
    if (owner === 'dealer') {
      this.dealer.push(card);
      this.dealerSprites.push(sprite);
      idx = this.dealer.length - 1;
      n = this.dealer.length;
    } else {
      const h = this.hands[owner];
      h.cards.push(card);
      h.sprites.push(sprite);
      idx = h.cards.length - 1;
      n = h.cards.length;
    }
    this.layout(owner, true);
    const t = this.targetOf(owner, idx, n);
    sprite.moveTo(t.x, t.y, 0.32, 0, 24);
    sfx.cardDeal();
    if (faceUp) {
      sprite.flip(0.22);
      this.sched.after(0.32, () => sfx.cardFlip());
    }
  }

  private deal(): void {
    if (this.bet <= 0) {
      sfx.deny();
      this.msg = 'POSEZ DES JETONS SUR LE ROND';
      return;
    }
    this.lastBet = this.bet;
    let wait = 0;
    if (this.shoe.remaining < 78) {
      this.shoe.reshuffle();
      toast('MÉLANGE DU SABOT', '6 JEUX, 312 CARTES');
      sfx.shuffle();
      wait = 0.7;
    }
    this.phase = 'dealing';
    this.msg = '';
    this.hands = [new BJHand(this.bet)];
    this.dealer = [];
    this.dealerSprites = [];
    this.holeHidden = true;
    this.active = 0;
    this.sched.after(wait + 0.0, () => this.dealCardTo(0, true));
    this.sched.after(wait + 0.24, () => this.dealCardTo('dealer', true));
    this.sched.after(wait + 0.48, () => this.dealCardTo(0, true));
    this.sched.after(wait + 0.72, () => this.dealCardTo('dealer', false));
    this.sched.after(wait + 1.2, () => this.checkNaturals());
  }

  private checkNaturals(): void {
    const pBJ = isBlackjack(this.hands[0].cards);
    const dBJ = isBlackjack(this.dealer);
    if (pBJ) {
      unlock('bj-natural');
      banner('BLACKJACK !', { big: true, color: PAL.yellow });
      fx.confettiBurst(240, PLAYER_Y, 30);
    }
    if (pBJ || dBJ) {
      this.flipHole();
      this.sched.after(0.6, () => this.resolve());
      return;
    }
    this.phase = 'player';
    this.msg = 'À VOUS DE JOUER';
    this.msgColor = PAL.creamShade;
  }

  private flipHole(): void {
    if (!this.holeHidden) return;
    this.holeHidden = false;
    this.dealerSprites[1]?.flip();
    sfx.cardFlip();
  }

  // -------------------------------------------------------------- tour du joueur

  private get hand(): BJHand {
    return this.hands[this.active];
  }

  private canAct(): boolean {
    return this.phase === 'player' && !this.sched.pending;
  }

  private hit(): void {
    if (!this.canAct()) return;
    const h = this.hand;
    this.dealCardTo(this.active, true);
    this.sched.after(0.45, () => this.afterDraw(h, false));
  }

  private afterDraw(h: BJHand, fromDouble: boolean): void {
    const v = bjValue(h.cards);
    if (v.total > 21) {
      h.busted = true;
      h.done = true;
      sfx.bust();
      fx.shake(2.5);
      fx.floatText(this.handCx(this.hands.indexOf(h)), PLAYER_Y - 10, 'TROP !', PAL.red, { scale: 2 });
      this.nextHand();
    } else if (v.total === 21 || fromDouble) {
      h.done = true;
      this.nextHand();
    }
  }

  private stand(): void {
    if (!this.canAct()) return;
    this.hand.done = true;
    this.nextHand();
  }

  private canDouble(): boolean {
    const h = this.hand;
    return h.cards.length === 2 && !h.doubled && profile.chips >= h.bet;
  }

  private double(): void {
    if (!this.canAct() || !this.canDouble()) return;
    const h = this.hand;
    spend(h.bet);
    h.bet *= 2;
    h.doubled = true;
    sfx.chipPut();
    this.dealCardTo(this.active, true);
    this.sched.after(0.48, () => this.afterDraw(h, true));
  }

  private canSplit(): boolean {
    if (this.hands.length !== 1) return false;
    const h = this.hands[0];
    return h.cards.length === 2 && h.cards[0].r === h.cards[1].r && profile.chips >= h.bet;
  }

  private split(): void {
    if (!this.canAct() || !this.canSplit()) return;
    const h = this.hands[0];
    spend(h.bet);
    sfx.chipPut();
    const h1 = new BJHand(h.bet);
    const h2 = new BJHand(h.bet);
    h1.fromSplit = h2.fromSplit = true;
    h1.cards = [h.cards[0]];
    h1.sprites = [h.sprites[0]];
    h2.cards = [h.cards[1]];
    h2.sprites = [h.sprites[1]];
    this.hands = [h1, h2];
    this.active = 0;
    h1.sprites[0].moveTo(this.targetOf(0, 0, 1).x, PLAYER_Y, 0.3, 0, 12);
    h2.sprites[0].moveTo(this.targetOf(1, 0, 1).x, PLAYER_Y, 0.3, 0, 12);
    sfx.cardDeal();
    const aces = h1.cards[0].r === 1;
    this.sched.after(0.4, () => this.dealCardTo(0, true));
    this.sched.after(0.68, () => this.dealCardTo(1, true));
    if (aces) {
      this.sched.after(1.15, () => {
        h1.done = h2.done = true;
        this.nextHand();
      });
    }
  }

  private nextHand(): void {
    while (this.active < this.hands.length && this.hands[this.active].done) this.active++;
    if (this.active >= this.hands.length) {
      this.sched.after(0.4, () => this.dealerTurn());
    } else {
      this.msg = this.hands.length > 1 ? `MAIN ${this.active + 1}` : 'À VOUS DE JOUER';
    }
  }

  // -------------------------------------------------------------- croupier

  private dealerTurn(): void {
    this.phase = 'dealer';
    this.flipHole();
    const allBusted = this.hands.every((h) => h.busted);
    if (allBusted) {
      this.sched.after(0.6, () => this.resolve());
      return;
    }
    this.msg = 'LE CROUPIER TIRE…';
    this.msgColor = PAL.grayLight;
    this.sched.after(0.7, () => this.dealerStep());
  }

  private dealerStep(): void {
    if (bjValue(this.dealer).total < 17) {
      this.dealCardTo('dealer', true);
      this.sched.after(0.7, () => this.dealerStep());
    } else {
      this.sched.after(0.45, () => this.resolve());
    }
  }

  // -------------------------------------------------------------- résolution

  private resolve(): void {
    this.phase = 'end';
    this.endT = 0;
    const dv = bjValue(this.dealer).total;
    const dBust = dv > 21;
    const dBJ = isBlackjack(this.dealer);
    let wagered = 0;
    let returned = 0;
    this.hands.forEach((h, i) => {
      wagered += h.bet;
      const pv = bjValue(h.cards).total;
      const natural = !h.fromSplit && isBlackjack(h.cards);
      let ret = 0;
      if (h.busted) {
        h.resultLabel = 'SAUTÉ −' + fmtChips(h.bet);
        h.resultColor = PAL.red;
      } else if (natural && !dBJ) {
        ret = Math.round(h.bet * 2.5);
        h.resultLabel = 'BLACKJACK +' + fmtChips(ret - h.bet);
        h.resultColor = PAL.yellow;
      } else if (dBJ && !natural) {
        h.resultLabel = 'PERDU −' + fmtChips(h.bet);
        h.resultColor = PAL.red;
      } else if (dBust || pv > dv) {
        ret = h.bet * 2;
        h.resultLabel = 'GAGNÉ +' + fmtChips(h.bet);
        h.resultColor = PAL.green;
        if (h.cards.length >= 5) unlock('bj-charlie');
      } else if (pv === dv) {
        ret = h.bet;
        h.resultLabel = 'ÉGALITÉ';
        h.resultColor = PAL.grayLight;
      } else {
        h.resultLabel = 'PERDU −' + fmtChips(h.bet);
        h.resultColor = PAL.red;
      }
      h.returned = ret;
      returned += ret;
      if (ret > 0) {
        this.sched.after(0.3 + i * 0.2, () => payoutFlight(this.handCx(i), PLAYER_Y + 16, ret));
      }
    });

    const net = returned - wagered;
    this.msg = dBust ? 'LE CROUPIER SAUTE !' : `CROUPIER : ${dv}`;
    this.msgColor = dBust ? PAL.green : PAL.grayLight;
    this.sched.after(0.45, () => {
      if (net > 0) {
        const big = net >= wagered * 2;
        banner('+' + fmtChips(net), { big, color: PAL.yellow, sub: big ? '' : undefined });
        const tier = big ? 3 : net >= wagered ? 2 : 1;
        sfx.win(tier);
        const ratio = returned / Math.max(1, wagered);
        // Les gros multiples (side bets) déclenchent les hauts paliers de fête.
        if (ratio >= 5) celebrate(240, PLAYER_Y + 10, ratio);
        else fx.bigWin(240, PLAYER_Y + 10, tier as 1 | 2 | 3);
      } else if (net === 0) sfx.push();
      else sfx.lose();
    });
    settle('bj', wagered, returned);
  }

  // -------------------------------------------------------------- boutons

  private buttons(): Button[] {
    const btns: Button[] = [];
    if (this.phase === 'bet') {
      btns.push({
        x: 354,
        y: 224,
        w: 112,
        h: 38,
        label: 'DISTRIBUER',
        hotkey: 'ESPACE',
        primary: true,
        enabled: this.bet > 0,
        onClick: () => this.deal(),
      });
      btns.push({ x: 266, y: 224, w: 82, h: 17, label: 'REPRENDRE', enabled: this.bet > 0, onClick: () => this.clearBet() });
      btns.push({
        x: 266,
        y: 245,
        w: 82,
        h: 17,
        label: 'REMISER',
        enabled: this.lastBet > 0 && profile.chips >= this.lastBet,
        onClick: () => this.rebet(),
      });
    } else if (this.phase === 'player') {
      const ready = this.canAct();
      btns.push({ x: 24, y: 228, w: 104, h: 30, label: 'TIRER', hotkey: 'T', accent: PAL.cyan, enabled: ready, onClick: () => this.hit() });
      btns.push({ x: 136, y: 228, w: 104, h: 30, label: 'RESTER', hotkey: 'R', enabled: ready, onClick: () => this.stand() });
      btns.push({
        x: 248,
        y: 228,
        w: 104,
        h: 30,
        label: 'DOUBLER',
        hotkey: 'D',
        accent: PAL.orange,
        enabled: ready && this.canDouble(),
        visible: this.hand?.cards.length === 2 && !this.hand.doubled,
        onClick: () => this.double(),
      });
      btns.push({
        x: 360,
        y: 228,
        w: 104,
        h: 30,
        label: 'SÉPARER',
        hotkey: 'S',
        accent: PAL.violet,
        enabled: ready,
        visible: this.canSplit(),
        onClick: () => this.split(),
      });
    } else if (this.phase === 'end') {
      btns.push({
        x: 270,
        y: 228,
        w: 160,
        h: 30,
        label: 'REJOUER ' + fmtChips(Math.min(this.lastBet, maxBet())),
        hotkey: 'ESPACE',
        primary: true,
        enabled: profile.chips >= Math.min(this.lastBet, maxBet()) && this.lastBet > 0,
        onClick: () => this.rebet(),
      });
      btns.push({ x: 60, y: 228, w: 160, h: 30, label: 'CHANGER LA MISE', onClick: () => this.toBetPhase() });
    }
    return btns;
  }

  // -------------------------------------------------------------- entrées

  down(x: number, y: number, right: boolean): void {
    if (this.phase === 'bet') {
      if (right) {
        this.undoChip();
        return;
      }
      if (this.picker.click(x, y)) return;
    }
    clickButtons(this.buttons(), x, y);
  }

  key(code: string): boolean {
    if (code === 'Space') {
      if (this.phase === 'bet' && this.bet > 0) {
        this.deal();
        return true;
      }
      if (this.phase === 'end') {
        this.rebet();
        return true;
      }
    }
    if (this.phase === 'player' && this.canAct()) {
      if (code === 'KeyT') {
        this.hit();
        return true;
      }
      if (code === 'KeyR') {
        this.stand();
        return true;
      }
      if (code === 'KeyD' && this.canDouble()) {
        this.double();
        return true;
      }
      if (code === 'KeyS' && this.canSplit()) {
        this.split();
        return true;
      }
    }
    return false;
  }

  demo(): void {
    this.addChip(25);
    this.addChip(25);
    this.deal();
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.sched.update(dt);
    this.endT += dt;
    for (const s of this.dealerSprites) s.update(dt);
    for (const h of this.hands) for (const s of h.sprites) s.update(dt);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    this.drawTable(ctx);
    this.drawTray(ctx);
    this.drawShoe(ctx);

    // Croupier.
    for (const s of this.dealerSprites) s.draw(ctx);
    if (this.dealer.length > 0) {
      const v = this.holeHidden ? bjValue([this.dealer[0]]) : bjValue(this.dealer);
      const label = this.holeHidden ? v.total + ' + ?' : String(v.total);
      this.drawValuePill(ctx, 240, DEALER_Y + 40, label, v.total > 21 ? PAL.red : PAL.cream);
    }

    // Message central.
    if (this.msg) drawPlaque(ctx, 240, 92, this.msg, { color: this.msgColor });

    // Mains du joueur.
    this.hands.forEach((h, i) => {
      const cx = this.handCx(i);
      const activeHand = this.phase === 'player' && i === this.active;
      for (const s of h.sprites) s.draw(ctx, { glow: activeHand ? PAL.gold : undefined });
      if (h.cards.length > 0) {
        const v = bjValue(h.cards);
        this.drawValuePill(ctx, cx, PLAYER_Y + 42, (v.soft ? 'S' : '') + v.total, v.total > 21 ? PAL.red : PAL.cream);
        drawChipStack(ctx, cx - 56, PLAYER_Y + 26, h.bet);
        drawText(ctx, fmtChips(h.bet), cx - 56, PLAYER_Y + 34, PAL.gold, { align: 'center', outline: felts().dark });
        if (activeHand && this.hands.length > 1) drawText(ctx, '▸ MAIN ' + (i + 1), cx, PLAYER_Y - 12, PAL.yellow, { align: 'center', outline: felts().dark });
        // Plaque de résultat.
        if (this.phase === 'end' && h.resultLabel) {
          const pop = easeOutBack(clamp((this.endT - i * 0.15) / 0.3, 0, 1));
          if (pop > 0.05) {
            drawTextScaled(ctx, h.resultLabel, cx, PLAYER_Y - 14, h.resultColor, 1.3 * pop, { outline: PAL.black });
          }
        }
      }
    });

    // Phase de mise : rond + sélecteur dans le dock.
    if (this.phase === 'bet') {
      this.drawBetSpot(ctx);
    }

    drawDock(ctx);
    if (this.phase === 'bet') {
      this.picker.draw(ctx);
      drawText(ctx, 'MISE', 225, 224, PAL.gray, { align: 'center' });
      drawTextScaled(ctx, fmtChips(this.bet), 225, 240, this.bet > 0 ? PAL.gold : PAL.gray, 1.4);
      drawText(ctx, 'MAX ' + fmtChips(maxBet()), 225, 252, PAL.gray, { align: 'center' });
    }
    for (const b of this.buttons()) drawButton(ctx, b);
  }

  // -------------------------------------------------------------- décor

  private drawTable(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = felts().felt;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    // Halo de lampe.
    ctx.globalAlpha = 0.45;
    for (let r = 150; r > 0; r -= 50) {
      ctx.fillStyle = felts().light;
      ctx.globalAlpha = 0.14;
      for (let dy = -r; dy <= r; dy += 1) {
        const dx = Math.floor(Math.sqrt(r * r - dy * dy) * 1.5);
        ctx.fillRect(240 - dx, 86 + dy, dx * 2, 1);
      }
    }
    ctx.globalAlpha = 1;
    // Rail de bois en haut.
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(0, 13, SCREEN.width, 6);
    ctx.fillStyle = PAL.wood;
    ctx.fillRect(0, 13, SCREEN.width, 4);
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(0, 13, SCREEN.width, 1);
    // Arc pointillé (ligne d'assurance stylisée) + texte stencil.
    ctx.fillStyle = felts().lamp;
    for (let x = 70; x <= 410; x += 8) {
      const y = Math.round(100 - ((x - 240) * (x - 240)) / 900);
      ctx.fillRect(x, y, 3, 2);
    }
    drawText(ctx, 'LE BLACKJACK PAIE 3:2', 240, 70, felts().lamp, { align: 'center' });
    drawText(ctx, '♦ LE CROUPIER RESTE À 17 ♦', 240, 79, felts().lamp, { align: 'center' });
  }

  private drawBetSpot(ctx: CanvasRenderingContext2D): void {
    // Cercle pointillé.
    ctx.fillStyle = felts().lamp;
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      ctx.fillRect(Math.round(SPOT.x + Math.cos(a) * 19), Math.round(SPOT.y + Math.sin(a) * 19), 2, 2);
    }
    if (this.bet > 0) {
      drawChipStack(ctx, SPOT.x, SPOT.y + 5, this.bet, 8);
      drawText(ctx, fmtChips(this.bet), SPOT.x, SPOT.y + 26, PAL.gold, { align: 'center', outline: felts().dark });
    } else {
      drawText(ctx, 'MISE', SPOT.x, SPOT.y - 2, felts().lamp, { align: 'center' });
    }
  }

  private drawTray(ctx: CanvasRenderingContext2D): void {
    // Plateau de jetons du croupier (décoratif).
    cutRect(ctx, 12, 20, 88, 28, PAL.woodDark);
    cutRectOutline(ctx, 12, 20, 88, 28, PAL.wood);
    const piles = [1000, 500, 100, 25, 5];
    piles.forEach((d, i) => {
      drawChipStack(ctx, 24 + i * 16, 40, d * 4, 6);
    });
  }

  private drawValuePill(ctx: CanvasRenderingContext2D, cx: number, y: number, label: string, color: string): void {
    const w = textWidth(label) + 8;
    cutRect(ctx, cx - (w >> 1), y - 2, w, 9, PAL.night0);
    drawText(ctx, label, cx, y, color, { align: 'center' });
  }

  private drawShoe(ctx: CanvasRenderingContext2D): void {
    for (let i = 2; i >= 0; i--) drawCard(ctx, SHOE_POS.x + i * 2, SHOE_POS.y - i * 2, null);
    drawText(ctx, 'SABOT ' + this.shoe.remaining, SHOE_POS.x + 12, SHOE_POS.y + 42, felts().lamp, { align: 'center' });
  }
}

export const blackjackScene = new BlackjackScene();
