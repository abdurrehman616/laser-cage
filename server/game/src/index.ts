// Laser Cage online server.
// Runs the same match rules as the phone (src/game), but here the server is in charge:
// it moves the bots, checks every player's movement, fires the lasers and decides who's out.
// While players are hiding, nobody is ever sent another player's position.
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { Match, Player, SeatSpec, acceptMove } from '../../../src/game/match';
import { ARENAS, BOT_NAMES, DEFAULT_EQUIP, HAIR_COLORS, ITEMS, NPC_OUTFITS, SEAT_COLORS } from '../../../src/config';
import { ClientMsg, FullState, NetEvent, PROTOCOL, PlayerSnap, ROOM_CODE_CHARS, ROOM_CODE_LEN, SeatInfo, ServerMsg } from '../../../src/net/protocol';

const PORT = Number(process.env.PORT) || 8080;
const VERSION = '0.4.0';
const REGION = process.env.REGION || 'singapore';
const MAX_HUMANS = 6;          // per match
const FILL_TO = 5;             // bots fill the match up to this many players
const LOBBY_WAIT = Number(process.env.LOBBY_WAIT_MS) || 8000;   // how long to wait for more people
const AWAY_GRACE = 12000;      // a disconnected player keeps their seat this long before a bot takes over
const TICK = 1000 / 30;
const CODE_KEEP = 10 * 60 * 1000;   // a private room's code stays reserved this long after its last use (for rematches)
const EMPTY_ROOM_KEEP = 2 * 60 * 1000;
const started = Date.now();

// ---------------- clients ----------------
interface Client {
  ws: WebSocket; id: string;
  name: string; color: string; rainbow: boolean; look: SeatSpec['look'];
  room: Room | null; seat: number;         // seat = player id inside the room's match
  lastPos: number; posCount: number; posWindow: number;
}
const clients = new Set<Client>();
const send = (c: Client | undefined, m: ServerMsg) => { if (c && c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(m)); };

const cleanName = (n: unknown) => {
  const s = String(n ?? '').replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 12);
  return s.length >= 3 ? s : 'Player' + Math.floor(1000 + Math.random() * 9000);
};
const validItem = (id: unknown, slot: string) => (typeof id === 'string' && ITEMS.some(i => i.id === id && i.slot === slot) ? id : (DEFAULT_EQUIP as Record<string, string>)[slot]);
function cleanLook(l: Partial<SeatSpec['look']> | undefined): SeatSpec['look'] {
  return {
    outfit: validItem(l?.outfit, 'outfit'), hat: validItem(l?.hat, 'hat'), gun: validItem(l?.gun, 'gun'),
    fx: validItem(l?.fx, 'fx'), dance: validItem(l?.dance, 'dance'),
    hair: typeof l?.hair === 'string' && /^#[0-9a-f]{6}$/i.test(l.hair) ? l.hair : HAIR_COLORS[0],
  };
}

// ---------------- rooms ----------------
interface Seat { client: Client | null; token: string; awaySince: number }
class Room {
  id = crypto.randomUUID().slice(0, 8);
  state: 'lobby' | 'playing' | 'done' = 'lobby';
  created = Date.now();
  lobby: Client[] = [];
  match: Match | null = null;
  seats = new Map<number, Seat>();          // player id -> seat (humans only)
  arena = ARENAS[Math.floor(Math.random() * ARENAS.length)];
  info: SeatInfo[] = [];
  tickN = 0;
  doneAt = 0;
  winner: number | null = null;
  // private rooms
  code: string | null = null;
  host: Client | null = null;
  fillBots = true;
  emptySince = 0;
  constructor(code?: string) { if (code) { this.code = code; this.fillBots = true; } }

