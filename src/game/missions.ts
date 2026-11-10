// Missions du jour : trois objectifs tirés de la date, récompenses en jetons.
// La progression est alimentée par settle() — chaque partie réglée passe par ici.

import { profile, save, todayKey, type GameId, type MissionSave } from '../save';
import { grant, level } from '../economy';
import { toast } from '../render/toast';
import { sfx } from '../audio/sfx';
import { fmtChips } from '../util';

type MissionKind =
  | 'bj-wins'
  | 'roul-spins'
  | 'poker-paid'
  | 'slots-spins'
  | 'holdem-pots'
  | 'scratch-tickets'
  | 'race-bets'
  | 'dice-rolls'
  | 'wager'
  | 'bigwin'
  | 'wins';

interface MissionDef {
  label: string;
  short: string;
  goal: number;
  reward: number;
}

/** Objectifs et récompenses, mis à l'échelle du niveau du joueur. */
function defs(lvl: number): Record<MissionKind, MissionDef> {
  const k = 1 + (lvl - 1) * 0.6;
  const rew = 100 + 50 * lvl;
  return {
    'bj-wins': { label: 'GAGNER 3 MAINS DE BLACKJACK', short: 'BLACKJACK', goal: 3, reward: rew },
    'roul-spins': { label: 'JOUER 5 TOURS DE ROULETTE', short: 'ROULETTE', goal: 5, reward: rew },
    'poker-paid': { label: 'FAIRE 3 MAINS PAYÉES AU POKER', short: 'POKER', goal: 3, reward: rew },
    'slots-spins': { label: 'LANCER 10 FOIS LA MACHINE', short: 'MACHINE', goal: 10, reward: rew },
    'holdem-pots': { label: "GAGNER 2 POTS AU HOLD'EM", short: "HOLD'EM", goal: 2, reward: rew },
    'scratch-tickets': { label: 'GRATTER 3 TICKETS', short: 'GRATTAGE', goal: 3, reward: rew },
    'race-bets': { label: 'JOUER 3 COURSES DE CANASSONS', short: 'COURSES', goal: 3, reward: rew },
    'dice-rolls': { label: 'LANCER 5 FOIS LA CAGE AUX DÉS', short: 'LA CAGE', goal: 5, reward: rew },
    wager: { label: 'MISER AU TOTAL', short: 'TOTAL MISÉ', goal: Math.round(40 * k) * 10, reward: rew },
    bigwin: { label: 'GAGNER EN UN SEUL COUP', short: 'GROS GAIN', goal: Math.round(15 * k) * 10, reward: rew * 2 },
    wins: { label: 'GAGNER 5 PARTIES', short: 'VICTOIRES', goal: 5, reward: rew },
  };
}

function hashDate(s: string): number {
  let h = 7;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** Régénère les missions si la date a changé, puis renvoie la liste du jour. */
export function ensureMissions(): MissionSave[] {
  const today = todayKey();
  if (profile.missions.date !== today) {
    const kinds: MissionKind[] = [
      'bj-wins',
      'roul-spins',
      'poker-paid',
      'slots-spins',
      'holdem-pots',
      'scratch-tickets',
      'race-bets',
      'dice-rolls',
      'wager',
      'bigwin',
      'wins',
    ];
    const h = hashDate(today);
    const picked: MissionKind[] = [];
    let i = h % kinds.length;
    const step = 1 + (h % 3);
    while (picked.length < 3) {
      const k = kinds[i % kinds.length];
      if (!picked.includes(k)) picked.push(k);
      i += step;
    }
    const d = defs(level());
    profile.missions = {
      date: today,
      list: picked.map((kind) => ({
        kind,
        label: d[kind].label,
        short: d[kind].short,
        goal: d[kind].goal,
        reward: d[kind].reward,
        progress: 0,
        done: false,
      })),
    };
    save();
  }
  return profile.missions.list;
}

/** Les trois missions faites débloquent une QUATRIÈME, dorée : objectif ×2, prime ×4. */
function maybeGolden(list: MissionSave[]): void {
  if (list.length !== 3 || !list.every((m) => m.done)) return;
  const d = defs(level());
  const kinds = Object.keys(d) as MissionKind[];
  const used = new Set(list.map((m) => m.kind));
  const pool = kinds.filter((k) => !used.has(k));
  const kind = pool[hashDate(profile.missions.date + 'g') % pool.length];
  const def = d[kind];
  list.push({
    kind,
    label: def.label,
    short: '★ ' + def.short,
    goal: def.goal * 2,
    reward: def.reward * 4,
    progress: 0,
    done: false,
    golden: true,
  });
  toast('MISSION DORÉE DÉBLOQUÉE !', def.label + ' (×2) · +' + fmtChips(def.reward * 4));
  sfx.achievement();
  save();
}

// ---------------------------------------------------------------------------
// Quinté du jour : cinq numéros de roulette offerts, une prime au premier sorti.

export function ensureTicket(): { date: string; numbers: number[]; won: boolean } {
  const today = todayKey();
  if (profile.ticket.date !== today) {
    const h = hashDate(today + 'q');
    const nums: number[] = [];
    let x = h;
    while (nums.length < 5) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0;
      const n = x % 37;
      if (!nums.includes(n)) nums.push(n);
    }
    profile.ticket = { date: today, numbers: nums, won: false };
    save();
  }
  return profile.ticket;
}

export function ticketReward(): number {
  return Math.min(2500, 250 * level());
}

/** Le numéro sort-il sur le ticket ? Paie une fois par jour. Renvoie la prime. */
export function tryTicket(n: number): number {
  const t = ensureTicket();
  if (t.won || !t.numbers.includes(n)) return 0;
  t.won = true;
  const reward = ticketReward();
  grant(reward);
  save();
  return reward;
}

/** Fait avancer les missions après chaque partie réglée. */
export function missionEvent(game: GameId, wagered: number, returned: number): void {
  const list = ensureMissions();
  const net = returned - wagered;
  let changed = false;
  for (const m of list) {
    if (m.done) continue;
    const before = m.progress;
    switch (m.kind as MissionKind) {
      case 'bj-wins':
        if (game === 'bj' && net > 0) m.progress++;
        break;
      case 'roul-spins':
        if (game === 'roulette') m.progress++;
        break;
      case 'poker-paid':
        if (game === 'poker' && returned > 0) m.progress++;
        break;
      case 'slots-spins':
        if (game === 'slots') m.progress++;
        break;
      case 'holdem-pots':
        if (game === 'holdem' && net > 0) m.progress++;
        break;
      case 'scratch-tickets':
        if (game === 'scratch') m.progress++;
        break;
      case 'race-bets':
        if (game === 'race') m.progress++;
        break;
      case 'dice-rolls':
        if (game === 'dice') m.progress++;
        break;
      case 'wager':
        m.progress += wagered;
        break;
      case 'bigwin':
        if (net >= m.goal) m.progress = m.goal;
        break;
      case 'wins':
        if (net > 0) m.progress++;
        break;
    }
    if (m.progress !== before) changed = true;
    if (m.progress >= m.goal && !m.done) {
      m.progress = m.goal;
      m.done = true;
      grant(m.reward);
      toast(m.golden ? 'MISSION DORÉE ACCOMPLIE !' : 'MISSION ACCOMPLIE !', m.label + ' · +' + fmtChips(m.reward));
      sfx.bonus();
    }
  }
  maybeGolden(list);
  if (changed) save();
}
