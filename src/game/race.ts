// Les courses : six canassons, des cotes affichées honnêtes (marge maison ~15 %),
// un gagnant tiré selon les vraies probabilités. L'animation suit le verdict,
// jamais l'inverse.

import { rfloat, rint, shuffle } from '../rng';
import { PAL } from '../palette';

export interface Runner {
  name: string;
  /** Couleur de casaque (jockey) — sert aussi d'identité visuelle. */
  silk: string;
  /** Robe du cheval. */
  coat: string;
  /** Probabilité réelle de victoire. */
  p: number;
  /** Cote affichée : gain = mise × cote. */
  cote: number;
}

const NAMES = [
  'OURAGAN II',
  'BELLE DE NUIT',
  'TONNERRE',
  'MISTRAL',
  "COUP D'ÉCLAT",
  'VIEUX BOURBON',
  'CASSE-PATTES',
  'FUSÉE DU NORD',
  'PETIT TROT',
  'GRAND GALOP',
  'BOUT DE SOUFFLE',
  'QUINTÉ SEC',
  'LA CRAVACHE',
  'PUR BLUFF',
  'SABOT DORÉ',
  'CRINIÈRE FOLLE',
  'JOLI CŒUR',
  'TROTTE-MENU',
  'BRIN DE PAILLE',
  'FEU FOLLET',
  'ROI DU TURF',
  'DEMI-SANG',
  'DERNIER VIRAGE',
  'FIER-À-BRAS',
];

const SILKS = [PAL.red, PAL.gold, PAL.cyan, PAL.green, PAL.violet, PAL.pink];
const COATS = [PAL.woodLight, PAL.woodHi, PAL.wood, PAL.gray, PAL.night3, PAL.creamShade];

/** Un nouveau plateau : six partants, poids cachés, cotes dérivées. */
export function makeField(): Runner[] {
  const names = shuffle([...NAMES]).slice(0, 6);
  const ws = names.map(() => Math.pow(rfloat(0.6, 1.65), 3));
  const total = ws.reduce((a, b) => a + b, 0);
  return names.map((name, i) => {
    const p = ws[i] / total;
    // Marge maison 15 % ; le plancher 1.2 ne peut pas rendre l'espérance > 1
    // (p plafonne vers 0.81 avec ces poids).
    const cote = Math.max(1.2, Math.min(20, Math.round((0.85 / p) * 10) / 10));
    return { name, silk: SILKS[i], coat: COATS[i], p, cote };
  });
}

/** Tire le gagnant selon les probabilités réelles. */
export function drawWinner(field: Runner[]): number {
  let r = Math.random();
  for (let i = 0; i < field.length; i++) {
    r -= field[i].p;
    if (r <= 0) return i;
  }
  return field.length - 1;
}

/**
 * Temps d'arrivée de chacun : le gagnant devant, un rival collé (photo finish
 * possible), le reste étalé derrière.
 */
export function finishTimes(n: number, winner: number): number[] {
  const t0 = rfloat(5.4, 6.2);
  const times = new Array(n).fill(0);
  times[winner] = t0;
  const others: number[] = [];
  for (let i = 0; i < n; i++) if (i !== winner) others.push(i);
  const rival = others[rint(0, others.length - 1)];
  for (const i of others) {
    times[i] = i === rival ? t0 + rfloat(0.03, 0.45) : t0 + rfloat(0.35, 2.4);
  }
  return times;
}
