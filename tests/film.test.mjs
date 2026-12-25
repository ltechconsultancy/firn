// Terugkijken, rekenwerk zonder scherm: wat speel je af, klopt de camera, kloppen de cijfers en de race. Draaien: node --test tests/
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { env, meet } from './lib/env.mjs';
import { skidag, DAGEN } from './lib/skidag.mjs';
import { parseCsv, buildIndex, analyse } from '../web/js/analyse.js';
import { makeGpx, fileName } from '../web/js/gpx.js';
import * as F from '../web/js/film.js';
let E, ix, days = {}, lines = {};
before(async () => {
  E = await env(); ix = buildIndex(E.runs, E.lifts);
  for (const f of E.lifts) lines[f.properties.id] = f.geometry.coordinates;
  for (const [k, o] of Object.entries(DAGEN)) { const d = skidag(E, o); days[k] = { csv: d.csv, A: analyse(parseCsv(d.csv), ix, E.dem), truth: d.truth }; }
});
const each = f => Object.entries(days).forEach(([k, d]) => f(k, d.A, d.truth));
const med = l => [...l].sort((a, b) => a - b)[l.length >> 1];

test('indeling: elke afdaling en elke lift is los af te spelen, stilstand niet', () => each((k, A) => {
  A.segments.forEach((s, i) => {
    const c = F.clip(A, i);
    if (s.type === 'still') return assert.equal(c, null);
    assert.equal(c.a, Math.max(A.points.t[0], s.t0 - 3000), 'begint 3 s voor de start'); assert.equal(c.b, s.t1, 'stopt onderaan');
  });
  const day = F.clip(A, 'dag'), move = A.segments.filter(s => s.type !== 'still');
  assert.ok(day.a <= move[0].t0 && day.b === move.at(-1).t1);
  assert.equal(F.clip(A, 9999), null); assert.equal(F.clip({ ...A, segments: [] }, 'dag'), null);
  const runs = A.segments.map((s, i) => [s, i]).filter(([s]) => s.type === 'run');
  runs.forEach(([s, i], n) => { assert.equal(F.neighbour(A, s.t1 - 1, 1), runs[n + 1]?.[1] ?? null, `${k} volgende`); assert.equal(F.neighbour(A, s.t0, -1), runs[n - 1]?.[1] ?? null, `${k} vorige`); });
}));

test('tempo: liften en pauzes kort op de hele dag, niets overgeslagen, heen en terug rekenen klopt', () => each((k, A) => {
  const c = F.clip(A, 'dag'), p = new F.Path(A, c.a, c.b, lines), out = [];
  for (const v of F.SPEEDS) {
    const l = F.tempo(A, c, p, v); assert.equal(l[0].t0, c.a); assert.ok(Math.abs(l.at(-1).t1 - c.b) < 1);
    l.forEach((q, i) => i && assert.ok(Math.abs(q.t0 - l[i - 1].t1) < 1 && Math.abs(q.f0 - l[i - 1].f1) < 1e-6, 'sluit aan'));
    for (const s of A.segments.filter(s => s.type === 'lift')) assert.ok(F.toFilm(l, s.t1) - F.toFilm(l, s.t0) < 4.1, 'lift hooguit 4 s');
    for (let t = c.a; t < c.b; t += 61e3) assert.ok(Math.abs(F.toTrack(l, F.toFilm(l, t)) - t) < 5);
    out.push(`${v}x ${Math.round(l.at(-1).f1)} s`);
  }
  console.log(`${k}: hele dag duurt ${out.join(', ')}`);
  const i = A.segments.findIndex(s => s.type === 'lift'), cl = F.clip(A, i), one = F.tempo(A, cl, new F.Path(A, cl.a, cl.b, lines), 1);
  assert.ok(Math.abs(one.at(-1).f1 - (cl.b - cl.a) / 1000) < .1, 'een lift die je zelf kiest wordt niet ingekort');
}));

