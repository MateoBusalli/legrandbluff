// Palette unique du jeu. Toute couleur utilisée doit venir d'ici.
export const PAL = {
  black: '#07060a',
  night0: '#0f0c16',
  night1: '#181322',
  night2: '#241d31',
  night3: '#322a44',

  woodDark: '#2b1810',
  wood: '#4a2a1a',
  woodLight: '#6e4226',
  woodHi: '#9a6436',

  feltDark: '#0a2619',
  felt: '#103827',
  feltLight: '#164b34',
  feltLamp: '#1e6143',

  vfeltDark: '#1f0b30',
  vfelt: '#2c1242',
  vfeltLight: '#381a52',
  vfeltLamp: '#4b2a6e',

  cream: '#f3e9cf',
  creamShade: '#c9b791',
  white: '#ffffff',
  gray: '#6b6878',
  grayLight: '#aeaabb',
  ink: '#1d2140',

  red: '#d9323e',
  redDark: '#7f1a26',
  orange: '#f0862a',
  yellow: '#fad64b',
  gold: '#e8ae2c',
  goldDark: '#9c6418',
  cyan: '#5fd6f7',
  blue: '#2c6cc0',
  violet: '#a556e6',
  violetDark: '#4f2788',
  pink: '#f26bd8',
  green: '#6ee06e',
  greenDark: '#2a7a3a',
  ghost: '#c6d6f2',
} as const;

export type ColorName = keyof typeof PAL;

/** Couleurs des enseignes de cartes (♥ ♦ ♠ ♣) sur fond crème — jeu 4 couleurs, lisible. */
export const SUIT_COLORS: readonly string[] = [PAL.red, PAL.blue, PAL.ink, PAL.greenDark];

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
