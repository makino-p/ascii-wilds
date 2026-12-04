// ASCII Wilds – 3D renderer, world streaming, effects, input, UI.
// World generation + hero logic run in Python (Pyodide) inside js/worker.js.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FinalPass } from './post.js?v=320';
import { Profiler } from './profiler.js?v=320';
import { Story } from './story.js?v=320';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AsciiPass, makeAtlas } from './ascii.js?v=320';
import { Sound } from './audio.js?v=320';
import { Dragon } from './dragon.js?v=320';
import { Clouds } from './clouds.js?v=320';
import { Net } from './net.js?v=320';
import { Campfire } from './campfire.js?v=320';
import { buildHero, HERO_LIST, animate, equip, WEAPONS, ARSENAL, CATS, HOME, setHeroEnv } from './heroes.js?v=320';
import { Save } from './save.js?v=320';

const VERSION = '3.2.0';
const CHUNK = 32;
let BASE_R = 4;              // chunks of terrain/trees around the hero (by quality)
const GRASS_DIST = 46;       // metres: grass chunks closer than this
const MOON = new THREE.Vector3(-0.45, 0.80, -0.40).normalize();
const SUN = new THREE.Vector3(0.55, 0.62, -0.35).normalize();
const CEL = MOON.clone();          // current celestial light direction (sun by day, moon by night)
const sound = new Sound();
window.AW = { sound };
// quality presets – 'low' drops trees and wind completely (for weak integrated GPUs)
const QUALITY = [
  { name: 'высокое', cellIdx: 1, grass: 1.0, dpr: 1.5, msaa: 4, lights: 2, trees: true, wind: true, baseR: 4, bloom: 1.0, bloomOn: true, bloomMode: 'quality', fireflies: 110, clouds: 45, scale: 1.0, shadows: 2048, detail: true },
  { name: 'среднее', cellIdx: 2, grass: 0.7, dpr: 1.0, msaa: 0, lights: 0, trees: true, wind: true, baseR: 3, bloom: 0.5, bloomOn: true, bloomMode: 'fast', fireflies: 70, clouds: 32, scale: 0.85, shadows: 1024, detail: true },
  { name: 'низкое', cellIdx: 3, grass: 0.45, dpr: 1.0, msaa: 0, lights: 0, trees: false, wind: false, baseR: 3, bloom: 0.5, bloomOn: true, bloomMode: 'fast', fireflies: 35, clouds: 18, scale: 0.7, shadows: 0, detail: false },
];
const CELLS = [[3, 6], [4, 7], [5, 9], [6, 10], [7, 12], [8, 14]];   // character cell sizes (px)
// the preset plus the player's own tweaks from the settings panel (O)
let cfg = {};
function buildCfg() {
  cfg = Object.assign({
    autoRes: true, target: 55, fpsCap: 0, strokeScale: 1, buildMs: 4, particles: 1, petals: true, bloomK: 1,
    asciiGain: 1, asciiContrast: 1, asciiSat: 1.35, asciiBg: 0.12, edges: true,
    fov: 42, sens: 1, invertY: false, shake: 1, volMaster: 0.9, volFx: 0.85, volAmb: 1,
    showFps: true, showProf: false, nameTags: true, season: 'summer', seasonFx: true,
  }, QUALITY[quality], store.get('aw3_over', {}));
  if (cfg.bloomOn === false) cfg.bloomMode = 'off';      // old saved setting
  cfg.cell = CELLS[Math.max(0, Math.min(CELLS.length - 1, cfg.cellIdx | 0))];
  return cfg;
}
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) {
  document.body.classList.add('touch');
  $('aHint').textContent = 'Любое оружие любому герою — нажмите на плитку. Список прокручивается.';
  $('help').textContent = 'левая половина — джойстик (до края — бег)\nправая — повернуть камеру\n⚔ удар  ✸ тяжёлый  ✦ приём  🛡 блок (держать)\n↺ перекат  ⤒ прыжок  ⚒ арсенал  🐉 дракон  ⤓ сесть\n◎ вид камеры   ☾ день/ночь   M карта   ≡ герой';
  document.querySelector('.keys').textContent = '‹ › — выбор героя, затем «Начать»';
}
// saved progress: localStorage, plus Telegram CloudStorage when opened as a Telegram Mini App
const saver = await new Save().init();
const saveSoon = () => saver.touch();
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
};
let quality = store.get('aw3_quality', isTouch ? 2 : 1);
let autoQuality = store.get('aw3_quality', null) === null;   // adapt to the GPU until the player picks one
let dynScale = 1;          // dynamic resolution factor (auto-res)
buildCfg();

const setStatus = (s, p) => { $('status').textContent = s; if (p != null) $('bar').firstElementChild.style.width = (p * 100) + '%'; };
const fail = (e) => { console.error(e); $('err').textContent = 'Ошибка: ' + (e && e.message ? e.message : e); $('loader').style.display = 'flex'; };

// =================================================================== renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
// real sun / moon shadows; the map is drawn once per frame by the scene pass (the scene is rendered twice)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
$('stage').appendChild(renderer.domElement);
renderer.info.autoReset = false;      // the composer renders many times per frame; reset once per frame
const prof = new Profiler(renderer.getContext());
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x03060a, 0.018);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);

const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
const composer = new EffectComposer(renderer, rt);
// split rendering: solid meshes (layer 0) become ASCII cells anyway, so they render into a
// smaller target with a depth texture; thin strokes and glow FX (layer 1) need full resolution,
// so they render into a second target that first receives the mesh depth (for occlusion).
// The ASCII pass composites both. Stroke pixels are marked by alpha 0 in the stroke target.
class ScenePass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.depth = new THREE.DepthTexture(4, 4);
    this.depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0, depthTexture: this.depth });
    this.hi = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
    this.copy = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: this.depth } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tDepth; varying vec2 vUv; void main(){ gl_FragDepth = texture2D(tDepth, vUv).r; gl_FragColor = vec4(0.0); }',
      depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth, colorWrite: false,
    }));
    this.prof = null;
  }
  setSize() { /* sized by onResize */ }
  render(r) {
    const ac = r.autoClear;
    r.autoClear = false;
    camera.layers.set(0);
    r.shadowMap.needsUpdate = sun.castShadow;
    r.setRenderTarget(this.rt); r.setClearColor(0x000000, 0); r.clear();
    prof.begin('meshes'); r.render(scene, camera); prof.end();
    prof.begin('strokes');
    r.setRenderTarget(this.hi); r.setClearColor(0x000000, 1); r.clear();
    this.copy.render(r);
    camera.layers.set(1);
    scene.matrixWorldAutoUpdate = false;           // already updated by the first render
    r.render(scene, camera);
    scene.matrixWorldAutoUpdate = true;
    prof.end();
    camera.layers.enableAll();
    r.setClearColor(0x000000, 0);
    r.autoClear = ac;
  }
}
const scenePass = new ScenePass();
composer.addPass(scenePass);
const asciiPass = new AsciiPass();
asciiPass.source = scenePass.rt.texture;
asciiPass.strokes = scenePass.hi.texture;
composer.addPass(asciiPass);
// bloom: 'quality' = UnrealBloomPass + OutputPass, 'fast' / 'off' = one FinalPass (kawase bloom + sRGB)
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.5, 0.4, 0.7);
composer.addPass(bloom);
const outputPass = new OutputPass();
composer.addPass(outputPass);
const finalPass = new FinalPass();
composer.addPass(finalPass);
for (const [p, n] of [[asciiPass, 'ascii'], [bloom, 'bloom'], [outputPass, 'output'], [finalPass, 'bloom+out']]) {
  const f = p.render.bind(p);
  p.render = (...a) => { prof.begin(n); f(...a); prof.end(); };
}

function sizeScene() {
  const dpr = renderer.getPixelRatio();
  const k = Math.max(0.35, Math.min(1, (cfg.scale ?? 1) * dynScale));
  scenePass.rt.setSize(Math.max(2, Math.round(innerWidth * dpr * k)), Math.max(2, Math.round(innerHeight * dpr * k)));
  // strokes keep their own resolution; auto-res only touches them once the meshes are at the floor
  const ks = Math.max(0.5, Math.min(1, (cfg.strokeScale ?? 1) * Math.min(1, dynScale / 0.5 * 0.5 + 0.5)));
  scenePass.hi.setSize(Math.max(2, Math.round(innerWidth * dpr * ks)), Math.max(2, Math.round(innerHeight * dpr * ks)));
}
function onResize() {
  const q = buildCfg();
  const dpr = Math.min(window.devicePixelRatio || 1, q.dpr);
  const W = innerWidth, H = innerHeight;
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H);
  composer.setPixelRatio(dpr);
  composer.setSize(W, H);
  camera.aspect = W / H;
  camera.fov = q.fov;
  camera.updateProjectionMatrix();
  const u = asciiPass.uniforms;
  u.uContrast.value = q.asciiContrast; u.uSat.value = q.asciiSat; u.uBg.value = q.asciiBg; u.uEdge.value = q.edges ? 1 : 0;
  sound.setVolumes(q.volMaster, q.volFx, q.volAmb);
  $('fps').style.display = q.showFps || q.showProf ? '' : 'none';
  prof.on = !!q.showProf;
  $('prof').classList.toggle('on', prof.on);
  const cw = Math.max(3, Math.round(q.cell[0] * dpr)), ch = Math.max(5, Math.round(q.cell[1] * dpr));
  asciiPass.configure(Math.round(W * dpr), Math.round(H * dpr), cw, ch, makeAtlas(cw, ch));
  const bm = q.bloomOn === false ? 'off' : q.bloomMode;
  bloom.enabled = outputPass.enabled = bm === 'quality';
  finalPass.enabled = !bloom.enabled;
  finalPass.mode = bm;
  finalPass.strength = 0.55 * (q.bloomK ?? 1);
  bloom.strength = 0.5 * (q.bloomK ?? 1);
  if (bloom.enabled) bloom.setSize(Math.round(W * dpr * q.bloom), Math.round(H * dpr * q.bloom));
  if (scenePass.hi.samples !== q.msaa) { scenePass.hi.samples = q.msaa; scenePass.hi.dispose(); }
  sizeScene();
  applyQuality();
}
// trees, wind, lights and draw distance follow the quality preset
function applyQuality() {
  const q = cfg;
  BASE_R = q.baseR;
  for (const e of chunks.values()) {
    if (e.grass) setGrassRange(e.grass);
    if (e.base) e.base.traverse((o) => { if (o.userData.tree) o.visible = q.trees; });
  }
  const sz = q.shadows | 0;
  sun.castShadow = sz > 0;
  if (sz && sun.shadow.mapSize.x !== sz) {
    sun.shadow.mapSize.set(sz, sz);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  shadowU.uShadowTexel.value = 1 / (sz || 1024);
  detailK.value = q.detail ? 1 : 0;
  heroEnvK = -1;
  for (const e of chunks.values()) if (e.base) e.base.traverse((o) => { if (o.userData.canopy) o.visible = q.trees && leafMat.visible; });
  grassMat.uniforms.uSway.value = q.wind ? 1 : 0;
  leafMat.uniforms.uSway.value = q.wind ? 0.22 : 0;
  lanternLights.forEach((l, i) => { l.visible = i < q.lights; });
  ffGeo.setDrawRange(0, q.fireflies);
  if (typeof worker !== 'undefined' && worker) worker.postMessage({ type: 'request', list: [] });
  pendingEvents.push('notrees:' + (q.trees ? 0 : 1));
}
function setQuality(qi, auto = false) {
  quality = qi;
  if (!auto) {
    store.set('aw3_quality', qi); autoQuality = false;
    const over = store.get('aw3_over', {});           // a preset resets graphics only, not sound / controls
    for (const k of Object.keys(over)) if (GFX_KEYS.has(k)) delete over[k];
    store.set('aw3_over', over);
  }
  dynScale = 1;
  onResize();
  toast('Качество: ' + QUALITY[qi].name + (auto ? ' (авто)' : ''));
}
addEventListener('resize', () => { clearTimeout(onResize.t); onResize.t = setTimeout(onResize, 100); });

// =================================================================== materials
const shared = {
  uTime: { value: 0 },
  uHero: { value: new THREE.Vector3() },
  uFogColor: { value: new THREE.Color(0x03060a) },
  uFogDensity: { value: 0.018 },
  uDay: { value: 0 },
  uSeason: { value: new THREE.Vector4(0, 1, 0, 0) },   // weights: spring, summer, autumn, winter
};
const fogGLSL = /* glsl */`
  uniform vec3 uFogColor; uniform float uFogDensity;
  vec3 applyFog(vec3 c, float d){ float f = 1.0 - exp(-uFogDensity * uFogDensity * d * d); return mix(c, uFogColor, clamp(f, 0.0, 1.0)); }`;

// ---- seasons: every material recolours itself from the same smoothly blended weights
const SEASON_GLSL = /* glsl */`
  uniform vec4 uSeason;
  float sHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  // vegetation (greenish colours) changes with the season; anything else is left alone
  vec3 seasonVeg(vec3 c, vec2 seed, float bloom){
    float veg = smoothstep(0.0, 0.035, c.g - max(c.r, c.b));
    if (veg <= 0.0) return c;
    float l = dot(c, vec3(0.3, 0.55, 0.15));
    float h = sHash(seed), h2 = sHash(seed + 17.3);
    vec3 spring = c * vec3(0.82, 1.32, 0.78) + vec3(0.0, 0.012, 0.0);
    spring = mix(spring, mix(vec3(1.0, 0.55, 0.72), vec3(1.0, 0.92, 0.96), h2) * (l * 2.4 + 0.08), step(1.0 - bloom, h));
    vec3 autumn = mix(mix(vec3(0.95, 0.32, 0.06), vec3(1.0, 0.68, 0.1), h), vec3(0.7, 0.12, 0.06), step(0.82, h2)) * (l * 2.2 + 0.02);
    vec3 winter = mix(vec3(0.46, 0.4, 0.32) * l * 1.5, vec3(0.75, 0.82, 0.92) * (l * 1.4 + 0.12), step(0.55, h));
    vec3 v = spring * uSeason.x + c * uSeason.y + autumn * uSeason.z + winter * uSeason.w;
    return mix(c, v, veg);
  }
  // ground, rocks, bark: the same tint plus snow that settles on flat, dry surfaces
  vec3 seasonSurface(vec3 c, vec3 w, vec3 n, float vegK){
    c = mix(c, seasonVeg(c, floor(w.xz * 0.5), 0.0), vegK);
    float patchy = 0.72 + 0.28 * sin(w.x * 0.37 + sin(w.z * 0.23) * 2.0) * sin(w.z * 0.41);
    float snow = uSeason.w * smoothstep(0.5, 0.8, n.y) * smoothstep(0.05, 0.45, w.y) * patchy;
    return mix(c, vec3(0.8, 0.84, 0.92), clamp(snow * 1.25, 0.0, 1.0));
  }`;
// patch a built-in (lit, vertex-coloured) material so its colours follow the season
function seasonal(mat, vegK = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSeason = shared.uSeason;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + SEASON_GLSL)
      .replace('#include <color_vertex>', `#include <color_vertex>
        #ifdef USE_COLOR
        { vec3 sw = (modelMatrix * vec4(position, 1.0)).xyz; vec3 sn = normalize(mat3(modelMatrix) * normal);
          vColor.rgb = seasonSurface(vColor.rgb, sw, sn, ${vegK.toFixed(2)}); }
        #endif`);
  };
  mat.customProgramCacheKey = () => 'season' + vegK;
  return mat;
}
const SEASONS = [['spring', 'Весна'], ['summer', 'Лето'], ['autumn', 'Осень'], ['winter', 'Зима']];
function seasonNow() {
  if (cfg.season && cfg.season !== 'auto') return Math.max(0, SEASONS.findIndex((x) => x[0] === cfg.season));
  return [3, 3, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3][new Date().getMonth()];
}
let seasonIdx = -1;
const seasonW = new THREE.Vector4(0, 1, 0, 0);
function applySeason(instant = false) {
  const i = seasonNow();
  if (i !== seasonIdx) {
    seasonIdx = i;
    pendingEvents.push('ice:' + (i === 3 ? 1 : 0));
    document.querySelectorAll('#seasonRow button').forEach((b) => b.classList.toggle('sel', b.dataset.s === (cfg.season || 'summer')));
  }
  seasonW.set(+(i === 0), +(i === 1), +(i === 2), +(i === 3));
  if (instant) shared.uSeason.value.copy(seasonW);
}
function updateSeason(dt) {
  const u = shared.uSeason.value, k = 1 - Math.exp(-dt * 1.2);    // ~2–3 s cross-fade
  u.x += (seasonW.x - u.x) * k; u.y += (seasonW.y - u.y) * k; u.z += (seasonW.z - u.z) * k; u.w += (seasonW.w - u.w) * k;
  // deep winter: grass and foliage are not drawn at all (also saves their whole cost)
  const leafy = u.w < 0.97;
  if (leafMat.visible !== leafy) for (const e of chunks.values()) if (e.base) e.base.traverse((o) => { if (o.userData.canopy) o.visible = leafy && cfg.trees; });
  grassMat.visible = leafMat.visible = leafy;
  fireflies.visible = u.w < 0.5;
}

// ---- trample map: grass remembers footsteps and sword cuts (world-wrapped 128 m)
const TR_N = 256, TR_SIZE = 128;
const trData = new Uint8Array(TR_N * TR_N * 4);
for (let i = 0; i < TR_N * TR_N; i++) { trData[i * 4] = 128; trData[i * 4 + 1] = 128; }
const trTex = new THREE.DataTexture(trData, TR_N, TR_N, THREE.RGBAFormat);
trTex.wrapS = trTex.wrapT = THREE.RepeatWrapping;
trTex.magFilter = trTex.minFilter = THREE.LinearFilter;
trTex.needsUpdate = true;
const trDirty = { on: false, t: 0 };
function trample(x, z, r, dx, dz, k = 1, radial = true) {
  const c = TR_N / TR_SIZE;
  const cx = x * c, cz = z * c, R = r * c;
  for (let j = Math.floor(cz - R); j <= Math.ceil(cz + R); j++) {
    for (let i = Math.floor(cx - R); i <= Math.ceil(cx + R); i++) {
      const ddx = i - cx, ddz = j - cz, d = Math.hypot(ddx, ddz);
      if (d > R) continue;
      const ii = ((i % TR_N) + TR_N) % TR_N, jj = ((j % TR_N) + TR_N) % TR_N, o = (jj * TR_N + ii) * 4;
      let vx = dx, vz = dz;
      if (radial && d > 0.01) { vx = vx * 0.5 + ddx / d * 0.8; vz = vz * 0.5 + ddz / d * 0.8; }
      const m = Math.hypot(vx, vz) || 1;
      const s = k * (1 - d / R * 0.6);
      if (s * 255 > trData[o + 2]) {
        trData[o] = 128 + (vx / m) * 127; trData[o + 1] = 128 + (vz / m) * 127;
        trData[o + 2] = Math.min(255, s * 255);
      }
    }
  }
  trDirty.on = true;
}
function decayTrample(dt) {
  trDirty.t += dt;
  if (trDirty.t < 0.1) return;
  const dec = Math.max(1, Math.round(trDirty.t * 22));   // ~12 s to stand back up
  trDirty.t = 0;
  let any = false;
  for (let o = 2; o < trData.length; o += 4) if (trData[o]) { trData[o] = Math.max(0, trData[o] - dec); any = true; }
  if (any || trDirty.on) { trTex.needsUpdate = true; trDirty.on = false; }
}

// circles where grass must not grow (campfires): xz, inner radius, outer radius
const clearU = { value: Array.from({ length: 8 }, () => new THREE.Vector4()) };
function updateGrassClear() {
  const L = clearU.value;
  let n = 0;
  const add = (x, z, r = 1.25) => { if (n < 8) L[n++].set(x, z, r, r + 0.65); };
  if (state.fireY > -900) add(state.fireX, state.fireZ);
  for (const r of remotes.values()) if (r.fire && r.fire.root.visible !== false && r.fire.placed) add(r.fire.root.position.x, r.fire.root.position.z);
  for (const c of story.clearings()) if (c.y !== null) add(c.x, c.z, c.r0 || 1.25);
  for (let i = n; i < 8; i++) L[i].set(0, 0, 0, 0);
}
const shadowU = { uShadowMap: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 }, uShadowTexel: { value: 1 / 2048 } };

