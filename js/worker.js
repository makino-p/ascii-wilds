// Python world + game logic running in a Web Worker (Pyodide + numpy).
/* global importScripts, loadPyodide */
'use strict';

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
const FILES = ['__init__.py', 'noise.py', 'world3d.py', 'combat.py', 'logic.py'];
let py = null, game = null, stepFn = null, workFn = null;

importScripts(PYODIDE + 'pyodide.js');

function f32(proxy) {
  const b = proxy.getBuffer('f32');
  try { return new Float32Array(b.data); } finally { b.release(); proxy.destroy(); }
}
function u8(proxy) {
  const b = proxy.getBuffer('u8');
  try { return new Uint8Array(b.data); } finally { b.release(); proxy.destroy(); }
}

async function init(seed, version) {
  postMessage({ type: 'progress', text: 'загрузка Python (Pyodide)…', p: 0.15 });
  py = await loadPyodide({ indexURL: PYODIDE });
  postMessage({ type: 'progress', text: 'загрузка numpy…', p: 0.45 });
  await py.loadPackage('numpy');
  postMessage({ type: 'progress', text: 'загрузка игровой логики…', p: 0.65 });
  py.FS.mkdirTree('/home/pyodide/game');
  for (const f of FILES) {
    const r = await fetch('../game/' + f + '?v=' + version);
    if (!r.ok) throw new Error('не найден game/' + f);
    py.FS.writeFile('/home/pyodide/game/' + f, await r.text());
  }
  py.runPython('import sys\nif "/home/pyodide" not in sys.path: sys.path.insert(0, "/home/pyodide")');
  const logic = py.pyimport('game.logic');
  game = logic.Game(seed);
  stepFn = game.step;
  workFn = game.work;
  postMessage({ type: 'ready', x: game.x, y: game.y, z: game.z, arsenal: logic.arsenal_info() });
}

function i16(proxy) {
  const b = proxy.getBuffer('i16');
  try { return new Int16Array(b.data); } finally { b.release(); proxy.destroy(); }
}

// ---- geometry is built here, off the main thread, so new chunks never stutter the frame
const CH = 32, N = CH + 1;
function terrainArrays(H, x0, z0) {
  const pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    pos[k * 3] = x0 + i; pos[k * 3 + 1] = H[k]; pos[k * 3 + 2] = z0 + j;
    const hl = H[j * N + Math.max(0, i - 1)], hr = H[j * N + Math.min(N - 1, i + 1)];
    const hd = H[Math.max(0, j - 1) * N + i], hu = H[Math.min(N - 1, j + 1) * N + i];
    const dx = (hr - hl) / ((Math.min(N - 1, i + 1) - Math.max(0, i - 1)) || 1);
    const dz = (hu - hd) / ((Math.min(N - 1, j + 1) - Math.max(0, j - 1)) || 1);
    const l = Math.hypot(dx, 1, dz);
    nor[k * 3] = -dx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -dz / l;
  }
  return [pos, nor];
}
const SIDES = 6;
function branchArrays(B) {
  const n = B.length / 11;
  const pos = new Float32Array(n * SIDES * 6), nor = new Float32Array(n * SIDES * 6), col = new Float32Array(n * SIDES * 6);
  const idx = new Uint32Array(n * SIDES * 6);
  let v = 0, t = 0;
  for (let k = 0; k < n; k++) {
    const o = k * 11;
    const ax = B[o], ay = B[o + 1], az = B[o + 2], bx = B[o + 3], by = B[o + 4], bz = B[o + 5];
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    // u = helper x d, w = d x u
    let hx = 0, hy = 1, hz = 0;
    if (Math.abs(dy) >= 0.9) { hx = 1; hy = 0; }
    let ux = hy * dz - hz * dy, uy = hz * dx - hx * dz, uz = hx * dy - hy * dx;
    const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    const wx = dy * uz - dz * uy, wy = dz * ux - dx * uz, wz = dx * uy - dy * ux;
    const base = v;
    for (let e = 0; e < 2; e++) {
      const cx = e ? bx : ax, cy = e ? by : ay, cz = e ? bz : az, rad = B[o + 6 + e], shade = e ? 1.0 : 0.85;
      for (let i = 0; i < SIDES; i++) {
        const ang = i / SIDES * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        const rx = ux * ca + wx * sa, ry = uy * ca + wy * sa, rz = uz * ca + wz * sa;
        pos[v * 3] = cx + rx * rad; pos[v * 3 + 1] = cy + ry * rad; pos[v * 3 + 2] = cz + rz * rad;
        nor[v * 3] = rx; nor[v * 3 + 1] = ry; nor[v * 3 + 2] = rz;
        const bv = shade * (0.85 + 0.3 * ((i * 7 + k * 3) % 5) / 4);
        col[v * 3] = B[o + 8] * bv; col[v * 3 + 1] = B[o + 9] * bv; col[v * 3 + 2] = B[o + 10] * bv;
        v++;
      }
    }
    for (let i = 0; i < SIDES; i++) {
      const i0 = base + i, i1 = base + (i + 1) % SIDES, j0 = i0 + SIDES, j1 = i1 + SIDES;
      idx[t++] = i0; idx[t++] = i1; idx[t++] = j0; idx[t++] = i1; idx[t++] = j1; idx[t++] = j0;
    }
  }
  return { pos, nor, col, idx };
}

