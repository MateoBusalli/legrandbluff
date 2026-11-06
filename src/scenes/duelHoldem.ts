// La table du duel hold'em en ligne. L'HÔTE est la banque : il fait tourner le
// moteur (game/holdemDuel.ts) et pousse des instantanés orientés ; l'INVITÉ ne
// fait qu'afficher et renvoyer ses actions. Les deux côtés passent par le même
// pipeline applySnap : mêmes animations, même économie (chacun joue SES jetons).

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { felts } from '../theme';
import { profile } from '../save';
import { maxBet, spend, grant } from '../economy';
import {
  newDuelHand,
  applyAction,
  closeStreet,
  duelShowdown,
  canRaise as handCanRaise,
  potTotal,
  DUEL_STACK_BB,
  type DuelHand,
  type DuelAction,
  type DuelSnap,
  type DuelResult,
} from '../game/holdemDuel';
import { settle, payoutFlight } from '../game/settle';
import { unlock } from '../achievements';
import { duel, listenNet, dropSession } from '../net/session';
import type { NetMsg } from '../net/relay';
import { go } from '../nav';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { toast } from '../render/toast';
import { drawText, drawTextScaled } from '../render/font';
import { CardSprite, CARD_W, CARD_H } from '../render/cards';
import { drawButton, clickButtons, drawChipStack, cutRect, cutRectOutline, pixelCircle, drawDock, drawPlaque, type Button } from '../render/ui';
import { Scheduler, fmtChips } from '../util';
import type { Scene } from './scene';

const BBS = [10, 25, 50, 100, 250, 500, 1000];
const HIS_POS = { x: 214, y: 22 };
const BOARD_Y = 86;
const BOARD_X = (i: number) => 168 + i * 30;
const MY_Y = 138;
const MY_XS = [204, 246];
const DECK_POS = { x: 150, y: 16 };
const STREET_NAMES = ['PRÉFLOP', 'FLOP', 'TOURNANT', 'RIVIÈRE'];

function r5(n: number): number {
  return Math.max(5, Math.round(n / 5) * 5);
}

class DuelHoldemScene implements Scene {
  title = "DUEL HOLD'EM";

  private isHost = false;
  private myName = '';
  private hisName = '';

  // Côté hôte : l'autorité.
  private hand: DuelHand | null = null;
  private handNo = 0;
  private dealer: 0 | 1 = 1;
  private bbIdx = 0;
  private bb = 10;
  private guestChips = Infinity;
  private revealHoles = false;
  private againMe = false;
  private againHim = false;
  private wasAllin = false;

  // Vue commune (hôte compris) : le dernier instantané.
  private snap: DuelSnap | null = null;

  // Économie locale : ce que J'AI engagé sur la main courante.
  private committed = 0;
  private settledHand = true;

  private mySprites: CardSprite[] = [];
  private hisSprites: CardSprite[] = [];
  private boardSprites: CardSprite[] = [];
  private sched = new Scheduler();
  private t = 0;
  private left = false;

  enter(): void {
    const net = duel.net;
    this.isHost = !!net?.host;
    this.myName = duel.myName || 'MOI';
    this.hisName = duel.hisName || 'ADVERSAIRE';
    this.snap = null;
    this.hand = null;
    this.handNo = 0;
    this.committed = 0;
    this.settledHand = true;
    this.left = false;
    this.againMe = false;
    this.againHim = false;
    this.guestChips = Infinity;
    this.mySprites = [];
    this.hisSprites = [];
    this.boardSprites = [];
    this.sched.clear();
    this.fixBB();
    if (!net) {
      go('holdem');
      return;
    }
    listenNet((msg) => this.onNet(msg));
    net.onGone(() => this.onGone());
    if (this.isHost) {
      this.pushLobby();
    } else {
      net.send({ t: 'hello', chips: profile.chips });
      this.applySnap(this.waitingSnap("L'HÔTE CHOISIT LA BLINDE…"));
    }
  }

  exit(): void {
    // Main non réglée : ce que j'avais engagé me revient, la main est annulée.
    if (!this.settledHand && this.committed > 0) {
      grant(this.committed);
      this.committed = 0;
      this.settledHand = true;
    }
    if (!this.left) {
      duel.net?.send({ t: 'bye' });
      dropSession();
    }
    this.sched.clear();
  }

