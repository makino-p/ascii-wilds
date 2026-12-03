// Offline story: "Путь Света".
//
// Structure inspired by the journey games of the "Sky" kind (an original story, no characters or
// places borrowed): a world that lost its light, a lone traveller waking at a fire, realms passed
// one after another, echoes of ancestors whose memory is followed along a trail of lights, winged
// lights that let the traveller glide and beat the cape in the air, shrines relit, a trial against
// a shadow, meditation circles, and a final climb to the summit where the gathered light is given
// back to the sky – after which the traveller is reborn and the road can be walked again.
//
// Every target is placed around the player's first campfire, on dry land, using the real terrain.
import * as THREE from 'three';

const _f = new THREE.Vector3();

const CHAPTERS = [
  {
    title: 'Пробуждение', sub: 'Глава I',
    intro: ['Мир потерял свет. Звёзды погасли одна за другой, и предки уснули в тишине.', 'Ты очнулся у маленького костра. Его пламя — всё, что осталось.'],
    steps: [
      { type: 'sit', text: 'Сядьте у своего костра (C / ⤓) и прислушайтесь' , say: ['Огонь шепчет: «Найди тех, кто помнит».'] },
      { type: 'crystals', n: 3, text: 'Соберите кристаллы света для костра', say: ['Пламя окрепло. Вдали что-то откликнулось.'] },
      { type: 'shrine', dist: [32, 48], text: 'Дойдите до древнего святилища и зажгите его', say: ['Камень помнит руки, что его ставили. Путь открыт.'] },
    ],
  },
  {
    title: 'Луг Эха', sub: 'Глава II',
    intro: ['На лугах застыли эхо предков — тени тех, кто жил здесь до темноты.', 'Подойди к эху и пройди путём его памяти.'],
    steps: [
      { type: 'echo', dist: [55, 75], lights: 4, text: 'Найдите эхо предка и пройдите по огням его памяти',
        memory: ['«Мы несли свет на вершину каждую весну…»', '«…и небо отвечало нам звёздами»'], say: ['Эхо улыбнулось и растаяло. В ладони остался тёплый крылатый свет.'], wings: 1 },
      { type: 'echo', dist: [75, 100], lights: 5, text: 'Найдите второе эхо',
        memory: ['«Дракон был нашим другом, пока не ослеп во тьме…»', '«…верни ему свет, и он вспомнит»'], say: ['Ещё один крылатый свет. Держите прыжок в воздухе — плащ понесёт вас.'], wings: 1 },
    ],
  },
  {
    title: 'Крылатый свет', sub: 'Глава III',
    intro: ['Крылатые огни рассыпаны по холмам. Каждый делает плащ сильнее.', 'Прыжок в воздухе — взмах плаща. Удерживайте прыжок, чтобы парить.'],
    steps: [
      { type: 'wings', n: 4, dist: [35, 110], text: 'Соберите крылатые огни', say: ['Плащ стал лёгким, как ветер. Теперь можно лететь дальше.'] },
    ],
  },
  {
    title: 'Огни Предков', sub: 'Глава IV',
    intro: ['Когда-то святилища горели цепью от реки до гор.', 'Зажгите их снова, чтобы предки нашли дорогу домой.'],
    steps: [
      { type: 'shrines', n: 3, dist: [80, 125], text: 'Зажгите святилища предков', say: ['Цепь огней снова горит. Но в небе зашевелилась тень.'] },
    ],
  },
  {
    title: 'Тень Дракона', sub: 'Глава V',
    intro: ['Ослепший дракон кружит над землёй и выдыхает сгустки света.', 'Отбейте их оружием — свет вернётся к нему, и он вспомнит себя.'],
    steps: [
      { type: 'dragon', text: 'Отбейте сгустки света, пока дракон не отступит', say: ['Дракон замер, посмотрел на вас — и поднялся к облакам. Он вспомнил.'] },
    ],
  },
  {
    title: 'Хранилище Памяти', sub: 'Глава VI',
    intro: ['Каменные круги хранят то, что нельзя сказать словами.', 'Сядьте в круге и подождите, пока память не наполнит его.'],
    steps: [
      { type: 'meditate', n: 2, dist: [60, 110], text: 'Помедитируйте в каменных кругах (сядьте внутри)', say: ['Вы помните всё: и свет, и тьму, и дорогу. Осталась только вершина.'] },
    ],
  },
  {
    title: 'Вершина', sub: 'Глава VII',
    intro: ['Последний путь — наверх, туда, где земля касается неба.', 'Отдайте небу собранный свет.'],
    steps: [
      { type: 'peak', text: 'Поднимитесь на самую высокую вершину поблизости', say: [] },
      { type: 'offer', text: 'Сядьте на вершине и отдайте свет небу', say: ['Свет ушёл вверх, и звёзды загорелись снова — одна, другая, тысячи.', 'Вы стали лёгким, как в самом начале. Путь можно пройти заново.'] },
    ],
  },
];

