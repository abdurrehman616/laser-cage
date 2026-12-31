import './styles.css';
import { ARENAS, BOT_NAMES, DAILY_REWARDS, Difficulty, HAIR_COLORS, ITEMS, NPC_OUTFITS, REWARDS, SEAT_COLORS, Slot, arena, item, xpToNext, MAX_LEVEL, BOOSTERS } from './config';
import { Look, Match, SeatSpec } from './game/match';
import { ArenaView } from './render/scene';
import { cageCorners } from './game/arena';
import { addCoins, addGems, buy, equip, profile, save } from './save';
import { buzz, playMusic, refreshMusic, sfx, unlockAudio } from './audio';
import { addXp, arenaUnlocked, claimDaily, claimMission, dailyAvailable, matchXp, missions, missionsReady, nextUnlock, trackMatch } from './progress';
import { EXCHANGE, PRODUCTS, SPIN, NOADS_DAILY_GEMS, STARTER } from './config';
import { track, diagnostics, recentEvents } from './analytics';
import { account, cloudError, cloudState, initCloud, onCloudState, signInError, signInWithGoogle, signOutGoogle, signerSha1 } from './cloud';
import { APP_VERSION, ONLINE } from './config';
import { JoinMode, OnlineSession } from './net/online';
import { ROOM_CODE_CHARS, ROOM_CODE_LEN } from './net/protocol';
import { openOnboarding } from './onboard';
import { adSpinsLeft, adsLeftToday, buyProduct, exchange, freeSpinReady, initAds, initStore, noAdsDaily, priceOf, privacyOptionsRequired, restorePurchases, rewardedAd, showPrivacyOptions, spin, adProblemText, maybeInterstitial, matchFinishedForAds } from './monetize';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const view = new ArenaView($('view') as HTMLCanvasElement, $('labels'));
view.onFlash = meHit => {
  const f = $('flash'); f.classList.toggle('hurt', meHit);
  f.style.transition = 'none'; f.style.opacity = meHit ? '1' : '0.8'; void f.offsetWidth;
  f.style.transition = `opacity ${meHit ? 0.9 : 0.35}s ease-out`; f.style.opacity = '0';
};

// ---------------- state ----------------
type Screen = 'home' | 'play' | 'shop' | 'settings' | 'howto' | 'daily' | 'missions' | 'spin' | 'online' | 'friends' | 'room' | 'botsetup' | 'onboard' | 'game' | 'pause' | 'result';
let screen: Screen = 'home';
let match: Match | null = null;
let paused = false;
const setup = { bots: profile.lastBots, diff: profile.lastDiff as Difficulty };
const keys = new Set<string>();
const diffMult: Record<Difficulty, number> = { easy: 1, normal: 1.5, hard: 2 };
let dailyShown = false;

const SCREENS: Screen[] = ['home', 'play', 'shop', 'settings', 'howto', 'daily', 'missions', 'spin', 'online', 'friends', 'room', 'botsetup', 'onboard', 'pause', 'result'];
const GEM = '<svg class="gem"><use href="#i-gem"/></svg>';
let session: OnlineSession | null = null;
function endSession() { session?.leave(); session = null; $('pingTag').hidden = true; $('netlost').hidden = true; }
function show(s: Screen) {
  screen = s;
  for (const id of SCREENS) $(id).hidden = id !== s;
  const inGame = s === 'game' || s === 'pause' || s === 'result';
  $('hud').hidden = !inGame;
  view.menu = !inGame;
  view.shot = inGame ? 0 : s === 'shop' ? 2 : 1;
  view.previewDance = null;
  if (!inGame && s !== 'online' && s !== 'room') endSession();
  if (s !== 'game') $('specbar').hidden = true;   // only while you're watching a match
  if (!inGame) { idleArena(); refreshHome(); }
  requestAnimationFrame(frameCharacter);
  if (s !== 'game') setCoach(null);
  if (s === 'game') updateControls();
  playMusic(s === 'game' || s === 'pause' ? 'match' : 'menu');
  // daily reward pops up once per session when you open the game
  if (s === 'home' && booted && !dailyShown && profile.tutorialDone && dailyAvailable()) { dailyShown = true; setTimeout(() => { if (screen === 'home') openDaily(); }, 500); }
}

// ---------------- menu arena ----------------
/** Tell the 3D view which strip of the screen is free, so your character stands there (not under the menus). */
function frameCharacter() {
  const H = innerHeight, r = (id: string) => document.querySelector(id)!.getBoundingClientRect();
  if (screen === 'shop') view.focus = { top: r('#shop .topbar').bottom / H, bottom: r('#shopPanel').top / H };
  else if (screen === 'home') view.focus = { top: r('#home .logo').bottom / H, bottom: r('#home .dock').top / H };
  // other menus cover the character, so keep the last framing
}
addEventListener('resize', () => requestAnimationFrame(frameCharacter));
function myLook(over: Partial<Record<Slot, string>> = {}): Look {
  const e = { ...profile.equip, ...over };
  return { outfit: e.outfit, hat: e.hat, hair: HAIR_COLORS[0], gun: e.gun, fx: e.fx, dance: e.dance };
}
function idleArena() {
  match = null;
  const idle = new Match('bots', [], { arena: arena(currentArena()) });
  idle.phase = 'over';
  view.setArena(idle.arena);
  view.setMatch(idle);
  view.setFloor(profile.equip.floor);
  showMyPreview();
  $('labels').innerHTML = '';
}
function showMyPreview(over: Partial<Record<Slot, string>> = {}) {
  const l = item(over.laser ?? profile.equip.laser);
  view.showPreview(myLook(over), l.color!, !!l.rainbow);
}
const currentArena = () => (arenaUnlocked(profile.arena) ? profile.arena : 'cage');

function refreshHome() {
  document.querySelectorAll('.coinCount').forEach(e => (e.textContent = String(profile.coins)));
  document.querySelectorAll('.gemCount').forEach(e => (e.textContent = String(profile.gems)));
  $('spinDot').hidden = !freeSpinReady();
  $('spinBtnSide').hidden = !profile.tutorialDone;
  $('lvlNum').textContent = String(profile.level);
  $('xpFill').style.transform = `scaleX(${profile.level >= MAX_LEVEL ? 1 : profile.xp / xpToNext(profile.level)})`;
  $('dailyDot').hidden = !dailyAvailable() || !profile.tutorialDone;
  const ready = missionsReady(); $('missionDot').hidden = !ready; $('missionDot').textContent = String(ready);
  $('dailyBtn').hidden = $('missionsBtn').hidden = !profile.tutorialDone;
  // home: one big PLAY that asks how you want to play. Before the tutorial it starts the tutorial.
  ($('playBtn').querySelector('.sub') as HTMLElement).textContent = !profile.tutorialDone ? 'TUTORIAL' : '';
  $('modeOnline').hidden = !ONLINE.enabled;
  // VS Bots popup: arena picker
  const a = arena(profile.arena), unlocked = arenaUnlocked(a.id);
  $('arenaName').textContent = a.name.toUpperCase();
  const lock = $('arenaLock'); lock.hidden = unlocked; lock.innerHTML = `<svg><use href="#i-lock"/></svg>REACH LEVEL ${a.unlockLevel}`;
  document.querySelector('.arenarow')!.classList.toggle('locked', !unlocked);
  const start = $('botStart'); start.classList.toggle('locked', !unlocked); start.textContent = unlocked ? 'START' : `LEVEL ${a.unlockLevel}`;
  const nu = nextUnlock();
  $('nextUnlock').textContent = nu ? `NEXT UNLOCK · LEVEL ${nu.level}: ${nu.name.toUpperCase()}` : '';
}

// ---------------- toast / banner ----------------
let toastTO = 0, bannerTO = 0;
function toast(msg: string) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTO); toastTO = window.setTimeout(() => (t.hidden = true), Math.min(6000, 2400 + Math.max(0, msg.length - 40) * 45)); }
const BANNER = { gold: 'var(--gold)', red: 'var(--red-hi)', blue: 'var(--blue-hi)', white: '#fff', green: 'var(--green-hi)' };
function banner(text: string, sub = '', ms = 1100, color: string = BANNER.gold) {
  const b = $('banner'); b.innerHTML = ''; b.style.color = color;
  b.append(text); if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
  b.classList.remove('off'); clearTimeout(bannerTO); bannerTO = window.setTimeout(() => b.classList.add('off'), ms);
}

