// Detailed procedural hero models (samurai / knight) + animation.
// Everything is built from three.js primitives; the ASCII pass turns the
// shaded surfaces into dense characters.
import * as THREE from 'three';

const mats = {};
function mat(hex, opt = {}) {
  const k = hex + JSON.stringify(opt);
  if (!mats[k]) {
    // metals get only a little metalness: there is no environment map at night
    const c = new THREE.Color(hex);
    mats[k] = new THREE.MeshStandardMaterial({
      color: c, roughness: Math.max(0.45, opt.rough ?? 0.65), metalness: Math.min(0.3, opt.metal ?? 0.0),
      flatShading: opt.flat ?? false, emissive: opt.emissive ?? c.clone().multiplyScalar(0.07),
      emissiveIntensity: opt.ei ?? 1, side: opt.side ?? THREE.FrontSide,
    });
  }
  return mats[k];
}

function mesh(geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = false;
  return o;
}
const cyl = (rt, rb, h, seg = 12, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const sph = (r, ws = 14, hs = 10, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) =>
  new THREE.SphereGeometry(r, ws, hs, ps, pl, ts, tl);
const group = (x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); return g; };

// segment hanging down from a joint: returns joint group, content offset so the
// limb extends along -Y from the joint
function limb(parent, x, y, z) { const j = group(x, y, z); parent.add(j); return j; }

// ---------------------------------------------------------------- katana
function katana(scale = 1) {
  const g = group();
  const steel = mat(0xe8eef8, { metal: 0.9, rough: 0.25 });
  const wrap = mat(0x1a1a22, { rough: 0.9 });
  const gold = mat(0xc9a24a, { metal: 0.8, rough: 0.35 });
  g.add(mesh(cyl(0.017, 0.019, 0.26, 8), wrap, 0, 0.0, 0));
  for (let i = 0; i < 6; i++) g.add(mesh(box(0.042, 0.012, 0.042), mat(0xdcd6c4), 0, -0.1 + i * 0.04, 0, 0, Math.PI / 4, 0));
  g.add(mesh(cyl(0.022, 0.022, 0.02, 10), gold, 0, -0.135, 0));          // kashira
  g.add(mesh(cyl(0.05, 0.05, 0.012, 16), gold, 0, 0.14, 0));            // tsuba
  g.add(mesh(cyl(0.02, 0.02, 0.04, 8), gold, 0, 0.165, 0));             // habaki
  // gently curved blade made of segments
  let y = 0.185, a = 0;
  for (let i = 0; i < 6; i++) {
    const len = 0.15;
    const seg = mesh(box(0.008, len, 0.034 - i * 0.003), steel, 0, y + len / 2, 0.0 - i * i * 0.0025, a, 0, 0);
    g.add(seg);
    y += len * 0.98; a -= 0.025;
  }
  g.add(mesh(new THREE.ConeGeometry(0.017, 0.06, 4), steel, 0, y + 0.02, -0.09, -0.15, 0, 0));
  g.scale.setScalar(scale);
  return g;
}

function longsword() {
  const g = group();
  const steel = mat(0xe6ecf6, { metal: 0.9, rough: 0.25 });
  const leather = mat(0x3a2418, { rough: 0.9 });
  const gold = mat(0xd4ac52, { metal: 0.85, rough: 0.3 });
  g.add(mesh(cyl(0.02, 0.022, 0.22, 8), leather, 0, 0, 0));
  for (let i = 0; i < 5; i++) g.add(mesh(new THREE.TorusGeometry(0.022, 0.005, 4, 10), mat(0x2a180f), 0, -0.08 + i * 0.04, 0, Math.PI / 2, 0, 0));
  g.add(mesh(sph(0.035, 10, 8), gold, 0, -0.13, 0));
  g.add(mesh(box(0.32, 0.03, 0.04), gold, 0, 0.12, 0));
  g.add(mesh(sph(0.025, 8, 6), gold, 0.16, 0.12, 0));
  g.add(mesh(sph(0.025, 8, 6), gold, -0.16, 0.12, 0));
  g.add(mesh(box(0.06, 0.9, 0.012), steel, 0, 0.585, 0));
  g.add(mesh(box(0.012, 0.8, 0.016), mat(0xaab4c4, { metal: 0.9, rough: 0.3 }), 0, 0.56, 0));   // fuller
  g.add(mesh(new THREE.ConeGeometry(0.03, 0.12, 4), steel, 0, 1.09, 0, 0, Math.PI / 4, 0));
  return g;
}

function shaft(len, y0, color = 0x5a3a22, r = 0.02) {
  const g = group();
  g.add(mesh(cyl(r, r * 1.1, len, 8), mat(color, { rough: 0.9 }), 0, y0 + len / 2, 0));
  return g;
}

