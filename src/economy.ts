// Économie : jetons, expérience, niveaux, limites de table.
// L'XP = total misé. Chaque niveau relève la mise max : la progression EST la récompense.

import { profile, save, type GameId } from './save';
import { settings } from './settings';

/** XP cumulée nécessaire pour ATTEINDRE le niveau l (niveau 1 = 0).
 *  Courbe longue : un niveau doit se mériter sur plusieurs sessions. */
export function xpForLevel(l: number): number {
  if (l <= 1) return 0;
  return Math.round(1000 * Math.pow(l - 1, 2.6));
}

export function levelFor(xp: number): number {
  let l = 1;
  while (xpForLevel(l + 1) <= xp && l < 99) l++;
  return l;
}

/** Mise maximum par position selon le niveau. */
const MAX_BETS = [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
export function maxBetFor(level: number): number {
  return MAX_BETS[Math.min(level - 1, MAX_BETS.length - 1)];
}

/** Titres de niveau, affichés dans la salle et les stats. */
const LEVEL_TITLES = [
  'NOVICE',
  'PARIEUR',
  'HABITUÉ',
  'ROUTARD',
  'FLAMBEUR',
  'GROS JOUEUR',
  'REQUIN',
  'BARON DU JEU',
  'LÉGENDE',
  'ROI DU GRAND BLUFF',
  'EMPEREUR DU TAPIS',
  'LE PATRON VOUS CRAINT',
  'MYTHE DU PIXEL',
];
export function levelTitle(l: number): string {
  return LEVEL_TITLES[Math.min(l - 1, LEVEL_TITLES.length - 1)];
}

export function level(): number {
  return levelFor(profile.xp);
}

/** Salle VIP : niveau 8 requis, et l'interrupteur dans la salle. */
export function vipActive(): boolean {
  return settings.vip && level() >= 8;
}

/** Tout se mise ×10 en salle VIP. */
export function vipMult(): number {
  return vipActive() ? 10 : 1;
}

export function maxBet(): number {
  return maxBetFor(level()) * vipMult();
}

/** Progression vers le niveau suivant, dans [0, 1]. */
export function levelProgress(): number {
  const l = level();
  const a = xpForLevel(l);
  const b = xpForLevel(l + 1);
  return Math.min(1, (profile.xp - a) / Math.max(1, b - a));
}

export function grant(n: number): void {
  profile.chips += n;
  save();
}

/** Débite si possible. Renvoie false sans rien changer sinon. */
export function spend(n: number): boolean {
  if (n <= 0 || profile.chips < n) return false;
  profile.chips -= n;
  save();
  return true;
}

/** Victoires d'affilée, tous jeux confondus (la flamme de la barre du haut). */
let streak = 0;

export function winStreak(): number {
  return streak;
}

export interface ResultInfo {
  /** Niveaux gagnés pendant cette résolution (0 la plupart du temps). */
  levelsGained: number;
  newLevel: number;
}

/**
 * Enregistre le résultat d'une partie : stats, XP, meilleur gain.
 * `wagered` = total misé (déjà débité), `returned` = total rendu (déjà crédité).
 */
export function registerResult(game: GameId, wagered: number, returned: number): ResultInfo {
  const before = level();
  const st = profile.stats[game];
  st.played += 1;
  st.wagered += wagered;
  st.net += returned - wagered;
  if (returned > wagered) {
    st.won += 1;
    streak += 1;
    const gain = returned - wagered;
    if (gain > profile.bestWin) profile.bestWin = gain;
  } else if (returned < wagered) {
    streak = 0;
  }
  // La machine à sous et le grattage ne rapportent que la moitié de l'XP :
  // leurs tours sont trop rapides pour peser autant qu'une main jouée.
  profile.xp += game === 'slots' || game === 'scratch' ? Math.round(wagered / 2) : wagered;
  const after = level();
  save();
  return { levelsGained: after - before, newLevel: after };
}
