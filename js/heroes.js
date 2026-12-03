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
  const leather = mat(0x2a1a12, { rough: 0.9 });
  const iron = mat(0x9aa3b3, { metal: 0.85, rough: 0.3 });
  g.add(mesh(cyl(0.019, 0.022, 0.3, 8), leather, 0, -0.03, 0));                     // hand-and-a-half grip
  for (let i = 0; i < 7; i++) g.add(mesh(new THREE.TorusGeometry(0.021, 0.004, 4, 10), mat(0x1a100a), 0, -0.15 + i * 0.045, 0, Math.PI / 2, 0, 0));
  g.add(mesh(cyl(0.05, 0.05, 0.03, 16), iron, 0, -0.2, 0, 0, 0, Math.PI / 2));     // wheel pommel
  g.add(mesh(cyl(0.012, 0.012, 0.04, 6), iron, 0, -0.235, 0));
  g.add(mesh(box(0.36, 0.028, 0.035), iron, 0, 0.135, 0));                          // straight cross-guard
  for (const x of [-0.18, 0.18]) g.add(mesh(box(0.03, 0.05, 0.04), iron, x, 0.145, 0));
  g.add(mesh(box(0.055, 0.04, 0.03), iron, 0, 0.16, 0));                            // ricasso block
  g.add(mesh(box(0.058, 1.0, 0.012), steel, 0, 0.68, 0));
  g.add(mesh(box(0.014, 0.85, 0.016), mat(0xaab4c4, { metal: 0.9, rough: 0.3 }), 0, 0.6, 0));   // fuller
  g.add(mesh(new THREE.ConeGeometry(0.03, 0.14, 4), steel, 0, 1.25, 0, 0, Math.PI / 4, 0));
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
  const rim = mesh(new THREE.ShapeGeometry(s), t, 0, 0, -0.012); rim.scale.setScalar(1.05); g.add(rim);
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
  // 0: bright steel, teal surcoat and gold trim (reference image 1)
  { name: 'Рыцарь замка', steel: 0xd2d8e2, dark: 0x8d96a6, trim: 0xd4ac52, cloth: 0x2f6f73, cape: 0x24585c, helm: 'armet', shield: 'heater', slash: [1.0, 0.75, 0.25], shieldBody: 0x2f6f73 },
  // 1: blackened steel, mail skirt, blue cape (reference image 2)
  { name: 'Странствующий рыцарь', steel: 0x6c727e, dark: 0x3e434d, trim: 0xd9b24a, cloth: 0x2a2f3a, cape: 0x2d3fb0, helm: 'armet', shield: 'heater', slash: [0.45, 0.6, 1.0], shieldBody: 0x30343e },
  { name: 'Золотой паладин', steel: 0xe8c76a, dark: 0xb8943a, trim: 0xffffff, cloth: 0xf2f2f2, cape: 0xf2f2f2, helm: 'winged', shield: 'heater', slash: [1.0, 0.95, 0.6], shieldBody: 0xf0f0f0 },
  { name: 'Тёмный рыцарь', steel: 0x4a4e5c, dark: 0x2a2d36, trim: 0xa040ff, cloth: 0x15151c, cape: 0x101014, helm: 'horned', shield: 'heater', slash: [0.7, 0.3, 1.0], glow: 0xb050ff, spikes: true, shieldBody: 0x1c1c24 },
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
  const mail = mat(0x8a909c, { metal: 0.6, rough: 0.75, flat: true });
  const mailD = mat(0x5e6470, { metal: 0.6, rough: 0.8, flat: true });
  const cloth = mat(A.cloth, { rough: 0.85 });
  const trim = mat(A.trim, { metal: 0.85, rough: 0.3, ...glow });
  const leather = mat(0x3a2418, { rough: 0.9 });
  const buckle = mat(0xc9c3b0, { metal: 0.8 });
  const dark = mat(0x0a0a10);
  // proportions from the references: broad shoulders, narrow waist, long legs
  R.lSh.position.x = 0.25; R.rSh.position.x = -0.25;
  R.lHip.position.x = 0.1; R.rHip.position.x = -0.1;

  // ------------------------------------------------ legs
  for (const [hip, knee, sd] of [[R.lHip, R.lKnee, 1], [R.rHip, R.rKnee, -1]]) {
    hip.add(mesh(cyl(0.09, 0.08, 0.44, 12), mailD, 0, -0.22, 0));
    const cuisse = mesh(cyl(0.095, 0.085, 0.34, 12, false), steel, 0, -0.25, 0.012); cuisse.scale.set(1, 1, 1.08); hip.add(cuisse);
    hip.add(mesh(box(0.012, 0.3, 0.02), trim, 0, -0.25, 0.1));                           // gold line down the thigh
    // poleyn (knee cop) with side fan
    knee.add(mesh(sph(0.078, 12, 10), steel, 0, 0, 0.035));
    knee.add(mesh(new THREE.ConeGeometry(0.055, 0.09, 8), steelD, 0, -0.01, 0.1, Math.PI / 2, 0, 0));
    const fan = mesh(cyl(0.075, 0.075, 0.012, 14), steelD, 0.075 * sd, 0, 0.01, 0, 0, Math.PI / 2); fan.scale.set(1, 1, 0.8); knee.add(fan);
    knee.add(mesh(new THREE.TorusGeometry(0.075, 0.008, 5, 14), trim, 0.082 * sd, 0, 0.01, 0, Math.PI / 2, 0));
    // greave
    const greave = mesh(cyl(0.078, 0.06, 0.38, 12), steel, 0, -0.22, 0.005); greave.scale.set(1, 1, 1.12); knee.add(greave);
    knee.add(mesh(box(0.012, 0.32, 0.02), steelD, 0, -0.22, 0.075));                     // shin ridge
    // sabaton: overlapping lames
    for (let i = 0; i < 4; i++) knee.add(mesh(box(0.11 - i * 0.008, 0.05 - i * 0.006, 0.07), i === 0 ? steel : steelD, 0, -0.42 - i * 0.008, 0.02 + i * 0.055));
    knee.add(mesh(box(0.11, 0.03, 0.12), steelD, 0, -0.44, -0.04));
    if (A.spikes) knee.add(mesh(new THREE.ConeGeometry(0.022, 0.1, 5), trim, 0, 0.02, 0.15, Math.PI / 2, 0, 0));
  }

  // ------------------------------------------------ waist: faulds, tassets, mail skirt to the knees
  R.hips.add(mesh(cyl(0.2, 0.245, 0.44, 18, true), mail, 0, -0.19, 0));                   // hauberk skirt (to above the knee)
  for (let i = 0; i < 18; i++) {                                                         // ragged mail hem
    const a = i / 18 * Math.PI * 2;
    R.hips.add(mesh(new THREE.ConeGeometry(0.03, 0.06, 4), mail, Math.sin(a) * 0.24, -0.43, Math.cos(a) * 0.24, Math.PI, 0, 0));
  }
  for (let i = 0; i < 3; i++) R.hips.add(mesh(cyl(0.2 + i * 0.012, 0.21 + i * 0.012, 0.055, 18), i % 2 ? steelD : steel, 0, 0.06 - i * 0.05, 0));
  for (const sd of [1, -1]) {                                                            // tassets over the front of the thighs
    for (let i = 0; i < 3; i++) {
      const t = mesh(box(0.17 - i * 0.012, 0.075, 0.025), i % 2 ? steelD : steel, 0.105 * sd, -0.09 - i * 0.065, 0.2 - i * 0.008, -0.12, 0.25 * sd, 0);
      R.hips.add(t);
    }
    R.hips.add(mesh(box(0.16, 0.012, 0.03), trim, 0.105 * sd, -0.06, 0.21, -0.12, 0.25 * sd, 0));
  }
  R.hips.add(mesh(cyl(0.215, 0.215, 0.045, 18), leather, 0, 0.1, 0));                    // belt
  R.hips.add(mesh(box(0.07, 0.055, 0.02), buckle, 0, 0.1, 0.22));
  R.hips.add(mesh(box(0.035, 0.32, 0.02), leather, 0.17, -0.12, 0.13, 0, 0.5, 0.45));     // scabbard hanger
  if (A.cloth !== A.cape) {                                                              // short surcoat front panel
    R.hips.add(mesh(box(0.2, 0.42, 0.015), cloth, 0, -0.18, 0.225, -0.08, 0, 0));
    R.hips.add(mesh(box(0.2, 0.015, 0.018), trim, 0, -0.39, 0.242, -0.08, 0, 0));
  }

  // ------------------------------------------------ torso: mail collar, breastplate with gold trim, plackart
  R.torso.add(mesh(cyl(0.19, 0.2, 0.3, 16), mailD, 0, 0.12, 0));
  const plack = mesh(sph(0.21, 18, 10, 0, Math.PI * 2, 1.2, 1.0), steelD, 0, 0.2, 0.02); plack.scale.set(1, 0.9, 0.85); R.torso.add(plack);
  const breast = mesh(sph(0.27, 22, 14, 0, Math.PI * 2, 0.32, 1.9), steel, 0, 0.18, 0.012);
  breast.scale.set(1, 1.02, 0.82); R.chest.add(breast);
  R.chest.add(mesh(box(0.018, 0.4, 0.03), steelD, 0, 0.18, 0.215));                    // centre ridge
  for (const sd of [1, -1]) {                                                            // gold trim lines (image 2)
    R.chest.add(mesh(box(0.012, 0.34, 0.02), trim, 0.11 * sd, 0.16, 0.2, 0, 0, -0.18 * sd));
    R.chest.add(mesh(new THREE.TorusGeometry(0.05, 0.006, 4, 12, Math.PI), trim, 0.12 * sd, 0.36, 0.17, -0.3, 0, 0));
  }
  R.chest.add(mesh(new THREE.TorusGeometry(0.255, 0.008, 4, 28, Math.PI), trim, 0, 0.0, 0.0, Math.PI / 2, 0, Math.PI));
  R.chest.add(mesh(box(0.035, 0.04, 0.02), trim, 0, 0.22, 0.225));                        // small emblem
  // leather straps crossing the chest (image 2)
  for (const sd of [1, -1]) {
    R.chest.add(mesh(box(0.035, 0.26, 0.02), leather, 0.12 * sd, 0.36, 0.13, 0.5, 0, 0));
    R.chest.add(mesh(box(0.03, 0.025, 0.025), buckle, 0.12 * sd, 0.26, 0.19));
  }
  // mail collar + gorget
  const collar = mesh(sph(0.2, 16, 8, 0, Math.PI * 2, 0, 1.2), mail, 0, 0.32, 0.02); collar.scale.set(1, 0.6, 1); R.chest.add(collar);
  for (let i = 0; i < 3; i++) R.chest.add(mesh(cyl(0.11 - i * 0.008, 0.13 - i * 0.008, 0.035, 16), i % 2 ? steelD : steel, 0, 0.4 + i * 0.03, 0));

  // ------------------------------------------------ arms: big layered pauldrons, couters with fans, gauntlets
  for (const [sh, el, hand, sd] of [[R.lSh, R.lEl, R.lHand, 1], [R.rSh, R.rEl, R.rHand, -1]]) {
    const pa = group(0.02 * sd, 0.04, 0); pa.rotation.z = -0.28 * sd; sh.add(pa);
    pa.add(mesh(sph(0.17, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 0, 0));        // main dome
    for (let i = 0; i < 4; i++) {                                                            // lames hanging over the arm
      const l = mesh(cyl(0.158 - i * 0.012, 0.168 - i * 0.012, 0.045, 18, true), i % 2 ? steelD : steel, 0, -0.03 - i * 0.04, 0);
      l.scale.set(1, 1, 1.05); pa.add(l);
      pa.add(mesh(new THREE.TorusGeometry(0.168 - i * 0.012, 0.005, 4, 20), i === 0 ? trim : steelD, 0, -0.05 - i * 0.04, 0, Math.PI / 2, 0, 0));
    }
    pa.add(mesh(box(0.02, 0.12, 0.2), steel, -0.11 * sd, 0.1, 0, 0, 0, 0.25 * sd));        // haute-piece (neck guard)
    pa.add(mesh(box(0.012, 0.012, 0.2), trim, -0.115 * sd, 0.16, 0, 0, 0, 0.25 * sd));
    if (A.spikes) for (let i = 0; i < 3; i++) pa.add(mesh(new THREE.ConeGeometry(0.028, 0.16, 6), trim, (0.06 + i * 0.03) * sd, 0.15 - i * 0.03, -0.05 + i * 0.05, 0, 0, -0.5 * sd));
    sh.add(mesh(cyl(0.07, 0.065, 0.28, 12), steelD, 0, -0.16, 0));                         // rerebrace
    // couter with fan
    el.add(mesh(sph(0.07, 12, 10), steel, 0, 0, 0));
    el.add(mesh(new THREE.ConeGeometry(0.06, 0.09, 8), steelD, 0, 0, -0.08, -Math.PI / 2, 0, 0));
    const cf = mesh(cyl(0.07, 0.07, 0.012, 14), steel, 0.07 * sd, 0, -0.02, 0, 0, Math.PI / 2); cf.scale.set(1, 1, 0.75); el.add(cf);
    el.add(mesh(cyl(0.066, 0.056, 0.22, 12), steel, 0, -0.12, 0));                         // vambrace
    el.add(mesh(new THREE.ConeGeometry(0.085, 0.09, 12, 1, true), steelD, 0, -0.22, 0, Math.PI, 0, 0));   // flared gauntlet cuff
    hand.add(mesh(box(0.085, 0.1, 0.095), steelD, 0, -0.035, 0));
    for (let i = 0; i < 4; i++) hand.add(mesh(box(0.018, 0.055, 0.022), steel, -0.03 + i * 0.02, -0.095, 0.03));
    hand.add(mesh(box(0.025, 0.05, 0.025), steel, 0.05 * sd, -0.05, 0.035));               // thumb
  }

  // ------------------------------------------------ helmet: armet with comb, rounded visor, breaths
  R.neck.add(mesh(cyl(0.075, 0.085, 0.1, 12), mail, 0, 0, 0));
  const helm = group(0, 0.13, 0); R.head.add(helm);
  const eyeMat = A.glow ? mat(A.glow, { emissive: new THREE.Color(A.glow), ei: 3 }) : dark;
  const skull = mesh(sph(0.135, 20, 14), steel, 0, 0.03, -0.01); skull.scale.set(0.95, 1.05, 1.08); helm.add(skull);
  helm.add(mesh(box(0.018, 0.07, 0.27), steelD, 0, 0.165, -0.01));                     // raised comb
  helm.add(mesh(box(0.006, 0.02, 0.24), trim, 0, 0.205, -0.01));
  const visor = mesh(sph(0.12, 16, 10, -Math.PI / 2, Math.PI, 0.6, 1.6), steel, 0, -0.01, 0.06);
  visor.scale.set(1.0, 1.0, 1.25); helm.add(visor);                                      // projecting visor
  helm.add(mesh(box(0.2, 0.018, 0.04), eyeMat, 0, 0.035, 0.135));                       // vision slit
  helm.add(mesh(box(0.21, 0.012, 0.03), steelD, 0, 0.056, 0.13));                       // brow reinforcement
  for (let i = 0; i < 6; i++) {                                                          // breathing holes
    helm.add(mesh(cyl(0.01, 0.01, 0.03, 6), dark, -0.05 + (i % 3) * 0.05, -0.04 - Math.floor(i / 3) * 0.035, 0.15, Math.PI / 2, 0, 0));
  }
  for (const sd of [1, -1]) helm.add(mesh(new THREE.TorusGeometry(0.025, 0.006, 5, 12), trim, 0.11 * sd, 0.0, 0.07, 0, Math.PI / 2, 0));   // visor pivots
  for (let i = 0; i < 3; i++) helm.add(mesh(cyl(0.1 + i * 0.012, 0.11 + i * 0.012, 0.03, 16), i % 2 ? steelD : steel, 0, -0.13 - i * 0.025, -0.005));   // gorget
  if (A.helm === 'winged') {
    for (const sd of [1, -1]) {
      const wing = group(0.13 * sd, 0.05, -0.03); helm.add(wing);
      for (let i = 0; i < 5; i++) wing.add(mesh(box(0.012, 0.3 - i * 0.04, 0.05), mat(0xffffff, { emissive: new THREE.Color(0x404040) }), 0.03 * sd, 0.1 + i * 0.01, -0.04 * i, -0.35 - i * 0.2, 0, -0.45 * sd));
    }
  } else if (A.helm === 'horned') {
    for (const sd of [1, -1]) {
      const horn = group(0.12 * sd, 0.1, 0); helm.add(horn);
      let px = 0, py = 0, r = 0.04;
      for (let i = 0; i < 6; i++) {
        horn.add(mesh(cyl(r * 0.8, r, 0.09, 8), mat(0xd8d0c0), px, py, 0, 0, 0, -(0.9 - i * 0.28) * sd));
        px += Math.sin((0.9 - i * 0.28) * sd) * 0.075; py += Math.cos(0.9 - i * 0.28) * 0.075; r *= 0.8;
      }
    }
  } else if (armor === 0) {
    const plume = group(0, 0.2, -0.08); helm.add(plume);
    for (let i = 0; i < 7; i++) plume.add(mesh(new THREE.ConeGeometry(0.03, 0.36, 6), mat(0xe9eef2), (i % 2 - 0.5) * 0.02, 0.1, -0.02 - i * 0.025, -0.7 - i * 0.14, 0, 0));
    R.plume = plume;
  }

  // ------------------------------------------------ long cape from the shoulders (image 2)
  const cape = group(0, 0.36, -0.2); R.chest.add(cape);
  const capeSegs = [];
  let parent = cape;
  const capeMat = mat(A.cape, { rough: 0.85, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const seg = group(0, i === 0 ? 0 : -0.22, 0);
    seg.add(mesh(box(0.5 + i * 0.045, 0.23, 0.015), capeMat, 0, -0.11, 0));
    if (i === 5) for (let k = -3; k <= 3; k++) seg.add(mesh(new THREE.ConeGeometry(0.045, 0.1 + (k * 7 % 3) * 0.05, 3), capeMat, k * 0.105, -0.26, 0, Math.PI, 0, 0));
    parent.add(seg); capeSegs.push(seg); parent = seg;
  }
  R.cape = capeSegs;

  // ------------------------------------------------ large heater shield
  const shield = heaterShield(A.shieldBody, A.trim);
  shield.scale.set(1.25, 1.35, 1.1);
  shield.position.set(0.1, -0.12, 0.06);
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

// ---- "plasticity": the pose below is computed fresh every frame; settle() then removes every
// jump between states (sit -> stand, guard -> run, landing, glide …) by letting the visible pose
// travel to the new one with a soft exponential ease, while continuous motion (walk cycle, swings)
// passes through without lag.
const JOINTS = ['hips', 'torso', 'head', 'lHip', 'rHip', 'lKnee', 'rKnee', 'lSh', 'lEl', 'rSh', 'rEl', 'rHand'];
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function settle(R, s, dt) {
  if (!R._sm) {
    R._sm = {}; R._tp = {};
    for (const j of JOINTS) if (R[j]) { R._sm[j] = R[j].rotation.toArray().slice(0, 3); R._tp[j] = R._sm[j].slice(); }
    R._hy = [R.hips.position.y, R.hips.position.y];
    return;
  }
  const fast = s.attackT >= 0 || (s.dodgeT >= 0 && s.dodgeT < 0.45) || s.stun || (s.hurtT ?? 9) < 0.3;
  const k = 1 - Math.exp(-dt * (fast ? 30 : 10));
  const kHead = 1 - Math.exp(-dt * (fast ? 30 : 6));        // the head lags a little behind the body
  const thr = 0.05 + 10 * dt;                                 // larger per-frame changes are treated as a cut
  for (const j of JOINTS) {
    const o = R[j]; if (!o) continue;
    const m = R._sm[j], tp = R._tp[j], r = o.rotation, t = [r.x, r.y, r.z], kk = j === 'head' ? kHead : k;
    for (let a = 0; a < 3; a++) {
      const d = t[a] - tp[a];
      if (Math.abs(d) < thr) m[a] += d;                       // follow smooth motion exactly
      m[a] += (t[a] - m[a]) * kk;                             // ease out of any cut
      tp[a] = t[a];
    }
    r.set(m[0], m[1], m[2]);
  }
  const hy = R.hips.position.y, d = hy - R._hy[1];
  if (Math.abs(d) < thr * 0.3) R._hy[0] += d;
  R._hy[0] += (hy - R._hy[0]) * k; R._hy[1] = hy;
  R.hips.position.y = R._hy[0];
}

export function animate(R, s, time) {
  // s: { speed, walk, attackT, attackDur, attackDir, dash, depth }
  const dt = Math.min(0.1, Math.max(0.001, time - (R._time ?? time - 0.016)));
  R._time = time;
  const moving = Math.min(1, s.speed / 2.4);
  const run = Math.max(0, Math.min(1, (s.speed - 3.2) / 2.2));      // sprinting (Shift)
  const ph = s.walk * Math.PI;
  const sw = Math.sin(ph) * moving;
  const breath = Math.sin(time * 2.2) * 0.012 * (1 - moving);
  R.hips.position.y = 0.95 + Math.abs(Math.cos(ph)) * 0.05 * moving - 0.03 * moving + breath;
  R.hips.rotation.set(0, sw * 0.12, 0);
  R.torso.rotation.set(0.06 * moving + 0.22 * run, -sw * (0.18 + 0.1 * run), 0);
  R.chest.scale.setScalar(1 + breath * 0.8);
  const legA = 0.55 + 0.35 * run;
  R.lHip.rotation.set(-sw * legA, 0, 0.03);
  R.rHip.rotation.set(sw * legA, 0, -0.03);
  R.lKnee.rotation.x = Math.max(0, Math.sin(ph - 1.2)) * (0.75 + 0.6 * run) * moving + 0.05;
  R.rKnee.rotation.x = Math.max(0, Math.sin(ph + Math.PI - 1.2)) * (0.75 + 0.6 * run) * moving + 0.05;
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
  // heavy attack: big overhead wind-up and a downward chop; thrust specials punch straight forward
  if (s.attackT >= 0 && s.actKind >= 1) {
    const t = Math.min(1, s.attackT / s.attackDur);
    const up = ease(Math.min(1, t / 0.4)), down = ease(Math.max(0, Math.min(1, (t - 0.4) / 0.3)));
    if (s.actKind === 1 || (w.thrust !== true && !s.spin && s.actKind === 2 && !s.thrust)) {
      R.rSh.rotation.set(lerp(-0.4, -2.9, up) + 2.2 * down, 0.2, -0.2);
      R.rEl.rotation.set(-0.3 * (1 - down), 0, 0);
      R.rHand.rotation.set(0.4 + 0.8 * down, 0, 0);
      if (twoHand || R.kind === 'samurai') R.lSh.rotation.set(R.rSh.rotation.x, -0.4, 0.2);
      R.torso.rotation.x = -0.25 * up + 0.5 * down;
      R.torso.rotation.y = 0;
    }
    if (s.thrust) {
      const k = ease(Math.min(1, t / 0.35)) * (1 - ease(Math.max(0, (t - 0.7) / 0.3)));
      R.rSh.rotation.set(-1.5 * k - 0.3, 0.1, -0.1); R.rEl.rotation.set(-0.1, 0, 0); R.rHand.rotation.set(1.5 * k, 0, 0);
      R.lSh.rotation.set(-1.3 * k - 0.3, -0.3, 0.1);
      R.torso.rotation.set(0.25 * k, 0, 0);
      R.lHip.rotation.x = -0.6 * k; R.rHip.rotation.x = 0.4 * k;
    }
  }
  // guard: weapon (or shield) raised in front of the body
  if (s.block) {
    if (R.kind === 'knight' && R.shield && R.shield.visible) {
      R.lSh.rotation.set(-1.25, 0.6, 0.1); R.lEl.rotation.set(-1.1, 0, 0);
      R.rSh.rotation.set(-0.6, 0.3, -0.3); R.rEl.rotation.set(-0.9, 0, 0);
    } else {
      R.rSh.rotation.set(-1.35, -0.7, -0.4); R.rEl.rotation.set(-1.2, 0, 0); R.rHand.rotation.set(0.2, 0, 1.2);
      R.lSh.rotation.set(-1.2, 0.7, 0.3); R.lEl.rotation.set(-1.3, 0, 0);
    }
    R.torso.rotation.x = 0.12; R.lKnee.rotation.x += 0.35; R.rKnee.rotation.x += 0.35; R.hips.position.y -= 0.06;
  }
  // dodge roll: tuck everything in (the root rotation is applied by the renderer)
  if (s.dodgeT >= 0 && s.dodgeT < 0.45) {
    R.lHip.rotation.x = -1.4; R.rHip.rotation.x = -1.2; R.lKnee.rotation.x = 1.9; R.rKnee.rotation.x = 1.8;
    R.lSh.rotation.set(-1.0, 0, 0.3); R.rSh.rotation.set(-1.0, 0, -0.3); R.torso.rotation.x = 0.6;
  }
  if (s.stun) { R.head.rotation.z = Math.sin(time * 9) * 0.25; R.torso.rotation.z = Math.sin(time * 6) * 0.12; }
  // jump: tuck the legs on the way up, reach down before touching the ground
  if (s.air) {
    const up = Math.max(-1, Math.min(1, (s.vy || 0) / 4));
    const tuck = 0.5 + 0.5 * up;
    R.lHip.rotation.x = -0.9 * tuck - 0.2; R.rHip.rotation.x = -0.35 * tuck + 0.15;
    R.lKnee.rotation.x = 1.3 * tuck + 0.2; R.rKnee.rotation.x = 0.9 * tuck + 0.3;
    R.torso.rotation.x = 0.15 * tuck;
    if (s.attackT < 0) {
      R.lSh.rotation.x = -0.6 - 0.5 * tuck; R.lSh.rotation.z = 0.5;
      if (!twoHand) { R.rSh.rotation.x = -0.4 - 0.4 * tuck; R.rSh.rotation.z = -0.5; }
    }
  }
  // soft landing: knees absorb the impact, then straighten out
  if (!s.air && s.landT !== undefined && s.landT < 0.35) {
    const k = Math.sin(Math.min(1, s.landT / 0.35) * Math.PI) * Math.min(1, (s.landV || 4) / 6);
    R.hips.position.y -= 0.16 * k;
    R.lHip.rotation.x -= 0.55 * k; R.rHip.rotation.x -= 0.4 * k;
    R.lKnee.rotation.x += 1.0 * k; R.rKnee.rotation.x += 0.85 * k;
    R.torso.rotation.x += 0.3 * k;
  }
  // hit by a light orb: stagger backwards for a moment
  if (s.hurtT !== undefined && s.hurtT < 0.45) {
    const k = Math.sin(Math.min(1, s.hurtT / 0.45) * Math.PI);
    R.torso.rotation.x -= 0.45 * k;
    R.head.rotation.x -= 0.3 * k;
    R.lSh.rotation.x -= 0.9 * k; R.lSh.rotation.z += 0.5 * k;
    R.rSh.rotation.z -= 0.4 * k;
    R.lKnee.rotation.x += 0.35 * k; R.rKnee.rotation.x += 0.25 * k;
  }
  // sitting cross-legged on the ground (C)
  if (s.sit && !s.down) {
    const br = Math.sin(time * 1.6) * 0.02;
    R.hips.position.y = 0.42 + br * 0.3;
    R.hips.rotation.set(0, 0, 0);
    R.torso.rotation.set(0.12 + br, 0, 0);
    R.lHip.rotation.set(-1.4, 0, 0.75); R.rHip.rotation.set(-1.4, 0, -0.75);
    R.lKnee.rotation.x = 2.3; R.rKnee.rotation.x = 2.3;
    R.lKnee.rotation.z = -0.4; R.rKnee.rotation.z = 0.4;
    R.lSh.rotation.set(-0.5, 0, 0.25); R.rSh.rotation.set(-0.5, 0, -0.25);
    R.lEl.rotation.set(-0.9, 0, 0); R.rEl.rotation.set(-0.9, 0, 0);
    R.rHand.rotation.set(0.4, 0, 0);
    R.head.rotation.set(0.08 - br, 0, 0);
  } else { R.lKnee.rotation.z = 0; R.rKnee.rotation.z = 0; }
  if (s.down) {
    R.lHip.rotation.x = -0.3; R.rHip.rotation.x = -0.6; R.lKnee.rotation.x = 0.6; R.rKnee.rotation.x = 0.9;
    R.lSh.rotation.set(-0.3, 0, 1.1); R.rSh.rotation.set(-0.2, 0, -1.0);
  }
  if (s.dash) {
    R.torso.rotation.x = 0.45;
    R.lHip.rotation.x = -0.8; R.rHip.rotation.x = 0.7;
    R.lKnee.rotation.x = 0.8; R.rKnee.rotation.x = 0.3;
    R.lSh.rotation.x = 0.9; R.rSh.rotation.x = 1.0;
  }
  // gliding with the cape open: arms spread like wings, body stretched out
  if (s.glide && s.air) {
    const fl = Math.sin(time * 2.2) * 0.06;
    R.torso.rotation.set(0.55, 0, 0);
    R.head.rotation.set(-0.45, 0, 0);
    R.lSh.rotation.set(-0.15, 0, 1.35 + fl); R.rSh.rotation.set(-0.15, 0, -1.35 - fl);
    R.lEl.rotation.set(-0.15, 0, 0); R.rEl.rotation.set(-0.15, 0, 0);
    R.lHip.rotation.set(0.35, 0, 0.08); R.rHip.rotation.set(0.25, 0, -0.08);
    R.lKnee.rotation.x = 0.35; R.rKnee.rotation.x = 0.2;
  }
  // secondary motion: lean into turns, tip forward when speeding up, back when braking
  const yaw = R.root.rotation.y;
  const yawRate = R._yaw === undefined ? 0 : wrapA(yaw - R._yaw) / dt;
  R._yaw = yaw;
  R._turn = (R._turn || 0) + (Math.max(-6, Math.min(6, yawRate)) - (R._turn || 0)) * (1 - Math.exp(-dt * 6));
  const acc = R._sp === undefined ? 0 : (s.speed - R._sp) / dt;
  R._sp = s.speed;
  R._acc = (R._acc || 0) + (Math.max(-20, Math.min(20, acc)) - (R._acc || 0)) * (1 - Math.exp(-dt * 5));
  if (!s.sit && !s.down && !(s.dodgeT >= 0 && s.dodgeT < 0.45)) {
    const lean = -R._turn * 0.045 * Math.max(0.3, moving);
    R.torso.rotation.z += lean;
    R.hips.rotation.z = lean * 0.5;
    R.head.rotation.z -= lean * 0.6;                         // head stays level-ish
    R.torso.rotation.x += Math.max(-0.14, Math.min(0.18, R._acc * 0.022));
  } else R.hips.rotation.z = 0;
  settle(R, s, dt);
  // cape / plume: damped springs driven by speed, falling and turning (follow-through)
  if (R.cape) {
    const target = 0.15 + moving * 0.35 + (s.dash ? 0.6 : 0) + (s.air ? Math.max(-0.3, Math.min(0.9, -(s.vy || 0) * 0.12)) : 0) + (s.glide ? 0.8 : 0);
    R._capeV = R._capeV || 0; R._cape = R._cape ?? target;
    R._capeV += ((target - R._cape) * 60 - R._capeV * 9) * dt;
    R._cape += R._capeV * dt;
    const side = Math.max(-0.4, Math.min(0.4, R._turn * 0.08));
    R.cape.forEach((c, i) => {
      c.rotation.x = R._cape * (i === 0 ? 1 : 0.35) + Math.sin(time * 3 + i) * 0.06;
      c.rotation.z = side * (i === 0 ? 1 : 0.5);
    });
  }
  if (R.plume) {
    const tgt = -0.1 - moving * 0.25;
    R._plV = R._plV || 0; R._pl = R._pl ?? tgt;
    R._plV += ((tgt - R._pl) * 90 - R._plV * 7) * dt;
    R._pl += R._plV * dt;
    R.plume.rotation.x = R._pl + Math.sin(time * 4) * 0.05;
  }
}
