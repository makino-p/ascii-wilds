// Sound: one library (Oculus Audio Pack 01, CC BY 4.0) loudness-matched offline,
// then mixed through a shared bus (same EQ + a short outdoor reverb) so footsteps,
// swings, water and wind sit in one acoustic space.
const BASE = 'audio/';
const LIST = {
  amb_night: 1, amb_day: 1, water_creek: 1, water_lap: 1,
  step_grass: 5, run_grass: 3, step_dirt: 3, step_snow: 3, step_rock: 2, land_grass: 1,
  whoosh_s: 3, whoosh_m: 3, swoosh: 3, impact_metal: 1, impact_thud: 1, gear: 4, cloth: 4,
  orb: 2, blast: 2, hurt: 3,
};

export class Sound {
  constructor() {
    this.ctx = null; this.buf = {}; this.loops = {}; this.muted = false; this.ready = false;
    this.lastVariant = {};
    this.vol = [0.9, 0.85, 1];
  }

  // must be called from a user gesture (click / key)
  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.vol[0];
    // gentle master glue: high-pass rumble, soft compressor
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 35;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    this.master.connect(hp); hp.connect(comp); comp.connect(ctx.destination);
    // shared outdoor reverb for one-shots (synthetic impulse: short, dark tail)
    this.verb = ctx.createConvolver();
    this.verb.buffer = this._impulse(1.6, 3.2);
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.22;
    const verbLp = ctx.createBiquadFilter(); verbLp.type = 'lowpass'; verbLp.frequency.value = 3800;
    this.verbIn.connect(this.verb); this.verb.connect(verbLp); verbLp.connect(this.master);
    // effects bus: same tone shaping for every one-shot
    this.fx = ctx.createGain(); this.fx.gain.value = this.vol[1];
    const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 7000; shelf.gain.value = -3;
    this.fx.connect(shelf); shelf.connect(this.master); shelf.connect(this.verbIn);
    // ambience bus with a night-time low-pass
    this.amb = ctx.createGain(); this.amb.gain.value = this.vol[2];
    this.ambLp = ctx.createBiquadFilter(); this.ambLp.type = 'lowpass'; this.ambLp.frequency.value = 12000;
    this.amb.connect(this.ambLp); this.ambLp.connect(this.master);

    const jobs = [];
    for (const [name, n] of Object.entries(LIST)) {
      for (let i = 1; i <= n; i++) {
        const file = n === 1 ? name : `${name}_${i}`;
        jobs.push(fetch(BASE + file + '.mp3').then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a))
          .then((b) => { (this.buf[name] ||= []).push(b); }).catch(() => {}));
      }
    }
    await Promise.all(jobs);
    for (const name of ['amb_night', 'amb_day', 'water_creek', 'water_lap']) this._loop(name);
    this.ready = true;
  }

  _impulse(sec, decay) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay) * (i < 40 ? i / 40 : 1);
    }
    return b;
  }

  _loop(name) {
    const b = this.buf[name] && this.buf[name][0];
    if (!b) return;
    const src = this.ctx.createBufferSource();
    src.buffer = b; src.loop = true;
    // skip mp3 encoder padding at both ends so the loop is seamless
    src.loopStart = 0.06; src.loopEnd = b.duration - 0.06;
    const g = this.ctx.createGain(); g.gain.value = 0;
    src.connect(g); g.connect(this.amb);
    src.start(0, Math.random() * (b.duration - 1));
    this.loops[name] = g;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.vol[0], this.ctx.currentTime, 0.05);
  }

  // master / effects / ambience volumes from the settings panel
  setVolumes(master, fx, amb) {
    this.vol = [master, fx, amb];
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : master, t, 0.05);
    this.fx.gain.setTargetAtTime(fx, t, 0.05);
    this.amb.gain.setTargetAtTime(amb, t, 0.05);
  }

  // continuous mix: day 0..1, water proximity 0..1, wading 0..1, wind strength 0..1
  update(day, nearWater, wading, wind) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, k = 0.4;
    this.loops.amb_night?.gain.setTargetAtTime((1 - day) * 0.55 * (0.8 + wind * 0.2), t, k);
    this.loops.amb_day?.gain.setTargetAtTime(day * 0.5 + (1 - day) * wind * 0.12, t, k);
    this.loops.water_creek?.gain.setTargetAtTime(nearWater * 0.55, t, k);
    this.loops.water_lap?.gain.setTargetAtTime(Math.max(wading * 0.7, nearWater * 0.25), t, k);
    this.ambLp.frequency.setTargetAtTime(6000 + day * 8000, t, 1);
  }

  play(name, vol = 1, rate = 1, delay = 0) {
    if (!this.ready || this.muted) return;
    const list = this.buf[name];
    if (!list || !list.length) return;
    // never repeat the same variation twice in a row
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.lastVariant[name]) i = (i + 1) % list.length;
    this.lastVariant[name] = i;
    const src = this.ctx.createBufferSource();
    src.buffer = list[i];
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain(); g.gain.value = vol * (0.85 + Math.random() * 0.15);
    src.connect(g); g.connect(this.fx);
    src.start(this.ctx.currentTime + delay);
  }
}