  private onGone(): void {
    if (this.left) return;
    this.left = true;
    toast('ADVERSAIRE PARTI', 'LA MAIN EN COURS EST ANNULÉE');
    dropSession();
    go('lobby');
  }

  // -------------------------------------------------------------- hôte : la banque

  private allowedBBs(): number[] {
    const roof = Math.min(profile.chips, this.guestChips);
    const list = BBS.filter((b) => b <= maxBet() / 10 && b * DUEL_STACK_BB <= roof);
    return list.length > 0 ? list : [BBS[0]];
  }

  private fixBB(): void {
    const list = this.allowedBBs();
    this.bbIdx = Math.min(this.bbIdx, list.length - 1);
    this.bb = list[this.bbIdx];
  }

  private changeBB(dir: number): void {
    const list = this.allowedBBs();
    const next = this.bbIdx + dir;
    if (next < 0 || next >= list.length) {
      sfx.deny();
      return;
    }
    this.bbIdx = next;
    this.bb = list[this.bbIdx];
    sfx.click();
    this.pushLobby();
  }

  private waitingSnap(msg: string): DuelSnap {
    return {
      phase: 'lobby',
      handNo: 0,
      bb: this.bb,
      street: 0,
      board: [],
      yourHole: [],
      hisHole: null,
      pot: 0,
      yourBet: 0,
      hisBet: 0,
      yourStack: 0,
      hisStack: 0,
      toAct: null,
      canRaise: false,
      dealerYou: false,
      msg,
    };
  }

  /** Construit l'instantané pour un camp (0 = hôte, 1 = invité). */
  private snapFor(p: 0 | 1, phase: DuelSnap['phase'], msg: string, result?: [DuelResult, DuelResult]): DuelSnap {
    const h = this.hand!;
    const o = (1 - p) as 0 | 1;
    return {
      phase,
      handNo: this.handNo,
      bb: this.bb,
      street: h.street,
      board: h.full.slice(0, h.revealed),
      yourHole: h.holes[p],
      hisHole: this.revealHoles ? h.holes[o] : null,
      pot: h.pot,
      yourBet: h.bets[p],
      hisBet: h.bets[o],
      yourStack: h.stacks[p],
      hisStack: h.stacks[o],
      toAct: phase === 'acting' ? (h.toAct === p ? 'you' : 'him') : null,
      canRaise: handCanRaise(h, h.toAct),
      dealerYou: h.dealer === p,
      msg,
      result: result ? result[p] : undefined,
      againHim: p === 0 ? this.againHim : this.againMe,
    };
  }

  /** Diffuse l'état : l'hôte s'applique le sien, l'invité reçoit le sien. */
  private push(phase: DuelSnap['phase'], msgHost: string, msgGuest = msgHost, result?: [DuelResult, DuelResult]): void {
    duel.net?.send({ t: 'snap', snap: this.snapFor(1, phase, msgGuest, result) as unknown as Record<string, unknown> });
    this.applySnap(this.snapFor(0, phase, msgHost, result));
  }

  private pushLobby(): void {
    const s = this.waitingSnap('CHOISISSEZ LA BLINDE PUIS JOUEZ');
    this.applySnap(s);
    duel.net?.send({ t: 'snap', snap: { ...s, msg: "L'HÔTE CHOISIT LA BLINDE…" } as unknown as Record<string, unknown> });
  }

  private startHand(): void {
    const buyIn = this.bb * DUEL_STACK_BB;
    if (profile.chips < buyIn || this.guestChips < buyIn) {
      sfx.deny();
      toast('CAVE INSUFFISANTE', 'IL FAUT ' + fmtChips(buyIn) + ' CHACUN');
      return;
    }
    this.sched.clear();
    this.dealer = (1 - this.dealer) as 0 | 1;
    this.hand = newDuelHand(this.bb, this.dealer);
    this.handNo++;
    this.revealHoles = false;
    this.wasAllin = false;
    this.againMe = false;
    this.againHim = false;
    this.push('pause', 'DONNE…');
    this.sched.after(1.0, () => this.pushActing());
  }