function battleAxe() {
  const g = shaft(1.05, -0.3);
  const steel = mat(0xdfe6f0, { metal: 0.9, rough: 0.3 });
  for (let i = 0; i < 4; i++) g.add(mesh(cyl(0.026, 0.026, 0.03, 8), mat(0x2b1a10), 0, -0.2 + i * 0.06, 0));
  const s = new THREE.Shape();
  s.moveTo(0, 0.06); s.quadraticCurveTo(0.16, 0.2, 0.3, 0.26); s.quadraticCurveTo(0.24, 0, 0.3, -0.26);
  s.quadraticCurveTo(0.16, -0.2, 0, -0.06); s.lineTo(0, 0.06);
  const blade = mesh(new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 1 }), steel, 0.02, 0.62, -0.01);
  blade.rotation.y = -Math.PI / 2;
  g.add(blade);
  g.add(mesh(box(0.06, 0.12, 0.06), mat(0x8a93a3, { metal: 0.8 }), 0, 0.62, 0));
  g.add(mesh(new THREE.ConeGeometry(0.03, 0.16, 6), steel, 0, 0.62, -0.1, -Math.PI / 2, 0, 0));
  g.add(mesh(new THREE.ConeGeometry(0.025, 0.1, 6), steel, 0, 0.8, 0));
  return g;
}

function warhammer() {
  const g = shaft(0.95, -0.28, 0x3b3f4a, 0.022);
  const steel = mat(0xd5dce8, { metal: 0.9, rough: 0.3 });
  const gold = mat(0xd4ac52, { metal: 0.85 });
  g.add(mesh(box(0.13, 0.13, 0.34), steel, 0, 0.6, 0));
  for (const z of [-0.18, 0.18]) g.add(mesh(box(0.16, 0.16, 0.03), mat(0x9aa3b3, { metal: 0.9 }), 0, 0.6, z));
  g.add(mesh(new THREE.ConeGeometry(0.045, 0.2, 6), steel, 0, 0.6, -0.27, -Math.PI / 2, 0, 0));
  g.add(mesh(new THREE.ConeGeometry(0.03, 0.14, 6), steel, 0, 0.74, 0));
  g.add(mesh(new THREE.TorusGeometry(0.028, 0.008, 6, 12), gold, 0, 0.5, 0, Math.PI / 2, 0, 0));
  g.add(mesh(sph(0.035, 8, 6), gold, 0, -0.3, 0));
  return g;
}

function halberd() {
  const g = shaft(1.95, -0.75, 0x4a3020, 0.019);
  const steel = mat(0xdfe6f0, { metal: 0.9, rough: 0.3 });
  const s = new THREE.Shape();
  s.moveTo(0, 0.1); s.lineTo(0.22, 0.16); s.quadraticCurveTo(0.3, 0, 0.22, -0.16); s.lineTo(0, -0.08); s.lineTo(0, 0.1);
  const blade = mesh(new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.006, bevelSegments: 1 }), steel, 0.01, 1.05, -0.01);
  blade.rotation.y = -Math.PI / 2;
  g.add(blade);
  g.add(mesh(new THREE.ConeGeometry(0.03, 0.34, 4), steel, 0, 1.36, 0));
  g.add(mesh(new THREE.ConeGeometry(0.02, 0.16, 4), steel, 0, 1.05, 0.11, Math.PI / 2 + 0.4, 0, 0));
  g.add(mesh(cyl(0.03, 0.03, 0.12, 8), mat(0x8a93a3, { metal: 0.8 }), 0, 1.08, 0));
  g.add(mesh(box(0.04, 0.3, 0.004), mat(0x9a1f2a), 0, 0.85, 0.035));        // pennant
  return g;
}

function naginata() {
  const g = shaft(1.55, -0.6, 0x1a1412, 0.019);
  const gold = mat(0xc9a24a, { metal: 0.8, rough: 0.35 });
  for (const y of [-0.58, 0.2, 0.9]) g.add(mesh(cyl(0.024, 0.024, 0.04, 8), gold, 0, y, 0));
  g.add(mesh(cyl(0.045, 0.045, 0.012, 14), gold, 0, 0.96, 0));
  const steel = mat(0xe8eef8, { metal: 0.9, rough: 0.25 });
  let y = 0.97, a = 0;
  for (let i = 0; i < 5; i++) {
    const len = 0.11;
    g.add(mesh(box(0.008, len, 0.045 - i * 0.005), steel, 0, y + len / 2, -i * i * 0.005, a, 0, 0));
    y += len * 0.97; a -= 0.06;
  }
  g.add(mesh(new THREE.ConeGeometry(0.02, 0.07, 4), steel, 0, y + 0.02, -0.13, -0.35, 0, 0));
  return g;
}

function nodachi() {
  const g = katana(1.42);
  return g;
}

function kiteShield(body = 0x9a1f2a, trim = 0xd9b45a, cross = 0xe9d38a) {
  const s = new THREE.Shape();
  s.moveTo(0, 0.34); s.quadraticCurveTo(0.26, 0.32, 0.25, 0.1);
  s.quadraticCurveTo(0.22, -0.2, 0, -0.42); s.quadraticCurveTo(-0.22, -0.2, -0.25, 0.1);
  s.quadraticCurveTo(-0.26, 0.32, 0, 0.34);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2, curveSegments: 10 });
  const g = group();
  g.add(mesh(geo, mat(body, { rough: 0.6 }), 0, 0, 0));
  const r = mesh(new THREE.ShapeGeometry(s), mat(trim, { metal: 0.8, rough: 0.35, side: THREE.DoubleSide }), 0, 0, -0.012);
  r.scale.setScalar(1.06); g.add(r);
  const c = mat(cross, { metal: 0.7, rough: 0.35 });
  g.add(mesh(box(0.06, 0.58, 0.02), c, 0, -0.03, 0.065));
  g.add(mesh(box(0.4, 0.06, 0.02), c, 0, 0.1, 0.065));
  g.add(mesh(sph(0.05, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), c, 0, 0.1, 0.07, Math.PI / 2, 0, 0));
  return g;
}