// ---------------- home ----------------
function seg(id: string, vals: (string | number)[], get: () => string | number, set: (v: never) => void, labels?: string[]) {
  const el = $(id); el.innerHTML = '';
  vals.forEach((v, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = labels ? labels[i] : String(v);
    if (get() === v) b.className = 'on';
    b.onclick = () => { sfx.click(); set(v as never); seg(id, vals, get, set, labels); };
    el.appendChild(b);
  });
}
seg('segDiff', ['easy', 'normal', 'hard'], () => setup.diff, v => { setup.diff = v; profile.lastDiff = v; save(); }, ['EASY', 'NORMAL', 'HARD']);
function setBots(n: number) { setup.bots = Math.max(1, Math.min(5, n)); $('botCount').textContent = String(setup.bots); profile.lastBots = setup.bots; save(); }
$('botsMinus').onclick = () => { sfx.click(); setBots(setup.bots - 1); };
$('botsPlus').onclick = () => { sfx.click(); setBots(setup.bots + 1); };
setBots(setup.bots);
function stepArena(d: number) {
  const i = ARENAS.findIndex(a => a.id === profile.arena);
  profile.arena = ARENAS[(i + d + ARENAS.length) % ARENAS.length].id; save();
  sfx.click();
  view.setArena(arena(profile.arena)); refreshHome();
}
$('arenaPrev').onclick = () => stepArena(-1);
$('arenaNext').onclick = () => stepArena(1);

$('playBtn').onclick = () => {
  unlockAudio(); sfx.click();
  if (!profile.tutorialDone) return startMatch(true);
  show('play');
};
$('modeOnline').onclick = () => { unlockAudio(); sfx.click(); openOnline(); };
$('modeTutorial').onclick = () => { unlockAudio(); sfx.click(); startMatch(true); };
$('tutBtn').onclick = () => { unlockAudio(); sfx.click(); startMatch(true); };
$('botsBtn').onclick = () => {
  unlockAudio(); sfx.click();
  if (!profile.tutorialDone) { sfx.denied(); toast('Play the tutorial first!'); return; }
  show('botsetup');
};
$('botStart').onclick = () => {
  unlockAudio(); sfx.click();
  if (!arenaUnlocked(profile.arena)) { sfx.denied(); toast(`Reach level ${arena(profile.arena).unlockLevel} to play ${arena(profile.arena).name}`); return; }
  startMatch(false);
};
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => { sfx.click(); show('home'); }));
function netStatus(title: string, sub = '', seats = 0) {
  $('netTitle').textContent = title; $('netSub').textContent = sub || '\u00a0';
  $('netSeats').innerHTML = Array.from({ length: 6 }, (_, i) => `<i class="${i < seats ? 'on' : ''}"></i>`).join('');
}
function openOnline(mode: JoinMode = { kind: 'quick' }) {
  endSession();
  show('online');
  netStatus('CONNECTING…');
  ($('online').querySelector('.ribbon') as HTMLElement).textContent = mode.kind === 'quick' ? 'ONLINE' : 'FRIENDS';
  const l = item(profile.equip.laser);
  const me = session = new OnlineSession({ name: profile.name, color: l.color!, rainbow: !!l.rainbow, look: myLook() }, {
    status: st => {
      if (session !== me) return;
      if (st.kind === 'waking') netStatus('WAKING UP THE SERVER…', `The free server naps when nobody's playing. Up to a minute (${st.seconds}s)`);
      else if (st.kind === 'connecting') netStatus('CONNECTING…');
      else if (st.kind === 'queue') netStatus('FINDING PLAYERS', st.players >= st.max ? 'Starting!' : `${st.players} of ${st.max} here · bots fill the rest in ${st.startsIn}s`, st.players);
      else if (st.kind === 'room') showRoom(st);
      else if (st.kind === 'reconnecting') { $('netlost').hidden = false; }
      else if (st.kind === 'error') {
        if (screen === 'room') { sfx.denied(); toast(st.message); }                                     // e.g. "need 2 players": stay in the room
        else if (screen === 'online') { netStatus(mode.kind === 'join' ? 'CAN\'T JOIN' : 'CAN\'T CONNECT', st.message); ($('netSpin')).hidden = true; }
        else { toast(st.message); show('home'); }
      }
    },
    start: (m, resumed) => {
      if (session !== me) return;
      $('netlost').hidden = true;
      if (resumed) {   // back after a dropped connection: bring the HUD up to date
        $('roundTag').textContent = 'ROUND ' + m.round;
        $('phaseTag').textContent = PHASE_LABEL[m.phase] ?? '';
        chips(); updateControls(); view.setMatch(m); view.setFloor(profile.equip.floor);
        return;
      }
      ($('netSpin')).hidden = false;
      beginMatch(m);
      track('match_start', { arena: m.arena.id, bots: m.players.length - 1, diff: 'online', tutorial: false });
      $('pingTag').hidden = false;
    },
    lost: () => { if (session !== me) return; toast('Lost connection to the match.'); show('home'); },
    ping: ms => { const t = $('pingTag'); t.textContent = `● ${ms}ms`; t.className = 'badge ping ' + (ms < 120 ? 'good' : ms < 250 ? 'ok' : 'bad'); },
  }, mode);
  ($('netSpin')).hidden = false;
  me.connect();
}

