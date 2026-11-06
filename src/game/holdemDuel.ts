// Duel hold'em en ligne : moteur de main AUTORITAIRE, données pures.
// Seul l'hôte le fait tourner ; l'invité ne voit que des instantanés orientés
// (« vous / lui ») et renvoie ses actions. Le tableau est tiré d'avance, révélé
// rue par rue.

import { newDeck, type Card } from './deck';
import { shuffle } from '../rng';
import { bestOf, CAT_NAMES } from './holdem';

export type DuelAction = 'fold' | 'check' | 'call' | 'raise' | 'allin';

export const DUEL_STACK_BB = 20;

export interface DuelHand {
  holes: [Card[], Card[]];
  /** Les 5 cartes du tableau, tirées d'avance. */
  full: Card[];
  /** Combien sont visibles (0, 3, 4, 5). */
  revealed: number;
  street: number;
  /** Rues déjà encaissées. */
  pot: number;
  bets: [number, number];
  stacks: [number, number];
  acted: [boolean, boolean];
  raises: number;
  dealer: 0 | 1;
  toAct: 0 | 1;
  folded: 0 | 1 | null;
}

function r5(n: number): number {
  return Math.max(5, Math.round(n / 5) * 5);
}

export function commit(h: DuelHand, p: 0 | 1, amount: number): number {
  const amt = Math.min(amount, h.stacks[p]);
  h.stacks[p] -= amt;
  h.bets[p] += amt;
  return amt;
}

export function newDuelHand(bb: number, dealer: 0 | 1): DuelHand {
  const deck = shuffle(newDeck());
  const h: DuelHand = {
    holes: [
      [deck.pop()!, deck.pop()!],
      [deck.pop()!, deck.pop()!],
    ],
    full: [deck.pop()!, deck.pop()!, deck.pop()!, deck.pop()!, deck.pop()!],
    revealed: 0,
    street: 0,
    pot: 0,
    bets: [0, 0],
    stacks: [bb * DUEL_STACK_BB, bb * DUEL_STACK_BB],
    acted: [false, false],
    raises: 0,
    dealer,
    toAct: dealer,
    folded: null,
  };
  // Blindes : le donneur paie la petite et parle en premier préflop.
  commit(h, dealer, bb / 2);
  commit(h, (1 - dealer) as 0 | 1, bb);
  return h;
}

export function toCall(h: DuelHand, p: 0 | 1): number {
  return Math.max(0, h.bets[1 - p] - h.bets[p]);
}

export function potTotal(h: DuelHand): number {
  return h.pot + h.bets[0] + h.bets[1];
}

/** Taille de mise commune hôte/invité : environ deux tiers du pot. */
export function betSize(h: DuelHand, bb: number): number {
  return r5(Math.max(bb, potTotal(h) * 0.66));
}

export function canRaise(h: DuelHand, p: 0 | 1): boolean {
  return h.raises < 4 && h.stacks[p] > toCall(h, p);
}

export type StepResult = 'turn' | 'street-end' | 'runout' | 'fold';

/** Applique une action du joueur `p`. Le tempo (pauses, révélations) reste à la scène. */
export function applyAction(h: DuelHand, p: 0 | 1, a: DuelAction, bb: number): StepResult {
  const o = (1 - p) as 0 | 1;
  if (a === 'fold') {
    h.folded = p;
    return 'fold';
  }
  if (a === 'check' || a === 'call') {
    commit(h, p, toCall(h, p));
    h.acted[p] = true;
  } else if (a === 'raise') {
    commit(h, p, toCall(h, p) + betSize(h, bb));
    h.raises++;
    h.acted[p] = true;
    h.acted[o] = false;
  } else {
    commit(h, p, h.stacks[p]);
    h.acted[p] = true;
    if (h.bets[p] > h.bets[o]) h.acted[o] = false;
  }
  const settled = h.bets[0] === h.bets[1];
  const allin = h.stacks[0] === 0 || h.stacks[1] === 0;
  if (settled && h.acted[0] && h.acted[1]) return allin ? 'runout' : 'street-end';
  h.toAct = o;
  return 'turn';
}

/** Encaisse la rue et révèle la suivante. */
export function closeStreet(h: DuelHand): 'showdown' | 'next' {
  h.pot += h.bets[0] + h.bets[1];
  h.bets = [0, 0];
  h.acted = [false, false];
  h.raises = 0;
  if (h.street >= 3) return 'showdown';
  h.street++;
  h.revealed = h.street === 1 ? 3 : h.revealed + 1;
  h.toAct = (1 - h.dealer) as 0 | 1;
  return 'next';
}

export function duelShowdown(h: DuelHand): { winner: 0 | 1 | -1; names: [string, string] } {
  const board = h.full;
  const a = bestOf([...h.holes[0], ...board]);
  const b = bestOf([...h.holes[1], ...board]);
  const winner = a.score > b.score ? 0 : b.score > a.score ? 1 : -1;
  return { winner, names: [CAT_NAMES[a.cat], CAT_NAMES[b.cat]] };
}

// ---------------------------------------------------------------------------
// Instantané orienté, le seul langage que parle l'invité.

export interface DuelResult {
  /** Ce qui te revient (déjà dans le pot). */
  returned: number;
  net: number;
  label: string;
  win: boolean;
  /** L'abattage s'est joué à tapis. */
  allin?: boolean;
}

export interface DuelSnap {
  /** lobby : l'hôte choisit la blinde · acting : quelqu'un parle · pause : donne/révélation · end : main réglée. */
  phase: 'lobby' | 'acting' | 'pause' | 'end';
  handNo: number;
  bb: number;
  street: number;
  board: Card[];
  yourHole: Card[];
  /** Ses cartes, révélées au tapis ou à l'abattage seulement. */
  hisHole: Card[] | null;
  pot: number;
  yourBet: number;
  hisBet: number;
  yourStack: number;
  hisStack: number;
  toAct: 'you' | 'him' | null;
  /** La relance est-elle encore permise (4 max par rue) ? */
  canRaise: boolean;
  dealerYou: boolean;
  msg: string;
  result?: DuelResult;
  /** L'autre a déjà cliqué REJOUER. */
  againHim?: boolean;
}
