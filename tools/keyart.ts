// Key art for store / video: the whole cage, a full lobby, lasers criss-crossing.  /tools/keyart.html?w=1920&h=1080
import * as THREE from 'three';
import { buildCharacter } from '../src/render/models';
import { buildTiles } from '../src/game/arena';
const q = new URLSearchParams(location.search);
const W = +(q.get('w') ?? 1920), H = +(q.get('h') ?? 1080);
const canvas = document.getElementById('c') as HTMLCanvasElement; canvas.width = W; canvas.height = H;
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setSize(W, H, false); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
{ const g = document.createElement('canvas'); g.width = 4; g.height = 512; const x = g.getContext('2d')!;
  const gr = x.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#2a1060'); gr.addColorStop(0.45, '#151a6a'); gr.addColorStop(1, '#070a2a'); x.fillStyle = gr; x.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(g); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; }
scene.fog = new THREE.Fog('#120f50', 18, 42);
scene.add(new THREE.HemisphereLight('#9fb4ff', '#1a1040', 0.9));
const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(-6, 14, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 }); scene.add(sun);
// floor
const RINGS = 4, hex = new THREE.CylinderGeometry(0.95, 0.95, 0.35, 6);
const mats = [new THREE.MeshStandardMaterial({ color: '#9aa3c4', roughness: .55 }), new THREE.MeshStandardMaterial({ color: '#5d6690', roughness: .6 }),
  new THREE.MeshStandardMaterial({ color: '#ff8fb0', roughness: .5, emissive: '#ff3d7a', emissiveIntensity: .35 })];
const tiles: { m: THREE.Mesh; ring: number; x: number; z: number }[] = [];
for (const t of buildTiles(RINGS)) { const m = new THREE.Mesh(hex, t.ring >= RINGS ? mats[2] : t.ring === 0 ? mats[0] : mats[1]); m.position.set(t.x, -0.175, t.z); m.receiveShadow = true; scene.add(m); tiles.push({ m, ring: t.ring, x: t.x, z: t.z }); }
const plinth = new THREE.Mesh(new THREE.CylinderGeometry(9.8, 10.6, 1.2, 8), new THREE.MeshStandardMaterial({ color: '#141a55', roughness: .8 })); plinth.rotation.y = Math.PI / 8; plinth.position.y = -0.95; scene.add(plinth);
// fence
{ const FR = 9.2, Hh = 2.3;
  const lk = document.createElement('canvas'); lk.width = lk.height = 64; const g = lk.getContext('2d')!; g.strokeStyle = '#dfe6ff'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke();
  const tex = new THREE.CanvasTexture(lk); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(10, 3); tex.colorSpace = THREE.SRGBColorSpace;
  const panelM = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: .3, side: THREE.DoubleSide });
  const postM = new THREE.MeshStandardMaterial({ color: '#e9eef1', metalness: .4, roughness: .4 }), railM = new THREE.MeshStandardMaterial({ color: '#ffcf33', emissive: '#ffb000', emissiveIntensity: .25 });
  const pts = Array.from({ length: 8 }, (_, i) => { const a = Math.PI / 8 + i * Math.PI / 4; return new THREE.Vector3(Math.cos(a) * FR, 0, Math.sin(a) * FR); });
  pts.forEach((p, i) => { const post = new THREE.Mesh(new THREE.BoxGeometry(.2, Hh, .2), postM); post.position.set(p.x, Hh / 2, p.z); scene.add(post);
    const n = pts[(i + 1) % 8], len = p.distanceTo(n), mid = p.clone().add(n).multiplyScalar(.5);
    const pan = new THREE.Mesh(new THREE.PlaneGeometry(len, Hh), panelM); pan.position.set(mid.x, Hh / 2, mid.z); pan.lookAt(0, Hh / 2, 0); scene.add(pan);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, .12, .12), railM); rail.position.set(mid.x, Hh, mid.z); rail.lookAt(0, Hh, 0); scene.add(rail); }); }
