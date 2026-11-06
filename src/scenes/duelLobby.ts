// Salon du duel hold'em en ligne : un pseudo, puis un code de session. L'un crée
// le salon et dicte son code, l'autre le tape. Dès que les deux sont là, la table
// s'ouvre des deux côtés. (UI reprise du salon d'Overcue.)

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { settings, saveSettings } from '../settings';
import { createRoom, joinRoom, type Net, type NetError } from '../net/relay';
import { adoptNet } from '../net/session';
import { go } from '../nav';
import { sfx } from '../audio/sfx';
import { drawText, drawTextScaled } from '../render/font';
import { panel, drawButton, clickButtons, cutRectOutline, type Button } from '../render/ui';
import { stepWindow, openRect, contentAlpha } from '../render/windowFx';
import type { Scene } from './scene';

const FRAME = { x: 110, y: 46, w: 260, h: 178 };
const NAME_MAX = 12;
const CODE_LEN = 4;

type Step = 'name' | 'code' | 'wait' | 'error';

class DuelLobbyScene implements Scene {
  title = 'DUEL EN LIGNE';

  private step: Step = 'name';
  private name = '';
  private code = '';
  private net: Net | null = null;
  private error: NetError | null = null;
  private busy = false;
  private openT = 0;
  private closing = false;
  private t = 0;
  private started = false;

  enter(): void {
    this.step = 'name';
    this.name = settings.pseudo;
    this.code = '';
    this.net = null;
    this.error = null;
    this.busy = false;
    this.openT = 0;
    this.closing = false;
    this.started = false;
  }

  exit(): void {
    // Si la table ne s'est pas ouverte, la connexion ne sert plus à rien.
    if (!this.started) this.net?.close();
  }

  private close(): void {
    this.closing = true;
  }

  update(dt: number): void {
    this.t += dt;
    this.openT = stepWindow(this.openT, this.closing ? 0 : 1, dt);
    if (this.closing && this.openT <= 0) go('holdem');
  }

  // -------------------------------------------------------------- saisie

  keyChar(ch: string): void {
    if (this.busy) return;
    const field = this.step === 'code' ? 'code' : 'name';
    const max = field === 'code' ? CODE_LEN : NAME_MAX;
    const up = ch.toUpperCase();
    const ok = field === 'code' ? /[A-Z0-9]/.test(up) : /[A-Z0-9 ]/.test(up);
    if (ok && this[field].length < max) this[field] += up;
  }

  key(code: string): boolean {
    if (code === 'Escape') {
      this.close();
      return true;
    }
    if (this.busy) return false;
    if (code === 'Backspace') {
      const field = this.step === 'code' ? 'code' : 'name';
      this[field] = this[field].slice(0, -1);
      return true;
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      if (this.step === 'code') this.join();
      else if (this.step === 'name') this.create();
      return true;
    }
    return false;
  }

  private who(): string {
    return this.name.trim() || 'JOUEUR';
  }

  private savePseudo(): void {
    settings.pseudo = this.name.trim();
    saveSettings();
  }

  private fail(why: NetError): void {
    this.error = why;
    this.step = 'error';
    this.busy = false;
    sfx.deny();
  }

  /** La table s'ouvre : la session adopte la connexion, puis changement de scène. */
  private start(net: Net, hisName: string): void {
    this.started = true;
    adoptNet(net, this.who(), hisName);
    go('duelHoldem');
  }

  private create(): void {
    if (this.busy) return;
    this.busy = true;
    this.savePseudo();
    sfx.click();
    createRoom(this.who()).then(
      (net) => {
        this.net = net;
        this.busy = false;
        this.step = 'wait';
        net.onPeer((peer) => this.start(net, peer));
        net.onGone(() => this.fail('offline'));
      },
      (why: NetError) => this.fail(why),
    );
  }

  private join(): void {
    if (this.busy || this.code.length < CODE_LEN) return;
    this.busy = true;
    this.savePseudo();
    sfx.click();
    joinRoom(this.who(), this.code).then(
      (net) => {
        this.net = net;
        this.busy = false;
        this.start(net, net.peer ?? 'HÔTE');
      },
      (why: NetError) => this.fail(why),
    );
  }

  // -------------------------------------------------------------- boutons

  private buttons(): Button[] {
    const y = FRAME.y + FRAME.h - 26;
    const back: Button = { x: FRAME.x + 184, y, w: 64, h: 17, label: 'RETOUR', onClick: () => this.close() };
    if (this.step === 'name') {
      return [
        { x: FRAME.x + 12, y, w: 80, h: 17, label: 'CRÉER', primary: true, enabled: !this.busy, onClick: () => this.create() },
        { x: FRAME.x + 96, y, w: 84, h: 17, label: 'REJOINDRE', accent: PAL.cyan, enabled: !this.busy, onClick: () => (this.step = 'code') },
        back,
      ];
    }
    if (this.step === 'code') {
      return [
        {
          x: FRAME.x + 12,
          y,
          w: 120,
          h: 17,
          label: 'REJOINDRE',
          primary: true,
          enabled: !this.busy && this.code.length === CODE_LEN,
          onClick: () => this.join(),
        },
        back,
      ];
    }
    if (this.step === 'error') {
      return [
        {
          x: FRAME.x + 12,
          y,
          w: 120,
          h: 17,
          label: 'RÉESSAYER',
          accent: PAL.cyan,
          onClick: () => {
            this.step = 'name';
            this.error = null;
          },
        },
        back,
      ];
    }
    return [back];
  }

