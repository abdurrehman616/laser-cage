// A brand-new player goes through first launch and the whole hands-on tutorial on a phone screen.
//   node scripts/tutorial_walkthrough.mjs <outdir>
import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
const out = process.argv[2];
const fails = []; const check = (ok, m) => { console.log((ok ? '  ok   ' : '  FAIL ') + m); if (!ok) fails.push(m); };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: { width: 393, height: 851 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const pg = await ctx.newPage(); const cdp = await ctx.newCDPSession(pg);
const errs = []; pg.on('pageerror', e => errs.push(e.message));
await pg.goto('http://localhost:4173/?fresh'); await pg.waitForSelector('#splash', { state: 'detached', timeout: 15000 });
let n = 0; const shot = async name => pg.screenshot({ path: out + '/' + String(++n).padStart(2, '0') + '-' + name + '.png' });
const title = () => pg.textContent('#coachTitle');
const waitTitle = (t, ms = 20000) => pg.waitForFunction(t => document.getElementById('coachTitle').textContent === t && !document.getElementById('coach').hidden, t, { timeout: ms });
async function stick(pad, dx, dy, ms = 900) {
  const r = await pg.locator(pad).boundingBox(); const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + dx, y: cy + dy, id: 1 }] });
  await pg.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
// first launch: just the name, then straight into the tutorial
check(await pg.isVisible('#onboard') && (await pg.locator('.obcard').count()) === 1, 'first launch asks only for a name (no picture cards)');
await shot('name'); await pg.fill('#obName', 'Zara'); await pg.click('#obNext');
await waitTitle('MOVE'); await pg.waitForTimeout(400); await shot('step1-move');
check(await pg.evaluate(() => window.__lc.match.phase) === 'practice', 'tutorial starts with practice: only you on the floor');
check(await pg.evaluate(() => window.__lc.match.players.filter(p => !p.human).every(p => window.__lc.match.isHidden(p))), 'rivals are hidden during practice');
await stick('#movepad', 0, -50, 1200);
await waitTitle('AIM'); await shot('step2-aim');
await stick('#aimpad', -50, 0, 500); await stick('#aimpad', 50, -10, 500);
await waitTitle('NICE!'); await shot('step2-ready');
await pg.click('#coachNext');
await waitTitle('REMEMBER'); await pg.waitForTimeout(600);
const t1 = await pg.evaluate(() => window.__lc.match.t); await pg.waitForTimeout(1500); const t2 = await pg.evaluate(() => window.__lc.match.t);
check(t1 === t2, 'the timer waits while the player reads step 3');
await shot('step3-remember');
await pg.click('#coachNext');
await waitTitle('HIDE', 15000); await pg.waitForTimeout(500); await shot('step4-hide');
check(await pg.evaluate(() => window.__lc.match.phase) === 'hide', 'everyone hides after the remember timer');
// walk inward (toward the middle) until safe from the drop
for (let i = 0; i < 6 && (await title()) === 'HIDE'; i++) {
  const d = await pg.evaluate(() => { const m = window.__lc.match.me; return { x: -m.x, z: -m.z }; });
  const L = Math.hypot(d.x, d.z) || 1; await stick('#movepad', d.x / L * 50, d.z / L * 50, 900);
}
await waitTitle('AIM AT A RIVAL'); await shot('step4-aim');
await stick('#aimpad', 40, -30, 500);
await waitTitle('GET READY'); await shot('step4-wait');
await waitTitle('REVEAL!', 15000); await pg.waitForTimeout(500); await shot('step5-reveal');
await pg.waitForFunction(() => ['GREAT SHOT!', 'MISSED!'].includes(document.getElementById('coachTitle').textContent), null, { timeout: 15000 });
check(await pg.evaluate(() => window.__lc.match.me.alive), 'you survive the tutorial round (rivals don\'t shoot you)');
await shot('step5-result'); console.log('  result: ' + await title());
await pg.click('#coachNext');
await waitTitle('FLOOR DROP', 15000); await pg.waitForTimeout(700); await shot('step6-floor');
check(await pg.evaluate(() => window.__lc.match.me.alive), 'you stepped off the pink ring, so you didn\'t fall');
await pg.click('#coachNext');
await pg.waitForSelector('#play:not([hidden])', { timeout: 5000 }); await pg.waitForTimeout(400); await shot('play-picker');
const prof = await pg.evaluate(() => ({ done: window.__lc.profile.tutorialDone, coins: window.__lc.profile.coins, name: window.__lc.profile.name }));
check(prof.done && prof.name === 'Zara', 'tutorial marked done, name saved (' + JSON.stringify(prof) + ')');
check(await pg.isVisible('#modeOnline') && await pg.isVisible('#botsBtn') && await pg.isVisible('#friendsBtn'), 'PLAY asks: Online, Vs Bots or Friends');
// skip path from Settings > How to play
await pg.click('#play [data-close]'); await pg.click('#tutBtn');
await waitTitle('MOVE'); await pg.click('#coachSkip');
await pg.waitForSelector('#play:not([hidden])', { timeout: 5000 });
check((await pg.evaluate(() => window.__lc.profile.coins)) === prof.coins, 'replaying and skipping the tutorial works (no extra coins the second time)');
await pg.click('#play [data-close]'); await pg.waitForTimeout(300); await shot('home');
check(!errs.length, 'no errors' + (errs.length ? ' -> ' + errs.join(' | ') : ''));
await b.close();
console.log(fails.length ? fails.length + ' FAILED' : 'TUTORIAL WALKTHROUGH PASSED'); process.exit(fails.length ? 1 : 0);
