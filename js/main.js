// ASCII Wilds – thin browser front-end.
// The whole game (world, animation, hero, effects, UI) is Python running in
// Pyodide. This file only: boots Python, forwards input, and blits the two
// character buffers produced by Python with a WebGL2 glyph shader + glow.
'use strict';

const VERSION = '1.0.0';
const PY_FILES = ['__init__.py', 'noise.py', 'world.py', 'text.py', 'sprites.py', 'engine.py'];
const ASP = 1.75;
const QUALITY = [9000, 15000, 22000, 32000];

const $ = (id) => document.getElementById(id);
const statusEl = $('status'), barEl = $('bar').firstElementChild;
const setStatus = (s, p) => { statusEl.textContent = s; if (p != null) barEl.style.width = (p * 100) + '%'; };
const fail = (e) => { console.error(e); $('err').textContent = 'Ошибка: ' + (e && e.message ? e.message : e); };

let py, game, stepFn, ATLAS;
let gl, prog, texFg, texBg, texAtlas, uni = {};
let cols = 0, rows = 0, cellW = 8, cellH = 14, dpr = 1;
let quality = Number(localStorageGet('aw_quality') ?? 2);
let fgProxy = null, bgProxy = null;

function localStorageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

// ------------------------------------------------------------------ boot
async function boot() {
  try {
    setStatus('загрузка Python (Pyodide)…', 0.1);
    py = await loadPyodide();
    setStatus('загрузка numpy…', 0.45);
    await py.loadPackage('numpy');
    setStatus('загрузка движка игры…', 0.7);
    py.FS.mkdirTree('/home/pyodide/game');
    await Promise.all(PY_FILES.map(async (f) => {
      const r = await fetch('game/' + f + '?v=' + VERSION);
      if (!r.ok) throw new Error('не найден game/' + f);
      py.FS.writeFile('/home/pyodide/game/' + f, await r.text());
    }));
    setStatus('генерация мира…', 0.85);
    await document.fonts.load('700 20px "JetBrains Mono"').catch(() => {});
    await new Promise((r) => setTimeout(r, 30));
    py.runPython('import sys\nif "/home/pyodide" not in sys.path: sys.path.insert(0, "/home/pyodide")');
    const engine = py.pyimport('game.engine');
    ATLAS = py.pyimport('game.text').ATLAS;
    const seed = Number(new URLSearchParams(location.search).get('seed')) || 1337;
    game = engine.Game(seed);
    game.touch = isTouch;
    stepFn = game.step;
    initGL();
    onResize();
    setStatus('готово', 1);
    $('loader').style.display = 'none';
    requestAnimationFrame(frame);
  } catch (e) { fail(e); }
}