  add(c: Client) {
    if (!this.lobby.length) this.created = Date.now();   // an empty lobby restarts its wait for the next person
    // two people with the same name get a number, so everyone can tell them apart
    const taken = new Set(this.lobby.map(x => x.name.toLowerCase()));
    if (taken.has(c.name.toLowerCase())) { let n = 2; while (taken.has(`${c.name.slice(0, 10)}${n}`.toLowerCase())) n++; c.name = `${c.name.slice(0, 10)}${n}`; }
    this.lobby.push(c); c.room = this; this.emptySince = 0;
    if (this.code) { if (!this.host) this.host = c; this.broadcastRoom(); return; }   // private: the host decides when to start
    this.broadcastQueue(); if (this.lobby.length >= MAX_HUMANS) this.start();
  }
  /** Everyone's colour, made unique the same way the match does it, so the room list matches the match. */
  lobbyColors() {
    const used = new Set<string>();
    return this.lobby.map(c => {
      let color = c.color;
      if (used.has(color.toLowerCase()) || !/^#[0-9a-f]{6}$/i.test(color)) color = SEAT_COLORS.find(x => !used.has(x.toLowerCase()))!;
      used.add(color.toLowerCase()); return color;
    });
  }
  broadcastRoom() {
    if (!this.code) return;
    const colors = this.lobbyColors();
    for (const c of this.lobby) send(c, { t: 'room', code: this.code, host: c === this.host, bots: this.fillBots, max: MAX_HUMANS,
      players: this.lobby.map((x, i) => ({ name: x.name, color: colors[i], host: x === this.host, you: x === c })) });
  }
  /** quit = they tapped QUIT (a bot takes over now); otherwise the connection dropped (they may come back). */
  remove(c: Client, quit = false) {
    if (this.state === 'lobby') {
      this.lobby = this.lobby.filter(x => x !== c); c.room = null;
      if (this.code) {
        if (this.host === c) this.host = this.lobby[0] ?? null;     // the next person becomes host
        if (!this.lobby.length) this.emptySince = Date.now();
        this.broadcastRoom();
      } else this.broadcastQueue();
      return;
    }
    const seat = this.seats.get(c.seat);
    if (seat && seat.client === c) {
      seat.client = null; seat.awaySince = quit ? Date.now() - AWAY_GRACE - 1 : Date.now();
      if (quit) { tokens.delete(seat.token); this.botTakeover(); }
    }
    c.room = null;
  }
  /** Seats whose player has been away too long are played by a bot from now on. */
  botTakeover() {
    const m = this.match; if (!m) return;
    for (const [id, s] of this.seats) {
      const p = m.players[id];
      if (!s.client && s.awaySince && p.human && Date.now() - s.awaySince > AWAY_GRACE) {
        p.human = false; p.bot = { foe: null, wantAim: p.aim, replan: 99 }; p.target = null;
      }
    }
  }
  broadcastQueue() {
    const startsIn = Math.max(0, Math.ceil((this.created + LOBBY_WAIT - Date.now()) / 1000));
    for (const c of this.lobby) send(c, { t: 'queue', players: this.lobby.length, max: MAX_HUMANS, startsIn });
  }

  start() {
    if (this.state !== 'lobby') return;
    this.state = 'playing';
    if (waiting === this) waiting = null;
    const used = new Set<string>(), names = new Set(this.lobby.map(c => c.name.toLowerCase()));
    const seats: SeatSpec[] = this.lobby.map(c => {
      let color = c.color;
      if (used.has(color.toLowerCase()) || !/^#[0-9a-f]{6}$/i.test(color)) color = SEAT_COLORS.find(x => !used.has(x.toLowerCase()))!;
      used.add(color.toLowerCase());
      return { name: c.name, color, rainbow: c.rainbow, look: c.look, human: true };
    });
    const botNames = BOT_NAMES.filter(n => !names.has(n.toLowerCase())).sort(() => Math.random() - 0.5);
    while (this.fillBots && seats.length < FILL_TO) {
      const color = SEAT_COLORS.find(x => !used.has(x.toLowerCase())) ?? SEAT_COLORS[seats.length % SEAT_COLORS.length];
      used.add(color.toLowerCase());
      seats.push({ name: botNames.pop() ?? 'Bot', color, human: false,
        look: { outfit: NPC_OUTFITS[Math.floor(Math.random() * NPC_OUTFITS.length)], hat: 'hat_none', hair: HAIR_COLORS[seats.length % HAIR_COLORS.length], gun: 'gun_classic', fx: 'fx_spark', dance: 'dance_hop' } });
    }
    const m = new Match('bots', seats, { diff: 'normal', arena: this.arena, online: true });
    this.match = m;
    this.info = m.players.map(p => ({ id: p.id, name: p.name, color: p.color, rainbow: p.rainbow, look: p.look, bot: !p.human }));
    this.lobby.forEach((c, i) => {
      const token = crypto.randomBytes(16).toString('hex');
      c.seat = i; this.seats.set(i, { client: c, token, awaySince: 0 }); tokens.set(token, { room: this, seat: i });
      send(c, { t: 'start', you: i, token, arena: this.arena.id, seats: this.info });
    });
    this.lobby = [];
    m.on(e => this.forward(e));
    m.start();
    console.log(`room ${this.code ?? this.id} started: ${this.seats.size} players + ${m.players.length - this.seats.size} bots on ${this.arena.id}`);
  }

  forward(e: import('../../../src/game/match').MatchEvent) {
    let ne: NetEvent;
    switch (e.type) {
      case 'round': ne = { type: 'round', round: e.round, final: e.final }; break;
      case 'fire': ne = { type: 'fire', shots: e.shots.map(s => ({ from: s.from.id, x: s.x, z: s.z, hit: s.hit ? s.hit.id : null })), victims: e.victims.map(v => v.id) }; break;
      case 'drop': ne = { type: 'drop', fell: e.fell.map(p => p.id) }; break;
      case 'over': { const w = this.match!.alive; this.winner = w.length === 1 ? w[0].id : null; ne = { type: 'over', winner: this.winner }; this.state = 'done'; this.doneAt = Date.now(); break; }
      default: ne = e as NetEvent;
    }
    // positions at the lock are sent first, so everyone sees the same lasers as the server
    if (e.type === 'lock' || e.type === 'fire' || (e.type === 'phase' && (e.phase === 'lock' || e.phase === 'fire'))) this.snapshot();
    for (const s of this.seats.values()) send(s.client ?? undefined, { t: 'ev', e: ne });
  }

  /** Per-player view of the match. While hiding you only get your own position,
   *  unless you're already out: then you're spectating and see everyone. */
  snapshot() {
    const m = this.match!; const hiding = m.phase === 'hide';
    for (const [id, s] of this.seats) {
      if (!s.client) continue;
      const spectator = !m.players[id].alive;
      const ps: PlayerSnap[] = m.players.map(p => (hiding && !spectator && p.id !== id && p.alive)
        ? { id: p.id, al: p.alive }
        : { id: p.id, x: +p.x.toFixed(3), z: +p.z.toFixed(3), a: +p.aim.toFixed(3), al: p.alive });
      send(s.client, { t: 'snap', ph: m.phase, tl: +m.t.toFixed(3), tt: m.tt, ps });
    }
  }

  fullState(): FullState {
    const m = this.match!;
    return {
      round: m.round, ring: m.ring, sudden: m.sudden, phase: m.phase, t: m.t, tt: m.tt,
      players: m.players.map(p => ({ id: p.id, alive: p.alive, how: p.how, kills: p.kills, survived: p.survived, killedBy: p.killedBy ? p.killedBy.id : null })),
      out: m.out.map(g => g.map(p => p.id)),
    };
  }

  tick(dt: number) {
    if (this.state === 'lobby') {
      if (this.code) return;   // private rooms start when the host says so
      if (Date.now() - this.created >= LOBBY_WAIT && this.lobby.length) this.start();
      else if (++this.tickN % 30 === 0) this.broadcastQueue();
      return;
    }
    if (!this.match) return;
    const m = this.match;
    this.botTakeover();
    if (this.state === 'playing') m.update(dt);
    if (++this.tickN % 2 === 0 && m.phase !== 'over') this.snapshot();
  }
  get humansConnected() { return [...this.seats.values()].filter(s => s.client).length; }
}

const rooms = new Set<Room>();
const tokens = new Map<string, { room: Room; seat: number }>();
let waiting: Room | null = null;
/** Private room codes -> the room using them (null: free to reopen for a rematch until `until`). */
const codes = new Map<string, { room: Room | null; until: number; bots: boolean }>();
function newCode() {
  for (let tries = 0; tries < 1000; tries++) {
    let c = ''; for (let i = 0; i < ROOM_CODE_LEN; i++) c += ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)];
    if (!codes.has(c)) return c;
  }
  throw new Error('no free room codes');
}
const cleanCode = (x: unknown) => String(x ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LEN);
function setPlayer(c: Client, m: { name: unknown; color: unknown; rainbow: unknown; look: unknown }) {
  c.name = cleanName(m.name); c.color = String(m.color ?? '').slice(0, 7); c.rainbow = !!m.rainbow; c.look = cleanLook(m.look as SeatSpec['look']);
}

