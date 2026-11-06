// Cartes à jouer : types, sabot, valeurs. Tout l'aléa vient de rng.ts (honnête).

import { shuffle } from '../rng';

/** 0 = ♥, 1 = ♦, 2 = ♠, 3 = ♣. */
export type Suit = 0 | 1 | 2 | 3;

export interface Card {
  /** 1 (as) à 13 (roi). */
  r: number;
  s: Suit;
}

export const SUIT_CH = ['♥', '♦', '♠', '♣'] as const;

/** Libellés français : V/D/R pour valet, dame, roi. */
export function rankLabel(r: number): string {
  if (r === 1) return 'A';
  if (r === 11) return 'V';
  if (r === 12) return 'D';
  if (r === 13) return 'R';
  return String(r);
}

export function newDeck(): Card[] {
  const d: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) d.push({ r, s: s as Suit });
  return d;
}

/** Sabot multi-jeux avec remélange automatique. */
export class Shoe {
  private cards: Card[] = [];
  readonly decks: number;

  constructor(decks = 6) {
    this.decks = decks;
    this.reshuffle();
  }

  reshuffle(): void {
    this.cards = [];
    for (let i = 0; i < this.decks; i++) this.cards.push(...newDeck());
    shuffle(this.cards);
  }

  draw(): Card {
    if (this.cards.length === 0) this.reshuffle();
    return this.cards.pop()!;
  }

  get remaining(): number {
    return this.cards.length;
  }
}

// ---------------------------------------------------------------------------
// Blackjack

/** Meilleure valeur d'une main de blackjack (l'as vaut 11 si ça passe). */
export function bjValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.r === 1) {
      aces++;
      total += 1;
    } else total += Math.min(10, c.r);
  }
  if (aces > 0 && total + 10 <= 21) return { total: total + 10, soft: true };
  return { total, soft: false };
}

export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && bjValue(cards).total === 21;
}

// ---------------------------------------------------------------------------
// Poker (évaluation d'une main de 5 cartes, pour le vidéo poker)

export type PokerRank =
  | 'none'
  | 'jacks'
  | 'twoPair'
  | 'trips'
  | 'straight'
  | 'flush'
  | 'full'
  | 'quads'
  | 'straightFlush'
  | 'royal';

export function evalPoker(cards: Card[]): PokerRank {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.r, (counts.get(c.r) ?? 0) + 1);
  const byCount = [...counts.values()].sort((a, b) => b - a);
  const flush = cards.every((c) => c.s === cards[0].s);

  // Quinte : valeurs uniques consécutives, l'as compte haut (14) ou bas (A-2-3-4-5).
  let straight = false;
  let royal = false;
  if (counts.size === 5) {
    const vals = [...counts.keys()].map((r) => (r === 1 ? 14 : r)).sort((a, b) => a - b);
    if (vals[4] - vals[0] === 4) {
      straight = true;
      royal = vals[0] === 10;
    } else if (vals.join(',') === '2,3,4,5,14') straight = true;
  }

  if (straight && flush) return royal ? 'royal' : 'straightFlush';
  if (byCount[0] === 4) return 'quads';
  if (byCount[0] === 3 && byCount[1] === 2) return 'full';
  if (flush) return 'flush';
  if (straight) return 'straight';
  if (byCount[0] === 3) return 'trips';
  if (byCount[0] === 2 && byCount[1] === 2) return 'twoPair';
  if (byCount[0] === 2) {
    // Paire payée : valets ou mieux (V, D, R, A).
    for (const [r, n] of counts) if (n === 2 && (r === 1 || r >= 11)) return 'jacks';
  }
  return 'none';
}