  down(x: number, y: number): void {
    clickButtons(this.buttons(), x, y);
  }

  // -------------------------------------------------------------- dessin

  /** Champ de saisie : le texte, et un curseur qui clignote. */
  private field(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, value: string, active: boolean): void {
    cutRectOutline(ctx, x, y, w, 16, active ? PAL.cyan : PAL.night3);
    drawText(ctx, value, x + 6, y + 5, PAL.cream);
    if (active && Math.sin(this.t * 6) > 0) {
      ctx.fillStyle = PAL.cream;
      ctx.fillRect(x + 7 + value.length * 4, y + 4, 3, 7, );
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // Fond : la table de hold'em vide, assombrie.
    ctx.fillStyle = PAL.felt;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.globalAlpha = 0.6 * this.openT + 0.2;
    ctx.fillStyle = PAL.black;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.globalAlpha = 1;

    const box = openRect(FRAME, this.openT);
    panel(ctx, box.x, box.y, box.w, box.h, { border: PAL.violet });
    const alpha = contentAlpha(this.openT);
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;

    drawTextScaled(ctx, 'DUEL EN LIGNE', 240, FRAME.y + 14, PAL.violet, 2);
    const cx = 240;

    if (this.step === 'name' || this.step === 'code') {
      drawText(ctx, 'TON PSEUDO', FRAME.x + 12, FRAME.y + 36, PAL.gray);
      this.field(ctx, FRAME.x + 12, FRAME.y + 46, FRAME.w - 24, this.name, this.step === 'name');
    }

    if (this.step === 'name') {
      drawText(ctx, 'CRÉE UN SALON ET DICTE SON CODE,', cx, FRAME.y + 78, PAL.grayLight, { align: 'center' });
      drawText(ctx, "OU ENTRE CELUI QU'ON T'A DONNÉ.", cx, FRAME.y + 88, PAL.grayLight, { align: 'center' });
      drawText(ctx, "CHACUN JOUE SES PROPRES JETONS.", cx, FRAME.y + 104, PAL.gray, { align: 'center' });
    }

    if (this.step === 'code') {
      drawText(ctx, 'CODE DU SALON', FRAME.x + 12, FRAME.y + 72, PAL.gray);
      // Quatre cases : on voit tout de suite combien il en manque.
      for (let i = 0; i < CODE_LEN; i++) {
        const x = cx - CODE_LEN * 13 + i * 26;
        const on = i < this.code.length;
        cutRectOutline(ctx, x, FRAME.y + 84, 22, 26, on ? PAL.cyan : PAL.night3);
        if (on) drawTextScaled(ctx, this.code[i], x + 11, FRAME.y + 97, PAL.cream, 2);
      }
    }

    if (this.step === 'wait') {
      const code = this.net?.code ?? '';
      drawText(ctx, 'DICTE CE CODE À TON ADVERSAIRE', cx, FRAME.y + 44, PAL.grayLight, { align: 'center' });
      drawTextScaled(ctx, code, cx, FRAME.y + 74, PAL.cyan, 4, { shadow: PAL.black });
      const dots = Math.floor(this.t * 2) % 4;
      drawText(ctx, 'EN ATTENTE' + '.'.repeat(dots), cx, FRAME.y + 110, PAL.gray, { align: 'center' });
    }

    if (this.step === 'error') {
      const why =
        this.error === 'unknown'
          ? 'SALON INTROUVABLE'
          : this.error === 'full'
            ? 'SALON COMPLET'
            : this.error === 'expired'
              ? 'SALON EXPIRÉ'
              : 'RELAIS INJOIGNABLE';
      drawTextScaled(ctx, why, cx, FRAME.y + 64, PAL.red, 2);
      drawText(ctx, "VÉRIFIE LE CODE, OU L'ADRESSE DU RELAIS.", cx, FRAME.y + 86, PAL.gray, { align: 'center' });
    }

    if (this.busy) drawText(ctx, 'CONNEXION…', cx, FRAME.y + 124, PAL.cyan, { align: 'center' });
    drawText(ctx, 'ENTRÉE POUR VALIDER', FRAME.x + 12, FRAME.y + FRAME.h - 40, PAL.night3);
    for (const b of this.buttons()) drawButton(ctx, b);
    ctx.globalAlpha = 1;
  }
}

export const duelLobbyScene = new DuelLobbyScene();