function matchmake(c: Client) {
  if (!waiting || waiting.state !== 'lobby') { waiting = new Room(); rooms.add(waiting); }
  waiting.add(c);
}

// ---------------- messages ----------------
function onMessage(c: Client, raw: string) {
  let m: ClientMsg;
  try { m = JSON.parse(raw); } catch { return; }
  switch (m.t) {
    case 'ping': send(c, { t: 'pong', at: m.at }); break;
    case 'join': {
      if (m.v !== PROTOCOL) { send(c, { t: 'error', message: 'Please update the game to play online.' }); return; }
      if (c.room) return;
      setPlayer(c, m);
      matchmake(c);
      break;
    }
    case 'room_create': {
      if (m.v !== PROTOCOL) { send(c, { t: 'error', message: 'Please update the game to play online.' }); return; }
      if (c.room) return;
      setPlayer(c, m);
      const code = newCode(), r = new Room(code); r.fillBots = m.bots !== false;
      rooms.add(r); codes.set(code, { room: r, until: Date.now() + CODE_KEEP, bots: r.fillBots });
      r.add(c);
      break;
    }
    case 'room_join': {
      if (m.v !== PROTOCOL) { send(c, { t: 'error', message: 'Please update the game to play online.' }); return; }
      if (c.room) return;
      const code = cleanCode(m.code), entry = codes.get(code);
      if (code.length !== ROOM_CODE_LEN || !entry || (!entry.room && entry.until < Date.now())) { send(c, { t: 'error', message: `No room with code ${code || '?'}. Check the code and try again.` }); return; }
      let r = entry.room;
      if (r && r.state === 'playing') { send(c, { t: 'error', message: 'That room is in a match right now. Try again when it ends.' }); return; }
      if (!r || r.state === 'done') {   // reopen the same code for a rematch
        r = new Room(code); r.fillBots = entry.bots;   // the host's bots setting carries over
        rooms.add(r); codes.set(code, { room: r, until: Date.now() + CODE_KEEP, bots: r.fillBots });
      }
      if (r.lobby.length >= MAX_HUMANS) { send(c, { t: 'error', message: 'That room is full (6 players).' }); return; }
      setPlayer(c, m);
      r.add(c);
      break;
    }
    case 'room_bots': {
      const r = c.room; if (!r?.code || r.state !== 'lobby' || r.host !== c) return;
      r.fillBots = !!m.on; codes.set(r.code, { room: r, until: Date.now() + CODE_KEEP, bots: r.fillBots }); r.broadcastRoom();
      break;
    }
    case 'room_start': {
      const r = c.room; if (!r?.code || r.state !== 'lobby' || r.host !== c) return;
      if (!r.fillBots && r.lobby.length < 2) { send(c, { t: 'error', message: 'Need at least 2 players, or turn on bots.' }); return; }
      codes.set(r.code, { room: r, until: Date.now() + CODE_KEEP, bots: r.fillBots });
      r.start();
      break;
    }
    case 'rejoin': {
      const t = tokens.get(String(m.token));
      if (t && t.room.state === 'done' && t.room.match) {
        // the match finished while they were reconnecting: still give them the final result
        send(c, { t: 'start', you: t.seat, token: String(m.token), arena: t.room.arena.id, seats: t.room.info, state: t.room.fullState() });
        send(c, { t: 'ev', e: { type: 'over', winner: t.room.winner } });
        return;
      }
      if (!t || t.room.state === 'done' || !t.room.match) {
        if (process.env.LC_DEBUG) console.log(`rejoin refused: ${!t ? 'unknown ticket ' + String(m.token).slice(0, 6) : 'room ' + t.room.state}`);
        send(c, { t: 'error', message: 'That match has ended.' }); return;
      }
      const seat = t.room.seats.get(t.seat)!;
      if (seat.client && seat.client !== c) seat.client.ws.close();
      seat.client = c; seat.awaySince = 0; c.room = t.room; c.seat = t.seat;
      const p = t.room.match.players[t.seat];
      if (!p.human && p.alive) { p.human = true; p.bot = undefined; }   // take your seat back from the bot
      send(c, { t: 'start', you: t.seat, token: String(m.token), arena: t.room.arena.id, seats: t.room.info, state: t.room.fullState() });
      break;
    }
    case 'pos': {
      const r = c.room; if (!r?.match || r.state !== 'playing') return;
      const now = Date.now();
      if (now - c.posWindow > 1000) { c.posWindow = now; c.posCount = 0; }
      if (++c.posCount > 40) return;                       // more than 40 updates a second: ignore
      const p = r.match.players[c.seat]; if (!p?.human) return;
      // one message can never claim more than 0.15 s of walking, so a pause can't be saved up for a teleport
      const dt = Math.min(0.15, Math.max(0.02, (now - (c.lastPos || now - 50)) / 1000)); c.lastPos = now;
      acceptMove(r.match, p, Number(m.x), Number(m.z), dt);
      if (r.match.phase === 'hide' && p.alive && Number.isFinite(m.a)) p.aim = Number(m.a);
      break;
    }
    case 'leave': c.room?.remove(c, true); break;
  }
}

