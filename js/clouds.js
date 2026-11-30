// Puffy low clouds drifting at the dragon's flying height. Each cloud is a
// cluster of soft low-poly puffs; the ASCII pass turns them into dense,
// shaded character masses. One InstancedMesh for all puffs keeps it cheap.
import * as THREE from 'three';

export class Clouds {
  constructor(scene, count = 45) {
    this.count = count;
    this.puffsPer = 18;
    const geo = new THREE.IcosahedronGeometry(1, 1);         // low-poly: hundreds of puffs stay cheap
    this.mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x3a4458, fog: false });   // the dark night fog would turn distant clouds black
    this.mesh = new THREE.InstancedMesh(geo, this.mat, count * this.puffsPer);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.clouds = [];
    this._c = new THREE.Color(); this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    for (let i = 0; i < count; i++) this.clouds.push(this._make());
    this.ready = false;
  }

  _make() {
    const puffs = [];
    const w = 10 + Math.random() * 16;             // cloud size (m)
    for (let k = 0; k < this.puffsPer; k++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * w * 0.6;
      const s = w * (0.18 + Math.random() * 0.22) * (1 - r / (w * 1.5));
      puffs.push({ x: Math.cos(a) * r, y: Math.random() * w * 0.18 + s * 0.2, z: Math.sin(a) * r * 0.6, s });
    }
    return { x: 0, y: 0, z: 0, puffs, w, placed: false, shade: 0.85 + Math.random() * 0.15 };
  }

  _place(c, hx, hy, hz, far) {
    const a = Math.random() * Math.PI * 2;
    const r = far ? 150 + Math.random() * 25 : 20 + Math.random() * 150;
    c.x = hx + Math.cos(a) * r; c.z = hz + Math.sin(a) * r;
    c.y = Math.max(hy, 0) + 12 + Math.random() * 22;      // same band the dragon cruises in
    c.placed = true;
  }

  // wind: drift direction (x, z), day 0..1, visible count by quality
  update(dt, hx, hy, hz, windX, windZ, day, visible) {
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const c = this.clouds[i];
      if (!c.placed) this._place(c, hx, hy, hz, false);
      c.x += windX * dt; c.z += windZ * dt;
      if (Math.hypot(c.x - hx, c.z - hz) > 180) this._place(c, hx, hy, hz, true);
      // never directly over the hero: the top-down camera must not end up inside a cloud
      if (i >= visible || Math.hypot(c.x - hx, c.z - hz) < c.w + 10) continue;
      for (const p of c.puffs) {
        this._p.set(c.x + p.x, c.y + p.y, c.z + p.z);
        this._s.set(p.s, p.s * 0.62, p.s);
        this._m.compose(this._p, this._q, this._s);
        this.mesh.setMatrixAt(n, this._m);
        this.mesh.setColorAt(n, this._c.setRGB(c.shade * (0.78 + day * 0.22), c.shade * (0.82 + day * 0.18), c.shade));
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mat.emissive.setRGB(0.36 + day * 0.3, 0.4 + day * 0.3, 0.5 + day * 0.25);   // moonlit by night, bright white by day
  }
}
