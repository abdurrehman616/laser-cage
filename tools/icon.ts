// Renders the store / launcher icon from the game's own 3D models.  Open /tools/icon.html?v=<variant> in vite dev.
import * as THREE from 'three';
import { buildCharacter } from '../src/render/models';
import { buildTiles } from '../src/game/arena';

const q = new URLSearchParams(location.search);
const bgOn = q.get('bg') !== '0';
const S = 1024;
const canvas = document.getElementById('c') as HTMLCanvasElement;
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: !bgOn });
r.setSize(S, S, false); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
const scene = new THREE.Scene();

// background: vertical gradient
if (bgOn) {
  const g = document.createElement('canvas'); g.width = 4; g.height = 512; const x = g.getContext('2d')!;
  const gr = x.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#4a63ff'); gr.addColorStop(0.55, '#1d2a85'); gr.addColorStop(1, '#0d1450');
  x.fillStyle = gr; x.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(g); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;
}
scene.add(new THREE.HemisphereLight('#dfeeff', '#2a2050', 1.3));
const sun = new THREE.DirectionalLight('#fff1dc', 2.6); sun.position.set(-4, 9, 6); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); sun.shadow.bias = -0.0005;
scene.add(sun);
const rim = new THREE.DirectionalLight('#ff6f9a', 1.6); rim.position.set(5, 3, -6); scene.add(rim);

// hex floor (same layout as the game: pink outer ring)
const hex = new THREE.CylinderGeometry(0.95, 0.95, 0.3, 6);
const mats = { inner: new THREE.MeshStandardMaterial({ color: '#8a94b4', roughness: 0.6 }), mid: new THREE.MeshStandardMaterial({ color: '#6c7698', roughness: 0.6 }),
  warn: new THREE.MeshStandardMaterial({ color: '#ff8fb0', roughness: 0.55, emissive: '#ff4d7a', emissiveIntensity: 0.15 }) };
const RINGS = +(q.get('rings') ?? 2);
for (const t of q.get('floor') === '0' ? [] : buildTiles(RINGS)) {
  const m = new THREE.Mesh(hex, t.ring >= RINGS ? mats.warn : t.ring === 0 ? mats.inner : mats.mid);
  m.position.set(t.x, -0.15, t.z); m.receiveShadow = true; scene.add(m);
}

const look = { outfit: q.get('fit') || 'fit_classic', hat: q.get('hat') || 'hat_cap', hair: '#3a2a20', gun: q.get('gun') || 'gun_neon', fx: 'fx_spark', dance: 'dance_hop' };
const hero = buildCharacter(look, '#ff4d6d');
hero.root.traverse(o => { (o as THREE.Mesh).castShadow = true; });
const aim = +(q.get('aim') ?? 0.55);           // radians; 0 = +x
hero.root.rotation.y = -aim; hero.root.position.set(0, 0, 0); scene.add(hero.root);

// cage fence: posts + see-through chain-link panels around the floor
if (q.get('fence') !== '0') {
  const FR = RINGS * 1.5 + 1.6, H = 2.1;
  const lk = document.createElement('canvas'); lk.width = lk.height = 64; const g = lk.getContext('2d')!;
  g.strokeStyle = '#e9eef1'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke();
  const tex = new THREE.CanvasTexture(lk); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(6, 3); tex.colorSpace = THREE.SRGBColorSpace;
  const panelM = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.5 });
  const postM = new THREE.MeshStandardMaterial({ color: '#e9eef1', metalness: 0.4, roughness: 0.4 });
  const railM = new THREE.MeshStandardMaterial({ color: '#ffcf33', metalness: 0.3, roughness: 0.4 });
  const pts = Array.from({ length: 8 }, (_, i) => { const a = Math.PI / 8 + i * Math.PI / 4; return new THREE.Vector3(Math.cos(a) * FR, 0, Math.sin(a) * FR); });
  pts.forEach((p, i) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, H, 0.16), postM); post.position.set(p.x, H / 2, p.z); post.castShadow = true; scene.add(post);
    const n = pts[(i + 1) % 8], len = p.distanceTo(n), mid = p.clone().add(n).multiplyScalar(0.5);
    const pan = new THREE.Mesh(new THREE.PlaneGeometry(len, H), panelM); pan.position.set(mid.x, H / 2, mid.z); pan.lookAt(0, H / 2, 0); scene.add(pan);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.1), railM); rail.position.set(mid.x, H, mid.z); rail.lookAt(0, H, 0); scene.add(rail);
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(FR * 1.08, FR * 1.15, 0.6, 8), new THREE.MeshStandardMaterial({ color: '#1a2266', roughness: 0.8 }));
  base.rotation.y = Math.PI / 8; base.position.y = -0.62; scene.add(base);
}
let rivalBeam: THREE.Vector3[] | null = null;
// a rival in the distance
if (q.get('rival') !== '0') {
  const riv = buildCharacter({ outfit: 'fit_ninja', hat: 'hat_band', hair: '#d8432a', gun: 'gun_classic', fx: '', dance: '' }, '#33e0ff');
  riv.root.traverse(o => { (o as THREE.Mesh).castShadow = true; });
  const rp = (q.get('rp') || '-1.8,-2.4,-0.9').split(',').map(Number); riv.root.position.set(rp[0], 0, rp[1]); riv.root.rotation.y = -rp[2]; scene.add(riv.root);
  riv.root.updateMatrixWorld(true); const rt = new THREE.Vector3(); riv.gunTip.getWorldPosition(rt);
  rivalBeam = [rt, rt.clone().add(new THREE.Vector3(Math.cos(rp[2]), 0, Math.sin(rp[2])).multiplyScalar(12))];
}

// laser beams: bright core + soft glow
function beam(from: THREE.Vector3, to: THREE.Vector3, color: string, w = 0.06) {
  const len = from.distanceTo(to); const mid = from.clone().add(to).multiplyScalar(0.5);
  const grp = new THREE.Group(); grp.position.copy(mid); grp.lookAt(to);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(w, w, len, 12), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
  core.rotation.x = Math.PI / 2; grp.add(core);
  for (const [k, o] of [[1.8, 0.85], [3.2, 0.3], [5.5, 0.1]] as const) {
    const gl = new THREE.Mesh(new THREE.CylinderGeometry(w * k, w * k, len, 16), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    gl.rotation.x = Math.PI / 2; grp.add(gl);
  }
  scene.add(grp);
}
hero.root.updateMatrixWorld(true);
const tip = new THREE.Vector3(); hero.gunTip.getWorldPosition(tip);
const dir = new THREE.Vector3(Math.cos(aim), 0, Math.sin(aim));
beam(tip, tip.clone().addScaledVector(dir, 14), '#ff4d6d', +(q.get('bw') ?? 0.04));
if (rivalBeam) beam(rivalBeam[0], rivalBeam[1], '#33e0ff', 0.045);


const cam = new THREE.PerspectiveCamera(+(q.get('fov') ?? 30), 1, 0.1, 100);
const cp = (q.get('cam') || '2.2,2.4,4.2').split(',').map(Number); cam.position.set(cp[0], cp[1], cp[2]);
const lk = (q.get('look') || '0.25,0.95,0').split(',').map(Number); cam.lookAt(lk[0], lk[1], lk[2]);
r.render(scene, cam);
(window as unknown as { done: boolean }).done = true;
