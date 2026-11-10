// La salle : enseigne néon, tableaux jackpot et missions, cinq bornes,
// portefeuille, bonus quotidien, et la fenêtre stats / succès / options
// (langage d'interface repris d'Overcue : fenêtre qui pousse, onglets soulignés,
// lignes entièrement cliquables, interrupteurs qui glissent).

import { SCREEN, DAILY_BASE, DAILY_STEP, DAILY_MAX, BAILOUT_AMOUNT, BAILOUT_THRESHOLD } from '../config';
import { PAL } from '../palette';
import { profile, save, todayKey, resetProfile, type GameId } from '../save';
import { grant, level, levelProgress, levelTitle, xpForLevel, vipActive } from '../economy';
import { settings, saveSettings } from '../settings';
import { synth } from '../audio/synth';
import { ensureMissions } from '../game/missions';
import { go, type SceneName } from '../nav';
import { pointer } from '../input';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { toast } from '../render/toast';
import { drawText, drawTextScaled, textWidth } from '../render/font';
import { createOffscreen } from '../render/screen';
import {
  panel,
  drawButton,
  clickButtons,
  inRect,
  pixelCircle,
  cutRect,
  cutRectOutline,
  drawSwitch,
  drawSlider,
  type Button,
} from '../render/ui';
import { requestHand } from '../render/cursor';
import { drawCard } from '../render/cards';
import { drawChip } from '../render/ui';
import { unlock, ACH_DEFS, achCount } from '../achievements';
import { stepWindow, openRect, contentAlpha } from '../render/windowFx';
import { fmtChips, easeOutBack, easeOutCubic, clamp, Roller } from '../util';
import type { Scene } from './scene';

interface Cabinet {
  id: SceneName;
  game: GameId;
  name: string;
  tag: string;
  x: number;
}

const CABINETS: Cabinet[] = [
  { id: 'blackjack', game: 'bj', name: 'BLACKJACK', tag: 'BATTRE LE CROUPIER', x: 7 },
  { id: 'roulette', game: 'roulette', name: 'ROULETTE', tag: 'RIEN NE VA PLUS', x: 102 },
  { id: 'holdem', game: 'holdem', name: 'POKER', tag: "TEXAS HOLD'EM", x: 197 },
  { id: 'poker', game: 'poker', name: 'VIDÉO POKER', tag: 'VALETS OU MIEUX', x: 292 },
  { id: 'slots', game: 'slots', name: 'MACHINE', tag: '7 · 7 · 7', x: 387 },
];

const CAB_Y = 86;
const CAB_W = 88;
const CAB_H = 96;
const TITLE = 'LE GRAND BLUFF';

/** Les deux portes du fond : l'annexe foraine et le duel en ligne. */
const DOOR_ANNEXE = { x: 14, y: 186, w: 142, h: 34 };
const DOOR_DUEL = { x: 324, y: 186, w: 142, h: 34 };

/** Fenêtre de l'overlay et ses onglets. */
const OV = { x: 40, y: 14, w: 400, h: 244 };
const TAB = { y: OV.y + 22, w: 86, h: 17, gap: 2 };
const ROW = OV.y + 64;
const STEP = 20;
const ROW_X = OV.x + 8;
const ROW_W = OV.w - 16;
const LABEL_X = OV.x + 16;
const SLIDER = { x: OV.x + OV.w - 118, w: 72 };
const VIEW = { x: OV.x + 10, y: OV.y + 60, w: OV.w - 26, h: 150 };
const ACH_ROW_H = 26;

type Tab = 'stats' | 'succes' | 'options';
const TABS: { id: Tab; label: string }[] = [
  { id: 'stats', label: 'STATS' },
  { id: 'succes', label: 'SUCCÈS' },
  { id: 'options', label: 'OPTIONS' },
];