  private pushActing(): void {
    if (!this.hand) return;
    const mine = this.hand.toAct === 0;
    this.push('acting', mine ? 'À VOUS' : `À ${this.hisName}`, mine ? `À ${this.myName}` : 'À VOUS');
  }

  /** Une action arrive (0 = hôte, 1 = invité). L'hôte est seul juge. */
  private onAction(p: 0 | 1, a: DuelAction): void {
    const h = this.hand;
    if (!this.isHost || !h || !this.snap || this.snap.phase !== 'acting' || h.toAct !== p) return;
    if (a === 'raise' && !handCanRaise(h, p)) return;
    const res = applyAction(h, p, a, this.bb);
    if (res === 'fold') {
      this.endHand(h.folded!, null);
      return;
    }
    if (res === 'turn') {
      this.pushActing();
      return;
    }
    if (res === 'runout') {
      this.revealHoles = true;
      this.wasAllin = true;
      this.push('pause', 'TAPIS ! ON DÉROULE…');
      this.runStep();
      return;
    }
    // Fin de rue ordinaire.
    this.push('pause', '…');
    this.sched.after(0.5, () => {
      const r = closeStreet(h);
      if (r === 'showdown') {
        this.doShowdown();
      } else {
        this.push('pause', STREET_NAMES[h.street]);
        this.sched.after(1.0, () => this.pushActing());
      }
    });
  }

  private runStep(): void {
    this.sched.after(1.0, () => {
      const h = this.hand!;
      const r = closeStreet(h);
      if (r === 'showdown') this.doShowdown();
      else {
        this.push('pause', STREET_NAMES[h.street]);
        this.runStep();
      }
    });
  }

  private doShowdown(): void {
    this.revealHoles = true;
    const { winner, names } = duelShowdown(this.hand!);
    this.endHand(winner === -1 ? null : ((1 - winner) as 0 | 1), names);
  }

  /** `loser` : le camp qui perd (null = égalité). `cats` : noms des mains à l'abattage. */
  private endHand(loser: 0 | 1 | null, cats: [string, string] | null): void {
    const h = this.hand!;
    const pot = potTotal(h);
    const committedOf = (p: 0 | 1) => this.bb * DUEL_STACK_BB - h.stacks[p];
    const mk = (p: 0 | 1): DuelResult => {
      const returned = loser === null ? Math.round(pot / 2) : loser === p ? 0 : pot;
      const net = returned - committedOf(p);
      const label =
        loser === null
          ? 'ÉGALITÉ · ' + (cats ? cats[p] : '')
          : cats
            ? cats[loser === p ? ((1 - p) as 0 | 1) : p] + (loser === p ? ' EN FACE' : ' !')
            : loser === p
              ? 'VOUS VOUS COUCHEZ'
              : 'IL SE COUCHE';
      return { returned, net, label, win: loser !== null && loser !== p, allin: this.wasAllin };
    };
    const results: [DuelResult, DuelResult] = [mk(0), mk(1)];
    this.push('end', results[0].label, results[1].label, results);
    this.hand = h; // la main reste affichée
  }

  // -------------------------------------------------------------- réseau

  private onNet(msg: NetMsg): void {
    if (msg.t === 'bye') {
      this.onGone();
      return;
    }
    if (this.isHost) {
      if (msg.t === 'hello') {
        this.guestChips = Number(msg.chips) || 0;
        this.fixBB();
        if (!this.hand) this.pushLobby();
        return;
      }
      if (msg.t === 'act') {
        this.onAction(1, String(msg.a) as DuelAction);
        return;
      }
      if (msg.t === 'again') {
        this.guestChips = Number(msg.chips) || this.guestChips;
        this.againHim = true;
        if (this.againMe) this.startHand();
        else if (this.snap?.phase === 'end') this.applySnap({ ...this.snap, againHim: true });
        return;
      }
    } else if (msg.t === 'snap') {
      this.applySnap(msg.snap as unknown as DuelSnap);
    }
  }

  // -------------------------------------------------------------- vue commune