function roundShield() {
  const g = group();
  const wood = mat(0x7a5232, { rough: 0.95, flat: true });
  g.add(mesh(cyl(0.34, 0.34, 0.035, 28), wood, 0, 0, 0, Math.PI / 2, 0, 0));
  for (let i = -3; i <= 3; i++) g.add(mesh(box(0.008, 0.62 - Math.abs(i) * 0.05, 0.004), mat(0x4a3018), i * 0.09, 0, 0.02));
  g.add(mesh(new THREE.TorusGeometry(0.34, 0.018, 6, 32), mat(0x9ea6b2, { metal: 0.8 }), 0, 0, 0));
  g.add(mesh(sph(0.08, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xb8c0cc, { metal: 0.8 }), 0, 0, 0.02, Math.PI / 2, 0, 0));
  // painted spiral stripes
  for (let i = 0; i < 4; i++) {
    const st = mesh(box(0.06, 0.3, 0.004), mat(0x2b4f8f), 0, 0, 0.022, 0, 0, i * Math.PI / 2 + 0.4);
    st.translateY(0.17); g.add(st);
  }
  return g;
}

function heaterShield(body = 0xf0f0f0, trim = 0xe8c76a) {
  const s = new THREE.Shape();
  s.moveTo(-0.26, 0.28); s.lineTo(0.26, 0.28); s.lineTo(0.26, 0.05);
  s.quadraticCurveTo(0.24, -0.25, 0, -0.36); s.quadraticCurveTo(-0.24, -0.25, -0.26, 0.05); s.lineTo(-0.26, 0.28);
  const g = group();
  g.add(mesh(new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2 }), mat(body), 0, 0, 0));
  const t = mat(trim, { metal: 0.8, rough: 0.3, emissive: new THREE.Color(trim).multiplyScalar(0.25) });
  g.add(mesh(sph(0.09, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), t, 0, 0.02, 0.06, Math.PI / 2, 0, 0));
  for (let i = 0; i < 12; i++) {             // sun rays
    const a = i / 12 * Math.PI * 2;
    g.add(mesh(box(0.025, 0.1, 0.015), t, Math.sin(a) * 0.15, 0.02 + Math.cos(a) * 0.15, 0.065, 0, 0, -a));
  }
  return g;
}

export const WEAPONS = {
  samurai: [
    { name: 'Катана', build: () => katana(1.0) },
    { name: 'Нодати', build: nodachi },
    { name: 'Нагината', build: naginata, pole: true },
    { name: 'Два клинка', build: () => katana(1.0), dual: true },
  ],
  knight: [
    { name: 'Меч', build: longsword },
    { name: 'Секира', build: battleAxe },
    { name: 'Боевой молот', build: warhammer, heavy: true },
    { name: 'Алебарда', build: halberd, pole: true },
  ],
};

export const ARMORS = [
  { name: 'Королевские латы', steel: 0xc9d0dc, dark: 0x8a93a3, trim: 0xd4ac52, cloth: 0x9a1f2a, helm: 'great', shield: 'kite', paul: 'plate', cape: 0x9a1f2a, slash: [1.0, 0.72, 0.2] },
  { name: 'Кольчуга норманна', steel: 0xa8b0bc, dark: 0x6d7482, trim: 0xb08a4a, cloth: 0x2b4f8f, helm: 'norman', shield: 'round', paul: 'mail', cape: 0x1f3a6a, slash: [0.4, 0.7, 1.0] },
  { name: 'Золотой паладин', steel: 0xe8c76a, dark: 0xb8943a, trim: 0xffffff, cloth: 0xf2f2f2, helm: 'winged', shield: 'heater', paul: 'plate', cape: 0xf2f2f2, slash: [1.0, 0.95, 0.6] },
  { name: 'Тёмный рыцарь', steel: 0x4a4e5c, dark: 0x2a2d36, trim: 0xa040ff, cloth: 0x15151c, helm: 'horned', shield: 'kite', paul: 'spiked', cape: 0x101014, slash: [0.7, 0.3, 1.0], glow: 0xb050ff },
];

