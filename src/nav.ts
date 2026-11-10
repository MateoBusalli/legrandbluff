// Navigation entre scènes sans import circulaire : main.ts fournit l'implémentation.

export type SceneName =
  | 'lobby'
  | 'blackjack'
  | 'roulette'
  | 'poker'
  | 'slots'
  | 'holdem'
  | 'duelLobby'
  | 'duelHoldem'
  | 'annexe'
  | 'scratch'
  | 'race'
  | 'dice';

let navFn: (s: SceneName) => void = () => {};

export function setNav(fn: (s: SceneName) => void): void {
  navFn = fn;
}

export function go(s: SceneName): void {
  navFn(s);
}
