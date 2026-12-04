// ASCII post-process: turns the rendered 3D scene into characters.
//
// The scene render target carries a "class" in its alpha channel:
//   a = 0   raw pixels (grass / foliage strokes, sky, glow FX) – passed through
//   a = 0.5 water – water glyph set (~ - o 0 …)
//   a = 1   solid objects – brightness ramp + contour glyphs (| \ - /)
//
// Two passes keep it cheap on integrated GPUs:
//   1. cell pass: one fragment per character cell averages the scene (6 taps)
//      into a tiny (cols x rows) texture;
//   2. glyph pass: every pixel reads its cell and 4 neighbours with texelFetch
//      (instead of re-averaging 30 samples per pixel).
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const RAMP = " .'`,:;-~=+*ox%e#&8@M";   // 21 steps: finer shading between dark and bright
export const EDGES = "|\\-/";
export const WATER = " .-~=oO0@";
export const GLYPHS = RAMP + EDGES + WATER;

export function makeAtlas(cw, ch) {
  const n = GLYPHS.length;
  const cv = document.createElement('canvas');
  cv.width = cw * n; cv.height = ch;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `700 ${Math.max(4, Math.round(ch * 0.92))}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
  for (let i = 0; i < n; i++) {
    const c = GLYPHS[i];
    if (c === ' ') continue;
    x.save();
    x.beginPath(); x.rect(i * cw, 0, cw, ch); x.clip();
    const w = x.measureText(c).width;
    x.translate(i * cw + cw / 2, ch / 2 + ch * 0.05);
    if (w > cw) x.scale(cw / w, 1);
    x.fillText(c, 0, 0);
    x.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const cellMaterial = () => new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2() }, uCell: { value: new THREE.Vector2() } },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uRes, uCell;
    void main(){
      vec2 base = floor(gl_FragCoord.xy) * uCell;
      vec3 acc = vec3(0.0); float wa = 0.0, cls = 0.0;
      for (int j = 0; j < 3; j++) for (int i = 0; i < 2; i++) {
        vec2 p = base + uCell * vec2(0.25 + 0.5 * float(i), 0.2 + 0.3 * float(j));
        vec4 s = texture2D(tDiffuse, p / uRes);
        float w = step(0.25, s.a);
        acc += s.rgb * w; wa += w; cls += s.a * w;
      }
      gl_FragColor = wa < 0.5 ? vec4(0.0) : vec4(acc / wa, cls / wa);
    }`,
});

const glyphMaterial = () => new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: null }, tCells: { value: null }, tGlyph: { value: null }, tStroke: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) }, uCell: { value: new THREE.Vector2(6, 10) },
    uGain: { value: 1.0 }, uEdge: { value: 1.0 }, uContrast: { value: 1.0 }, uSat: { value: 1.35 }, uBg: { value: 0.12 },
  },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tCells, tGlyph, tStroke;
    uniform vec2 uRes, uCell;
    uniform float uGain, uEdge, uContrast, uSat, uBg;
    varying vec2 vUv;
    const float NR = ${RAMP.length}.0;
    const float NE = ${EDGES.length}.0;
    const float NW = ${WATER.length}.0;
    const float NG = ${GLYPHS.length}.0;
    float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
    vec3 glyph(){
      vec4 raw = texture2D(tDiffuse, vUv);
      if (raw.a < 0.25) return raw.rgb;
      vec2 px = vUv * uRes;
      ivec2 cell = ivec2(floor(px / uCell));
      vec2 local = fract(px / uCell);
      vec4 c = texelFetch(tCells, cell, 0);
      if (c.a < 0.25) return raw.rgb * 0.25;
      vec3 col = max(mix(vec3(lum(c.rgb)), c.rgb, uSat), 0.0);
      float L = lum(col) * uGain;
      float l = clamp(pow(L, 0.6 * uContrast), 0.0, 1.0);
      vec3 fg = col / max(lum(col), 0.02) * (0.25 + 0.95 * l);
      fg = mix(fg, col * 1.6, 0.35);
      vec3 bg = col * uBg;
      float idx;
      if (c.a < 0.75) {                       // water keeps its own hue
        idx = NR + NE + floor(clamp(l * 1.15, 0.0, 0.999) * NW);
        vec3 hue = col / max(max(col.r, max(col.g, col.b)), 0.02);
        fg = mix(hue * (0.35 + l), vec3(1.0), smoothstep(0.55, 0.9, l));
        bg = col * 0.4;
      } else {
        idx = floor(clamp(smoothstep(0.07, 1.0, l), 0.0, 0.999) * NR);
        if (uEdge > 0.5) {
          float lr = lum(texelFetch(tCells, cell + ivec2(1, 0), 0).rgb), ll = lum(texelFetch(tCells, cell - ivec2(1, 0), 0).rgb);
          float lu = lum(texelFetch(tCells, cell + ivec2(0, 1), 0).rgb), ld = lum(texelFetch(tCells, cell - ivec2(0, 1), 0).rgb);
          vec2 g = vec2(lr - ll, lu - ld) * uGain;
          if (length(g) > 0.10 + 0.25 * L && l > 0.12) {
            float ang = atan(g.y, g.x);
            float k = mod(floor((ang + 3.14159265 / 8.0) / (3.14159265 / 4.0)) + 8.0, 4.0);
            idx = NR + k;                        // gradient 0 -> '|', 45 -> '\\\\', 90 -> '-', 135 -> '/'
            fg *= 1.15;
          }
        }
      }
      float a = texture2D(tGlyph, vec2((idx + local.x) / NG, local.y)).a;
      return mix(bg, fg, a);
    }
    void main(){
      // full-resolution strokes / FX: alpha 0 = a stroke covers this pixel, otherwise additive light
      vec4 st = texture2D(tStroke, vUv);
      if (st.a < 0.5) { gl_FragColor = vec4(st.rgb, 1.0); return; }
      gl_FragColor = vec4(glyph() + st.rgb, 1.0);
    }`,
});

export class AsciiPass extends Pass {
  constructor() {
    super();
    this.cellMat = cellMaterial();
    this.glyphMat = glyphMaterial();
    this.uniforms = this.glyphMat.uniforms;
    this.cellQuad = new FullScreenQuad(this.cellMat);
    this.quad = new FullScreenQuad(this.glyphMat);
    this.cells = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  }

  configure(resX, resY, cw, ch, atlas) {
    const cols = Math.ceil(resX / cw), rows = Math.ceil(resY / ch);
    this.cells.setSize(cols, rows);
    for (const u of [this.cellMat.uniforms, this.glyphMat.uniforms]) { u.uRes.value.set(resX, resY); u.uCell.value.set(cw, ch); }
    if (this.uniforms.tGlyph.value) this.uniforms.tGlyph.value.dispose();
    this.uniforms.tGlyph.value = atlas;
  }

  render(renderer, writeBuffer, readBuffer) {
    const src = this.source || readBuffer.texture;      // a separate (maybe smaller) scene target
    this.cellMat.uniforms.tDiffuse.value = src;
    renderer.setRenderTarget(this.cells);
    this.cellQuad.render(renderer);
    this.glyphMat.uniforms.tDiffuse.value = src;
    this.glyphMat.uniforms.tCells.value = this.cells.texture;
    this.glyphMat.uniforms.tStroke.value = this.strokes;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}