// ---------------- play with friends (private rooms) ----------------
let roomCode = '';
$('friendsBtn').onclick = () => {
  unlockAudio(); sfx.click();
  if (!profile.tutorialDone) { sfx.denied(); toast('Play the tutorial first!'); return; }
  ($('roomCodeIn') as HTMLInputElement).value = '';
  show('friends');
};
$('roomCreate').onclick = () => { sfx.click(); track('room_create'); openOnline({ kind: 'create', bots: true }); };
const codeIn = $('roomCodeIn') as HTMLInputElement;
codeIn.addEventListener('input', () => {
  // only letters/numbers that room codes use, upper case
  const v = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, '').split('').filter(ch => ROOM_CODE_CHARS.includes(ch)).join('').slice(0, ROOM_CODE_LEN);
  if (v !== codeIn.value) codeIn.value = v;
});
codeIn.addEventListener('keydown', e => { if (e.key === 'Enter') $('roomJoin').click(); });
$('roomJoin').onclick = () => {
  const code = codeIn.value.trim().toUpperCase();
  if (code.length !== ROOM_CODE_LEN) { sfx.denied(); toast(`Room codes have ${ROOM_CODE_LEN} letters`); codeIn.focus(); return; }
  sfx.click(); track('room_join'); codeIn.blur(); openOnline({ kind: 'join', code });
};
/** The room lobby: code, players, the host's controls. */
function showRoom(st: { code: string; host: boolean; bots: boolean; max: number; players: { name: string; color: string; host: boolean; you: boolean }[] }) {
  if (screen !== 'room' && screen !== 'online') return;
  if (screen !== 'room') { show('room'); sfx.buy(); }
  roomCode = st.code;
  $('roomCode').textContent = st.code;
  const list = $('roomList'); list.innerHTML = '';
  for (const p of st.players) {
    const el = document.createElement('div'); el.className = 'roomp'; el.style.setProperty('--c', /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#7fb8ff');
    el.innerHTML = `<i></i><span></span>${p.you ? '<em class="you">YOU</em>' : ''}${p.host ? '<svg aria-label="Host"><use href="#i-crown"/></svg>' : ''}`;
    (el.querySelector('span') as HTMLElement).textContent = p.name;
    list.appendChild(el);
  }
  const free = st.max - st.players.length;
  if (free > 0) { const el = document.createElement('div'); el.className = 'roomp empty'; el.textContent = `${free} MORE CAN JOIN`; list.appendChild(el); }
  const bots = $('roomBots') as HTMLInputElement; bots.checked = st.bots; bots.disabled = !st.host;
  $('roomBotsRow').classList.toggle('locked', !st.host);
  $('roomStart').hidden = !st.host; $('roomWait').hidden = st.host;
  const canStart = st.bots || st.players.length >= 2;
  $('roomStart').classList.toggle('locked', !canStart);
  $('roomStart').textContent = canStart ? 'START' : 'WAITING FOR FRIENDS';
}
($('roomBots') as HTMLInputElement).addEventListener('change', e => { sfx.click(); session?.setBots((e.target as HTMLInputElement).checked); });
$('roomStart').onclick = () => {
  sfx.click();
  if ($('roomStart').classList.contains('locked')) { toast('Need at least 2 players, or turn on bots'); return; }
  track('room_start'); session?.startRoom();
};
$('roomLeave').onclick = () => { sfx.click(); show('home'); };
$('roomShare').onclick = async () => {
  sfx.click();
  const text = `Join my Laser Cage room! Code: ${roomCode}\nGet the game: https://play.google.com/store/apps/details?id=com.lasercage.game`;
  track('room_share');
  try {
    const { Share } = await import('@capacitor/share');
    if ((await Share.canShare()).value) { await Share.share({ title: 'Laser Cage', text, dialogTitle: 'Invite friends' }); return; }
  } catch (e) { if (/cancel/i.test(String((e as Error)?.message ?? e))) return; }
  try { await navigator.clipboard.writeText(text); toast('Invite copied! Paste it to your friends.'); }
  catch { toast(`Your room code is ${roomCode}`); }
};
$('netCancel').onclick = () => { sfx.click(); show('home'); };
document.querySelectorAll('.back').forEach(b => b.addEventListener('click', () => { sfx.click(); show('home'); }));
$('settingsBtn').onclick = () => {
  unlockAudio(); sfx.click();
  ($('optSound') as HTMLInputElement).checked = profile.sound; ($('optVibe') as HTMLInputElement).checked = profile.vibrate;
  ($('optMusic') as HTMLInputElement).checked = profile.music; ($('optSwap') as HTMLInputElement).checked = profile.swapSticks;
  seg('segGfx', ['auto', 'high', 'low'], () => profile.gfx, v => { profile.gfx = v; save(); applyGfx(); }, ['AUTO', 'HIGH', 'LOW']);
  $('privacyBtn').hidden = !privacyOptionsRequired;
  refreshAccount();
  ($('optName') as HTMLInputElement).value = profile.name;
  show('settings');
};
/** Spinner on the Google button while the account connects or signs in; null shows the normal button. */
function googleBusy(label: string | null) {
  const btn = $('googleBtn') as HTMLButtonElement;
  btn.classList.toggle('busy', !!label); btn.disabled = !!label; btn.setAttribute('aria-busy', String(!!label));
  if (label) $('googleLabel').textContent = label;
}
function refreshAccount() {
  const st = cloudState(), btn = $('googleBtn');
  btn.hidden = st === 'off';
  if (signingIn) googleBusy(btn.classList.contains('out') ? 'SIGNING OUT…' : 'SIGNING IN…');
  else if (st === 'connecting') googleBusy('CONNECTING…');
  else if (st === 'offline') { googleBusy(null); $('googleLabel').textContent = 'SIGN IN WITH GOOGLE'; btn.classList.remove('out'); }
  $('acctLine').textContent = st === 'off' ? 'Guest. Your progress is saved on this phone.'
    : st === 'connecting' ? 'Connecting to your account…'
    : st === 'offline' ? `Offline. Progress will back up when you're online.${cloudError ? ` (${cloudError})` : ''}`
    : 'Guest. Progress is backed up to the cloud.';
  account().then(a => {
    if (screen !== 'settings') return;
    if (!signingIn && st !== 'connecting') googleBusy(null);
    if (!a) return;
    if (a.google) {
      $('acctLine').textContent = `Signed in with Google${a.name ? ' as ' + a.name : ''}. Your progress is safe on any phone.`;
      if (!signingIn) $('googleLabel').textContent = 'SIGN OUT'; btn.classList.add('out');
    } else {
      if (st === 'synced') $('acctLine').textContent = `Guest (ID ${a.id.slice(0, 8).toUpperCase()}). Sign in with Google to keep your progress if you change phones.`;
      // after a failed Google sign-in: show Google's reason and this copy's signing key so it can be matched in Firebase
      if (signInError) $('acctLine').textContent += `\n\nSign-in error: ${signInError}${signerSha1 ? `\nThis copy's key SHA-1: ${signerSha1}` : ''}`;
      if (!signingIn && st !== 'connecting') $('googleLabel').textContent = 'SIGN IN WITH GOOGLE'; btn.classList.remove('out');
    }
  });
}
let signingIn = false;
$('googleBtn').onclick = async () => {
  if (signingIn) return; signingIn = true; sfx.click(); refreshAccount();
  try {
    const a = await account();
    if (a?.google) { await signOutGoogle(); toast('Signed out. You\'re playing as a guest on this phone.'); track('google_signout'); }
    else {
      const r = await signInWithGoogle();
      track('google_signin', { result: r });
      if (r === 'ok') { sfx.buy(); toast('Signed in! Your progress is safe.'); }
      else if (r === 'switched') { sfx.buy(); toast('Welcome back! Loaded your Google account.'); refreshHome(); }
      else if (r === 'error') { sfx.denied(); toast(`Couldn't sign in with Google. Details are under Account.`); refreshAccount(); track('google_signin_error', { reason: signInError.slice(0, 90) }); }
    }
  } finally { signingIn = false; refreshAccount(); }
};
onCloudState(() => { if (screen === 'settings') refreshAccount(); });
$('versionLine').textContent = `Laser Cage v${APP_VERSION}`;
$('reportBtn').onclick = async () => {
  sfx.click();
  const text = diagnostics({ level: profile.level, matches: profile.stats.matches, cloud: cloudState() });
  try { await navigator.clipboard.writeText(text); toast('Report copied. Paste it in an email to playlasercage@gmail.com'); }
  catch { toast('Email playlasercage@gmail.com and describe the problem'); }
  track('bug_report');
};
$('optName').addEventListener('change', e => {
  const v = (e.target as HTMLInputElement).value.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 12);
  if (v.length >= 3) { profile.name = v; save(); toast('Name saved'); } else toast('Use 3 to 12 letters or numbers');
  (e.target as HTMLInputElement).value = profile.name;
});
$('restoreBtn').onclick = async () => { sfx.click(); toast(await restorePurchases()); refreshHome(); };
$('privacyBtn').onclick = () => { sfx.click(); showPrivacyOptions(); };
$('optSwap').onchange = e => { profile.swapSticks = (e.target as HTMLInputElement).checked; save(); applySwap(); };
$('optSound').onchange = e => { profile.sound = (e.target as HTMLInputElement).checked; save(); };
$('optMusic').onchange = e => { profile.music = (e.target as HTMLInputElement).checked; save(); refreshMusic(); };
$('optVibe').onchange = e => { profile.vibrate = (e.target as HTMLInputElement).checked; save(); };
$('howBtn').onclick = () => { unlockAudio(); sfx.click(); startMatch(true); };   // the interactive tutorial
$('howOk').onclick = () => { sfx.click(); $('settingsBtn').click(); };

// ---------------- daily reward ----------------
function openDaily() {
  const avail = dailyAvailable();
  const done = avail ? avail - 1 : profile.daily.streak;      // days already claimed in this streak
  const grid = $('dayGrid'); grid.innerHTML = '';
  DAILY_REWARDS.forEach((c, i) => {
    const d = document.createElement('div');
    d.className = 'day' + (i < done ? ' done' : '') + (avail && i === avail - 1 ? ' today' : '') + (i === 6 ? ' big' : '');
    d.innerHTML = `<span class="dn">DAY ${i + 1}</span><span class="coin"></span><b>${c}</b>`;
    grid.appendChild(d);
  });
  const btn = $('dailyClaim') as HTMLButtonElement;
  btn.disabled = !avail; btn.textContent = avail ? `CLAIM ${DAILY_REWARDS[avail - 1]}` : 'COME BACK TOMORROW';
  show('daily');
}
$('dailyBtn').onclick = () => { unlockAudio(); sfx.click(); openDaily(); };
$('dailyClaim').onclick = () => {
  const c = claimDaily(); if (!c) return;
  track('daily_claim', { day: profile.daily.streak, coins: c });
  sfx.buy(); buzz(40); toast(`+${c} COINS!`);
  openDaily(); refreshHome();
};
$('dailyClose').onclick = () => { sfx.click(); show('home'); };

// ---------------- missions ----------------
function openMissions() {
  const list = $('missionList'); list.innerHTML = '';
  for (const m of missions()) {
    const doneM = m.progress >= m.def.goal;
    const row = document.createElement('div'); row.className = 'mission' + (m.claimed ? ' claimed' : '');
    row.innerHTML = `<span class="mt"></span><span class="mbar"><i style="transform:scaleX(${m.progress / m.def.goal})"></i><span>${m.progress} / ${m.def.goal}</span></span>`;
    (row.querySelector('.mt') as HTMLElement).textContent = m.def.text.toUpperCase();
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'gbtn ' + (m.claimed ? 'locked' : doneM ? 'green' : 'blue');
    b.disabled = m.claimed || !doneM;
    b.innerHTML = m.claimed ? 'DONE' : `<b class="coin"></b>${m.def.reward}`;
    b.onclick = () => { const c = claimMission(m.id); if (c) { track('mission_claim', { mission: m.id, coins: c }); sfx.buy(); buzz(30); toast(`+${c} COINS!`); openMissions(); refreshHome(); } };
    row.appendChild(b); list.appendChild(row);
  }
  show('missions');
}
$('missionsBtn').onclick = () => { unlockAudio(); sfx.click(); openMissions(); };
$('missionsClose').onclick = () => { sfx.click(); show('home'); };

