// Le kiosque de grattage : on achète un ticket, on racle la pellicule à la
// souris (ou TOUT GRATTER pour les pressés), trois symboles pareils gagnent.
// La pellicule part par petits carrés : on voit le symbole apparaître dessous.

import { PAL } from '../palette';
import { SCREEN } from '../config';
import { profile } from '../save';
import { level, spend, vipMult } from '../economy';
import { pointer } from '../input';
import { sfx } from '../audio/sfx';
import { fx } from '../render/fx';
import { banner } from '../render/banner';
import { drawText, drawTextScaled } from '../render/font';
import { panel, drawButton, clickButtons, inRect, cutRect, cutRectOutline, pixelCircle, type Button } from '../render/ui';
import { requestHand } from '../render/cursor';
import { settle, payoutFlight } from '../game/settle';
import { generateScratch, SCRATCH_SYMBOLS, SCRATCH_TIERS, type ScratchGrid } from '../game/scratch';
import { unlock } from '../achievements';
import { fmtChips, Scheduler, easeOutBack, clamp } from '../util';
import type { Scene } from './scene';

const TICKET = { x: 84, y: 40, w: 172, h: 168 };
const CELL_W = 42;
const CELL_H = 36;
const GAP = 4;
const GRID_X = TICKET.x + Math.round((TICKET.w - (CELL_W * 3 + GAP * 2)) / 2);
const GRID_Y = TICKET.y + 26;
const PAY = { x: 286, y: 44, w: 172, h: 156 };
/** Pellicule : sous-carrés de 4 px par case. */
const SUB = 4;
const NX = Math.ceil(CELL_W / SUB);
const NY = Math.ceil(CELL_H / SUB);

/** Cartes de la phase de choix. */
const CARD_W = 100;
const CARD_H = 132;
const CARD_Y = 52;
const cardX = (i: number): number => 22 + i * 112;

interface Dust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  dur: number;
  color: string;
}

class ScratchScene implements Scene {
  title = 'GRATTAGE · 3 PAREILS';
  parent = 'annexe' as const;

  private phase: 'pick' | 'scratch' | 'done' = 'pick';
  private tier = 0;
  private price = 0;
  private grid: ScratchGrid | null = null;
  /** Pellicule restante par case (1 = intacte). */
  private foil: Uint8Array[] = [];
  private cleared: number[] = [];
  private revealed: boolean[] = [];
  private revealT: number[] = [];
  private winCells: number[] = [];
  private flashT = 0;
  private ticketT = 0;
  private auto = false;
  private resolvedQueued = false;
  private msg = 'QUATRE GAMMES, UN SEUL GESTE';
  private msgColor: string = PAL.creamShade;
  private dust: Dust[] = [];
  private scratchSfxT = 0;
  private t = 0;
  private sched = new Scheduler();

  enter(): void {
    this.t = 0;
    if (this.phase === 'pick') {
      this.msg = 'QUATRE GAMMES, UN SEUL GESTE';
      this.msgColor = PAL.creamShade;
    }
  }

  exit(): void {
    this.sched.clear();
    this.dust.length = 0;
    // Un ticket acheté mais pas fini se résout tout seul (pas de jeton perdu dans les limbes).
    if (this.phase === 'scratch' && this.grid) {
      for (let i = 0; i < 9; i++) this.revealed[i] = true;
      this.resolve(true);
    }
  }

  // -------------------------------------------------------------- achat

  private buy(i: number): void {
    const t = SCRATCH_TIERS[i];
    if (level() < t.minLevel) {
      sfx.deny();
      this.msg = `GAMME ${t.name} : NIVEAU ${t.minLevel} REQUIS`;
      this.msgColor = PAL.orange;
      return;
    }
    const price = t.price * vipMult();
    if (!spend(price)) {
      sfx.deny();
      this.msg = 'PAS ASSEZ DE JETONS';
      this.msgColor = PAL.red;
      return;
    }
    this.tier = i;
    this.price = price;
    this.grid = generateScratch();
    this.foil = Array.from({ length: 9 }, () => new Uint8Array(NX * NY).fill(1));
    this.cleared = new Array(9).fill(0);
    this.revealed = new Array(9).fill(false);
    this.revealT = new Array(9).fill(0);
    this.winCells = [];
    this.flashT = 0;
    this.ticketT = 0;
    this.auto = false;
    this.resolvedQueued = false;
    this.phase = 'scratch';
    this.msg = 'GRATTEZ LES NEUF CASES';
    this.msgColor = PAL.creamShade;
    sfx.cardDeal();
    sfx.chipPut();
  }