// ---- surface detail: fine relief and colour grain on ground, rocks, bark (adds texture the ASCII ramp can show)
const DETAIL_GLSL = /* glsl */`
  float dH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float dN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(dH(i), dH(i + vec3(1,0,0)), f.x), mix(dH(i + vec3(0,1,0)), dH(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(dH(i + vec3(0,0,1)), dH(i + vec3(1,0,1)), f.x), mix(dH(i + vec3(0,1,1)), dH(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float dF(vec3 p){ return dN(p) * 0.55 + dN(p * 2.13 + 7.1) * 0.3 + dN(p * 4.37 + 1.9) * 0.15; }`;
const detailK = { value: 1 };
// kind: 0 ground (soil grain, pebbles, ruts), 1 rock (cracks, lichen-like blotches), 2 bark (vertical fibres)
function detailed(mat, kind) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uDetail = detailK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const scale = ['vec3(2.2, 2.2, 2.2)', 'vec3(3.0, 3.0, 3.0)', 'vec3(6.0, 0.7, 6.0)'][kind];
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform float uDetail;' + DETAIL_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 dq = vWP * ${scale};
        float dv = dF(dq), fadeD = uDetail * (1.0 - smoothstep(25.0, 60.0, length(vWP - cameraPosition)));
        diffuseColor.rgb *= mix(1.0, ${['0.72 + 0.56 * dv', '0.66 + 0.62 * dv * dv + 0.1 * dN(dq * 0.25)', '0.6 + 0.8 * dv'][kind]}, fadeD);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 e = vec3(0.07, 0.0, 0.0);
          vec3 g = vec3(dF(dq + e.xyy * ${scale}) - dv, dF(dq + e.yxy * ${scale}) - dv, dF(dq + e.yyx * ${scale}) - dv) / 0.07;
          normal = normalize(normal - mat3(viewMatrix) * g * ${['0.05', '0.09', '0.06'][kind]} * fadeD); }`);
  };
  mat.customProgramCacheKey = () => prevKey() + 'detail' + kind;
  return mat;
}
// strokes: grass, flowers and foliage – raw thin lines (alpha 0 = no ASCII)
function strokeMaterial(sway, push) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uSway: { value: sway }, uPush: { value: push }, uTrample: { value: trTex }, uClear: clearU, ...shadowU },
    vertexShader: /* glsl */`
      #include <packing>
      attribute vec4 acol;
      uniform sampler2D uShadowMap; uniform mat4 uShadowM; uniform float uShadowOn, uShadowTexel;
      // blades and leaves in the shadow of trees, heroes and rocks (sun or moon), 4 soft taps
      float bladeLight(vec3 p){
        if (uShadowOn < 0.5) return 1.0;
        vec4 sc = uShadowM * vec4(p, 1.0);
        vec3 sp = sc.xyz / sc.w;
        if (sp.x < 0.0 || sp.x > 1.0 || sp.y < 0.0 || sp.y > 1.0 || sp.z > 1.0) return 1.0;
        float k = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 o = vec2(float(i - (i / 2) * 2) - 0.5, float(i / 2) - 0.5) * uShadowTexel * 1.5;
          k += step(sp.z - 0.0025, unpackRGBAToDepth(texture2D(uShadowMap, sp.xy + o)));
        }
        return k * 0.25;
      }
      uniform float uTime, uSway, uPush, uDay;
      uniform vec3 uHero;
      uniform sampler2D uTrample;
      uniform vec4 uClear[8];          // campfires etc.: xz centre, inner radius, outer radius
      ${SEASON_GLSL}
      varying vec3 vCol; varying float vDist; varying float vHide;
      float h1(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main(){
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;   // grass is int16 relative to its chunk
        float w = acol.a;
        // no grass on and around a campfire: blades sink into the ground there, shorter towards the edge
        float keep = 1.0;
        for (int i = 0; i < 8; i++) {
          vec4 c = uClear[i];
          if (c.w <= 0.0) break;
          keep = min(keep, smoothstep(c.z, c.w, length(p.xz - c.xy)));
        }
        if (keep < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vDist = 0.0; vHide = 1.0; return; }
        p.y -= (1.0 - keep) * w * 0.6;
        // seasons: bare branches and snow-buried grass in winter, thinner crowns in autumn
        float leaf = 1.0 - uPush;
        float sh0 = sHash(floor(p.xz * 1.7 + p.y * 0.9));
        vHide = step(sh0, uSeason.w * 1.05 + uSeason.z * 0.22 * leaf);     // winter: every blade and leaf gone
        p.y -= w * uSeason.w * 0.18 * uPush;
        float rnd = h1(floor(p.xz * 7.0));
        // wind slowly turns over time
        float wa = 0.4 + sin(uTime * 0.05) * 0.6;
        vec2 wdir = vec2(cos(wa), sin(wa));
        float wave = sin(dot(p.xz, wdir) * 0.16 - uTime * 1.6);
        float gust = (wave * 0.5 + 0.5) * step(0.001, uSway);
        float big = sin(dot(p.xz, vec2(-wdir.y, wdir.x)) * 0.045 + uTime * 0.35) * 0.35 + 0.65;
        gust *= big;
        float flutter = sin(uTime * (2.6 + rnd * 1.8) + p.x * 1.9 + p.z * 1.4 + rnd * 6.28);
        vec2 off = wdir * (gust * 0.45 + flutter * 0.08 + 0.05) * w * uSway;
        // hero pushes the blades aside
        vec2 d = p.xz - uHero.xz;
        float dl = length(d);
        float pushK = (1.0 - smoothstep(0.25, 1.15, dl)) * w * uPush * step(p.y - uHero.y, 1.2);
        off += d / max(dl, 1e-3) * pushK * 0.6;
        // remembered trampling / cuts
        // (only near the hero: the map wraps every ${TR_SIZE} m and far blades never get trampled)
        vec4 tr = dl < 44.0 ? texture2D(uTrample, p.xz / ${TR_SIZE}.0) : vec4(0.5, 0.5, 0.0, 0.0);
        float ts = tr.b * uPush;
        off += (tr.rg * 2.0 - 1.0) * ts * 0.75 * w;
        p.xz += off;
        p.y -= (length(off) * 0.45 + pushK * 0.2 + ts * 0.35) * w;
        float sh = mix(1.0, smoothstep(0.15, 0.85, length(d - vec2(0.35, 0.3))), uPush);
        // moonlight glint travelling with the gusts across the meadow
        float glint = pow(max(wave, 0.0), 6.0) * big * w * uSway;
        vec3 c = seasonVeg(acol.rgb, floor(p.xz * 2.3 + p.y), mix(0.1, 0.32, leaf)) * (0.75 + gust * 0.5 * w) * (0.4 + 0.6 * sh) * (1.0 - ts * 0.35);
        c *= mix(mix(0.38, 0.62, 1.0 - uPush), 1.0, bladeLight(p));
        c += vec3(0.25, 0.42, 0.42) * glint * (1.0 - uDay * 0.6);
        vCol = c * (1.0 + uDay * 0.9);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      ${fogGLSL}
      varying vec3 vCol; varying float vDist; varying float vHide;
      void main(){ if (vHide > 0.5) discard; gl_FragColor = vec4(applyFog(vCol, vDist), 0.0); }`,
  });
}
const grassMat = strokeMaterial(1.0, 1.0);
const leafMat = strokeMaterial(0.22, 0.0);

const terrainMat = detailed(seasonal(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.75), 0);
const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });

const waterMat = new THREE.ShaderMaterial({
  uniforms: { ...shared, uMoon: { value: MOON.clone() }, uCam: { value: new THREE.Vector3() } },
  vertexShader: /* glsl */`
    varying vec3 vW; varying float vDist;
    void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDist = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */`
    ${fogGLSL}
    uniform float uTime, uDay; uniform vec3 uMoon, uCam; uniform vec4 uSeason;
    varying vec3 vW; varying float vDist;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    void main(){
      vec2 p = vW.xz;
      float n1 = sin(p.x * 0.9 + uTime * 1.3) * cos(p.y * 0.7 - uTime * 0.9);
      float n2 = noise(p * 1.7 + vec2(uTime * 0.7, uTime * 0.3)) - 0.5;
      vec3 N = normalize(vec3(n1 * 0.05 + n2 * 0.12, 1.0, n2 * 0.1));
      vec3 V = normalize(vW - uCam);
      vec3 R = reflect(V, N);
      float m = dot(R, uMoon);
      float crater = 0.65 + 0.35 * noise(R.xz * 160.0);
      float disc = smoothstep(0.9955, 0.997, m) * crater;
      float halo = pow(max(m, 0.0), 300.0) * 0.5 + pow(max(m, 0.0), 30.0) * 0.06;
      // flowing sparkles / foam glyphs
      vec2 q = p * 2.2 + vec2(uTime * 0.55, uTime * 0.25);
      vec2 cell = floor(q);
      float h = hash(cell);
      float tw = fract(h * 13.7 + uTime * 0.45);
      float spark = step(0.90, h) * smoothstep(0.0, 0.25, tw) * smoothstep(1.0, 0.55, tw);
      float rip = smoothstep(0.15, 0.45, n2 + n1 * 0.2);
      // deep navy / teal patches with bright cyan ripples and white sparkles
      float patchy = noise(p * 0.08 + uTime * 0.02);
      vec3 deepN = mix(vec3(0.004, 0.014, 0.045), vec3(0.0, 0.05, 0.07), patchy);
      vec3 deepD = mix(vec3(0.02, 0.16, 0.30), vec3(0.02, 0.32, 0.36), patchy);
      vec3 col = mix(deepN, deepD, uDay);
      col += mix(vec3(0.03, 0.16, 0.24), vec3(0.15, 0.45, 0.5), uDay) * rip;
      col += vec3(0.8, 0.95, 1.0) * spark * (1.0 - uDay * 0.3);
      vec3 mc = mix(vec3(0.85, 0.9, 1.0), vec3(1.0, 0.92, 0.7), uDay);
      col += mc * (disc * 1.4 + halo);
      // winter: the water freezes – pale ice with cracks and a dull reflection of the moon
      if (uSeason.w > 0.01) {
        float nn = noise(p * 0.35), cr = 1.0 - smoothstep(0.0, 0.035, abs(noise(p * 0.8) - 0.5)) ;
        vec3 ice = mix(vec3(0.16, 0.22, 0.3), vec3(0.55, 0.68, 0.78), uDay) * (0.75 + 0.5 * nn);
        ice += vec3(0.5, 0.65, 0.75) * cr * 0.45 + mc * (disc * 0.5 + halo * 0.6);
        ice += vec3(0.9, 0.95, 1.0) * spark * 0.35;
        col = mix(col, ice, uSeason.w);
      }
      gl_FragColor = vec4(applyFog(col, vDist), 0.5);
    }`,
});
const water = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 1, 1).rotateX(-Math.PI / 2), waterMat);
water.position.y = 0;
scene.add(water);

// raw additive FX material (alpha forced to 0 -> never ASCII-fied, glows via bloom)
function fxBlend(m) {
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.ZeroFactor;
  m.transparent = true; m.depthWrite = false;
  m.userData.fx = true;
  return m;
}

// =================================================================== sky
const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 12), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uDay: shared.uDay, uCel: { value: CEL } },
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uDay; uniform vec3 uCel; varying vec3 vD;
    void main(){ float h = clamp(vD.y, 0.0, 1.0);
      vec3 n = mix(vec3(0.03, 0.05, 0.08), vec3(0.0, 0.004, 0.012), pow(h, 0.5));
      vec3 d = mix(vec3(0.62, 0.72, 0.82), vec3(0.16, 0.36, 0.66), pow(h, 0.6));
      float c = max(dot(vD, uCel), 0.0);
      vec3 glowN = vec3(0.25, 0.32, 0.45) * (pow(c, 40.0) * 0.6 + pow(c, 6.0) * 0.12);
      vec3 glowD = vec3(1.0, 0.85, 0.6) * (pow(c, 60.0) * 1.2 + pow(c, 5.0) * 0.35);
      gl_FragColor = vec4(mix(n + glowN, d + glowD, uDay), 0.0); }`,
}));
sky.renderOrder = -10;
scene.add(sky);

const stars = (() => {
  const n = 1400, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
    const y = Math.abs(u) * 0.95 + 0.05, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * 480, y * 480, Math.sin(a) * r * 480], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = fxBlend(new THREE.PointsMaterial({ color: 0xcfe0ff, size: 1.6, sizeAttenuation: false, fog: false }));
  return new THREE.Points(g, m);
})();
stars.layers.set(1);
scene.add(stars);

function moonTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#d9dee8'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 26; i++) {
    const r = 8 + Math.random() * 46;
    x.fillStyle = `rgba(70,78,96,${0.25 + Math.random() * 0.35})`;
    x.beginPath(); x.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2); x.fill();
  }
  for (let i = 0; i < 90; i++) {
    const r = 2 + Math.random() * 7;
    x.strokeStyle = 'rgba(40,44,60,0.5)';
    x.beginPath(); x.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.35, 0.9), fog: false }));
scene.add(sunDisc);
const sunHalo = new THREE.Sprite(fxBlend(new THREE.SpriteMaterial({ map: (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.25, 'rgba(255,210,140,0.45)'); g.addColorStop(1, 'rgba(255,200,120,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
})(), fog: false, color: 0xffffff })));
sunHalo.scale.setScalar(160);
scene.add(sunHalo);
const moon = new THREE.Mesh(new THREE.SphereGeometry(26, 32, 20), new THREE.MeshBasicMaterial({ map: moonTexture(), fog: false }));
scene.add(moon);

// =================================================================== lights
const hemi = new THREE.HemisphereLight(0x3a5a7a, 0x050608, 0.55);
const HEMI_DAY_SKY = new THREE.Color(0x9cc0e0), HEMI_DAY_GND = new THREE.Color(0x3a3324);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xbcd2ff, 1.9);
scene.add(sun); scene.add(sun.target);
{
  const c = sun.shadow.camera;
  c.left = -30; c.right = 30; c.top = 30; c.bottom = -30; c.near = 1; c.far = 150; c.updateProjectionMatrix();
  c.layers.enable(2);                       // layer 2: invisible tree-crown shapes that only cast shadows
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.035; sun.shadow.radius = 3;
}
const SHADOW_R = 30;
function updateShadow(hh) {
  const sz = sun.shadow.mapSize.x, step = (SHADOW_R * 2) / sz;
  // snap the shadow box to whole texels so edges do not crawl while walking
  const x = Math.round(hh.x / step) * step, y = Math.round(hh.y / step) * step, z = Math.round(hh.z / step) * step;
  const dir = CEL.y < 0.12 ? tmpCel.copy(CEL).setY(0.12).normalize() : CEL;
  sun.target.position.set(x, y, z);
  sun.position.set(x, y, z).addScaledVector(dir, 70);
  shadowU.uShadowOn.value = sun.castShadow && sun.shadow.map ? 1 : 0;
  if (sun.shadow.map) { shadowU.uShadowMap.value = sun.shadow.map.texture; shadowU.uShadowM.value.copy(sun.shadow.matrix); }
}
const tmpCel = new THREE.Vector3();
// meshes that should cast / receive shadows: lit materials on the main layer (skies, water, glows and FX excluded)
function shadowSweep() {
  for (const o of scene.children) {
    if (o.userData._sh) continue;
    o.userData._sh = 1;
    o.traverse((m) => {
      if (!m.isMesh || !(m.layers.mask & 1) || !m.material || m.userData.noShadow) return;
      const mt = m.material;
      if (!(mt.isMeshStandardMaterial || mt.isMeshLambertMaterial || mt.isMeshPhongMaterial)) return;
      m.receiveShadow = true;
      m.castShadow = !m.userData.noCast;
    });
  }
}
// sky reflections for armour and blades: a small prefiltered gradient sky
const heroEnvTex = (() => {
  const es = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 32, 16);
  es.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; void main(){
      float y = vD.y;
      vec3 c = mix(vec3(0.20, 0.19, 0.17), vec3(0.62, 0.70, 0.78), smoothstep(-0.15, 0.05, y));
      c = mix(c, vec3(0.25, 0.42, 0.75), smoothstep(0.1, 0.9, y));
      c += vec3(2.4, 2.1, 1.6) * pow(max(dot(vD, normalize(vec3(0.5, 0.6, 0.4))), 0.0), 60.0);
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(es, 0.02).texture;
  pm.dispose(); geo.dispose();
  return t;
})();
let heroEnvK = -1;
const rim = new THREE.DirectionalLight(0x6fe0ff, 0.9);       // cool rim light for crisp ASCII contours
scene.add(rim); scene.add(rim.target);
const lanternLights = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0xffa347, 0, 11, 1.5); scene.add(l); return l; });
function updateLanternLights(hx, hz, t) {
  const cand = [];
  for (const e of chunks.values()) if (e.base && e.base.userData.lanterns) for (const v of e.base.userData.lanterns) cand.push([Math.hypot(v.x - hx, v.z - hz), v]);
  cand.sort((a, b) => a[0] - b[0]);
  lanternLights.forEach((l, i) => {
    const c = cand[i];
    if (!c || c[0] > 45) { l.intensity = 0; return; }
    l.position.copy(c[1]);
    l.intensity = (5.5 + Math.sin(t * 13 + i * 3) * 0.6 + Math.sin(t * 7.3 + i) * 0.5) * (1 - day * 0.85);
  });
}
const heroLight = new THREE.PointLight(0xb8d4ff, 7.0, 9, 1.4);
scene.add(heroLight);

// =================================================================== geometry protos
function seededRand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const rockGeos = [0, 1, 2, 3].map((v) => {
  const g = new THREE.IcosahedronGeometry(1, 2 + (v % 2));
  const p = g.attributes.position;
  const hk = (x, y, z) => { const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + v * 3.1) * 43758.5453; return h - Math.floor(h); };
  // smooth lumps (a few random bulges), then fine chips; flat-ish bottom so boulders sit in the ground
  const bumps = Array.from({ length: 7 }, (_, i) => [new THREE.Vector3(hk(i, 1, 2) - 0.5, hk(i, 3, 4) - 0.3, hk(i, 5, 6) - 0.5).normalize(), 0.12 + hk(i, 7, 8) * 0.22]);
  const q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    q.set(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    let k = 0.82;
    for (const [d, a] of bumps) k += a * Math.pow(Math.max(0, q.dot(d)), 3);
    k += (hk(+q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3)) - 0.5) * 0.1;   // same jitter for shared corners
    const y = q.y * k * 0.72;
    p.setXYZ(i, q.x * k * (v === 2 ? 1.4 : 1), y < -0.25 ? -0.25 + (y + 0.25) * 0.3 : y, q.z * k);
  }
  g.computeVertexNormals();
  return g;
});

// stone lantern (toro), fallen log, glowing mushrooms
const merge = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
const lanternStone = merge([
  new THREE.CylinderGeometry(0.32, 0.38, 0.14, 8).translate(0, 0.07, 0),
  new THREE.CylinderGeometry(0.11, 0.13, 0.55, 8).translate(0, 0.42, 0),
  new THREE.CylinderGeometry(0.28, 0.2, 0.1, 6).translate(0, 0.74, 0),
  new THREE.BoxGeometry(0.06, 0.26, 0.3).translate(0.15, 0.92, 0), new THREE.BoxGeometry(0.06, 0.26, 0.3).translate(-0.15, 0.92, 0),
  new THREE.BoxGeometry(0.3, 0.26, 0.06).translate(0, 0.92, -0.15),
  new THREE.ConeGeometry(0.42, 0.24, 6).translate(0, 1.17, 0),
  new THREE.SphereGeometry(0.06, 8, 6).translate(0, 1.33, 0),
]);
const lanternFire = new THREE.BoxGeometry(0.22, 0.2, 0.22).translate(0, 0.92, 0);
const logGeo = merge([
  new THREE.CylinderGeometry(0.22, 0.26, 2.6, 10).rotateZ(Math.PI / 2).translate(0, 0.2, 0),
  new THREE.CylinderGeometry(0.05, 0.07, 0.5, 6).rotateZ(0.9).translate(0.4, 0.45, 0.1),
  new THREE.CylinderGeometry(0.04, 0.06, 0.4, 6).rotateX(0.9).translate(-0.6, 0.35, 0.2),
]);
const mushStem = merge([0, 1, 2, 3, 4].map((i) => new THREE.CylinderGeometry(0.02, 0.03, 0.12 + i * 0.03, 6).translate(Math.cos(i * 2.4) * 0.18 * (i % 3), 0.06 + i * 0.015, Math.sin(i * 2.4) * 0.18 * (i % 3))));
const mushCap = merge([0, 1, 2, 3, 4].map((i) => new THREE.SphereGeometry(0.06 + i * 0.012, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(Math.cos(i * 2.4) * 0.18 * (i % 3), 0.12 + i * 0.045, Math.sin(i * 2.4) * 0.18 * (i % 3))));
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.95, flatShading: true });
const fireMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.85, 0.35) });
const logMat = new THREE.MeshStandardMaterial({ color: 0x5a4434, roughness: 1.0, flatShading: true });
const stemMat = new THREE.MeshStandardMaterial({ color: 0xd8e0d0, roughness: 0.9 });
const capMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.3, 1.2) });
// warm light pool under a lantern, drawn as an additive disc instead of a real point light
const glowDiscGeo = new THREE.CircleGeometry(4.5, 20).rotateX(-Math.PI / 2);
const glowDiscMat = new THREE.ShaderMaterial({
  uniforms: { ...shared },
  vertexShader: /* glsl */`
    varying vec2 vUv; varying float vDist;
    void main(){ vUv = position.xz / 4.5; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */`
    ${fogGLSL}
    uniform float uTime, uDay;
    varying vec2 vUv; varying float vDist;
    void main(){
      float r = length(vUv);
      float k = pow(max(1.0 - r, 0.0), 2.2) * (0.9 + 0.1 * sin(uTime * 13.0 + vUv.x * 3.0)) * (1.0 - uDay * 0.85);
      float f = exp(-uFogDensity * uFogDensity * vDist * vDist);
      gl_FragColor = vec4(vec3(1.0, 0.58, 0.22) * k * 0.55 * f, 0.0);
    }`,
  transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
});

