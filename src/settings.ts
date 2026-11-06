// Réglages, persistés séparément du profil.

import { SETTINGS_KEY } from './config';

export interface Settings {
  volume: number;
  muted: boolean;
  music: boolean;
  /** Secousses d'écran. */
  shake: boolean;
  /** Mode rapide : animations de jeu accélérées (×1,6). */
  fast: boolean;
  /** Animations abusées (façon CloverPit) : gel d'image, coup de zoom, ondes de choc. */
  juice: boolean;
  /** Pseudo du duel en ligne, retenu d'une fois sur l'autre. */
  pseudo: string;
  /** Salle VIP (niveau 8+) : mises ×10, tapis pourpre. */
  vip: boolean;
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>;
      return {
        volume: typeof s.volume === 'number' ? s.volume : 0.8,
        muted: !!s.muted,
        music: s.music !== false,
        shake: s.shake !== false,
        fast: !!s.fast,
        juice: s.juice !== false,
        pseudo: typeof s.pseudo === 'string' ? s.pseudo : '',
        vip: !!s.vip,
      };
    }
  } catch {
    // Sauvegarde illisible : on repart des valeurs par défaut.
  }
  return { volume: 0.8, muted: false, music: true, shake: true, fast: false, juice: true, pseudo: '', vip: false };
}

export const settings: Settings = load();

export function saveSettings(): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Stockage indisponible : tant pis.
  }
}