  // -------------------------------------------------------------- grattage

  private cellRect(i: number): { x: number; y: number } {
    return { x: GRID_X + (i % 3) * (CELL_W + GAP), y: GRID_Y + Math.floor(i / 3) * (CELL_H + GAP) };
  }

  private scratchAt(x: number, y: number): void {
    if (this.phase !== 'scratch' || this.auto) return;
    let any = false;
    for (let i = 0; i < 9; i++) {
      if (this.revealed[i]) continue;
      const r = this.cellRect(i);
      if (x < r.x - 8 || x > r.x + CELL_W + 8 || y < r.y - 8 || y > r.y + CELL_H + 8) continue;
      const mask = this.foil[i];
      for (let sy = 0; sy < NY; sy++) {
        for (let sx = 0; sx < NX; sx++) {
          if (!mask[sy * NX + sx]) continue;
          const cx = r.x + sx * SUB + SUB / 2;
          const cy = r.y + sy * SUB + SUB / 2;
          const dx = cx - x;
          const dy = cy - y;
          if (dx * dx + dy * dy > 56) continue;
          mask[sy * NX + sx] = 0;
          this.cleared[i]++;
          any = true;
          if (this.dust.length < 90 && Math.random() < 0.6) {
            this.dust.push({
              x: cx,
              y: cy,
              vx: (Math.random() - 0.5) * 36,
              vy: -20 - Math.random() * 30,
              t: 0,
              dur: 0.4 + Math.random() * 0.3,
              color: Math.random() < 0.5 ? PAL.grayLight : PAL.gray,
            });
          }
        }
      }
      if (this.cleared[i] >= NX * NY * 0.62) this.reveal(i);
    }
    if (any && this.scratchSfxT <= 0) {
      sfx.scratch();
      this.scratchSfxT = 0.05;
    }
  }

  private reveal(i: number): void {
    if (this.revealed[i] || !this.grid) return;
    this.revealed[i] = true;
    this.revealT[i] = 0.0001;
    sfx.cardFlip();
    const s = this.grid.cells[i];
    const sym = SCRATCH_SYMBOLS[s];
    // Montée de tension : la deuxième occurrence d'un gros symbole fait tinter.
    if (sym.mult >= 10) {
      const seen = this.grid.cells.filter((c, j) => c === s && this.revealed[j]).length;
      if (seen === 2) {
        sfx.coin(8);
        const r = this.cellRect(i);
        fx.sparkBurst(r.x + CELL_W / 2, r.y + CELL_H / 2, sym.color, 8);
        this.msg = `DEUX ${sym.name} ! ENCORE UN…`;
        this.msgColor = sym.color;
      }
    }
    if (this.revealed.every(Boolean) && !this.resolvedQueued) {
      this.resolvedQueued = true;
      this.sched.after(0.5, () => this.resolve(false));
    }
  }

  private scratchAll(): void {
    if (this.phase !== 'scratch' || this.auto) return;
    this.auto = true;
    let k = 0;
    for (let i = 0; i < 9; i++) {
      if (this.revealed[i]) continue;
      this.sched.after(k * 0.13, () => {
        const r = this.cellRect(i);
        for (let d = 0; d < 7 && this.dust.length < 110; d++) {
          this.dust.push({
            x: r.x + Math.random() * CELL_W,
            y: r.y + Math.random() * CELL_H,
            vx: (Math.random() - 0.5) * 50,
            vy: -30 - Math.random() * 40,
            t: 0,
            dur: 0.5,
            color: PAL.grayLight,
          });
        }
        this.reveal(i);
      });
      k++;
    }
  }

