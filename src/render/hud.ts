// Barre du haut, commune à toutes les scènes : retour, titre, niveau + XP,
// pastille de jetons (cible des jetons qui volent), son.

import { SCREEN } from '../config';
import { PAL } from '../palette';
import { pointer } from '../input';
import { profile } from '../save';
import { level, levelProgress, winStreak, vipActive } from '../economy';
import { settings, saveSettings } from '../settings';
import { synth } from '../audio/synth';
import { sfx } from '../audio/sfx';
import { fx } from './fx';
import { drawText, drawTextScaled, textWidth } from './font';
import { inRect, cutRect, cutRectOutline } from './ui';
import { requestHand } from './cursor';
import { Roller, fmtChips, easeOutBack, clamp } from '../util';
import { go, type SceneName } from '../nav';

export const HUD_H = 13;
/** Où atterrissent les jetons de gain qui volent vers le compteur. */
export const CHIP_TARGET = { x: 420, y: 7 };

class Hud {
  private roller = new Roller(profile.chips);
  private lastChips = profile.chips;
  private flashT = 0;
  private bumpT = 0;
  private gainAcc = 0;
  private gainAccT = 0;
  private lastStreak = 0;
  private streakPopT = 0;
  private fizzleT = 0;
  private fizzleN = 0;
  showBack = true;
  title = '';
  /** Où ramène le bouton ← (l'annexe pour ses jeux, la salle sinon). */
  backTo: SceneName = 'lobby';

  /** Petit pop du compteur (arrivée d'un jeton volant). */
  bump(): void {
    this.bumpT = 0.22;
    this.flashT = Math.max(this.flashT, 0.3);
  }

  update(dt: number): void {
    this.roller.set(profile.chips);
    const d = profile.chips - this.lastChips;
    if (d > 0) {
      this.flashT = 0.8;
      this.gainAcc += d;
      this.gainAccT = 0.4;
    }
    this.lastChips = profile.chips;
    // Les gains rapprochés s'additionnent en un seul « +X ».
    if (this.gainAccT > 0) {
      this.gainAccT -= dt;
      if (this.gainAccT <= 0 && this.gainAcc > 0) {
        fx.floatText(CHIP_TARGET.x, 24, '+' + fmtChips(this.gainAcc), PAL.yellow, { rise: 10 });
        this.gainAcc = 0;
      }
    }
    this.flashT = Math.max(0, this.flashT - dt);
    this.bumpT = Math.max(0, this.bumpT - dt);
    this.streakPopT = Math.max(0, this.streakPopT - dt);
    this.fizzleT = Math.max(0, this.fizzleT - dt);
    if (winStreak() !== this.lastStreak) {
      if (winStreak() > this.lastStreak) this.streakPopT = 0.4;
      else if (this.lastStreak >= 2) {
        // La flamme s'éteint : pschitt, volutes, le texte retombe en gris.
        this.fizzleT = 0.9;
        this.fizzleN = this.lastStreak;
        sfx.fizzle();
        fx.smoke(100, 8, 10);
      }
      this.lastStreak = winStreak();
    }
    this.roller.update(dt);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, HUD_H);
    ctx.fillStyle = PAL.night3;
    ctx.fillRect(0, HUD_H - 1, SCREEN.width, 1);

    // Liseré d'XP tout en haut.
    ctx.fillStyle = PAL.goldDark;
    ctx.fillRect(0, 0, SCREEN.width, 1);
    ctx.fillStyle = PAL.gold;
    ctx.fillRect(0, 0, Math.round(SCREEN.width * levelProgress()), 1);

    if (this.showBack) {
      const hov = inRect(pointer.x, pointer.y, 0, 0, 48, HUD_H);
      if (hov) requestHand();
      drawText(ctx, this.backTo === 'annexe' ? '← ANNEXE' : '← SALLE', 5, 4, hov ? PAL.gold : PAL.grayLight);
    }
    if (this.title) drawText(ctx, this.title, 240, 4, PAL.creamShade, { align: 'center' });

    // Série de victoires en cours, tous jeux confondus.
    if (winStreak() >= 2) {
      const pop = 1 + 0.5 * easeOutBack(clamp(this.streakPopT / 0.4, 0, 1));
      const hot = winStreak() >= 5;
      drawTextScaled(ctx, '★ SÉRIE ×' + winStreak(), 76, 6, hot ? PAL.red : PAL.orange, pop);
    } else if (this.fizzleT > 0) {
      // La série vient de casser : le texte grisé retombe en crachotant.
      const k = 1 - this.fizzleT / 0.9;
      if (Math.floor(this.fizzleT * 20) % 3 !== 0) {
        drawText(ctx, '★ SÉRIE ×' + this.fizzleN, 76, 6 + Math.round(k * 5), PAL.gray);
      }
    }

    // Niveau + barre d'XP (elle s'excite tout près du niveau suivant).
    const lvlStr = 'NIV ' + level();
    const lvlX = 300;
    drawText(ctx, lvlStr, lvlX, 4, PAL.violet);
    const bw = 24;
    const bx = lvlX + textWidth(lvlStr) + 4;
    if (vipActive()) {
      cutRect(ctx, bx + bw + 6, 2, 20, 9, PAL.violetDark);
      drawText(ctx, 'VIP', bx + bw + 9, 4, PAL.gold);
    }
    const almost = levelProgress() > 0.9 && Math.floor(performance.now() / 180) % 2 === 0;
    ctx.fillStyle = PAL.night2;
    ctx.fillRect(bx, 5, bw, 3);
    ctx.fillStyle = almost ? PAL.pink : PAL.violet;
    ctx.fillRect(bx, 5, Math.round(bw * levelProgress()), 3);

    // Pastille de jetons.
    const chipsStr = '¤ ' + fmtChips(this.roller.value);
    const pw = textWidth(chipsStr) + 12;
    const px = 458 - pw;
    const flash = this.flashT > 0 && Math.floor(this.flashT * 10) % 2 === 0;
    cutRect(ctx, px, 1, pw, HUD_H - 3, PAL.night1);
    cutRectOutline(ctx, px, 1, pw, HUD_H - 3, flash ? PAL.yellow : PAL.goldDark);
    const scale = 1 + 0.25 * easeOutBack(clamp(this.bumpT / 0.22, 0, 1));
    drawTextScaled(ctx, chipsStr, px + (pw >> 1), 6, flash ? PAL.yellow : PAL.gold, scale);

    // Son.
    const sndHov = inRect(pointer.x, pointer.y, 462, 0, 18, HUD_H);
    if (sndHov) requestHand();
    drawText(ctx, settings.muted ? '×' : '♪', 468, 4, settings.muted ? PAL.gray : settings.music ? PAL.cream : PAL.gray);
  }

  /** Renvoie true si le clic a été consommé par la barre. */
  click(x: number, y: number): boolean {
    if (y >= HUD_H) return false;
    if (this.showBack && inRect(x, y, 0, 0, 48, HUD_H)) {
      sfx.click();
      go(this.backTo);
      return true;
    }
    if (inRect(x, y, 462, 0, 18, HUD_H)) {
      // Cycle : tout → sans musique → muet.
      if (!settings.muted && settings.music) settings.music = false;
      else if (!settings.muted) settings.muted = true;
      else {
        settings.muted = false;
        settings.music = true;
      }
      saveSettings();
      synth.applyVolume();
      sfx.click();
      return true;
    }
    return true; // la barre absorbe les clics même à vide
  }
}

export const hud = new Hud();
