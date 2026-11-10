// Profil du joueur, persisté en localStorage. Une seule source de vérité : `profile`.

import { SAVE_KEY, START_CHIPS } from './config';

export interface GameStats {
  /** Parties jouées (mains, tours, tirages…). */
  played: number;
  /** Parties gagnées. */
  won: number;
  /** Total misé. */
  wagered: number;
  /** Gain net (retours - mises). */
  net: number;
}

export type GameId = 'bj' | 'roulette' | 'poker' | 'slots' | 'holdem' | 'scratch' | 'race' | 'dice';

/** Une mission du jour (générée par game/missions.ts). */
export interface MissionSave {
  kind: string;
  label: string;
  short: string;
  goal: number;
  progress: number;
  reward: number;
  done: boolean;
  /** Mission dorée : débloquée quand les trois du jour sont faites. */
  golden?: boolean;
}

export interface Profile {
  v: 1;
  chips: number;
  xp: number;
  bestWin: number;
  bailouts: number;
  daily: { last: string; streak: number };
  ach: Record<string, true>;
  stats: Record<GameId, GameStats>;
  missions: { date: string; list: MissionSave[] };
  /** Jackpot progressif de la machine à sous. */
  jackpot: number;
  /** Quinté du jour : cinq numéros de roulette gratuits. */
  ticket: { date: string; numbers: number[]; won: boolean };
}

function freshStats(): GameStats {
  return { played: 0, won: 0, wagered: 0, net: 0 };
}

function fresh(): Profile {
  return {
    v: 1,
    chips: START_CHIPS,
    xp: 0,
    bestWin: 0,
    bailouts: 0,
    daily: { last: '', streak: 0 },
    ach: {},
    stats: {
      bj: freshStats(),
      roulette: freshStats(),
      poker: freshStats(),
      slots: freshStats(),
      holdem: freshStats(),
      scratch: freshStats(),
      race: freshStats(),
      dice: freshStats(),
    },
    missions: { date: '', list: [] },
    jackpot: 1000,
    ticket: { date: '', numbers: [], won: false },
  };
}

function load(): Profile {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Profile;
      if (p && p.v === 1 && typeof p.chips === 'number') {
        // Complète les champs manquants d'une vieille sauvegarde.
        const base = fresh();
        return { ...base, ...p, daily: { ...base.daily, ...p.daily }, stats: { ...base.stats, ...p.stats } };
      }
    }
  } catch {
    // Sauvegarde corrompue : on repart à zéro plutôt que de planter.
  }
  return fresh();
}

export const profile: Profile = load();

export function save(): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(profile));
  } catch {
    // Stockage indisponible : la partie continue en mémoire.
  }
}

/** Repart de zéro (le bouton des options recharge la page ensuite). */
export function resetProfile(): void {
  Object.assign(profile, fresh());
  save();
}

/** Date locale AAAA-MM-JJ (pour le bonus quotidien). */
export function todayKey(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const j = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${j}`;
}