  private resolve(silent: boolean): void {
    const g = this.grid;
    if (!g) return;
    const gcx = GRID_X + (CELL_W * 3 + GAP * 2) / 2;
    const gcy = GRID_Y + (CELL_H * 3 + GAP * 2) / 2;
    let returned = 0;
    if (g.win >= 0) {
      const sym = SCRATCH_SYMBOLS[g.win];
      returned = this.price * sym.mult;
      this.winCells = g.cells.map((s, i) => (s === g.win ? i : -1)).filter((i) => i >= 0);
      this.flashT = 2.6;
      this.msg = `TROIS ${sym.name} · ×${sym.mult} !`;
      this.msgColor = sym.color;
      if (!silent) {
        const tier = (sym.mult >= 50 ? 3 : sym.mult >= 10 ? 2 : 1) as 1 | 2 | 3;
        banner('+' + fmtChips(returned), { big: tier >= 2, color: PAL.yellow, sub: `3 × ${sym.name}` });
        sfx.win(tier);
        payoutFlight(gcx, gcy, returned);
        fx.bigWin(gcx, gcy, tier);
      }
      if (sym.mult >= 20) unlock('scratch-big');
      if (sym.mult >= 200) unlock('scratch-gold');
    } else {
      // Le message de défaite nomme la paire la plus chère : « il en manquait un ».
      const counts = new Array(SCRATCH_SYMBOLS.length).fill(0);
      for (const c of g.cells) counts[c]++;
      let best = -1;
      for (let s = 0; s < counts.length; s++) if (counts[s] >= 2 && (best < 0 || SCRATCH_SYMBOLS[s].mult > SCRATCH_SYMBOLS[best].mult)) best = s;
      if (best >= 0 && SCRATCH_SYMBOLS[best].mult >= 10) {
        this.msg = `DEUX ${SCRATCH_SYMBOLS[best].name}… IL EN MANQUAIT UN !`;
        this.msgColor = PAL.orange;
      } else {
        this.msg = 'PERDU. LE PROCHAIN, PEUT-ÊTRE ?';
        this.msgColor = PAL.grayLight;
      }
      if (!silent) sfx.lose();
    }
    settle('scratch', this.price, returned);
    this.phase = 'done';
  }

  // -------------------------------------------------------------- entrées

  private buttons(): Button[] {
    if (this.phase === 'scratch') {
      return [
        {
          x: 354,
          y: 224,
          w: 112,
          h: 38,
          label: 'TOUT GRATTER',
          hotkey: 'ESPACE',
          enabled: !this.auto,
          onClick: () => this.scratchAll(),
        },
      ];
    }
    if (this.phase === 'done') {
      const t = SCRATCH_TIERS[this.tier];
      const price = t.price * vipMult();
      return [
        {
          x: 354,
          y: 224,
          w: 112,
          h: 38,
          label: `REJOUER ${fmtChips(price)}`,
          hotkey: 'ESPACE',
          primary: true,
          enabled: profile.chips >= price,
          onClick: () => this.buy(this.tier),
        },
        { x: 234, y: 234, w: 112, h: 17, label: 'AUTRES TICKETS', onClick: () => this.toPick() },
      ];
    }
    return [];
  }

  private toPick(): void {
    this.phase = 'pick';
    this.grid = null;
    this.msg = 'QUATRE GAMMES, UN SEUL GESTE';
    this.msgColor = PAL.creamShade;
  }

  down(x: number, y: number): void {
    if (clickButtons(this.buttons(), x, y)) return;
    if (this.phase === 'pick') {
      for (let i = 0; i < SCRATCH_TIERS.length; i++) {
        if (inRect(x, y, cardX(i), CARD_Y, CARD_W, CARD_H)) {
          this.buy(i);
          return;
        }
      }
      return;
    }
    this.scratchAt(x, y);
  }

  move(x: number, y: number): void {
    if (pointer.down) this.scratchAt(x, y);
  }

