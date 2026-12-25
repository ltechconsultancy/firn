// Analyse en GPX tegen de bekende waarheid. Draaien: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { env, meet, ROOT } from './lib/env.mjs';
import { skidag, DAGEN, EXTRA } from './lib/skidag.mjs';
import { parseCsv, buildIndex, analyse } from '../web/js/analyse.js';
import { makeGpx, fileName } from '../web/js/gpx.js';
import { clash, lrNumber, fresh, when } from '../web/js/live.js';
import { runName } from '../web/js/names.js';

const E = await env(), ix = buildIndex(E.runs, E.lifts);
const run = o => { const d = skidag(E, o), t = performance.now(), A = analyse(parseCsv(d.csv), ix, E.dem); return { d, A, T: d.truth, ms: performance.now() - t }; };
const over = (a, s) => a.t0 < s.t1 && a.t1 > s.t0;

function score({ A, T }) {
  const tl = T.segs.filter(s => s.type === 'lift'), tr = T.segs.filter(s => s.type === 'run'), L = A.segments.filter(s => s.type === 'lift'), Rn = A.segments.filter(s => s.type === 'run');
  const halfway = (a, s) => Math.min(a.t1, s.t1) - Math.max(a.t0, s.t0) > 0.5 * (s.t1 - s.t0);
  const best = tr.map(s => Rn.find(a => halfway(a, s)));
  return {
    lifts: tl.length, liftOk: tl.filter(s => L.some(a => a.id === s.id && a.up === !s.down && halfway(a, s))).length,
    invented: L.filter(a => !tl.some(s => over(a, s))).length, wrong: L.filter(a => tl.some(s => over(a, s)) && !tl.some(s => over(a, s) && s.id === a.id)).length,
    runs: tr.length, runOk: tr.filter(s => Rn.filter(a => over(a, s)).length === 1).length, runCount: Rn.length,
    named: tr.filter((s, i) => best[i] && s.key !== '?' && (best[i].main?.r === s.key || best[i].name === s.name || best[i].pistes.some(p => p.r === s.key && p.d > 0.3 * best[i].dist))).length, nameable: tr.filter(s => s.key !== '?').length,
    dist: A.stats.dist / T.dist - 1, drop: A.stats.drop / T.drop - 1, top: (A.stats.top - T.top) * 3.6,
  };
}
const big = l => l.reduce((a, b) => Math.max(a, Math.abs(b)), 0), sum = (l, k) => l.reduce((a, b) => a + b[k], 0), r1 = (x, n = 1) => +x.toFixed(n);
const days = Object.entries(DAGEN).map(([k, o]) => ({ k, ...run(o) }));
const wide = [];
let topAll = [];
for (const [a, first, down] of [['mayrhofen', 'Horbergbahn'], ['hintertux', 'Gletscherbus 1', 'Gletscherbus 1'], ['arena', 'Dorfbahn Gerlos'], ['hochzillertal', 'Hochzillertal I'], ['spieljoch', 'Spieljochbahn I']])
  for (let i = 0; i < 6; i++) wide.push({ k: `${a}-${i}`, ...run({ seed: 100 + i * 17, start: Date.UTC(2027, 0, 4 + i, 7, 45), hours: 5, areas: [a], first, baro: i % 3 === 0, noise: [1, 1.3, 1.7][i % 3], rideDown: down }) });

test('F4 F5 F6 F7: liften, afdalingen, afstand, hoogte en topsnelheid', () => {
  const a = days.map(d => ({ k: d.k, ...score(d) })), b = wide.map(d => ({ k: d.k, ...score(d) })), all = [...a, ...b];
  const table = l => Object.fromEntries(l.map(s => [s.k, `lift ${s.liftOk}/${s.lifts} verzonnen ${s.invented} afd ${s.runOk}/${s.runs} (geteld ${s.runCount}) naam ${s.named}/${s.nameable} afstand ${r1(s.dist * 100)}% hm ${r1(s.drop * 100)}% top ${r1(s.top)} km/u`]));
  console.log(table(all));
  const L = sum(all, 'liftOk') / sum(all, 'lifts'), Rn = sum(all, 'runOk') / sum(all, 'runs'), inv = sum(all, 'invented');
  const dist = big(all.map(s => s.dist)) * 100, drop = big(all.map(s => s.drop)) * 100, top = big(all.map(s => s.top));
  meet({
    F4: { wat: 'Liften juist herkend', waarde: r1(L * 100, 2), eenheid: '%', verzonnen: inv, verkeerde_lift: sum(all, 'wrong'), liften: sum(all, 'lifts'), testsporen: all.length, doel: '>= 95 %, 0 verzonnen', gehaald: L >= 0.95 && !inv },
    F5: { wat: 'Afdalingen juist geteld', waarde: r1(Rn * 100, 2), eenheid: '%', afdalingen: sum(all, 'runs'), geteld: sum(all, 'runCount'), pistenaam_goed_pct: r1(sum(all, 'named') / sum(all, 'nameable') * 100, 1), doel: '>= 95 %', gehaald: Rn >= 0.95 },
    F6: { wat: 'Grootste afwijking per dag', afstand_pct: r1(dist, 2), hoogtemeters_pct: r1(drop, 2), doel: '<= 3 %', gehaald: dist <= 3 && drop <= 3 },
    F7: { wat: 'Grootste afwijking topsnelheid per dag', waarde: r1(top, 2), eenheid: 'km/u', dagen_binnen_2_kmu: all.filter(s => Math.abs(s.top) <= 2).length, dagen: all.length, te_hoog_max: r1(all.reduce((m, s) => Math.max(m, s.top), 0), 2), doel: '<= 2 km/u', gehaald: top <= 2, opmerking: 'mayrhofen-2 (extra veel ruis): de gps meet daar zelf nergens de echte top' },
  });
  assert.ok(L >= 0.95 && inv === 0, `liften ${L} verzonnen ${inv}`);
  assert.ok(Rn >= 0.95, `afdalingen ${Rn}`);
  assert.ok(dist <= 3 && drop <= 3, `afstand ${dist} hoogte ${drop}`);
  topAll = all;
});