// ---------------- shop ----------------
type Tab = Slot | 'gems';
const TABS: { slot: Slot; name: string; icon: string }[] = [
  { slot: 'laser', name: 'LASERS', icon: 'i-laser' }, { slot: 'gun', name: 'GUNS', icon: 'i-gun' }, { slot: 'outfit', name: 'OUTFITS', icon: 'i-shirt' },
  { slot: 'hat', name: 'HATS', icon: 'i-hat' }, { slot: 'fx', name: 'EFFECTS', icon: 'i-spark' }, { slot: 'dance', name: 'DANCES', icon: 'i-dance' }, { slot: 'floor', name: 'FLOORS', icon: 'i-floor' },
];
let shopTab: Tab = 'laser', shopSel = '', lastItemTab: Slot = 'laser';
function openShop(tab: Tab) { shopTab = tab; if (tab !== 'gems') lastItemTab = tab; shopSel = tab === 'gems' ? '' : profile.equip[tab]; renderShop(); show('shop'); applyPreview(); }
$('shopBtn').onclick = () => { unlockAudio(); sfx.click(); openShop(lastItemTab); };
document.querySelectorAll('.gemPill').forEach(b => b.addEventListener('click', () => { unlockAudio(); sfx.click(); openShop('gems'); }));
const FX_ICON: Record<string, string> = { spark: '✦', confetti: '✿', pixels: '▦', coins: '●', smoke: '☁' };
function swatch(id: string) {
  const it = item(id);
  if (it.slot === 'laser') return it.rainbow ? 'conic-gradient(#ff4d6d,#ffb547,#fff27a,#5ef0c0,#7fb8ff,#e3a2ff,#ff4d6d)' : it.color!;
  if (it.slot === 'outfit') return `linear-gradient(${it.shirt} 55%, ${it.trim} 55% 63%, ${it.pants} 63%)`;
  if (it.slot === 'hat') return it.hat === 'none' ? 'repeating-linear-gradient(45deg,#59628f 0 6px,#3d4570 6px 12px)' : it.hatColor!;
  if (it.slot === 'gun') return it.gun!.glow ? `linear-gradient(${it.gun!.body} 40%, ${it.gun!.glow} 40% 55%, ${it.gun!.body} 55%)` : it.gun!.body;
  if (it.slot === 'fx') return 'linear-gradient(180deg,#26306b,#14205a)';
  if (it.slot === 'dance') return 'linear-gradient(180deg,#7f43f0,#4a21a1)';
  return `radial-gradient(circle, ${it.floor!.mesh} 22%, ${it.floor!.base} 24%)`;
}
function swatchLabel(id: string) {
  const it = item(id);
  if (it.slot === 'fx') return FX_ICON[it.fx!] ?? '';
  if (it.slot === 'dance') return ({ hop: '⤒', spin: '⟳', wiggle: '≈', flip: '↻' } as Record<string, string>)[it.dance!] ?? '';
  return '';
}
function renderShop() {
  const tabs = $('shopTabs'); tabs.innerHTML = '';
  for (const t of TABS) {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', t.name);
    b.innerHTML = `<svg><use href="#${t.icon}"/></svg>`; if (t.slot === shopTab) b.className = 'on';
    b.onclick = () => { sfx.click(); openShop(t.slot); };
    tabs.appendChild(b);
  }
  const isStore = shopTab === 'gems';
  $('shopGrid').hidden = isStore; $('shopAction').hidden = isStore; $('store').hidden = !isStore;
  $('shopTitle').textContent = isStore ? 'GEM STORE' : TABS.find(t => t.slot === shopTab)!.name;
  if (isStore) { $('shopCount').textContent = ''; renderStore(); refreshHome(); return; }
  const list = ITEMS.filter(i => i.slot === shopTab);
  $('shopCount').textContent = `${list.filter(i => profile.owned.includes(i.id)).length} / ${list.length} OWNED`;
  const grid = $('shopGrid'); grid.innerHTML = '';
  for (const it of list) {
    const owned = profile.owned.includes(it.id), eq = profile.equip[it.slot] === it.id;
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'itm' + (it.premium ? ' rare' : it.price === 0 ? ' free' : '') + (shopSel === it.id ? ' sel' : '');
    const price = owned ? `<span class="pr own">${eq ? 'EQUIPPED' : 'OWNED'}</span>`
      : it.gems ? `<span class="pr gp">${GEM}${it.gems}</span>`
      : `<span class="pr"><b class="coin"></b>${it.price}</span>`;
    const lvl = !owned && it.unlockLevel ? `<b class="lk" title="Free at level ${it.unlockLevel}">LV${it.unlockLevel}</b>` : '';
    b.innerHTML = `<span class="sw" style="background:${swatch(it.id)}">${swatchLabel(it.id)}${lvl}</span><span class="nm"></span>` + price +
      (eq ? '<span class="eq">✓</span>' : '') + (it.premium ? '<span class="vip">VIP</span>' : '');
    (b.querySelector('.nm') as HTMLElement).textContent = it.name.toUpperCase();
    b.onclick = () => { sfx.click(); shopSel = it.id; renderShop(); applyPreview(); };
    grid.appendChild(b);
  }
  const act = $('shopAction') as HTMLButtonElement, it = item(shopSel);
  const owned = profile.owned.includes(shopSel), eq = profile.equip[it.slot] === shopSel;
  act.disabled = eq;
  act.className = 'gbtn wide ' + (owned ? 'green' : 'yellow');
  act.innerHTML = eq ? 'EQUIPPED' : owned ? 'EQUIP' : it.gems ? `BUY ${GEM} ${it.gems}` : `BUY <b class="coin"></b> ${it.price}`;
  refreshHome();
}
function applyPreview() {
  // try the selected item on, without buying it
  if (shopTab === 'gems') { showMyPreview(); view.setFloor(profile.equip.floor); view.previewDance = null; return; }
  const it = item(shopSel);
  showMyPreview({ [shopTab]: shopSel });
  view.setFloor(shopTab === 'floor' ? shopSel : profile.equip.floor);
  view.previewDance = shopTab === 'dance' ? it.dance ?? null : null;
  if (shopTab === 'fx') view.previewBurst(it.fx!);
}
$('shopAction').onclick = () => {
  const it = item(shopSel);
  if (profile.owned.includes(it.id)) { equip(it.id); sfx.click(); }
  else {
    const r = buy(it.id);
    if (r === 'poor' && it.gems) { sfx.denied(); toast(`Need ${it.gems - profile.gems} more gems`); openShop('gems'); return; }
    if (r === 'poor') { sfx.denied(); toast(`Need ${it.price - profile.coins} more coins. Win matches to earn them!`); return; }
    sfx.buy(); buzz(30); toast(`${it.name.toUpperCase()} UNLOCKED!`);
    track('shop_buy', { item: it.id, currency: it.gems ? 'gems' : 'coins', cost: it.gems ?? it.price });
  }
  renderShop(); applyPreview();
};

// ---------------- gem store ----------------
function renderStore() {
  const st = $('store'); st.innerHTML = '';
  const el = (html: string) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };
  const buyBtn = (pid: string, label: string, cls = 'green') => `<button class="gbtn ${cls}" type="button" data-buy="${pid}">${label}</button>`;
  const starter = PRODUCTS.find(p => p.kind === 'starter')!, noads = PRODUCTS.find(p => p.kind === 'noads')!;
  if (!profile.starterBought) st.appendChild(el(`<div class="offer"><span class="tag">ONE TIME ONLY</span><span class="ic">${GEM}</span>
    <h4>STARTER PACK</h4><p>${starter.gems} gems, ${STARTER.coins} coins and the Neon gun</p>${buyBtn(starter.id, priceOf(starter))}</div>`));
  st.appendChild(el(`<p class="storeh">GEMS</p>`));
  const packs = el(`<div class="packs"></div>`);
  PRODUCTS.filter(p => p.kind === 'gems').forEach((p, i) => packs.appendChild(el(`<button class="pack" type="button" data-buy="${p.id}">${p.bonus ? `<span class="bonus">${p.bonus}</span>` : ''}
    <span class="gemstack">${GEM.repeat(i + 1)}</span><b>${p.gems}</b><span class="price">${priceOf(p)}</span></button>`)));
  st.appendChild(packs);
  st.appendChild(el(profile.noAds
    ? `<div class="offer noads"><span class="ic">✓</span><h4>NO-ADS PASS</h4><p>Active. Ad rewards are instant and you get ${NOADS_DAILY_GEMS} gems every day.</p></div>`
    : `<div class="offer noads"><span class="ic">▶</span><h4>NO-ADS PASS</h4><p>Get every ad reward instantly, without watching, plus ${NOADS_DAILY_GEMS} gems every day.</p>${buyBtn(noads.id, priceOf(noads), 'yellow')}</div>`));
  st.appendChild(el(`<p class="storeh">COIN BOOSTERS</p>`));
  const b = profile.boost;
  if (b.left > 0) st.appendChild(el(`<div class="boostnow"><b>${b.mult === 2 ? 'DOUBLE COINS' : '+50% COINS'}</b> active · ${b.left} match${b.left === 1 ? '' : 'es'} left</div>`));
  const bx = el(`<div class="boosts"></div>`);
  BOOSTERS.forEach((x, i) => bx.appendChild(el(`<button class="boost${x.mult === 2 ? ' gold' : ''}" type="button" data-boost="${i}">
    <span class="bx">${x.mult === 2 ? '×2' : '×1.5'}</span><b>${x.name}</b><small>NEXT ${x.matches} MATCHES</small><span class="price">${GEM}${x.gems}</span></button>`)));
  st.appendChild(bx);
  st.appendChild(el(`<p class="storeh">SWAP GEMS FOR COINS</p>`));
  const ex = el(`<div class="exch"></div>`);
  EXCHANGE.forEach((e, i) => ex.appendChild(el(`<button class="gbtn blue" type="button" data-ex="${i}"><span>${GEM}${e.gems}</span><span><b class="coin"></b>${e.coins}</span></button>`)));
  st.appendChild(ex);
  st.querySelectorAll<HTMLElement>('[data-buy]').forEach(b => b.onclick = async () => {
    sfx.click();
    const p = PRODUCTS.find(x => x.id === b.dataset.buy)!;
    const r = await buyProduct(p, () => fakeBuy(`${p.name.toUpperCase()} · ${priceOf(p)}`));
    if (r.ok) { sfx.buy(); buzz([40, 40, 80]); toast(r.msg); } else if (r.msg) { sfx.denied(); toast(r.msg); }
    renderShop();
  });
  st.querySelectorAll<HTMLElement>('[data-boost]').forEach(btn => btn.onclick = () => {
    const x = BOOSTERS[+btn.dataset.boost!], cur = profile.boost;
    if (cur.left > 0 && cur.mult !== x.mult) { sfx.denied(); toast(`Finish your ${cur.mult === 2 ? 'Double Coins' : '+50%'} booster first (${cur.left} left)`); return; }
    if (profile.gems < x.gems) { sfx.denied(); toast(`Need ${x.gems - profile.gems} more gems`); return; }
    addGems(-x.gems);
    profile.boost = { mult: x.mult, left: cur.left + x.matches }; save();
    track('booster_buy', { id: x.id, gems: x.gems });
    sfx.buy(); buzz([40, 40, 80]); toast(`${x.name} for your next ${profile.boost.left} matches!`); renderShop();
  });
  st.querySelectorAll<HTMLElement>('[data-ex]').forEach(b => b.onclick = () => {
    const e = EXCHANGE[+b.dataset.ex!];
    if (exchange(+b.dataset.ex!)) { sfx.buy(); toast(`+${e.coins} COINS`); renderShop(); }
    else { sfx.denied(); toast(`Need ${e.gems - profile.gems} more gems`); }
  });
}