// ------------------------------------------------------------------ WebGL
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D uFg, uBg, uAtlas;
uniform vec2 uGrid, uCell, uRes;
uniform float uTime;
out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 cf = p / uCell;
  ivec2 c = ivec2(floor(cf));
  vec4 fg = texelFetch(uFg, c, 0);
  vec4 bg = texelFetch(uBg, c, 0);
  int g = int(fg.a * 255.0 + 0.5);
  vec2 l = fract(cf);
  vec2 auv = (vec2(float(g % 16), float(g / 16)) + l) / 16.0;
  float a = texture(uAtlas, auv).a;
  vec3 col = mix(bg.rgb, fg.rgb, a);
  // glow from emissive cells (bilinear taps on the cell textures)
  vec2 uv = cf / uGrid;
  vec2 px = 1.0 / uGrid;
  vec3 glow = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float an = float(i) * 0.7853982 + 0.39;
    vec2 d = vec2(cos(an), sin(an) / ${ASP.toFixed(2)});
    vec2 o1 = uv + d * px * 1.3;
    vec2 o2 = uv + d * px * 3.2;
    vec2 o3 = uv + d * px * 6.0;
    glow += texture(uFg, o1).rgb * texture(uBg, o1).a * 0.55;
    glow += texture(uFg, o2).rgb * texture(uBg, o2).a * 0.30;
    glow += texture(uFg, o3).rgb * texture(uBg, o3).a * 0.15;
  }
  glow += texture(uFg, uv).rgb * texture(uBg, uv).a * 0.8;
  col += glow * 0.16;
  // vignette + faint grain
  vec2 q = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - 0.55 * dot(q, q) * 1.6;
  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.018;
  o = vec4(col, 1.0);
}`;

function initGL() {
  const canvas = $('c');
  gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL2 не поддерживается этим браузером');
  const sh = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  for (const n of ['uFg', 'uBg', 'uAtlas', 'uGrid', 'uCell', 'uRes', 'uTime']) uni[n] = gl.getUniformLocation(prog, n);
  const mk = (filter) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  texFg = mk(gl.LINEAR); texBg = mk(gl.LINEAR); texAtlas = mk(gl.NEAREST);
  gl.uniform1i(uni.uFg, 0); gl.uniform1i(uni.uBg, 1); gl.uniform1i(uni.uAtlas, 2);
}

function buildAtlas(cw, ch) {
  const cv = document.createElement('canvas');
  cv.width = cw * 16; cv.height = ch * 16;
  const x = cv.getContext('2d');
  x.clearRect(0, 0, cv.width, cv.height);
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `700 ${Math.round(ch * 0.8)}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
  for (let i = 0; i < 256; i++) {
    const c = ATLAS[i];
    if (!c || c === ' ') continue;
    const gx = (i % 16) * cw, gy = Math.floor(i / 16) * ch;
    x.save();
    x.beginPath(); x.rect(gx, gy, cw, ch); x.clip();
    const w = x.measureText(c).width;
    const sx = w > cw ? cw / w : 1;                         // squeeze wide glyphs into the cell
    x.translate(gx + cw / 2, gy + ch / 2 + ch * 0.04);
    x.scale(sx, 1);
    x.fillText(c, 0, 0);
    x.restore();
  }
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, texAtlas);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
}