function yesterdayKey(): string {
  const d = new Date(Date.now() - 86400e3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dailyAvailable(): boolean {
  return profile.daily.last !== todayKey();
}

function dailyAmount(): number {
  const streak = profile.daily.last === yesterdayKey() ? profile.daily.streak + 1 : 1;
  return Math.min(DAILY_MAX, DAILY_BASE + (streak - 1) * DAILY_STEP);
}

/** Tapis de casino : motif de losanges, construit une fois par variante. */
let carpet: HTMLCanvasElement | null = null;
let carpetVip = false;
function buildCarpet(vip: boolean): HTMLCanvasElement {
  const { canvas, ctx } = createOffscreen(SCREEN.width, 200);
  ctx.fillStyle = PAL.night1;
  ctx.fillRect(0, 0, SCREEN.width, 200);
  for (let y = 0; y < 200; y += 2) {
    for (let x = 0; x < SCREEN.width; x += 2) {
      const u = x + y;
      const v = x - y + 400;
      if (u % 28 < 2 && v % 28 < 2) {
        ctx.fillStyle = vip ? PAL.violetDark : PAL.redDark;
        ctx.fillRect(x, y, 2, 2);
      } else if (u % 14 < 1 && v % 14 < 1) {
        ctx.fillStyle = vip ? PAL.vfelt : PAL.night2;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  return canvas;
}

class LobbyScene implements Scene {
  title = '';
  private t = 0;
  private buttons: Button[] = [];
  private jackpotRoll = new Roller(profile.jackpot);

  // Fenêtre overlay.
  private tab: Tab = 'stats';
  private open = false;
  private openT = 0;
  private closing = false;
  private tabT = 1;
  private underline = 0;
  /** Interrupteurs animés : musique, effets, secousses, mode rapide, abusées. */
  private knobs = [0, 0, 0, 0, 0];
  private grabbing = false;
  private confirm = false;
  private scroll = 0;
  private dragY: number | null = null;

  enter(): void {
    this.t = 0;
    this.open = false;
    this.openT = 0;
    this.closing = false;
    this.confirm = false;
    ensureMissions();
    this.rebuild();
  }

  private rebuild(): void {
    this.buttons = [];
    const avail = dailyAvailable();
    this.buttons.push({
      x: 16,
      y: 228,
      w: 140,
      h: 32,
      label: avail ? `BONUS +${dailyAmount()}` : 'BONUS : DEMAIN',
      primary: avail,
      enabled: avail,
      onClick: () => this.claimDaily(),
    });
    this.buttons.push({ x: 164, y: 228, w: 146, h: 32, label: 'STATS · SUCCÈS', onClick: () => this.openOverlay('stats') });
    this.buttons.push({ x: 318, y: 228, w: 146, h: 32, label: 'OPTIONS', onClick: () => this.openOverlay('options') });
  }

  private openOverlay(tab: Tab): void {
    this.tab = tab;
    this.open = true;
    this.closing = false;
    this.confirm = false;
    this.scroll = 0;
    this.underline = TABS.findIndex((x) => x.id === tab);
  }

  private closeOverlay(): void {
    this.closing = true;
  }

  private pick(tab: Tab): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.tabT = 0;
    this.scroll = 0;
    sfx.click();
  }

  private claimDaily(): void {
    if (!dailyAvailable()) return;
    const amount = dailyAmount();
    profile.daily.streak = profile.daily.last === yesterdayKey() ? profile.daily.streak + 1 : 1;
    profile.daily.last = todayKey();
    grant(amount);
    save();
    sfx.bonus();
    fx.coinRain(26);
    fx.floatText(86, 220, `+${amount}`, PAL.yellow, { scale: 2 });
    if (profile.daily.streak > 1) toast(`SÉRIE : ${profile.daily.streak} JOURS`, 'REVENEZ DEMAIN POUR PLUS');
    this.rebuild();
  }

  private bailout(): void {
    grant(BAILOUT_AMOUNT);
    profile.bailouts += 1;
    save();
    unlock('broke');
    sfx.bonus();
    fx.coinBurst(240, 205, 10);
    toast('LE PATRON VOUS DÉPANNE', `+${BAILOUT_AMOUNT} JETONS (${profile.bailouts}× DÉJÀ…)`);
  }

  update(dt: number): void {
    this.t += dt;
    this.jackpotRoll.set(profile.jackpot);
    this.jackpotRoll.update(dt);
    this.openT = stepWindow(this.openT, this.open && !this.closing ? 1 : 0, dt);
    if (this.closing && this.openT <= 0) {
      this.open = false;
      this.closing = false;
    }
    this.tabT = Math.min(1, this.tabT + dt * 6);
    const target = TABS.findIndex((x) => x.id === this.tab);
    this.underline += (target - this.underline) * Math.min(1, dt * 16);
    // Les interrupteurs rattrapent leur état : c'est ce glissement qu'on vient chercher.
    const states = [settings.music, !settings.muted, settings.shake, settings.fast, settings.juice];
    states.forEach((on, i) => {
      this.knobs[i] += ((on ? 1 : 0) - this.knobs[i]) * Math.min(1, dt * 18);
    });
  }

  // -------------------------------------------------------------- entrées

  private setVolume(v: number): void {
    const next = Math.round(clamp(v, 0, 1) * 20) / 20;
    if (next === settings.volume && !settings.muted) return;
    settings.volume = next;
    settings.muted = false;
    saveSettings();
    synth.applyVolume();
  }

  private onSlider(x: number, y: number): boolean {
    return this.tab === 'options' && !this.confirm && x >= SLIDER.x - 4 && x <= SLIDER.x + SLIDER.w + 4 && y >= ROW - 2 && y < ROW + 15;
  }

  private rowY(i: number): number {
    return ROW + i * STEP;
  }

  private toggles(): { label: string; get: () => boolean; set: (v: boolean) => void }[] {
    return [
      { label: 'MUSIQUE', get: () => settings.music, set: (v) => (settings.music = v) },
      {
        label: 'EFFETS SONORES',
        get: () => !settings.muted,
        set: (v) => {
          settings.muted = !v;
          synth.applyVolume();
        },
      },
      { label: "SECOUSSES D'ÉCRAN", get: () => settings.shake, set: (v) => (settings.shake = v) },
      { label: 'MODE RAPIDE', get: () => settings.fast, set: (v) => (settings.fast = v) },
      { label: 'ANIMATIONS ABUSÉES', get: () => settings.juice, set: (v) => (settings.juice = v) },
    ];
  }

  private overlayButtons(): Button[] {
    if (this.confirm) {
      return [
        {
          x: 182,
          y: 148,
          w: 54,
          h: 15,
          label: 'OUI',
          accent: PAL.red,
          onClick: () => {
            resetProfile();
            location.reload();
          },
        },
        { x: 244, y: 148, w: 54, h: 15, label: 'NON', onClick: () => (this.confirm = false) },
      ];
    }
    const list: Button[] = [];
    if (this.tab === 'options') {
      list.push(
        { x: SLIDER.x - 26, y: ROW, w: 18, h: 15, label: '-', enabled: settings.volume > 0, onClick: () => this.setVolume(settings.volume - 0.1) },
        { x: SLIDER.x + SLIDER.w + 8, y: ROW, w: 18, h: 15, label: '+', enabled: settings.volume < 1, onClick: () => this.setVolume(settings.volume + 0.1) },
        { x: OV.x + OV.w - 92, y: this.rowY(6), w: 78, h: 15, label: 'EFFACER', accent: PAL.red, onClick: () => (this.confirm = true) },
      );
    }
    list.push({ x: 240 - 50, y: OV.y + OV.h - 23, w: 100, h: 17, label: 'RETOUR', accent: PAL.gold, onClick: () => this.closeOverlay() });
    return list;
  }

  down(x: number, y: number): void {
    if (this.open) {
      if (this.openT < 1) return;
      if (clickButtons(this.overlayButtons(), x, y)) return;
      if (this.confirm) return;
      // Onglets.
      const total = TABS.length * TAB.w + (TABS.length - 1) * TAB.gap;
      const x0 = OV.x + Math.round((OV.w - total) / 2);
      for (let i = 0; i < TABS.length; i++) {
        if (inRect(x, y, x0 + i * (TAB.w + TAB.gap), TAB.y, TAB.w, TAB.h)) {
          this.pick(TABS[i].id);
          return;
        }
      }
      if (this.onSlider(x, y)) {
        this.grabbing = true;
        this.setVolume((x - SLIDER.x) / SLIDER.w);
        return;
      }
      if (this.tab === 'options') {
        // Toute la ligne d'un interrupteur est cliquable.
        const tg = this.toggles();
        for (let i = 0; i < tg.length; i++) {
          if (inRect(x, y, ROW_X, this.rowY(i + 1), ROW_W, 15)) {
            tg[i].set(!tg[i].get());
            saveSettings();
            sfx.click();
            return;
          }
        }
      }
      if (this.tab === 'succes' && inRect(x, y, VIEW.x, VIEW.y, VIEW.w + 16, VIEW.h)) {
        this.dragY = y;
        return;
      }
      if (!inRect(x, y, OV.x, OV.y, OV.w, OV.h)) this.closeOverlay();
      return;
    }

    if (clickButtons(this.buttons, x, y)) return;
    if (profile.chips < BAILOUT_THRESHOLD && inRect(x, y, 180, 192, 120, 28)) {
      sfx.click();
      this.bailout();
      return;
    }
    if (level() >= 8 && inRect(x, y, 192, 67, 96, 12)) {
      this.toggleVip();
      return;
    }
    if (inRect(x, y, DOOR_ANNEXE.x, DOOR_ANNEXE.y, DOOR_ANNEXE.w, DOOR_ANNEXE.h)) {
      sfx.click();
      go('annexe');
      return;
    }
    if (inRect(x, y, DOOR_DUEL.x, DOOR_DUEL.y, DOOR_DUEL.w, DOOR_DUEL.h)) {
      sfx.click();
      go('duelLobby');
      return;
    }
    for (const c of CABINETS) {
      if (inRect(x, y, c.x, CAB_Y - 4, CAB_W, CAB_H + 8)) {
        sfx.click();
        go(c.id);
        return;
      }
    }
  }

  up(): void {
    this.grabbing = false;
    this.dragY = null;
  }

  move(x: number, y: number): void {
    if (this.grabbing) this.setVolume((x - SLIDER.x) / SLIDER.w);
    if (this.dragY !== null) {
      this.scroll = clamp(this.scroll - (y - this.dragY), 0, this.scrollMax());
      this.dragY = y;
    }
  }

  wheel(dy: number): void {
    if (this.open && this.tab === 'succes') {
      this.scroll = clamp(this.scroll + dy * 0.4, 0, this.scrollMax());
    }
  }

  private scrollMax(): number {
    return Math.max(0, ACH_DEFS.length * ACH_ROW_H - VIEW.h);
  }

  debug(arg: string): void {
    if (arg === 'stats' || arg === 'succes' || arg === 'options') {
      this.openOverlay(arg);
      this.openT = 1;
    }
    if (arg === 'vip') {
      settings.vip = true;
      saveSettings();
    }
    if (arg === 'novip') {
      settings.vip = false;
      saveSettings();
    }
  }

  key(code: string): boolean {
    if (this.open) {
      if (code === 'Escape') {
        if (this.confirm) this.confirm = false;
        else this.closeOverlay();
        return true;
      }
      const i = TABS.findIndex((x) => x.id === this.tab);
      if (code === 'ArrowRight') {
        this.pick(TABS[(i + 1) % TABS.length].id);
        return true;
      }
      if (code === 'ArrowLeft') {
        this.pick(TABS[(i + TABS.length - 1) % TABS.length].id);
        return true;
      }
      return false;
    }
    const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code);
    if (idx >= 0) {
      go(CABINETS[idx].id);
      return true;
    }
    if (code === 'Digit6') {
      go('annexe');
      return true;
    }
    if (code === 'Digit7') {
      go('duelLobby');
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------- dessin

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, 82);
    if (!carpet || carpetVip !== vipActive()) {
      carpet = buildCarpet(vipActive());
      carpetVip = vipActive();
    }
    ctx.drawImage(carpet, 0, 82);
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(0, 80, SCREEN.width, 3);
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(0, 80, SCREEN.width, 1);

    this.drawNeon(ctx);
    this.drawBoards(ctx);
    CABINETS.forEach((c, i) => this.drawCabinet(ctx, c, i));
    if (profile.chips < BAILOUT_THRESHOLD) {
      const blink = Math.floor(this.t * 2) % 2 === 0;
      drawButton(ctx, {
        x: 180,
        y: 192,
        w: 120,
        h: 28,
        label: `PRÊT DU PATRON +${BAILOUT_AMOUNT}`,
        accent: blink ? PAL.red : PAL.orange,
        onClick: () => {},
      });
    } else {
      this.drawWallet(ctx);
    }
    this.drawDoor(ctx, DOOR_ANNEXE, "L'ANNEXE →", 'GRATTAGE · COURSES · DÉS', PAL.orange, 6);
    this.drawDoor(ctx, DOOR_DUEL, '♠ DUEL EN LIGNE', "HOLD'EM À DEUX JOUEURS", PAL.cyan, 7);

    for (const b of this.buttons) drawButton(ctx, b);
    drawText(ctx, 'CASINO SANS ARGENT RÉEL · LES JETONS NE VALENT QUE LA GLOIRE', 240, 263, PAL.gray, { align: 'center' });

    if (this.open) this.drawOverlay(ctx);
  }

  private drawNeon(ctx: CanvasRenderingContext2D): void {
    const flick = Math.sin(this.t * 31) * Math.sin(this.t * 7.3);
    const phase = this.t % 9;
    const out = phase > 8.6 && phase < 8.75;
    let x = 240 - Math.round((textWidth(TITLE) * 4) / 2);
    for (let i = 0; i < TITLE.length; i++) {
      const ch = TITLE[i];
      const w = textWidth(ch) * 4;
      const onAt = 0.2 + i * 0.09;
      let col: string;
      if (this.t < onAt) col = PAL.night2;
      else if (this.t < onAt + 0.3) col = Math.floor(this.t * 30) % 2 === 0 ? PAL.pink : PAL.violetDark;
      else col = out ? PAL.violetDark : flick > 0.93 ? PAL.violet : PAL.pink;
      drawTextScaled(ctx, ch, x + (w >> 1) + 1, 39, PAL.violetDark, 4);
      drawTextScaled(ctx, ch, x + (w >> 1), 38, col, 4);
      x += w + 4;
    }
    if (this.t > 1.3) {
      const sub = out ? PAL.night3 : vipActive() ? PAL.gold : PAL.cyan;
      drawText(ctx, vipActive() ? '★ SALLE VIP · MISES ×10 ★' : '★ CASINO · PIXEL ★', 240, 60, sub, { align: 'center' });
      this.drawVipDoor(ctx);
    }
    if (!out && this.t > 1) {
      ctx.globalAlpha = 0.07;
      pixelCircle(ctx, 240, 42, 90, PAL.pink);
      ctx.globalAlpha = 1;
    }
  }

  /** La porte de la salle VIP : un privilège du niveau 8. */
  private drawVipDoor(ctx: CanvasRenderingContext2D): void {
    if (level() < 8) {
      drawText(ctx, 'SALLE VIP · NIVEAU 8', 240, 71, PAL.night3, { align: 'center' });
      return;
    }
    const hover = !this.open && inRect(pointer.x, pointer.y, 192, 67, 96, 12);
    if (hover) requestHand();
    const on = vipActive();
    cutRect(ctx, 192, 67, 96, 12, on ? PAL.violetDark : PAL.night1);
    cutRectOutline(ctx, 192, 67, 96, 12, on ? PAL.gold : hover ? PAL.violet : PAL.night3);
    drawText(ctx, on ? '★ VIP ACTIVE ★' : 'ENTRER EN SALLE VIP', 240, 70, on ? PAL.gold : hover ? PAL.violet : PAL.grayLight, {
      align: 'center',
    });
  }

  private toggleVip(): void {
    settings.vip = !settings.vip;
    saveSettings();
    sfx.achievement();
    if (vipActive()) {
      unlock('vip-entry');
      toast('BIENVENUE EN SALLE VIP', 'MISES ×10 · TAPIS POURPRE');
      fx.confettiBurst(240, 70, 30);
    } else {
      toast('RETOUR EN SALLE CLASSIQUE', '');
    }
  }

  /** Une porte du fond de salle : auvent rayé, enseigne, raccourci clavier. */
  private drawDoor(
    ctx: CanvasRenderingContext2D,
    r: { x: number; y: number; w: number; h: number },
    label: string,
    sub: string,
    accent: string,
    hotkey: number,
  ): void {
    const k = easeOutCubic(clamp((this.t - 0.9) / 0.4, 0, 1));
    if (k <= 0.01) return;
    const hover = !this.open && inRect(pointer.x, pointer.y, r.x, r.y, r.w, r.h);
    if (hover) requestHand();
    ctx.globalAlpha = k;
    cutRect(ctx, r.x + 1, r.y + 2, r.w, r.h, PAL.black);
    cutRect(ctx, r.x, r.y, r.w, r.h, PAL.night1);
    for (let c = 0; c < r.w - 4; c += 10) {
      ctx.fillStyle = (c / 10) % 2 === 0 ? accent : PAL.cream;
      ctx.fillRect(r.x + 2 + c, r.y + 2, Math.min(10, r.w - 4 - c), 4);
    }
    cutRectOutline(ctx, r.x, r.y, r.w, r.h, hover ? accent : PAL.night3);
    const blink = hover || Math.floor(this.t * 2) % 4 === 0;
    drawText(ctx, label, r.x + (r.w >> 1), r.y + 10, blink ? accent : PAL.cream, { align: 'center' });
    drawText(ctx, sub, r.x + (r.w >> 1), r.y + 21, hover ? PAL.grayLight : PAL.gray, { align: 'center' });
    drawText(ctx, String(hotkey), r.x + 4, r.y + r.h - 9, PAL.night3);
    ctx.globalAlpha = 1;
  }

  private drawBoards(ctx: CanvasRenderingContext2D): void {
    const k = easeOutCubic(clamp((this.t - 0.15) / 0.4, 0, 1));
    if (k <= 0.01) return;
    const oy = Math.round(-(1 - k) * 40);

    const overflow = profile.jackpot > 5000;
    panel(ctx, 10, 18 + oy, 118, 56, {
      title: 'JACKPOT',
      border: overflow ? (Math.floor(this.t * 6) % 2 === 0 ? PAL.red : PAL.yellow) : PAL.goldDark,
    });
    const pulse = Math.floor(this.t * (overflow ? 8 : 3)) % 2 === 0;
    drawTextScaled(ctx, '¤ ' + fmtChips(this.jackpotRoll.value), 69, 42 + oy, pulse ? PAL.yellow : PAL.gold, 1.5, { outline: PAL.black });
    drawText(ctx, overflow ? 'LA MACHINE DÉBORDE !' : 'À LA MACHINE À SOUS', 69, 60 + oy, overflow ? PAL.orange : PAL.gray, {
      align: 'center',
    });

    const missions = profile.missions.list;
    panel(ctx, 352, 18 + oy, 118, missions.length > 3 ? 62 : 56, { title: 'MISSIONS DU JOUR', border: PAL.goldDark });
    missions.forEach((m, i) => {
      const y = 27 + oy + i * (missions.length > 3 ? 11 : 13);
      const name = m.golden ? m.short : m.done ? '★ ' + m.short : m.short;
      if (m.done) {
        drawText(ctx, name, 360, y, PAL.yellow);
        drawText(ctx, 'FAIT', 462, y, PAL.green, { align: 'right' });
      } else {
        drawText(ctx, name, 360, y, m.golden ? PAL.gold : PAL.grayLight);
        drawText(ctx, fmtChips(m.progress) + '/' + fmtChips(m.goal), 462, y, m.golden ? PAL.gold : PAL.gray, { align: 'right' });
      }
    });
  }

  private drawCabinet(ctx: CanvasRenderingContext2D, c: Cabinet, i: number): void {
    const intro = easeOutBack(clamp((this.t - 0.25 - i * 0.1) / 0.5, 0, 1));
    if (intro <= 0.01) return;
    const introY = Math.round((1 - intro) * 90);
    const hover = !this.open && intro >= 1 && inRect(pointer.x, pointer.y, c.x, CAB_Y - 4, CAB_W, CAB_H + 8);
    if (hover) requestHand();
    const jpOverflow = c.id === 'slots' && profile.jackpot > 5000;
    const jitter = jpOverflow ? Math.round(Math.sin(this.t * 43) * 1.2) : 0;
    const y = CAB_Y - (hover ? 3 : 0) + introY + (jpOverflow ? Math.round(Math.sin(this.t * 31)) : 0);

    ctx.fillStyle = PAL.black;
    ctx.fillRect(c.x + 6, CAB_Y + CAB_H + 2, CAB_W - 12, 2);
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(c.x + 8, y + CAB_H, 8, 4);
    ctx.fillRect(c.x + CAB_W - 16, y + CAB_H, 8, 4);

    const cxx = c.x + jitter;
    cutRect(ctx, cxx + 2, y + 3, CAB_W, CAB_H, PAL.black);
    cutRect(ctx, cxx, y, CAB_W, CAB_H, PAL.night2);
    cutRectOutline(ctx, cxx, y, CAB_W, CAB_H, jpOverflow && Math.floor(this.t * 6) % 2 === 0 ? PAL.yellow : hover ? PAL.gold : PAL.night3);

    ctx.fillStyle = PAL.night1;
    ctx.fillRect(c.x + 2, y + 2, CAB_W - 4, 12);
    drawText(ctx, c.name, c.x + (CAB_W >> 1), y + 5, hover ? PAL.yellow : PAL.gold, { align: 'center' });
    ctx.fillStyle = hover ? PAL.gold : PAL.goldDark;
    ctx.fillRect(c.x + 4, y + 14, CAB_W - 8, 1);

    const sx = c.x + 6;
    const sy = y + 17;
    const sw = CAB_W - 12;
    const sh = 44;
    cutRect(ctx, sx, sy, sw, sh, PAL.night0);
    const bob = hover ? Math.round(Math.sin(this.t * 6) * 1.5) : 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx + 1, sy + 1, sw - 2, sh - 2);
    ctx.clip();
    this.drawIcon(ctx, c.id, sx + (sw >> 1), sy + (sh >> 1) + bob, hover);
    if (hover) {
      const k = (this.t % 1.2) / 1.2;
      const lx = sx - 20 + k * (sw + 40);
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = PAL.white;
      for (let d = 0; d < 8; d++) ctx.fillRect(Math.round(lx + d), sy + 1 + d * 6, 6, 6);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    cutRectOutline(ctx, sx, sy, sw, sh, PAL.night3);

    drawText(ctx, c.tag, c.x + (CAB_W >> 1), y + 66, PAL.gray, { align: 'center' });
    const st = profile.stats[c.game];
    const line = st.played > 0 ? `${st.played}P · ${st.net >= 0 ? '+' : ''}${fmtChips(st.net)}` : 'JAMAIS JOUÉ';
    drawText(ctx, line, c.x + (CAB_W >> 1), y + 78, st.net > 0 ? PAL.green : PAL.grayLight, { align: 'center' });
    drawText(ctx, String(CABINETS.indexOf(c) + 1), c.x + 5, y + 86, PAL.night3);
  }

  private drawIcon(ctx: CanvasRenderingContext2D, id: SceneName, cx: number, cy: number, hover: boolean): void {
    if (id === 'blackjack') {
      drawCard(ctx, cx - 22, cy - 15, null);
      drawCard(ctx, cx - 2, cy - 17 - (hover ? 2 : 0), { r: 1, s: 2 });
    } else if (id === 'roulette') {
      const speed = hover ? 2.2 : 0.8;
      pixelCircle(ctx, cx, cy, 16, PAL.woodLight);
      pixelCircle(ctx, cx, cy, 13, PAL.night1);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + this.t * speed;
        const px = cx + Math.round(Math.cos(a) * 10);
        const py = cy + Math.round(Math.sin(a) * 10);
        ctx.fillStyle = i === 0 ? PAL.green : i % 2 ? PAL.red : PAL.night3;
        ctx.fillRect(px - 1, py - 1, 3, 3);
      }
      pixelCircle(ctx, cx, cy, 4, PAL.gold);
      const ba = -this.t * (speed + 1);
      ctx.fillStyle = PAL.white;
      ctx.fillRect(cx + Math.round(Math.cos(ba) * 13) - 1, cy + Math.round(Math.sin(ba) * 13) - 1, 2, 2);
    } else if (id === 'holdem') {
      // Deux cartes fermées côte à côte + jetons : la main du patron.
      drawCard(ctx, cx - 26, cy - 15 - (hover ? 2 : 0), { r: 1, s: 2 });
      drawCard(ctx, cx - 8, cy - 15 - (hover ? 2 : 0), { r: 1, s: 0 });
      drawChip(ctx, cx + 24, cy + 6, 7, 100);
      drawChip(ctx, cx + 20, cy - 2, 7, 500);
    } else if (id === 'poker') {
      drawCard(ctx, cx - 30, cy - 14, { r: 1, s: 0 });
      drawCard(ctx, cx - 12, cy - 17 - (hover ? 2 : 0), { r: 13, s: 2 });
      drawCard(ctx, cx + 6, cy - 14, { r: 12, s: 1 });
    } else {
      for (let i = 0; i < 3; i++) {
        const wx = cx - 21 + i * 15;
        ctx.fillStyle = PAL.cream;
        ctx.fillRect(wx, cy - 11, 12, 22);
        if (hover) {
          const syms = ['7', '★', '♦', 'A'];
          const off = Math.floor(this.t * 8 + i * 2) % syms.length;
          drawTextScaled(ctx, syms[off], wx + 7, cy, PAL.red, 2);
        } else {
          drawTextScaled(ctx, '7', wx + 7, cy, PAL.red, 2);
        }
      }
    }
  }

  private drawWallet(ctx: CanvasRenderingContext2D): void {
    const k = easeOutBack(clamp((this.t - 0.8) / 0.4, 0, 1));
    if (k <= 0.01) return;
    const lvl = level();
    drawText(ctx, 'NIV ' + lvl + ' · ' + levelTitle(lvl), 240, 186, PAL.violet, { align: 'center' });
    drawTextScaled(ctx, '¤ ' + fmtChips(profile.chips), 240, 200, PAL.gold, 2 * k, { outline: PAL.black });
    const bw = 120;
    const bx = 240 - (bw >> 1);
    ctx.fillStyle = PAL.night2;
    ctx.fillRect(bx, 211, bw, 5);
    ctx.fillStyle = PAL.violet;
    ctx.fillRect(bx, 211, Math.round(bw * levelProgress()), 5);
    cutRectOutline(ctx, bx - 1, 210, bw + 2, 7, PAL.night3);
    drawText(ctx, fmtChips(profile.xp) + ' / ' + fmtChips(xpForLevel(lvl + 1)) + ' XP', 240, 219, PAL.gray, { align: 'center' });
  }

  // -------------------------------------------------------------- overlay

  private drawOverlay(ctx: CanvasRenderingContext2D): void {
    ctx.globalAlpha = 0.55 * this.openT;
    ctx.fillStyle = PAL.black;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    ctx.globalAlpha = 1;
    const box = openRect(OV, this.openT);
    panel(ctx, box.x, box.y, box.w, box.h, { border: PAL.night3 });
    const alpha = contentAlpha(this.openT);
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    cutRectOutline(ctx, OV.x + 3, OV.y + 3, OV.w - 6, OV.h - 6, PAL.night0);
    drawTextScaled(ctx, TABS.find((t) => t.id === this.tab)!.label, OV.x + Math.round(OV.w / 2), OV.y + 13, PAL.yellow, 1.6);

    this.drawTabs(ctx);
    const slide = Math.round((1 - this.tabT) * 12);
    ctx.save();
    ctx.translate(slide, 0);
    ctx.globalAlpha *= Math.min(1, this.tabT * 1.6);
    if (this.tab === 'stats') this.drawStatsTab(ctx);
    else if (this.tab === 'succes') this.drawSuccesTab(ctx);
    else this.drawOptionsTab(ctx);
    ctx.restore();

    for (const b of this.overlayButtons()) drawButton(ctx, b);

    if (this.confirm) {
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = PAL.black;
      ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
      ctx.globalAlpha = 1;
      panel(ctx, 160, 116, 160, 54, { fill: PAL.night0, border: PAL.red });
      drawText(ctx, 'TOUT EFFACER ?', 240, 124, PAL.cream, { align: 'center' });
      drawText(ctx, 'JETONS, NIVEAU, SUCCÈS, STATS', 240, 135, PAL.gray, { align: 'center' });
      for (const b of this.overlayButtons()) drawButton(ctx, b);
    }
    ctx.globalAlpha = 1;
  }

  private drawTabs(ctx: CanvasRenderingContext2D): void {
    const total = TABS.length * TAB.w + (TABS.length - 1) * TAB.gap;
    const x0 = OV.x + Math.round((OV.w - total) / 2);
    TABS.forEach((tab, i) => {
      const x = x0 + i * (TAB.w + TAB.gap);
      const active = tab.id === this.tab;
      const over = inRect(pointer.x, pointer.y, x, TAB.y, TAB.w, TAB.h);
      if (over && !active) requestHand();
      const dy = active ? 0 : 2;
      cutRect(ctx, x, TAB.y + dy, TAB.w, TAB.h - dy, active ? PAL.night2 : PAL.night0);
      cutRectOutline(ctx, x, TAB.y + dy, TAB.w, TAB.h - dy, active ? PAL.gold : over ? PAL.grayLight : PAL.night2);
      drawText(ctx, tab.label, x + (TAB.w >> 1), TAB.y + dy + 5, active ? PAL.gold : over ? PAL.cream : PAL.gray, { align: 'center' });
    });
    // Le soulignement glisse d'un onglet à l'autre : on suit la page du regard.
    const ux = Math.round(x0 + this.underline * (TAB.w + TAB.gap));
    ctx.fillStyle = PAL.night2;
    ctx.fillRect(OV.x + 8, TAB.y + TAB.h + 3, OV.w - 16, 1);
    ctx.fillStyle = PAL.gold;
    ctx.fillRect(ux, TAB.y + TAB.h + 3, TAB.w, 1);
  }

  /** Ligne compteur avec barre de progression, façon Overcue. */
  private tally(ctx: CanvasRenderingContext2D, y: number, label: string, got: number, max: number, extra?: string): void {
    const full = got >= max;
    drawText(ctx, label, LABEL_X, y + 2, PAL.cream);
    drawText(ctx, `${fmtChips(got)} / ${fmtChips(max)}`, OV.x + OV.w - (extra ? 60 : 16), y + 2, full ? PAL.gold : PAL.grayLight, {
      align: 'right',
    });
    if (extra) drawText(ctx, extra, OV.x + OV.w - 16, y + 2, full ? PAL.yellow : PAL.gold, { align: 'right' });
    ctx.fillStyle = PAL.night2;
    ctx.fillRect(LABEL_X, y + 10, ROW_W - 16, 1);
    ctx.fillStyle = full ? PAL.gold : PAL.green;
    ctx.fillRect(LABEL_X, y + 10, Math.round(((ROW_W - 16) * Math.min(got, max)) / Math.max(1, max)), 1);
  }

  private drawStatsTab(ctx: CanvasRenderingContext2D): void {
    const names: Record<GameId, string> = {
      bj: 'BLACKJACK',
      roulette: 'ROULETTE',
      holdem: "HOLD'EM",
      poker: 'VIDÉO POKER',
      slots: 'MACHINE',
      scratch: 'GRATTAGE',
      race: 'COURSES',
      dice: 'LA CAGE',
    };
    let ly = OV.y + 54;
    drawText(ctx, 'JEU', LABEL_X, ly, PAL.gray);
    drawText(ctx, 'PARTIES', OV.x + 190, ly, PAL.gray, { align: 'right' });
    drawText(ctx, 'GAGNÉES', OV.x + 260, ly, PAL.gray, { align: 'right' });
    drawText(ctx, 'NET', OV.x + 340, ly, PAL.gray, { align: 'right' });
    ly += 10;
    let totalPlayed = 0;
    let totalNet = 0;
    for (const g of ['bj', 'roulette', 'holdem', 'poker', 'slots', 'scratch', 'race', 'dice'] as GameId[]) {
      const st = profile.stats[g];
      totalPlayed += st.played;
      totalNet += st.net;
      drawText(ctx, names[g], LABEL_X, ly, PAL.cream);
      drawText(ctx, String(st.played), OV.x + 190, ly, PAL.grayLight, { align: 'right' });
      drawText(ctx, String(st.won), OV.x + 260, ly, PAL.grayLight, { align: 'right' });
      drawText(ctx, (st.net >= 0 ? '+' : '') + fmtChips(st.net), OV.x + 340, ly, st.net >= 0 ? PAL.green : PAL.red, { align: 'right' });
      ly += 9;
    }
    ctx.fillStyle = PAL.night2;
    ctx.fillRect(LABEL_X, ly, ROW_W - 16, 1);
    ly += 4;
    drawText(ctx, 'TOTAL', LABEL_X, ly, PAL.gold);
    drawText(ctx, String(totalPlayed), OV.x + 190, ly, PAL.gold, { align: 'right' });
    drawText(ctx, (totalNet >= 0 ? '+' : '') + fmtChips(totalNet), OV.x + 340, ly, totalNet >= 0 ? PAL.green : PAL.red, { align: 'right' });
    ly += 12;
    const lvl = level();
    drawText(ctx, `NIVEAU ${lvl} · ${levelTitle(lvl)}`, LABEL_X, ly, PAL.violet);
    drawText(ctx, `JACKPOT ${fmtChips(profile.jackpot)}`, OV.x + OV.w - 16, ly, PAL.gold, { align: 'right' });
    ly += 10;
    drawText(ctx, `MEILLEUR GAIN : ${fmtChips(profile.bestWin)}`, LABEL_X, ly, PAL.gold);
    drawText(ctx, `PRÊTS DU PATRON : ${profile.bailouts}`, OV.x + OV.w - 16, ly, profile.bailouts > 0 ? PAL.orange : PAL.grayLight, {
      align: 'right',
    });
    ly += 13;
    const [got, total] = achCount();
    this.tally(ctx, ly, 'SUCCÈS', got, total);
    ly += 15;
    drawText(ctx, 'MISSIONS DU JOUR', LABEL_X, ly, PAL.gold);
    ly += 10;
    // Grille compacte 2 × 2 : les détails vivent sur le tableau mural.
    profile.missions.list.forEach((m, i) => {
      const x = i % 2 === 0 ? LABEL_X : OV.x + 204;
      const y = ly + Math.floor(i / 2) * 11;
      drawText(ctx, m.short, x, y, m.golden ? PAL.gold : PAL.cream);
      const right = i % 2 === 0 ? OV.x + 190 : OV.x + OV.w - 16;
      if (m.done) drawText(ctx, '★ FAIT', right, y, PAL.green, { align: 'right' });
      else drawText(ctx, `${fmtChips(Math.min(m.progress, m.goal))}/${fmtChips(m.goal)} · +${fmtChips(m.reward)}`, right, y, PAL.grayLight, { align: 'right' });
    });
  }

  private drawSuccesTab(ctx: CanvasRenderingContext2D): void {
    const [got, total] = achCount();
    drawText(ctx, `${got} / ${total}`, OV.x + OV.w - 12, OV.y + 14, PAL.gold, { align: 'right' });
    ctx.save();
    ctx.beginPath();
    ctx.rect(VIEW.x, VIEW.y, VIEW.w + 16, VIEW.h);
    ctx.clip();
    ACH_DEFS.forEach((d, i) => {
      const y = Math.round(VIEW.y + i * ACH_ROW_H - this.scroll);
      if (y + ACH_ROW_H < VIEW.y || y > VIEW.y + VIEW.h) return;
      const has = !!profile.ach[d.id];
      cutRect(ctx, VIEW.x, y, VIEW.w, ACH_ROW_H - 4, PAL.night0);
      cutRectOutline(ctx, VIEW.x, y, VIEW.w, ACH_ROW_H - 4, has ? PAL.gold : PAL.night2);
      const cx = VIEW.x + 14;
      const cy = y + ((ACH_ROW_H - 4) >> 1);
      pixelCircle(ctx, cx, cy, 8, has ? PAL.goldDark : PAL.night2);
      pixelCircle(ctx, cx, cy, 6, has ? PAL.gold : PAL.night1);
      drawText(ctx, has ? '★' : '?', cx, cy - 2, has ? PAL.ink : PAL.gray, { align: 'center' });
      drawText(ctx, d.name, VIEW.x + 28, y + 4, has ? PAL.cream : PAL.gray);
      drawText(ctx, d.desc, VIEW.x + 28, y + 13, has ? PAL.grayLight : PAL.night3);
    });
    ctx.restore();
    // Ascenseur.
    const max = this.scrollMax();
    if (max > 0) {
      const trackX = VIEW.x + VIEW.w + 8;
      ctx.fillStyle = PAL.night2;
      ctx.fillRect(trackX, VIEW.y, 3, VIEW.h);
      const th = Math.max(14, Math.round((VIEW.h * VIEW.h) / (ACH_DEFS.length * ACH_ROW_H)));
      const ty = Math.round(VIEW.y + (this.scroll / max) * (VIEW.h - th));
      ctx.fillStyle = PAL.gold;
      ctx.fillRect(trackX, ty, 3, th);
    }
    drawText(ctx, 'MOLETTE OU GLISSER POUR DÉFILER', OV.x + 12, OV.y + OV.h - 20, PAL.night3);
  }

  private drawOptionsTab(ctx: CanvasRenderingContext2D): void {
    // Ligne volume.
    const overSlider = this.onSlider(pointer.x, pointer.y);
    if (overSlider) requestHand();
    drawText(ctx, 'VOLUME', LABEL_X, ROW + 5, PAL.cream);
    drawText(ctx, Math.round((settings.muted ? 0 : settings.volume) * 100) + ' %', SLIDER.x - 32, ROW + 5, PAL.cream, { align: 'right' });
    drawSlider(ctx, SLIDER.x, ROW + 2, SLIDER.w, settings.muted ? 0 : settings.volume, this.grabbing || overSlider);
    // Interrupteurs : toute la ligne est cliquable.
    this.toggles().forEach((tg, i) => {
      const y = this.rowY(i + 1);
      const over = inRect(pointer.x, pointer.y, ROW_X, y, ROW_W, 15);
      if (over) {
        requestHand();
        ctx.fillStyle = PAL.night2;
        ctx.fillRect(ROW_X, y, ROW_W, 15);
      }
      drawText(ctx, tg.label, LABEL_X, y + 5, over ? PAL.white : PAL.cream);
      drawSwitch(ctx, OV.x + OV.w - 42, y + 2, this.knobs[i], over);
    });
    // Ligne danger.
    const dy = this.rowY(6);
    drawText(ctx, 'EFFACER LA SAUVEGARDE', LABEL_X, dy + 5, PAL.red);
    drawText(ctx, 'ABUSÉES : GEL D\'IMAGE, COUP DE ZOOM, ONDES DE CHOC (FAÇON CLOVERPIT).', 240, this.rowY(7) + 6, PAL.gray, {
      align: 'center',
    });
  }
}

export const lobbyScene = new LobbyScene();