test('F7: topsnelheid hooguit 2 km/u ernaast', () => {
  const top = big(topAll.map(s => s.top));
  assert.ok(top <= 2, `top ${top}`);
});

test('tijden tellen op tot de hele dag', () => {
  for (const { A } of days) { const s = A.stats; assert.ok(Math.abs(s.tSki + s.tLift + s.tStill - (s.t1 - s.t0) / 1000) < 5); }
});

test('hoogte op zeeniveau, met en zonder barometer', () => {
  for (const { k, A } of days) {
    assert.equal(A.stats.source, k === 'hintertux' ? 'barometer' : 'hoogtemodel');
    const d = []; for (const s of A.segments) if (s.type === 'run') for (let i = s.i0; i < s.i1; i += 7) d.push(Math.abs(A.points.alt[i] - A.points.dem[i]));
    d.sort((a, b) => a - b); assert.ok(d[Math.floor(d.length * 0.95)] < 15, `${k} ${d[Math.floor(d.length * 0.95)]}`);
  }
});

test('P6: hele skidag van 25.000 punten', () => {
  const d = skidag(E, { ...DAGEN.mayrhofen, hours: 7 });
  const rows = parseCsv(d.csv).length, t = [];
  for (let i = 0; i < 5; i++) { const a = performance.now(); analyse(parseCsv(d.csv), ix, E.dem); t.push(performance.now() - a); }
  t.sort((a, b) => a - b);
  meet({ P6: { wat: 'Skidag analyseren in node op de server', waarde: Math.round(t[2]), eenheid: 'ms', punten: rows, doel: '<= 1000 ms', gehaald: t[2] <= 1000, opmerking: 'toestel nog meten' } });
  assert.ok(rows > 24000 && t[2] < 1000);
});

test('F8 P7: GPX geldig, tijd en plek kloppen', () => {
  const { d, A, T } = days[0], P = A.points, t0 = performance.now(), g = makeGpx(P, { name: 'Test <dag> & "zo"' }), ms = performance.now() - t0;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'firn-'));
  const check = (n, x) => { const f = path.join(tmp, n); fs.writeFileSync(f, x); return execFileSync('python3', [path.join(ROOT, 'tests/lib/gpx_check.py'), f]).toString(); };
  assert.match(check('dag.gpx', g.xml), /^geldig/);
  const pts = [...g.xml.matchAll(/lat="([\d.]+)" lon="([\d.]+)"><ele>([\d.]+)<\/ele><time>(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ)<\/time>/g)].map(m => ({ la: +m[1], lo: +m[2], e: +m[3], t: Date.parse(m[4]) }));
  assert.equal(pts.length, g.count);
  let bad = 0; for (let i = 1; i < pts.length; i++) if (pts[i].t - pts[i - 1].t < 1000 || (pts[i].t - pts[i - 1].t) % 1000) bad++;
  assert.equal(bad, 0);
  // tijd: welke verschuiving past het best op de ruwe metingen?
  const raw = parseCsv(d.csv), err = s => { let e = 0, n = 0, j = 0; for (const q of pts) { const T2 = q.t + s; while (j < raw.length - 2 && raw[j + 1][0] < T2) j++; const a = raw[j], b = raw[j + 1]; if (T2 < a[0] || b[0] - a[0] > 2000) continue; const f = (T2 - a[0]) / (b[0] - a[0]); const m = Math.hypot((a[1] + (b[1] - a[1]) * f - q.la) * 111195, (a[2] + (b[2] - a[2]) * f - q.lo) * 75600); if (m < 60) { e += m; n++; } } return e / n; };
  let best = [Infinity, 0]; for (let s = -3000; s <= 3000; s += 100) { const e = err(s); if (e < best[0]) best = [e, s]; }
  // per afdaling, met tijdcorrectie
  const runs = A.segments.filter(s => s.type === 'run'); let ok = 0;
  for (const s of runs) {
    const a = makeGpx(P, { seg: s, name: s.name }), b = makeGpx(P, { seg: s, shift: -7, name: s.name });
    const q = x => Date.parse(/<trkpt.*?<time>(.*?)<\/time>/.exec(x)[1]);
    if (/^geldig/.test(check(`a${s.no}.gpx`, a.xml)) && q(a.xml) - q(b.xml) === 7000 && q(a.xml) <= s.t0) ok++;
  }
  const secs = (P.t[P.n - 1] - P.t[0]) / 1000;
  fs.rmSync(tmp, { recursive: true });
  const good = Math.abs(best[1]) <= 1000 && ok === runs.length;
  meet({
    P7: { wat: 'GPX van een hele dag maken, node op de server', waarde: Math.round(ms), eenheid: 'ms', punten: g.count, doel: '<= 2000 ms', gehaald: ms <= 2000, opmerking: 'toestel nog meten' },
    F8: { wat: 'GPX geldig volgens het schema en tijd klopt', geldig_pct: r1((ok + 1) / (runs.length + 1) * 100, 1), tijdafwijking_s: Math.abs(best[1]) / 1000, seconden_met_punt_pct: r1(g.count / secs * 100, 1), doel: '100 %, <= 1 s', gehaald: good, opmerking: 'Insta360-app nog testen' },
  });
  assert.ok(good, `${best} ${ok}/${runs.length}`);
  assert.equal(fileName(new Date(2026, 11, 27, 9, 5).getTime(), { no: 3, name: '10 Gerent & Höll' }), 'firn-2026-12-27-0905-afdaling-03-10-gerent-holl.gpx');
});