// ---------------- browser test mode for ads and purchases ----------------
function fakeAd(): Promise<boolean> {
  return new Promise(res => {
    const o = $('fakead'); o.hidden = false; let n = 3; $('fakeadCount').textContent = String(n);
    const t = setInterval(() => { n--; $('fakeadCount').textContent = String(Math.max(n, 0)); if (n <= 0) { clearInterval(t); o.hidden = true; res(true); } }, 700);
  });
}
function fakeBuy(title: string): Promise<boolean> {
  return new Promise(res => {
    const o = $('fakebuy'); $('fakebuyTitle').textContent = title; o.hidden = false;
    const done = (v: boolean) => { o.hidden = true; res(v); };
    $('fakebuyYes').onclick = () => done(true); $('fakebuyNo').onclick = () => done(false);
  });
}
const watchAd = () => rewardedAd(fakeAd);

// ---------------- daily spin ----------------
let wheelAngle = 0, spinning = false;
function drawWheel() {
  const c = $('wheel') as HTMLCanvasElement, g = c.getContext('2d')!, W = c.width, R = W / 2, n = SPIN.length;
  g.clearRect(0, 0, W, W);
  SPIN.forEach((s, i) => {
    const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / n - Math.PI / n, a1 = a0 + (2 * Math.PI) / n;
    g.beginPath(); g.moveTo(R, R); g.arc(R, R, R, a0, a1); g.closePath(); g.fillStyle = s.color; g.fill();
    g.strokeStyle = '#0b1240'; g.lineWidth = 6; g.stroke();
    const mid = (a0 + a1) / 2, flip = Math.cos(mid) < -0.01;   // keep text upright on the left half
    g.save(); g.translate(R, R); g.rotate(flip ? mid + Math.PI : mid);
    const tx = flip ? -(R - 34) : R - 34, mx = flip ? -(R - 18) : R - 18;
    g.textAlign = flip ? 'left' : 'right'; g.textBaseline = 'middle'; g.font = '44px "Lilita One", Impact, sans-serif';
    g.lineWidth = 9; g.strokeStyle = '#0b1240'; g.strokeText(s.label, tx, 0); g.fillStyle = '#fff'; g.fillText(s.label, tx, 0);
    // tiny currency mark
    g.beginPath(); g.arc(mx, 0, 9, 0, 7); g.fillStyle = s.gems ? '#c86bff' : s.item ? '#5ef0c0' : '#ffcf33'; g.fill(); g.lineWidth = 4; g.stroke();
    g.restore();
  });
}
function openSpin() {
  drawWheel();
  $('spinResult').innerHTML = '&nbsp;';
  updateSpinBtn();
  show('spin');
}
function updateSpinBtn() {
  const b = $('spinGo') as HTMLButtonElement;
  const free = freeSpinReady(), adLeft = adSpinsLeft();
  b.disabled = spinning || (!free && adLeft <= 0);
  b.className = 'gbtn wide ' + (free ? 'yellow' : 'green adbtn');
  b.innerHTML = free ? 'FREE SPIN' : adLeft > 0 ? (profile.noAds ? `SPIN AGAIN (${adLeft} LEFT)` : `<svg><use href="#i-play"/></svg>WATCH AD: SPIN AGAIN (${adLeft})`) : 'COME BACK TOMORROW';
}
$('spinBtnSide').onclick = () => { unlockAudio(); sfx.click(); openSpin(); };
$('spinClose').onclick = () => { if (spinning) return; sfx.click(); show('home'); };
$('spinGo').onclick = async () => {
  if (spinning) return;
  unlockAudio();
  const viaAd = !freeSpinReady();
  if (viaAd) {
    if (adSpinsLeft() <= 0) return;
    if (!(await watchAd())) { sfx.denied(); toast(adProblemText('spin')); return; }
  }
  const r = spin(viaAd);
  track('spin', { via_ad: viaAd, prize: r.slice.label });
  spinning = true; updateSpinBtn(); sfx.click();
  const n = SPIN.length, slice = 360 / n;
  // land the chosen slice under the top pointer, after a few full turns
  const target = 360 * 5 + (360 - r.index * slice) + (Math.random() - 0.5) * slice * 0.6;
  wheelAngle = wheelAngle - (wheelAngle % 360) + target;
  ($('wheel') as HTMLCanvasElement).style.transform = `rotate(${wheelAngle}deg)`;
  let ticks = 0; const tk = setInterval(() => { if (++ticks > 22) clearInterval(tk); else sfx.tick(false); }, 160);
  setTimeout(() => {
    spinning = false; sfx.win(); buzz([40, 40, 80]);
    $('spinResult').textContent = r.text; updateSpinBtn(); refreshHome();
  }, 4100);
};

