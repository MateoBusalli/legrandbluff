// Aléa honnête : les tirages de cartes, roulette et rouleaux passent tous par ici.

/** Entier dans [a, b] inclus. */
export function rint(a: number, b: number): number {
  return a + Math.floor(Math.random() * (b - a + 1));
}

/** Flottant dans [a, b). */
export function rfloat(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Mélange de Fisher-Yates, en place. */
export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Tirage pondéré : reçoit [{w, v}], renvoie v. */
export function weighted<T>(items: readonly { w: number; v: T }[]): T {
  let total = 0;
  for (const it of items) total += it.w;
  let r = Math.random() * total;
  for (const it of items) {
    r -= it.w;
    if (r <= 0) return it.v;
  }
  return items[items.length - 1].v;
}
