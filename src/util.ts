// Petites briques partagées : interpolation, easing, séquenceur, compteur roulant.

export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function easeInCubic(t: number): number {
  return t * t * t;
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Point d'une courbe de Bézier quadratique. */
export function qBezier(a: number, c: number, b: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * c + t * t * b;
}

/** Séquenceur d'événements différés (les animations de donne, de paiement…). */
export class Scheduler {
  private items: { t: number; fn: () => void }[] = [];

  after(delay: number, fn: () => void): void {
    this.items.push({ t: delay, fn });
  }

  clear(): void {
    this.items.length = 0;
  }

  get pending(): boolean {
    return this.items.length > 0;
  }

  update(dt: number): void {
    for (const it of this.items) it.t -= dt;
    // On copie avant d'exécuter : un fn peut replanifier.
    const due = this.items.filter((i) => i.t <= 0);
    this.items = this.items.filter((i) => i.t > 0);
    for (const it of due) it.fn();
  }
}

/** Compteur qui roule vers sa cible (affichage satisfaisant des gains). */
export class Roller {
  shown: number;
  target: number;
  /** Vitesse de convergence (fraction par seconde ×). */
  speed = 7;

  constructor(v = 0) {
    this.shown = v;
    this.target = v;
  }

  set(v: number): void {
    this.target = v;
  }

  snap(v: number): void {
    this.shown = v;
    this.target = v;
  }

  update(dt: number): void {
    const d = this.target - this.shown;
    if (Math.abs(d) < 0.6) this.shown = this.target;
    else this.shown += d * Math.min(1, dt * this.speed);
  }

  get value(): number {
    return Math.round(this.shown);
  }

  get rolling(): boolean {
    return this.shown !== this.target;
  }
}

/** Format français : 12 345. */
export function fmtChips(n: number): string {
  const s = Math.floor(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (n < 0 ? '-' : '') + s;
}