// ---------------- interactive tutorial ----------------
// The match clock stands still at each step until the player has tried the thing (or tapped NEXT).
type TutStep = 'move' | 'aim' | 'ready' | 'remember' | 'hide' | 'hideaim' | 'wait' | 'locked' | 'result' | 'floor';
const tut = { step: '' as TutStep | '', x: 0, z: 0, aim: 0, aimed: false };
let coachNext: (() => void) | null = null;
type Focus = 'move' | 'aim' | 'bar' | null;
let tutFocus: Focus = null;
function setCoach(text: string | null, pulse: 'move' | 'aim' | null = null, opt: { step?: number; title?: string; next?: string; onNext?: () => void; bar?: boolean } = {}) {
  const c = $('coach');
  if (!text) { c.hidden = true; coachNext = null; }
  else {
    $('coachText').textContent = text;
    $('coachTitle').textContent = opt.title ?? '';
    $('coachStep').textContent = opt.step ? `STEP ${opt.step} OF 6` : 'TUTORIAL';
    const nb = $('coachNext'); nb.hidden = !opt.next; if (opt.next) nb.textContent = opt.next; coachNext = opt.onNext ?? null;
    c.hidden = false; c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
  }
  $('movepad').classList.toggle('pulse', pulse === 'move');
  $('aimpad').classList.toggle('pulse', pulse === 'aim');
  $('bar').classList.toggle('hl', !!(text && opt.bar));
  tutFocus = text ? (pulse ?? (opt.bar ? 'bar' : null)) : null;
  const on = !!(text && match?.tutorial);
  $('tutDim').toggleAttribute('hidden', !on);
  // only the control being taught can be touched
  $('movepad').classList.toggle('tutoff', on && tutFocus !== 'move');
  $('aimpad').classList.toggle('tutoff', on && tutFocus !== 'aim');
  $('pauseBtn').classList.toggle('tutoff', on);
  $('movepad').classList.toggle('demo', on && tutFocus === 'move');
  $('aimpad').classList.toggle('demo', on && tutFocus === 'aim');
  lastSpot = ''; updateSpot();
}
let lastSpot = '';
/** Cuts holes in the dark overlay: the arena always, plus the control for this step (with a glowing ring). */
function updateSpot() {
  if ($('tutDim').hasAttribute('hidden')) return;
  const box = (l: number, t: number, r: number, b: number, rad: number) => [Math.round(l), Math.round(t), Math.round(r - l), Math.round(b - t), rad];
  const holes: number[][] = [];
  // arena: bounds of the cage on screen
  let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
  for (const [x, z] of cageCorners()) for (const y of [0, 1.4]) {
    const p = view.worldToScreen(x, y, z); l = Math.min(l, p.x); r = Math.max(r, p.x); t = Math.min(t, p.y); b = Math.max(b, p.y);
  }
  holes.push(box(Math.max(4, l - 6), t - 6, Math.min(innerWidth - 4, r + 6), b + 6, 28));
  let ring: number[] | null = null;
  if (tutFocus === 'move' || tutFocus === 'aim') {
    const q = $(tutFocus === 'move' ? 'movepad' : 'aimpad').getBoundingClientRect();
    ring = box(q.left - 10, q.top - 34, q.right + 10, q.bottom + 10, 26);
  } else if (tutFocus === 'bar') {
    const q = $('bar').getBoundingClientRect();
    ring = box(q.left - 8, q.top - 8, q.right + 8, q.bottom + 8, 16);
  }
  if (ring) holes.push(ring);
  const key = JSON.stringify(holes); if (key === lastSpot) return; lastSpot = key;
  const rect = (h: number[]) => `<rect x="${h[0]}" y="${h[1]}" width="${h[2]}" height="${h[3]}" rx="${h[4]}"/>`;
  $('tutHoles').innerHTML = holes.map(rect).join('');
  $('tutRings').innerHTML = ring ? rect(ring) : '';
}
addEventListener('resize', () => { lastSpot = ''; updateSpot(); });
$('coachNext').onclick = () => { sfx.click(); const f = coachNext; coachNext = null; f?.(); };
$('coachSkip').onclick = () => { sfx.click(); finishTutorial(false); };
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
function tutGo(step: TutStep) {
  const m = match; if (!m || !m.tutorial) return;
  tut.step = step; const me = m.me;
  switch (step) {
    case 'move': tut.x = me.x; tut.z = me.z;
      return setCoach('Drag the MOVE stick at the bottom left to walk your character around.', 'move', { step: 1, title: 'MOVE', next: 'NEXT', onNext: () => tutGo('aim') });
    case 'aim': tut.aim = me.aim; tut.aimed = false;
      return setCoach('Now drag the AIM stick at the bottom right to point your laser.', 'aim', { step: 2, title: 'AIM', next: 'NEXT', onNext: () => tutGo('ready') });
    case 'ready':
      return setCoach('You can move and aim! Let\'s play a real round against 2 rivals.', null, { step: 2, title: 'NICE!', next: 'START ROUND', onNext: () => m.beginRounds() });
    case 'remember': m.hold = true;
      return setCoach('Your rivals show up for a few seconds. Remember where they stand! The bar at the top is the timer.', null,
        { step: 3, title: 'REMEMBER', bar: true, next: 'GOT IT', onNext: () => { m.hold = false; setCoach('Remember their spots… they hide when the timer runs out!', null, { step: 3, title: 'REMEMBER', bar: true, next: 'NEXT', onNext: () => { m.t = Math.min(m.t, 0.05); } }); } });
    case 'hide': m.hold = true; tut.x = me.x; tut.z = me.z;
      return setCoach('Everyone is hiding, and only you can see yourself. Move to a new spot, off the pink outer ring: it falls at the end of the round!', 'move', { step: 4, title: 'HIDE', next: 'NEXT', onNext: () => tutGo('hideaim') });
    case 'hideaim': tut.aim = me.aim; tut.aimed = false;
      return setCoach('Now aim your laser at where a rival was standing. They might still be there!', 'aim', { step: 4, title: 'AIM AT A RIVAL', next: 'NEXT', onNext: () => tutGo('wait') });
    case 'wait': m.hold = false; m.t = Math.min(m.t, 5);
      return setCoach('When the timer runs out, the lasers lock and fire. Keep your aim!', null, { step: 4, title: 'GET READY', bar: true, next: 'LOCK IN', onNext: () => { m.t = Math.min(m.t, 0.05); } });
    case 'locked': m.hold = true;
      return setCoach('Time\'s up! Every laser is locked. When they fire, everyone appears at the same time.', null,
        { step: 5, title: 'LOCKED!', next: 'FIRE!', onNext: () => { m.hold = false; setCoach(null); } });
    case 'result': {
      m.hold = true;
      const mine = m.shots.find(x => x.from === m.me);
      return setCoach(mine?.hit ? `Your laser hit ${mine.hit.name}. Anyone hit by a laser is out!` : 'Your laser missed. Rivals move while hidden, so guess where they went, not just where they were.',
        null, { step: 5, title: mine?.hit ? 'GREAT SHOT!' : 'MISSED!', next: 'NEXT', onNext: () => { m.hold = false; } });
    }
    case 'floor': m.hold = true;
      return setCoach('The pink outer ring fell! Anyone standing on it is out. The floor shrinks every round, and the last player standing wins.', null,
        { step: 6, title: 'FLOOR DROP', next: 'FINISH', onNext: () => finishTutorial(true) });
  }
}
function tutTick() {
  const m = match; if (!m || !m.tutorial || !tut.step) return;
  const me = m.me;
  if (tut.step === 'move' && Math.hypot(me.x - tut.x, me.z - tut.z) > 1.5) tutGo('aim');
  else if (tut.step === 'aim' && (tut.aimed && angleGap(me.aim, tut.aim) > 0.7)) tutGo('ready');
  else if (tut.step === 'hide' && Math.hypot(me.x - tut.x, me.z - tut.z) > 1.2 && m.safeFromDrop(me)) tutGo('hideaim');
  else if (tut.step === 'hideaim' && tut.aimed && angleGap(me.aim, tut.aim) > 0.25) tutGo('wait');
}
/** Ends the tutorial (finished or skipped): first time gives 100 coins, then straight to choosing a mode. */
function finishTutorial(done: boolean) {
  const m = match; if (m) m.hold = false;
  tut.step = ''; setCoach(null);
  const first = !profile.tutorialDone;
  if (first) { profile.tutorialDone = true; addCoins(100); }
  track(done ? 'tutorial_complete' : 'tutorial_skip', { first });
  paused = false;
  show('home');
  if (first) toast(done ? 'Tutorial done! +100 coins' : 'Tutorial skipped. +100 coins to get you started');
  setTimeout(() => show('play'), first ? 900 : 300);
}

// ---------------- match ----------------
function pick<T>(a: T[]) { return a[Math.floor(Math.random() * a.length)]; }
function buildSeats(bots: number): SeatSpec[] {
  const mine = item(profile.equip.laser);
  const others = SEAT_COLORS.filter(c => c.toLowerCase() !== mine.color!.toLowerCase());
  const seats: SeatSpec[] = [{ name: 'You', color: mine.color!, rainbow: !!mine.rainbow, human: true, look: myLook() }];
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < bots; i++) seats.push({
    name: names[i], color: others[i % others.length], human: false,
    look: { outfit: pick(NPC_OUTFITS), hat: pick(['hat_none', 'hat_none', 'hat_cap', 'hat_band']), hair: HAIR_COLORS[(i + 1) % HAIR_COLORS.length],
      gun: pick(['gun_classic', 'gun_classic', 'gun_camo', 'gun_candy']), fx: 'fx_spark', dance: 'dance_hop' },
  });
  return seats;
}

const PHASE_LABEL: Record<string, string> = { practice: 'PRACTICE', intro: 'REMEMBER!', hide: 'HIDE & AIM', lock: 'LOCKED', fire: 'FIRE!', drop: 'FLOOR DROP', over: '' };
let lastSetup = { tutorial: false, online: false, room: '' };

function startMatch(tutorial: boolean) {
  const ar = arena(tutorial ? 'cage' : currentArena());
  const m = new Match('bots', buildSeats(tutorial ? 2 : setup.bots), { diff: tutorial ? 'easy' : setup.diff, arena: ar, tutorial });
  track('match_start', { arena: ar.id, bots: m.players.length - 1, diff: m.diff, tutorial });
  beginMatch(m);
  m.start();
}