function packChunk(c) {
  const kind = c.get('kind');
  const out = { kind, cx: c.get('cx'), cz: c.get('cz') };
  const tr = [];
  if (kind === 'base') {
    out.height = f32(c.get('height'));
    out.color = f32(c.get('color'));
    out.trees = f32(c.get('trees'));
    out.rocks = f32(c.get('rocks'));
    out.props = f32(c.get('props'));
    out.branches = f32(c.get('branches'));
    out.leafPos = f32(c.get('leaf_pos'));
    out.leafCol = u8(c.get('leaf_col'));
    [out.tPos, out.tNor] = terrainArrays(out.height, out.cx * CH, out.cz * CH);
    out.br = branchArrays(out.branches);
    tr.push(out.height.buffer, out.color.buffer, out.trees.buffer, out.rocks.buffer, out.props.buffer, out.branches.buffer, out.leafPos.buffer, out.leafCol.buffer,
      out.tPos.buffer, out.tNor.buffer, out.br.pos.buffer, out.br.nor.buffer, out.br.col.buffer, out.br.idx.buffer);
  } else {
    out.grassPos = i16(c.get('grass_pos'));
    out.grassCol = u8(c.get('grass_col'));
    out.grassMeta = f32(c.get('grass_meta'));
    tr.push(out.grassPos.buffer, out.grassCol.buffer, out.grassMeta.buffer);
  }
  c.destroy();
  return [out, tr];
}

function collect() {
  const ready = game.take_ready();
  const chunks = [], transfer = [];
  for (let i = 0; i < ready.length; i++) {
    const [o, tr] = packChunk(ready.get(i));
    chunks.push(o); transfer.push(...tr);
  }
  ready.destroy();
  return [chunks, transfer];
}

// keep generating the world between step messages, so streaming speed does
// not depend on the render frame rate (slow GPUs would otherwise starve it)
let pumping = false;
function schedulePump() {
  if (pumping) return;
  pumping = true;
  setTimeout(pump, 0);
}
function pump() {
  pumping = false;
  if (!game) return;
  const t0 = performance.now();
  let left = 0;
  do { left = workFn(1); } while (left > 0 && performance.now() - t0 < 10);
  const [chunks, transfer] = collect();
  if (chunks.length) postMessage({ type: 'chunks', chunks, pending: left }, transfer);
  if (left > 0) schedulePump();
}

onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'init') { await init(m.seed, m.version); return; }
    if (!game) return;
    if (m.type === 'request') {
      for (const [cx, cz, kind] of m.list) game.request(cx, cz, kind);
      schedulePump();
      return;
    }
    if (m.type === 'drop') { for (const [cx, cz] of m.list) game.drop(cx, cz); return; }
    if (m.type === 'step') {
      const r = stepFn(m.dt, m.mx, m.mz, m.events, m.held || 0, m.others || []);
      const st = r.get(0).toJs();
      const cues = r.get(1);
      const balls = r.get(2).toJs();
      r.destroy();
      const t0 = performance.now();
      let left = 0;
      do { left = workFn(1); } while (left > 0 && performance.now() - t0 < 4);
      const [chunks, transfer] = collect();
      schedulePump();
      postMessage({ type: 'state', id: m.id, state: st, cues, balls, chunks, pending: left }, transfer);
      return;
    }
    if (m.type === 'minimap') {
      const img = u8(game.minimap(m.size, m.scale));
      postMessage({ type: 'minimap', img, size: m.size }, [img.buffer]);
    }
  } catch (e) {
    // a failed game step must not freeze the game: report it and let the next step run
    if (m.type === 'step') postMessage({ type: 'stepError', id: m.id, message: String(e && e.message || e).slice(-600) });
    else postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};
