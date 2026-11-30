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
  g.add(mesh(sph(0.035, 10, 8), gold, 0, -0.13, 0));
  g.add(mesh(box(0.32, 0.03, 0.04), gold, 0, 0.12, 0));
  g.add(mesh(sph(0.025, 8, 6), gold, 0.16, 0.12, 0));
  g.add(mesh(sph(0.025, 8, 6), gold, -0.16, 0.12, 0));
  g.add(mesh(box(0.06, 0.9, 0.012), steel, 0, 0.585, 0));
  g.add(mesh(box(0.012, 0.8, 0.016), mat(0xaab4c4, { metal: 0.9, rough: 0.3 }), 0, 0.56, 0));   // fuller
  g.add(mesh(new THREE.ConeGeometry(0.03, 0.12, 4), steel, 0, 1.09, 0, 0, Math.PI / 4, 0));
  return g;
}

function kiteShield() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.34); s.quadraticCurveTo(0.26, 0.32, 0.25, 0.1);
  s.quadraticCurveTo(0.22, -0.2, 0, -0.42); s.quadraticCurveTo(-0.22, -0.2, -0.25, 0.1);
  s.quadraticCurveTo(-0.26, 0.32, 0, 0.34);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2, curveSegments: 10 });
  const g = group();
  g.add(mesh(geo, mat(0x9a1f2a, { rough: 0.6 }), 0, 0, 0));
  const rim = new THREE.ShapeGeometry(s);
  const r = mesh(rim, mat(0xd9b45a, { metal: 0.8, rough: 0.35, side: THREE.DoubleSide }), 0, 0, -0.012);
  r.scale.setScalar(1.06); g.add(r);
  g.add(mesh(box(0.06, 0.58, 0.02), mat(0xe9d38a, { metal: 0.7, rough: 0.35 }), 0, -0.03, 0.065));
  g.add(mesh(box(0.4, 0.06, 0.02), mat(0xe9d38a, { metal: 0.7, rough: 0.35 }), 0, 0.1, 0.065));
  g.add(mesh(sph(0.05, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xe9d38a, { metal: 0.8, rough: 0.3 }), 0, 0.1, 0.07, Math.PI / 2, 0, 0));
  return g;
}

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
  // katana in right hand, saya on left hip
  const sword = katana(1.0);
  sword.position.set(0, -0.04, 0.02);
  sword.rotation.set(Math.PI / 2, 0, 0);
  R.rHand.add(sword);
  const saya = group(0.2, 0.0, 0.05);
  saya.rotation.set(-1.25, 0, 0.25);
  saya.add(mesh(cyl(0.022, 0.026, 0.9, 8), black, 0, 0.35, 0));
  saya.add(mesh(cyl(0.028, 0.028, 0.04, 8), mat(0xc9a24a, { metal: 0.8 }), 0, 0.79, 0));
  R.hips.add(saya);
  // short wakizashi handle
  const wak = group(0.16, 0.06, 0.12); wak.rotation.set(-1.1, 0, 0.35);
  wak.add(mesh(cyl(0.016, 0.016, 0.16, 6), black, 0, 0, 0));
  R.hips.add(wak);
  R.weapon = sword;
  R.kind = 'samurai';
  R.slashColor = new THREE.Color(1.0, 0.25, 0.22);
  R.slashCore = new THREE.Color(1.0, 0.92, 0.9);
  return R;
}

