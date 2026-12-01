// Final pass: optional fast bloom + linear -> sRGB output in one place.
//
// 'fast' bloom: bright-pass at 1/4 resolution, then a dual Kawase blur at 1/4 and 1/8
// (4 taps per pass, ~4 tiny passes in total). It replaces UnrealBloomPass (10 passes with
// wide gaussian kernels) + OutputPass for weak GPUs, and looks almost the same on ASCII glyphs.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const target = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });

export class FinalPass extends Pass {
  constructor() {
    super();
    this.mode = 'fast';          // 'off' | 'fast'
    this.strength = 0.55;
    this.threshold = 0.7;
    this.a = target(); this.b = target(); this.c = target(); this.d = target();
    this.bright = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThr: { value: 0.7 } },
      vertexShader: VS,
      fragmentShader: /* glsl */`
        uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThr; varying vec2 vUv;
        vec3 tap(vec2 o){ vec3 c = texture2D(tSrc, vUv + o * uTexel).rgb; float l = max(c.r, max(c.g, c.b)); return c * smoothstep(uThr, uThr + 0.35, l); }
        void main(){ gl_FragColor = vec4((tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25, 1.0); }`,
      depthTest: false, depthWrite: false,
    }));
    this.kawase = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uOff: { value: 0.5 } },
      vertexShader: VS,
      fragmentShader: /* glsl */`
        uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uOff; varying vec2 vUv;
        void main(){
          vec2 o = (uOff + 0.5) * uTexel;
          gl_FragColor = vec4((texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb
            + texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb) * 0.25, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    }));
    this.comp = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, tB1: { value: null }, tB2: { value: null }, uK: { value: 0.5 } },
      vertexShader: VS,
      fragmentShader: /* glsl */`
        uniform sampler2D tSrc, tB1, tB2; uniform float uK; varying vec2 vUv;
        vec3 srgb(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
        void main(){
          vec3 c = texture2D(tSrc, vUv).rgb;
          if (uK > 0.0) c += (texture2D(tB1, vUv).rgb * 0.7 + texture2D(tB2, vUv).rgb * 0.9) * uK;
          gl_FragColor = vec4(srgb(c), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    }));
  }

  setSize(w, h) {
    const q = (k) => [Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))];
    this.a.setSize(...q(4)); this.b.setSize(...q(4)); this.c.setSize(...q(8)); this.d.setSize(...q(8));
  }

  blur(r, src, dst, off) {
    const u = this.kawase.material.uniforms;
    u.tSrc.value = src.texture; u.uOff.value = off; u.uTexel.value.set(1 / src.width, 1 / src.height);
    r.setRenderTarget(dst); this.kawase.render(r);
  }

  render(r, writeBuffer, readBuffer) {
    const on = this.mode === 'fast' && this.strength > 0;
    if (on) {
      const u = this.bright.material.uniforms;
      u.tSrc.value = readBuffer.texture; u.uThr.value = this.threshold;
      u.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
      r.setRenderTarget(this.a); this.bright.render(r);
      this.blur(r, this.a, this.b, 0.5);
      this.blur(r, this.b, this.c, 1.0);
      this.blur(r, this.c, this.d, 1.5);
    }
    const c = this.comp.material.uniforms;
    c.tSrc.value = readBuffer.texture; c.tB1.value = this.b.texture; c.tB2.value = this.d.texture; c.uK.value = on ? this.strength : 0;
    r.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.comp.render(r);
  }
}