// ---------------- server ----------------
const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ ok: true, game: 'laser-cage', version: VERSION, protocol: PROTOCOL, region: REGION,
      players: clients.size, rooms: [...rooms].filter(r => r.state === 'playing').length, privateRooms: [...rooms].filter(r => r.code).length, uptimeSec: Math.round((Date.now() - started) / 1000) }));
    return;
  }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({ server, path: '/play', maxPayload: 8 * 1024 });
wss.on('connection', ws => {
  const c: Client = { ws, id: crypto.randomUUID(), name: 'Player', color: SEAT_COLORS[0], rainbow: false, look: cleanLook(undefined), room: null, seat: -1, lastPos: 0, posCount: 0, posWindow: 0 };
  clients.add(c);
  send(c, { t: 'hello', v: PROTOCOL, online: true, region: REGION });
  ws.on('message', raw => onMessage(c, String(raw)));
  ws.on('close', () => { clients.delete(c); c.room?.remove(c); });
  ws.on('error', () => ws.close());
});

let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  for (const r of rooms) {
    r.tick(dt);
    const empty = r.state !== 'lobby' && r.humansConnected === 0 && [...r.seats.values()].every(s => !s.awaySince || now - s.awaySince > AWAY_GRACE);
    const emptyLobby = r.code && r.state === 'lobby' && !r.lobby.length && r.emptySince && now - r.emptySince > EMPTY_ROOM_KEEP;
    if ((r.state === 'done' && now - r.doneAt > 15000) || empty || emptyLobby) {
      for (const [tok, v] of tokens) if (v.room === r) tokens.delete(tok);
      rooms.delete(r); if (waiting === r) waiting = null;
      if (r.code && codes.get(r.code)?.room === r) codes.set(r.code, { room: null, until: now + CODE_KEEP, bots: r.fillBots });
    }
  }
  if (Math.random() < 0.002) for (const [k, v] of codes) if (!v.room && v.until < now) codes.delete(k);
}, TICK);

server.listen(PORT, () => console.log(`Laser Cage server ${VERSION} listening on ${PORT}`));
export { server, rooms };
