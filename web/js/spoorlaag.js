// Het spoor en de stippen in 3D, als eigen WebGL-laag. Het hele spoor staat één keer op de grafische chip;
// per beeld verandert alleen het getal 'nu'. Zo kost afspelen bijna geen rekenwerk en schuift er niets door de kaart heen.
import { ML, speeds } from './map.js';
import { toLon, toLat } from './geo.js';
import { EXAG } from './film.js';

const V = `#version 300 es
precision highp float;
uniform mat4 M; uniform vec2 view; uniform vec3 dep; uniform float hw; uniform float k0; 
layout(location=0) in vec3 a; layout(location=1) in vec4 ca; layout(location=2) in vec3 b; layout(location=3) in vec4 cb;
out vec2 q; flat out float len; flat out float k; out vec4 col;
void main() {
  vec4 A = M * vec4(a, 1.), B = M * vec4(b, 1.); float e = dep.z * 4.;
  if (A.w < e && B.w < e) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float ta = 0., tb = 1.;
  if (A.w < e) { ta = (e - A.w) / (B.w - A.w); A = mix(A, B, ta); } else if (B.w < e) { tb = (e - A.w) / (B.w - A.w); B = mix(A, B, tb); }
  vec2 pa = A.xy / A.w * view, pb = B.xy / B.w * view, d = pb - pa; len = length(d); d = len > .001 ? d / len : vec2(1., 0.);
  float u = float(gl_VertexID & 1), s = float(gl_VertexID >> 1) * 2. - 1., r = hw + 1.;
  vec2 p = mix(pa, pb, u) + d * (u * 2. - 1.) * r + vec2(-d.y, d.x) * s * r;
  q = vec2(mix(-r, len + r, u), s * r);
  float w = mix(A.w, B.w, u), wd = max(w - dep.z * 22. - w * .008, w * .2); // iets naar je toe, anders zakt de lijn in de helling weg
  gl_Position = vec4(p / view, dep.x + dep.y / wd, 1.);
  k = k0 + float(gl_InstanceID); col = mix(ca, cb, u);
}`;
const F = `#version 300 es
precision highp float;
uniform float hw, now, side; uniform vec4 flat_;
in vec2 q; flat in float len; flat in float k; in vec4 col; out vec4 o;
void main() {
  float d = length(vec2(max(max(-q.x, q.x - len), 0.), q.y)), t = k + (len > .001 ? clamp(q.x / len, 0., 1.) : 0.);
  if ((t - now) * side > 0.) discard;
  float al = clamp(hw + .5 - d, 0., 1.); vec4 c = flat_.a > 0. ? vec4(flat_.rgb, 1.) : vec4(col.rgb, 1.);
  bool lift = col.a < .5; if (flat_.a == 0. && lift || flat_.a > 0. && flat_.a < .5 && !lift) discard; // lift: wit met zwarte rand, zonder snelheidskleur
  if (al <= 0.) discard;
  o = c * al;
}`;
const DV = `#version 300 es
precision highp float;
uniform vec2 at, view; uniform float r, z; out vec2 p;
void main() { p = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.; gl_Position = vec4((at + p * r) / view, z, 1.); }`;
const DF = `#version 300 es
precision highp float;
uniform float r, alpha; uniform vec3 fill, ring, rim; in vec2 p; out vec4 o;
void main() {
  float d = length(p) * r, n = r / 15.;
  vec3 c = mix(fill, ring, clamp(d - 7.6 * n + .5, 0., 1.)); c = mix(c, rim, clamp(d - 11.4 * n + .5, 0., 1.));
  float a = clamp(r - .5 - d, 0., 1.) * alpha; if (a <= 0.) discard; o = vec4(c * a, a);
}`;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
let RAMP = [];
/** Vloeiende kleur bij een snelheid in m/s, zelfde schaal als op de dagkaart. */
export function tint(v) {
  const s = v * 3.6; let i = 0; while (i < RAMP.length - 2 && s > RAMP[i + 1][0]) i++;
  const f = Math.max(0, Math.min(1, (s - RAMP[i][0]) / (RAMP[i + 1][0] - RAMP[i][0])));
  return RAMP[i][1].map((c, j) => Math.round(c + (RAMP[i + 1][1][j] - c) * f));
}

