// Two browser phones play a private room against a local server: create, share code, join, bots off,
// start, play to the end, then AGAIN puts both back in the same room. Also: spectate bar is gone after leaving.
//   node scripts/rooms_two_phones.mjs <outdir>
import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
const out = process.argv[2], PORT = 8128;
const srv = spawn('node', ['server/game/dist/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const fails = []; const check = (ok, m) => { console.log((ok ? '  ok   ' : '  FAIL ') + m); if (!ok) fails.push(m); };
const today = (d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date());
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
async function phone(name, w = 393, h = 851) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] });
  const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
  await pg.addInitScript(([n, t]) => localStorage.setItem('lasercage.profile.v1', JSON.stringify({ v: 1, tutorialDone: true, onboarded: true, name: n, level: 5, coins: 100, daily: { last: t, streak: 1 } })), [name, today]);
  await pg.goto('http://localhost:4173/?server=ws://localhost:' + PORT + '/play'); await pg.waitForSelector('#splash', { state: 'detached', timeout: 15000 });
  return pg;
}
const A = await phone('Hana'), B = await phone('Faiz', 360, 640);
await A.click('#friendsBtn'); await A.click('#roomCreate');
await A.waitForSelector('#room:not([hidden])', { timeout: 20000 });
const code = (await A.textContent('#roomCode')).trim();
check(/^[A-HJ-NP-Z2-9]{5}$/.test(code), 'Hana created room ' + code);
await A.click('#roomShare'); await A.waitForTimeout(400);
const clip = await A.evaluate(() => navigator.clipboard.readText()).catch(() => '');
check(clip.includes(code), 'INVITE FRIENDS copies an invite with the code (no share sheet in a browser)');
await B.click('#friendsBtn'); await B.fill('#roomCodeIn', 'zz'); await B.click('#roomJoin');
check(await B.isVisible('#friends'), 'a too-short code is caught before sending');
await B.fill('#roomCodeIn', code.toLowerCase()); await B.click('#roomJoin');
await B.waitForSelector('#room:not([hidden])', { timeout: 20000 });
await A.waitForFunction(() => document.querySelectorAll('#roomList .roomp:not(.empty)').length === 2, null, { timeout: 5000 });
check(true, 'both phones see 2 players in the room');
check(await B.isVisible('#roomWait') && !(await B.isVisible('#roomStart')), 'Faiz (not host) sees "waiting for the host", no START');
await A.screenshot({ path: out + '/1-host-room.png' }); await B.screenshot({ path: out + '/2-guest-room.png' });
await A.click('#roomBotsRow'); await B.waitForFunction(() => !document.getElementById('roomBots').checked, null, { timeout: 5000 });
check(true, 'host turns bots off and Faiz sees it');
await A.click('#roomStart');
for (const P of [A, B]) await P.waitForFunction(() => window.__lc.match?.online, null, { timeout: 20000 });
const n = await A.evaluate(() => window.__lc.match.players.length);
check(n === 2, 'match with just the 2 friends (' + n + ' players)');
// play out the match
await A.waitForSelector('#result:not([hidden])', { timeout: 240000 }); await B.waitForSelector('#result:not([hidden])', { timeout: 60000 });
const lab = await A.textContent('#resLabel');
check(/FRIENDS/.test(lab), 'results say FRIENDS: ' + lab);
for (const P of [A, B]) check(!(await P.isVisible('#specbar')), 'no spectate bar on the results screen');
await A.screenshot({ path: out + '/3-result.png' });
await B.click('#againBtn'); await B.waitForSelector('#room:not([hidden])', { timeout: 20000 });
await A.click('#againBtn'); await A.waitForSelector('#room:not([hidden])', { timeout: 20000 });
const code2 = (await A.textContent('#roomCode')).trim();
check(code2 === code, 'AGAIN puts both back in the same room ' + code2);
check(await B.isVisible('#roomStart'), 'Faiz got back first, so he is host now');
// leave the room -> home, nothing left over
await A.click('#roomLeave'); await A.waitForTimeout(500);
check(await A.isVisible('#home') && !(await A.isVisible('#specbar')), 'LEAVE ROOM goes home, nothing left on screen');
await B.waitForFunction(() => document.querySelectorAll('#roomList .roomp:not(.empty)').length === 1, null, { timeout: 5000 });
check(true, 'Faiz sees Hana leave');
const errs = [...A.errs.map(e => 'Hana: ' + e), ...B.errs.map(e => 'Faiz: ' + e)];
check(!errs.length, 'no errors' + (errs.length ? ' -> ' + errs.join(' | ') : ''));
await b.close(); srv.kill();
console.log(fails.length ? fails.length + ' FAILED' : 'ALL ROOM PHONE TESTS PASSED'); process.exit(fails.length ? 1 : 0);