  /** Toute mise à jour d'état passe ici, des deux côtés : anims, sons, jetons. */
  private applySnap(s: DuelSnap): void {
    const old = this.snap;

    // Nouvelle main : on redistribue.
    if (s.handNo > 0 && s.handNo !== (old?.handNo ?? 0)) {
      this.committed = 0;
      this.settledHand = false;
      this.boardSprites = [];
      this.mySprites = [];
      this.hisSprites = [];
      for (let i = 0; i < 2; i++) {
        const ms = new CardSprite(s.yourHole[i], DECK_POS.x, DECK_POS.y, true);
        this.mySprites.push(ms);
        const hs = new CardSprite(s.yourHole[i], DECK_POS.x, DECK_POS.y);
        this.hisSprites.push(hs);
        this.sched.after(0.1 + i * 0.22, () => {
          ms.moveTo(MY_XS[i], MY_Y, 0.3, 0, 18);
          ms.flip(0.24);
          sfx.cardDeal();
        });
        this.sched.after(0.2 + i * 0.22, () => {
          hs.moveTo(HIS_POS.x + i * 28, HIS_POS.y, 0.3, 0, 18);
          sfx.cardDeal();
        });
      }
    }

    // Tableau qui s'allonge : les nouvelles cartes arrivent en volant.
    const oldBoard = old && old.handNo === s.handNo ? old.board.length : 0;
    for (let i = oldBoard; i < s.board.length; i++) {
      const sp = new CardSprite(s.board[i], DECK_POS.x, DECK_POS.y);
      this.boardSprites.push(sp);
      const idx = i;
      this.sched.after(0.1 + (i - oldBoard) * 0.24, () => {
        sp.moveTo(BOARD_X(idx), BOARD_Y, 0.3, 0, 16);
        sp.flip(0.24);
        sfx.cardDeal();
      });
    }

    // Ses cartes se retournent à l'abattage.
    if (s.hisHole && !(old && old.handNo === s.handNo && old.hisHole)) {
      s.hisHole.forEach((c, i) => {
        const sp = this.hisSprites[i];
        if (sp) {
          sp.card = c;
          if (!sp.faceUp) sp.flip(i * 0.12);
        }
      });
      sfx.cardFlip();
    }

    // Jetons qui tombent.
    if (old && old.handNo === s.handNo) {
      if (s.yourBet > old.yourBet || s.hisBet > old.hisBet) sfx.chipPut();
      if (s.toAct === 'you' && old.toAct !== 'you') sfx.click();
    }

    // Économie : je débite ce que J'engage, au fil de l'eau.
    if (s.handNo > 0) {
      const committedNow = s.bb * DUEL_STACK_BB - s.yourStack;
      if (committedNow > this.committed) {
        spend(committedNow - this.committed);
        this.committed = committedNow;
      }
    }

    // Règlement de la main (une seule fois).
    if (s.result && !this.settledHand) {
      this.settledHand = true;
      settle('holdem', this.committed, s.result.returned);
      if (s.result.win) {
        banner(s.result.label, { big: s.result.net >= s.bb * 10, color: PAL.yellow, sub: '+' + fmtChips(s.result.net) });
        sfx.win(s.result.net >= s.bb * 10 ? 3 : 2);
        fx.bigWin(240, BOARD_Y + 16, s.result.net >= s.bb * 10 ? 3 : 2);
        payoutFlight(240, BOARD_Y + 16, s.result.returned);
        unlock('holdem-pot');
        if (s.result.allin) unlock('holdem-allin');
      } else if (s.result.net === 0) {
        sfx.push();
        payoutFlight(240, BOARD_Y + 16, s.result.returned);
      } else {
        sfx.lose();
      }
      this.committed = 0;
    }

    this.snap = s;
  }

  // -------------------------------------------------------------- entrées

  private act(a: DuelAction): void {
    if (this.isHost) this.onAction(0, a);
    else duel.net?.send({ t: 'act', a });
  }

  private clickAgain(): void {
    if (this.isHost) {
      this.againMe = true;
      if (this.againHim) this.startHand();
      else if (this.snap) this.applySnap({ ...this.snap, msg: 'EN ATTENTE DE ' + this.hisName + '…' });
    } else {
      this.againMe = true;
      duel.net?.send({ t: 'again', chips: profile.chips });
      if (this.snap) this.applySnap({ ...this.snap, msg: 'EN ATTENTE DE ' + this.hisName + '…' });
    }
  }

