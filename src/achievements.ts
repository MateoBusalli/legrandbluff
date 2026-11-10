// Succès : débloqués une fois pour toutes, annoncés par un toast.

import { profile, save } from './save';
import { toast } from './render/toast';
import { sfx } from './audio/sfx';

export interface AchDef {
  id: string;
  name: string;
  desc: string;
}

export const ACH_DEFS: AchDef[] = [
  { id: 'first-bet', name: 'PREMIÈRE MISE', desc: 'Poser son premier jeton' },
  { id: 'bj-natural', name: 'BLACKJACK !', desc: "As + figure d'entrée de jeu" },
  { id: 'bj-charlie', name: 'CINQ CARTES', desc: 'Gagner avec 5 cartes ou plus' },
  { id: 'roulette-plein', name: 'NUMÉRO PLEIN', desc: 'Toucher un numéro plein' },
  { id: 'roulette-serie', name: 'MAIN CHAUDE', desc: '3 tours gagnants de suite' },
  { id: 'roulette-cheval', name: 'À CHEVAL !', desc: 'Gagner à cheval ou en carré' },
  { id: 'streak-5', name: 'EN FEU', desc: "5 victoires d'affilée, tous jeux" },
  { id: 'vip-entry', name: 'HAUTE SOCIÉTÉ', desc: 'Entrer en salle VIP' },
  { id: 'ticket-win', name: 'LE QUINTÉ', desc: 'Toucher le quinté du jour' },
  { id: 'poker-full', name: 'FULL HOUSE', desc: 'Full ou mieux au poker' },
  { id: 'poker-royal', name: 'QUINTE ROYALE', desc: 'La main parfaite' },
  { id: 'gamble-3', name: 'TÊTE BRÛLÉE', desc: '3 quitte-ou-double de suite' },
  { id: 'holdem-pot', name: 'PREMIER POT', desc: "Gagner un pot au hold'em" },
  { id: 'holdem-allin', name: 'TAPIS !', desc: 'Gagner un abattage à tapis' },
  { id: 'slots-jackpot', name: '777', desc: 'Jackpot à la machine' },
  { id: 'annexe', name: 'CURIEUX', desc: "Pousser la porte de l'annexe" },
  { id: 'scratch-big', name: 'SOUS LA POUSSIÈRE', desc: '×20 ou plus au grattage' },
  { id: 'scratch-gold', name: 'BILLET EN OR', desc: 'Le ×200 du grattage' },
  { id: 'race-win', name: 'PREMIER GALOP', desc: 'Toucher un gagnant aux courses' },
  { id: 'race-outsider', name: 'OUTSIDER', desc: 'Gagner avec une cote de 8 ou plus' },
  { id: 'dice-three', name: 'TROIS SUR TROIS', desc: 'Trois dés sur votre numéro' },
  { id: 'dice-triple', name: 'LE TRIPLE', desc: 'Toucher la case TRIPLE de la cage' },
  { id: 'high-roller', name: 'FLAMBEUR', desc: "Miser 1 000 d'un coup" },
  { id: 'rich', name: 'GROSSE CAISSE', desc: 'Atteindre 10 000 jetons' },
  { id: 'level-5', name: 'HABITUÉ', desc: 'Atteindre le niveau 5' },
  { id: 'level-10', name: 'PILIER DU GRAND BLUFF', desc: 'Atteindre le niveau 10' },
  { id: 'broke', name: 'LESSIVÉ', desc: 'Emprunter au patron' },
];

export function unlock(id: string): void {
  if (profile.ach[id]) return;
  const def = ACH_DEFS.find((d) => d.id === id);
  if (!def) return;
  profile.ach[id] = true;
  save();
  toast('★ SUCCÈS : ' + def.name, def.desc);
  sfx.achievement();
}

export function achCount(): [number, number] {
  return [Object.keys(profile.ach).length, ACH_DEFS.length];
}

/** Vérifications transverses, à appeler après chaque résolution. */
export function checkGlobals(newLevel: number): void {
  if (profile.chips >= 10000) unlock('rich');
  if (newLevel >= 5) unlock('level-5');
  if (newLevel >= 10) unlock('level-10');
}
