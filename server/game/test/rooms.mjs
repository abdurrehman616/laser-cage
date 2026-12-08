// Private rooms: create, join by code, host controls, bots on/off, rematch with the same code, and errors.
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const PORT = 8126, URL = `ws://localhost:${PORT}/play`;
const srv = spawn('node', ['dist/index.js'], { env: { ...process.env, PORT: String(PORT), LOBBY_WAIT_MS: '1500' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stderr.on('data', d => process.stdout.write('[srv err] ' + d));
await new Promise(r => setTimeout(r, 600));

const look = { outfit: 'fit_classic', hat: 'hat_none', hair: '#d8432a', gun: 'gun_classic', fx: 'fx_spark', dance: 'dance_hop' };
const fails = [];
const check = (ok, msg) => { console.log((ok ? '  ok   ' : '  FAIL ') + msg); if (!ok) fails.push(msg); };
const wait = ms => new Promise(r => setTimeout(r, ms));

/** A phone: keeps every message, can wait for one. */
function phone(name, color = '#ff4d6d') {
  return new Promise(res => {
    const ws = new WebSocket(URL), msgs = [], waiters = [];
    const P = {
      name, ws, msgs, room: null, start: null, error: null, over: null,
      send: m => ws.send(JSON.stringify(m)),
      create: (bots = true) => P.send({ t: 'room_create', v: 1, name, color, rainbow: false, look, bots }),
      join: code => P.send({ t: 'room_join', v: 1, code, name, color, rainbow: false, look }),
      next: (t, ms = 8000) => new Promise((ok, no) => {
        const w = { t, ok }; waiters.push(w);
        setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); no(new Error(`${name}: no '${t}' within ${ms} ms`)); } }, ms);
      }),
    };
    ws.on('message', raw => {
      const m = JSON.parse(String(raw)); msgs.push(m);
      if (m.t === 'room') P.room = m;
      if (m.t === 'start') P.start = m;
      if (m.t === 'error') P.error = m.message;
      if (m.t === 'ev' && m.e.type === 'over') P.over = m.e;
      for (const w of [...waiters]) if (w.t === m.t || (m.t === 'ev' && w.t === 'ev:' + m.e.type)) { waiters.splice(waiters.indexOf(w), 1); w.ok(m); }
    });
    ws.on('open', () => res(P));
  });
}

console.log('Test 1: create a room, friends join with the code, only the host can start');
const host = await phone('Hana'), f1 = await phone('Faiz', '#5ef0c0'), f2 = await phone('Gul', '#7fb8ff');
host.create(true);
const r0 = await host.next('room');
check(/^[A-HJ-NP-Z2-9]{5}$/.test(r0.code), `room code looks right: ${r0.code}`);
check(r0.host === true && r0.players.length === 1, 'creator is the host');
f1.join(r0.code.toLowerCase());   // codes work in lower case too
const r1 = await f1.next('room');
check(r1.code === r0.code && r1.host === false && r1.players.length === 2, 'friend joins with the code (lower case works)');
f2.join(r0.code); await f2.next('room'); await wait(150);
check(host.room.players.map(p => p.name).join(',') === 'Hana,Faiz,Gul', `everyone sees the same list: ${host.room.players.map(p => p.name)}`);
f1.send({ t: 'room_start' }); await wait(600);
check(!f1.start && !host.start, 'a non-host cannot start the match');
await wait(2000);
check(!host.start, 'private rooms do not start by themselves (waited past the public lobby time)');

console.log('Test 2: host turns bots off and starts: only the 3 friends play');
host.send({ t: 'room_bots', on: false }); await f1.next('room');
check(f1.room.bots === false, 'everyone sees bots switched off');
host.send({ t: 'room_start' });
const [s0] = await Promise.all([host.next('start'), f1.next('start'), f2.next('start')]);
check(s0.seats.length === 3 && s0.seats.every(s => !s.bot), `match has only the friends (${s0.seats.length} players, ${s0.seats.filter(s => s.bot).length} bots)`);

console.log('Test 3: a 4th person tries to join while the match is on');
const late = await phone('Late', '#ffcf33'); late.join(r0.code); await late.next('error');
check(/in a match/i.test(late.error), `refused politely: "${late.error}"`);

console.log('Test 4: match ends, everyone taps AGAIN: same code, back in the room');
await Promise.all([host.next('ev:over', 240000), f1.next('ev:over', 240000), f2.next('ev:over', 240000)]);
check(host.over.winner === f1.over.winner, 'everyone got the same result');
for (const P of [host, f1, f2]) P.send({ t: 'leave' });
await wait(300);
f2.room = null; f2.join(r0.code); const again = await f2.next('room');   // a non-host taps AGAIN first
check(again.code === r0.code && again.host === true, 'the first one back opens the same room and becomes host');
host.join(r0.code); f1.join(r0.code); await host.next('room'); await f1.next('room'); await wait(150);
check(f2.room.players.length === 3 && f2.room.bots === false, `all 3 back in, bots setting kept off (${f2.room.players.length} players)`);

console.log('Test 5: host leaves the lobby: the next person becomes host');
f2.send({ t: 'leave' }); await host.next('room');
check(host.room.host === true && host.room.players.length === 2, 'Hana is host now');

console.log('Test 6: bad codes, full rooms, 1 person with bots on can start');
const x = await phone('Nope'); x.join('ZZZZZ'); await x.next('error');
check(/no room/i.test(x.error), `unknown code: "${x.error}"`);
x.error = null; x.join('AB'); await x.next('error');
check(/no room/i.test(x.error), 'too-short code refused');
const solo = await phone('Solo'); solo.create(true); const sr = await solo.next('room');
const extra = []; for (let i = 0; i < 6; i++) { const p = await phone('P' + i, ['#ff4d6d', '#5ef0c0', '#7fb8ff', '#ffcf33', '#c77dff', '#ff8a3d'][i]); p.join(sr.code); extra.push(p); }
await wait(400);
const refused = extra.filter(p => p.error);
check(refused.length === 1 && /full/i.test(refused[0].error), `7th person is told the room is full (${refused.length} refused)`);
for (const p of extra) p.send({ t: 'leave' });
await wait(200);
const solo2 = await phone('Solo2'); solo2.create(false); await solo2.next('room'); solo2.send({ t: 'room_start' }); await solo2.next('error');
check(/at least 2/i.test(solo2.error), `alone with bots off: "${solo2.error}"`);
solo.send({ t: 'room_start' }); const ss = await solo.next('start');
check(ss.seats.length === 5 && ss.seats.filter(s => s.bot).length === 4, `alone with bots on: plays with 4 bots (${ss.seats.length} players)`);

console.log('Test 7: public matchmaking never puts strangers into a private room');
const q1 = await phone('Quick1'); q1.send({ t: 'join', v: 1, name: 'Quick1', color: '#ff4d6d', rainbow: false, look });
const qs = await q1.next('start', 6000);
check(!qs.seats.some(s => ['Hana', 'Faiz', 'Solo', 'Solo2'].includes(s.name)), 'quick match is separate from rooms');

const h = await (await fetch(`http://localhost:${PORT}/health`)).json();
check(h.version === '0.4.0', `health: version ${h.version}, ${h.privateRooms} private rooms`);

srv.kill();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL ROOM TESTS PASSED');
process.exit(fails.length ? 1 : 0);