export class TrackLayer {
  /** ghost: de andere rit in een race, wit met zwarte rand. step: elke zoveelste seconde een punt; voor een hele dag van veraf is 5 net zo mooi en veel lichter. */
  constructor(path, dark, ghost = false, step = 1) {
    this.step = step;
    this.id = ghost ? 'spoor-toen' : 'spoor'; this.ghost = ghost; this.type = 'custom'; this.renderingMode = '3d';
    this.now = 0; this.dots = []; this.dark = dark; this.after = null;
    this.set(path);
  }
  set(path) {
    this.path = path; RAMP = speeds().map(([k, c]) => [k, rgb(c)]); // de gekozen kleuren van nu
    const q = this.step, N = path.n, n = Math.ceil((N - 1) / q) + 1, o = [path.x[N >> 1], path.y[N >> 1]], c = ML.MercatorCoordinate.fromLngLat([toLon(o[0]), toLat(o[1])]);
    this.o = c; this.s = c.meterInMercatorCoordinateUnits();
    const f = new Float32Array(n * 4), u = new Uint8Array(f.buffer), vv = path.v;
    for (let k = 0; k < n; k++) {
      const i = Math.min(N - 1, k * q), m = this.local(path.x[i], path.y[i]);
      f[k * 4] = m[0]; f[k * 4 + 1] = m[1]; f[k * 4 + 2] = path.h ? path.h[i] : path.z[i];
      let v = 0, w = 0; for (let j = Math.max(0, i - 2); j <= Math.min(N - 1, i + 2); j++) { v += vv[j]; w++; }
      u.set([...tint(v / w), path.lift[i] ? 0 : 255], k * 16 + 12);
    }
    this.data = f; this.n = n; this.dirty = true;
  }
  /** Meters ten opzichte van het midden van het spoor; zo blijft het op de chip nauwkeurig. */
  local(x, y) { const c = ML.MercatorCoordinate.fromLngLat([toLon(x), toLat(y)]); return [(c.x - this.o.x) / this.s, (c.y - this.o.y) / this.s]; }
  onAdd(map, gl) {
    this.map = map; this.gl = gl;
    const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(q)); gl.attachShader(p, q); } gl.linkProgram(p); const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), u = {}; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); } return { p, u }; };
    this.line = prog(V, F); this.dot = prog(DV, DF);
    this.buf = gl.createBuffer(); this.vao = gl.createVertexArray(); this.none = gl.createVertexArray(); this.dirty = true;
  }
  onRemove(map, gl) { gl.deleteBuffer(this.buf); gl.deleteVertexArray(this.vao); gl.deleteVertexArray(this.none); gl.deleteProgram(this.line.p); gl.deleteProgram(this.dot.p); }
  /** Matrix van lokale meters naar het scherm. De hoogte schaalt net als het terrein van MapLibre: met de breedtegraad van het midden van de kaart. */
  matrix(m) {
    const c = ML.MercatorCoordinate.fromLngLat(this.map.getCenter()), sz = c.meterInMercatorCoordinateUnits() * EXAG, s = this.s, { x, y } = this.o, r = new Float64Array(16);
    for (let i = 0; i < 4; i++) { r[i] = m[i] * s; r[4 + i] = m[4 + i] * s; r[8 + i] = m[8 + i] * sz; r[12 + i] = m[i] * x + m[4 + i] * y + m[12 + i]; }
    this.m = r;
    // diepte = A + B / afstand; afstand per meter, om lijn en stip een paar meter naar je toe te halen
    const w = [r[3], r[7], r[11]], ww = w[0] ** 2 + w[1] ** 2 + w[2] ** 2, a = (r[2] * w[0] + r[6] * w[1] + r[10] * w[2]) / ww;
    this.dep = [a, r[14] - a * r[15], Math.sqrt(ww)];
  }
  /** Plek op het scherm in css-px, met afstand w (negatief = achter je). */
  project(x, y, h) {
    if (!this.m) return null;
    const [a, b] = this.local(x, y), m = this.m, q = i => m[i] * a + m[4 + i] * b + m[8 + i] * h + m[12 + i], w = q(3), c = this.map.getContainer();
    return { x: (q(0) / w + 1) / 2 * c.clientWidth, y: (1 - q(1) / w) / 2 * c.clientHeight, w, near: w < this.dep[2] * 4 };
  }
  render(gl, args) {
    this.matrix(args.defaultProjectionData.mainMatrix);
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, R = W / this.map.getContainer().clientWidth, L = this.line, D = this.dot, bw = 16;
    if (this.dirty) { gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.STATIC_DRAW); this.dirty = false; }
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.useProgram(L.p); gl.uniformMatrix4fv(L.u.M, false, new Float32Array(this.m)); gl.uniform2f(L.u.view, W / 2, H / 2); gl.uniform3f(L.u.dep, ...this.dep); gl.uniform1f(L.u.now, this.now / this.step);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const N = this.n - 1, cut = Math.max(0, Math.min(N, Math.floor(this.now / this.step)));
    const pass = (from, to, w, side, c) => {
      if (to <= from) return;
      for (const [i, s, t, o] of [[0, 3, gl.FLOAT, 0], [1, 4, gl.UNSIGNED_BYTE, 12], [2, 3, gl.FLOAT, bw], [3, 4, gl.UNSIGNED_BYTE, bw + 12]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, t, t !== gl.FLOAT, bw, from * bw + o); gl.vertexAttribDivisor(i, 1); }
      gl.uniform1f(L.u.k0, from); gl.uniform1f(L.u.hw, w * R); gl.uniform1f(L.u.side, side); gl.uniform4f(L.u.flat_, ...c);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, to - from);
    };
    // gereden: lichte zoom, zwarte rand, dan de snelheidskleur (lift: wit). Nog te gaan: dun. Ander spoor: smaller en wit.
    const black = [.04, .04, .04, 1], white = [1, 1, 1, 1], past = Math.min(N, cut + 1);
    if (this.ghost) { pass(0, past, 3.6, 1, black); pass(0, past, 2, 1, white); } else {
      pass(cut, N, 2.5, -1, black); pass(cut, N, 1.4, -1, [...RAMP[1][1].map(c => c / 255), 1]); // ook dun nooit zwart: dat is een piste
      pass(0, past, 5.9, 1, white); pass(0, past, 4.8, 1, black); pass(0, past, 3.1, 1, [1, 1, 1, .3]); pass(0, past, 3.1, 1, [0, 0, 0, 0]);
    }
    gl.bindVertexArray(this.none);
    gl.useProgram(D.p); gl.uniform2f(D.u.view, W / 2, H / 2);
    for (const d of this.dots) {
      const [a, b] = this.local(d.x, d.y), m = this.m, q = i => m[i] * a + m[4 + i] * b + m[8 + i] * d.h + m[12 + i], w = q(3);
      if (w < this.dep[2] * 4) continue;
      const wd = Math.max(w - this.dep[2] * 40 - w * .02, w * .2);
      gl.uniform2f(D.u.at, q(0) / w * W / 2, q(1) / w * H / 2); gl.uniform1f(D.u.r, (d.r || 15) * R); gl.uniform1f(D.u.z, this.dep[0] + this.dep[1] / wd);
      gl.uniform3f(D.u.fill, ...rgb(d.fill).map(c => c / 255)); gl.uniform3f(D.u.ring, .04, .04, .04); gl.uniform3f(D.u.rim, 1, 1, 1);
      gl.disable(gl.DEPTH_TEST); gl.uniform1f(D.u.alpha, .4); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // achter een berg zie je hem zwak
      gl.enable(gl.DEPTH_TEST); gl.uniform1f(D.u.alpha, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
    this.after?.();
  }
}