// crystals: small, bright, faceted hexagonal prisms with pointed caps
const crystalGeo = merge([
  new THREE.CylinderGeometry(0.09, 0.09, 0.3, 6),
  new THREE.ConeGeometry(0.09, 0.14, 6).translate(0, 0.22, 0),
  new THREE.ConeGeometry(0.09, 0.14, 6).rotateX(Math.PI).translate(0, -0.22, 0),
]);
const crystalMats = [[0.5, 2.6, 2.8], [2.2, 0.9, 2.8], [2.8, 2.2, 0.6]].map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...c) }));
const crystals = window.AW.crystals = new Map();      // cid -> mesh
const crystalTaken = new Map();  // cid -> time taken (respawn after 90 s)
function takeCrystal(cid) {
  crystalTaken.set(cid, performance.now() / 1000);
  const m = crystals.get(cid);
  if (m) { m.visible = false; burst(m.position.x, m.position.y, m.position.z, 30, 0.8, 2.2, 2.6, 4, 0.05); }
}
function updateCrystals(t) {
  for (const [cid, m] of crystals) {
    const tk = crystalTaken.get(cid);
    if (tk !== undefined && t - tk > 90) crystalTaken.delete(cid);
    m.visible = !crystalTaken.has(cid);
    if (!m.visible) continue;
    m.rotation.y = t * 1.4 + m.userData.ph;
    m.position.y = m.userData.y + 0.7 + Math.sin(t * 2 + m.userData.ph) * 0.1;
  }
}
const canopyBlob = new THREE.OctahedronGeometry(1, 0);
const canopyMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
const protoGeos = new Set([lanternStone, lanternFire, logGeo, mushStem, mushCap, crystalGeo]);
const barkMat = detailed(seasonal(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, emissive: 0x18100c }), 0), 2);

// =================================================================== chunks
const chunks = new Map();   // key -> { base, grass, reqBase, reqGrass, heights, x0, z0 }
const key = (cx, cz) => cx + ',' + cz;
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

// one shared index buffer for every terrain chunk (same 33x33 grid)
const terrainIndex = (() => {
  const N = CHUNK + 1, idx = new Uint32Array(CHUNK * CHUNK * 6);
  let t = 0;
  for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) {
    const a = j * N + i, b = a + 1, d = a + N, e = d + 1;
    idx[t++] = a; idx[t++] = d; idx[t++] = b; idx[t++] = b; idx[t++] = d; idx[t++] = e;
  }
  return new THREE.BufferAttribute(idx, 1);
})();
// static props of a chunk are baked into a couple of merged meshes (2 draw calls instead of ~10)
const propMat = detailed(seasonal(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }), 0), 1);
const glowPropMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const _bc = new THREE.Color();
function bakeInto(list, geo, matrix, color) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  list.push(g);
}
function freeze(o) { o.traverse((m) => { m.matrixAutoUpdate = false; m.updateMatrix(); }); }

function buildBase(c) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(c.tPos, 3));     // built in the worker
  geo.setAttribute('normal', new THREE.BufferAttribute(c.tNor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(c.color, 3));
  geo.setIndex(terrainIndex);
  geo.computeBoundingSphere();
  const g = new THREE.Group();
  const tm = new THREE.Mesh(geo, terrainMat);
  tm.userData.noCast = true;            // the ground only receives shadows
  g.add(tm);
  // trees: every trunk/branch is unique (python skeleton) -> one merged mesh per chunk
  const T = c.trees, nt = T.length / 7;
  const pine = [];
  for (let i = 0; i < nt; i++) if (T[i * 7 + 4] === 1) pine.push(i);
  if (c.br && c.br.idx.length) {
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(c.br.pos, 3));
    bg.setAttribute('normal', new THREE.BufferAttribute(c.br.nor, 3));
    bg.setAttribute('color', new THREE.BufferAttribute(c.br.col, 3));
    bg.setIndex(new THREE.BufferAttribute(c.br.idx, 1));
    bg.computeBoundingSphere();
    const bm = new THREE.Mesh(bg, barkMat);
    bm.userData.tree = true; bm.visible = cfg.trees;
    g.add(bm);
  }
  const solid = [], glow = [];
  // rocks
  const Rk = c.rocks, nr = Rk.length / 7;
  for (let i = 0; i < nr; i++) {
    const s = Rk[i * 7 + 3], sd = Rk[i * 7 + 6] % 1;
    tmpP.set(Rk[i * 7], Rk[i * 7 + 1], Rk[i * 7 + 2]); tmpQ.setFromAxisAngle(UP, Rk[i * 7 + 4]); tmpS.set(s, s, s);
    bakeInto(solid, rockGeos[Rk[i * 7 + 5] | 0], tmpM.compose(tmpP, tmpQ, tmpS), _bc.setHSL(0.55 + sd * 0.12, 0.08 + sd * 0.1, 0.42 + sd * 0.2));
  }
  // props: lanterns (0), logs (1), mushrooms (2); bushes (3) are strokes from python; crystals (4)
  const P = c.props, np_ = P.length / 6, lantIdx = [];
  for (let i = 0; i < np_; i++) {
    const k = P[i * 6 + 3] | 0;
    if (k > 2) continue;
    const sc = (k === 2 ? 1.2 : 1) * (0.8 + P[i * 6 + 5] * 0.4);
    tmpP.set(P[i * 6], P[i * 6 + 1] - 0.02, P[i * 6 + 2]); tmpQ.setFromAxisAngle(UP, P[i * 6 + 4]); tmpS.set(sc, sc, sc);
    tmpM.compose(tmpP, tmpQ, tmpS);
    if (k === 0) {
      lantIdx.push(i);
      bakeInto(solid, lanternStone, tmpM, _bc.set(0x9a9890));
      bakeInto(glow, lanternFire, tmpM, _bc.setRGB(1.6, 0.85, 0.35));
    } else if (k === 1) bakeInto(solid, logGeo, tmpM, _bc.set(0x5a4434));
    else {
      bakeInto(solid, mushStem, tmpM, _bc.set(0xd8e0d0));
      bakeInto(glow, mushCap, tmpM, _bc.setHSL(0.45 + P[i * 6 + 5] * 0.35, 1, 0.55).multiply(capMat.color).multiplyScalar(1.6));
    }
  }
  if (solid.length) g.add(new THREE.Mesh(mergeGeometries(solid), propMat));
  if (glow.length) g.add(new THREE.Mesh(mergeGeometries(glow), glowPropMat));
  // lantern light on the ground without a real light: a warm additive glow disc
  for (const i of lantIdx) {
    const d = new THREE.Mesh(glowDiscGeo, glowDiscMat);
    d.position.set(P[i * 6], P[i * 6 + 1] + 0.06, P[i * 6 + 2]);
    d.layers.set(1);
    g.add(d);
  }
  freeze(g);
  // crystals animate, so they live in their own (non-frozen) group – ids must match python
  const cg = new THREE.Group();
  let ci = 0;
  g.userData.crystals = [];
  for (let i = 0; i < np_; i++) {
    if ((P[i * 6 + 3] | 0) !== 4) continue;
    const cid = `${c.cx}_${c.cz}_${ci++}`;
    const m = new THREE.Mesh(crystalGeo, crystalMats[ci % 3]);
    m.position.set(P[i * 6], P[i * 6 + 1] + 0.7, P[i * 6 + 2]);
    m.userData = { y: P[i * 6 + 1], ph: P[i * 6 + 5] * 6.28 };
    m.scale.setScalar(1.4);
    cg.add(m);
    crystals.set(cid, m);
    g.userData.crystals.push(cid);
  }
  g.userData.crystalGroup = cg;
  scene.add(cg);
  g.userData.sakura = pine.map((i) => new THREE.Vector3(T[i * 7], T[i * 7 + 1] + T[i * 7 + 3] * 0.75, T[i * 7 + 2]));
  g.userData.lanterns = lantIdx.map((i) => new THREE.Vector3(P[i * 6], P[i * 6 + 1] + 0.92, P[i * 6 + 2]));
  // foliage strokes (full-resolution stroke layer)
  if (c.leafPos.length) {
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(c.leafPos, 3));
    lg.setAttribute('acol', new THREE.BufferAttribute(c.leafCol, 4, true));
    lg.computeBoundingSphere();
    const leaves = new THREE.LineSegments(lg, leafMat);
    leaves.userData.tree = true; leaves.visible = cfg.trees;
    leaves.layers.set(1);
    leaves.matrixAutoUpdate = false;
    g.add(leaves);
    if (cfg.shadows) {
      // crowns cast shadows: leaf density on a 1.1 m grid -> small blobs on layer 2 (seen only by the shadow camera)
      const L = c.leafPos, cell = 1.1, cnt = new Map();
      for (let i = 0; i < L.length; i += 3) {
        const k = Math.floor(L[i] / cell) + ',' + Math.floor(L[i + 1] / cell) + ',' + Math.floor(L[i + 2] / cell);
        cnt.set(k, (cnt.get(k) || 0) + 1);
      }
      const parts = [];
      for (const [k, n] of cnt) {
        if (n < 2) continue;
        const [i, j, l] = k.split(',').map(Number);
        const r = Math.min(0.85, 0.5 + n * 0.03);
        parts.push(canopyBlob.clone().scale(r, r * 0.8, r).translate((i + 0.5) * cell, (j + 0.5) * cell, (l + 0.5) * cell));
      }
      if (parts.length) {
        const cm = new THREE.Mesh(mergeGeometries(parts), canopyMat);
        cm.layers.set(2); cm.castShadow = true; cm.userData.tree = cm.userData.canopy = true; cm.userData.noShadow = true;
        cm.visible = cfg.trees && leafMat.visible; cm.matrixAutoUpdate = false;
        g.add(cm);
      }
    }
  }
  scene.add(g);
  return g;
}

// grass: int16 positions relative to the chunk (scaled back by the object's matrix),
// split into four 16 m quadrants so the frustum culls them separately
function buildGrass(c) {
  const g = new THREE.Group();
  const M = c.grassMeta;
  let off = 0;
  for (let q = 0; q < 4; q++) {
    const n = M[6 + q];
    if (n < 2) { off += n; continue; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(c.grassPos.subarray(off * 3, (off + n) * 3), 3, true));
    geo.setAttribute('acol', new THREE.BufferAttribute(c.grassCol.subarray(off * 4, (off + n) * 4), 4, true));
    geo.computeBoundingSphere();
    const ls = new THREE.LineSegments(geo, grassMat);
    ls.position.set(M[0], M[1], M[2]);
    ls.scale.set(M[3], M[4], M[5]);
    ls.layers.set(1);
    ls.userData.count = n;
    ls.userData.center = new THREE.Vector3(M[0] + (q % 2 ? 8 : -8), M[1], M[2] + (q > 1 ? 8 : -8));
    ls.matrixAutoUpdate = false; ls.updateMatrix();
    setGrassRange(ls);
    g.add(ls);
    off += n;
  }
  scene.add(g);
  return g;
}
function setGrassRange(o, dist) {
  if (o.isGroup) { for (const ls of o.children) setGrassRange(ls, dist); return; }
  if (dist !== undefined) {
    // distance of this quadrant (not the whole chunk) to the hero
    dist = Math.hypot(o.userData.center.x - state.x, o.userData.center.z - state.z);
    o.userData.dist = dist;
  }
  dist = o.userData.dist ?? 0;
  // blades are shuffled, so a prefix is an even thinning: full density nearby, sparse far away
  const lod = dist < 18 ? 1.0 : dist < 32 ? 0.55 : 0.3;
  const n = Math.floor(o.userData.count / 2 * cfg.grass * lod) * 2;
  o.geometry.setDrawRange(0, n);
}

function disposeObj(o) {
  if (!o) return;
  if (o.userData.crystals) for (const cid of o.userData.crystals) crystals.delete(cid);
  if (o.userData.crystalGroup) scene.remove(o.userData.crystalGroup);
  scene.remove(o);
  o.traverse((m) => {
    if (m.geometry && m.geometry !== glowDiscGeo && !rockGeos.includes(m.geometry) && !protoGeos.has(m.geometry)) m.geometry.dispose();
    if (m.isInstancedMesh) m.dispose();
  });
}

// chunks arrive in bursts from the worker; build them a few milliseconds per frame
const buildQueue = [];
function onChunk(c) { buildQueue.push(c); if (gameMode === 'loading') buildSome(1e9); }
function buildSome(budgetMs) {
  const t0 = performance.now();
  while (buildQueue.length && performance.now() - t0 < budgetMs) {
    const c = buildQueue.shift();
    const e = chunks.get(key(c.cx, c.cz));
    if (!e) continue;
    if (c.kind === 'base') { if (!e.base) { e.base = buildBase(c); e.heights = c.height; } }
    else if (!e.grass) e.grass = buildGrass(c);
  }
}

function heightAt(x, z) {
  const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
  const e = chunks.get(key(cx, cz));
  if (!e || !e.heights) return null;
  const u = x - cx * CHUNK, v = z - cz * CHUNK, N = CHUNK + 1;
  const i = Math.min(CHUNK - 1, u | 0), j = Math.min(CHUNK - 1, v | 0), fu = u - i, fv = v - j, H = e.heights;
  return H[j * N + i] * (1 - fu) * (1 - fv) + H[j * N + i + 1] * fu * (1 - fv) + H[(j + 1) * N + i] * (1 - fu) * fv + H[(j + 1) * N + i + 1] * fu * fv;
}

function updateChunks(px, pz) {
  const ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK);
  const req = [], drop = [];
  for (let dz = -BASE_R; dz <= BASE_R; dz++) for (let dx = -BASE_R; dx <= BASE_R; dx++) {
    const cx = ccx + dx, cz = ccz + dz, k = key(cx, cz);
    const nx = Math.max(cx * CHUNK, Math.min(px, cx * CHUNK + CHUNK)), nz = Math.max(cz * CHUNK, Math.min(pz, cz * CHUNK + CHUNK));
    const dist = Math.hypot(nx - px, nz - pz);
    if (dist > BASE_R * CHUNK) continue;
    let e = chunks.get(k);
    if (!e) { e = { cx, cz, base: null, grass: null, reqBase: false, reqGrass: false }; chunks.set(k, e); }
    if (!e.reqBase) { e.reqBase = true; req.push([cx, cz, 'base', dist]); }
    if (dist < GRASS_DIST && !e.reqGrass) { e.reqGrass = true; req.push([cx, cz, 'grass', dist + 8]); }
  }
  for (const [k, e] of chunks) {
    const nx = Math.max(e.cx * CHUNK, Math.min(px, e.cx * CHUNK + CHUNK)), nz = Math.max(e.cz * CHUNK, Math.min(pz, e.cz * CHUNK + CHUNK));
    const dist = Math.hypot(nx - px, nz - pz);
    if (e.grass && dist > GRASS_DIST + 24) { disposeObj(e.grass); e.grass = null; e.reqGrass = false; }
    else if (e.grass && Math.abs((e.grass.userData.dist ?? -99) - dist) > 4) setGrassRange(e.grass, dist);
    if (dist > BASE_R * CHUNK + 40 && e.base) {
      disposeObj(e.base); disposeObj(e.grass);
      chunks.delete(k); drop.push([e.cx, e.cz]);
    }
  }
  if (req.length) { req.sort((a, b) => a[3] - b[3]); worker.postMessage({ type: 'request', list: req.map((r) => r.slice(0, 3)) }); }
  if (drop.length) worker.postMessage({ type: 'drop', list: drop });
}

// =================================================================== heroes
// 7 heroes; a rig is only built when the hero is first shown (menu or play)
const NH = HERO_LIST.length;
const loadout = {
  // global arsenal index per hero (older saves kept an index into the hero's own list)
  weapon: HERO_LIST.map((H, i) => {
    const g = store.get('aw3_g' + i, null);
    if (g !== null) return ((g | 0) % ARSENAL.length + ARSENAL.length) % ARSENAL.length;
    return HOME[H.key] + (store.get('aw3_w' + i, 0) % WEAPONS[H.key].length);
  }),
  // quick slots 1–5, one per arsenal category: the last weapon taken from it
  slots: HERO_LIST.map((H, i) => {
    const saved = store.get('aw3_sl' + i, null);
    return CATS.map((_, c) => {
      if (Array.isArray(saved) && ARSENAL[saved[c]] && ARSENAL[saved[c]].cat === c) return saved[c];
      const own = ARSENAL.find((w) => w.cat === c && w.owner === H.key);
      return (own || ARSENAL.find((w) => w.cat === c)).id;
    });
  }),
  skin: HERO_LIST.map((H, i) => store.get('aw3_s' + i, i === 1 ? store.get('aw3_armor', 0) : 0) % H.skins.length),
};
const heroes = new Array(NH).fill(null);
function hero(i) {
  if (!heroes[i]) {
    const h = buildHero(i, loadout.skin[i]);
    equip(h, loadout.weapon[i]);
    scene.add(h.root);
    heroes[i] = h;
    try { renderer.compile(h.root, camera); } catch (e) { /* not critical */ }
  }
  return heroes[i];
}
const ghostMat = (i) => fxBlend(new THREE.MeshBasicMaterial({ color: heroes[i] ? heroes[i].slashColor.clone().lerp(new THREE.Color(HERO_LIST[i].ghost), 0.5) : HERO_LIST[i].ghost, opacity: 0.6 }));
function setSkin(i, sk) {
  const H = HERO_LIST[i];
  loadout.skin[i] = (sk + H.skins.length) % H.skins.length; store.set('aw3_s' + i, loadout.skin[i]);
  const old = heroes[i];
  heroes[i] = null;
  const k = hero(i);
  if (old) { k.root.position.copy(old.root.position); k.root.rotation.copy(old.root.rotation); k.root.userData = old.root.userData; scene.remove(old.root); }
  if (gameMode === 'play' && i === state.hero) toast(H.skins[loadout.skin[i]].name);
  updateLoadoutUI(); saveSoon();
}
function setWeapon(heroIdx, w) {
  const N = ARSENAL.length;
  const g = loadout.weapon[heroIdx] = ((w | 0) % N + N) % N; store.set('aw3_g' + heroIdx, g);
  const W = ARSENAL[g];
  loadout.slots[heroIdx][W.cat] = g; store.set('aw3_sl' + heroIdx, loadout.slots[heroIdx]);
  equip(hero(heroIdx), g);
  if (gameMode === 'play' && heroIdx === state.hero) {
    pendingEvents.push('weapon:' + g);
    toast(W.name + (W.gun ? (isTouch ? ' · ✸ прицел, ⚔ выстрел' : ' · ПКМ — прицел, ЛКМ — выстрел') : ''));
    if (!W.gun) aimHeld = false;
  }
  updateLoadoutUI(); saveSoon();
}
const blob = new THREE.Mesh(new THREE.CircleGeometry(0.62, 24).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  vertexShader: `varying vec2 vP; void main(){ vP = position.xz / 0.62; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec2 vP; void main(){ float d = length(vP); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.75 * (1.0 - smoothstep(0.35, 1.0, d))); }`,
}));
scene.add(blob);

