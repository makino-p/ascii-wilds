// A player's campfire: a ring of stones, crossed logs and a flame in the
// player's own colour. Flame tongues are solid meshes (the ASCII pass turns
// them into flickering coloured glyphs); sparks and the glow are raw additive
// points that bloom. The flame shrinks with the fire's energy and dies to
// embers at zero.
import * as THREE from 'three';

const stoneGeo = new THREE.IcosahedronGeometry(0.2, 0);
const logGeo = new THREE.CylinderGeometry(0.07, 0.08, 1.0, 7).rotateZ(Math.PI / 2);
const tongueGeo = new THREE.ConeGeometry(0.16, 0.7, 7, 1, true).translate(0, 0.35, 0);
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 1, flatShading: true });
const logMat = new THREE.MeshStandardMaterial({ color: 0x4a3326, roughness: 1, flatShading: true, emissive: 0x1a0800 });

const SPARKS = 36;

export class Campfire {
  constructor(scene, hue = 0.08, light = false) {
    this.scene = scene;
    this.hue = hue;
    const g = this.root = new THREE.Group();
    // stones: an uneven ring
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      const s = new THREE.Mesh(stoneGeo, stoneMat);
      s.position.set(Math.cos(a) * 0.62, 0.06, Math.sin(a) * 0.62);
      s.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      s.scale.set(0.9 + Math.random() * 0.5, 0.6 + Math.random() * 0.4, 0.9 + Math.random() * 0.5);
      g.add(s);
    }
    for (let i = 0; i < 3; i++) {
      const l = new THREE.Mesh(logGeo, logMat);
      l.position.y = 0.1;
      l.rotation.set(0.25, i * Math.PI / 3, 0.15);
      g.add(l);
    }
    // flame tongues in the player's colour, hottest (whitest) in the middle
    this.tongues = [];
    for (let i = 0; i < 5; i++) {
      const core = i === 0;
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(hue, core ? 0.6 : 1.0, core ? 0.8 : 0.55).multiplyScalar(core ? 2.6 : 2.0), side: THREE.DoubleSide });
      const t = new THREE.Mesh(tongueGeo, m);
      const a = i / 4 * Math.PI * 2;
      t.position.set(core ? 0 : Math.cos(a) * 0.13, 0.12, core ? 0 : Math.sin(a) * 0.13);
      t.userData = { ph: Math.random() * 10, base: core ? 1.25 : 0.75 + Math.random() * 0.3 };
      g.add(t);
      this.tongues.push(t);
    }
    // sparks / glow (raw additive points, never ASCII-fied)
    const pg = this.pg = new THREE.BufferGeometry();
    this.pp = new Float32Array(SPARKS * 3);
    this.pc = new Float32Array(SPARKS * 3);
    this.ps = new Float32Array(SPARKS);
    pg.setAttribute('position', new THREE.BufferAttribute(this.pp, 3));
    pg.setAttribute('pcol', new THREE.BufferAttribute(this.pc, 3));
    pg.setAttribute('psize', new THREE.BufferAttribute(this.ps, 1));
    this.sparks = Array.from({ length: SPARKS }, () => this._spark(Math.random()));
    this.points = new THREE.Points(pg, null);
    this.points.frustumCulled = false;
    this.points.layers.set(1);      // full-resolution FX layer
    g.add(this.points);
    this.light = light ? new THREE.PointLight(new THREE.Color().setHSL(hue, 1, 0.6), 0, 10, 1.5) : null;
    if (this.light) { this.light.position.y = 0.8; g.add(this.light); }
    scene.add(g);
    this.energy = 100;
  }

  setPointMaterial(m) { this.points.material = m; }

  _spark(age = 0) {
    return { x: (Math.random() - 0.5) * 0.3, y: 0.15, z: (Math.random() - 0.5) * 0.3, vx: (Math.random() - 0.5) * 0.3, vy: 0.6 + Math.random() * 1.2, vz: (Math.random() - 0.5) * 0.3, life: 1 + Math.random() * 1.2, age: age * 2 };
  }

  place(x, y, z) { this.root.position.set(x, y, z); this.root.visible = true; this.placed = true; }

  update(dt, t, energy) {
    this.energy = energy;
    const k = energy > 0 ? 0.35 + 0.65 * energy / 100 : 0;   // flame size
    this.tongues.forEach((m, i) => {
      const u = m.userData;
      const f = 0.75 + 0.25 * Math.sin(t * 9 + u.ph) + 0.12 * Math.sin(t * 23 + u.ph * 2);
      m.visible = k > 0;
      m.scale.set(k * (0.8 + 0.2 * Math.sin(t * 7 + u.ph)), k * u.base * f, k * (0.8 + 0.2 * Math.cos(t * 6 + u.ph)));
      m.rotation.y = t * (i % 2 ? 1.3 : -1.1);
    });
    const c = new THREE.Color();
    for (let i = 0; i < SPARKS; i++) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age > s.life) Object.assign(s, this._spark());
      s.x += s.vx * dt; s.y += s.vy * dt * (0.4 + k); s.z += s.vz * dt;
      s.vx += Math.sin(t * 3 + i) * dt * 0.3;
      const a = 1 - s.age / s.life;
      this.pp[i * 3] = s.x; this.pp[i * 3 + 1] = s.y; this.pp[i * 3 + 2] = s.z;
      // embers only when the fire is out: dim and low
      const heat = energy > 0 ? 1 : 0.25;
      c.setHSL(this.hue, 1, 0.45 + 0.35 * a).multiplyScalar(2.2 * a * heat);
      this.pc[i * 3] = c.r; this.pc[i * 3 + 1] = c.g; this.pc[i * 3 + 2] = c.b;
      this.ps[i] = (energy > 0 ? 0.05 : 0.03) * (0.5 + a);
      if (energy <= 0 && s.y > 0.5) s.age = s.life;
    }
    for (const n of ['position', 'pcol', 'psize']) this.pg.attributes[n].needsUpdate = true;
    if (this.light) this.light.intensity = energy > 0 ? (3 + 2.5 * k) * (0.85 + 0.15 * Math.sin(t * 17)) : 0.3;
  }

  dispose() { this.scene.remove(this.root); }
}