/** Shared by offline and online matches: hook the HUD, sounds and banners to a match. */
function beginMatch(m: Match) {
  view.clearPreview(); $('labels').innerHTML = '';
  match = m;
  lastSetup = { tutorial: m.tutorial, online: m.online, room: m.online ? session?.roomCode ?? '' : '' };
  tut.step = '';
  const ar = m.arena;
  view.setArena(ar);
  view.setMatch(m); view.setFloor(profile.equip.floor);
  m.on(e => {
    if (match !== m) return;
    switch (e.type) {
      case 'round':
        $('roundTag').textContent = 'ROUND ' + e.round;
        banner('ROUND ' + e.round, e.final ? 'Final platform! Lasers get wider' : 'Remember where everyone is');
        sfx.round(); chips();
        if (m.tutorial && e.round === 1) tutGo('remember');
        break;
      case 'phase':
        $('phaseTag').textContent = e.phase === 'drop' && m.final ? 'SUDDEN DEATH' : PHASE_LABEL[e.phase];
        if (e.phase === 'hide') banner('HIDE!', 'Everyone is invisible', 800, BANNER.blue);
        if (m.tutorial && e.phase === 'practice') { $('roundTag').textContent = 'TUTORIAL'; tutGo('move'); }
        if (m.tutorial && m.round === 1 && e.phase === 'hide') tutGo('hide');
        if (m.tutorial && m.round === 1 && e.phase === 'lock') tutGo('locked');
        updateControls();
        break;
      case 'tick': sfx.tick(e.sec === 1); if (e.sec === 1) buzz(15); break;
      case 'lock': banner('LOCK!', '', 600, BANNER.red); sfx.lock(); buzz(40); break;
      case 'fire': {
        view.showShots(m); sfx.fire();
        if (e.victims.length) {
          setTimeout(() => sfx.hit(), 120);
          const meHit = e.victims.includes(m.me);
          buzz(meHit ? [80, 60, 120] : 50);
          const v = e.victims[0];
          banner(e.victims.length > 1 ? `${e.victims.length} DOWN!` : meHit ? 'YOU\'RE OUT!' : `${v.name.toUpperCase()} IS OUT!`, meHit && m.online ? 'Now spectating' : '', meHit ? 1400 : 1000, meHit ? BANNER.red : BANNER.gold);
        } else banner('MISSED!', 'Everyone dodged', 900, BANNER.white);
        if (m.tutorial && m.round === 1) setTimeout(() => { if (match === m) tutGo('result'); }, 700);
        chips(); updateControls();
        break;
      }
      case 'drop':
        sfx.drop(); buzz(30); if (e.fell.length) banner('FELL!', e.fell.map(p => p.name).join(' · '), 1000, BANNER.red); chips(); updateControls();
        if (m.tutorial && m.round === 1) setTimeout(() => { if (match === m) tutGo('floor'); }, 900);
        break;
      case 'sudden': banner('SUDDEN DEATH', 'Lasers get wider', 1000, BANNER.red); break;
      case 'over': if (m.tutorial) { finishTutorial(true); break; } setCoach(null); updateControls(); setTimeout(() => { if (match === m && screen !== 'result') results(m); }, 1400); break;
    }
  });
  paused = false;
  show('game');
  view.snapCamera();
}
$('pauseBtn').onclick = () => { sfx.click(); pause(); };
// online, after you're out: leave early and get your results now (your place is already decided)
$('specLeave').onclick = () => {
  const m = match; if (!m || !m.online || m.me.alive) return;
  sfx.click(); track('spectate_leave', { round: m.round });
  session?.leave(); session = null; $('pingTag').hidden = true; $('specbar').hidden = true;
  results(m);
};
$('resumeBtn').onclick = () => { sfx.click(); paused = false; show('game'); };
$('pauseBtn').addEventListener('click', () => { if (match?.online) paused = false; });
$('quitBtn').onclick = () => { sfx.click(); paused = false; show('home'); };
// a between-match ad may show here (only when due: see INTERSTITIAL), then carry on
$('homeBtn').onclick = async () => { sfx.click(); await maybeInterstitial(); show('home'); };
$('againBtn').onclick = async () => { sfx.click(); await maybeInterstitial(); if (lastSetup.room) return openOnline({ kind: 'join', code: lastSetup.room }); if (lastSetup.online) return openOnline(); if (!arenaUnlocked(currentArena())) return show('home'); startMatch(lastSetup.tutorial && !profile.tutorialDone); };
function pause() { if (!match || match.phase === 'over' || screen !== 'game') return; paused = true; show('pause'); }

function chips() {
  if (!match) return;
  $('chips').innerHTML = '';
  for (const p of match.players) {
    const c = document.createElement('span'); c.className = 'chip' + (p.alive ? '' : ' out');
    c.innerHTML = '<b></b>'; (c.firstChild as HTMLElement).style.setProperty('--c', p.color);
    c.append(p.name.toUpperCase()); $('chips').appendChild(c);
  }
}

function updateControls() {
  const m = match, c = m?.controlled();
  const inGame = screen === 'game';
  $('aimpad').hidden = $('movepad').hidden = !(inGame && c);
  const spec = !!(inGame && m?.spectating);
  if (spec) { const left = m!.alive.length; $('specSub').textContent = `${left} PLAYER${left === 1 ? '' : 'S'} LEFT`; }
  $('specbar').hidden = !spec;
  if (!c) { moveStick.reset(); aimStick.reset(); }
  const hint = $('hint');
  if (inGame && m?.phase === 'hide' && c && !m.tutorial && m.round <= 1 && profile.stats.matches < 3) { hint.hidden = false; hint.textContent = 'Move somewhere new. Aim where you think someone went!'; }
  else hint.hidden = true;
}

let lastCoins = 0, doubled = false;
$('doubleBtn').onclick = async () => {
  if (doubled) return;
  const db = $('doubleBtn') as HTMLButtonElement; db.disabled = true;
  const ok = await watchAd();
  if (!ok) { db.disabled = false; sfx.denied(); toast(adProblemText('bonus')); return; }
  doubled = true; addCoins(lastCoins); track('double_coins', { coins: lastCoins }); sfx.buy(); buzz([40, 40, 80]);
  $('stCoins').textContent = '+' + lastCoins * 2; db.classList.add('used'); $('doubleText').textContent = 'COINS DOUBLED!';
};

function ord(n: number) { const s = ['TH', 'ST', 'ND', 'RD'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

function results(m: Match) {
  updateControls();
  const me = m.me, place = m.placeOf(me), kills = me.kills;
  const won = me.alive && m.alive.length === 1;
  const draw = !won && m.alive.length === 0 && !!m.out[m.out.length - 1]?.includes(me);   // the last ones standing went out together
  const quickOnline = m.online && !lastSetup.room;   // the online bonus is for quick matches (rooms with bots could be farmed)
  let coins = Math.round((REWARDS.perMatch + me.survived * REWARDS.perRoundSurvived + kills * REWARDS.perKill + (won ? REWARDS.win : 0)) * diffMult[m.diff] * (quickOnline ? 1.3 : 1));
  // coin booster bought with gems
  let boostNote = '';
  if (!m.tutorial && profile.boost.left > 0 && coins > 0) {
    const extra = Math.round(coins * (profile.boost.mult - 1));
    coins += extra; profile.boost.left--;
    boostNote = `${profile.boost.mult === 2 ? '2X' : '+50%'} BOOST · ${profile.boost.left} LEFT`;
    if (!profile.boost.left) profile.boost.mult = 1;
  }
  if (m.online) { profile.online.matches++; if (won) profile.online.wins++; }
  if (!m.tutorial) matchFinishedForAds();
  const firstTime = m.tutorial && !profile.tutorialDone;
  if (firstTime) { coins += 100; profile.tutorialDone = true; track('tutorial_complete', { won }); }
  const sub = firstTime ? 'Tutorial complete! Here are 100 bonus coins.'
    : won ? `Last one standing out of ${m.players.length}!`
    : draw ? 'Everyone left went out at the same time.'
    : me.how === 'fell' ? 'You were on the outer ring when it dropped.'
    : me.killedBy ? `${me.killedBy.name} guessed where you went.` : 'You got caught in a laser.';
  won ? sfx.win() : sfx.lose();
  profile.stats.matches++; profile.stats.wins += won ? 1 : 0; profile.stats.kills += kills;
  profile.stats.bestRound = Math.max(profile.stats.bestRound, m.round);
  addCoins(coins);

  // XP and levels
  const startFrac = profile.level >= MAX_LEVEL ? 1 : profile.xp / xpToNext(profile.level);
  const xp = Math.round(matchXp({ rounds: me.survived, kills, won, diff: m.diff }) * (quickOnline ? 1.3 : 1));
  const ups = addXp(xp);
  track('match_end', { arena: m.arena.id, diff: m.diff, bots: m.players.length - 1, won, place, kills, rounds: m.round, coins, xp });
  for (const u of ups) track('level_up', { level: u.level });
  const done = m.tutorial ? [] : trackMatch({ won, kills, rounds: me.survived, diff: m.diff, reachedFinal: m.reachedFinal, bots: m.players.length - 1 });

  const t = $('resTitle'); t.textContent = won ? 'VICTORY!' : draw ? 'DRAW!' : 'ELIMINATED'; t.className = 'ribbon ' + (won || draw ? 'win' : 'lose');
  $('resLabel').textContent = `${m.arena.name.toUpperCase()} · ${lastSetup.room ? 'FRIENDS' : m.online ? 'ONLINE' : m.diff.toUpperCase()}`;
  $('resSub').textContent = sub;
  $('stPlace').textContent = ord(place);
  $('stKills').textContent = String(kills);
  $('stCoins').textContent = '+' + coins;
  $('boostNote').hidden = !boostNote; $('boostNote').textContent = boostNote;
  lastCoins = coins; doubled = false;
  const db = $('doubleBtn') as HTMLButtonElement;
  db.hidden = coins <= 0 || (!profile.noAds && adsLeftToday() <= 0);
  db.disabled = false; db.classList.remove('used');
  $('doubleText').textContent = profile.noAds ? `DOUBLE COINS (+${coins})` : `WATCH AD: DOUBLE COINS (+${coins})`;
  $('resXp').textContent = `+${xp} XP`;
  $('resLvl').textContent = String(profile.level);
  const fill = $('resXpFill');
  fill.style.transition = 'none'; fill.style.transform = `scaleX(${ups.length ? 0 : startFrac})`; void fill.offsetWidth; fill.style.transition = '';
  setTimeout(() => (fill.style.transform = `scaleX(${profile.level >= MAX_LEVEL ? 1 : profile.xp / xpToNext(profile.level)})`), 350);
  const lu = $('levelUps'); lu.innerHTML = '';
  for (const u of ups) {
    const d = document.createElement('div'); d.className = 'lvup';
    d.textContent = `LEVEL UP! LEVEL ${u.level} · +${u.coins} COINS` + (u.unlocks.length ? ` · UNLOCKED ${u.unlocks.join(', ').toUpperCase()}` : '');
    lu.appendChild(d);
  }
  if (ups.length) setTimeout(() => { sfx.win(); buzz([40, 40, 80]); }, 600);
  const md = $('missionDone'); md.innerHTML = '';
  for (const name of done) { const d = document.createElement('div'); d.className = 'mdone'; d.textContent = `MISSION DONE: ${name.toUpperCase()} · CLAIM IT ON THE HOME SCREEN`; md.appendChild(d); }
  show('result');
}

// ---------------- input ----------------
const canvas = $('view');
let dragging = false;
canvas.addEventListener('pointerdown', e => {
  if (screen !== 'game' || !match?.controlled()) return;
  unlockAudio(); dragging = true;
  const g = view.screenToGround(e.clientX, e.clientY); if (g) match.setTarget(g.x, g.z);
  try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
canvas.addEventListener('pointermove', e => {
  if (screen !== 'game' || !match?.controlled()) return;
  const g = view.screenToGround(e.clientX, e.clientY); if (!g) return;
  if (e.pointerType === 'mouse' && !(e.buttons & 1)) { match.aimAtPoint(g.x, g.z); tut.aimed = true; }
  else if (dragging) match.setTarget(g.x, g.z);
});
addEventListener('pointerup', () => (dragging = false));

// Twin sticks. Each stick tracks its own finger, so you can move and aim at the same time.
class Stick {
  x = 0; y = 0; mag = 0; private id: number | null = null;
  constructor(el: HTMLElement, onMove?: (dx: number, dy: number, mag: number) => void) {
    const knob = el.querySelector('.knob') as HTMLElement;
    const upd = (e: PointerEvent) => {
      const r = el.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const L = Math.hypot(dx, dy), max = r.width * 0.32, k = Math.min(L, max) / (L || 1);
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      this.mag = L < 8 ? 0 : Math.min(1, L / max);
      this.x = L ? dx / L : 0; this.y = L ? dy / L : 0;
      if (this.mag) onMove?.(this.x, this.y, this.mag);
    };
    el.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); unlockAudio(); this.id = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } el.classList.add('active'); upd(e); });
    el.addEventListener('pointermove', e => { if (e.pointerId === this.id) upd(e); });
    const end = (e: PointerEvent) => { if (e.pointerId === this.id) this.reset(); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    this.reset = () => { this.id = null; this.mag = 0; knob.style.transform = ''; el.classList.remove('active'); };
  }
  reset() { /* set in constructor */ }
}
const aimStick = new Stick($('aimpad'), (dx, dy) => {
  const c = match?.controlled(); if (!c) return;
  const a = view.screenDirToAngle(c.x, c.z, dx, dy);
  if (a !== null) { match!.setAim(a); tut.aimed = true; }
});
const moveStick = new Stick($('movepad'));
function applySwap() { $('app').classList.toggle('swap', profile.swapSticks); }
applySwap();

addEventListener('keydown', e => {
  keys.add(e.key.toLowerCase());
  if (e.key === 'Escape') { if (screen === 'game') pause(); else if (screen === 'pause') $('resumeBtn').click(); }
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'game') pause(); });