// =================================================================== dragon + light orbs
const dragon = new Dragon(scene);
// my flame colour: picked once, kept between sessions, sent to the other players
const myHue = store.get('aw3_hue', null) ?? (() => { const h = Math.random(); store.set('aw3_hue', h); return h; })();
const myFire = new Campfire(scene, myHue, true);
myFire.root.visible = false;
const clouds = new Clouds(scene, 45);
clouds.mesh.userData._sh = 1;      // clouds cast no shadows
const orbs = new Map();     // id -> { p, target }
const OMAX = 24, OB = 10;
const orbGeo = new THREE.BufferGeometry();
const orbPos = new Float32Array(OMAX * OB * 3), orbCol = new Float32Array(OMAX * OB * 3), orbSize = new Float32Array(OMAX * OB);
orbGeo.setAttribute('position', new THREE.BufferAttribute(orbPos, 3));
orbGeo.setAttribute('pcol', new THREE.BufferAttribute(orbCol, 3));
orbGeo.setAttribute('psize', new THREE.BufferAttribute(orbSize, 1));
const orbPoints = new THREE.Points(orbGeo, null);
orbPoints.frustumCulled = false;
orbPoints.layers.set(1);
const orbLight = new THREE.PointLight(0xff9a40, 0, 12, 1.4);
scene.add(orbLight);
function updateOrbs(dt, t) {
  let n = 0;
  let first = null;
  for (const o of orbs.values()) {
    o.p.lerp(o.target, Math.min(1, dt * 12));
    if (!first) first = o.p;
    // a "clot of light": several soft blobs boiling around a white-hot core
    for (let k = 0; k < OB && n < OMAX * OB; k++) {
      const ph = t * (3 + k * 0.7) + k * 2.1 + o.seed;
      const rr = k === 0 ? 0 : 0.12 + 0.22 * ((k * 37) % 10) / 10;
      orbPos[n * 3] = o.p.x + Math.sin(ph) * rr; orbPos[n * 3 + 1] = o.p.y + Math.cos(ph * 1.3) * rr * 0.8; orbPos[n * 3 + 2] = o.p.z + Math.sin(ph * 0.7 + 1) * rr;
      const hot = k === 0 ? 1 : 0.35 + 0.3 * Math.sin(ph * 2);
      orbCol[n * 3] = 2.6 * hot + 0.9; orbCol[n * 3 + 1] = 1.7 * hot + 0.35; orbCol[n * 3 + 2] = 0.9 * hot + 0.08;
      orbSize[n] = k === 0 ? 0.55 : 0.28 + 0.15 * Math.sin(ph);
      n++;
    }
    // embers trailing behind
    if (Math.random() < 0.8) emit(o.p.x, o.p.y, o.p.z, (Math.random() - 0.5) * 1.2, (Math.random() - 0.3) * 1.2, (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.4, 2.2, 1.0, 0.3, 0.07, -0.5, 0.96);
  }
  orbGeo.setDrawRange(0, n);
  for (const k of ['position', 'pcol', 'psize']) orbGeo.attributes[k].needsUpdate = true;
  if (first && cfg.lights > 0) { orbLight.position.copy(first); orbLight.intensity = 7 + Math.sin(t * 20) * 1.2; }
  else orbLight.intensity = 0;
}
// prefix keeps my orbs ('l:') and each remote player's orbs ('r<id>:') apart
function syncOrbs(list, prefix = 'l:') {
  const seen = new Set();
  for (let i = 0; i < list.length; i += 4) {
    const id = prefix + list[i];
    seen.add(id);
    let o = orbs.get(id);
    const p = new THREE.Vector3(list[i + 1], list[i + 2], list[i + 3]);
    if (!o) { o = { p: p.clone(), target: p, seed: Math.random() * 10, local: prefix === 'l:' }; orbs.set(id, o); }
    else o.target = p;
  }
  for (const id of [...orbs.keys()]) if (id.startsWith(prefix) && !seen.has(id)) orbs.delete(id);
}
function burst(x, y, z, n, r, g, b, speed, size = 0.07) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, e = Math.random() * 2 - 1, v = speed * (0.4 + Math.random() * 0.6);
    emit(x, y, z, Math.cos(a) * Math.sqrt(1 - e * e) * v, e * v + 1, Math.sin(a) * Math.sqrt(1 - e * e) * v, 0.5 + Math.random() * 0.5, r, g, b, size, 4, 0.92);
  }
}

// =================================================================== FX
// slash crescent
const slashGeo = new THREE.RingGeometry(0.55, 2.5, 48, 4, 0, Math.PI * 1.35).rotateX(-Math.PI / 2);
const spinGeo = new THREE.RingGeometry(0.55, 2.5, 72, 4, 0, Math.PI * 2).rotateX(-Math.PI / 2);
function slashMaterial(edge, core) {
  return fxBlend(new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uP: { value: 0 }, uEdge: { value: edge }, uCore: { value: core }, uSpan: { value: 1.35 } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uP, uSpan; uniform vec3 uEdge, uCore; varying vec3 vP;
      void main(){
        float ang = atan(-vP.z, vP.x); if (ang < 0.0) ang += 6.2831853;
        float a = ang / (3.14159265 * uSpan);
        float r = (length(vP.xz) - 0.55) / 1.95;
        float head = uP * 1.25;
        float tail = head - 0.55;
        float vis = smoothstep(tail, tail + 0.25, a) * (1.0 - smoothstep(head - 0.02, head + 0.02, a));
        float thick = smoothstep(0.35 + 0.4 * (head - a), 1.0, r) * (1.0 - smoothstep(0.96, 1.0, r));
        float fade = 1.0 - smoothstep(0.8, 1.0, uP);
        float k = vis * thick * fade;
        if (k < 0.02) discard;
        vec3 c = mix(uEdge, uCore, smoothstep(0.8, 0.97, r)) * 1.6;
        gl_FragColor = vec4(c, k * (0.25 + 0.75 * smoothstep(0.6, 0.95, r)));
      }`,
  }));
}
const slashes = [];
// opts: { heavy, spin, thrust } – light swings are flat arcs, heavy ones chop
// down steeply and glow brighter, spins draw a full ring, thrusts a long narrow streak
function spawnSlash(h, dir, dur, reach = 2.5, opts = {}) {
  const m = slashMaterial(h.slashColor, h.slashCore);
  const o = new THREE.Mesh(opts.spin ? spinGeo : slashGeo, m);
  if (opts.spin) m.uniforms.uSpan.value = 2.0;
  const holder = new THREE.Group();
  o.layers.set(1);
  holder.add(o);
  holder.position.copy(h.root.position).add(new THREE.Vector3(0, 1.05, 0));
  holder.rotation.y = h.root.rotation.y;
  if (opts.thrust) {
    o.rotation.set(0, -Math.PI * 0.18 - 0.2, 0);
    o.scale.set(0.25, 1, 1.0);
  } else {
    // start behind-right, sweep across the front; mirrored for back-swings
    const tilt = opts.heavy ? 1.05 : 0.32;
    o.rotation.set(0, dir > 0 ? -Math.PI * 0.18 : Math.PI * 1.18, dir > 0 ? tilt : -tilt);
    if (dir < 0) o.scale.set(1, -1, 1);
  }
  holder.scale.setScalar(reach / 2.5 * (opts.heavy ? 1.12 : 1));
  if (opts.heavy) { m.uniforms.uEdge.value = h.slashColor.clone().multiplyScalar(1.5); }
  scene.add(holder);
  slashes.push({ holder, m, t: 0, dur: dur + 0.12, rig: h });
}

// generic particles (sparks, droplets, grass bits, leaves) – raw additive points
const PMAX = 3000;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 3), pSize = new Float32Array(PMAX);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('pcol', new THREE.BufferAttribute(pCol, 3));
pGeo.setAttribute('psize', new THREE.BufferAttribute(pSize, 1));
const pMat = fxBlend(new THREE.ShaderMaterial({
  vertexShader: `attribute vec3 pcol; attribute float psize; varying vec3 vC;
    void main(){ vC = pcol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = psize * 320.0 / max(1.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.45) discard; gl_FragColor = vec4(vC, 1.0 - smoothstep(0.25, 0.5, d)); }`,
}));
const points = new THREE.Points(pGeo, pMat);
points.layers.set(1);
points.frustumCulled = false;
scene.add(points);
orbPoints.material = pMat;
myFire.setPointMaterial(pMat);
scene.add(orbPoints);
const parts = [];
function emit(x, y, z, vx, vy, vz, life, r, g, b, size, grav = 9.8, drag = 0.98) {
  if (cfg.particles < 1 && Math.random() > cfg.particles) return;
  if (parts.length >= PMAX) parts.shift();
  parts.push({ x, y, z, vx, vy, vz, life, max: life, r, g, b, size, grav, drag });
}
function updateParticles(dt) {
  let n = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.vy -= p.grav * dt;
    const d = Math.pow(p.drag, dt * 60);
    p.vx *= d; p.vy *= d; p.vz *= d;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    const gy = p.y < 0 ? 0 : null;
    if (gy !== null && p.grav > 0) { p.life = Math.min(p.life, 0.05); }
  }
  for (const p of parts) {
    const k = p.life / p.max;
    pPos[n * 3] = p.x; pPos[n * 3 + 1] = p.y; pPos[n * 3 + 2] = p.z;
    pCol[n * 3] = p.r * k; pCol[n * 3 + 1] = p.g * k; pCol[n * 3 + 2] = p.b * k;
    pSize[n] = p.size * (0.5 + 0.5 * k);
    n++;
  }
  pGeo.setDrawRange(0, n);
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.pcol.needsUpdate = true;
  pGeo.attributes.psize.needsUpdate = true;
}

// fireflies
const FF = 110;
const ffGeo = new THREE.BufferGeometry();
const ffPos = new Float32Array(FF * 3), ffSeed = new Float32Array(FF);
for (let i = 0; i < FF; i++) ffSeed[i] = Math.random() * 100;
ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
ffGeo.setAttribute('seed', new THREE.BufferAttribute(ffSeed, 1));
const ffMat = fxBlend(new THREE.ShaderMaterial({
  uniforms: { uTime: shared.uTime, uDay: shared.uDay },
  vertexShader: `attribute float seed; uniform float uTime, uDay; varying float vB;
    void main(){ vB = pow(0.5 + 0.5 * sin(uTime * (1.5 + fract(seed) * 2.0) + seed * 7.0), 3.0) * (1.0 - uDay);
      vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(10.0, (1.0 + 2.5 * vB) * 36.0 / max(1.0, -mv.z)); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying float vB; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.45 || vB < 0.02) discard; gl_FragColor = vec4(vec3(1.0, 0.95, 0.5) * 2.2, vB * (1.0 - smoothstep(0.1, 0.5, d))); }`,
}));
const fireflies = new THREE.Points(ffGeo, ffMat);
fireflies.layers.set(1);
fireflies.frustumCulled = false;
scene.add(fireflies);
const ffState = Array.from({ length: FF }, () => ({ x: 0, z: 0, y: 1, a: Math.random() * 6.28, init: false }));
function updateFireflies(t, hx, hz, dt) {
  for (let i = 0; i < FF; i++) {
    const f = ffState[i];
    if (!f.init || Math.hypot(f.x - hx, f.z - hz) > 26) {
      f.x = hx + (Math.random() - 0.5) * 44; f.z = hz + (Math.random() - 0.5) * 44; f.init = true;
      const h = heightAt(f.x, f.z); f.base = Math.max(h ?? 0, 0) + 0.4 + Math.random() * 1.6;
    }
    f.a += (Math.sin(t * 0.7 + i) * 0.8) * dt;
    f.x += Math.cos(f.a) * dt * 0.6; f.z += Math.sin(f.a) * dt * 0.6;
    ffPos[i * 3] = f.x; ffPos[i * 3 + 1] = f.base + Math.sin(t * 1.3 + i) * 0.3; ffPos[i * 3 + 2] = f.z;
  }
  ffGeo.attributes.position.needsUpdate = true;
}

// ripples on water
const rippleGeo = (() => { const pts = []; for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, b = (i + 1) / 40 * Math.PI * 2; pts.push(Math.cos(a), 0, Math.sin(a), Math.cos(b), 0, Math.sin(b)); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); return g; })();
const ripples = [];
function spawnRipple(x, z) {
  const m = fxBlend(new THREE.ShaderMaterial({ uniforms: { uK: { value: 1 } }, vertexShader: `void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, fragmentShader: `uniform float uK; void main(){ gl_FragColor = vec4(vec3(0.7, 0.85, 1.0) * 1.4, uK); }` }));
  const o = new THREE.LineSegments(rippleGeo, m);
  o.layers.set(1);
  o.position.set(x, Math.max(heightAt(x, z) ?? 0, 0) + 0.04, z);
  scene.add(o);
  ripples.push({ o, m, t: 0 });
}

function attackFx(rig, info, x, z, yaw, local) {
  const [kind, combo, spin, thrust, dir, dur, reach] = info;
  spawnSlash(rig, dir, dur, reach, { heavy: kind !== 'light' && !spin && !thrust, spin: !!spin, thrust: !!thrust });
  const d = Math.hypot(x - state.x, z - state.z), vol = local ? 1 : Math.max(0, 1 - d / 40);
  if (vol > 0) {
    const heavyish = kind !== 'light' || combo === 2;
    const metal = HERO_LIST[rig.heroIdx ?? 0].metal;
    sound.play(heavyish ? 'swoosh' : (metal ? 'whoosh_m' : 'whoosh_s'), vol, heavyish ? 0.75 : 1.0, dur * 0.25);
    sound.play(metal ? 'gear' : 'cloth', 0.35 * vol);
  }
  // the blade's wind flattens a fan of grass in front of the hero
  const span = spin ? Math.PI : 1.2;
  for (let a = -span; a <= span; a += 0.25) {
    const dx = Math.sin(yaw + a), dz = Math.cos(yaw + a);
    for (let r = 0.8; r < reach + 0.3; r += 0.7) trample(x + dx * r, z + dz * r, 0.6, dx, dz, 0.9, false);
  }
  if (local) {
    const gy = Math.max(heightAt(x, z) ?? state.y, 0);
    for (let i = 0; i < 24; i++) {
      const a = (Math.random() - 0.5) * span * 2, rr = 0.8 + Math.random() * reach * 0.7;
      const dx = Math.sin(yaw + a), dz = Math.cos(yaw + a);
      emit(x + dx * rr, gy + 0.25, z + dz * rr, dx * 2, 2 + Math.random() * 3, dz * 2, 0.7 + Math.random() * 0.6, 0.25, 0.75, 0.45, 0.05, 6, 0.95);
    }
  }
}
function feed(text) {
  const el = document.createElement('div');
  el.textContent = text;
  $('feed').prepend(el);
  setTimeout(() => el.remove(), 6000);
}
function swingSound(h) {
  const w = h.weaponInfo || {}, d = state.attackDur;
  if (!HERO_LIST[h.heroIdx ?? 0].metal) {
    if (w.dual) { sound.play('whoosh_s', 0.9, 1.1); sound.play('whoosh_s', 0.8, 1.2, d * 0.45); }
    else if (w.pole) { sound.play('swoosh', 0.85, 0.95, d * 0.25); }
    else sound.play(state.weapon === 1 ? 'whoosh_m' : 'whoosh_s', 0.95, state.weapon === 1 ? 0.9 : 1.0, d * 0.25);
    sound.play('cloth', 0.3);
  } else {
    const rate = w.heavy ? 0.75 : w.pole ? 0.85 : 0.95;
    sound.play(w.heavy || w.pole ? 'swoosh' : 'whoosh_m', 1.0, rate, d * 0.3);
    sound.play('gear', 0.4);
  }
}
function shockwave(x, z) {
  sound.play('impact_thud', 1.0, 0.8); sound.play('impact_metal', 0.55, 0.6);
  spawnRipple(x, z); spawnRipple(x, z);
  const gy = Math.max(heightAt(x, z) ?? 0, 0);
  for (let i = 0; i < 50; i++) {
    const a = Math.random() * 6.283, v = 3 + Math.random() * 5;
    emit(x, gy + 0.1, z, Math.cos(a) * v, 1 + Math.random() * 4, Math.sin(a) * v, 0.7, 0.9, 0.8, 0.6, 0.06, 9, 0.93);
  }
  trample(x, z, 3.2, 0, 0, 1, true);
  shake = 0.35;
}
let shake = 0, camDip = 0;

// dash afterimages
// =================================================================== firearms
// tracer from the muzzle to where the shot stopped, muzzle flash, smoke, impact dust
const tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
const tracers = [];
const TRACER = [   // colour, thickness, life
  [[2.4, 2.1, 1.3], 0.018, 0.12], [[2.2, 1.8, 1.0], 0.012, 0.1], [[2.6, 1.2, 0.3], 0.05, 0.25], [[2.6, 1.3, 0.4], 0.05, 0.22], [[0.6, 2.0, 2.6], 0.035, 0.4]];
function tracer(a, b, fx) {
  const [col, th, life] = TRACER[fx] || TRACER[0];
  const m = fxBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color(...col), opacity: 1 }));
  const o = new THREE.Mesh(tracerGeo, m);
  o.position.copy(a); o.lookAt(b); o.scale.set(th, th, a.distanceTo(b));
  o.layers.set(1); o.frustumCulled = false;
  scene.add(o);
  tracers.push({ o, m, t: 0, life });
}
function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const T = tracers[i]; T.t += dt;
    T.m.opacity = Math.max(0, 1 - T.t / T.life);
    if (T.t >= T.life) { scene.remove(T.o); T.m.dispose(); tracers.splice(i, 1); }
  }
}
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3();
function shotFx(v, local) {
  const [ox, oy, oz, ex, ey, ez, fx] = v;
  _sa.set(ox, oy, oz); _sb.set(ex, ey, ez);
  const dir = _sb.clone().sub(_sa).normalize();
  const d = Math.hypot(ox - state.x, oz - state.z), vol = local ? 1 : Math.max(0, 1 - d / 60);
  if (fx === 2) {
    // fire lance: a roaring cone of flame
    for (let i = 0; i < 70; i++) {
      const s = 5 + Math.random() * 9, j = 0.35;
      emit(ox, oy, oz, (dir.x + (Math.random() - 0.5) * j) * s, (dir.y + (Math.random() - 0.5) * j) * s + 0.6, (dir.z + (Math.random() - 0.5) * j) * s,
        0.35 + Math.random() * 0.4, 2.6, 1.0 + Math.random() * 0.6, 0.2, 0.09, -1.5, 0.9);
    }
    if (vol > 0) { sound.play('swoosh', 0.9 * vol, 0.55); sound.play('blast', 0.4 * vol, 1.4); }
  } else {
    const n = fx === 1 ? 6 : 1;
    for (let k = 0; k < n; k++) {
      const b = n > 1 ? _sb.clone().add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5) * 0.6, (Math.random() - 0.5)).multiplyScalar(_sa.distanceTo(_sb) * 0.18)) : _sb;
      tracer(_sa, b, fx);
    }
    burst(ex, ey, ez, fx === 3 ? 40 : 12, 0.9, 0.8, 0.6, fx === 3 ? 6 : 3, 0.05);
    if (vol > 0) {
      sound.play('blast', (fx === 3 ? 1.0 : 0.75) * vol, fx === 3 ? 0.7 : fx === 1 ? 1.1 : 1.6);
      sound.play('impact_thud', 0.35 * vol, 1.6, 0.05);
      if (fx === 4) sound.play('orb', 0.5 * vol, 1.8);
    }
  }
  // muzzle flash and a puff of powder smoke
  for (let i = 0; i < 14; i++) emit(ox, oy, oz, dir.x * 3 + (Math.random() - 0.5) * 2, dir.y * 3 + Math.random(), dir.z * 3 + (Math.random() - 0.5) * 2, 0.12, 2.6, 2.0, 1.0, 0.07, 0, 0.8);
  for (let i = 0; i < 8; i++) emit(ox + dir.x * 0.3, oy, oz + dir.z * 0.3, dir.x * 0.8 + (Math.random() - 0.5) * 0.4, 0.4 + Math.random() * 0.3, dir.z * 0.8 + (Math.random() - 0.5) * 0.4, 1.2 + Math.random(), 0.35, 0.35, 0.38, 0.12, -0.3, 0.97);
  if (local) shake = Math.max(shake, fx === 3 ? 0.3 : 0.12);
}
// where the crosshair points: the camera ray, met by the ground or 60 m away
const _ad = new THREE.Vector3();
let aimPitch = 0;
function gunAim() {
  camera.getWorldDirection(_ad);
  const c = camera.position;
  let t = 3, hit = 60;
  for (; t < 60; t += 1) {
    const x = c.x + _ad.x * t, y = c.y + _ad.y * t, z = c.z + _ad.z * t;
    if (y < Math.max(heightAt(x, z) ?? -1, -0.9)) { hit = t; break; }
  }
  const px = c.x + _ad.x * hit, py = c.y + _ad.y * hit, pz = c.z + _ad.z * hit;
  const mx = state.x, my = state.y + 1.4, mz = state.z;
  const yaw = Math.atan2(px - mx, pz - mz);
  const pitch = Math.atan2(py - my, Math.hypot(px - mx, pz - mz));
  return [yaw, Math.max(-1.1, Math.min(1.1, pitch))];
}

