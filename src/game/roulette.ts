// Roulette européenne : ordre de la roue, rouges, types de mises, paiements.

/** Ordre physique des cases sur une roue européenne (sens horaire). */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7,
  28, 12, 35, 3, 26,
];

export const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export function numberColor(n: number): 'green' | 'red' | 'black' {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

export type BetSpot =
  | { kind: 'num'; n: number }
  | { kind: 'split'; a: number; b: number }
  | { kind: 'corner'; ns: [number, number, number, number] }
  | { kind: 'red' }
  | { kind: 'black' }
  | { kind: 'even' }
  | { kind: 'odd' }
  | { kind: 'low' }
  | { kind: 'high' }
  | { kind: 'dozen'; i: number }
  | { kind: 'col'; i: number };

export function spotKey(s: BetSpot): string {
  if (s.kind === 'num') return 'n' + s.n;
  if (s.kind === 'split') return 's' + s.a + '-' + s.b;
  if (s.kind === 'corner') return 'q' + s.ns.join('-');
  if (s.kind === 'dozen') return 'd' + s.i;
  if (s.kind === 'col') return 'c' + s.i;
  return s.kind;
}

export function spotLabel(s: BetSpot): string {
  switch (s.kind) {
    case 'num':
      return 'NUMÉRO ' + s.n;
    case 'split':
      return 'À CHEVAL ' + s.a + '-' + s.b;
    case 'corner':
      return 'CARRÉ ' + s.ns.join('-');
    case 'red':
      return 'ROUGE';
    case 'black':
      return 'NOIR';
    case 'even':
      return 'PAIR';
    case 'odd':
      return 'IMPAIR';
    case 'low':
      return '1 À 18';
    case 'high':
      return '19 À 36';
    case 'dozen':
      return ['1ʳᵉ', '2ᵉ', '3ᵉ'][s.i] + ' DOUZAINE';
    case 'col':
      return 'COLONNE';
  }
}

/** Multiplicateur du retour total (mise comprise) : plein 36×, à cheval 18×,
 *  carré 9×, douzaine/colonne 3×, chances simples 2×. */
export function payoutMult(s: BetSpot): number {
  if (s.kind === 'num') return 36;
  if (s.kind === 'split') return 18;
  if (s.kind === 'corner') return 9;
  if (s.kind === 'dozen' || s.kind === 'col') return 3;
  return 2;
}

/** La mise gagne-t-elle sur le numéro sorti ? (le zéro fait perdre toutes les chances simples) */
export function spotWins(s: BetSpot, n: number): boolean {
  switch (s.kind) {
    case 'num':
      return s.n === n;
    case 'split':
      return s.a === n || s.b === n;
    case 'corner':
      return s.ns.includes(n);
    case 'red':
      return n > 0 && RED_NUMBERS.has(n);
    case 'black':
      return n > 0 && !RED_NUMBERS.has(n);
    case 'even':
      return n > 0 && n % 2 === 0;
    case 'odd':
      return n % 2 === 1;
    case 'low':
      return n >= 1 && n <= 18;
    case 'high':
      return n >= 19;
    case 'dozen':
      return n >= 1 + 12 * s.i && n <= 12 + 12 * s.i;
    case 'col':
      // i = 0 pour la rangée du haut (3, 6, 9…), 2 pour celle du bas (1, 4, 7…).
      return n > 0 && (n - 1) % 3 === 2 - s.i;
  }
}
