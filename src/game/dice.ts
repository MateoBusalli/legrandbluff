// La cage aux dés (chuck-a-luck) : trois dés, mises sur un numéro (payé 1:1
// par dé qui le montre) ou sur le TRIPLE (30 contre 1).

/** Clés de mise : '1'..'6' ou 'triple'. */
export type DiceSpot = '1' | '2' | '3' | '4' | '5' | '6' | 'triple';

/** Retour total (mise comprise) d'une mise sur un spot pour un tirage donné. */
export function diceReturn(spot: DiceSpot, amount: number, dice: number[]): number {
  if (spot === 'triple') {
    return dice[0] === dice[1] && dice[1] === dice[2] ? amount * 31 : 0;
  }
  const n = Number(spot);
  const c = dice.filter((d) => d === n).length;
  return c > 0 ? amount * (1 + c) : 0;
}