const ghosts = [];
function spawnGhost(h, idx) {
  const g = h.root.clone(true);
  const m = ghostMat(idx);
  g.traverse((o) => { if (o.isMesh) o.material = m; });
  scene.add(g);
  ghosts.push({ g, m, t: 0 });
}

// =================================================================== worker
const worker = new Worker('js/worker.js?v=' + VERSION);
let ready = false, inFlight = false, stepId = 0;
const dragonState = { p: new THREE.Vector3(), v: new THREE.Vector3(), mode: 0 };
const state = window.AW.state = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, attackT: -1, attackDir: 1, dash: 0, depth: 0, hero: 0, walk: 0, attackDur: 0.4, reach: 2.5, weapon: 0, jumpH: 0, air: false, landT: 9, sprint: false, vy: 0, landV: 0, vx: 0, vz: 0, vyS: 0, time: 0 };
let pendingEvents = [];
window.AW.dragon = () => dragonState;
window.AW.ev = (e) => pendingEvents.push(e);
window.AW.renderer = renderer;
window.AW.heightAt = (x, z) => heightAt(x, z);
window.AW.camera = camera;
window.AW.gfx = () => ({ sun, scene, renderer, shadowU });
let gameMode = 'loading';  // loading | menu | play
let stepErrors = 0;
let choice = store.get('aw3_hero', 0) % NH;
worker.onerror = (e) => fail(e.message || 'worker error');
worker.onmessage = (ev) => {
  const m = ev.data;
  if (m.type === 'progress') setStatus(m.text, m.p);
  else if (m.type === 'error') fail(m.message);
  else if (m.type === 'stepError') {
    inFlight = false;
    console.error('game step failed:', m.message);
    if (!(stepErrors++ % 50)) toast('сбой шага логики, игра продолжается');
  }
  else if (m.type === 'ready') {
    Object.assign(state, { x: m.x, y: m.y, z: m.z });
    try { arsenalInfo = JSON.parse(m.arsenal); } catch (e) { arsenalInfo = []; }
    ready = true;
    setStatus('генерация мира…', 0.8);
    updateChunks(state.x, state.z);
  } else if (m.type === 'state') {
    inFlight = false;
    const s = m.state, now = performance.now() / 1000;
    const dtS = Math.max(1e-3, now - state.time);
    if (state.time) { state.vx = (s[0] - state.x) / dtS; state.vz = (s[2] - state.z) / dtS; }
    Object.assign(state, { x: s[0], y: s[1], z: s[2], yaw: s[3], speed: s[4], attackT: s[5], attackDir: s[6], dash: s[7], depth: s[8], hero: s[9] | 0, walk: s[10], attackDur: s[11], reach: s[12], weapon: s[13] | 0, jumpH: s[14], air: s[15] > 0.5, landT: s[16], sprint: s[17] > 0.5, vy: s[18], hp: s[27], hurtT: s[28], down: s[29] > 0.5, parried: s[30],
      stamina: s[31], block: s[32] > 0.5, dodgeT: s[33], actKind: s[34] | 0, combo: s[35] | 0, energy: s[36], stun: s[37] > 0.5, sit: s[38] > 0.5, fireX: s[39], fireY: s[40], fireZ: s[41], glide: s[42] > 0.5, flaps: s[43] | 0, aim: s[44] > 0.5, aimPitch: aimPitch, time: now });
    dragonState.p.set(s[20], s[21], s[22]); dragonState.v.set(s[23], s[24], s[25]); dragonState.mode = s[26];
    if (m.balls) syncOrbs(m.balls);
    for (const c of m.chunks) onChunk(c);
    handleCues(m.cues);
    if (gameMode === 'loading' && m.pending === 0 && [...chunks.values()].filter((e) => e.base).length >= 9) startMenu();
    else if (gameMode === 'loading') setStatus('генерация мира… ' + chunks.size + ' участков', 0.8 + 0.2 * Math.min(1, [...chunks.values()].filter((e) => e.base).length / 40));
  } else if (m.type === 'chunks') {
    for (const c of m.chunks) onChunk(c);
    if (gameMode === 'loading' && [...chunks.values()].filter((e) => e.base).length >= 9) startMenu();
  } else if (m.type === 'minimap') drawMap(m.img, m.size);
};
worker.postMessage({ type: 'init', seed: Number(new URLSearchParams(location.search).get('seed')) || 1337, version: VERSION });

function handleCues(cues) {
  if (!cues) return;
  const h = hero(state.hero);
  for (const c of cues.split(',')) {
    const p = c.split(':');
    if ((p[0] === 'light' || p[0] === 'special') && curW().gun) {
      // a shot: the tracer comes with its own "shot" cue
    } else if (p[0] === 'shot') {
      const v = p.slice(1).map(Number);
      net.sendAction(['shot', ...v.map((x) => Math.round(x * 100) / 100)]);
      shotFx(v, true);
    } else if (p[0] === 'light' || p[0] === 'heavy' || p[0] === 'special') {
      const thrust = p[0] === 'special' && !!curW().thrust;
      const info = [p[0], +p[1], +p[2], thrust ? 1 : 0, state.attackDir, state.attackDur, state.reach];
      net.sendAction(['atk', ...info]);
      attackFx(h, info, state.x, state.z, state.yaw, true);
    } else if (p[0] === 'hit') {
      // our blow connected: tell the target (it decides block / dodge / damage)
      const [, id, dmg, kx, kz, stun, kind, ax, az] = p;
      net.sendAction(['hit', +id, +dmg, +kx, +kz, +stun, kind, +ax, +az]);
      const r = remotes.get(+id);
      if (r && r.pos) burst(r.pos.x, r.pos.y + 1.1, r.pos.z, 18, 2.4, 0.6, 0.4, 4, 0.05);
      sound.play('impact_thud', 0.6, 1.2);
    } else if (p[0] === 'slam') {
      shockwave(+p[1], +p[2]); net.sendAction(['slam', +p[1], +p[2]]);
    } else if (p[0] === 'perfect') {
      net.sendAction(['parried', +p[1]]);
      burst(state.x + Math.sin(state.yaw), state.y + 1.2, state.z + Math.cos(state.yaw), 50, 2.6, 2.4, 1.6, 7, 0.06);
      sound.play('impact_metal', 1.0, 1.6); toast('Идеальное парирование!');
    } else if (p[0] === 'blocked') {
      burst(state.x + Math.sin(state.yaw) * 0.8, state.y + 1.2, state.z + Math.cos(state.yaw) * 0.8, 24, 2.2, 1.8, 1.0, 5, 0.05);
      sound.play('impact_metal', 0.85, 1.1); net.sendAction(['clang']);
    } else if (p[0] === 'evade') { toast('Уклонение');
    } else if (p[0] === 'hurtp') {
      burst(state.x, state.y + 1.1, state.z, 30, 2.4, 0.4, 0.3, 5, 0.05);
      sound.play('hurt', 0.9, heroMetal() ? 0.9 : 1.05); sound.play('impact_thud', 0.7, 1.0);
      $('hurt').classList.remove('on'); void $('hurt').offsetWidth; $('hurt').classList.add('on');
      shake = 0.3;
    } else if (p[0] === 'stunned') { toast('Оглушён!');
    } else if (p[0] === 'guardbreak') { toast('Защита пробита');
    } else if (p[0] === 'tired') { toast('Мало выносливости');
    } else if (p[0] === 'guard') { sound.play(heroMetal() ? 'gear' : 'cloth', 0.45, 1.2);
    } else if (p[0] === 'killedby') {
      const r = remotes.get(+p[1]);
      net.sendAction(['kill', +p[1]]);
      feed(`${r ? r.nick : 'Противник'} победил ${net.nick || 'вас'}`);
    } else if (p[0] === 'crystal') {
      takeCrystal(p[1], true);
      net.sendAction(['taken', p[1]]);
      sound.play('orb', 0.6, 1.6);
      story.onCue('crystal');
      saver.stat('crystals');
      if (p[2] === '1') toast('Костёр снова горит!');
    } else if (p[0] === 'firedied') { toast('Костёр погас — найдите кристалл!');
    } else if (p[0] === 'sit') { sound.play(heroMetal() ? 'gear' : 'cloth', 0.4, 0.9);
    } else if (p[0] === 'stand') { sound.play(heroMetal() ? 'gear' : 'cloth', 0.3, 1.1);
    } else if (c === 'roar') {
      // no voice: a deep rush of air as the dragon turns
      sound.play('swoosh', 0.8, 0.38); sound.play('orb', 0.3, 0.45, 0.15);
      toast(dragonState.mode ? 'Дракон уходит в небо' : 'Дракон атакует!');
    } else if (c.startsWith('fire:')) {
      dragon.breath = 0.5;
      sound.play('orb', 0.75, 0.8);
    } else if (c.startsWith('boom:')) {
      const [x, y, z] = c.slice(5).split(':').map(Number);
      burst(x, y + 0.2, z, 40, 2.4, 1.1, 0.3, 6);
      spawnRipple(x, z); trample(x, z, 2.2, 0, 0, 1, true);
      const d = Math.hypot(x - state.x, z - state.z);
      sound.play('blast', Math.max(0.15, 0.9 - d * 0.03), 1.0);
      if (d < 12) shake = Math.max(shake, 0.25);
    } else if (c.startsWith('parry:')) {
      const [x, y, z] = c.slice(6).split(':').map(Number);
      burst(x, y, z, 50, 2.6, 2.2, 1.4, 8, 0.06);
      sound.play('impact_metal', 0.9, 1.5); sound.play('blast', 0.4, 1.6);
      toast('Отбито!');
    } else if (c.startsWith('hurt:')) {
      const [x, y, z] = c.slice(5).split(':').map(Number);
      burst(x, y, z, 45, 2.4, 0.9, 0.3, 6);
      sound.play('hurt', 0.9, heroMetal() ? 0.9 : 1.05); sound.play('blast', 0.6, 1.2);
      $('hurt').classList.remove('on'); void $('hurt').offsetWidth; $('hurt').classList.add('on');
      shake = 0.4;
    } else if (c === 'retreat') {
      story.onCue('retreat');
      saver.stat('dragons');
      toast('Дракон отступил в облака');
      sound.play('swoosh', 0.9, 0.35); sound.play('orb', 0.4, 0.6, 0.2);
    } else if (c === 'down') {
      toast('Повержен…');
      saver.stat('defeats');
    } else if (c === 'revive') {
      toast('Снова в строю');
    } else if (c === 'flap') {
      // a beat of the cape: a ring of light below the hero
      sound.play('swoosh', 0.6, 0.8); sound.play('orb', 0.25, 1.6);
      for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2; emit(state.x, state.y + 0.6, state.z, Math.cos(a) * 2.2, -0.6, Math.sin(a) * 2.2, 0.7, 1.4, 1.6, 2.2, 0.05, 0, 0.92); }
      story.onCue('flap');
    } else if (c === 'jump' || c === 'jump2') {
      sound.play(heroMetal() ? 'gear' : 'cloth', 0.5, 1.1);
      sound.play('whoosh_s', c === 'jump2' ? 0.45 : 0.25, 0.7);
      const gy = Math.max(heightAt(state.x, state.z) ?? state.y, 0);
      for (let i = 0; i < 14; i++) emit(state.x, gy + 0.1, state.z, (Math.random() - 0.5) * 2.5, 0.5 + Math.random(), (Math.random() - 0.5) * 2.5, 0.6, 0.35, 0.55, 0.4, 0.04, 3, 0.95);
      trample(state.x, state.z, 0.9, 0, 0, 0.8, true);
    } else if (c.startsWith('land:')) {
      net.sendAction(['land']);
      const v = +c.slice(5);
      state.landV = v;
      sound.play('land_grass', Math.min(1, 0.35 + v * 0.08), 0.95);
      if (heroMetal()) sound.play('gear', Math.min(0.8, 0.25 + v * 0.06));
      const gy = Math.max(heightAt(state.x, state.z) ?? state.y, 0);
      for (let i = 0; i < 10 + v * 3; i++) {
        const a = Math.random() * 6.283, sp = 1 + Math.random() * v * 0.35;
        emit(state.x, gy + 0.08, state.z, Math.cos(a) * sp, 0.4 + Math.random() * 0.8, Math.sin(a) * sp, 0.7, 0.35, 0.6, 0.42, 0.045, 2.5, 0.94);
      }
      trample(state.x, state.z, 1.0 + v * 0.12, 0, 0, 1, true);
      camDip = Math.min(0.35, v * 0.035);
      if (state.depth > 0.05) { spawnRipple(state.x, state.z); spawnRipple(state.x, state.z); }
    } else if (c === 'dash') {
      net.sendAction(['dash']);
      for (let i = 0; i < 4; i++) setTimeout(() => spawnGhost(hero(state.hero), state.hero), i * 45);
      sound.play('swoosh', 0.55, 1.25); sound.play(heroMetal() ? 'gear' : 'cloth', 0.45);
      sound.play('land_grass', 0.5, 1.0, 0.24);
    } else if (c === 'splash') {
      spawnRipple(state.x, state.z);
      for (let i = 0; i < 10; i++) emit(state.x, 0.05, state.z, (Math.random() - 0.5) * 2.5, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2.5, 0.6, 0.6, 0.75, 1.0, 0.04, 9, 0.98);
    }
  }
}

// =================================================================== online (Photon)
const net = new Net();
window.AW.net = net;
const remotes = new Map();   // actorNr -> remote hero
window.AW.remotes = remotes;
const tmpProj = new THREE.Vector3();
// fallback colour for a player whose packet has none yet (dragon clone / campfire)
function hueFor(id) { return ((id * 0.618034) % 1 + 1) % 1; }
// whole-body motion that the limb animation cannot express: dodge roll, spin attacks
function applyRootMotion(rig, s, t) {
  if (s.dodgeT >= 0 && s.dodgeT < 0.45) {
    rig.root.rotation.x = (s.dodgeT / 0.45) * Math.PI * 2;
    rig.root.position.y += Math.sin(s.dodgeT / 0.45 * Math.PI) * 0.35;
  }
  if (s.spin && s.attackT >= 0) rig.root.rotation.y += Math.min(1, s.attackT / (s.attackDur * 0.85)) * Math.PI * 2;
}
function makeRemote(kind, armor) {
  const rig = buildHero(kind, armor);
  scene.add(rig.root);
  const tag = document.createElement('div');
  tag.className = 'tag';
  $('tags').appendChild(tag);
  return { rig, kind, armor, weapon: -1, pos: null, target: new THREE.Vector3(), yaw: 0, tyaw: 0, s: {}, tag, nick: '', fire: null, hue: null, dragon: null, dragonObj: null };
}
function dropRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.rig.root);
  r.tag.remove();
  if (r.fire) r.fire.dispose();
  if (r.dragonObj) r.dragonObj.dispose();
  syncOrbs([], 'r' + id + ':');
  remotes.delete(id);
  updateNetHud();
}
// state layout shared by sender and receivers
function packState() {
  const d = dragonState;
  const a = [state.x, state.y, state.z, state.yaw, state.speed, state.walk, state.attackT, state.attackDir, state.attackDur,
    state.air ? 1 : 0, state.vy, state.landT, state.dash, state.hero, loadout.weapon[state.hero], loadout.skin[state.hero],
    state.hp ?? 100, state.down ? 1 : 0, state.hurtT ?? 9, state.depth,
    state.block ? 1 : 0, state.dodgeT ?? -1, state.actKind ?? -1, state.energy ?? 100, state.stun ? 1 : 0, curSpin(), curThrust(),
    (state.sit ? 1 : 0) | (state.aim ? 2 : 0), state.fireX ?? 0, state.fireY ?? -999, state.fireZ ?? 0, myHue,
    d.mode, d.p.x, d.p.y, d.p.z, d.v.x, d.v.y, d.v.z];
  // my hunting dragon's orbs (others see them, only I can be hit)
  let n = 0;
  for (const o of orbs.values()) { if (o.local && n < 8) { a.push(o.p.x, o.p.y, o.p.z); n++; } }
  return a;
}
const curW = () => ARSENAL[loadout.weapon[state.hero]] || {};

