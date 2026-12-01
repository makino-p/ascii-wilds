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
  postMessage({ type: 'ready', x: game.x, y: game.y, z: game.z });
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
    tr.push(out.height.buffer, out.color.buffer, out.trees.buffer, out.rocks.buffer, out.props.buffer, out.branches.buffer, out.leafPos.buffer, out.leafCol.buffer);
  } else {
    out.grassPos = f32(c.get('grass_pos'));
    out.grassCol = u8(c.get('grass_col'));
    tr.push(out.grassPos.buffer, out.grassCol.buffer);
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
    postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};
