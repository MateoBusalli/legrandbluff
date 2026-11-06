// Relais de salons pour le duel en ligne du Grand Bluff.
//
// Il ne connaît RIEN au jeu : il met deux joueurs en relation derrière un code à quatre
// lettres, puis recopie à l'autre tout ce qu'il reçoit. Aucune donnée n'est gardée, rien
// n'est écrit sur disque, et un salon disparaît dès qu'un des deux part.
// (Recette reprise du relais d'Overcue, qui tourne depuis des mois sans broncher.)
//
// Lancer en local :      deno run --allow-net server/relay.ts
// Déployer (gratuit) :   voir ~/Documents/grandbluff-relay.sh (Deno Deploy)
// Puis reporter l'adresse (wss://…) dans RELAY_URL, dans src/net/relay.ts.

interface Client {
  socket: WebSocket;
  name: string;
  room: string | null;
}

interface Room {
  code: string;
  host: Client;
  guest: Client | null;
  born: number;
}

const rooms = new Map<string, Room>();
/** Lettres sans ambiguïté à l'oral ni à l'écran : ni O/0, ni I/1. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Un salon qui n'a jamais démarré ne vit pas plus longtemps que ça. */
const ROOM_TTL = 30 * 60 * 1000;

function newCode(): string {
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
  return Date.now().toString(36).slice(-4).toUpperCase();
}

function send(client: Client | null, msg: unknown): void {
  if (!client || client.socket.readyState !== WebSocket.OPEN) return;
  client.socket.send(JSON.stringify(msg));
}

function other(room: Room, client: Client): Client | null {
  return client === room.host ? room.guest : room.host;
}

function leave(client: Client): void {
  const room = client.room ? rooms.get(client.room) : null;
  if (!room) return;
  send(other(room, client), { t: 'gone' });
  rooms.delete(room.code);
  client.room = null;
}

/** Ménage : les salons oubliés ne s'accumulent pas. */
function sweep(): void {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.guest && now - room.born > ROOM_TTL) {
      send(room.host, { t: 'error', why: 'expired' });
      rooms.delete(code);
    }
  }
}
setInterval(sweep, 60_000);

function handle(client: Client, raw: string): void {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  const type = msg.t;

  if (type === 'create') {
    leave(client);
    client.name = String(msg.name ?? '').slice(0, 12) || 'HOTE';
    const code = newCode();
    rooms.set(code, { code, host: client, guest: null, born: Date.now() });
    client.room = code;
    send(client, { t: 'room', code, host: true, peer: null });
    return;
  }

  if (type === 'join') {
    leave(client);
    const code = String(msg.code ?? '').toUpperCase();
    const room = rooms.get(code);
    if (!room) return send(client, { t: 'error', why: 'unknown' });
    if (room.guest) return send(client, { t: 'error', why: 'full' });
    client.name = String(msg.name ?? '').slice(0, 12) || 'INVITE';
    room.guest = client;
    client.room = code;
    send(client, { t: 'room', code, host: false, peer: room.host.name });
    send(room.host, { t: 'peer', name: client.name });
    return;
  }

  // Tout le reste est du jeu : le relais ne le lit pas, il le passe.
  const room = client.room ? rooms.get(client.room) : null;
  if (room) send(other(room, client), msg);
}

Deno.serve((req: Request) => {
  if (req.headers.get('upgrade') !== 'websocket') {
    return new Response('grand bluff relay', { status: 200, headers: { 'content-type': 'text/plain' } });
  }
  const { socket, response } = Deno.upgradeWebSocket(req);
  const client: Client = { socket, name: '', room: null };
  socket.onmessage = (e: MessageEvent) => handle(client, typeof e.data === 'string' ? e.data : '');
  socket.onclose = () => leave(client);
  socket.onerror = () => leave(client);
  return response;
});