test('zonder gps-snelheid blijft de indeling kloppen', () => {
  const o = {};
  for (const [k, q] of Object.entries(EXTRA)) { const s = score(run(q)); assert.equal(s.liftOk, s.lifts); assert.equal(s.runOk, s.runs); o[k] = { afstand_pct: r1(s.dist * 100), top_kmu: r1(s.top) }; }
  meet({ extra: { wat: 'Toestel zonder snelheid in de meting (geen KPI)', ...o } });
});

test('rare invoer maakt niets stuk', () => {
  for (const s of ['', 'onzin\n1,2\n', '1766650000000,47.2,11.8,,,,,\n']) assert.equal(analyse(parseCsv(s), ix, E.dem).segments.length, 0);
  const l = days[3].d.csv.split('\n'); // dubbel, door elkaar, half afgeschreven laatste regel, zonder hoogtemodel
  const A = analyse(parseCsv([...l.slice(2000, 4000), ...l.slice(0, 2500), '17666,4'].join('\n')), ix, null);
  assert.ok(A.stats.lifts >= 1 && A.points.n > 3500);
});

test('F10: status gekoppeld, zonder tegenspraak', () => {
  const link = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/link.json'))), byId = Object.fromEntries(E.runs.map(f => [f.properties.id, f.properties])), lid = new Set(E.lifts.map(f => f.properties.id));
  const c = { lifts: [0, 0], slopes: [0, 0] }; let wrong = 0, hidden = 0;
  for (const a of ['hintertux', 'mayrhofen', 'zillertal-arena', 'hochzillertal-hochfuegen', 'spieljochbahn-fuegen']) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, `tests/live/lrd_${a}.json`)));
    for (const kind of ['lifts', 'slopes']) for (const x of d[kind]) {
      const ids = (link[kind][`${a}/${x.id}`] || []).filter(i => (kind === 'lifts' ? lid.has(i) : byId[i])), r = [x.status, x.name, x.ref && x.ref.length < 4 ? x.ref : null];
      const show = kind === 'lifts' ? ids : ids.filter(i => !clash(r, byId[i]));
      hidden += ids.length - show.length;
      if (kind === 'slopes') for (const i of show) { const n = lrNumber(r[1], r[2]), m = runName(byId[i]).r.toLowerCase(); if (n && m && !m.split(/[;,/ ]+/).includes(n)) wrong++; }
      c[kind][1]++; if (show.length) c[kind][0]++;
    }
  }
  const pl = c.lifts[0] / c.lifts[1] * 100, ps = c.slopes[0] / c.slopes[1] * 100, ok = pl >= 80 && ps >= 80 && !wrong;
  meet({ F10: { wat: 'LiftRadar-status met een plek op de kaart', liften_pct: r1(pl), pisten_pct: r1(ps), tegenspraak_getoond: wrong, verborgen_kaartstukken: hidden, doel: '>= 80 %, nooit fout', gehaald: ok, opmerking: 'foute koppeling alleen gecontroleerd op tegenstrijdige nummers en gebieden' } });
  assert.ok(ok, JSON.stringify(c));
});

test('oude status is niet "nu"', () => {
  const now = new Date(2026, 11, 27, 11, 0).getTime();
  assert.ok(fresh(new Date(2026, 11, 27, 9, 41).getTime(), now));
  assert.ok(!fresh(new Date(2026, 11, 26, 22, 0).getTime(), now) && !fresh(new Date(2026, 11, 27, 1, 0).getTime(), now) && !fresh(null, now));
  assert.equal(when(new Date(2026, 11, 26, 13, 40).getTime(), now), 'gisteren 13:40');
  assert.equal(when(new Date(2026, 11, 19, 13, 40).getTime(), now), 'za 19 dec 13:40');
});
