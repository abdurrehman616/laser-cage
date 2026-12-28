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
for (const t of buildTiles(RINGS)) { const m = new THREE.Mesh(hex, t.ring >= RINGS ? mats[2] : t.ring === 0 ? mats[0] : mats[1]); m.position.set(t.x, -0.175, t.z); m.receiveShadow = true; scene.add(m); }
const base = new THREE.Mesh(new THREE.CylinderGeometry(9.8, 10.6, 1.2, 8), new THREE.MeshStandardMaterial({ color: '#141a55', roughness: .8 })); base.rotation.y = Math.PI / 8; base.position.y = -0.95; scene.add(base);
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
// beams
function beam(from: THREE.Vector3, to: THREE.Vector3, color: string, w = 0.05) {
  const len = from.distanceTo(to), grp = new THREE.Group(); grp.position.copy(from.clone().add(to).multiplyScalar(.5)); grp.lookAt(to);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(w, w, len, 10), new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false })); core.rotation.x = Math.PI / 2; grp.add(core);
  for (const [k, o] of [[2, .8], [4, .28], [8, .1]] as const) { const g = new THREE.Mesh(new THREE.CylinderGeometry(w * k, w * k, len, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); g.rotation.x = Math.PI / 2; grp.add(g); }
  scene.add(grp);
  const pl = new THREE.PointLight(color, 6, 6, 1.5); pl.position.copy(from.clone().lerp(to, .5)).setY(.6); scene.add(pl);
}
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
  const aim = aimDeg * Math.PI / 180; c.root.position.set(x, 0, z); c.root.rotation.y = -aim;
  c.root.traverse(o => { (o as THREE.Mesh).castShadow = true; }); scene.add(c.root); c.root.updateMatrixWorld(true);
  const tip = new THREE.Vector3(); c.gunTip.getWorldPosition(tip);
  const dir = new THREE.Vector3(Math.cos(aim), 0, Math.sin(aim)); let L = 0; while (L < 30 && Math.hypot(tip.x + dir.x * L, tip.z + dir.z * L) < 9.1) L += 0.05;
  beam(tip, tip.clone().addScaledVector(dir, L), laser);
}
const cam = new THREE.PerspectiveCamera(+(q.get('fov') ?? 38), W / H, .1, 100);
const cp = (q.get('cam') || '0,9.5,15').split(',').map(Number); cam.position.set(cp[0], cp[1], cp[2]);
const lk = (q.get('look') || '0,0,0.5').split(',').map(Number); cam.lookAt(lk[0], lk[1], lk[2]);
if (q.get('roll')) cam.rotateZ(+q.get('roll')! * Math.PI / 180);
r.render(scene, cam);
(window as unknown as { done: boolean }).done = true;
