// La session de duel en cours, portée d'une scène à l'autre (nav ne passe pas d'arguments).
// Les messages arrivés entre deux scènes sont mis en tampon : rien ne se perd pendant
// la transition salon → table.

import type { Net, NetMsg } from './relay';

interface DuelSession {
  net: Net | null;
  myName: string;
  hisName: string;
}

export const duel: DuelSession = { net: null, myName: '', hisName: '' };

let live: ((msg: NetMsg) => void) | null = null;
let buffer: NetMsg[] = [];

/** Adopte une connexion : les messages sont tamponnés tant que personne n'écoute. */
export function adoptNet(net: Net, myName: string, hisName: string): void {
  duel.net = net;
  duel.myName = myName;
  duel.hisName = hisName;
  live = null;
  buffer = [];
  net.onMessage((msg) => {
    if (live) live(msg);
    else buffer.push(msg);
  });
}

/** La scène de table prend l'écoute : le tampon est rejoué d'abord. */
export function listenNet(fn: (msg: NetMsg) => void): void {
  live = fn;
  const pending = buffer;
  buffer = [];
  for (const msg of pending) fn(msg);
}

export function dropSession(): void {
  duel.net?.close();
  duel.net = null;
  live = null;
  buffer = [];
}
