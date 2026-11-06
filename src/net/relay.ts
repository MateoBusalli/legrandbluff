// Client du relais de salons (voir server/relay.ts). Un salon = un code à quatre lettres :
// l'un le crée, l'autre le tape, et le relais recopie les messages de l'un à l'autre.
// Le relais ne comprend pas le jeu : tout ce qui n'est pas « créer » ou « rejoindre »
// traverse tel quel. (Recette reprise d'Overcue.)

/** Adresse du relais. À changer si tu déploies le tien (voir server/relay.ts). */
export const RELAY_URL = 'wss://grandbluff-relay.mateobusalli.deno.net';

export type NetMsg = { t: string; [key: string]: unknown };
export type NetError = 'offline' | 'unknown' | 'full' | 'expired';

export interface Net {
  /** Code du salon, celui qu'on dicte à l'autre. */
  readonly code: string;
  /** Hôte : c'est lui qui fait la banque et tient la partie. */
  readonly host: boolean;
  /** Nom de l'autre joueur, dès qu'il est là. */
  peer: string | null;
  send(msg: NetMsg): void;
  /** Messages de jeu (tout sauf la poignée de main). */
  onMessage(fn: (msg: NetMsg) => void): void;
  /** L'autre joueur vient d'arriver. */
  onPeer(fn: (name: string) => void): void;
  /** L'autre joueur est parti, ou la connexion a lâché. */
  onGone(fn: () => void): void;
  close(): void;
}

function relayUrl(): string {
  try {
    return new URLSearchParams(location.search).get('relay') || RELAY_URL;
  } catch {
    return RELAY_URL;
  }
}

/** Ouvre la socket et fait la poignée de main (créer ou rejoindre). */
function connect(open: NetMsg): Promise<Net> {
  return new Promise((resolve, reject) => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(relayUrl());
    } catch {
      reject('offline' as NetError);
      return;
    }
    let net: Net | null = null;
    let onMessage: (m: NetMsg) => void = () => {};
    let onPeer: (name: string) => void = () => {};
    let onGone: () => void = () => {};

    const fail = (why: NetError) => {
      socket.close();
      reject(why);
    };

    socket.onopen = () => socket.send(JSON.stringify(open));
    socket.onerror = () => {
      if (!net) fail('offline');
    };
    socket.onclose = () => {
      if (!net) fail('offline');
      else onGone();
    };
    socket.onmessage = (e) => {
      let msg: NetMsg;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.t === 'error') return fail((msg.why as NetError) ?? 'offline');
      if (msg.t === 'room') {
        net = {
          code: String(msg.code),
          host: Boolean(msg.host),
          peer: (msg.peer as string | null) ?? null,
          send: (m) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(m)),
          onMessage: (fn) => (onMessage = fn),
          onPeer: (fn) => (onPeer = fn),
          onGone: (fn) => (onGone = fn),
          close: () => socket.close(),
        };
        resolve(net);
        return;
      }
      if (!net) return;
      if (msg.t === 'peer') {
        net.peer = String(msg.name);
        onPeer(net.peer);
        return;
      }
      if (msg.t === 'gone') {
        onGone();
        return;
      }
      onMessage(msg);
    };
  });
}

export function createRoom(name: string): Promise<Net> {
  return connect({ t: 'create', name });
}

export function joinRoom(name: string, code: string): Promise<Net> {
  return connect({ t: 'join', name, code: code.toUpperCase() });
}