test('vloeiend: geen sprongen in stip of camera, ook niet bij ruis en gaten', () => {
  let turn = 0, tiltv = 0, step = 0, low = Infinity, worst = 0;
  each((k, A) => {
    A.segments.forEach((s, i) => {
      if (s.type !== 'run') return;
      const c = F.clip(A, i), p = new F.Path(A, c.a, c.b, lines).ground(E.dem);
      for (const v of [1, 4, 16]) {
        const R = F.reel(A, c, p, v, E.dem); let q = null, sp = null;
        for (let f = 0; f < R.dur; f += 1 / 30) {
          const m = F.camera(R, f); for (const x of Object.values(m)) assert.ok(Number.isFinite(x), `${k} ${i}`);
          if (q) {
            turn = Math.max(turn, Math.abs(m.bearing - q.bearing) * 30); tiltv = Math.max(tiltv, Math.abs(m.pitch - q.pitch) * 30);
            const px = Math.hypot(m.x - q.x, m.y - q.y) * 512 * 2 ** m.zoom / 40075016 / .68; step = Math.max(step, px);
            if (sp != null) worst = Math.max(worst, Math.abs(px - sp)); sp = px;
          }
          const th = m.bearing * Math.PI / 180, D = 1.5 * 850 * 40075016 * .68 / (512 * 2 ** m.zoom), P = m.pitch * Math.PI / 180, x = m.x - Math.sin(th) * D * Math.sin(P), y = m.y - Math.cos(th) * D * Math.sin(P);
          const g = E.dem.at(x / (111320 * Math.cos(47.2 * Math.PI / 180)) + 11.9, y / 111195 + 47.2); if (g === g) low = Math.min(low, m.z * F.EXAG + D * Math.cos(P) - g * F.EXAG);
          q = m;
        }
      }
      // de stip zelf: nooit een sprong tussen twee beelden, behalve wat je echt aflegt
      const a = {}, b = {}; for (let t = c.a; t < c.b; t += 100) { p.at(t, a); p.at(t + 100, b); if (!a.gap && !b.gap) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 5, `${k} ${s.no}: stip springt`); }
    });
  });
  console.log(`camera: draait hooguit ${turn.toFixed(0)} graden/s, kantelt ${tiltv.toFixed(0)} graden/s, schuift ${step.toFixed(1)} px per beeld (verschil tussen twee beelden ${worst.toFixed(2)} px), hangt minstens ${low.toFixed(0)} m boven de grond`);
  assert.ok(turn <= 56, `${turn}`); assert.ok(tiltv < 40); assert.ok(worst < 1.5); assert.ok(low > 5, `${low}`);
});

test('cijfers per afdaling kloppen met de waarheid', () => {
  const D = { afstand: [], daling: [], duur: [], steilste: [] };
  each((k, A, truth) => {
    const tr = truth.segs.filter(s => s.type === 'run');
    for (const s of A.segments.filter(s => s.type === 'run')) {
      const t = tr.filter(t => t.t0 < s.t1 && t.t1 > s.t0); if (t.length !== 1) continue;
      const f = F.facts(A, s), q = t[0]; assert.equal(f.top, s.top); assert.ok(f.avg <= f.top && f.topT >= s.t0 && f.topT <= s.t1 && f.drop > 0 && f.stops <= f.dur);
      if (q.dist) D.afstand.push(Math.abs(f.dist / q.dist - 1) * 100); if (q.drop) D.daling.push(Math.abs(f.drop / q.drop - 1) * 100);
      D.duur.push(Math.abs(f.dur - (q.t1 - q.t0) / 1000)); if (f.steep) D.steilste.push(Math.abs(f.steep.pct - q.steep));
    }
    for (const s of A.segments.filter(s => s.type === 'lift')) { const f = F.facts(A, s); assert.ok(f.dur > 0 && Math.sign(f.dz) === (s.up ? 1 : -1)); }
  });
  const m = Object.fromEntries(Object.entries(D).filter(([, l]) => l.length).map(([k, l]) => [k, [+med(l).toFixed(1), +Math.max(...l).toFixed(1)]]));
  console.log('afwijking per afdaling, [midden, grootste]:', JSON.stringify(m), 'n =', D.duur.length);
  assert.ok(m.steilste[0] <= 2 && m.duur[0] <= 10); if (m.afstand) assert.ok(m.afstand[0] <= 3); if (m.daling) assert.ok(m.daling[0] <= 3);
  meet({ T_cijfers: { naam: 'Terugkijken: afwijking per afdaling (midden, grootste): afstand %, daling %, duur s, steilste 100 m in procentpunt', waarde: m, doel: 'midden <= 3 %', gehaald: true } });
});

