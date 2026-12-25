// Video van een afdaling, race of hele dag: elk beeld wordt apart op zijn eigen tijd getekend. Daardoor loopt de video
// vloeiend, ook als de telefoon er langer over doet dan de video duurt.
import { num, km, kmh } from './ui.js';
import { hm } from './live.js';
import * as F from './film.js';
import * as B from './delen-beeld.js';
import { scene, look, PAD as ENDS } from './delen-stuk.js';
import { pick, encoder, SIZES } from './delen-codec.js';

export const FPS = 30, END = 3;
const nap = ms => new Promise(r => setTimeout(r, ms));
export class Stop extends Error {}
/** Even wachten als de app niet in beeld is, en stoppen als er geannuleerd is. */
export async function gate(stop) { if (stop()) throw new Stop(); while (document.hidden) { await nap(300); if (stop()) throw new Stop(); } }

/** Zo hard moet het spoor lopen om in `secs` s film te passen. Langzamer dan echt doet hij niet. */
export function speedFor(A, c, path, secs, real) {
  const len = s => { const p = F.tempo(A, c, path, s, real); return p[p.length - 1].f1; };
  let a = 1, b = 4000; if (len(1) <= secs) return 1;
  for (let i = 0; i < 40; i++) { const m = Math.sqrt(a * b); if (len(m) > secs) a = m; else b = m; }
  return b;
}
/** Hele dag: afdalingen krijgen de meeste tijd, liften een kwart daarvan, stilstaan bijna niets. */
export function dayParts(A, c, secs) {
  const l = []; let from = c.a;
  const add = (t0, t1, k) => { if (t1 > t0) l.push({ t0, t1, w: (t1 - t0) * k, fast: k < 1 }); };
  for (const s of A.segments) { const a = Math.max(from, s.t0), b = Math.min(c.b, s.t1); if (b <= a) continue; add(from, a, .02); add(a, b, { run: 1, lift: .22 }[s.type] ?? .02); from = b; }
  add(from, c.b, .02);
  const sum = l.reduce((x, p) => x + p.w, 0); let f = 0; for (const p of l) { p.f0 = f; f = p.f1 = f + p.w / sum * secs; }
  return l;
}
const PAD = { '9:16': { t: 446, b: 780 }, '4:5': { t: 202, b: 400 }, '1:1': { t: 202, b: 346 } };
const mix = (a, b, k) => { const e = k * k * (3 - 2 * k), m = {}; for (const q of ['x', 'y', 'z', 'pitch', 'zoom', 'pt', 'pb', 'pl', 'pr']) m[q] = (a[q] || 0) + ((b[q] || 0) - (a[q] || 0)) * e; m.bearing = a.bearing + F.wrap(b.bearing - a.bearing) * e; return m; };
const segAt = (A, t) => { const l = A.segments; let i = 0; while (i < l.length - 1 && l[i + 1].t0 <= t) i++; return i; };

/**
 * Alles klaarzetten om beeld i te kunnen tekenen. o: { format, dark, name, mark, secs, all }.
 * Geeft { n, secs, draw(g, i, w, h), close() }.
 */
