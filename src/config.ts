// Constantes globales du jeu.

/** Résolution interne fixe, agrandie par un facteur entier (pixels nets). */
export const SCREEN = { width: 480, height: 270 } as const;

export const SAVE_KEY = 'tripot-save-v1';
export const SETTINGS_KEY = 'tripot-settings-v1';

/** Jetons offerts à la création du profil. */
export const START_CHIPS = 500;

/** Prêt du patron quand on est fauché. */
export const BAILOUT_AMOUNT = 100;
export const BAILOUT_THRESHOLD = 5;

/** Bonus quotidien : base + palier par jour de série, plafonné. */
export const DAILY_BASE = 200;
export const DAILY_STEP = 100;
export const DAILY_MAX = 1000;

/** Valeurs de jetons posables. */
export const CHIP_DENOMS = [1, 5, 25, 100, 500, 1000] as const;