  private buttons(): Button[] {
    const s = this.snap;
    const btns: Button[] = [];
    if (!s) return btns;
    const quit: Button = { x: 24, y: 234, w: 90, h: 24, label: 'QUITTER', accent: PAL.red, onClick: () => go('lobby') };

    if (s.phase === 'lobby') {
      if (this.isHost) {
        btns.push({ x: 130, y: 228, w: 26, h: 30, label: '-', enabled: this.bbIdx > 0, onClick: () => this.changeBB(-1) });
        btns.push({
          x: 238,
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
          label: 'JOUER',
          hotkey: 'ESPACE',
          primary: true,
          enabled: profile.chips >= this.bb * DUEL_STACK_BB && this.guestChips >= this.bb * DUEL_STACK_BB,
          onClick: () => this.startHand(),
        });
      }
      btns.push(quit);
      return btns;
    }

    if (s.phase === 'acting' && s.toAct === 'you') {
      const toCall = Math.max(0, s.hisBet - s.yourBet);
      const callAll = toCall >= s.yourStack;
      const size = r5(Math.max(s.bb, (s.pot + s.yourBet + s.hisBet) * 0.66));
      btns.push({ x: 24, y: 228, w: 100, h: 30, label: 'SE COUCHER', hotkey: 'C', accent: PAL.red, onClick: () => this.act('fold') });
      btns.push({
        x: 136,
        y: 228,
        w: 104,
        h: 30,
        label: toCall === 0 ? 'PASSER' : callAll ? 'SUIVRE TAPIS' : 'SUIVRE ' + fmtChips(toCall),
        hotkey: 'S',
        accent: PAL.cyan,
        onClick: () => this.act(toCall === 0 ? 'check' : 'call'),
      });
      btns.push({
        x: 252,
        y: 228,
        w: 104,
        h: 30,
        label: (toCall === 0 ? 'MISER ' : 'RELANCER ') + fmtChips(Math.min(size + toCall, s.yourStack)),
        hotkey: 'R',
        accent: PAL.orange,
        enabled: s.canRaise,
        visible: !callAll,
        onClick: () => this.act('raise'),
      });
      btns.push({
        x: 368,
        y: 228,
        w: 100,
        h: 30,
        label: 'TAPIS ' + fmtChips(s.yourStack),
        hotkey: 'T',
        accent: PAL.violet,
        enabled: s.yourStack > 0,
        onClick: () => this.act('allin'),
      });
      return btns;
    }

    if (s.phase === 'end') {
      btns.push({
        x: 354,
        y: 224,
        w: 112,
        h: 38,
        label: s.againHim ? 'REJOUER (IL EST PRÊT)' : 'REJOUER',
        hotkey: 'ESPACE',
        primary: true,
        enabled: !this.againMe && profile.chips >= s.bb * DUEL_STACK_BB,
        onClick: () => this.clickAgain(),
      });
      btns.push(quit);
      return btns;
    }

    return btns;
  }

  down(x: number, y: number): void {
    clickButtons(this.buttons(), x, y);
  }