// ---------------------------------------------------------------- rigs
function baseRig() {
  const root = group();
  const hips = limb(root, 0, 0.95, 0);
  const torso = limb(hips, 0, 0.02, 0);
  const chest = limb(torso, 0, 0.2, 0);
  const neck = limb(chest, 0, 0.36, 0);
  const head = limb(neck, 0, 0.08, 0);
  const lSh = limb(chest, 0.22, 0.28, 0), rSh = limb(chest, -0.22, 0.28, 0);
  const lEl = limb(lSh, 0, -0.29, 0), rEl = limb(rSh, 0, -0.29, 0);
  const lHand = limb(lEl, 0, -0.26, 0), rHand = limb(rEl, 0, -0.26, 0);
  const lHip = limb(hips, 0.11, -0.04, 0), rHip = limb(hips, -0.11, -0.04, 0);
  const lKnee = limb(lHip, 0, -0.44, 0), rKnee = limb(rHip, 0, -0.44, 0);
  return { root, hips, torso, chest, neck, head, lSh, rSh, lEl, rEl, lHand, rHand, lHip, rHip, lKnee, rKnee };
}

export function buildSamurai() {
  const R = baseRig();
  const skin = mat(0xe2b896), robe = mat(0xdfe4ee, { rough: 0.8 }), dark = mat(0x6a7698, { rough: 0.85 });
  const red = mat(0xc22a33, { rough: 0.7 }), straw = mat(0xd8c08a, { rough: 0.95, flat: true });
  const black = mat(0x15151c, { rough: 0.9 });
  // legs + wide hakama
  for (const [hip, knee, s] of [[R.lHip, R.lKnee, 1], [R.rHip, R.rKnee, -1]]) {
    hip.add(mesh(cyl(0.15, 0.2, 0.5, 12), dark, 0, -0.24, 0));
    for (let i = 0; i < 4; i++) hip.add(mesh(box(0.008, 0.48, 0.05), mat(0x343a52), 0.05 * s + (i - 1.5) * 0.06 * s, -0.24, 0.19 - Math.abs(i - 1.5) * 0.02));
    knee.add(mesh(cyl(0.2, 0.25, 0.4, 12, true), dark, 0, -0.17, 0));
    knee.add(mesh(cyl(0.05, 0.045, 0.36, 8), skin, 0, -0.2, 0));
    knee.add(mesh(box(0.1, 0.05, 0.22), mat(0xcfc6b0), 0, -0.43, 0.04));          // tabi / zori
    knee.add(mesh(box(0.11, 0.02, 0.25), straw, 0, -0.465, 0.04));
  }
  // obi belt and torso
  R.hips.add(mesh(cyl(0.19, 0.2, 0.14, 16), red, 0, 0.04, 0));
  R.hips.add(mesh(box(0.08, 0.1, 0.06), red, 0.1, 0.03, 0.17, 0, 0, 0.4));        // knot
  R.torso.add(mesh(cyl(0.2, 0.19, 0.3, 16), robe, 0, 0.12, 0));
  R.chest.add(mesh(cyl(0.22, 0.2, 0.32, 16), robe, 0, 0.12, 0));
  R.chest.add(mesh(sph(0.23, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), robe, 0, 0.27, 0, 0, 0, 0));
  // crossed collar (eri) and dark haori stripes
  R.chest.add(mesh(box(0.05, 0.4, 0.02), black, 0.05, 0.18, 0.21, 0, 0, 0.5));
  R.chest.add(mesh(box(0.05, 0.4, 0.02), black, -0.05, 0.18, 0.215, 0, 0, -0.5));
  R.chest.add(mesh(box(0.42, 0.04, 0.4), red, 0, 0.36, 0));
  // sleeves (wide, hanging) + arms
  for (const [sh, el, hand, s] of [[R.lSh, R.lEl, R.lHand, 1], [R.rSh, R.rEl, R.rHand, -1]]) {
    sh.add(mesh(sph(0.1, 10, 8), robe, 0, 0, 0));
    sh.add(mesh(cyl(0.1, 0.2, 0.34, 10, true), robe, 0.02 * s, -0.17, 0));
    sh.add(mesh(cyl(0.2, 0.2, 0.02, 10), red, 0.02 * s, -0.34, 0));
    el.add(mesh(cyl(0.05, 0.045, 0.24, 8), skin, 0, -0.12, 0));
    hand.add(mesh(sph(0.05, 8, 6), skin, 0, -0.02, 0));
  }
  // head, topknot, kasa hat
  R.neck.add(mesh(cyl(0.05, 0.06, 0.1, 8), skin, 0, 0, 0));
  R.head.add(mesh(sph(0.11, 14, 12), skin, 0, 0.1, 0));
  R.head.add(mesh(box(0.13, 0.02, 0.02), black, 0, 0.12, 0.1));
  R.head.add(mesh(box(0.1, 0.012, 0.02), mat(0x3a2a20), 0, 0.03, 0.1));   // mouth / beard line                 // eyes shadow band
  R.head.add(mesh(cyl(0.025, 0.03, 0.08, 8), black, 0, 0.21, -0.05, -0.6, 0, 0));
  const hat = group(0, 0.27, 0); R.head.add(hat);
  hat.add(mesh(new THREE.ConeGeometry(0.46, 0.2, 28, 1, true), straw, 0, 0.02, 0));
  hat.add(mesh(new THREE.ConeGeometry(0.46, 0.2, 28, 1, true), mat(0x6b5a38, { side: THREE.BackSide }), 0, 0.019, 0));
  hat.add(mesh(new THREE.TorusGeometry(0.455, 0.012, 6, 32), mat(0x8a6f40), 0, -0.08, 0, Math.PI / 2, 0, 0));
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    hat.add(mesh(box(0.006, 0.006, 0.36), mat(0xa88d5c), Math.sin(a) * 0.2, 0.0, Math.cos(a) * 0.2, -0.42, a, 0));
  }
  hat.add(mesh(sph(0.03, 8, 6), mat(0xa88d5c), 0, 0.12, 0));
  // straps
  R.head.add(mesh(box(0.01, 0.16, 0.01), red, 0.1, 0.05, 0.02, 0, 0, 0.2));
  R.head.add(mesh(box(0.01, 0.16, 0.01), red, -0.1, 0.05, 0.02, 0, 0, -0.2));
  // saya (scabbard) on the left hip; the weapon itself is attached by equip()
  const saya = group(0.2, 0.0, 0.05);
  saya.rotation.set(-1.25, 0, 0.25);
  saya.add(mesh(cyl(0.022, 0.026, 0.9, 8), black, 0, 0.35, 0));
  saya.add(mesh(cyl(0.028, 0.028, 0.04, 8), mat(0xc9a24a, { metal: 0.8 }), 0, 0.79, 0));
  R.hips.add(saya);
  // short wakizashi handle
  const wak = group(0.16, 0.06, 0.12); wak.rotation.set(-1.1, 0, 0.35);
  wak.add(mesh(cyl(0.016, 0.016, 0.16, 6), black, 0, 0, 0));
  R.hips.add(wak);
  R.kind = 'samurai';
  R.slashColor = new THREE.Color(1.0, 0.25, 0.22);
  R.slashCore = new THREE.Color(1.0, 0.92, 0.9);
  return R;
}