// Android back button
import('@capacitor/app').then(({ App }) => {
  App.addListener('backButton', () => {
    if (!$('fakead').hidden) return;
    if (!$('fakebuy').hidden) { $('fakebuyNo').click(); return; }
    if (screen === 'game') pause();
    else if (screen === 'spin' && spinning) return;
    else if (screen === 'pause') $('resumeBtn').click();
    else if (screen === 'home') App.exitApp();
    else show('home');
  });
}).catch(() => { /* running in a browser */ });

// ---------------- graphics quality ----------------
function applyGfx() { view.setQuality(profile.gfx === 'low' || (profile.gfx === 'auto' && autoLow) ? 'low' : 'high'); }
let autoLow = (navigator.hardwareConcurrency || 8) <= 4 || ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8) <= 3;
applyGfx();
let slowFrames = 0, sampled = 0;
function watchSpeed(realDt: number) {
  // if the phone keeps missing frames during a match, switch to Low automatically
  if (profile.gfx !== 'auto' || autoLow || screen !== 'game') return;
  sampled++; if (realDt > 1 / 40) slowFrames++;
  if (sampled >= 180) {
    if (slowFrames / sampled > 0.35) { autoLow = true; applyGfx(); }
    sampled = slowFrames = 0;
  }
}

// ---------------- loop ----------------
// The rules run at a fixed 60 steps per second, so the game never slows down on a slow phone;
// a slow phone just shows fewer frames.
const STEP = 1 / 60;
let last = performance.now(), acc = 0;
const tmpDir = { x: 0, z: 0 };
function stickToWorld(sx: number, sy: number) {
  const c = match?.controlled(); if (!c) return null;
  const a = view.screenDirToAngle(c.x, c.z, sx, sy); if (a === null) return null;
  tmpDir.x = Math.cos(a); tmpDir.z = Math.sin(a); return tmpDir;
}
function frame(now: number) {
  const realDt = Math.min(0.25, (now - last) / 1000); last = now;
  watchSpeed(realDt);
  const onlineRunning = !!match?.online && (screen === 'game' || screen === 'pause');
  if (match && (onlineRunning || (!paused && screen === 'game'))) {
    acc += realDt;
    const kx = (+keys.has('d') || +keys.has('arrowright')) - (+keys.has('a') || +keys.has('arrowleft'));
    const kz = (+keys.has('s') || +keys.has('arrowdown')) - (+keys.has('w') || +keys.has('arrowup'));
    const dir = moveStick.mag ? stickToWorld(moveStick.x, moveStick.y) : null;
    while (acc >= STEP && match) {
      if (dir) match.nudge(dir.x, dir.z, STEP, moveStick.mag);
      else if (kx || kz) { const L = Math.hypot(kx, kz); match.nudge(kx / L, kz / L, STEP); }
      match.update(STEP);
      acc -= STEP;
    }
    tutTick(); updateSpot();
    session?.frame(realDt);
    if (match) $('barFill').style.transform = `scaleX(${Math.max(0, match.t / match.tt)})`;
  } else if (match && screen === 'result') {
    match.update(realDt);   // let falling tiles / effects / the winner's dance play behind the results card
  } else acc = 0;
  view.render(realDt);
  requestAnimationFrame(frame);
}
// ---------------- loading screen + first launch ----------------
let booted = false;
const TIPS = ['TIP: The pink outer ring falls after every round.', 'TIP: Move during HIDE. Rivals remember where you stood!', 'TIP: Aim where someone will be, not where they were.',
  'TIP: Lasers get wider on the final platform.', 'TIP: Come back every day for a bigger reward.'];
$('splashTip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
function splash(frac: number) { const f = $('splashFill'); f.dataset.done = '1'; f.style.transform = `scaleX(${frac})`; }
async function boot() {
  const t0 = performance.now();
  splash(0.7);
  // wait for the game fonts (so nothing jumps) and a few rendered frames, but never more than 3 s
  await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]);
  await new Promise(r => setTimeout(r, Math.max(0, 1100 - (performance.now() - t0))));
  splash(1);
  await new Promise(r => setTimeout(r, 450));
  booted = true;
  frameCharacter();
  $('splash').classList.add('gone'); setTimeout(() => $('splash').remove(), 600);
  if (!profile.onboarded) {
    show('onboard');
    openOnboarding(profile.name, name => {
      profile.name = name; profile.onboarded = true; save(); track('onboarding_done');
      unlockAudio(); startMatch(true);
    }, { click: () => { unlockAudio(); sfx.click(); } }, false);   // the hands-on tutorial teaches the rules now
  } else show('home');
  // the free online server sleeps when idle: poke it now so it's awake by the time you tap PLAY
  if (ONLINE.enabled && profile.tutorialDone) fetch(ONLINE.health, { mode: 'no-cors' }).catch(() => { /* offline */ });
}
show('home');
requestAnimationFrame(frame);
boot();
initAds();
track('app_open', { level: profile.level, matches: profile.stats.matches });
initCloud(() => { refreshHome(); toast('Progress restored from the cloud!'); });
initStore(() => { if (screen === 'shop') renderShop(); refreshHome(); });
{ const g = noAdsDaily(); if (g) setTimeout(() => toast(`NO-ADS PASS: +${g} GEMS TODAY`), 1200); }

// debug hook for automated tests
(window as unknown as { __lc: unknown }).__lc = { get match() { return match; }, get screen() { return screen; }, dropNet: () => (session as unknown as { ws: WebSocket | null })?.ws?.close(), startMatch, setup, profile, show, openDaily, openMissions, openSpin, openShop, refreshHome, recentEvents };