// =================================================================== arsenal menu (G)
// every weapon of every hero in one buy-menu style grid; pictures are rendered once from the real models
let arsenalInfo = [], arsenalOpen = false, aCat = -1, aHover = -1;
const thumbs = [];
function weaponThumbs() {
  if (thumbs.length) return thumbs;
  const W = 300, H = 100;
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x404850, 2.2));
  const dl = new THREE.DirectionalLight(0xffffff, 2.6); dl.position.set(1, 2, 3); sc.add(dl);
  const cam = new THREE.OrthographicCamera(-1.5, 1.5, 0.5, -0.5, 0.01, 20); cam.position.set(0, 0, 5);
  const px = new Uint8Array(W * H * 4), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H);
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearAlpha(), prevCol = renderer.getClearColor(new THREE.Color());
  renderer.setClearColor(0x000000, 0);
  for (const w of ARSENAL) {
    const g = w.build(), pivot = new THREE.Group();
    pivot.add(g); g.rotation.set(0, 0, -Math.PI / 2); pivot.rotation.set(0.35, -0.25, 0);
    if (w.dual) { const o = (w.off || w.build)(); o.rotation.set(0, 0, -Math.PI / 2); o.position.set(-0.12, -0.08, -0.1); pivot.add(o); }
    pivot.traverse((o) => o.layers.enableAll());
    sc.add(pivot); pivot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(pivot), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const k = Math.min(2.7 / Math.max(size.x, 1e-3), 0.86 / Math.max(size.y, 1e-3));
    pivot.scale.setScalar(k); pivot.position.copy(c).multiplyScalar(-k);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);   // flip
    ctx.putImageData(img, 0, 0);
    thumbs.push(cv.toDataURL());
    sc.remove(pivot);
  }
  renderer.setRenderTarget(prevRT); renderer.setClearColor(prevCol, prevClear);
  rt.dispose();
  return thumbs;
}
const heroName = (key) => (HERO_LIST.find((H) => H.key === key) || {}).name || '';
function arsenalCols() { return CATS.map((_, c) => ARSENAL.filter((w) => w.cat === c)); }
function buildArsenal() {
  const T = weaponThumbs(), cur = loadout.weapon[state.hero], me = HERO_LIST[state.hero].key;
  $('aCols').innerHTML = arsenalCols().map((list, c) => `<div class="acol${aCat === c ? ' pick' : ''}"><h4><i>${c + 1}</i>${CATS[c].toUpperCase()}</h4>` +
    list.map((w, j) => `<button class="tile${w.id === cur ? ' cur' : ''}${w.id === aHover ? ' hov' : ''}" data-id="${w.id}"><span class="k">${j + 1}</span>` +
      `<span class="own">${w.owner === me ? '★ ' : ''}${heroName(w.owner).toLowerCase()}</span><img src="${T[w.id]}" alt=""><b>${w.name}</b></button>`).join('') + '</div>').join('');
  for (const b of $('aCols').querySelectorAll('.tile')) {
    b.onmouseenter = () => { aHover = +b.dataset.id; arsenalDetails(aHover); };
    b.onclick = () => pickArsenal(+b.dataset.id);
  }
  arsenalDetails(aHover >= 0 ? aHover : cur);
}
function arsenalDetails(id) {
  const w = ARSENAL[id], st = arsenalInfo[id];
  if (!w) return;
  const melee = arsenalInfo.filter((x) => !x.gun);
  const mx = (f, list = arsenalInfo) => Math.max(1e-6, ...list.map(f));
  const bar = (label, v, max, txt) => `<div class="stat"><span>${label}</span><i><u style="width:${Math.round(100 * Math.min(1, v / max))}%"></u></i><em>${txt}</em></div>`;
  let html = `<img src="${thumbs[id]}" alt=""><h3>${w.name}</h3><div class="cat">${CATS[w.cat].toUpperCase()} · родное оружие: ${heroName(w.owner)}</div>`;
  if (st) {
    html += bar('Урон', st.dmg, mx((x) => x.dmg), Math.round(st.dmg));
    html += bar(st.gun ? 'Приклад' : 'Тяжёлый удар', st.heavy, mx((x) => x.heavy), Math.round(st.heavy));
    html += bar(st.gun ? 'Выстрелов/с' : 'Ударов/с', st.rate, mx((x) => x.rate), st.rate.toFixed(1));
    html += st.gun ? bar('Дальность', st.reach, mx((x) => x.reach), st.reach + ' м') : bar('Досягаемость', st.reach, mx((x) => x.reach, melee), st.reach + ' м');
    html += bar('Подвижность', st.move - 0.8, 0.3, Math.round(st.move * 100) + '%');
    html += `<p>✦ ${st.special || '—'}<br><small>${st.gun ? 'ПКМ — прицел, ЛКМ — выстрел, U — приклад' : st.two ? 'двуручное: щит не держит' : (w.dual ? 'парное' : 'одноручное')}</small></p>`;
  }
  $('aInfo').innerHTML = html;
}
function pickArsenal(id) {
  setWeapon(state.hero, id);
  closeArsenal();
}
function openArsenal() {
  if (gameMode !== 'play') return;
  if (arsenalOpen) { closeArsenal(); return; }
  arsenalOpen = true; aCat = -1; aHover = -1; aimHeld = false;
  if (document.pointerLockElement) document.exitPointerLock();
  $('arsenal').classList.add('on'); $('pause').classList.remove('on');
  buildArsenal();
}
function closeArsenal() {
  if (!arsenalOpen) return;
  arsenalOpen = false;
  $('arsenal').classList.remove('on');
  if (!isTouch) lockPointer();
}
function arsenalKey(e) {
  if (e.code === 'Escape' || e.code === 'KeyG' || e.code === 'KeyB') { closeArsenal(); return; }
  const d = /^(Digit|Numpad)([1-9])$/.exec(e.code);
  if (!d) return;
  const n = +d[2] - 1, cols = arsenalCols();
  if (aCat < 0) { if (n < cols.length) { aCat = n; aHover = cols[n][0].id; buildArsenal(); } }
  else if (n < cols[aCat].length) pickArsenal(cols[aCat][n].id);
}
$('aClose').onclick = () => closeArsenal();
$('arsenal').addEventListener('click', (e) => { if (e.target.id === 'arsenal') closeArsenal(); });
const heroMetal = () => HERO_LIST[state.hero].metal;
function curSpin() { return state.actKind === 2 && curW().spin ? 1 : 0; }
function curThrust() { return state.actKind === 2 && curW().thrust ? 1 : 0; }
net.onState = (id, nick, a) => {
  const kind = Math.abs(a[13] | 0) % NH, weapon = a[14] | 0, armor = a[15] | 0;
  let r = remotes.get(id);
  if (r) r.id = id;
  if (r && (r.kind !== kind || r.armor !== armor)) { dropRemote(id); r = null; }
  if (!r) { r = makeRemote(kind, armor); r.id = id; remotes.set(id, r); updateNetHud(); }
  if (r.weapon !== weapon) { equip(r.rig, weapon); r.weapon = weapon; }
  if (r.nick !== nick) { r.nick = nick; r.tag.textContent = nick; updateNetHud(); }
  r.target.set(a[0], a[1], a[2]);
  if (!r.pos) r.pos = r.target.clone();
  r.tyaw = a[3];
  r.s = { speed: a[4], walk: a[5], attackT: a[6], attackDir: a[7], attackDur: a[8], air: a[9] > 0.5, vy: a[10], landT: a[11],
    dash: a[12] > 0.5, hp: a[16], down: a[17] > 0.5, hurtT: a[18], depth: a[19],
    block: a[20] > 0.5, dodgeT: a[21], actKind: a[22] | 0, energy: a[23], stun: a[24] > 0.5, spin: a[25] > 0.5, thrust: a[26] > 0.5,
    sit: ((a[27] | 0) & 1) > 0, aim: ((a[27] | 0) & 2) > 0 };
  // their campfire, in their own flame colour
  if (r.hue === null || Math.abs(r.hue - a[31]) > 0.001) { r.hue = a[31]; if (r.fire) { r.fire.dispose(); r.fire = null; } }
  if (a[29] > -900) {
    if (!r.fire) { r.fire = new Campfire(scene, r.hue, false); r.fire.setPointMaterial(pMat); }
    r.fire.place(a[28], a[29], a[30]);
  }
  r.dragon = { mode: a[32], p: new THREE.Vector3(a[33], a[34], a[35]), v: new THREE.Vector3(a[36], a[37], a[38]) };
  const ol = [];
  for (let i = 39, k = 0; i + 2 < a.length; i += 3, k++) ol.push(k, a[i], a[i + 1], a[i + 2]);
  syncOrbs(ol, 'r' + id + ':');
  r.walk0 = a[5]; r.tWalk = performance.now();
};
net.onAction = (id, a) => {
  if (netAction(id, a)) return;
  const r = remotes.get(id);
  if (!r || !r.pos) return;
  const d = Math.hypot(r.pos.x - state.x, r.pos.z - state.z), vol = Math.max(0, 1 - d / 40);
  if (a[0] === 'slash') {
    spawnSlash(r.rig, a[1], a[2], a[3]);
    if (vol > 0) sound.play(HERO_LIST[r.kind].metal ? 'whoosh_m' : 'whoosh_s', 0.8 * vol, 1.0);
    for (let k = -1.2; k <= 1.2; k += 0.3) trample(r.pos.x + Math.sin(r.yaw + k) * 1.4, r.pos.z + Math.cos(r.yaw + k) * 1.4, 0.6, Math.sin(r.yaw + k), Math.cos(r.yaw + k), 0.9, false);
  } else if (a[0] === 'land') {
    if (vol > 0) sound.play('land_grass', 0.6 * vol);
    trample(r.pos.x, r.pos.z, 1.1, 0, 0, 1, true);
  } else if (a[0] === 'dash') {
    if (vol > 0) sound.play('swoosh', 0.5 * vol, 1.25);
  } else if (a[0] === 'atk') {
    attackFx(r.rig, a.slice(1), r.pos.x, r.pos.z, r.yaw, false);
  } else if (a[0] === 'slam') {
    shockwave(a[1], a[2]);
  } else if (a[0] === 'clang') {
    if (vol > 0) sound.play('impact_metal', 0.7 * vol, 1.1);
    burst(r.pos.x, r.pos.y + 1.2, r.pos.z, 18, 2.2, 1.8, 1.0, 4, 0.05);
  }
};
// actions that do not need the sender to be visible yet
function netAction(id, a) {
  const me = net.myActorNr();
  if (a[0] === 'shot') { if (a.length >= 8 && a.slice(1, 8).every(Number.isFinite)) shotFx(a.slice(1, 8), false); return true; }
  if (a[0] === 'hit' && a[1] === me) {
    // [hit, target, dmg, kx, kz, stun, kind, ax, az]
    pendingEvents.push(`dmg:${a[2]}:${a[3]}:${a[4]}:${a[5]}:${id}:${a[7]}:${a[8]}`);
  } else if (a[0] === 'parried' && a[1] === me) {
    pendingEvents.push('stagger');
    toast('Ваш удар парирован!');
  } else if (a[0] === 'taken') {
    pendingEvents.push('taken:' + a[1]);
    takeCrystal(a[1]);
  } else if (a[0] === 'kill') {
    const killer = a[1] === me ? (net.nick || 'Вы') : (remotes.get(a[1])?.nick || 'кто-то');
    if (a[1] === me) saver.stat('wins');
    const victim = remotes.get(id)?.nick || 'игрок';
    feed(`${killer} победил ${victim}`);
  } else return false;
  return true;
}
net.onLeave = (id) => dropRemote(id);
net.onStatus = () => updateNetHud();
function updateNetHud() {
  const el = $('net');
  if (net.status === 'online') {
    el.textContent = `онлайн · комната «${net.room}» · игроков: ${remotes.size + 1}`;
    el.className = 'on';
    $('players').innerHTML = [`<b>${escapeHtml(net.nick)}</b> (вы)`, ...[...remotes.values()].map((r) => escapeHtml(r.nick || '…'))].join('<br>');
  } else if (net.status === 'connecting') { el.textContent = net.lastText || 'подключение…'; el.className = 'wait'; el.title = net.lastReason || ''; }
  else if (net.status === 'error') { el.textContent = 'онлайн недоступен: ' + (net.lastText || ''); el.className = 'err'; }
  else { el.textContent = net.available ? 'офлайн' : ''; el.className = ''; }
}
const escapeHtml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let wasOnline = false;
net.onStatus = (st, text) => {
  net.lastText = text; updateNetHud();
  if (st === 'online') { toast(wasOnline ? 'Связь восстановлена' : 'Онлайн: комната «' + net.room + '»'); wasOnline = true; }
  else if (st === 'connecting' && wasOnline && net.retries === 1) toast('Связь с сервером потеряна, переподключаюсь…');
};
function updateRemotes(dt, now) {
  for (const [id, r] of remotes) {
    // a player we have not heard from for 10 s left without saying goodbye (lost connection)
    const p = net.players.get(id);
    if (p && performance.now() - p.t > 10000) { net.players.delete(id); dropRemote(id); continue; }
    try { updateRemote(r, dt, now); } catch (e) { console.error('remote update failed', e); }
  }
}
function updateRemote(r, dt, now) {
  const W = innerWidth, H = innerHeight;
  {
    if (!r.pos) return;
    // smooth toward the latest network position (state arrives ~12 times a second)
    r.pos.lerp(r.target, Math.min(1, dt * 10));
    let dy = r.tyaw - r.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); r.yaw += dy * Math.min(1, dt * 10);
    r.rig.root.position.copy(r.pos);
    r.rig.root.rotation.set(r.s.down ? -1.35 : 0, r.yaw, 0);
    if (r.s.down) r.rig.root.position.y += 0.25;
    // keep the walk cycle running between packets
    const since = Math.min(0.25, (performance.now() - (r.tWalk || performance.now())) / 1000);
    const s = { ...r.s, walk: (r.walk0 ?? 0) + (r.s.air ? 0 : (r.s.speed || 0) / 0.8 * since) };
    animate(r.rig, s, now);
    applyRootMotion(r.rig, s, now);
    if (r.fire) r.fire.update(dt, now, r.s.energy ?? 100);
    // their summoned dragon hunts only them – a clone in their colour
    if (r.dragon && r.dragon.mode > 0.5) {
      if (!r.dragonObj) r.dragonObj = new Dragon(scene, r.hue ?? hueFor(r.id ?? 0));
      r.dragonObj.setVisible(true);
      r.dragonObj.update(r.dragon.p, r.dragon.v, dt, now, heightAt);
    } else if (r.dragonObj) r.dragonObj.setVisible(false);
    if ((r.s.speed || 0) > 0.6 && !r.s.air && (r.s.depth || 0) < 0.05) trample(r.pos.x, r.pos.z, 0.6, 0, 0, 0.7, true);
    // name tag above the head
    tmpProj.set(r.pos.x, r.pos.y + 2.35, r.pos.z).project(camera);
    const vis = tmpProj.z < 1 && Math.abs(tmpProj.x) < 1.1 && Math.abs(tmpProj.y) < 1.1 && r.pos.distanceTo(camera.position) < 70;
    r.tag.style.display = vis && cfg.nameTags ? 'block' : 'none';
    if (vis) r.tag.style.transform = `translate(${(tmpProj.x * 0.5 + 0.5) * W}px, ${(-tmpProj.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
  }
}

// =================================================================== input
const keys = new Set();
const CAM_MODES = [
  { name: 'Вид сверху', pitch: 1.18, dist: 14 },
  { name: 'Сверху-сбоку', pitch: 0.62, dist: 8.5 },
  { name: 'Сбоку, за спиной', pitch: 0.2, dist: 5.2, follow: true },
];
const cam = window.AW.cam = { yaw: 0.84, pitch: 0.62, dist: 8.5, tx: 0, ty: 0, tz: 0, init: false, mode: store.get('aw3_cam', 1), lastDrag: 0 };
cam.pitchT = CAM_MODES[cam.mode].pitch; cam.distT = CAM_MODES[cam.mode].dist;
function setCamMode(m) {
  cam.mode = (m + CAM_MODES.length) % CAM_MODES.length; store.set('aw3_cam', cam.mode);
  cam.pitchT = CAM_MODES[cam.mode].pitch; cam.distT = CAM_MODES[cam.mode].dist;
  toast(CAM_MODES[cam.mode].name);
}
const stick = { id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
let drag = null;
addEventListener('pointerdown', () => sound.start(), { once: true });
addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') { if (e.code === 'Enter') { e.target.blur(); } return; }   // typing a name / room
  if (!sound.ctx) sound.start();
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (gameMode === 'menu') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') selectHero(choice - 1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') selectHero(choice + 1);
    if (e.code === 'ArrowUp' || e.code === 'KeyW') setWeapon(choice, loadout.weapon[choice] + 1);
    if (e.code === 'ArrowDown' || e.code === 'KeyS') setSkin(choice, loadout.skin[choice] + 1);
    if (e.code === 'Enter' || e.code === 'Space') startGame();
    return;
  }
  if (gameMode !== 'play') return;
  if (arsenalOpen) { arsenalKey(e); return; }
  const map = { Space: 'jump', KeyK: 'dodge', KeyL: 'dodge' };
  if (map[e.code]) pendingEvents.push(map[e.code]);
  if (e.code === 'KeyJ') strike('light');
  if (e.code === 'KeyU') strike('heavy');
  if (e.code === 'KeyE') strike('special');
  if (e.code === 'KeyC') pendingEvents.push('sit');
  if (e.code === 'KeyT') toggleDay();
  if (e.code === 'KeyX') pendingEvents.push('dragon');
  if (e.code === 'Tab') { e.preventDefault(); $('players').classList.toggle('on'); }
  if (e.code === 'KeyN') { sound.setMuted(!sound.muted); toast(sound.muted ? 'Звук выключен' : 'Звук включён'); }
  if (e.code === 'KeyV') setCamMode(cam.mode + 1);
  if (/^Digit[1-5]$/.test(e.code)) setWeapon(state.hero, loadout.slots[state.hero][+e.code.slice(5) - 1]);
  if (e.code === 'KeyR') setWeapon(state.hero, loadout.weapon[state.hero] + 1);
  if (e.code === 'KeyZ') setSkin(state.hero, loadout.skin[state.hero] + 1);
  if (e.code === 'KeyM') toggleMap();
  if (e.code === 'KeyH') $('help').classList.toggle('hide');
  if (e.code === 'KeyG' || e.code === 'KeyB') openArsenal();
  if (e.code === 'KeyP') setQuality((quality + 1) % QUALITY.length);
  if (e.code === 'KeyO') toggleSettings();
  if (e.code === 'KeyF') { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); }
  if (e.code === 'Escape' && performance.now() - unlockedAt > 250) openMenu();   // first Esc only frees the cursor
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => { cam.distT = Math.max(3.5, Math.min(30, cam.distT * (1 + Math.sign(e.deltaY) * 0.08))); }, { passive: true });

const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
function lockPointer() { if (!isTouch && canvas.requestPointerLock) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* ignore */ } } }
let unlockedAt = 0;
document.addEventListener('pointerlockchange', () => {
  if (!locked()) unlockedAt = performance.now();
  $('pause').classList.toggle('on', gameMode === 'play' && !locked() && !isTouch && !arsenalOpen);
});
$('pause').addEventListener('click', () => { if (gameMode === 'play') { lockPointer(); sound.start(); } });
document.addEventListener('mousemove', (e) => {
  if (!locked() || gameMode !== 'play') return;
  cam.yaw -= e.movementX * 0.0028 * cfg.sens;
  cam.pitchT = Math.max(-0.75, Math.min(1.4, cam.pitchT + e.movementY * 0.0022 * cfg.sens * (cfg.invertY ? -1 : 1)));
  cam.lastDrag = performance.now();
});
canvas.addEventListener('mousedown', (e) => {
  if (gameMode !== 'play') return;
  if (e.button === 2) {
    if (curW().gun) aimHeld = true;                                   // right with a firearm: aim (hold)
    else strike('light');                                              // right button: quick strike
  } else if (e.button === 0) {
    if (!locked()) lockPointer();
    else if (curW().gun) strike('light');                              // left with a firearm: fire
    else strike('heavy');                                              // left: heavy blow
  }
  else if (e.button === 1) { e.preventDefault(); mouseBlock = true; }  // middle: guard
});
canvas.addEventListener('mouseup', (e) => { if (e.button === 1) mouseBlock = false; if (e.button === 2) aimHeld = false; });
let mouseBlock = false, touchBlock = false, touchJump = false, aimHeld = false, aimK = 0;
function aiming() { return gameMode === 'play' && aimHeld && !!curW().gun && !state.down; }
// attacks are aimed where the camera looks
function aimYaw() { return Math.atan2(-Math.sin(cam.yaw), -Math.cos(cam.yaw)); }
function strike(kind) {
  if (gameMode !== 'play') return;
  if (curW().gun && kind !== 'heavy') {
    // shots go where the crosshair points (aiming) or straight ahead of the camera (from the hip)
    const [y, p] = aimHeld ? gunAim() : [aimYaw(), 0.05];
    pendingEvents.push(`${kind}:${y.toFixed(3)}:${p.toFixed(3)}`);
  } else pendingEvents.push(kind + ':' + aimYaw().toFixed(3));
}
canvas.addEventListener('pointerdown', (e) => {
  if (gameMode !== 'play' || e.pointerType === 'mouse') return;
  if (e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.5 && stick.id === null) {
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.dx = stick.dy = 0;
    const s = $('stick'); s.style.display = 'block'; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.firstElementChild.style.transform = '';
    return;
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, mouse: e.pointerType === 'mouse' };
});
addEventListener('pointermove', (e) => {
  if (e.pointerId === stick.id) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const m = Math.hypot(dx, dy), R = 50;
    if (m > R) { dx *= R / m; dy *= R / m; }
    stick.dx = dx / R; stick.dy = dy / R;
    $('stick').firstElementChild.style.transform = `translate(${dx}px, ${dy}px)`;
    return;
  }
  if (drag && e.pointerId === drag.id) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    cam.yaw -= dx * 0.006 * cfg.sens;
    cam.pitchT = Math.max(-0.75, Math.min(1.4, cam.pitchT + dy * 0.004 * cfg.sens * (cfg.invertY ? -1 : 1)));
    cam.lastDrag = performance.now();
  }
});
const endPointer = (e) => {
  if (e.pointerId === stick.id) { stick.id = null; stick.dx = stick.dy = 0; $('stick').style.display = 'none'; }
  if (drag && e.pointerId === drag.id) {
    drag = null;
  }
};
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);
function touchBtn(id, fn) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); fn(); el.classList.add('down'); });
  el.addEventListener('pointerup', () => el.classList.remove('down'));
  el.addEventListener('pointerleave', () => el.classList.remove('down'));
}
touchBtn('bAtk', () => strike('light'));
touchBtn('bHeavy', () => { if (curW().gun) { aimHeld = !aimHeld; toast(aimHeld ? 'Прицел' : 'Прицел убран'); } else strike('heavy'); });
touchBtn('bSpec', () => strike('special'));
{ // block is held, not tapped
  const b = $('bBlock');
  b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); touchBlock = true; b.classList.add('down'); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { touchBlock = false; b.classList.remove('down'); });
}
touchBtn('bDash', () => pendingEvents.push('dodge'));
{ // jump: tap to jump / flap, hold to glide
  const b = $('bJump');
  b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); pendingEvents.push('jump'); touchJump = true; b.classList.add('down'); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { touchJump = false; b.classList.remove('down'); });
}
touchBtn('bX', () => pendingEvents.push('dragon'));
touchBtn('bSit', () => pendingEvents.push('sit'));
touchBtn('bSet', () => toggleSettings());
touchBtn('bT', () => toggleDay());
touchBtn('bM', () => toggleMap());
touchBtn('bE', () => openMenu());
touchBtn('bH', () => $('help').classList.toggle('hide'));
touchBtn('bV', () => setCamMode(cam.mode + 1));
touchBtn('bW', () => openArsenal());

function moveInput() {
  let ix = 0, iy = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iy += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iy -= 1;
  if (stick.id !== null) { ix += stick.dx; iy -= stick.dy; }
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
  return [rx * ix + fx * iy, rz * ix + fz * iy];
}

// =================================================================== UI
let dayTarget = store.get('aw3_day', 0), day = dayTarget;
function toggleDay() { setDay(dayTarget > 0.5 ? 0 : 1); toast(dayTarget ? 'День — солнце' : 'Ночь — луна'); }
let mapOpen = false, mapTimer = 0;
function toggleMap() { mapOpen = !mapOpen; $('map').classList.toggle('on', mapOpen); if (mapOpen) worker.postMessage({ type: 'minimap', size: 120, scale: 6 }); }
function drawMap(img, size) {
  const cv = $('mapc'); cv.width = size; cv.height = size;
  const x = cv.getContext('2d');
  const id = x.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { id.data[i * 4] = img[i * 3]; id.data[i * 4 + 1] = img[i * 3 + 1]; id.data[i * 4 + 2] = img[i * 3 + 2]; id.data[i * 4 + 3] = 255; }
  x.putImageData(id, 0, 0);
  x.fillStyle = HERO_LIST[state.hero].color;
  x.fillRect(size / 2 - 2, size / 2 - 2, 4, 4);
  // camera direction
  x.strokeStyle = '#fff'; x.beginPath(); x.moveTo(size / 2, size / 2);
  x.lineTo(size / 2 - Math.sin(cam.yaw) * 10, size / 2 - Math.cos(cam.yaw) * 10); x.stroke();
}
let toastT = 0;
function toast(s) { const el = $('toast'); el.textContent = s; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 1300); }

function selectHero(i) {
  choice = (i + NH) % NH;
  hero(choice);
  store.set('aw3_hero', choice);
  updateLoadoutUI();
}
function updateLoadoutUI() {
  const H = HERO_LIST[choice];
  $('hName').textContent = H.name;
  $('hName').style.color = H.color;
  $('hDesc').textContent = H.desc;
    $('hDots').innerHTML = HERO_LIST.map((h, k) => `<i style="background:${k === choice ? h.color : ''}"></i>`).join('');
  $('wName').textContent = ARSENAL[loadout.weapon[choice]].name;
  $('aName').textContent = H.skins[loadout.skin[choice]].name;
}
function setDay(d) { dayTarget = d; store.set('aw3_day', d); $('dNight').classList.toggle('sel', !d); $('dDay').classList.toggle('sel', !!d); }
$('nick').value = store.get('aw3_nick', '');
$('room').value = store.get('aw3_room', 'общий');
$('online').checked = store.get('aw3_online', true);
function checkOnline() {
  if (net.available) { $('online').disabled = false; $('onlineNote').textContent = 'все в одной комнате видят друг друга · Tab — список игроков'; return true; }
  $('online').checked = false; $('online').disabled = true;
  $('onlineNote').textContent = !net.appId ? 'нет Photon App ID (js/net-config.js) — обновите страницу: Ctrl+Shift+R'
    : 'Photon не загрузился — отключите блокировщик рекламы для этой страницы и обновите её';
  return false;
}
if (!checkOnline()) {
  // the SDK may have been blocked or cut off: try loading it once more
  const sc = document.createElement('script');
  sc.src = 'js/vendor/photon-realtime.js?v=' + VERSION + '&retry=1';
  sc.onload = () => { if (checkOnline()) $('online').checked = store.get('aw3_online', true); };
  document.head.appendChild(sc);
}
$('dNight').onclick = () => setDay(0);
setTimeout(() => setDay(dayTarget), 0);
$('dDay').onclick = () => setDay(1);
$('wPrev').onclick = () => setWeapon(choice, loadout.weapon[choice] - 1);
$('wNext').onclick = () => setWeapon(choice, loadout.weapon[choice] + 1);
$('aPrev').onclick = () => setSkin(choice, loadout.skin[choice] - 1);
$('aNext').onclick = () => setSkin(choice, loadout.skin[choice] + 1);
$('hPrev').onclick = () => selectHero(choice - 1);
$('hNext').onclick = () => selectHero(choice + 1);
$('heroCard').addEventListener('click', () => startGame());
$('play').addEventListener('click', () => startGame());

function startMenu() {
  gameMode = 'menu';
  cam.tx = state.x; cam.ty = state.y + 1.0; cam.tz = state.z;
  $('loader').style.display = 'none';
  $('menu').classList.add('on');
  saveInfo();
  selectHero(choice);
  // compile every shader now (heroes, dragon, FX…) instead of hitching on first use in play
  try { renderer.compile(scene, camera); } catch (e) { /* not critical */ }
}
function saveInfo() {
  const S = saver.stats();
  $('saveInfo').textContent = `${saver.status} · побед ${S.wins || 0} · кристаллов ${S.crystals || 0} · ${S.minutes || 0} мин`;
}
saver.onStatus = saveInfo;
$('saveExp').onclick = () => {
  const code = saver.exportCode();
  const fallback = () => window.prompt('Скопируйте код сохранения:', code);
  if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => toast('Код сохранения скопирован'), fallback); else fallback();
};
$('saveImp').onclick = () => {
  const code = window.prompt('Вставьте код сохранения (AW3:…):', '');
  if (!code) return;
  if (saver.importCode(code)) { toast('Профиль загружен'); saver.touch(); setTimeout(() => location.reload(), 600); } else toast('Код не подошёл');
};
function openMenu() { if (arsenalOpen) closeArsenal(); saveInfo(); $('storyLabel').textContent = story.label(); if (locked()) document.exitPointerLock(); $('pause').classList.remove('on'); gameMode = 'menu'; $('menu').classList.add('on'); $('hud').classList.remove('on'); $('touch').classList.remove('on'); }
function startGame() {
  gameMode = 'play';
  pendingEvents.push('hero:' + choice, 'weapon:' + loadout.weapon[choice]);
  if (!(state.fireY > -900)) pendingEvents.push('placefire');
  state.hero = choice;
  $('menu').classList.remove('on');
  $('hud').classList.add('on');
  $('touch').classList.add('on');
  $('heroName').textContent = HERO_LIST[choice].name;
  const nick = $('nick').value.trim() || 'Странник', room = $('room').value.trim() || 'общий';
  store.set('aw3_nick', nick); store.set('aw3_room', room); store.set('aw3_online', $('online').checked);
  if ($('online').checked && net.available) {
    if (!net.online || net.room !== room || net.nick !== nick) net.connect(nick, room);
  } else if (net.client) net.disconnect();
  updateNetHud();
  store.set('aw3_story_on', $('storyOn').checked);
  storyOn = $('storyOn').checked && !$('online').checked;
  pendingEvents.push('wings:' + story.wings, 'ice:' + (seasonIdx === 3 ? 1 : 0));
  lockPointer();
  sound.start();
}

// =================================================================== story (offline)
// the highest ground already loaded within r metres of (cx, cz): [x, y, z]
function findPeak(cx, cz, r) {
  let best = null;
  for (const e of chunks.values()) {
    if (!e.heights) continue;
    const x0 = e.cx * CHUNK, z0 = e.cz * CHUNK, N = CHUNK + 1;
    if (Math.hypot(x0 + 16 - cx, z0 + 16 - cz) > r + 24) continue;
    for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) {
      const y = e.heights[j * N + i], x = x0 + i, z = z0 + j;
      if ((!best || y > best[1]) && Math.hypot(x - cx, z - cz) < r) best = [x, y, z];
    }
  }
  return best && best[1] > 4 ? best : null;
}
const story = new Story({
  scene, camera, heightAt, peak: findPeak, state: () => state, push: (e) => pendingEvents.push(e), toast, sound, emit, burst,
  fx: fxBlend, echo: (k) => buildHero(k % NH, 0), animate, dragonMode: () => dragonState.mode,
});
window.AW.story = story;
Object.assign(window.AW, { aim: (v) => { aimHeld = v; }, setOption: (k, v) => setOption(k, v), selectHero: (i) => selectHero(i), setSkin: (i, k) => setSkin(i, k), setWeapon: (i, w) => setWeapon(i, w), saver });
applySeason(true);
for (const [id, name] of [['auto', '◷'], ...SEASONS]) {
  const b = document.createElement('button');
  b.className = 'tog'; b.dataset.s = id; b.textContent = name; b.title = id === 'auto' ? 'по календарю' : name;
  b.onclick = () => { setOption('season', id); toast('Время года: ' + SEASONS[seasonNow()][1]); };
  $('seasonRow').appendChild(b);
}
seasonIdx = -1; applySeason();
let storyOn = false;
$('storyOn').checked = store.get('aw3_story_on', true);
$('storyLabel').textContent = story.label();
$('storyReset').onclick = () => { story.reset(); $('storyLabel').textContent = story.label(); toast('Сюжет начнётся заново'); };

// =================================================================== loop
let last = performance.now(), fpsN = 0, fpsT = 0, chunkT = 0;
const tmpV = new THREE.Vector3();
function frame(nowMs) {
  requestAnimationFrame(frame);
  const frameT0 = performance.now();
  // optional frame cap (saves battery / keeps a laptop cool and steady)
  if (cfg.fpsCap && nowMs - last < 1000 / cfg.fpsCap - 1.5) return;
  const now = nowMs / 1000;
  const dt = Math.min(0.1, (nowMs - last) / 1000);
  last = nowMs;
  shared.uTime.value = now;
  if (!ready) return;
  // ---- logic step in the worker (one request in flight)
  if (!inFlight) {
    const [mx, mz] = gameMode === 'play' ? moveInput() : [0, 0];
    // Shift (or the stick pushed to the edge) = sprint, and a twice-as-high jump
    const sprint = gameMode === 'play' && (keys.has('ShiftLeft') || keys.has('ShiftRight') || (stick.id !== null && Math.hypot(stick.dx, stick.dy) > 0.92));
    const block = gameMode === 'play' && (keys.has('KeyQ') || mouseBlock || touchBlock);
    if (aiming()) { const [ay, ap] = gunAim(); aimPitch = ap; pendingEvents.push(`face:${ay.toFixed(3)}:${ap.toFixed(3)}`); }
    else aimPitch *= 0.8;
    const others = [];
    for (const [id, r] of remotes) if (r.pos && !r.s.down) others.push(id, r.pos.x, r.pos.y, r.pos.z);
    worker.postMessage({ type: 'step', id: ++stepId, dt: Math.min(0.1, now - (frame.lastStep || now)), mx, mz, events: pendingEvents.join(','),
      held: (sprint ? 1 : 0) | (block ? 2 : 0) | (gameMode === 'play' && (keys.has('Space') || touchJump) ? 4 : 0) | (aiming() ? 8 : 0), others });
    frame.lastStep = now;
    pendingEvents = [];
    inFlight = true;
  }
  chunkT += dt;
  if (chunkT > 0.4) { chunkT = 0; updateChunks(state.x, state.z); }
  { const tb = performance.now(); buildSome(cfg.buildMs ?? 4); prof.time('build', performance.now() - tb); }
  if (gameMode === 'loading') { composer.render(); return; }

  // ---- extrapolated hero position
  const lag = Math.min(0.08, now - state.time);
  const hx = state.x + state.vx * lag, hz = state.z + state.vz * lag;
  const hy = state.y + (state.air ? state.vy * lag : 0);
  shared.uHero.value.set(hx, hy, hz);

  // ---- heroes
  const menu = gameMode === 'menu';
  if (!menu) hero(state.hero);
  heroes.forEach((h, i) => {
    if (!h) return;
    const active = menu ? i === choice : i === state.hero;
    h.root.visible = active;
    if (!active) return;
    if (menu) {
      h.root.position.set(state.x, Math.max(heightAt(state.x, state.z) ?? state.y, -0.9), state.z);
      h.root.rotation.y = cam.yaw;
      const t = now % 3.2;
      animate(h, { speed: 0, walk: 0, attackT: t < 0.6 ? t : -1, attackDur: 0.45, attackDir: 1, dash: 0 }, now);
    } else {
      h.root.position.set(hx, hy, hz);
      // the body turns with a soft ease (snappy while striking, so blows still go where aimed)
      const ud = h.root.userData, ry = ud.ry ?? state.yaw;
      ud.ry = ry + Math.atan2(Math.sin(state.yaw - ry), Math.cos(state.yaw - ry)) * (1 - Math.exp(-dt * (state.attackT >= 0 || state.dodgeT >= 0 ? 32 : 13)));
      h.root.rotation.y = ud.ry;
      // knocked down by the dragon: fall on the back, then get up again
      const downK = state.down ? Math.min(1, (h.root.userData.downT = (h.root.userData.downT || 0) + dt) / 0.5) : 0;
      if (!state.down) h.root.userData.downT = 0;
      h.root.rotation.x = -1.35 * downK;
      h.root.position.y += 0.25 * downK;
      state.spin = !!curSpin(); state.thrust = !!curThrust();
      animate(h, state, now);
      applyRootMotion(h, state, now);
    }
  });
  const hh = hero(menu ? choice : state.hero).root.position;
  blob.position.set(hh.x + 0.25, Math.max(heightAt(hh.x, hh.z) ?? hh.y, 0) + 0.04, hh.z + 0.22);
  blob.visible = !menu;
  heroLight.position.set(camera.position.x * 0.25 + hh.x * 0.75, hh.y + 2.4, camera.position.z * 0.25 + hh.z * 0.75);

  // ---- camera
  if (menu) {
    cam.yaw += dt * 0.05;
    // the hero stands in the free "stage" between the logo and the menu controls
    const tall = innerHeight > innerWidth * 1.2;               // phone portrait: the controls take the lower half
    const tdist = tall ? 8.8 : 6.2, tp = 0.22;
    cam.tx += (state.x - cam.tx) * 0.1; cam.ty += (state.y + (tall ? -0.5 : 0.38) - cam.ty) * 0.1; cam.tz += (state.z - cam.tz) * 0.1;
    placeCamera(tdist, tp);
  } else {
    const k = 1 - Math.exp(-dt * 8);
    if (!cam.init) { cam.tx = hx; cam.ty = hy; cam.tz = hz; cam.init = true; }
    const mode = CAM_MODES[cam.mode];
    const lookUp = mode.follow ? 1.35 : 1.0;
    // vertical follow is softer so jumps and landings feel smooth
    const ky = 1 - Math.exp(-dt * (state.air ? 2.2 : 5));
    camDip *= Math.exp(-dt * 5);
    cam.tx += (hx - cam.tx) * k; cam.ty += (hy + lookUp - camDip - cam.ty) * ky; cam.tz += (hz - cam.tz) * k;
    // side view: swing the camera behind the hero while walking
    if (mode.follow && state.speed > 1.0 && performance.now() - cam.lastDrag > 1500 && state.attackT < 0 && !aiming()) {
      const target = state.yaw + Math.PI;
      const d = Math.atan2(Math.sin(target - cam.yaw), Math.cos(target - cam.yaw));
      cam.yaw += d * Math.min(1, dt * 1.6);
    }
    const kc = 1 - Math.exp(-dt * 4);
    cam.pitch += (cam.pitchT - cam.pitch) * kc; cam.dist += (cam.distT - cam.dist) * kc;
    placeCamera(cam.dist, cam.pitch);
    // aiming a firearm: the camera slides over the right shoulder and zooms in
    aimK += ((aiming() ? 1 : 0) - aimK) * (1 - Math.exp(-dt * 10));
    if (aimK > 0.002) {
      const lookN = tmpV.clone(), sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw), p = Math.max(-0.7, Math.min(1.0, cam.pitch));
      const piv = new THREE.Vector3(hx + cy * 0.55, hy + 1.55, hz - sy * 0.55);
      const back = new THREE.Vector3(sy * Math.cos(p), Math.sin(p), cy * Math.cos(p));
      const pos = piv.clone().addScaledVector(back, 2.3);
      const g = heightAt(pos.x, pos.z);
      if (g !== null && pos.y < g + 0.5) pos.y = g + 0.5;
      camera.position.lerp(pos, aimK);
      camera.lookAt(lookN.lerp(piv.clone().addScaledVector(back, -20), aimK));
    }
    const fovT = cfg.fov * (1 - 0.28 * aimK);
    if (Math.abs(camera.fov - fovT) > 0.01) { camera.fov = fovT; camera.updateProjectionMatrix(); }
    $('cross').classList.toggle('on', aimK > 0.6);
    if (shake > 0) { shake = Math.max(0, shake - dt); camera.position.x += (Math.random() - 0.5) * shake * 0.6 * cfg.shake; camera.position.y += (Math.random() - 0.5) * shake * 0.6 * cfg.shake; }
  }
  waterMat.uniforms.uCam.value.copy(camera.position);
  water.position.set(Math.round(camera.position.x / 50) * 50, 0, Math.round(camera.position.z / 50) * 50);
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
  moon.position.copy(camera.position).addScaledVector(MOON, 420);
  CEL.copy(MOON).lerp(SUN, day).normalize();
  sunDisc.position.copy(camera.position).addScaledVector(SUN, 420);
  sunHalo.position.copy(sunDisc.position);
  sunDisc.visible = sunHalo.visible = day > 0.3;
  moon.visible = day < 0.7;
  sunHalo.material.opacity = Math.max(0, (day - 0.3) / 0.7);
  waterMat.uniforms.uMoon.value.copy(CEL);

  // ---- day / night
  day += (dayTarget - day) * Math.min(1, dt * 1.2);
  shared.uDay.value = day;
  updateSeason(dt);
  const fogC = new THREE.Color(0x03060a).lerp(new THREE.Color(0x8fa6b8), day);
  scene.fog.color.copy(fogC); shared.uFogColor.value.copy(fogC);
  scene.fog.density = 0.018 - day * 0.008; shared.uFogDensity.value = scene.fog.density;
  sun.color.set(0xbcd2ff).lerp(new THREE.Color(0xfff0d8), day);
  sun.intensity = 1.9 + day * 2.8;
  shadowSweep();
  updateShadow(hh);
  {
    const k = cfg.detail ? 0.18 + day * 0.75 : 0;
    if (Math.abs(k - heroEnvK) > 0.03) { heroEnvK = k; setHeroEnv(cfg.detail ? heroEnvTex : null, k); }
  }
  // daylight: bright sky dome and warm bounce from the ground, so sunlit and shaded areas read clearly apart
  hemi.intensity = 0.55 + day * 0.75;
  hemi.color.set(0x3a5a7a).lerp(HEMI_DAY_SKY, day);
  hemi.groundColor.set(0x050608).lerp(HEMI_DAY_GND, day);
  heroLight.intensity = 7.0 * (1 - day) + 1.0;
  stars.material.opacity = 1 - day;
  moon.material.color.setScalar(1 - day * 0.4);
  asciiPass.uniforms.uGain.value = (1.0 - day * 0.15) * cfg.asciiGain;

  // ---- FX
  for (let i = slashes.length - 1; i >= 0; i--) {
    const s = slashes[i]; s.t += dt;
    s.m.uniforms.uP.value = Math.min(1, s.t / s.dur);
    s.holder.position.copy(s.rig.root.position); s.holder.position.y += 1.05;
    if (s.t > s.dur) { scene.remove(s.holder); s.m.dispose(); slashes.splice(i, 1); }
  }
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i]; r.t += dt;
    const s = 0.3 + r.t * 2.4; r.o.scale.set(s, 1, s); r.m.uniforms.uK.value = Math.max(0, 1 - r.t / 1.1);
    if (r.t > 1.1) { scene.remove(r.o); r.m.dispose(); ripples.splice(i, 1); }
  }
  for (let i = ghosts.length - 1; i >= 0; i--) {
    const g = ghosts[i]; g.t += dt; g.m.opacity = Math.max(0, 0.6 * (1 - g.t / 0.4));
    if (g.t > 0.4) { scene.remove(g.g); g.m.dispose(); ghosts.splice(i, 1); }
  }
  if (gameMode === 'play' && state.depth > 0.05 && state.speed > 0.5 && Math.random() < dt * 10) {
    emit(hx + (Math.random() - 0.5) * 0.6, 0.05, hz + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5), 1 + Math.random(), (Math.random() - 0.5), 0.5, 0.5, 0.65, 0.9, 0.035, 8, 0.98);
  }
  if (gameMode === 'play' && state.speed > 0.6 && state.depth < 0.05 && !state.air) {
    const m = Math.hypot(state.vx, state.vz) || 1;
    trample(hx, hz, state.dash ? 1.1 : 0.7, state.vx / m, state.vz / m, state.dash ? 1 : 0.8, true);
  }
  decayTrample(dt);
  audioFrame(hx, hz, dt);
  if (cfg.lights > 0) updateLanternLights(hh.x, hh.z, now);
  rim.position.set(hh.x - (camera.position.x - hh.x), hh.y + 6, hh.z - (camera.position.z - hh.z));
  rim.target.position.copy(hh);
  rim.intensity = 0.9 * (1 - day * 0.7);
  if (cfg.trees || true) dragon.update(dragonState.p, dragonState.v, dt, now, heightAt);
  updateOrbs(dt, now);
  { const wa = 0.4 + Math.sin(now * 0.05) * 0.6; clouds.update(dt, hh.x, hh.y, hh.z, Math.cos(wa) * 1.6, Math.sin(wa) * 1.6, day, cfg.clouds); }
  const hunting = dragonState.mode > 0.5 && gameMode === 'play';
  $('parry').classList.toggle('on', hunting);
  if (hunting) $('parry').textContent = `отбито ${state.parried | 0} / 10`;
  $('hpbar').style.width = (state.hp ?? 100) + '%';
  $('stbar').style.width = (state.stamina ?? 100) + '%';
  $('enbar').style.width = (state.energy ?? 100) + '%';
  $('en').classList.toggle('low', (state.energy ?? 100) < 25);
  updateGrassClear();
  if (state.fireY > -900) { myFire.place(state.fireX, state.fireY, state.fireZ); myFire.update(dt, now, state.energy ?? 100); }
  updateCrystals(now);
  $('hp').classList.toggle('low', (state.hp ?? 100) < 35);
  if (gameMode === 'play') net.sendState(dt, packState());
  updateRemotes(dt, now);
  story.setEnabled(storyOn && gameMode === 'play');
  story.update(dt, now);
  if (gameMode !== 'play') $('qArrow').style.display = 'none';
  updatePetals(hh.x, hh.z, dt);
  updateParticles(dt);
  updateFireflies(now, hh.x, hh.z, dt);
  autoTune(dt);
  saver.tick();
  updateTracers(dt);

  if (mapOpen) { mapTimer += dt; if (mapTimer > 1) { mapTimer = 0; worker.postMessage({ type: 'minimap', size: 120, scale: 6 }); } }
  $('coords').textContent = `${Math.round(hx)}, ${Math.round(hz)} · ${day > 0.5 ? 'день' : 'ночь'}`;

  prof.time('js', performance.now() - frameT0);
  renderer.info.reset();
  const tr = performance.now();
  composer.render();
  prof.time('render', performance.now() - tr);
  prof.poll();
  fpsN++;
  if (nowMs - fpsT > 1000) {
    const fps = fpsN * 1000 / (nowMs - fpsT);
    autoResolution(fps);
    $('fps').textContent = Math.round(fps) + ' fps' + (cfg.scale * dynScale < 0.999 ? ` · 3D ${Math.round(cfg.scale * dynScale * 100)}%` : '');
    if ($('settings').classList.contains('on')) $('sFps').textContent = Math.round(fps) + ' fps';
    if (prof.on) {
      const i = renderer.info.render;
      $('prof').textContent = `кадр     ${(1000 / fps).toFixed(1).padStart(6)} мс\n${prof.report()}\n` +
        `вызовов ${i.calls}  треуг. ${(i.triangles / 1000).toFixed(0)}k  линий ${(i.lines / 1000).toFixed(0)}k  точек ${i.points}\n` +
        `участков ${chunks.size}  в очереди ${buildQueue.length}  3D ${scenePass.rt.width}×${scenePass.rt.height}  штрихи ${scenePass.hi.width}×${scenePass.hi.height}`;
    }
    fpsN = 0; fpsT = nowMs;
  }
}

// seasonal air: spring petals, autumn leaves, winter snow (around the camera)
let petalT = 0;
function updatePetals(hx, hz, dt) {
  petalT += dt;
  if (petalT < 0.05) return;
  petalT = 0;
  const u = shared.uSeason.value;
  if (cfg.seasonFx !== false) {
    const k = 0.8 - day * 0.3;
    // snow: soft white flakes falling slowly, a bit of drift with the wind
    for (let i = 0; i < Math.round(u.w * 5); i++) {
      const a = Math.random() * 6.283, r = 2 + Math.random() * 20;
      const x = hx + Math.cos(a) * r, z = hz + Math.sin(a) * r;
      const y = Math.max(heightAt(x, z) ?? state.y, 0) + 7 + Math.random() * 6;
      const b = 0.85 + Math.random() * 0.15;
      emit(x, y, z, 0.3 + Math.random() * 0.3, -0.9 - Math.random() * 0.5, 0.15, 9, b * k, b * k, k * 1.05, 0.04 + Math.random() * 0.025, 0.02, 0.995);
    }
    // autumn leaves: tumbling orange / red / yellow
    if (u.z > 0.2 && Math.random() < u.z * 0.8) {
      const a = Math.random() * 6.283, r = 2 + Math.random() * 16;
      const x = hx + Math.cos(a) * r, z = hz + Math.sin(a) * r;
      const y = Math.max(heightAt(x, z) ?? state.y, 0) + 4 + Math.random() * 4;
      const pal = [[1.0, 0.45, 0.08], [0.95, 0.7, 0.12], [0.8, 0.18, 0.06]][(Math.random() * 3) | 0];
      emit(x, y, z, 0.6 + Math.random() * 0.6, -0.6, 0.3, 8, pal[0] * k, pal[1] * k, pal[2] * k, 0.06, 0.15, 0.99);
    }
  }
  if (!cfg.trees || !cfg.petals || u.w > 0.6) return;
  const near = [];
  for (const e of chunks.values()) if (e.base && e.base.userData.sakura) for (const v of e.base.userData.sakura) if (Math.abs(v.x - hx) < 30 && Math.abs(v.z - hz) < 30) near.push(v);
  if (!near.length) return;
  for (let i = 0; i < 2 + Math.round(u.x * 3); i++) {
    if (u.z > 0.5 && i > 0) break;
    const v = near[(Math.random() * near.length) | 0];
    const pal = [[1.0, 0.62, 0.78], [1.0, 0.82, 0.9], [0.95, 0.45, 0.65]][(Math.random() * 3) | 0];
    const k = 0.75 - day * 0.35;
    emit(v.x + (Math.random() - 0.5) * 4, v.y + (Math.random() - 0.3) * 1.5, v.z + (Math.random() - 0.5) * 4,
      0.5 + Math.random() * 0.6, -0.1, 0.25 + Math.random() * 0.4, 6 + Math.random() * 3, pal[0] * k, pal[1] * k, pal[2] * k, 0.045, 0.35, 0.995);
  }
}

// automatic quality: drop a level if the frame rate stays low (until the player chooses)
let tuneT = 0, tuneN = 0, tuneSum = 0;
function autoTune(dt) {
  if (!autoQuality || gameMode !== 'play') return;
  tuneT += dt; tuneN++; tuneSum += dt;
  if (tuneT < 4) return;
  const fps = tuneN / tuneSum;
  tuneT = tuneN = tuneSum = 0;
  if (fps < 42 && quality < QUALITY.length - 1) setQuality(quality + 1, true);
  else if (fps >= 42) autoQuality = false;          // settled
}

let stepIdx = 0, audioT = 0, nearWater = 0;
function audioFrame(hx, hz, dt) {
  if (!sound.ready) return;
  audioT += dt;
  if (audioT > 0.25) {                       // how much water is around the hero
    audioT = 0;
    let wet = 0, n = 0;
    for (const r of [5, 11, 18]) for (let a = 0; a < 8; a++) {
      const h = heightAt(hx + Math.cos(a * 0.785) * r, hz + Math.sin(a * 0.785) * r);
      if (h !== null) { n++; if (h < 0) wet += 1 / (1 + r * 0.06); }
    }
    nearWater = n ? Math.min(1, wet / n * 2.2) : 0;
  }
  sound.update(day, nearWater, gameMode === 'play' ? Math.min(1, state.depth * 3) : 0, 0.6);
  if (gameMode !== 'play') return;
  const idx = Math.floor(state.walk);
  if (idx !== stepIdx) {
    stepIdx = idx;
    if (state.speed > 0.6 && !state.dash && !state.air) {
      const h = heightAt(hx, hz) ?? 1;
      const run = state.sprint;
      let name = run ? 'run_grass' : 'step_grass', vol = 0.5;
      if (state.depth > 0.05) { name = 'step_dirt'; vol = 0.25; spawnRipple(hx, hz); }
      else if (h > 28 || (seasonIdx === 3 && h > -0.2)) name = 'step_snow';
      else if (h > 14) name = 'step_rock';
      else if (h < 0.7) name = 'step_dirt';
      const heavy = heroMetal();
      sound.play(name, vol * (heavy ? 1.15 : 1), heavy ? 0.9 : 1.05);
      if (heavy) sound.play('gear', 0.22, 1.0, 0.02);
      else if (idx % 2 === 0) sound.play('cloth', 0.16);
    }
  }
}

// dynamic resolution: lower the 3D render size when the frame rate drops below
// the target, raise it back when there is headroom (the ASCII layer stays sharp)
let resUp = 0;
function autoResolution(fps) {
  if (!cfg.autoRes || gameMode !== 'play') return;
  const target = cfg.fpsCap ? Math.min(cfg.target, cfg.fpsCap - 2) : cfg.target;
  if (fps < target * 0.9 && dynScale > 0.5) { dynScale = Math.max(0.5, dynScale - 0.1); resUp = 0; sizeScene(); }
  else if (fps > target * 1.12 && dynScale < 1) { if (++resUp >= 3) { dynScale = Math.min(1, dynScale + 0.05); resUp = 0; sizeScene(); } }
}

// =================================================================== settings panel (O)
// [key, label, type, min, max, step, fmt | options, hint, tab]
const STABS = [['perf', 'Скорость'], ['gfx', 'Графика'], ['world', 'Мир'], ['ascii', 'ASCII'], ['ctrl', 'Камера'], ['sound', 'Звук'], ['ui', 'Интерфейс']];
const pct = (v) => Math.round(v * 100) + '%';
const SETTINGS = [
  ['scale', 'Разрешение объектов', 'range', 0.35, 1, 0.05, pct, 'Горы, камни и герои всё равно превращаются в символы, поэтому их можно рисовать мельче почти без потери качества. Главный рычаг FPS.', 'perf'],
  ['strokeScale', 'Разрешение травы и эффектов', 'range', 0.5, 1, 0.05, pct, 'Тонкие штрихи травы, листвы, искр и звёзд рисуются отдельно. 100% — самые чёткие.', 'perf'],
  ['autoRes', 'Авто-разрешение', 'check', 0, 0, 0, null, 'Само снижает разрешение объектов, когда FPS ниже цели, и возвращает, когда есть запас.', 'perf'],
  ['target', 'Цель FPS для авто-разрешения', 'range', 30, 120, 5, (v) => v, '', 'perf'],
  ['fpsCap', 'Ограничение FPS', 'select', 0, 0, 0, [[0, 'нет'], [30, '30'], [45, '45'], [60, '60'], [90, '90'], [120, '120']], 'Ровная частота кадров, меньше нагрев ноутбука.', 'perf'],
  ['msaa', 'Сглаживание штрихов (MSAA)', 'select', 0, 0, 0, [[0, 'выкл'], [2, '2×'], [4, '4×']], '', 'perf'],
  ['lights', 'Настоящий свет фонарей', 'range', 0, 4, 1, (v) => v || 'выкл', 'Без него под фонарями лежит дешёвое световое пятно. Каждый точечный свет удорожает всю сцену.', 'perf'],
  ['buildMs', 'Время на постройку участков', 'range', 1, 12, 1, (v) => v + ' мс', 'Сколько миллисекунд кадра можно тратить на новые участки мира. Меньше — плавнее, но мир появляется медленнее.', 'perf'],
  ['dpr', 'Плотность пикселей (Retina)', 'select', 0, 0, 0, [[1, '1×'], [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']], 'Выше — мельче и чётче символы на экранах высокой плотности.', 'perf'],

  ['shadows', 'Тени от солнца и луны', 'select', 0, 0, 0, [[0, 'выкл'], [1024, 'мягкие'], [2048, 'чёткие'], [4096, 'очень чёткие']], 'Настоящие тени героев, деревьев, крон, камней и построек на земле и траве. Днём от солнца, ночью от луны.', 'gfx'],
  ['detail', 'Детализация поверхностей', 'check', 0, 0, 0, null, 'Рельеф и зерно земли, трещины камней, волокна коры, отражения неба на доспехах и клинках.', 'gfx'],
  ['grass', 'Густота травы', 'range', 0.2, 1, 0.05, pct, 'Трава — самая тяжёлая часть сцены.', 'gfx'],
  ['baseR', 'Дальность прорисовки', 'range', 2, 4, 1, (v) => (v * 32) + ' м', '', 'gfx'],
  ['wind', 'Ветер в траве', 'check', 0, 0, 0, null, '', 'gfx'],
  ['trees', 'Деревья', 'check', 0, 0, 0, null, '', 'gfx'],
  ['petals', 'Лепестки сакуры', 'check', 0, 0, 0, null, '', 'gfx'],
  ['clouds', 'Облака', 'range', 0, 45, 1, (v) => v, '', 'gfx'],
  ['fireflies', 'Светлячки', 'range', 0, 110, 5, (v) => v, '', 'gfx'],
  ['particles', 'Искры и частицы', 'range', 0.2, 1, 0.1, pct, '', 'gfx'],
  ['bloomMode', 'Свечение (bloom)', 'select', 0, 0, 0, [['off', 'выкл'], ['fast', 'быстрое'], ['quality', 'качественное']], '«Быстрое» почти не отличается на вид и в несколько раз дешевле.', 'gfx'],
  ['bloomK', 'Сила свечения', 'range', 0, 2, 0.1, pct, '', 'gfx'],

  ['season', 'Время года', 'select', 0, 0, 0, [['auto', 'по календарю'], ['spring', 'весна'], ['summer', 'лето'], ['autumn', 'осень'], ['winter', 'зима']], 'Меняет цвета травы, листвы, земли и воды: весной цветение, осенью золото и багрянец, зимой снег, лёд на реках и голые деревья. По льду можно ходить.', 'world'],
  ['seasonFx', 'Снег и листопад', 'check', 0, 0, 0, null, 'Падающие снежинки зимой и листья осенью.', 'world'],

  ['cellIdx', 'Размер символов', 'select', 0, 0, 0, [[0, 'крошечные'], [1, 'мелкие'], [2, 'средние'], [3, 'крупные'], [4, 'очень крупные'], [5, 'огромные']], 'Мельче — детальнее, крупнее — больше «ASCII» и чуть быстрее.', 'ascii'],
  ['asciiGain', 'Яркость символов', 'range', 0.6, 1.6, 0.05, pct, '', 'ascii'],
  ['asciiContrast', 'Контраст', 'range', 0.6, 1.6, 0.05, pct, '', 'ascii'],
  ['asciiSat', 'Насыщенность цвета', 'range', 0.6, 2, 0.05, pct, '', 'ascii'],
  ['asciiBg', 'Подложка клеток', 'range', 0, 0.35, 0.01, pct, 'Цветной фон под символом. 0 — чёрный фон, символы «висят» в темноте.', 'ascii'],
  ['edges', 'Контурные символы | / - \\', 'check', 0, 0, 0, null, '', 'ascii'],

  ['fov', 'Угол обзора', 'range', 30, 75, 1, (v) => v + '°', '', 'ctrl'],
  ['sens', 'Чувствительность мыши / пальца', 'range', 0.3, 2.5, 0.05, pct, '', 'ctrl'],
  ['invertY', 'Инвертировать вертикаль', 'check', 0, 0, 0, null, '', 'ctrl'],
  ['shake', 'Тряска камеры', 'range', 0, 1.5, 0.1, pct, '', 'ctrl'],

  ['volMaster', 'Общая громкость', 'range', 0, 1, 0.05, pct, '', 'sound'],
  ['volFx', 'Удары и шаги', 'range', 0, 1.5, 0.05, pct, '', 'sound'],
  ['volAmb', 'Природа (ветер, вода, сверчки)', 'range', 0, 1.5, 0.05, pct, '', 'sound'],

  ['showFps', 'Показывать FPS', 'check', 0, 0, 0, null, '', 'ui'],
  ['showProf', 'Профайлер (мс по частям кадра)', 'check', 0, 0, 0, null, 'Время GPU и CPU на каждую часть кадра, число вызовов отрисовки. Помогает понять, какая настройка мешает.', 'ui'],
  ['nameTags', 'Имена над игроками', 'check', 0, 0, 0, null, '', 'ui'],
];
const GFX_KEYS = new Set(SETTINGS.filter((r) => ['perf', 'gfx', 'ascii'].includes(r[8])).map((r) => r[0]).concat(['bloomOn']));
let sTab = store.get('aw3_stab', 'perf');
function setOption(key, val) {
  const over = store.get('aw3_over', {});
  over[key] = val;
  delete over.bloomOn;
  store.set('aw3_over', over);
  if (GFX_KEYS.has(key)) autoQuality = false;
  if (key === 'scale') dynScale = 1;
  onResize();
  if (key === 'season') applySeason();
}
function buildSettings() {
  const tabs = $('sTabs');
  tabs.innerHTML = '';
  for (const [id, name] of STABS) {
    const b = document.createElement('button');
    b.textContent = name; b.className = id === sTab ? 'on' : '';
    b.onclick = () => { sTab = id; store.set('aw3_stab', id); buildSettings(); };
    tabs.appendChild(b);
  }
  $('sPresets').style.display = ['perf', 'gfx', 'ascii'].includes(sTab) ? '' : 'none';
  const box = $('sList');
  box.innerHTML = '';
  for (const [key, label, type, min, max, step, fmt, hint, tab] of SETTINGS) {
    if (tab !== sTab) continue;
    const row = document.createElement('label');
    row.className = 'srow';
    const v = cfg[key];
    let input;
    if (type === 'range') {
      input = document.createElement('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = v;
    } else if (type === 'check') {
      input = document.createElement('input'); input.type = 'checkbox'; input.checked = !!v;
    } else {
      input = document.createElement('select');
      for (const [val, txt] of fmt) { const o = document.createElement('option'); o.value = val; o.textContent = txt; if (String(val) === String(v)) o.selected = true; input.appendChild(o); }
    }
    const out = document.createElement('b');
    const show = () => { out.textContent = type === 'range' ? fmt(+input.value) : ''; };
    show();
    input.addEventListener('input', () => {
      const val = type === 'check' ? input.checked : type === 'select' && typeof fmt[0][0] === 'string' ? input.value : +input.value;
      show();
      setOption(key, val);
    });
    const lab = document.createElement('span');
    lab.textContent = label;
    if (hint) { const sm = document.createElement('small'); sm.textContent = hint; lab.appendChild(sm); }
    row.append(lab, input, out);
    box.appendChild(row);
  }
  if (sTab === 'ui') {
    const r = document.createElement('div'); r.className = 'srow';
    const b = document.createElement('button'); b.className = 'link'; b.textContent = 'сбросить все настройки';
    b.onclick = () => { store.set('aw3_over', {}); autoQuality = true; dynScale = 1; onResize(); buildSettings(); toast('Настройки сброшены'); };
    r.appendChild(b); box.appendChild(r);
  }
}
function toggleSettings(open = !$('settings').classList.contains('on')) {
  $('settings').classList.toggle('on', open);
  if (open) { buildSettings(); if (locked()) document.exitPointerLock(); }
}
$('sClose').onclick = () => toggleSettings(false);
document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => { setQuality(+b.dataset.preset); buildSettings(); }));
$('openSettings').onclick = () => toggleSettings(true);

function placeCamera(dist, pitchIn) {
  // below the lowest orbit angle the camera stops sinking and looks up at the sky instead
  const pitch = Math.max(pitchIn, 0.1);
  const lookUp = Math.max(0, 0.1 - pitchIn);
  camera.position.set(
    cam.tx + Math.sin(cam.yaw) * Math.cos(pitch) * dist,
    cam.ty + Math.sin(pitch) * dist,
    cam.tz + Math.cos(cam.yaw) * Math.cos(pitch) * dist);
  const g = heightAt(camera.position.x, camera.position.z);
  if (g !== null && camera.position.y < g + 1.2) camera.position.y = g + 1.2;
  if (camera.position.y < 0.6) camera.position.y = 0.6;
  tmpV.set(cam.tx, cam.ty + Math.tan(Math.min(lookUp * 1.6, 1.2)) * dist, cam.tz);
  camera.lookAt(tmpV);
}

(async () => {
  try { await document.fonts.load('700 20px "JetBrains Mono"'); } catch (e) { /* fallback font */ }
  onResize();
  requestAnimationFrame(frame);
})();