export async function plan(d, o, w, h, stop) {
  const all = o.all && !d.race, c = look(o), s = await scene(d, all, w, h, o.dark, stop); await B.fonts();
  if (stop()) { s.close(); throw new Stop(); }
  const A = d.A, R = d.race, path = s.path, K = 432 / 1080, main = o.secs - END;
  let parts, reel = null, run;
  if (all) { run = main; parts = dayParts(A, s.c, main); }
  else { const v = speedFor(A, s.c, path, main, !!R); reel = F.reel(A, s.c, path, v, d.T.dem, { height: s.H, real: !!R }); parts = reel.parts; run = reel.dur; }
  const n = Math.round((run + END) * FPS), pad = PAD[o.format], x = { ...d, name: o.name || '', mark: o.mark !== false };
  const wide = all ? s.fit(pad) : null; if (wide) wide.zoom -= .12;
  const last = s.fit(ENDS[o.format], wide && wide.bearing + 14); // de hele dag draait rustig door, dus passend maken voor die richting
  // hoogtelijn over de film, zodat de stip gelijkmatig loopt
  const N = 360, z = new Float64Array(N + 1); let lo = Infinity, hi = -Infinity; for (let i = 0; i <= N; i++) { z[i] = path.at(F.toTrack(parts, i / N * run)).z; lo = Math.min(lo, z[i]); hi = Math.max(hi, z[i]); }
  const prof = k => { const q = Math.max(0, Math.min(N - 1e-6, k * N)), i = Math.floor(q); return .07 + .86 * ((z[i] + (z[i + 1] - z[i]) * (q - i)) - lo) / Math.max(40, hi - lo); };
  const before = []; let sum = 0, down = 0; for (const q of A.segments) { before.push([sum, down]); if (q.type === 'run') { sum += q.dist; down += q.drop; } }
  const seg = all ? null : d.seg, t00 = R ? R.g.a0 : seg?.t0, d0 = seg ? path.at(Math.max(s.c.a, t00)).d : 0, top = seg && !R ? { ...path.at(d.facts.topT), t: d.facts.topT } : null, o1 = {}, o2 = {}; let shown = {}, stamp = -9;
  const cam = f => (all ? { ...wide, bearing: wide.bearing - 16 + 32 * f / (run + END) } : { ...F.camera(reel, Math.min(run, f)), pt: pad.t * K, pb: pad.b * K });
  return {
    n, secs: n / FPS, close: () => s.close(),
    async draw(g, i, W, H, wait) {
      const f = i / FPS, fin = f >= run, t = fin ? s.c.b : F.toTrack(parts, f), q = path.at(t, o1), L = s.lay;
      L.now = fin ? 1e9 : (t - path.a) / 1000; L.dots = all && fin ? [] : [{ x: q.x, y: q.y, h: q.h, fill: c.accent }];
      if (R) { const u = R.g.twin(t), e = R.path.at(u, o2); L.dots.unshift({ x: e.x, y: e.y, h: e.h, fill: '#FFFFFF', r: 13 }); s.old.now = (u - R.path.a) / 1000; }
      let k = cam(f); if (fin) k = mix(k, all ? { ...last, bearing: k.bearing } : last, Math.min(1, (f - run) / 1.4));
      await s.shoot(k, g, W, H, wait);
      g.save(); g.setTransform(W / 1080, 0, 0, W / 1080, 0, 0); const p = new B.Pen(g, 1080, 1080 * H / W, c);
      if (top && (fin || t >= top.t)) { const e = s.spot(top); if (e) { if (Math.hypot(top.x - q.x, top.y - q.y) > 25 || fin) B.dot(g, e.x, e.y, 14, c.accent); B.pin(p, `Top ${kmh(d.facts.top)} km/u`, e.x, e.y); } }
      if (R && !fin) { const a = s.spot(o1), b = s.spot(o2); if (b) B.pin(p, 'Toen', b.x, b.y + 8, { fill: '#FFFFFF', color: '#0A0A0A', below: true }); if (a) B.pin(p, 'Nu', a.x, a.y - 8, { fill: c.accent, color: c.on }); }
      if (fin && f > run + .35) B.finale(p, R ? 'race' : all ? 'dag' : 'afdaling', x);
      else {
        const si = segAt(A, t), at = seg || A.segments[si];
        if (i - stamp >= 3 || i < stamp || fin) { // cijfers tien keer per seconde; sneller lees je toch niet
          stamp = i; const cap = at.type === 'run' ? at.top : 99, inrun = at.type === 'run' ? Math.max(0, Math.min(at.dist, q.d - path.at(at.t0, {}).d)) : 0;
          shown = { v: kmh(Math.min(q.v, cap)), z: num(q.z) + ' m', d: km(Math.max(0, all ? before[si][0] + inrun : q.d - d0)), t: all ? hm(t) : B.mmss(Math.max(0, (t - t00) / 1000)), drop: num(before[si][1] + (at.type === 'run' ? at.drop * inrun / (at.dist || 1) : 0)) + ' m' };
        }
        let note = '', good = false; if (R) { const e = R.g.gap(t); if (!R.g.blind(t)) { good = e > .5; note = Math.abs(e) < .5 ? 'Gelijk' : `${num(Math.abs(e), 1)} s ${e > 0 ? 'voor' : 'achter'}`; } }
        const rest = all && at.type === 'still';
        B.hud(p, x, { kick: all ? `${B.date(s.c.a)}  ${shown.t}` : `${B.date(seg.t0)}  ${R ? 'race' : hm(seg.t0)}`, name: rest ? 'Pauze' : B.title(at), seg: rest ? null : at, who: x.name, note, good,
          list: all ? [[e => e.drop, 'gedaald'], [e => e.d, 'geskied']] : [[e => e.z, 'hoogte'], [e => e.t, 'tijd']], prof }, shown, Math.min(1, f / run));
      }
      g.restore();
    },
  };
}
/** Maakt de video. step(0..1, canvas af en toe), stop() = geannuleerd. Geeft { blob, w, h, secs, kind }. */
export async function film(d, o, { step = () => {}, stop = () => false } = {}) {
  const p = await pick(SIZES[o.format], FPS); if (!p.K) throw Object.assign(new Error('geen encoder'), { log: p.log });
  const { w, h } = p, cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d', { alpha: false }), P = await plan(d, o, w, h, stop), e = await encoder(p).catch(x => { P.close(); throw x; });
  try {
    for (let i = 0; i < P.n; i++) { await gate(stop); await P.draw(g, i, w, h, i ? 2500 : 12000); await e.add(cv, Math.round(i * 1e6 / FPS)); step((i + 1) / P.n * .98, i % 6 === 0 && cv); if (i % 4 === 0) await nap(0); }
    return { blob: await e.film(P.n * 1e6 / FPS), w, h, secs: P.secs, kind: p.kind };
  } finally { P.close(); e.close(); }
}