  key(code: string): boolean {
    if (code === 'Space') {
      if (this.phase === 'scratch') this.scratchAll();
      else if (this.phase === 'done') this.buy(this.tier);
      else return false;
      return true;
    }
    if (this.phase === 'pick') {
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code);
      if (idx >= 0) {
        this.buy(idx);
        return true;
      }
    }
    return false;
  }

  demo(): void {
    this.buy(0);
    if (this.phase !== 'scratch') return;
    this.sched.clear();
    for (let i = 0; i < 9; i++) {
      this.revealed[i] = true;
      this.revealT[i] = 1;
    }
    this.resolve(false);
  }

  // -------------------------------------------------------------- boucle

  update(dt: number): void {
    this.t += dt;
    this.sched.update(dt);
    this.scratchSfxT -= dt;
    this.ticketT = Math.min(1, this.ticketT + dt * 3);
    this.flashT = Math.max(0, this.flashT - dt);
    for (let i = 0; i < 9; i++) if (this.revealT[i] > 0) this.revealT[i] = Math.min(1, this.revealT[i] + dt * 4);
    for (const d of this.dust) {
      d.t += dt;
      d.vy += 230 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
    this.dust = this.dust.filter((d) => d.t < d.dur);
  }

  // -------------------------------------------------------------- dessin

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = PAL.night0;
    ctx.fillRect(0, 0, SCREEN.width, SCREEN.height);
    // Halo de lampe au-dessus du comptoir.
    ctx.globalAlpha = 0.06;
    pixelCircle(ctx, 170, 110, 120, PAL.gold);
    ctx.globalAlpha = 1;
    // Comptoir de bois.
    ctx.fillStyle = PAL.wood;
    ctx.fillRect(0, 198, SCREEN.width, 22);
    ctx.fillStyle = PAL.woodHi;
    ctx.fillRect(0, 198, SCREEN.width, 2);
    ctx.fillStyle = PAL.woodDark;
    ctx.fillRect(0, 216, SCREEN.width, 4);

    if (this.phase === 'pick') this.drawPick(ctx);
    else this.drawTicket(ctx);

    drawText(ctx, this.msg, 240, 211, this.msgColor, { align: 'center', outline: PAL.black });
    for (const b of this.buttons()) drawButton(ctx, b);

    for (const d of this.dust) {
      ctx.fillStyle = d.color;
      ctx.fillRect(Math.round(d.x), Math.round(d.y), 2, 2);
    }
  }

  private drawPick(ctx: CanvasRenderingContext2D): void {
    drawTextScaled(ctx, 'CHOISISSEZ VOTRE TICKET', 240, 32, PAL.gold, 1.6, { outline: PAL.black });
    SCRATCH_TIERS.forEach((t, i) => {
      const locked = level() < t.minLevel;
      const x = cardX(i);
      const hover = !locked && inRect(pointer.x, pointer.y, x, CARD_Y, CARD_W, CARD_H);
      if (hover) requestHand();
      const y = CARD_Y - (hover ? 3 : 0);
      panel(ctx, x, y, CARD_W, CARD_H, { border: locked ? PAL.night3 : hover ? t.color : t.dark });
      drawTextScaled(ctx, t.name, x + (CARD_W >> 1), y + 12, locked ? PAL.gray : t.color, 1.4);
      // Vignette : un mini-ticket crème avec sa grille.
      const tx = x + (CARD_W >> 1) - 29;
      const ty = y + 24;
      cutRect(ctx, tx, ty, 58, 46, locked ? PAL.creamShade : PAL.cream);
      cutRectOutline(ctx, tx, ty, 58, 46, t.dark);
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const sx = tx + 8 + c * 16;
          const sy = ty + 8 + r * 12;
          ctx.fillStyle = (r + c) % 2 === 0 ? PAL.grayLight : t.dark;
          ctx.fillRect(sx, sy, 10, 8);
        }
      }
      if (!locked && hover) {
        const blink = Math.floor(this.t * 6) % 3;
        drawText(ctx, '7', tx + 13 + blink * 16, ty + 10 + blink * 12, PAL.red);
      }
      const price = t.price * vipMult();
      drawTextScaled(ctx, '¤ ' + fmtChips(price), x + (CARD_W >> 1), y + 86, locked ? PAL.gray : PAL.gold, 1.3);
      drawText(ctx, "JUSQU'À " + fmtChips(price * 200), x + (CARD_W >> 1), y + 100, locked ? PAL.night3 : PAL.grayLight, { align: 'center' });
      if (locked) {
        drawText(ctx, `NIVEAU ${t.minLevel}`, x + (CARD_W >> 1), y + 116, PAL.orange, { align: 'center' });
      } else {
        drawText(ctx, String(i + 1), x + 5, y + 120, PAL.night3);
      }
    });
  }

  private drawTicket(ctx: CanvasRenderingContext2D): void {
    const g = this.grid;
    if (!g) return;
    const t = SCRATCH_TIERS[this.tier];
    const k = easeOutBack(clamp(this.ticketT, 0, 1));
    const oy = Math.round((1 - k) * 110);

    // Le ticket lui-même : papier crème, liseré de la gamme.
    cutRect(ctx, TICKET.x + 2, TICKET.y + 3 + oy, TICKET.w, TICKET.h, PAL.black);
    cutRect(ctx, TICKET.x, TICKET.y + oy, TICKET.w, TICKET.h, PAL.cream);
    cutRectOutline(ctx, TICKET.x, TICKET.y + oy, TICKET.w, TICKET.h, t.color);
    cutRectOutline(ctx, TICKET.x + 2, TICKET.y + 2 + oy, TICKET.w - 4, TICKET.h - 4, t.dark);
    drawText(ctx, 'LE GRAND GRATTÉ', TICKET.x + (TICKET.w >> 1), TICKET.y + 7 + oy, PAL.ink, { align: 'center' });
    drawText(ctx, `GAMME ${t.name} · 3 PAREILS = GAGNÉ`, TICKET.x + (TICKET.w >> 1), TICKET.y + 16 + oy, PAL.goldDark, { align: 'center' });

    for (let i = 0; i < 9; i++) this.drawCell(ctx, i, oy);

    drawText(ctx, '¤ ' + fmtChips(this.price), TICKET.x + 10, TICKET.y + TICKET.h - 12 + oy, PAL.goldDark);
    drawText(ctx, 'SANS ARGENT RÉEL', TICKET.x + TICKET.w - 10, TICKET.y + TICKET.h - 12 + oy, PAL.creamShade, { align: 'right' });

    this.drawPaytable(ctx);
  }

  private drawCell(ctx: CanvasRenderingContext2D, i: number, oy: number): void {
    const g = this.grid!;
    const r = this.cellRect(i);
    const y = r.y + oy;
    const sym = SCRATCH_SYMBOLS[g.cells[i]];
    const isWin = this.winCells.includes(i);
    cutRect(ctx, r.x, y, CELL_W, CELL_H, PAL.white);
    // Le symbole d'abord : la pellicule intacte se dessine PAR-DESSUS,
    // donc chaque coup d'ongle révèle un bout du dessin.
    const pop = this.revealed[i] ? easeOutBack(clamp(this.revealT[i], 0, 1)) : 1;
    drawTextScaled(ctx, sym.ch, r.x + (CELL_W >> 1), y + 13, sym.color, 2 * pop);
    drawText(ctx, '×' + sym.mult, r.x + (CELL_W >> 1), y + 25, this.revealed[i] ? PAL.gray : PAL.creamShade, { align: 'center' });
    if (!this.revealed[i]) {
      const mask = this.foil[i];
      for (let sy = 0; sy < NY; sy++) {
        for (let sx = 0; sx < NX; sx++) {
          if (!mask[sy * NX + sx]) continue;
          const px = r.x + sx * SUB;
          const py = y + sy * SUB;
          ctx.fillStyle = (sx * 7 + sy * 13) % 5 === 0 ? PAL.gray : PAL.grayLight;
          ctx.fillRect(px, py, Math.min(SUB, r.x + CELL_W - px), Math.min(SUB, y + CELL_H - py));
        }
      }
      if (this.cleared[i] < NX * NY * 0.08) drawText(ctx, '?', r.x + (CELL_W >> 1), y + 15, PAL.gray, { align: 'center' });
      const hover = this.phase === 'scratch' && inRect(pointer.x, pointer.y, r.x, y, CELL_W, CELL_H);
      if (hover) requestHand();
    }
    const border = isWin && this.flashT > 0 && Math.floor(this.t * 8) % 2 === 0 ? PAL.yellow : isWin ? PAL.gold : PAL.creamShade;
    cutRectOutline(ctx, r.x, y, CELL_W, CELL_H, border);
  }

  private drawPaytable(ctx: CanvasRenderingContext2D): void {
    const g = this.grid!;
    panel(ctx, PAY.x, PAY.y, PAY.w, PAY.h, { title: 'LES LOTS', border: PAL.goldDark });
    for (let k = 0; k < SCRATCH_SYMBOLS.length; k++) {
      const s = SCRATCH_SYMBOLS[SCRATCH_SYMBOLS.length - 1 - k];
      const y = PAY.y + 12 + k * 17;
      const isWin = this.phase === 'done' && g.win >= 0 && SCRATCH_SYMBOLS[g.win] === s;
      if (isWin) {
        cutRect(ctx, PAY.x + 4, y - 3, PAY.w - 8, 15, PAL.night2);
        cutRectOutline(ctx, PAY.x + 4, y - 3, PAY.w - 8, 15, PAL.gold);
      }
      drawTextScaled(ctx, s.ch, PAY.x + 16, y + 3, s.color, 1.2);
      drawText(ctx, s.name, PAY.x + 32, y, isWin ? PAL.yellow : PAL.cream);
      drawText(ctx, '×' + s.mult, PAY.x + PAY.w - 10, y, isWin ? PAL.yellow : PAL.gold, { align: 'right' });
      drawText(ctx, fmtChips(this.price * s.mult), PAY.x + PAY.w - 44, y, PAL.gray, { align: 'right' });
    }
  }
}

export const scratchScene = new ScratchScene();