function onResize() {
  if (!game) return;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth, H = window.innerHeight;
  const budget = QUALITY[quality] * (W < 700 ? 0.6 : 1);
  cellW = Math.max(5, Math.min(14, Math.ceil(Math.sqrt(W * H / ASP / budget))));
  cellH = Math.round(cellW * ASP);
  cols = Math.floor(W / cellW);
  rows = Math.floor(H / cellH);
  const cw = Math.max(1, Math.round(cellW * dpr)), ch = Math.max(1, Math.round(cellH * dpr));
  const canvas = $('c');
  canvas.width = cols * cw; canvas.height = rows * ch;
  canvas.style.width = (cols * cw / dpr) + 'px';
  canvas.style.height = (rows * ch / dpr) + 'px';
  game.resize(cols, rows);
  refreshProxies();
  buildAtlas(cw, ch);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.uniform2f(uni.uGrid, cols, rows);
  gl.uniform2f(uni.uCell, cw, ch);
  gl.uniform2f(uni.uRes, canvas.width, canvas.height);
  for (const [unit, t] of [[gl.TEXTURE0, texFg], [gl.TEXTURE1, texBg]]) {
    gl.activeTexture(unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
}

function refreshProxies() {
  if (fgProxy) fgProxy.destroy();
  if (bgProxy) bgProxy.destroy();
  fgProxy = game.out_fg;
  bgProxy = game.out_bg;
}

function upload(unit, tex, proxy) {
  const b = proxy.getBuffer('u8');
  try {
    gl.activeTexture(unit); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, b.data);
  } finally { b.release(); }
}

// ------------------------------------------------------------------ input
const keys = new Set();
let events = [];
const stick = { id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
const KEYEV = {
  Space: 'attack', KeyJ: 'attack', ShiftLeft: 'dash', ShiftRight: 'dash', KeyK: 'dash',
  KeyT: 't', KeyM: 'm', KeyH: 'h', Escape: 'esc', Enter: 'enter', NumpadEnter: 'enter',
  ArrowLeft: 'left', ArrowRight: 'right', KeyA: 'a', KeyD: 'd',
};
addEventListener('keydown', (e) => {
  if (e.code === 'KeyQ' && !e.repeat) {
    quality = (quality + 1) % QUALITY.length; localStorageSet('aw_quality', quality); onResize();
  }
  if (e.code === 'KeyF' && !e.repeat) toggleFullscreen();
  keys.add(e.code);
  if (!e.repeat && KEYEV[e.code]) events.push(KEYEV[e.code]);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('resize', () => { clearTimeout(onResize.t); onResize.t = setTimeout(onResize, 120); });

function toggleFullscreen() {
  const d = document;
  if (!d.fullscreenElement) d.documentElement.requestFullscreen?.().catch(() => {});
  else d.exitFullscreen?.();
}

function cellAt(clientX, clientY) {
  const r = $('c').getBoundingClientRect();
  return [Math.floor((clientX - r.left) / r.width * cols), Math.floor((clientY - r.top) / r.height * rows)];
}

var isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

$('c').addEventListener('pointerdown', (e) => {
  if (!game) return;
  const state = game.state;
  if (state === 'menu') {
    const [x, y] = cellAt(e.clientX, e.clientY);
    events.push(`click:${x}:${y}`);
    return;
  }
  if (e.pointerType === 'mouse') { events.push('attack'); return; }
  // touch: left 60% of the screen = floating joystick
  if (e.clientX < innerWidth * 0.6 && stick.id === null) {
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.dx = stick.dy = 0;
    const s = $('stick'); s.style.display = 'block'; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px';
    s.firstElementChild.style.transform = '';
  }
});
addEventListener('pointermove', (e) => {
  if (e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
  const m = Math.hypot(dx, dy), R = 50;
  if (m > R) { dx *= R / m; dy *= R / m; }
  stick.dx = dx / R; stick.dy = dy / R;
  $('stick').firstElementChild.style.transform = `translate(${dx}px, ${dy}px)`;
});
const endStick = (e) => {
  if (e.pointerId !== stick.id) return;
  stick.id = null; stick.dx = stick.dy = 0; $('stick').style.display = 'none';
};
addEventListener('pointerup', endStick);
addEventListener('pointercancel', endStick);

const btn = (id, ev) => {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); events.push(ev); el.classList.add('down'); });
  el.addEventListener('pointerup', () => el.classList.remove('down'));
  el.addEventListener('pointerleave', () => el.classList.remove('down'));
};
btn('bAtk', 'attack'); btn('bDash', 'dash'); btn('bT', 't'); btn('bM', 'm'); btn('bE', 'esc'); btn('bH', 'h');

function axis() {
  let dx = 0, dy = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
  if (stick.id !== null) { dx += stick.dx; dy += stick.dy; }
  return [dx, dy];
}

// ------------------------------------------------------------------ loop
let last = performance.now(), fpsAcc = 0, fpsN = 0, fpsT = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  try {
    const [dx, dy] = axis();
    const ev = events.join(',');
    events = [];
    stepFn(dt, dx, dy, 0, ev);
    upload(gl.TEXTURE0, texFg, fgProxy);
    upload(gl.TEXTURE1, texBg, bgProxy);
    gl.uniform1f(uni.uTime, now / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    $('touch').classList.toggle('on', game.state === 'play');
  } catch (e) { fail(e); return; }
  fpsAcc += dt; fpsN++;
  if (now - fpsT > 500) {
    $('fps').textContent = isTouch ? `${Math.round(fpsN / fpsAcc)} fps` : `${Math.round(fpsN / fpsAcc)} fps · ${cols}×${rows} · Q качество · F экран`;
    fpsAcc = 0; fpsN = 0; fpsT = now;
  }
  requestAnimationFrame(frame);
}

boot();
