// Tiny frame profiler: GPU time per render stage (EXT_disjoint_timer_query_webgl2,
// where the browser exposes it) plus CPU time per stage, smoothed over ~1 s.
export class Profiler {
  constructor(gl) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.on = false;
    this.free = [];
    this.pending = [];
    this.cur = null;
    this.gpu = {};
    this.cpu = {};
    this.cpuStart = {};
  }
  begin(name) {
    if (!this.on) return;
    this.cpuStart[name] = performance.now();
    if (this.ext && !this.cur) {
      const q = this.free.pop() || this.gl.createQuery();
      this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
      this.cur = { name, q };
    } else this.nest = name;
  }
  end(name) {
    if (!this.on) return;
    if (this.nest && (name === undefined || name === this.nest)) { name = this.nest; this.nest = null; } else if (this.cur) {
      name = this.cur.name;
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push(this.cur);
      this.cur = null;
    }
    if (name && this.cpuStart[name] !== undefined) this.add(this.cpu, name, performance.now() - this.cpuStart[name]);
  }
  // CPU-only section (no GPU query)
  time(name, ms) { if (this.on) this.add(this.cpu, name, ms); }
  add(map, name, v) { map[name] = map[name] === undefined ? v : map[name] * 0.95 + v * 0.05; }
  poll() {
    if (!this.ext || !this.pending.length) return;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length) {
      const p = this.pending[0];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      if (!disjoint) this.add(this.gpu, p.name, gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6);
      this.free.push(p.q);
    }
  }
  report() {
    const names = [...new Set([...Object.keys(this.gpu), ...Object.keys(this.cpu)])];
    return names.map((n) => `${n.padEnd(9)} ${this.gpu[n] !== undefined ? this.gpu[n].toFixed(2).padStart(6) + ' GPU' : '      –    '} ${this.cpu[n] !== undefined ? this.cpu[n].toFixed(2).padStart(6) + ' CPU' : ''}`).join('\n')
      + (this.ext ? '' : '\n(GPU-таймеры недоступны в этом браузере)');
  }
}