const KEY = 'aw3_story';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } };
const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } };
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const $ = (id) => document.getElementById(id);

export class Story {
  // api: { scene, camera, heightAt, peak(cx, cz, r), state(), push(ev), toast, sound, emit, burst, fx(material), echo(kind) -> rig, animate(rig, s, t), dragonMode() }
  constructor(api) {
    this.api = api;
    this.s = load() || { ch: 0, step: 0, n: 0, wings: 0, reborn: 0, home: null };
    this.enabled = false;
    this.objs = [];           // live world objects of the current step
    this.target = null;       // where the pointer points
    this.sayQ = []; this.sayT = 0;
    this.titleT = 0;
    this.sitT = 0;
    this.built = false;
    this._mats();
  }

  _mats() {
    const fx = this.api.fx;
    this.beamMat = fx(new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(1.0, 0.85, 0.45) }, uT: { value: 0 } },
      vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uCol; uniform float uT; varying float vY; void main(){ float k = smoothstep(1.5, 8.0, vY) * (1.0 - smoothstep(10.0, 70.0, vY)) * (0.32 + 0.12 * sin(uT * 2.0 - vY * 0.3)); gl_FragColor = vec4(uCol * k, 1.0); }',
    }));
    this.echoMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 1.15, 1.7) });
    this.goldMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 0.9) });
    this.dimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.45, 0.35) });
    this.stoneMat = new THREE.MeshStandardMaterial({ color: 0x9a978e, roughness: 0.95, flatShading: true });
    this.flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.5, 0.5) });
    this.wingMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.6) });
    this.ringMat = fx(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.9, 1.3) }));
    this.beamGeo = new THREE.CylinderGeometry(0.035, 0.09, 70, 6, 1, true).translate(0, 35, 0);
    this.orbGeo = new THREE.IcosahedronGeometry(0.16, 1);
    this.starGeo = new THREE.OctahedronGeometry(0.28, 0);
    // guiding chevrons that slide along the ground from the hero toward the goal
    const sh = new THREE.Shape();
    sh.moveTo(-0.55, -0.15); sh.lineTo(0, 0.35); sh.lineTo(0.55, -0.15); sh.lineTo(0.55, -0.42); sh.lineTo(0, 0.06); sh.lineTo(-0.55, -0.42); sh.lineTo(-0.55, -0.15);
    const geo = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2);     // flat, pointing to -z … turned below
    geo.rotateY(Math.PI);                                               // … so +z is "forward"
    this.guide = [];
    for (let i = 0; i < 6; i++) {
      const m = this.api.fx(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.45, 0.55), opacity: 0, side: THREE.DoubleSide, depthTest: false }));
      const c = new THREE.Mesh(geo, m);
      c.layers.set(1); c.visible = false; c.frustumCulled = false; c.renderOrder = 5;     // drawn over the grass
      this.api.scene.add(c);
      this.guide.push(c);
    }
  }

  // chevrons on the ground: fade in near the hero, out toward the far end, sliding forward
  _guide(st, tg, d) {
    const show = this.enabled && tg && d > 4.5 && !st.sit;
    const t = performance.now() / 1000, gap = 1.7, n = this.guide.length;
    const dx = (tg ? tg.x - st.x : 0) / (d || 1), dz = (tg ? tg.z - st.z : 0) / (d || 1);
    const yaw = Math.atan2(dx, dz), shift = (t * 1.6) % gap;
    for (let i = 0; i < n; i++) {
      const c = this.guide[i];
      c.visible = !!show;
      if (!show) continue;
      const r = 1.6 + i * gap + shift;
      const lim = Math.min(d - 1.5, 1.6 + n * gap);
      const x = st.x + dx * r, z = st.z + dz * r;
      const y = Math.max(this.api.heightAt(x, z) ?? st.y, -0.3);
      c.position.set(x, y + 0.3, z);
      c.rotation.set(0, yaw, 0);
      const k = Math.min(1, (r - 1.6) / 1.2) * Math.max(0, Math.min(1, (lim - r) / 2.5));
      c.material.opacity = 0.75 * k;
      c.scale.setScalar(0.62 + 0.18 * Math.sin(t * 5 - i));
    }
  }

  get chapter() { return CHAPTERS[Math.min(this.s.ch, CHAPTERS.length - 1)]; }
  get step() { return this.chapter.steps[this.s.step]; }
  get wings() { return this.s.wings; }
  get finished() { return this.s.ch >= CHAPTERS.length; }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    $('quest').classList.toggle('on', on);
    if (!on) { this._clear(); $('qArrow').style.display = 'none'; $('say').classList.remove('on'); for (const c of this.guide) c.visible = false; return; }
    this.api.push('wings:' + this.s.wings);
    this.built = false;
    if (this.s.ch === 0 && this.s.step === 0 && !this.s.started) { this.s.started = true; save(this.s); this._chapterCard(); }
  }

  reset() {
    this._clear();
    this.s = { ch: 0, step: 0, n: 0, wings: 0, reborn: this.s.reborn || 0, home: null };
    save(this.s);
    this.api.push('wings:0');
    this.built = false;
    if (this.enabled) { this.s.started = true; this._chapterCard(); }
  }

  label() {
    if (this.finished) return 'пройден' + (this.s.reborn ? ` · перерождений: ${this.s.reborn}` : '');
    return `${this.chapter.sub}. ${this.chapter.title}`;
  }

  // circles where the grass must stay away (shrines, meditation circles)
  clearings() { return this.enabled ? this.objs.filter((o) => o.clear).map((o) => o.pos) : []; }

  // ------------------------------------------------------------------ text
  _chapterCard() {
    const c = this.chapter;
    const el = $('chapter');
    el.querySelector('small').textContent = c.sub;
    el.querySelector('b').textContent = c.title;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    this.titleT = 4.5;
    this.say(c.intro, 1.8);
    this.api.sound.play('orb', 0.5, 0.5);
  }
  say(lines, delay = 0) { for (const l of lines) this.sayQ.push({ text: l, delay }); }
  _updateSay(dt) {
    const el = $('say');
    if (this.sayT > 0) { this.sayT -= dt; if (this.sayT <= 0) el.classList.remove('on'); return; }
    if (!this.sayQ.length) return;
    const q = this.sayQ[0];
    if (q.delay > 0) { q.delay -= dt; return; }
    this.sayQ.shift();
    el.textContent = q.text;
    el.classList.add('on');
    this.sayT = 2.2 + q.text.length * 0.055;
  }

  // ------------------------------------------------------------------ placement
  _home() {
    if (!this.s.home) {
      const st = this.api.state();
      this.s.home = st.fireY > -900 ? [st.fireX, st.fireZ] : [st.x, st.z];
      save(this.s);
    }
    return this.s.home;
  }
  // a spot on dry, not too steep land at the given angle/distance from home (refined once loaded)
  _spot(a, d) {
    const [hx, hz] = this._home();
    return { x: hx + Math.cos(a) * d, z: hz + Math.sin(a) * d, a, d, y: null, tries: 0 };
  }
  _resolve(p) {
    if (p.y !== null) return true;
    const h = this.api.heightAt(p.x, p.z);
    if (h === null) return false;
    const e = 1.2, slope = Math.max(Math.abs((this.api.heightAt(p.x + e, p.z) ?? h) - h), Math.abs((this.api.heightAt(p.x, p.z + e) ?? h) - h));
    if ((h < 0.45 || slope > 0.9) && p.tries < 60) {
      // in water or on a cliff: walk around the circle / outward until it is dry and gentle
      p.tries++;
      p.a += 0.17; p.d += (p.tries % 3 === 0 ? 3 : 0);
      const [hx, hz] = this._home();
      p.x = hx + Math.cos(p.a) * p.d; p.z = hz + Math.sin(p.a) * p.d;
      return false;
    }
    p.y = h;
    return true;
  }

  _clear() {
    for (const o of this.objs) { this.api.scene.remove(o.root); if (o.beam) this.api.scene.remove(o.beam); }
    this.objs = [];
    this.target = null;
  }

  _beam(o) {
    const b = new THREE.Mesh(this.beamGeo, this.beamMat);
    b.layers.set(1);
    b.frustumCulled = false;
    this.api.scene.add(b);
    o.beam = b;
  }

  _build() {
    this._clear();
    this.built = true;
    if (this.finished) return;
    const st = this.step, R = rng(1000 + this.s.ch * 97 + this.s.step * 13 + (this.s.reborn || 0) * 7);
    const ang = () => R() * Math.PI * 2;
    const dist = (r) => r[0] + R() * (r[1] - r[0]);
    const add = (o) => { o.pos = o.pos || this._spot(ang(), dist(st.dist || [40, 60])); this.objs.push(o); this.api.scene.add(o.root); return o; };
    if (st.type === 'shrine' || st.type === 'shrines') {
      const n = st.n || 1, a0 = ang();
      for (let i = 0; i < n; i++) {
        const o = add({ kind: 'shrine', root: this._shrine(), lit: false, pos: this._spot(a0 + i * Math.PI * 2 / n + (R() - 0.5) * 0.6, dist(st.dist)), clear: true });
        o.pos.r0 = 1.3; this._beam(o);
      }
    } else if (st.type === 'echo') {
      const o = add({ kind: 'echo', root: new THREE.Group(), phase: 'wait', got: 0, pos: this._spot(ang(), dist(st.dist)) });
      o.rig = this.api.echo(this.s.step);
      o.rig.root.traverse((m) => { if (m.isMesh) m.material = this.echoMat; });
      o.root.add(o.rig.root);
      this._beam(o);
    } else if (st.type === 'wings') {
      const a0 = ang();
      for (let i = 0; i < st.n; i++) {
        const p = this._spot(a0 + i * 1.7 + R() * 0.8, dist(st.dist));
        const m = new THREE.Mesh(this.starGeo, this.wingMat);
        const g = new THREE.Group(); g.add(m);
        const o = add({ kind: 'wing', root: g, star: m, pos: p, seek: true });
        this._beam(o);
      }
    } else if (st.type === 'meditate') {
      const a0 = ang();
      for (let i = 0; i < st.n; i++) {
        const o = add({ kind: 'circle', root: this._circle(), pos: this._spot(a0 + i * Math.PI + (R() - 0.5), dist(st.dist)), fill: 0, done: false, clear: true });
        o.pos.r0 = 2.4; this._beam(o);
      }
    } else if (st.type === 'peak' || st.type === 'offer') {
      const pk = this.s.peak;
      const o = add({ kind: 'peak', root: new THREE.Group(), pos: pk ? { x: pk[0], z: pk[1], y: null, tries: 99 } : this._spot(0, 0) });
      if (!pk) o.findPeak = true;
      this._beam(o);
    }
  }

  _shrine() {
    const g = new THREE.Group();
    const parts = [
      new THREE.CylinderGeometry(0.55, 0.65, 0.25, 8).translate(0, 0.12, 0),
      new THREE.CylinderGeometry(0.18, 0.22, 1.1, 8).translate(0, 0.8, 0),
      new THREE.CylinderGeometry(0.45, 0.3, 0.2, 8).translate(0, 1.45, 0),
    ];
    for (const geo of parts) g.add(new THREE.Mesh(geo, this.stoneMat));
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 7).translate(0, 1.82, 0), this.dimMat);
    g.add(f);
    g.userData.flame = f;
    return g;
  }
  _circle() {
    const g = new THREE.Group();
    const geo = new THREE.IcosahedronGeometry(0.32, 0);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2;
      const m = new THREE.Mesh(geo, this.stoneMat);
      m.position.set(Math.cos(a) * 2.2, 0.15, Math.sin(a) * 2.2);
      m.scale.set(1, 1.4 + (i % 3) * 0.4, 1);
      g.add(m);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.0, 48, 1, 0, 0.001).rotateX(-Math.PI / 2), this.ringMat);
    ring.position.y = 0.08; ring.layers.set(1);
    g.add(ring);
    g.userData.ring = ring;
    return g;
  }

  // ------------------------------------------------------------------ events from the game
  onCue(name) {
    if (!this.enabled || this.finished) return;
    const st = this.step;
    if (name === 'crystal' && st.type === 'crystals') { this.s.n++; save(this.s); if (this.s.n >= st.n) this._next(); else this.api.toast(`Кристаллы: ${this.s.n} / ${st.n}`); }
    if (name === 'retreat' && st.type === 'dragon') this._next();
  }

  _next() {
    const st = this.step;
    if (st.say && st.say.length) this.say(st.say);
    if (st.wings) this._addWings(st.wings);
    this.s.step++; this.s.n = 0;
    if (this.s.step >= this.chapter.steps.length) {
      this.s.ch++; this.s.step = 0;
      if (this.s.ch >= CHAPTERS.length) { this._ending(); return; }
      save(this.s);
      this._clear();
      setTimeout(() => { if (this.enabled) { this._chapterCard(); this.built = false; } }, 5500);
      this.built = true;     // nothing to show until the next chapter card
      return;
    }
    save(this.s);
    this.built = false;
    this.api.sound.play('orb', 0.5, 1.2);
  }

  _addWings(n) {
    this.s.wings += n; save(this.s);
    this.api.push('wings:' + this.s.wings);
    this.api.toast(`Крылатый свет: ${this.s.wings}` + (this.s.wings === 1 ? ' — удерживайте прыжок в воздухе, чтобы парить' : ''));
  }

  _ending() {
    const st = this.api.state();
    for (let i = 0; i < 6; i++) setTimeout(() => this.api.burst(st.x, st.y + 2 + i, st.z, 60, 2.4, 2.0, 1.2, 9, 0.07), i * 350);
    this.api.sound.play('orb', 0.7, 0.4);
    this.s.reborn = (this.s.reborn || 0) + 1;
    this.s.wings = 0;           // the light was given away: reborn light as a feather
    this.api.push('wings:0');
    save(this.s);
    this._clear();
    const el = $('chapter');
    el.querySelector('small').textContent = 'Конец пути';
    el.querySelector('b').textContent = 'Свет возвращён небу';
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    this.api.onEnding?.();
  }

  // ------------------------------------------------------------------ per frame
  update(dt, t) {
    this._updateSay(dt);
    this.titleT = Math.max(0, this.titleT - dt);
    if (!this.enabled) return;
    if (!this.built) this._build();
    const st = this.api.state();
    const step = this.finished ? null : this.step;
    this.beamMat.uniforms.uT.value = t;
    let target = null, best = 1e9;
    for (const o of this.objs) {
      if (o.findPeak) {
        const pk = this.api.peak(this._home()[0], this._home()[1], 150);
        if (pk) { o.pos = { x: pk[0], z: pk[1], y: pk[2], tries: 99 }; this.s.peak = [pk[0], pk[2]]; save(this.s); o.findPeak = false; }
        continue;
      }
      if (!this._resolve(o.pos)) { if (o.beam) o.beam.position.set(o.pos.x, (st.y || 0) - 5, o.pos.z); o.root.visible = false; target = target || o.pos; continue; }
      const p = o.pos;
      o.root.visible = true;
      o.root.position.set(p.x, p.y, p.z);
      if (o.beam) o.beam.position.set(p.x, p.y, p.z);
      const d = Math.hypot(st.x - p.x, st.z - p.z), dy = Math.abs(st.y - p.y);
      const active = this._tick(o, dt, t, d, dy, st, step);
      if (active && d < best) { best = d; target = o.focus || p; }
      if (o.beam) o.beam.visible = active && !o.focus && d > 7;     // a far beacon, not in your face
    }
    // step types without world objects
    if (step && step.type === 'sit') {
      target = st.fireY > -900 ? { x: st.fireX, y: st.fireY, z: st.fireZ } : null;
      const near = target && Math.hypot(st.x - st.fireX, st.z - st.fireZ) < 4.5;
      if (st.sit && near) { this.sitT += dt; if (this.sitT > 2.5) { this.sitT = 0; this._next(); } } else this.sitT = 0;
    }
    if (step && step.type === 'dragon' && this.api.dragonMode() < 0.5 && !this._summoned) { this._summoned = true; this.api.push('dragon'); }
    if (step && step.type !== 'dragon') this._summoned = false;
    this.target = target;
    this._hud(st);
  }

  // returns whether the object is still a goal
  _tick(o, dt, t, d, dy, st, step) {
    const A = this.api;
    if (o.kind === 'shrine') {
      const f = o.root.userData.flame;
      if (o.lit) { f.scale.set(1 + Math.sin(t * 11) * 0.12, 1 + Math.sin(t * 7.3) * 0.2, 1); if (Math.random() < dt * 8) A.emit(o.pos.x, o.pos.y + 2.0, o.pos.z, (Math.random() - 0.5) * 0.4, 1 + Math.random(), (Math.random() - 0.5) * 0.4, 0.9, 2.2, 1.2, 0.4, 0.04, -0.5, 0.97); return false; }
      if (d < 2.0 && dy < 2.5) {
        o.lit = true; f.material = this.flameMat;
        A.burst(o.pos.x, o.pos.y + 1.8, o.pos.z, 40, 2.6, 1.6, 0.6, 5, 0.05); A.sound.play('orb', 0.6, 0.9);
        const left = this.objs.filter((x) => x.kind === 'shrine' && !x.lit).length;
        if (!left) this._next(); else A.toast(`Святилища: ${this.objs.length - left} / ${this.objs.length}`);
        return false;
      }
      return true;
    }
    if (o.kind === 'echo') {
      const R = o.rig;
      if (o.phase === 'gone') return false;
      if (o.phase === 'free') {
        o.fade += dt;
        R.root.position.y = o.fade * 2.5; R.root.scale.setScalar(Math.max(0.01, 1 - o.fade / 1.6));
        if (o.fade > 1.6) { o.phase = 'gone'; o.root.visible = false; this._next(); }
        return false;
      }
      A.animate(R, { speed: 0, walk: 0, attackT: -1, attackDur: 0.4, attackDir: 1, dash: 0, sit: o.phase === 'wait', air: false, landT: 9 }, t);
      R.root.position.y = 0.05 + Math.sin(t * 1.3) * 0.05;
      if (Math.random() < dt * 6) A.emit(o.pos.x + (Math.random() - 0.5), o.pos.y + 0.3 + Math.random() * 1.5, o.pos.z + (Math.random() - 0.5), 0, 0.4, 0, 1.2, 0.5, 1.2, 1.8, 0.03, -0.2, 0.98);
      if (o.phase === 'wait') {
        if (d < 2.6 && dy < 2.5) {
          o.phase = 'trail'; o.got = 0;
          this.say([this.step.memory[0]]);
          this._memoryLight(o);
        }
        return true;
      }
      if (o.phase === 'trail') {
        const m = o.light;
        m.position.y = m.userData.y + 1.0 + Math.sin(t * 2.5) * 0.2;
        m.rotation.y += dt * 2;
        if (Math.random() < dt * 10) A.emit(m.position.x, m.position.y, m.position.z, (Math.random() - 0.5) * 0.5, 0.3, (Math.random() - 0.5) * 0.5, 0.6, 2.2, 1.7, 0.7, 0.035, 0, 0.95);
        if (Math.hypot(st.x - m.position.x, st.z - m.position.z) < 1.6 && Math.abs(st.y + 1 - m.position.y) < 2.6) {
          A.burst(m.position.x, m.position.y, m.position.z, 24, 2.4, 1.9, 0.8, 4, 0.04);
          A.sound.play('orb', 0.45, 1.3 + o.got * 0.12);
          o.got++;
          if (o.got >= this.step.lights) {
            A.scene.remove(m); o.light = null; o.focus = null;
            this.say([this.step.memory[1]]);
            o.phase = 'free'; o.fade = 0;
            A.burst(o.pos.x, o.pos.y + 1, o.pos.z, 70, 0.6, 1.4, 2.2, 6, 0.05);
          } else this._memoryLight(o);
        }
        return true;
      }
    }
    if (o.kind === 'wing') {
      if (o.taken) return false;
      o.star.rotation.y += dt * 1.6; o.star.rotation.x = Math.sin(t * 0.9) * 0.4;
      o.star.position.y = 1.4 + Math.sin(t * 2 + o.pos.x) * 0.25;
      if (Math.random() < dt * 5) A.emit(o.pos.x, o.pos.y + 1.4, o.pos.z, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.4, 0.7, 1.8, 1.8, 2.4, 0.03, 0, 0.9);
      if (d < 1.7 && st.y + 1.6 > o.pos.y + 0.3 && st.y < o.pos.y + 3.2) {
        o.taken = true; o.root.visible = false;
        A.burst(o.pos.x, o.pos.y + 1.4, o.pos.z, 60, 2.0, 2.0, 2.6, 6, 0.05);
        A.sound.play('orb', 0.6, 1.6);
        this._addWings(1);
        const left = this.objs.filter((x) => x.kind === 'wing' && !x.taken).length;
        if (!left) this._next();
        return false;
      }
      return true;
    }
    if (o.kind === 'circle') {
      const ring = o.root.userData.ring;
      if (o.done) { ring.material = this.ringMat; return false; }
      const inside = d < 2.0 && dy < 1.5;
      if (inside && st.sit) {
        o.fill = Math.min(1, o.fill + dt / 4.5);
        if (Math.random() < dt * 14) { const a = Math.random() * 6.28; A.emit(o.pos.x + Math.cos(a) * 1.95, o.pos.y + 0.1, o.pos.z + Math.sin(a) * 1.95, 0, 0.8, 0, 1.4, 0.6, 1.0, 1.6, 0.035, -0.3, 0.98); }
      } else o.fill = Math.max(0, o.fill - dt / 6);
      ring.geometry.dispose();
      ring.geometry = new THREE.RingGeometry(1.9, 2.0, 48, 1, 0, Math.max(0.001, o.fill * Math.PI * 2)).rotateX(-Math.PI / 2);
      if (o.fill >= 1) {
        o.done = true;
        A.burst(o.pos.x, o.pos.y + 1, o.pos.z, 60, 0.7, 1.1, 1.8, 5, 0.05); A.sound.play('orb', 0.5, 0.8);
        const left = this.objs.filter((x) => x.kind === 'circle' && !x.done).length;
        if (!left) this._next(); else A.toast(`Круги памяти: ${this.objs.length - left} / ${this.objs.length}`);
        return false;
      }
      if (inside && !st.sit && !o.hinted) { o.hinted = true; A.toast('Сядьте внутри круга (C / ⤓)'); }
      return true;
    }
    if (o.kind === 'peak') {
      const step2 = this.step;
      if (step2.type === 'peak') { if (d < 5 && st.y > o.pos.y - 3) this._next(); return true; }
      if (step2.type === 'offer') {
        if (d < 7 && st.sit) {
          this.sitT += dt;
          if (Math.random() < dt * 30) A.emit(st.x, st.y + 1, st.z, (Math.random() - 0.5) * 1.5, 3 + Math.random() * 4, (Math.random() - 0.5) * 1.5, 2, 2.4, 2.0, 1.2, 0.05, -1, 0.99);
          if (this.sitT > 3.5) { this.sitT = 0; this._next(); }
        } else this.sitT = 0;
        return true;
      }
    }
    return false;
  }

  _memoryLight(o) {
    const A = this.api;
    if (!o.light) { o.light = new THREE.Mesh(this.orbGeo, this.goldMat); A.scene.add(o.light); }
    // the next memory light a few steps further on, winding around the echo
    for (let k = 0; k < 20; k++) {
      const a = (o.got + 1) * 1.3 + (o.pos.a || 0) + k * 0.4, r = 6 + o.got * 3.5 + k * 0.5;
      const x = o.pos.x + Math.cos(a) * r, z = o.pos.z + Math.sin(a) * r;
      const h = A.heightAt(x, z);
      if (h === null || h < 0.4) continue;
      o.light.position.set(x, h + 1, z); o.light.userData.y = h;
      o.focus = { x, y: h, z };
      return;
    }
    o.light.position.set(o.pos.x + 4, o.pos.y + 1, o.pos.z); o.light.userData.y = o.pos.y;
    o.focus = { x: o.pos.x + 4, y: o.pos.y, z: o.pos.z };
  }

  _hud(st) {
    const step = this.finished ? null : this.step;
    $('qTitle').textContent = this.finished ? 'Путь пройден' : `${this.chapter.sub} · ${this.chapter.title}`;
    let prog = '';
    if (step) {
      if (step.type === 'crystals') prog = `${this.s.n} / ${step.n}`;
      if (step.type === 'shrines') prog = `${this.objs.filter((o) => o.lit).length} / ${step.n}`;
      if (step.type === 'wings') prog = `${this.objs.filter((o) => o.taken).length} / ${step.n}`;
      if (step.type === 'meditate') prog = `${this.objs.filter((o) => o.done).length} / ${step.n}`;
      if (step.type === 'echo') { const e = this.objs[0]; if (e && e.phase === 'trail') prog = `огни памяти ${e.got} / ${step.lights}`; }
    }
    $('qText').textContent = step ? step.text : 'Свободное странствие. «Сюжет заново» — в меню.';
    $('qProg').textContent = prog + (this.s.wings ? `   ✦ ${this.s.wings}` : '');
    // pointer to the current goal
    const ar = $('qArrow');
    const tg = this.target;
    const dir = $('qDir');
    const dd = tg ? Math.hypot(st.x - tg.x, st.z - tg.z) : 0;
    this._guide(st, this.titleT > 0 ? null : tg, dd);
    if (!tg || this.titleT > 0) { ar.style.display = 'none'; dir.classList.add('off'); return; }
    const cam = this.api.camera;
    // compass arrow under the hint: where the goal is relative to the view direction
    cam.getWorldDirection(_f);
    const fl = Math.hypot(_f.x, _f.z) || 1, fx = _f.x / fl, fz = _f.z / fl;
    const gx = tg.x - st.x, gz = tg.z - st.z;
    const ang = Math.atan2(gx * -fz + gz * fx, gx * fx + gz * fz);
    dir.classList.toggle('off', dd < 3);
    dir.style.transform = `rotate(${ang}rad)`;
    const v = new THREE.Vector3(tg.x, (tg.y ?? st.y) + 2.2, tg.z).project(cam);
    const behind = v.z > 1;
    let x = v.x, y = v.y;
    if (behind) { x = -x; y = -y; }
    const W = innerWidth, H = innerHeight;
    const onScreen = !behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.88;
    const d = Math.hypot(st.x - tg.x, st.z - tg.z);
    ar.style.display = 'block';
    ar.querySelector('small').textContent = Math.round(d) + ' м';
    const icon = ar.querySelector('b');
    if (onScreen) {
      icon.textContent = '◆'; icon.style.transform = '';
      ar.style.left = ((x * 0.5 + 0.5) * W) + 'px'; ar.style.top = Math.max(120, (-y * 0.5 + 0.5) * H) + 'px';
    } else {
      const m = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.82) || 1;
      x /= m; y /= m;
      ar.style.left = ((x * 0.5 + 0.5) * W) + 'px'; ar.style.top = Math.max(130, (-y * 0.5 + 0.5) * H) + 'px';
      icon.textContent = '➤'; icon.style.transform = `rotate(${Math.atan2(-y, x)}rad)`;
    }
  }
}
