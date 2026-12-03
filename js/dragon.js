// Eastern (lung) dragon: a long serpentine body that follows the path of its
// head, antler horns, whiskers and a flowing mane, four clawed legs, dorsal
// fins and a tail tuft. Pale blue-white like the reference art.
import * as THREE from 'three';

const SEGS = 46;
const SCALE = 1.5;
const SPACING = 0.62 * SCALE;

function std(color, emissive = 0x000000, ei = 1, extra = {}) {
  // fog: false - the dragon flies far away and must stay visible against the sky
  return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05, emissive, emissiveIntensity: ei, fog: false, ...extra });
}

// thin "raw" strokes (alpha 0 -> drawn as lines, not ASCII) for whiskers and mane
function strokeMat(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) } },
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 0.0); }',
  });
}
// thin lines go to the full-resolution stroke layer
function line(g, m) { const l = new THREE.LineSegments(g, m); l.layers.set(1); return l; }

export class Dragon {
  // hue: null = the pale blue-white dragon; a number (0..1) gives a coloured clone
  constructor(scene, hue = null) {
    this.scene = scene;
    const tint = (l, s2 = 0.6) => new THREE.Color().setHSL(hue, s2, l);
    const skin = hue === null ? std(0xeef5ff, 0x4a6a92, 0.9) : std(tint(0.72), tint(0.3, 0.7), 0.9);
    const belly = std(0xfff6e6, 0x5a5040, 0.7);
    const ivory = std(0xf3e6c4, 0x3a3020, 0.5);
    const fin = hue === null ? std(0xbfe0ff, 0x4a7ab0, 1.0, { side: THREE.DoubleSide }) : std(tint(0.62, 0.8), tint(0.35, 0.8), 1.0, { side: THREE.DoubleSide });
    this.root = new THREE.Group();
    scene.add(this.root);
    // ---------------------------------------------------------------- body
    this.segs = [];
    const body = new THREE.SphereGeometry(1, 14, 10);
    const bellyG = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45);
    const finG = new THREE.ConeGeometry(0.22, 0.75, 4);
    const scaleG = new THREE.TorusGeometry(0.85, 0.05, 4, 16, Math.PI);
    for (let i = 0; i < SEGS; i++) {
      const g = new THREE.Group();
      const t = i / (SEGS - 1);
      const r = 0.62 * (t < 0.12 ? 0.8 + t * 1.7 : 1.0 - Math.pow((t - 0.12) / 0.88, 1.3) * 0.82);
      g.userData.r = r;
      g.scale.setScalar(SCALE);
      const m = new THREE.Mesh(body, skin);
      m.scale.set(r, r * 0.92, Math.max(r * 1.15, SPACING / SCALE * 1.35));      // overlapping -> one smooth body
      g.add(m);
      const b = new THREE.Mesh(bellyG, belly);
      b.scale.set(r * 0.98, r * 0.92, Math.max(r * 1.1, SPACING / SCALE * 1.3));
      g.add(b);
      if (i % 2 === 0) {                              // scale ridges around the body
        const sc = new THREE.Mesh(scaleG, skin);
        sc.scale.setScalar(r * 1.05);
        sc.rotation.set(0, 0, 0);
        g.add(sc);
      }
      if (i > 2 && i < SEGS - 3) {                    // dorsal fin
        const f = new THREE.Mesh(finG, fin);
        f.position.set(0, r * 1.05, 0);
        f.rotation.x = -0.5;
        f.scale.set(1, 0.6 + r, 1);
        g.add(f);
      }
      this.root.add(g);
      this.segs.push(g);
    }
    // legs with claws on segments 6/7 and 25/26
    const legG = new THREE.CylinderGeometry(0.11, 0.16, 1.1, 8).translate(0, -0.55, 0);
    const clawG = new THREE.ConeGeometry(0.05, 0.28, 5).rotateX(Math.PI / 2).translate(0, 0, 0.14);
    this.legs = [];
    for (const [si, side] of [[6, 1], [7, -1], [25, 1], [26, -1]]) {
      const hip = new THREE.Group();
      hip.position.set(0.45 * side, -0.2, 0);
      const upper = new THREE.Mesh(legG, skin);
      upper.rotation.z = 0.6 * side;
      hip.add(upper);
      const foot = new THREE.Group();
      foot.position.set(0.55 * side, -0.85, 0.1);
      for (let k = 0; k < 4; k++) {
        const c = new THREE.Mesh(clawG, ivory);
        c.rotation.y = (k - 1.5) * 0.35;
        c.rotation.x = 0.5;
        foot.add(c);
      }
      hip.add(foot);
      this.segs[si].add(hip);
      this.legs.push(hip);
    }
    // tail tuft (flame-like fur)
    const tuft = new THREE.Group();
    for (let k = 0; k < 9; k++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.4, 5), fin);
      c.rotation.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.7, 0, (Math.random() - 0.5) * 0.9);
      c.position.z = -0.6;
      tuft.add(c);
    }
    this.segs[SEGS - 1].add(tuft);
    // ---------------------------------------------------------------- head
    const head = this.head = new THREE.Group();
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), skin);
    skull.scale.set(0.9, 0.75, 1.0);
    head.add(skull);
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.45, 1.3), skin);
    snout.position.set(0, -0.05, 0.95);
    head.add(snout);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.33, 12, 8), skin);
    nose.position.set(0, 0.02, 1.6);
    nose.scale.set(1.2, 0.8, 0.8);
    head.add(nose);
    for (const s of [-1, 1]) {
      const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), std(0x10141c));
      nostril.position.set(0.15 * s, 0.1, 1.85);
      head.add(nostril);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.45), skin);
      brow.position.set(0.3 * s, 0.3, 0.45); brow.rotation.z = -0.3 * s;
      head.add(brow);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.6, 2.0), fog: false }));
      eye.position.set(0.34 * s, 0.17, 0.55);
      head.add(eye);
      // branching antler horns
      const horn = new THREE.Group();
      horn.position.set(0.28 * s, 0.4, -0.15);
      horn.rotation.set(-0.9, 0.25 * s, 0.25 * s);
      const main = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.08, 1.5, 7).translate(0, 0.75, 0), ivory);
      horn.add(main);
      for (const [y, a] of [[0.55, 0.7], [1.0, -0.6]]) {
        const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.045, 0.55, 6).translate(0, 0.27, 0), ivory);
        tine.position.y = y; tine.rotation.z = a * s; tine.rotation.x = 0.3;
        horn.add(tine);
      }
      head.add(horn);
      // cheek fins
      const cheek = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 4), fin);
      cheek.position.set(0.5 * s, -0.1, -0.1); cheek.rotation.set(-1.9, 0, 0.6 * s);
      head.add(cheek);
    }
    // teeth + lower jaw (opens when breathing an orb)
    const jaw = this.jaw = new THREE.Group();
    jaw.position.set(0, -0.25, 0.4);
    const jawM = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 1.3), belly);
    jawM.position.z = 0.6;
    jaw.add(jawM);
    for (let k = 0; k < 6; k++) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 4), ivory);
      tooth.position.set((k % 2 ? 1 : -1) * 0.24, 0.13, 0.4 + Math.floor(k / 2) * 0.32);
      jaw.add(tooth);
    }
    head.add(jaw);
    this.mouthGlow = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 1.6, 0.6), fog: false }));
    this.mouthGlow.position.set(0, -0.15, 1.6);
    this.mouthGlow.visible = false;
    head.add(this.mouthGlow);
    // whiskers and mane: thin flowing strokes
    const wpts = [];
    for (const s of [-1, 1]) {
      let p = new THREE.Vector3(0.25 * s, -0.05, 1.75);
      for (let k = 0; k < 10; k++) {
        const q = p.clone().add(new THREE.Vector3(0.28 * s, -0.08 + Math.sin(k * 0.8) * 0.12, -0.25));
        wpts.push(p.x, p.y, p.z, q.x, q.y, q.z); p = q;
      }
    }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wpts, 3));
    this.whiskers = line(wg, strokeMat(hue === null ? 0xcfe8ff : tint(0.8, 0.9)));
    head.add(this.whiskers);
    const mpts = [];
    for (let k = 0; k < 160; k++) {
      const a = Math.random() * Math.PI * 1.6 - Math.PI * 0.8 + Math.PI / 2;
      const z = -0.2 - Math.random() * 0.8;
      const st = new THREE.Vector3(Math.cos(a) * 0.55, Math.sin(a) * 0.5 + 0.1, z);
      const en = st.clone().add(new THREE.Vector3(Math.cos(a) * 0.5, Math.sin(a) * 0.4 + 0.2, -1.0 - Math.random() * 0.8));
      mpts.push(st.x, st.y, st.z, en.x, en.y, en.z);
    }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mpts, 3));
    head.add(line(mg, strokeMat(hue === null ? 0xb9dcff : tint(0.75, 0.9))));
    head.scale.setScalar(1.35 * SCALE);
    this.root.add(head);

    // soft shadow sliding over the land (visible even from the top-down camera)
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uK: { value: 0.5 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK; varying vec2 vP; void main(){ float d = length(vP); gl_FragColor = vec4(0.0, 0.0, 0.0, uK * (1.0 - smoothstep(0.2, 1.0, d))); }',
    }));
    this.shadow.renderOrder = 2;
    scene.add(this.shadow);
    this.path = [];          // recent head positions (newest first)
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3(1, 0, 0);
    this.target = null;
    this.breath = 0;
    this._m = new THREE.Matrix4();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  // p, v: latest head position / velocity from the python logic
  // groundAt(x, z) -> terrain height or null
  update(p, v, dt, time, groundAt = null) {
    if (!this.target) { this.pos.copy(p); this.target = p.clone(); }
    this.target.copy(p);
    // smooth the network-rate positions
    this.pos.lerp(this.target, Math.min(1, dt * 8));
    // never below the terrain: the head keeps clear of the ground (also for network clones)
    const RAD = 1.1 * SCALE;
    if (groundAt) { const g = groundAt(this.pos.x, this.pos.z); if (g !== null && this.pos.y < Math.max(g, 0) + RAD + 0.4) this.pos.y = Math.max(g, 0) + RAD + 0.4; }
    this.vel.lerp(v, Math.min(1, dt * 4));
    if (!this.path.length || this.path[0].distanceTo(this.pos) > 0.15) {
      this.path.unshift(this.pos.clone());
      if (this.path.length > 400) this.path.pop();
    }
    // head orientation along the velocity
    const fwd = this.vel.lengthSq() > 0.01 ? this.vel.clone().normalize() : new THREE.Vector3(0, 0, 1);
    this.head.position.copy(this.pos);
    // the head turns smoothly towards the flight direction instead of snapping
    if (!this._q) { this.head.lookAt(this.pos.clone().add(fwd)); this._q = this.head.quaternion.clone(); }
    else {
      this._m = this._m || new THREE.Matrix4();
      this._m.lookAt(this.pos.clone().add(fwd), this.pos, this._up);
      const tq = new THREE.Quaternion().setFromRotationMatrix(this._m);
      this._q.slerp(tq, 1 - Math.exp(-dt * 5));
      this.head.quaternion.copy(this._q);
    }
    // body follows the head's trail; a travelling wave makes it slither
    let idx = 0, acc = 0;
    let prev = this.pos.clone();
    for (let i = 0; i < SEGS; i++) {
      const want = (i + 1) * SPACING + 0.6 * SCALE;
      while (idx < this.path.length - 1) {
        const d = this.path[idx].distanceTo(this.path[idx + 1]);
        if (acc + d >= want) break;
        acc += d; idx++;
      }
      let pt;
      if (idx < this.path.length - 1) {
        const a = this.path[idx], b = this.path[idx + 1], d = a.distanceTo(b) || 1;
        pt = a.clone().lerp(b, Math.min(1, (want - acc) / d));
      } else {
        pt = (this.path[this.path.length - 1] || this.pos).clone().addScaledVector(fwd, -(want - acc));
      }
      const side = new THREE.Vector3().crossVectors(fwd, this._up).normalize();
      const w = Math.sin(time * 2.2 - i * 0.32) * 0.7 * Math.min(1, i / 6);
      pt.addScaledVector(side, w).addScaledVector(this._up, Math.cos(time * 1.7 - i * 0.27) * 0.45 * Math.min(1, i / 6));
      // each body segment stays above the ground too (smoothly lifted, never clipped through)
      if (groundAt) {
        const g = groundAt(pt.x, pt.z);
        const minY = (g === null ? -1e9 : Math.max(g, 0)) + RAD * (1 - i / SEGS * 0.55);
        if (pt.y < minY) pt.y = minY;
      }
      const s = this.segs[i];
      s.position.copy(pt);
      s.lookAt(prev);
      prev = pt;
    }
    // shadow under the middle of the body, stretched along it
    const mid = this.segs[Math.floor(SEGS * 0.35)].position, tail = this.segs[SEGS - 1].position;
    const gy = groundAt ? (groundAt(mid.x, mid.z) ?? 0) : 0;
    const alt = Math.max(1, mid.y - Math.max(gy, 0));
    this.shadow.position.set(mid.x, Math.max(gy, 0) + 0.06, mid.z);
    this.shadow.rotation.y = Math.atan2(tail.x - this.pos.x, tail.z - this.pos.z);
    const len = this.pos.distanceTo(tail) * 0.55;
    this.shadow.scale.set(2.2 * SCALE, 1, Math.max(4, len));
    this.shadow.material.uniforms.uK.value = Math.max(0.12, 0.55 - alt * 0.006);
    // legs paddle, jaw opens while breathing an orb
    this.legs.forEach((l, k) => { l.rotation.x = Math.sin(time * 3 + k * 1.6) * 0.6; });
    this.breath = Math.max(0, this.breath - dt);
    this.jaw.rotation.x = this.breath > 0 ? 0.55 : 0.08 + Math.sin(time * 1.3) * 0.04;
    this.mouthGlow.visible = this.breath > 0;
  }

  mouth() { return this.mouthGlow.getWorldPosition(new THREE.Vector3()); }

  setVisible(v) { this.root.visible = v; this.shadow.visible = v; }

  dispose() { this.scene.remove(this.root); this.scene.remove(this.shadow); }
}
