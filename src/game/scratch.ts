// Jeu à gratter : l'issue est tirée D'ABORD (table de lots), la grille est
// construite ensuite — trois symboles identiques gagnent, jamais par accident.
// Les grilles perdantes placent deux paires (dont une de gros lot) : le
// frisson du « il en manquait un » est fabriqué exprès, comme les vrais tickets.

import { weighted, rint, shuffle } from '../rng';
import { PAL } from '../palette';

export interface ScratchSymbol {
  /** Glyphe dessiné dans la case (la police bitmap le connaît). */
  ch: string;
  name: string;
  /** Multiplicateur du prix du ticket. */
  mult: number;
  color: string;
}

export const SCRATCH_SYMBOLS: ScratchSymbol[] = [
  { ch: '¤', name: 'PIÈCE', mult: 1, color: PAL.creamShade },
  { ch: '♣', name: 'TRÈFLE', mult: 2, color: PAL.green },
  { ch: '♦', name: 'CARREAU', mult: 3, color: PAL.cyan },
  { ch: '♥', name: 'CŒUR', mult: 5, color: PAL.red },
  { ch: '♠', name: 'PIQUE', mult: 10, color: PAL.violet },
  { ch: '★', name: 'ÉTOILE', mult: 20, color: PAL.yellow },
  { ch: '7', name: 'SEPT', mult: 50, color: PAL.orange },
  { ch: 'GB', name: 'LE BLUFF', mult: 200, color: PAL.gold },
];

/** Gammes de tickets : le prix monte avec le niveau (et ×10 en salle VIP). */
export interface ScratchTier {
  name: string;
  price: number;
  minLevel: number;
  color: string;
  dark: string;
}

export const SCRATCH_TIERS: ScratchTier[] = [
  { name: 'CUIVRE', price: 20, minLevel: 1, color: PAL.orange, dark: PAL.woodLight },
  { name: 'ARGENT', price: 100, minLevel: 3, color: PAL.grayLight, dark: PAL.gray },
  { name: 'OR', price: 500, minLevel: 6, color: PAL.gold, dark: PAL.goldDark },
  { name: 'PLATINE', price: 2500, minLevel: 8, color: PAL.cyan, dark: PAL.blue },
];

/** Table des lots : v = index du symbole gagnant, -1 = perdu. RTP ≈ 90 %. */
const OUTCOMES: { w: number; v: number }[] = [
  { w: 0.6683, v: -1 },
  { w: 0.16, v: 0 }, // ×1
  { w: 0.09, v: 1 }, // ×2
  { w: 0.04, v: 2 }, // ×3
  { w: 0.025, v: 3 }, // ×5
  { w: 0.01, v: 4 }, // ×10
  { w: 0.005, v: 5 }, // ×20
  { w: 0.0015, v: 6 }, // ×50
  { w: 0.0002, v: 7 }, // ×200
];

export interface ScratchGrid {
  /** Neuf index de symboles, ligne par ligne. */
  cells: number[];
  /** Index du symbole gagnant (présent 3 fois), ou -1. */
  win: number;
}

export function generateScratch(): ScratchGrid {
  const win = weighted(OUTCOMES);
  const cells: number[] = [];
  const counts = new Array(SCRATCH_SYMBOLS.length).fill(0);
  if (win >= 0) {
    cells.push(win, win, win);
    counts[win] = 3;
  } else {
    // Deux paires, dont une de gros lot : la défaite doit se frôler.
    const high = 4 + rint(0, 3);
    let low = rint(0, 3);
    cells.push(high, high, low, low);
    counts[high] = 2;
    counts[low] = 2;
  }
  // Remplissage sans jamais créer un troisième exemplaire par accident.
  while (cells.length < 9) {
    const s = rint(0, SCRATCH_SYMBOLS.length - 1);
    const cap = s === win ? 3 : 2;
    if (counts[s] >= cap) continue;
    counts[s]++;
    cells.push(s);
  }
  return { cells: shuffle(cells), win };
}
