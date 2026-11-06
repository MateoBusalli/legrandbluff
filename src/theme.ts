// Thème des tables : feutrine verte en salle normale, pourpre en salle VIP.

import { PAL } from './palette';
import { vipActive } from './economy';

export interface FeltSet {
  felt: string;
  light: string;
  dark: string;
  lamp: string;
}

export function felts(): FeltSet {
  if (vipActive()) return { felt: PAL.vfelt, light: PAL.vfeltLight, dark: PAL.vfeltDark, lamp: PAL.vfeltLamp };
  return { felt: PAL.felt, light: PAL.feltLight, dark: PAL.feltDark, lamp: PAL.feltLamp };
}
