// Texas hold'em : évaluateur complet (catégorie + départage) et cerveau du patron.
// Tout est comparable par un simple nombre : catégorie puis kickers en base 15.

import type { Card } from './deck';

/** L'as compte haut partout ici. */
function hi(r: number): number {
  return r === 1 ? 14 : r;
}

export const CAT_NAMES = [
  'CARTE HAUTE',
  'PAIRE',
  'DOUBLE PAIRE',
  'BRELAN',
  'QUINTE',
  'COULEUR',
  'FULL',
  'CARRÉ',
  'QUINTE FLUSH',
];

/** Score comparable d'une main de 5 cartes exactement. */
export function score5(cards: Card[]): number {
  const rs = cards.map((c) => hi(c.r)).sort((a, b) => b - a);
  const counts = new Map<number, number>();
  for (const r of rs) counts.set(r, (counts.get(r) ?? 0) + 1);
  const flush = cards.every((c) => c.s === cards[0].s);

  let straightTop = 0;
  if (counts.size === 5) {
    if (rs[0] - rs[4] === 4) straightTop = rs[0];
    else if (rs.join(',') === '14,5,4,3,2') straightTop = 5; // la roue
  }

  // Groupes triés par (taille, rang) décroissants : [[3, r], [2, r]]…
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  let cat: number;
  let t: number[];
  if (straightTop && flush) {
    cat = 8;
    t = [straightTop];
  } else if (groups[0][1] === 4) {
    cat = 7;
    t = [groups[0][0], groups[1][0]];
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    cat = 6;
    t = [groups[0][0], groups[1][0]];
  } else if (flush) {
    cat = 5;
    t = rs;
  } else if (straightTop) {
    cat = 4;
    t = [straightTop];
  } else if (groups[0][1] === 3) {
    cat = 3;
    t = [groups[0][0], groups[1][0], groups[2][0]];
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    cat = 2;
    t = [groups[0][0], groups[1][0], groups[2][0]];
  } else if (groups[0][1] === 2) {
    cat = 1;
    t = [groups[0][0], groups[1][0], groups[2][0], groups[3][0]];
  } else {
    cat = 0;
    t = rs;
  }

  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 15 + (t[i] ?? 0);
  return v;
}

/** Meilleure main de 5 cartes parmi 5, 6 ou 7 cartes. */
export function bestOf(cards: Card[]): { score: number; cat: number } {
  const n = cards.length;
  let best = -1;
  if (n === 5) {
    best = score5(cards);
  } else if (n === 6) {
    for (let i = 0; i < 6; i++) {
      const s = score5(cards.filter((_, k) => k !== i));
      if (s > best) best = s;
    }
  } else {
    for (let i = 0; i < 7; i++) {
      for (let j = i + 1; j < 7; j++) {
        const s = score5(cards.filter((_, k) => k !== i && k !== j));
        if (s > best) best = s;
      }
    }
  }
  return { score: best, cat: Math.floor(best / Math.pow(15, 5)) };
}

/** Force préflop dans [0, 1] (inspirée de la formule de Chen, simplifiée). */
export function preflopStrength(a: Card, b: Card): number {
  const r1 = hi(a.r);
  const r2 = hi(b.r);
  const high = Math.max(r1, r2);
  let s = (high / 14) * 0.38;
  if (r1 === r2) s = 0.52 + (r1 / 14) * 0.42;
  if (a.s === b.s) s += 0.07;
  const gap = Math.abs(r1 - r2);
  if (r1 !== r2 && gap <= 1) s += 0.06;
  else if (gap === 2) s += 0.02;
  if (Math.min(r1, r2) >= 10) s += 0.1;
  return Math.min(1, s);
}

/** Force de la main dans [0, 1] selon la rue (heuristique honnête, pas de triche). */
export function handStrength(hole: Card[], board: Card[]): number {
  if (board.length === 0) return preflopStrength(hole[0], hole[1]);
  const all = [...hole, ...board];
  const { score, cat } = bestOf(all);
  const inCat = (score % Math.pow(15, 5)) / Math.pow(15, 5);
  let s: number;
  if (cat >= 7) s = 0.97;
  else if (cat === 6) s = 0.92;
  else if (cat === 5) s = 0.86;
  else if (cat === 4) s = 0.8;
  else if (cat === 3) s = 0.72;
  else if (cat === 2) s = 0.6;
  else if (cat === 1) {
    // Paire : sa hauteur face au tableau compte.
    const boardTop = Math.max(...board.map((c) => hi(c.r)));
    const pairRank = Math.floor((score % Math.pow(15, 5)) / Math.pow(15, 4));
    s = pairRank >= boardTop ? 0.52 : 0.36;
  } else {
    s = 0.16 + (Math.max(hi(hole[0].r), hi(hole[1].r)) / 14) * 0.12;
  }
  s += inCat * 0.02;
  // Tirage couleur : quatre cartes d'une même enseigne avant la river.
  if (board.length < 5) {
    const suits = new Map<number, number>();
    for (const c of all) suits.set(c.s, (suits.get(c.s) ?? 0) + 1);
    if ([...suits.values()].some((n) => n === 4)) s = Math.max(s, 0.5) + 0.08;
  }
  return Math.min(1, s);
}

// ---------------------------------------------------------------------------
// Le cerveau du patron.

export interface AiContext {
  strength: number;
  toCall: number;
  pot: number;
  stack: number;
  bb: number;
  raisesThisStreet: number;
}

export type AiAction = { type: 'fold' | 'check' | 'call' | 'raise' | 'allin' };

export function aiDecide(c: AiContext): AiAction {
  const r = Math.random();
  const s = c.strength;
  if (c.toCall <= 0) {
    // Personne n'a misé : il peut frapper ou temporiser.
    if (s > 0.72) return r < 0.85 ? { type: 'raise' } : { type: 'check' }; // piège parfois
    if (s > 0.45 && r < 0.45) return { type: 'raise' };
    if (r < 0.1) return { type: 'raise' }; // bluff pur
    return { type: 'check' };
  }
  const potOdds = c.toCall / (c.pot + c.toCall);
  if (s > 0.85) {
    if (c.raisesThisStreet >= 3 || c.stack < c.toCall * 2.5) return { type: 'allin' };
    return { type: 'raise' };
  }
  if (s > 0.68 && c.raisesThisStreet < 3 && r < 0.5) return { type: 'raise' };
  if (s > potOdds + 0.1) return { type: 'call' };
  if (s > potOdds - 0.06 && r < 0.5) return { type: 'call' };
  if (r < 0.05 && c.raisesThisStreet < 2) return { type: 'raise' }; // bluff-relance rare
  // Petit appel bon marché de temps en temps.
  if (c.toCall <= c.bb && r < 0.4) return { type: 'call' };
  return { type: 'fold' };
}

/** Répliques du patron. */
export const PATRON_LINES = {
  raise: ['ON CORSE ?', 'TU SUIS ?', 'ÇA SENT LE ROUSSI.', 'VOYONS VOIR…'],
  allin: ['TOUT. MAINTENANT.', 'ASSEZ JOUÉ.'],
  fold: ['TROP RICHE POUR MOI.', 'PRENDS-LE.', 'HMPH.', 'CETTE FOIS, PASSE.'],
  win: ['LA MAISON GAGNE TOUJOURS.', 'MERCI POUR LES JETONS.', 'REVIENS QUAND TU VEUX.'],
  lose: ['BIEN JOUÉ… CETTE FOIS.', 'PROFITE.', 'TU AS EU CHAUD.'],
  call: ['JE REGARDE.', 'POURQUOI PAS.', 'MOUAIS.'],
} as const;