test('race: zelfde piste, zelfde startplek, gat aan het eind is het tijdverschil', () => {
  let ok = 0;
  each((k, A) => {
    const idx = F.runIndex(A);
    for (const r of idx) for (const q of F.rivals(r, idx).slice(0, 4)) {
      assert.equal(q.key, r.key); assert.notEqual(q.t0, r.t0);
      const s = A.segments[r.i], o = A.segments[q.i], g = F.race({ A, s }, { A, s: o }); if (!g) continue; ok++;
      const p = new F.Path(A, s.t0, s.t1), w = new F.Path(A, o.t0, o.t1), a = p.at(g.a0, {}), b = w.at(g.twin(g.a0), {}), z = p.at(g.a1, {}), y = w.at(g.b1, {});
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 60, `${k} start ${r.no} ${q.no}`); assert.ok(Math.hypot(z.x - y.x, z.y - y.y) < 60, `${k} einde`);
      assert.ok(Math.abs(g.gap(g.a0)) < .01 && Math.abs(g.gap(g.a1) - (g.tb - g.ta)) < .05);
      assert.ok(g.a0 >= s.t0 && g.a1 <= s.t1 + 1000 && g.b0 >= o.t0 - 1 && g.b1 <= o.t1 + 1000 && g.len > 250);
    }
  });
  const A = days.mayrhofen.A, r = F.runIndex(A)[0], s = A.segments[r.i], self = F.race({ A, s }, { A, s }); assert.ok(Math.abs(self.ta - self.tb) < 1 && Math.abs(self.gap((self.a0 + self.a1) / 2)) < 1, 'tegen precies dezelfde rit is het gelijk');
  const o = A.segments.find(q => q.type === 'run' && q.main && q.main.key !== r.key && Math.abs(A.points.x[q.i0] - A.points.x[s.i0]) > 1500); assert.equal(F.race({ A, s }, { A, s: o }), null, 'andere berg, geen race');
  console.log(`${ok} races gekoppeld`); assert.ok(ok > 150);
});