  key(code: string): boolean {
    const s = this.snap;
    if (!s) return false;
    if (code === 'Space') {
      if (s.phase === 'lobby' && this.isHost) this.startHand();
      else if (s.phase === 'end' && !this.againMe) this.clickAgain();
      return true;
    }
    if (s.phase === 'acting' && s.toAct === 'you') {
      const toCall = Math.max(0, s.hisBet - s.yourBet);
      if (code === 'KeyC') {
        this.act('fold');
        return true;
      }
      if (code === 'KeyS') {
        this.act(toCall === 0 ? 'check' : 'call');
        return true;
      }
      if (code === 'KeyR' && s.canRaise) {
        this.act('raise');
        return true;
      }
      if (code === 'KeyT') {
        this.act('allin');
        return true;
      }
    }
    return false;
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.t += dt;
    this.sched.update(dt);
    for (const sp of this.mySprites) sp.update(dt);
    for (const sp of this.hisSprites) sp.update(dt);
    for (const sp of this.boardSprites) sp.update(dt);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const s = this.snap;
    ctx.fillStyle = felts().felt;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.globalAlpha = 0.14;
    for (let r = 150; r > 0; r -= 50) pixelCircle(ctx, 240, 100, r, felts().light);
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(0, 13, SCREEN.width, 5);
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(0, 13, SCREEN.width, 1);
    drawText(ctx, 'DUEL EN LIGNE · ' + this.myName + ' CONTRE ' + this.hisName, 240, 64, felts().lamp, { align: 'center' });

    if (!s) return;

    // Emplacements du tableau + cartes.
    for (let i = 0; i < 5; i++) {
      if (i >= s.board.length) cutRectOutline(ctx, BOARD_X(i), BOARD_Y, CARD_W, CARD_H, felts().lamp);
    }
    for (const sp of this.boardSprites) sp.draw(ctx);

    const potTotalView = s.pot + s.yourBet + s.hisBet;
    if (potTotalView > 0 && s.phase !== 'lobby') {
      drawTextScaled(ctx, 'POT ' + fmtChips(potTotalView), 240, 76, PAL.gold, 1.3, { outline: felts().dark });
    }
    if (s.hisBet > 0) {
      drawChipStack(ctx, 310, 34, s.hisBet);
      drawText(ctx, fmtChips(s.hisBet), 310, 42, PAL.gold, { align: 'center', outline: felts().dark });
    }
    if (s.yourBet > 0) {
      drawChipStack(ctx, 310, 152, s.yourBet);
      drawText(ctx, fmtChips(s.yourBet), 310, 160, PAL.gold, { align: 'center', outline: felts().dark });
    }

    for (const sp of this.hisSprites) sp.draw(ctx);
    for (const sp of this.mySprites) sp.draw(ctx);

    if (s.handNo > 0) {
      const dealerY = s.dealerYou ? MY_Y + 18 : HIS_POS.y + 12;
      pixelCircle(ctx, 186, dealerY, 6, PAL.cream);
      drawText(ctx, 'D', 186, dealerY - 2, PAL.ink, { align: 'center' });

      drawText(ctx, this.hisName, 80, 34, PAL.cream, { align: 'center', outline: felts().dark });
      drawText(ctx, 'TAPIS ' + fmtChips(s.hisStack), 80, 44, PAL.gold, { align: 'center', outline: felts().dark });
      drawText(ctx, this.myName, 80, 150, PAL.cream, { align: 'center', outline: felts().dark });
      drawText(ctx, 'TAPIS ' + fmtChips(s.yourStack), 80, 160, PAL.gold, { align: 'center', outline: felts().dark });
      drawText(ctx, STREET_NAMES[s.street], 130, 86, felts().lamp, { align: 'center' });
    }

    // Qui parle : trois points qui respirent côté adverse.
    if (s.phase === 'acting' && s.toAct === 'him') {
      const dots = '·'.repeat(1 + (Math.floor(this.t * 3) % 3));
      drawText(ctx, dots, HIS_POS.x + 26, HIS_POS.y - 8, PAL.cream, { align: 'center' });
    }

    if (s.msg) drawPlaque(ctx, 240, 124, s.msg, { color: s.result ? (s.result.win ? PAL.green : s.result.net === 0 ? PAL.grayLight : PAL.red) : PAL.creamShade });

    drawDock(ctx);
    if (s.phase === 'lobby' && this.isHost) {
      drawText(ctx, 'BLINDE', 197, 223, PAL.gray, { align: 'center' });
      cutRect(ctx, 160, 228, 74, 30, PAL.night0);
      cutRectOutline(ctx, 160, 228, 74, 30, PAL.creamShade);
      drawTextScaled(ctx, fmtChips(this.bb), 197, 243, PAL.gold, 1.4);
      drawText(ctx, 'CAVE ' + fmtChips(this.bb * DUEL_STACK_BB) + ' CHACUN', 290, 236, PAL.gray, { align: 'center' });
    } else if (s.phase === 'lobby') {
      drawText(ctx, 'BLINDE ' + fmtChips(s.bb) + ' · CAVE ' + fmtChips(s.bb * DUEL_STACK_BB), 240, 240, PAL.gray, { align: 'center' });
    } else if (s.phase === 'acting' && s.toAct === 'him') {
      drawText(ctx, this.hisName + ' RÉFLÉCHIT…', 240, 240, PAL.gray, { align: 'center' });
    }
    for (const b of this.buttons()) drawButton(ctx, b);
  }
}

export const duelHoldemScene = new DuelHoldemScene();