export function buildKnight() {
  const R = baseRig();
  const steel = mat(0xc9d0dc, { metal: 0.85, rough: 0.35 });
  const steelD = mat(0x8a93a3, { metal: 0.85, rough: 0.45 });
  const mail = mat(0x6d7482, { metal: 0.6, rough: 0.7, flat: true });
  const cloth = mat(0x9a1f2a, { rough: 0.8 });
  const gold = mat(0xd4ac52, { metal: 0.85, rough: 0.3 });
  const leather = mat(0x3a2418, { rough: 0.9 });
  // legs
  for (const [hip, knee] of [[R.lHip, R.lKnee], [R.rHip, R.rKnee]]) {
    hip.add(mesh(cyl(0.085, 0.075, 0.42, 10), mail, 0, -0.21, 0));
    hip.add(mesh(cyl(0.1, 0.085, 0.3, 10), steel, 0, -0.24, 0.01));
    knee.add(mesh(sph(0.075, 10, 8), steel, 0, 0, 0.03));
    knee.add(mesh(new THREE.ConeGeometry(0.05, 0.08, 6), steelD, 0, 0.0, 0.09, Math.PI / 2, 0, 0));
    knee.add(mesh(cyl(0.08, 0.065, 0.38, 10), steel, 0, -0.21, 0));
    knee.add(mesh(box(0.12, 0.07, 0.26), steelD, 0, -0.43, 0.05));
    for (let i = 0; i < 3; i++) knee.add(mesh(box(0.125, 0.02, 0.06), steel, 0, -0.4 + 0.0, 0.1 + i * 0.045 - 0.04));
  }
  // tassets / faulds + tabard
  R.hips.add(mesh(cyl(0.2, 0.27, 0.22, 14, true), steelD, 0, -0.06, 0));
  R.hips.add(mesh(cyl(0.21, 0.2, 0.08, 14), leather, 0, 0.06, 0));
  R.hips.add(mesh(box(0.08, 0.06, 0.03), gold, 0, 0.06, 0.21));
  R.hips.add(mesh(box(0.3, 0.5, 0.02), cloth, 0, -0.2, 0.22));
  R.hips.add(mesh(box(0.3, 0.5, 0.02), cloth, 0, -0.2, -0.22));
  R.hips.add(mesh(box(0.04, 0.3, 0.025), gold, 0, -0.15, 0.235));
  R.hips.add(mesh(box(0.18, 0.04, 0.025), gold, 0, -0.08, 0.235));
  // cuirass
  R.torso.add(mesh(cyl(0.2, 0.19, 0.3, 14), mail, 0, 0.12, 0));
  const cuirass = mesh(sph(0.26, 18, 12, 0, Math.PI * 2, 0.35, 2.2), steel, 0, 0.2, 0.01);
  cuirass.scale.set(1, 1.05, 0.85); R.chest.add(cuirass);
  R.chest.add(mesh(box(0.02, 0.36, 0.02), steelD, 0, 0.2, 0.225));             // ridge
  for (let i = 0; i < 3; i++) R.chest.add(mesh(cyl(0.2 - i * 0.005, 0.205, 0.035, 14), steelD, 0, 0.0 - i * 0.045, 0));
  R.chest.add(mesh(cyl(0.12, 0.15, 0.08, 14), steel, 0, 0.38, 0));             // gorget
  // pauldrons, arms, gauntlets
  for (const [sh, el, hand, s] of [[R.lSh, R.lEl, R.lHand, 1], [R.rSh, R.rEl, R.rHand, -1]]) {
    for (let i = 0; i < 3; i++) {
      const p = mesh(sph(0.15 - i * 0.015, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), i === 0 ? steel : steelD, 0.02 * s, 0.03 - i * 0.07, 0);
      p.scale.set(1, 0.8, 1.05); p.rotation.z = -0.35 * s; sh.add(p);
    }
    sh.add(mesh(cyl(0.065, 0.06, 0.28, 10), mail, 0, -0.15, 0));
    el.add(mesh(sph(0.065, 10, 8), steel, 0, 0, 0));
    el.add(mesh(cyl(0.065, 0.055, 0.24, 10), steel, 0, -0.12, 0));
    el.add(mesh(cyl(0.075, 0.06, 0.08, 10), steelD, 0, -0.22, 0));
    hand.add(mesh(box(0.08, 0.1, 0.09), steelD, 0, -0.03, 0));
  }
  // helmet: great helm with visor slits, crest and plume
  R.neck.add(mesh(cyl(0.07, 0.08, 0.1, 10), mail, 0, 0, 0));
  const helm = group(0, 0.13, 0); R.head.add(helm);
  helm.add(mesh(cyl(0.135, 0.14, 0.26, 18), steel, 0, 0, 0));
  helm.add(mesh(sph(0.135, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 0.13, 0));
  helm.add(mesh(box(0.24, 0.022, 0.03), mat(0x0a0a10), 0, 0.03, 0.13));         // eye slit
  helm.add(mesh(box(0.02, 0.14, 0.03), steelD, 0, -0.05, 0.135));
  for (let i = 0; i < 4; i++) helm.add(mesh(box(0.012, 0.012, 0.02), mat(0x0a0a10), 0.04 + (i % 2) * 0.03, -0.06 - Math.floor(i / 2) * 0.03, 0.14));
  helm.add(mesh(new THREE.TorusGeometry(0.138, 0.012, 6, 24), gold, 0, -0.12, 0, Math.PI / 2, 0, 0));
  helm.add(mesh(new THREE.TorusGeometry(0.136, 0.01, 6, 24), gold, 0, 0.1, 0, Math.PI / 2, 0, 0));
  const plume = group(0, 0.27, -0.02); helm.add(plume);
  for (let i = 0; i < 7; i++) {
    const f = mesh(new THREE.ConeGeometry(0.035, 0.42, 6), cloth, 0, 0.12, -0.02 - i * 0.03, -0.5 - i * 0.18, 0, 0);
    plume.add(f);
  }
  R.plume = plume;
  // cape
  const cape = group(0, 0.32, -0.2); R.chest.add(cape);
  const capeSegs = [];
  let parent = cape;
  for (let i = 0; i < 4; i++) {
    const seg = group(0, i === 0 ? 0 : -0.26, 0);
    seg.add(mesh(box(0.46 + i * 0.05, 0.27, 0.02), cloth, 0, -0.13, 0));
    parent.add(seg); capeSegs.push(seg); parent = seg;
  }
  R.cape = capeSegs;
  // shield on left forearm, sword in right hand
  const shield = kiteShield();
  shield.position.set(0.1, -0.1, 0.05);
  shield.rotation.set(0, Math.PI / 2 + 0.25, 0);
  R.lEl.add(shield);
  const sword = longsword();
  sword.position.set(0, -0.04, 0.02);
  sword.rotation.set(Math.PI / 2, 0, 0);
  R.rHand.add(sword);
  R.weapon = sword;
  R.kind = 'knight';
  R.slashColor = new THREE.Color(1.0, 0.72, 0.2);
  R.slashCore = new THREE.Color(1.0, 0.98, 0.85);
  return R;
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
  if (R.kind === 'knight') {
    R.lSh.rotation.set(-0.35 + sw * 0.2, 0.3, 0.2);
    R.lEl.rotation.set(-1.25, 0, 0);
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
    if (R.kind === 'samurai') {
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