export function buildKnight(armor = 0) {
  const A = ARMORS[armor];
  const R = baseRig();
  const glow = A.glow ? { emissive: new THREE.Color(A.glow), ei: 1.6 } : {};
  const steel = mat(A.steel, { metal: 0.85, rough: 0.35 });
  const steelD = mat(A.dark, { metal: 0.85, rough: 0.45 });
  const mail = mat(A.paul === 'mail' ? A.steel : 0x6d7482, { metal: 0.6, rough: 0.7, flat: true });
  const cloth = mat(A.cloth, { rough: 0.8 });
  const gold = mat(A.trim, { metal: 0.85, rough: 0.3, ...glow });
  const leather = mat(0x3a2418, { rough: 0.9 });
  const legArmor = A.paul === 'mail' ? mail : steel;
  // legs
  for (const [hip, knee] of [[R.lHip, R.lKnee], [R.rHip, R.rKnee]]) {
    hip.add(mesh(cyl(0.085, 0.075, 0.42, 10), mail, 0, -0.21, 0));
    hip.add(mesh(cyl(0.1, 0.085, 0.3, 10), legArmor, 0, -0.24, 0.01));
    knee.add(mesh(sph(0.075, 10, 8), steel, 0, 0, 0.03));
    knee.add(mesh(new THREE.ConeGeometry(0.05, 0.08, 6), steelD, 0, 0.0, 0.09, Math.PI / 2, 0, 0));
    knee.add(mesh(cyl(0.08, 0.065, 0.38, 10), legArmor, 0, -0.21, 0));
    knee.add(mesh(box(0.12, 0.07, 0.26), steelD, 0, -0.43, 0.05));
    for (let i = 0; i < 3; i++) knee.add(mesh(box(0.125, 0.02, 0.06), steel, 0, -0.4, 0.1 + i * 0.045 - 0.04));
    if (A.paul === 'spiked') knee.add(mesh(new THREE.ConeGeometry(0.025, 0.1, 5), gold, 0, 0.02, 0.13, Math.PI / 2, 0, 0));
  }
  // faulds + tabard / surcoat
  R.hips.add(mesh(cyl(0.2, 0.27, 0.22, 14, true), A.paul === 'mail' ? mail : steelD, 0, -0.06, 0));
  R.hips.add(mesh(cyl(0.21, 0.2, 0.08, 14), leather, 0, 0.06, 0));
  R.hips.add(mesh(box(0.08, 0.06, 0.03), gold, 0, 0.06, 0.21));
  const tabLen = A.paul === 'mail' ? 0.62 : 0.5;
  R.hips.add(mesh(box(0.3, tabLen, 0.02), cloth, 0, -tabLen / 2 + 0.05, 0.22));
  R.hips.add(mesh(box(0.3, tabLen, 0.02), cloth, 0, -tabLen / 2 + 0.05, -0.22));
  R.hips.add(mesh(box(0.04, 0.3, 0.025), gold, 0, -0.15, 0.235));
  R.hips.add(mesh(box(0.18, 0.04, 0.025), gold, 0, -0.08, 0.235));
  // torso
  R.torso.add(mesh(cyl(0.2, 0.19, 0.3, 14), mail, 0, 0.12, 0));
  if (A.paul === 'mail') {
    R.chest.add(mesh(cyl(0.23, 0.21, 0.42, 16), mail, 0, 0.16, 0));
    R.chest.add(mesh(cyl(0.245, 0.235, 0.36, 16, true), cloth, 0, 0.12, 0));      // surcoat
    R.chest.add(mesh(box(0.05, 0.3, 0.02), gold, 0, 0.14, 0.245));
    R.chest.add(mesh(box(0.2, 0.05, 0.02), gold, 0, 0.2, 0.245));
    R.chest.add(mesh(cyl(0.2, 0.22, 0.05, 16), leather, 0, -0.05, 0));
  } else {
    const cuirass = mesh(sph(0.26, 18, 12, 0, Math.PI * 2, 0.35, 2.2), steel, 0, 0.2, 0.01);
    cuirass.scale.set(1, 1.05, 0.85); R.chest.add(cuirass);
    R.chest.add(mesh(box(0.02, 0.36, 0.02), gold, 0, 0.2, 0.225));
    for (let i = 0; i < 3; i++) R.chest.add(mesh(cyl(0.2 - i * 0.005, 0.205, 0.035, 14), steelD, 0, -i * 0.045, 0));
    // engraved chest emblem
    R.chest.add(mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 20), gold, 0, 0.22, 0.225));
  }
  R.chest.add(mesh(cyl(0.12, 0.15, 0.08, 14), A.paul === 'mail' ? mail : steel, 0, 0.38, 0));
  // pauldrons, arms, gauntlets
  for (const [sh, el, hand, s] of [[R.lSh, R.lEl, R.lHand, 1], [R.rSh, R.rEl, R.rHand, -1]]) {
    if (A.paul === 'mail') {
      sh.add(mesh(sph(0.1, 12, 8), mail, 0, 0, 0));
      sh.add(mesh(cyl(0.1, 0.13, 0.22, 10, true), cloth, 0, -0.08, 0));
    } else {
      for (let i = 0; i < 3; i++) {
        const p = mesh(sph(0.15 - i * 0.015, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), i === 0 ? steel : steelD, 0.02 * s, 0.03 - i * 0.07, 0);
        p.scale.set(1, 0.8, 1.05); p.rotation.z = -0.35 * s; sh.add(p);
      }
      sh.add(mesh(new THREE.TorusGeometry(0.13, 0.01, 5, 18, Math.PI), gold, 0.02 * s, 0.02, 0, 0, Math.PI / 2, -0.35 * s));
      if (A.paul === 'spiked') {
        for (let i = 0; i < 3; i++) sh.add(mesh(new THREE.ConeGeometry(0.03, 0.18, 6), gold, (0.05 + i * 0.03) * s, 0.12 - i * 0.03, -0.04 + i * 0.05, 0, 0, -0.5 * s));
      }
    }
    sh.add(mesh(cyl(0.065, 0.06, 0.28, 10), mail, 0, -0.15, 0));
    el.add(mesh(sph(0.065, 10, 8), steel, 0, 0, 0));
    el.add(mesh(new THREE.ConeGeometry(0.06, 0.07, 6), steelD, 0, 0, -0.07, -Math.PI / 2, 0, 0));
    el.add(mesh(cyl(0.065, 0.055, 0.24, 10), steel, 0, -0.12, 0));
    el.add(mesh(cyl(0.075, 0.06, 0.08, 10), steelD, 0, -0.22, 0));
    hand.add(mesh(box(0.08, 0.1, 0.09), steelD, 0, -0.03, 0));
    for (let i = 0; i < 4; i++) hand.add(mesh(box(0.016, 0.05, 0.02), steel, -0.03 + i * 0.02, -0.09, 0.03));
  }
  // helmet
  R.neck.add(mesh(cyl(0.07, 0.08, 0.1, 10), mail, 0, 0, 0));
  const helm = group(0, 0.13, 0); R.head.add(helm);
  const eyeMat = A.glow ? mat(A.glow, { emissive: new THREE.Color(A.glow), ei: 3 }) : mat(0x0a0a10);
  if (A.helm === 'norman') {
    helm.add(mesh(sph(0.15, 16, 10), mail, 0, -0.04, 0));                       // coif
    helm.add(mesh(new THREE.ConeGeometry(0.14, 0.2, 16), steel, 0, 0.12, 0));
    helm.add(mesh(new THREE.TorusGeometry(0.138, 0.014, 6, 24), gold, 0, 0.03, 0, Math.PI / 2, 0, 0));
    helm.add(mesh(box(0.025, 0.14, 0.02), steel, 0, -0.03, 0.145));            // nasal
    helm.add(mesh(sph(0.1, 12, 10), mat(0xe2b896), 0, -0.04, 0.06));          // face
    helm.add(mesh(box(0.1, 0.015, 0.02), mat(0x1a1a20), 0, -0.01, 0.15));
    helm.add(mesh(box(0.11, 0.05, 0.03), mat(0x6b4a2a), 0, -0.12, 0.13));     // beard
  } else {
    helm.add(mesh(cyl(0.135, 0.14, 0.26, 18), steel, 0, 0, 0));
    helm.add(mesh(sph(0.135, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 0.13, 0));
    helm.add(mesh(box(0.24, 0.022, 0.03), eyeMat, 0, 0.03, 0.13));
    helm.add(mesh(box(0.02, 0.14, 0.03), steelD, 0, -0.05, 0.135));
    for (let i = 0; i < 6; i++) helm.add(mesh(box(0.012, 0.012, 0.02), mat(0x0a0a10), 0.03 + (i % 3) * 0.025, -0.05 - Math.floor(i / 3) * 0.03, 0.14));
    helm.add(mesh(new THREE.TorusGeometry(0.138, 0.012, 6, 24), gold, 0, -0.12, 0, Math.PI / 2, 0, 0));
    helm.add(mesh(new THREE.TorusGeometry(0.136, 0.01, 6, 24), gold, 0, 0.1, 0, Math.PI / 2, 0, 0));
    helm.add(mesh(box(0.02, 0.2, 0.02), gold, 0, 0.18, 0.06, -0.6, 0, 0));       // crest ridge
  }
  if (A.helm === 'great') {
    const plume = group(0, 0.27, -0.02); helm.add(plume);
    for (let i = 0; i < 9; i++) plume.add(mesh(new THREE.ConeGeometry(0.035, 0.42, 6), cloth, (i % 2 - 0.5) * 0.02, 0.12, -0.02 - i * 0.025, -0.5 - i * 0.15, 0, 0));
    R.plume = plume;
  } else if (A.helm === 'winged') {
    for (const sd of [1, -1]) {
      const wing = group(0.14 * sd, 0.06, -0.02); helm.add(wing);
      for (let i = 0; i < 5; i++) {
        const f = mesh(box(0.012, 0.3 - i * 0.04, 0.05), mat(0xffffff, { emissive: new THREE.Color(0x404040) }), 0.03 * sd, 0.1 + i * 0.01, -0.04 * i, -0.35 - i * 0.2, 0, -0.45 * sd);
        wing.add(f);
      }
    }
  } else if (A.helm === 'horned') {
    for (const sd of [1, -1]) {
      const horn = group(0.12 * sd, 0.12, 0); helm.add(horn);
      let px = 0, py = 0, r = 0.04;
      for (let i = 0; i < 6; i++) {
        const seg = mesh(cyl(r * 0.8, r, 0.09, 8), mat(0xd8d0c0), px, py, 0, 0, 0, -(0.9 - i * 0.28) * sd);
        horn.add(seg);
        px += Math.sin((0.9 - i * 0.28) * sd) * 0.075; py += Math.cos((0.9 - i * 0.28)) * 0.075; r *= 0.8;
      }
    }
  }
  // cape
  const cape = group(0, 0.32, -0.2); R.chest.add(cape);
  const capeSegs = [];
  let parent = cape;
  const capeMat = mat(A.cape, { rough: 0.85 });
  for (let i = 0; i < 5; i++) {
    const seg = group(0, i === 0 ? 0 : -0.22, 0);
    seg.add(mesh(box(0.46 + i * 0.05, 0.23, 0.02), capeMat, 0, -0.11, 0));
    if (A.helm === 'horned' && i === 4) for (let k = -2; k <= 2; k++) seg.add(mesh(new THREE.ConeGeometry(0.05, 0.12, 3), capeMat, k * 0.1, -0.27, 0, Math.PI, 0, 0));
    parent.add(seg); capeSegs.push(seg); parent = seg;
  }
  R.cape = capeSegs;
  // shield
  let shield;
  if (A.shield === 'round') shield = roundShield();
  else if (A.shield === 'heater') shield = heaterShield(A.cloth, A.steel);
  else shield = kiteShield(A.helm === 'horned' ? 0x1c1c24 : A.cloth, A.trim, A.helm === 'horned' ? A.trim : 0xe9d38a);
  shield.position.set(0.1, -0.1, 0.05);
  shield.rotation.set(0, Math.PI / 2 + 0.25, 0);
  R.lEl.add(shield);
  R.shield = shield;
  R.kind = 'knight';
  R.armor = armor;
  R.slashColor = new THREE.Color(...A.slash);
  R.slashCore = new THREE.Color(1.0, 0.98, 0.9);
  return R;
}