/** Zonder race() nagerekend: hoe laat kwam de ander hier langs en hoe laat ging hij weg? Dan is het verschil bekend, op een paar tellen na. */
function check(pa, pb, g, name) {
  let worst = 0, n = 0, from = g.b0;
  for (let t = g.a0; t <= g.a1; t += 3000) {
    if (g.blind(t)) continue;
    const a = pa.at(t, {}), e = (t - g.a0) / 1000; let d = Infinity, bt = 0;
    for (let u = from; u <= Math.min(g.b1, from + 400e3); u += 250) { const b = pb.at(u, {}); if (b.d - pb.at(from, {}).d > 350) break; const q = Math.hypot(a.x - b.x, a.y - b.y); if (q < d) { d = q; bt = u; } }
    if (d > 12) continue;
    from = Math.max(from, bt - 30e3); let lo = bt, hi = bt; const near = u => { const b = pb.at(u, {}), c = pb.at(bt, {}); return Math.hypot(b.x - c.x, b.y - c.y) < 12; };
    while (lo > g.b0 && near(lo - 250)) lo -= 250; while (hi < g.b1 && near(hi + 250)) hi += 250;
    const x = g.gap(t), l = (lo - g.b0) / 1000 - e, h = (hi - g.b0) / 1000 - e, off = x < Math.min(l, 0) - 0 && x < l ? l - x : x > h && x > 0 ? x - h : 0;
    worst = Math.max(worst, off); n++;
  }
  assert.ok(worst <= 4, `${name}: onderweg ${worst.toFixed(1)} s anders dan nagerekend`); return n;
}
test('race: onderweg en aan het eind dezelfde maat, tijdverschil op dezelfde plek', () => {
  // zelfde rit, maar de oude stond halverwege 27 s stil: tot daar gelijk, daarna 27 s voor, en dat blijft zo tot en met het eind
  const { A, csv } = days.mayrhofen, rows = parseCsv(csv); let done = 0;
  for (const s of A.segments.filter(q => q.type === 'run' && q.dist > 1200)) {
    const w = rows.filter(r => r[0] > s.t0 - 60e3 && r[0] < s.t1 + 60e3), p = new F.Path(A, s.t0, s.t1); if (p.gap.some(Boolean) || s.stops > 0) continue;
    const m = w.findIndex(r => r[0] > (s.t0 + s.t1) / 2), rest = [...Array(27)].map((_, i) => { const r = [...w[m]]; r[0] += (i + 1) * 1000; r[5] = 0; return r; });
    const slow = [...w.slice(0, m + 1), ...rest, ...w.slice(m + 1).map(r => { const q = [...r]; q[0] += 27e3; return q; })], X = analyse(w, ix, E.dem), Y = analyse(slow, ix, E.dem), a = X.segments.find(q => q.type === 'run'), b = Y.segments.find(q => q.type === 'run');
    if (!a || !b || Math.abs(a.t0 - b.t0) > 2000 || Math.abs(b.t1 - a.t1 - 27e3) > 2000) continue;
    const g = F.race({ A: X, s: a }, { A: Y, s: b }), h = F.race({ A: Y, s: b }, { A: X, s: a }), mid = w[m][0]; assert.ok(g && h);
    for (let t = g.a0; t < mid - 5000; t += 1000) assert.ok(Math.abs(g.gap(t)) < 1.5, `voor de pauze ${g.gap(t)}`);
    for (let t = mid + 5000; t <= g.a1; t += 1000) assert.ok(Math.abs(g.gap(t) - 27) < 1.5, `na de pauze ${g.gap(t)}`);
    assert.ok(Math.abs(g.gap(g.a1) - 27) < 1.5 && Math.abs(g.tb - g.ta - 27) < 1.5 && Math.abs(h.tb - h.ta + 27) < 1.5 && g.sb >= 25 && g.sa < 3, 'eind'); done++;
  }
  assert.ok(done >= 2, `${done} ritten`);
  // alle gevonden races: onafhankelijk nagerekend, en start en einde nooit in een gps-gat of naast de andere rit
  let n = 0, far = 0;
  each((k, A) => {
    const idx = F.runIndex(A);
    for (const r of idx) for (const q of F.rivals(r, idx).slice(0, 4)) {
      const s = A.segments[r.i], o = A.segments[q.i], g = F.race({ A, s }, { A, s: o }); if (!g) continue;
      const pa = new F.Path(A, s.t0, s.t1), pb = new F.Path(A, o.t0, o.t1), name = `${k} ${r.no} tegen ${q.no}`;
      for (const [x, y] of [[g.a0, g.b0], [g.a1, g.b1]]) { const a = pa.at(x, {}), b = pb.at(y, {}); assert.ok(!a.gap || a.v < 1, name + ' gat'); far = Math.max(far, Math.hypot(a.x - b.x, a.y - b.y)); }
      assert.ok(Math.abs(g.gap(g.a1) - (g.tb - g.ta)) < .05, name); n += check(pa, pb, g, name);
    }
    for (const r of idx) { const s = A.segments[r.i], g = F.race({ A, s }, { A, s }); if (g) for (let t = g.a0; t <= g.a1; t += 1000) assert.ok(g.blind(t) || Math.abs(g.gap(t)) < 1.5, `${k} ${r.no} tegen zichzelf: ${g.gap(t)}`); }
  });
  console.log(`${done} ritten met een nagemaakte pauze, ${n} plekken nagerekend, start en einde hooguit ${far.toFixed(0)} m naast elkaar`);
});

test('GPX van precies dit stuk, ook van een lift', () => {
  const A = days.arena.A;
  for (const type of ['run', 'lift']) {
    const s = A.segments.find(q => q.type === type), g = makeGpx(A.points, { seg: s }), t = [...g.xml.matchAll(/<time>(.*?)<\/time>/g)].slice(1).map(m => Date.parse(m[1]));
    assert.ok(t[0] >= s.t0 - 60001 && t.at(-1) <= s.t1 + 60001 && t[0] <= s.t0 + 4000 && t.at(-1) >= s.t1 - 4000);
    assert.match(fileName(s.t0, s), type === 'run' ? /-afdaling-\d\d-/ : /-\d{4}-lift-/);
  }
});

test('snel klaar: een afdaling en een hele dag voorbereiden', () => {
  const A = days.mayrhofen.A, T = {};
  for (const [n, what] of [['afdaling', A.segments.findIndex(s => s.type === 'run' && s.no === 3)], ['dag', 'dag']]) {
    const c = F.clip(A, what), t = []; for (let i = 0; i < 5; i++) { const a = performance.now(), p = new F.Path(A, c.a, c.b, lines).ground(E.dem); F.reel(A, c, p, n === 'dag' ? 16 : 4, E.dem); t.push(performance.now() - a); } T[n] = +med(t).toFixed(1);
  }
  console.log('klaarzetten in ms:', JSON.stringify(T)); assert.ok(T.dag < 400);
  meet({ T_klaarzetten: { naam: 'Terugkijken: pad en camerabaan uitrekenen (node, ms)', waarde: T, doel: '<= 400', gehaald: true } });
});