// beams: unit-length so they can grow / shrink each frame
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
function makeBeam(color: string, w = 0.05) {
  const grp = new THREE.Group();
  const core = new THREE.Mesh(new THREE.CylinderGeometry(w, w, 1, 10), new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false })); core.rotation.x = Math.PI / 2; grp.add(core);
  for (const [k, o] of [[2, .8], [4, .28], [8, .1]] as const) { const g = new THREE.Mesh(new THREE.CylinderGeometry(w * k, w * k, 1, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); g.rotation.x = Math.PI / 2; grp.add(g); }
  scene.add(grp);
  const spr = (c: string) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); scene.add(m); return m; };
  const muzzle = spr(color), hit = spr(color), hitCore = spr('#ffffff');
  const pl = new THREE.PointLight(color, 6, 6, 1.5); scene.add(pl);
  const hitPl = new THREE.PointLight(color, 4, 4, 1.5); scene.add(hitPl);
  return { grp, muzzle, hit, hitCore, pl, hitPl };
}
type Beam = ReturnType<typeof makeBeam>;
const beams: Beam[] = []; const rigs: ReturnType<typeof buildCharacter>[] = []; const base: { x: number; z: number; aim: number }[] = [];
// lobby: [x, z, aimDeg, outfit, hat, gun, hair, laser]
const LOBBY: [number, number, number, string, string, string, string, string][] = [
  [0.4, 2.2, -100, 'fit_classic', 'hat_crown', 'gun_gold', '#3a2a20', '#ff4d6d'],
  [-4.3, -1.2, -12, 'fit_ninja', 'hat_band', 'gun_neon', '#d8432a', '#33e0ff'],
  [4.6, -2.0, 160, 'fit_astro', 'hat_helmet', 'gun_classic', '#f2d86c', '#ffcf33'],
  [-2.2, -5.0, 62, 'fit_desert', 'hat_cap', 'gun_camo', '#2fb3a5', '#5ef0c0'],
  [3.0, 4.8, -140, 'fit_cricket', 'hat_none', 'gun_candy', '#7a4bd1', '#c77dff'],
  [-5.4, 3.6, -30, 'fit_classic', 'hat_cap', 'gun_dragon', '#e09a3a', '#ff8a2a'],
];
for (const [x, z, aimDeg, outfit, hat, gun, hair, laser] of LOBBY) {
  const c = buildCharacter({ outfit, hat, hair, gun, fx: '', dance: '' }, laser);
  c.root.traverse(o => { (o as THREE.Mesh).castShadow = true; }); scene.add(c.root);
  rigs.push(c); base.push({ x, z, aim: aimDeg * Math.PI / 180 }); beams.push(makeBeam(laser));
}
const tmpV = new THREE.Vector3();
/** Pose every player and their laser.  fire(i) -> 0..1 how far the beam has grown (0 = off), plus a flash 0..1 right after firing. */
function pose(t: number, fire: (i: number) => { p: number; flash: number; fade: number }, walk: number) {
  rigs.forEach((c, i) => {
    const b = base[i], w = t * 1.5708 * walk + i * 1.3;
    const x = b.x + Math.cos(w) * 0.5 * walk, z = b.z + Math.sin(w) * 0.5 * walk;
    const f = fire(i);
    const aim = b.aim + Math.sin(t * 1.5708 + i * 2.1) * 0.4 * walk;
    c.root.position.set(x, Math.abs(Math.sin(t * 4.7124 + i)) * 0.05 * walk, z); c.root.rotation.y = -aim;
    const sw = Math.sin(t * 9.4248 + i) * 0.55 * walk; c.legL.rotation.z = sw; c.legR.rotation.z = -sw;
    c.body.rotation.z = 0.22 * f.flash;                         // recoil
    c.tipMat.emissiveIntensity = 0.6 + 3 * f.flash;
    c.root.updateMatrixWorld(true); const tip = new THREE.Vector3(); c.gunTip.getWorldPosition(tip);
    const dir = new THREE.Vector3(Math.cos(aim), 0, Math.sin(aim)); let L = 0; while (L < 30 && Math.hypot(tip.x + dir.x * L, tip.z + dir.z * L) < 9.1) L += 0.05;
    const bm = beams[i], on = f.p > 0.001, len = Math.max(0.01, L * f.p), th = (1 + 0.18 * Math.sin(t * 21.991 + i * 1.7) + 0.9 * f.flash) * (1 - f.fade);
    bm.grp.visible = on && th > 0.02; bm.grp.position.copy(tip).addScaledVector(dir, len / 2); bm.grp.lookAt(tmpV.copy(tip).addScaledVector(dir, L)); bm.grp.scale.set(th, th, len);
    bm.pl.visible = on; bm.pl.position.copy(tip).addScaledVector(dir, len / 2).setY(.6); bm.pl.intensity = 6 * f.p * (1 - f.fade);
    bm.muzzle.position.copy(tip); bm.muzzle.scale.setScalar(0.4 + 1.6 * f.flash); bm.muzzle.material.opacity = on ? 0.5 + 0.5 * f.flash : 0;
    const end = tmpV.copy(tip).addScaledVector(dir, len), landed = f.p > 0.98 && f.fade < 1;
    const flick = 0.8 + 0.4 * Math.abs(Math.sin(t * 37.699 + i * 5));
    bm.hit.position.copy(end); bm.hit.scale.setScalar(landed ? 1.4 * flick * (1 - f.fade) : 0.001); bm.hit.material.opacity = landed ? 0.9 : 0;
    bm.hitCore.position.copy(end); bm.hitCore.scale.setScalar(landed ? 0.5 * flick * (1 - f.fade) : 0.001); bm.hitCore.material.opacity = landed ? 1 : 0;
    bm.hitPl.position.copy(end); bm.hitPl.intensity = landed ? 5 * flick * (1 - f.fade) : 0;
  });
}
pose(0, () => ({ p: 1, flash: 0, fade: 0 }), 0);
const cam = new THREE.PerspectiveCamera(+(q.get('fov') ?? 38), W / H, .1, 100);
const cp = (q.get('cam') || '0,9.5,15').split(',').map(Number); cam.position.set(cp[0], cp[1], cp[2]);
const lk = (q.get('look') || '0,0,0.5').split(',').map(Number); cam.lookAt(lk[0], lk[1], lk[2]);
if (q.get('roll')) cam.rotateZ(+q.get('roll')! * Math.PI / 180);
r.render(scene, cam);
// ---- animation (video): mode=title | end
const clamp = (x: number) => Math.max(0, Math.min(1, x)), eo = (p: number) => 1 - Math.pow(1 - p, 3);
(window as any).renderAt = (t: number, mode: string) => {
  let ang: number, h: number, d: number, ly = 2.2;
  if (mode === 'title') { const p = eo(clamp(t / 3.4)); ang = -0.7 + 0.7 * p; h = 3.4 + 6.1 * p; d = 11.6 + 3.4 * p; ly = 0.8 + 1.8 * p; }
  else if (mode === 'loop') { ang = 0.16 * Math.sin(t * 1.5708); h = 9.2 + 0.4 * Math.sin(t * 1.5708 + 1); d = 14.6; ly = 1.6; }
  else { ang = -0.05 + t * 0.05; h = 9.5 - t * 0.12; d = 15 - t * 0.25; ly = 2.6; }
  cam.position.set(Math.sin(ang) * d, h, Math.cos(ang) * d); cam.lookAt(0, ly, 0.5);
  const eo2 = (p: number) => 1 - Math.pow(1 - p, 3), P = mode === 'loop' ? 2 : 1.7;
  pose(t, i => {
    const start = (mode === 'title' ? 0.45 : 0.1) + i * 0.11 - (mode === 'loop' ? 4 : 0);
    if (t < start) return { p: 0, flash: 0, fade: 0 };
    const ph = (t - start) % P;
    if (ph > 1.05) return { p: 0, flash: 0, fade: 0 };          // reload: beam off while they turn
    return { p: eo2(Math.min(1, ph / 0.12)), flash: Math.max(0, 1 - ph / 0.22), fade: Math.max(0, (ph - 0.85) / 0.2) };
  }, 1);
  mats[2].emissiveIntensity = 0.35 + 0.25 * Math.sin(t * 6.2832);
  // end: the pink outer ring falls away, tile by tile
  tiles.forEach((tl, i) => {
    if (mode !== 'end' || tl.ring < RINGS || base.some(c => Math.hypot(c.x - tl.x, c.z - tl.z) < 1.6)) { tl.m.position.y = -0.175; tl.m.rotation.set(0, 0, 0); return; }
    const a = Math.atan2(tl.z, tl.x); const t0 = 1.2 + ((a + Math.PI) / (2 * Math.PI)) * 1.6;
    const k = Math.max(0, t - t0); tl.m.position.y = -0.175 - 4.9 * k * k; tl.m.rotation.set(k * 1.3 * Math.sin(i), 0, k * 1.1 * Math.cos(i));
  });
  r.render(scene, cam);
  return canvas.toDataURL('image/jpeg', 0.92);
};
(window as unknown as { done: boolean }).done = true;
