// Ouverture et fermeture des fenêtres (overlay de la salle, confirmations).
// Un seul mouvement partagé : elles poussent depuis leur centre avec un léger dépassement.
// Recette reprise d'Overcue.

/** Durée d'ouverture d'une fenêtre (s). La fermeture est plus sèche. */
export const WINDOW_OPEN = 0.26;
export const WINDOW_CLOSE = 0.14;

/** Avancement d'une fenêtre vers `target` (0 fermé, 1 ouvert). */
export function stepWindow(t: number, target: number, dt: number): number {
  const speed = dt / (target > t ? WINDOW_OPEN : WINDOW_CLOSE);
  if (Math.abs(target - t) <= speed) return target;
  return t + Math.sign(target - t) * speed;
}

/** Dépassement : la fenêtre va un peu trop loin, puis se replace. */
function back(k: number): number {
  const u = k - 1;
  return 1 + u * u * (1.9 * u + 0.9);
}

export interface OpenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Rectangle d'une fenêtre à l'ouverture : elle s'ouvre surtout en hauteur. */
export function openRect(r: OpenRect, k: number): OpenRect {
  if (k >= 1) return r;
  const e = back(Math.max(0, k));
  const sx = 0.55 + 0.45 * e;
  const sy = 0.16 + 0.84 * e;
  const w = Math.round(r.w * sx);
  const h = Math.round(r.h * sy);
  return { x: Math.round(r.x + (r.w - w) / 2), y: Math.round(r.y + (r.h - h) / 2), w, h };
}

/** Opacité du contenu : il n'apparaît qu'une fois la fenêtre presque ouverte. */
export function contentAlpha(k: number): number {
  return Math.max(0, Math.min(1, (k - 0.55) / 0.35));
}
