// The companion "caster": a tiny hooded mage that floats beside its player.
// Its glow follows its energy; at zero it fades and sinks to the ground.
import * as THREE from 'three';

export class Caster {
  constructor(scene, hue = 0.5) {
    this.color = new THREE.Color().setHSL(hue, 0.85, 0.6);
    const robe = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.35, 0.55), roughness: 0.8, emissive: new THREE.Color().setHSL(hue, 0.6, 0.12) });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 1 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(2.2) });
    const g = this.root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 10), robe);
    body.position.y = 0.0;
    g.add(body);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.24, 10), robe);
    hood.position.y = 0.3; g.add(hood);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), dark);
    face.position.set(0, 0.24, 0.04); g.add(face);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.017, 6, 4), this.glowMat);
      eye.position.set(0.028 * s, 0.25, 0.11); g.add(eye);
      const sleeve = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 6), robe);
      sleeve.position.set(0.14 * s, 0.06, 0.03); sleeve.rotation.z = -0.9 * s; g.add(sleeve);
    }
    const staff = this.staff = new THREE.Group();
    staff.position.set(0.2, 0.05, 0.05);
    staff.add(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.5, 5).translate(0, 0.05, 0), new THREE.MeshStandardMaterial({ color: 0x6b4a30 })));
    const gem = this.gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), this.glowMat);
    gem.position.y = 0.33; staff.add(gem);
    g.add(staff);
    g.scale.setScalar(1.25);
    scene.add(g);
    this.pos = null;
    this.energy = 100;
  }

  // owner position / yaw, energy 0..100
  update(dt, t, ox, oy, oz, yaw, energy) {
    this.energy = energy;
    const alive = energy > 0;
    // float over the right shoulder, a little behind
    const side = 0.95, back = -0.55;
    const tx = ox + Math.cos(yaw) * -side + Math.sin(yaw) * back;
    const tz = oz - Math.sin(yaw) * -side + Math.cos(yaw) * back;
    const ty = alive ? oy + 1.75 + Math.sin(t * 2.1) * 0.12 : oy + 0.25;
    if (!this.pos) this.pos = new THREE.Vector3(tx, ty, tz);
    this.pos.lerp(new THREE.Vector3(tx, ty, tz), Math.min(1, dt * (alive ? 4 : 1.5)));
    this.root.position.copy(this.pos);
    this.root.rotation.set(alive ? Math.sin(t * 1.3) * 0.08 : 1.3, yaw + Math.sin(t * 0.7) * 0.3, 0);
    this.staff.rotation.z = Math.sin(t * 2.4) * 0.2;
    this.gem.rotation.y = t * 2;
    const k = alive ? 0.35 + 0.65 * energy / 100 : 0.05;
    const flick = energy < 25 && alive ? (Math.sin(t * 18) > 0 ? 1 : 0.4) : 1;   // weak caster flickers
    this.glowMat.color.copy(this.color).multiplyScalar(2.4 * k * flick);
  }

  dispose(scene) {
    scene.remove(this.root);
  }
}
