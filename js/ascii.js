// ASCII post-process: turns the rendered 3D scene into characters.
//
// The scene render target carries a "class" in its alpha channel:
//   a = 0   raw pixels (grass / foliage strokes, sky, glow FX) – passed through
//   a = 0.5 water – water glyph set (~ - o 0 …)
//   a = 1   solid objects – brightness ramp + contour glyphs (| / - \)
import * as THREE from 'three';

export const RAMP = " .,:-=+*oxe%#&@M";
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

export const AsciiShader = {
  uniforms: {
    tDiffuse: { value: null },
    tGlyph: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uCell: { value: new THREE.Vector2(6, 10) },
    uGain: { value: 1.0 },
    uEdge: { value: 1.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tGlyph;
    uniform vec2 uRes, uCell;
    uniform float uGain, uEdge;
    varying vec2 vUv;
    const float NR = ${RAMP.length}.0;
    const float NE = ${EDGES.length}.0;
    const float NW = ${WATER.length}.0;
    const float NG = ${GLYPHS.length}.0;

    float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
    // weighted sample: only "object" pixels (alpha > .25) contribute
    vec4 cellColor(vec2 cell){
      vec2 base = cell * uCell;
      vec4 acc = vec4(0.0);
      float wa = 0.0, cls = 0.0;
      for (int j = 0; j < 3; j++) for (int i = 0; i < 2; i++) {
        vec2 p = base + uCell * vec2(0.25 + 0.5 * float(i), 0.2 + 0.3 * float(j));
        vec4 s = texture2D(tDiffuse, p / uRes);
        float w = step(0.25, s.a);
        acc.rgb += s.rgb * w; wa += w; cls += s.a * w;
      }
      if (wa < 0.5) return vec4(0.0);
      return vec4(acc.rgb / wa, cls / wa);
    }
    vec3 glyph(float idx, vec2 local, vec3 fg, vec3 bg){
      vec2 uv = vec2((idx + local.x) / NG, local.y);
      float a = texture2D(tGlyph, uv).a;
      return mix(bg, fg, a);
    }
    void main(){
      vec4 raw = texture2D(tDiffuse, vUv);
      if (raw.a < 0.25) { gl_FragColor = vec4(raw.rgb, 1.0); return; }
      vec2 px = vUv * uRes;
      vec2 cell = floor(px / uCell);
      vec2 local = fract(px / uCell);
      vec4 c = cellColor(cell);
      if (c.a < 0.25) { gl_FragColor = vec4(raw.rgb * 0.25, 1.0); return; }
      vec3 col = max(mix(vec3(lum(c.rgb)), c.rgb, 1.35), 0.0);   // a touch more colour
      float L = lum(col) * uGain;
      float l = clamp(pow(L, 0.6), 0.0, 1.0);
      vec3 fg = col / max(lum(col), 0.02) * (0.25 + 0.95 * l);
      fg = mix(fg, col * 1.6, 0.35);
      vec3 bg = col * 0.12;
      float idx;
      if (c.a < 0.75) {                       // water
        idx = NR + NE + floor(clamp(l * 1.15, 0.0, 0.999) * NW);
        fg = mix(vec3(0.35, 0.5, 0.7) * (0.3 + l), vec3(1.0), smoothstep(0.55, 0.9, l));
        bg = col * 0.35;
      } else {
        idx = floor(clamp(smoothstep(0.07, 1.0, l), 0.0, 0.999) * NR);
        // contour glyphs from luminance gradient between neighbouring cells
        float lr = lum(cellColor(cell + vec2(1.0, 0.0)).rgb), ll = lum(cellColor(cell - vec2(1.0, 0.0)).rgb);
        float lu = lum(cellColor(cell + vec2(0.0, 1.0)).rgb), ld = lum(cellColor(cell - vec2(0.0, 1.0)).rgb);
        vec2 g = vec2(lr - ll, lu - ld) * uGain;
        float gm = length(g);
        if (uEdge > 0.5 && gm > 0.10 + 0.25 * L && l > 0.12) {
          float ang = atan(g.y, g.x);              // gradient direction
          float k = mod(floor((ang + 3.14159265 / 8.0) / (3.14159265 / 4.0)) + 8.0, 4.0);
          // gradient 0 -> '|', 45 -> '\\', 90 -> '-', 135 -> '/'
          idx = NR + k;
          fg *= 1.15;
        }
      }
      gl_FragColor = vec4(glyph(idx, local, fg, bg), 1.0);
    }`,
};
