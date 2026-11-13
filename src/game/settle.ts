// Règlement d'une partie : crédit des gains, stats, XP, montée de niveau, succès globaux.

import { grant, registerResult, maxBetFor, levelTitle, winStreak } from '../economy';
import { missionEvent } from './missions';
import type { GameId } from '../save';
import { sfx } from '../audio/sfx';
import { toast } from '../render/toast';
import { fx } from '../render/fx';
import { hud, CHIP_TARGET } from '../render/hud';
import { PAL } from '../palette';
import { checkGlobals, unlock } from '../achievements';
import { fmtChips } from '../util';
import { rfloat } from '../rng';

/**
 * Gain visuel : des jetons s'envolent du point de gain vers le compteur de la
 * barre du haut, chacun fait tinter et sursauter le compteur à l'arrivée.
 */
export function payoutFlight(x: number, y: number, amount: number): void {
  if (amount <= 0) return;
  const n = Math.max(3, Math.min(12, 3 + Math.round(amount / 40)));
  // Valeur visuelle des jetons : à peu près amount / n.
  const denoms = [1000, 500, 100, 25, 5, 1];
  const per = amount / n;
  const denom = denoms.find((d) => d <= per) ?? 1;
  for (let i = 0; i < n; i++) {
    const idx = i;
    fx.chipFly(x + rfloat(-10, 10), y + rfloat(-6, 6), CHIP_TARGET.x, CHIP_TARGET.y, denom, {
      delay: i * 0.07,
      dur: 0.5,
      arc: 36,
      onArrive: () => {
        sfx.coin(idx);
        hud.bump();
      },
    });
  }
}

/**
 * Célébration graduée par le multiple du gain (retour / mise) : ×2 clin d'œil,
 * ×5 confettis, ×20 ralenti + canons, ×50 la salle entière fait la fête 10 s.
 * Renvoie le palier atteint (0 à 4) — les scènes gardent leurs sons et bannières.
 */
export function celebrate(x: number, y: number, mult: number): number {
  const tier = mult >= 50 ? 4 : mult >= 20 ? 3 : mult >= 5 ? 2 : mult >= 2 ? 1 : 0;
  if (tier <= 0) return 0;
  fx.bigWin(x, y, Math.min(3, tier) as 1 | 2 | 3);
  if (tier >= 2) fx.confettiBurst(x, y, 8 + tier * 8);
  if (tier >= 3) {
    fx.slowmo(0.55);
    fx.confettiCannons(24);
    sfx.cannon();
  }
  if (tier >= 4) {
    fx.slowmo(1.0);
    fx.confettiCannons(36);
    fx.coinRain(34);
    fx.party(10);
  }
  return tier;
}

export function settle(game: GameId, wagered: number, returned: number): void {
  if (returned > 0) grant(returned);
  if (wagered >= 1000) unlock('high-roller');
  const info = registerResult(game, wagered, returned);
  if (info.levelsGained > 0) {
    // Monter de niveau rapporte des jetons, en plus de relever la mise max.
    const bonus = info.newLevel * 250;
    grant(bonus);
    sfx.levelUp();
    fx.confettiBurst(240, 110, 50);
    toast(`NIVEAU ${info.newLevel} · ${levelTitle(info.newLevel)}`, `+${fmtChips(bonus)} JETONS · MISE MAX ${fmtChips(maxBetFor(info.newLevel))}`);
  }
  if (winStreak() >= 5) unlock('streak-5');
  // La flamme paie : à partir de 3 victoires d'affilée, chaque gain net prend
  // +5 % par cran (plafonné à +25 %). La maison honore les joueurs chauds.
  const net = returned - wagered;
  if (net > 0 && winStreak() >= 3) {
    const pct = Math.min(25, 5 * (winStreak() - 2));
    const bonus = Math.max(1, Math.round((net * pct) / 100));
    grant(bonus);
    fx.floatText(CHIP_TARGET.x - 30, 26, '+' + fmtChips(bonus) + ' SÉRIE ×' + winStreak(), PAL.orange);
    sfx.coin(winStreak());
  }
  checkGlobals(info.newLevel);
  missionEvent(game, wagered, returned);
}