// attach weapon #idx to the rig (removes the previous one)
export function equip(R, idx) {
  const list = WEAPONS[R.kind];
  const w = list[idx % list.length];
  for (const o of [R.weapon, R.offhand]) if (o && o.parent) o.parent.remove(o);
  const g = w.build();
  // polearms are gripped near the middle, swords at the hilt
  g.position.set(0, -0.04, w.pole ? 0.12 : 0.02);
  g.rotation.set(Math.PI / 2, 0, 0);
  R.rHand.add(g);
  R.weapon = g;
  R.offhand = null;
  if (w.dual) {
    const o = katana(0.68);
    o.position.set(0, -0.04, 0.02);
    o.rotation.set(Math.PI / 2, 0, 0);
    R.lHand.add(o);
    R.offhand = o;
  }
  if (R.shield) R.shield.visible = !w.pole && !w.heavy;
  R.weaponInfo = w;
  R.weaponIdx = idx % list.length;
  return w;
}

// ---------------------------------------------------------------- animation
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

export function animate(R, s, time) {
  // s: { speed, walk, attackT, attackDur, attackDir, dash, depth }
  const moving = Math.min(1, s.speed / 3.5);
  const ph = s.walk * Math.PI;
  const sw = Math.sin(ph) * moving;
  const breath = Math.sin(time * 2.2) * 0.012 * (1 - moving);
  R.hips.position.y = 0.95 + Math.abs(Math.cos(ph)) * 0.05 * moving - 0.03 * moving + breath;
  R.hips.rotation.set(0, sw * 0.12, 0);
  R.torso.rotation.set(0.06 * moving, -sw * 0.18, 0);
  R.chest.scale.setScalar(1 + breath * 0.8);
  R.lHip.rotation.set(-sw * 0.7, 0, 0.03);
  R.rHip.rotation.set(sw * 0.7, 0, -0.03);
  R.lKnee.rotation.x = Math.max(0, Math.sin(ph - 1.2)) * 0.9 * moving + 0.05;
  R.rKnee.rotation.x = Math.max(0, Math.sin(ph + Math.PI - 1.2)) * 0.9 * moving + 0.05;
  R.head.rotation.set(-0.05, -R.torso.rotation.y * 0.5, 0);
  // default arm poses
  R.lSh.rotation.set(sw * 0.55, 0, 0.12);
  R.lEl.rotation.set(-0.35 - moving * 0.2, 0, 0);
  R.rSh.rotation.set(-sw * 0.45 - 0.2, 0, -0.18);
  R.rEl.rotation.set(-0.6, 0, 0);
  R.rHand.rotation.set(0.15, 0, 0);
  const w = R.weaponInfo || {};
  const twoHand = w.pole || w.heavy;
  if (R.kind === 'knight' && !twoHand) {
    R.lSh.rotation.set(-0.35 + sw * 0.2, 0.3, 0.2);
    R.lEl.rotation.set(-1.25, 0, 0);
  }
  if (twoHand) {
    R.rSh.rotation.set(-0.55 - sw * 0.15, 0.25, -0.2);
    R.rEl.rotation.set(-0.95, 0, 0);
    R.rHand.rotation.set(w.pole ? 0.55 : 0.35, 0, 0);
    R.lSh.rotation.set(-0.75 - sw * 0.15, -0.55, -0.1);
    R.lEl.rotation.set(-1.05, 0, 0);
  }
  // attack: wind-up, sweep, follow-through
  if (s.attackT >= 0) {
    const D = s.attackDur;
    const t = Math.min(1, s.attackT / D);
    const dir = s.attackDir;
    const wind = ease(Math.min(1, t / 0.28));
    const swing = ease(Math.min(1, Math.max(0, (t - 0.28) / 0.45)));
    const rec = ease(Math.max(0, (s.attackT - D) / 0.12));
    const yawA = dir > 0 ? 1.5 : -1.3, yawB = dir > 0 ? -1.5 : 1.4;
    R.torso.rotation.y = lerp(lerp(0, yawA * 0.45, wind), yawB * 0.5, swing) * (1 - rec);
    R.rSh.rotation.set(lerp(-0.2, -1.55, wind) * (1 - rec), lerp(lerp(0, yawA, wind), yawB, swing) * (1 - rec), lerp(-0.18, -0.9, wind) * (1 - rec));
    R.rEl.rotation.set(lerp(-0.6, -0.15, wind), 0, 0);
    R.rHand.rotation.set(lerp(0.15, 1.2, wind), 0, 0);
    if (twoHand) {
      R.lSh.rotation.set(R.rSh.rotation.x, R.rSh.rotation.y - 0.5, -R.rSh.rotation.z * 0.4);
      R.lEl.rotation.set(-0.5, 0, 0);
    } else if (w.dual) {
      const sw2 = ease(Math.min(1, Math.max(0, (t - 0.45) / 0.45)));
      R.lSh.rotation.set(lerp(-0.2, -1.5, wind) * (1 - rec), lerp(lerp(0, -yawA, wind), -yawB, sw2) * (1 - rec), lerp(0.18, 0.9, wind) * (1 - rec));
      R.lEl.rotation.set(-0.2, 0, 0);
    } else if (R.kind === 'samurai') {
      R.lSh.rotation.set(lerp(0, -1.2, wind) * (1 - swing), 0, 0.2);
    }
    R.hips.rotation.y += R.torso.rotation.y * 0.3;
    R.lHip.rotation.x = -0.35 * (1 - rec); R.rHip.rotation.x = 0.3 * (1 - rec);
    R.lKnee.rotation.x = 0.35; R.rKnee.rotation.x = 0.25;
  }
  if (s.dash) {
    R.torso.rotation.x = 0.45;
    R.lHip.rotation.x = -0.8; R.rHip.rotation.x = 0.7;
    R.lKnee.rotation.x = 0.8; R.rKnee.rotation.x = 0.3;
    R.lSh.rotation.x = 0.9; R.rSh.rotation.x = 1.0;
  }
  if (R.cape) {
    const flow = 0.15 + moving * 0.35 + (s.dash ? 0.6 : 0);
    R.cape.forEach((c, i) => { c.rotation.x = flow * (i === 0 ? 1 : 0.35) + Math.sin(time * 3 + i) * 0.06; });
  }
  if (R.plume) R.plume.rotation.x = -0.1 - moving * 0.25 + Math.sin(time * 4) * 0.05;
}
