// Navigatie: npm hoeft niet, draai met  node --test tests/route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { env, json, ROOT } from './lib/env.mjs';
import * as R from '../web/js/route.js';
import { runName } from '../web/js/names.js';

const NET = path.join(ROOT, 'web/data/net.json'), text = fs.readFileSync(NET, 'utf8');
const poi = json('web/data/poi.geojson').features, runs = json('web/data/runs.geojson').features;
let t0 = performance.now();
const net = JSON.parse(text);
R.load(net, { poi });
const loadMs = performance.now() - t0, G = R.graph(), { cases } = { cases: json('tests/route-cases.json') };

const lift = (area, name) => {
  const m = name.match(/^(\w+)\/(.*)$/);
  if (m) [area, name] = [m[1], m[2]];
  const l = G.lifts.filter(q => q.a === area && q.label === name);
  assert.ok(l.length, `lift ${area}/${name} bestaat`);
  return l[0];
};
const place = (area, s) => {
  if (s.startsWith('run:')) {
    const [a, n] = s.slice(4).split('/'), r = G.runs.filter(q => q.a === a && (q.label === n || q.num === n)).sort((p, q) => q.s.at(-1) - p.s.at(-1))[0];
    assert.ok(r, `piste ${s}`);
    return { run: r.id };
  }
  const [n, at] = s.split(':');
  return { lift: lift(area, n).id, ...(at ? { at } : {}) };
};
const go = c => {
  const closed = (c.dicht || []).flatMap(d => d.startsWith('run:') ? G.runs.filter(r => r.a === c.a && r.num === d.slice(4)).map(r => r.id) : [lift(c.a, d).id]);
  return R.route({ from: place(c.a, c.van), to: place(c.a, c.naar), level: c.level, prefer: c.alleenSkien ? 'ski' : c.prefer, closed, open: [] });
};
const nums = r => new Set(r.steps.filter(s => s.type === 'run').flatMap(s => s.ids.map(i => G.byId.get(i).num)));

test('net.json hoort bij de kaartdata van nu', () => {
  const h = createHash('sha1');
  for (const f of ['runs', 'lifts']) h.update(fs.readFileSync(path.join(ROOT, `web/data/${f}.geojson`)));
  assert.equal(net.src, h.digest('hex').slice(0, 12), 'draai python3 tools/build_net.py opnieuw');
  assert.ok(text.length < 300e3, `${text.length} bytes`);
});

for (const c of cases.routes) {
  test(`route ${c.nr} ${c.a}: ${c.van} naar ${c.naar} (${c.level}${c.dicht ? ', dicht: ' + c.dicht : ''})`, () => {
    const r = go(c), S = () => r.ok ? r.steps.map(s => `${s.type === 'lift' && s.dir === 'down' ? 'omlaag ' : ''}${s.label} ${s.m} m`).join(' > ') : r.text;
    assert.equal(r.ok, c.ok, S());
    if (r.ok) {
      const L = r.steps.filter(s => s.type === 'lift');
      if (c.alleenSkien) assert.equal(L.length, 0, 'alleen skien: ' + S());
      if (c.pisten) assert.ok(c.pisten.some(p => nums(r).has(p)), `piste ${c.pisten}: ${S()}`);
      for (const p of c.zonder || []) assert.ok(!nums(r).has(p), `niet over ${p}: ${S()}`);
      let at = 0;
      for (const q of c.liften || []) { const i = L.findIndex((s, k) => k >= at && s.dir === 'up' && q.split('|').includes(s.label)); assert.ok(i >= 0, `lift ${q}: ${S()}`); at = i + 1; }
      for (const q of c.omlaag || []) assert.ok(L.some(s => s.dir === 'down' && s.label === q), `omlaag met ${q}: ${S()}`);
      for (const k of c.geen || []) assert.ok(r.steps.every(s => !s.parts?.[k]), `geen ${k}: ${S()}`);
      if (c.minuten) { const m = r.s / 60; assert.ok(m > c.minuten * .4 - 1 && m < c.minuten * 1.6 + 3, `tijd ${m.toFixed(1)} min, officieel ${c.minuten}`); }
    } else {
      assert.equal(r.reason, c.reden, S());
      assert.ok(r.text.length > 10);
      const t = r.alternatives.find(a => a.kind === 'transfer');
      if (c.overstap) { assert.ok(t); c.overstap.forEach((n, i) => n && assert.equal([t.leave, t.board][i], n)); }
      for (const n of c.nodig || []) assert.ok(r.needs.some(q => q.num === n || q.label.split(' ')[0] === n || q.label === 'Piste ' + n), `${n} genoemd: ${JSON.stringify(r.needs)}`);
      if (c.reden === 'closed') assert.deepEqual(r.closed.filter(n => c.dicht.includes(n)), c.dicht);
      if (c.reden === 'too_hard') assert.ok(r.alternatives.some(a => a.kind === 'harder' && a.route.ok));
    }
  });
}

test('tijden: samen dicht bij de officiele tijden van de Arenatour', () => {
  let a = 0, b = 0;
  for (const c of cases.routes) if (c.minuten) { a += go(c).s / 60; b += c.minuten; }
  console.log(`  Arenatour: berekend ${a.toFixed(0)} min, officieel ${b} min`);
  assert.ok(Math.abs(a / b - 1) < .2, `${a} tegen ${b}`);
});

test('elk niet verbonden liftpaar is verklaard in route-gaten.json', () => {
  const { los } = json('tests/route-gaten.json'), reach = s => { const g = new Uint8Array(G.n), q = [s]; g[s] = 1; while (q.length) { const a = q.pop(); for (let i = G.out.head[a]; i < G.out.head[a + 1]; i++) { const b = G.E[G.out.list[i]].b; if (!g[b]) { g[b] = 1; q.push(b); } } } return g; };
  const grp = l => los.find(g => g.liften.includes(l.id)), stat = {}, bad = [], used = new Set();
  for (const a of G.lifts) {
    if (['magic_carpet', 'rope_tow'].includes(a.t)) continue;
    const g = reach(a.top);
    for (const b of G.lifts) {
      if (a === b || a.a !== b.a || ['magic_carpet', 'rope_tow'].includes(b.t)) continue;
      const s = stat[a.a] ||= [0, 0]; s[1]++;
      if (g[b.b]) { s[0]++; continue; }
      const p = grp(a), q = grp(b);
      if (p !== q && (p && p.richting !== 'in' || q && q.richting !== 'uit')) used.add(p || q); else bad.push(`${a.label} > ${b.label}`);
    }
  }
  console.log('  verbonden paren:', Object.entries(stat).map(([k, [v, n]]) => `${k} ${v}/${n} (${(v / n * 100).toFixed(1)} %)`).join(', '));
  assert.deepEqual(bad, []);
  assert.ok(los.every(g => used.has(g) || los.some(h => used.has(h) && h.a === g.a)));
});

test('echte liftstatus van 25-12-2026: nooit over iets wat dicht is', () => {
  const link = json('web/data/link.json'), closed = new Set(), open = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, 'tests/live')).filter(q => q.startsWith('lrd_'))) { const d = json('tests/live/' + f); for (const k of ['lifts', 'slopes']) for (const x of d[k]) for (const id of link[k][`${d.id}/${x.id}`] || []) (x.status === 'open' ? open : closed).add(id); }
  const C = {};
  for (const c of cases.routes) {
    const r = R.route({ from: place(c.a, c.van), to: place(c.a, c.naar), level: c.level, closed, open });
    C[r.ok ? 'gelukt' : r.reason] = (C[r.ok ? 'gelukt' : r.reason] || 0) + 1;
    for (const q of [r, ...(r.alternatives || []).flatMap(a => [a.route, a.then])]) for (const s of q?.steps || []) for (const id of s.ids) assert.ok(!closed.has(id), `${s.label} is dicht`);
    if (!r.ok && r.reason === 'closed') assert.ok(r.closed.length);
  }
  console.log('  met de status van vandaag:', C);
});

test('dorpen: eindigen bij een station of waar de piste ophoudt, nooit ergens boven het dorp', () => {
  const v = n => ({ poi: poi.find(f => f.properties.k === 'place' && f.properties.n === n) }), f = (a, n, p, level) => R.route({ from: { lift: lift(a, n).id }, to: v(p), level });
  assert.equal(f('arena', 'Kapauns', 'Zell am Ziller', 'gemiddeld').steps.at(-1).label, 'Rosenalmbahn 1');
  assert.equal(f('mayrhofen', '4er Nordhang', 'Finkenberg', 'gemiddeld').steps.at(-1).label, 'Finkenberger Almbahn I');
  assert.ok(f('hintertux', 'Gletscherbus 3', 'Hintertux', 'gemiddeld').steps.at(-1).label.includes('Schwarze Pfanne'));
  const a = f('hochzillertal', '8er Schnee-Express', 'Aschau im Zillertal', 'alles');
  assert.ok(a.ok && a.steps.at(-1).label.includes('Aschau'));
  assert.equal(f('hochzillertal', '8er Schnee-Express', 'Aschau im Zillertal', 'gemiddeld').reason, 'too_hard');
  const s = R.route({ from: [11.8655, 47.167], to: { lift: lift('mayrhofen', 'Penken-Express').id } }); // op straat in Mayrhofen
  assert.ok(s.ok && s.steps[0].label === 'Penkenbahn' && s.start.walk > 100);
});

test('geen onmogelijke sprongen in het netwerk (hoogtemodel)', async () => {
  const { dem } = await env(), { toLon, toLat } = await import('../web/js/geo.js');
  const st = new Set(G.lifts.flatMap(l => [l.b, l.top])), bad = [];
  let n = 0;
  for (const e of G.E) {
    if (e.k < 3) continue;
    n++;
    const walk = st.has(e.a) || st.has(e.b), k = Math.max(1, Math.ceil(e.m / 5)), h = [];
    for (let i = 0; i <= k; i++) h.push(dem.at(toLon(G.X[e.a] + (G.X[e.b] - G.X[e.a]) * i / k), toLat(G.Y[e.a] + (G.Y[e.b] - G.Y[e.a]) * i / k)));
    let up = 0, lo = h[0], steep = 0;
    for (const v of h) { lo = Math.min(lo, v); up = Math.max(up, v - lo); }
    const q = Math.max(1, Math.round(10 / (e.m / k)));
    for (let i = q; i < h.length; i++) steep = Math.max(steep, Math.abs(h[i] - h[i - q]) / (q * e.m / k));
    if (e.m > (walk ? 260 : 91) || up > (walk ? 25 : 4) || steep > .75) bad.push([e.m | 0, up | 0, steep.toFixed(2)]);
  }
  console.log(`  ${n} koppelingen nagerekend`);
  assert.deepEqual(bad, []);
});

test('liften: alleen in- en uitstappen op stations, pisten nooit omhoog', () => {
  for (const [i, l] of G.lifts.entries()) for (const e of G.E) if ((e.k === 1 || e.k === 2) && e.i === i) assert.deepEqual([e.a, e.b].sort(), [l.b, l.top].sort());
  for (const e of G.E) if (e.k === 0) assert.ok(e.up <= Math.max(12, e.dn + 4) + e.m * .03, `${G.runs[e.i].label} stijgt ${e.up.toFixed(0)} m over ${e.m.toFixed(0)} m`);
});

test('snapTo', () => {
  const r = G.runs.find(q => q.label === '34 Harakiri' || q.num === '34' && q.a === 'mayrhofen'), f = runs.find(q => q.properties.id === r.id).geometry.coordinates, c = f[f.length >> 1];
  const s = R.snapTo(c[0], c[1]);
  assert.equal(s.on, 'run'); assert.equal(s.id, r.id); assert.ok(s.d <= 3 && !s.off);
  const p = R.snapTo(c[0] + .0002, c[1]); // 15 m ernaast
  assert.ok(p.d <= 20 && !p.off);
  assert.equal(R.snapTo(11.75, 47.38), null); // ver van alles
  const l = lift('mayrhofen', '150er Tux'), m = l.x.length >> 1, g = R.route({ from: { ...R.snapTo(11.9 + (l.x[0] + l.x.at(-1)) / 2 / 75636.4, 47.2 + (l.y[0] + l.y.at(-1)) / 2 / 111195), }, to: { lift: lift('mayrhofen', 'Lämmerbichl').id }, level: 'alles' });
  assert.ok(m && g.ok, 'vanuit de gondel verder vanaf het bergstation');
  assert.ok(g.steps.every(q => q.type === 'run'));
});

test('naar hutten, wc, dorp, piste en een los punt', () => {
  const from = { lift: lift('mayrhofen', '6er Knorren').id }, near = (k, lon, lat) => poi.filter(f => f.properties.k === k && f.properties.n !== undefined | k === 'wc').sort((a, b) => Math.hypot(a.geometry.coordinates[0] - lon, a.geometry.coordinates[1] - lat) - Math.hypot(b.geometry.coordinates[0] - lon, b.geometry.coordinates[1] - lat));
  for (const f of [...near('food', 11.81, 47.175).slice(0, 8), ...near('wc', 11.81, 47.175).slice(0, 2)]) {
    const r = R.route({ from, to: { poi: f }, level: 'alles' });
    assert.ok(r.ok, `${f.properties.n}: ${r.text}`); assert.ok(r.end.walk <= 250);
  }
  const m = R.route({ from, to: { poi: poi.find(f => f.properties.k === 'place' && f.properties.n === 'Mayrhofen') }, level: 'gemiddeld' });
  assert.ok(m.ok && m.steps.at(-1).label === 'Penkenbahn' && m.steps.at(-1).dir === 'down');
  assert.ok(R.route({ from: [11.8155, 47.1755], to: [11.8, 47.17], level: 'alles' }).ok);
  assert.equal(R.route({ from: [11.7, 47.4], to: from }).reason, 'off_piste');
  assert.equal(R.route({ from, to: [11.95, 47.10] }).reason, 'off_piste'); // vrij terrein: nooit
  assert.equal(R.route({ from, to: { lift: 'bestaatniet' } }).reason, 'unknown_place');
  // midden op een piste: alleen omlaag verder, niet terug naar het begin
  const r = G.runs.find(q => q.num === '34' && q.a === 'mayrhofen' && q.rank === 2), k = r.x.length >> 1, at = [11.9 + r.x[k] / 75636.4, 47.2 + r.y[k] / 111195];
  const q = R.route({ from: at, to: { lift: lift('mayrhofen', '4er Sunjet').id }, level: 'alles' });
  assert.ok(q.ok && q.steps.every(s => s.type === 'run') && q.steps[0].label.includes('Harakiri'));
});

test('status: dicht vermijden, onbekend melden', () => {
  const from = { lift: lift('mayrhofen', '6er Knorren').id }, to = { lift: lift('mayrhofen', '4er Sunjet').id };
  const a = R.route({ from, to, level: 'alles' });
  assert.ok(a.ok && a.unknown.length && a.steps.every(s => s.type === 'walk' || s.status === 'unknown'));
  const b = R.route({ from, to, level: 'alles', open: a.steps.flatMap(s => s.ids) });
  assert.deepEqual(b.unknown, []);
  const c = R.route({ from, to, level: 'alles', closed: Object.fromEntries(a.steps[0].ids.map(i => [i, true])) });
  assert.ok(!c.ok || c.steps.every(s => !s.ids.some(i => a.steps[0].ids.includes(i))));
  const d = R.route({ from, to, closed: [to.lift] });
  assert.equal(d.reason, 'closed'); assert.match(d.text, /Sunjet is dicht/);
});

test('niveau wordt nooit stil overschreden: alle liftparen', () => {
  const RK = { blauw: 0, rood: 1, zwart: 2, route: 3 }, L = G.lifts.filter(l => !['magic_carpet', 'rope_tow'].includes(l.t));
  let n = 0, ok = 0, slow = 0;
  const reasons = {};
  for (const a of L) for (const b of L) {
    if (a === b || a.a !== b.a || (n++ % 3)) continue;
    for (const level of ['makkelijk', 'gemiddeld']) {
      const t = performance.now(), r = R.route({ from: { lift: a.id }, to: { lift: b.id }, level });
      slow = Math.max(slow, performance.now() - t);
      if (!r.ok) { reasons[r.reason] = (reasons[r.reason] || 0) + 1; assert.ok(r.reason === 'too_hard' ? r.needs.length && r.alternatives[0].route.ok : r.text); continue; }
      ok++;
      const max = level === 'makkelijk' ? 0 : 1, over = r.steps.filter(s => s.type === 'run').flatMap(s => Object.entries(s.parts)).filter(([c]) => RK[c] > max);
      assert.ok(over.every(([c]) => RK[c] === max + 1 && level === 'makkelijk'), 'nooit twee kleuren zwaarder');
      const m = over.reduce((q, v) => q + v[1], 0);
      assert.ok(m <= 500 + 5); assert.equal(m > 5, r.harder.reduce((q, h) => q + h.m, 0) > 5);
    }
  }
  console.log(`  ${ok} routes, mislukt:`, reasons, `traagste ${slow.toFixed(0)} ms`);
});

test('snelheid', () => {
  const L = G.lifts.filter(l => l.t !== 'magic_carpet'), T = [];
  for (let i = 0; i < 400; i++) { const a = L[i * 7 % L.length], b = L[i * 13 % L.length], t = performance.now(); R.route({ from: { lift: a.id }, to: { lift: b.id }, level: ['makkelijk', 'gemiddeld', 'alles'][i % 3] }); T.push(performance.now() - t); }
  T.sort((a, b) => a - b);
  console.log(`  laden ${loadMs.toFixed(0)} ms, route mediaan ${T[200].toFixed(1)} ms, 95% ${T[380].toFixed(1)} ms, langste ${T[399].toFixed(1)} ms, bestand ${(text.length / 1024).toFixed(0)} kB`);
  assert.ok(loadMs <= 300); assert.ok(T[395] <= 100);
});

// ---------- volger ----------
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283 * rnd());
/** Loopt de route af met 1 meting per seconde; gps-fout die langzaam wandelt (sigma m), gaten in gondels. */
function* ride(r, sigma, { gaps = true, stops = true } = {}) {
  let t = 1e12, ex = 0, ey = 0;
  const K = 75636.4, M = 111195;
  for (const [i, s] of r.steps.entries()) {
    const v = s.type === 'run' ? 11 : s.type === 'lift' ? 5 : 1.2, c = s.coords;
    let gap = 0;
    if (s.type === 'lift' && stops) for (let q = 0; q < 60; q++) { t += 1000; ex = ex * .95 + gauss() * sigma * .31; ey = ey * .95 + gauss() * sigma * .31; yield { i, x: c[0], fix: { t, lon: c[0][0] + ex / K, lat: c[0][1] + ey / M, acc: sigma * 1.5, speed: 0 } }; }
    let d = 0;
    for (let q = 1; q < c.length; q++) {
      const len = Math.hypot((c[q][0] - c[q - 1][0]) * K, (c[q][1] - c[q - 1][1]) * M);
      while (d < len) {
        const f = d / len, lon = c[q - 1][0] + (c[q][0] - c[q - 1][0]) * f, lat = c[q - 1][1] + (c[q][1] - c[q - 1][1]) * f;
        const side = s.type === 'run' ? 12 * Math.sin(t / 3000) : 0; // bochten
        t += 1000; ex = ex * .95 + gauss() * sigma * .31; ey = ey * .95 + gauss() * sigma * .31; d += v;
        if (gaps && s.type === 'lift' && !gap && rnd() < .004) gap = 90;
        if (gap > 0) { gap--; continue; }
        yield { i, fix: { t, lon: lon + (side + ex) / K, lat: lat + (side + ey) / M, acc: sigma * 1.5, speed: v } };
      }
      d -= len;
    }
  }
  const s = r.steps.at(-1);
  if (s) for (let q = 0, e = s.coords.at(-1); q < 8; q++) { t += 1000; ex = ex * .95 + gauss() * sigma * .31; ey = ey * .95 + gauss() * sigma * .31; yield { i: r.steps.length - 1, fix: { t, lon: e[0] + ex / K, lat: e[1] + ey / M, acc: sigma * 1.5, speed: 0 } }; }
}
const good = cases.routes.filter(c => c.ok).map(go);
for (const sigma of [4, 10, 18]) {
  test(`volger bij ${sigma} m gps-ruis: geen vals alarm, juiste stap`, () => {
    let n = 0, right = 0, off = 0, ends = 0;
    for (const r of good) {
      R.resetTrack(r);
      let o;
      const said = [];
      for (const p of ride(r, sigma)) {
        o = R.track(r, p.fix); n++;
        const s = r.steps[p.i], edge = Math.min(...r.steps.slice(Math.max(0, p.i - 1), p.i + 2).flatMap(q => [q.coords[0], q.coords.at(-1)]).map(c => Math.hypot((c[0] - p.fix.lon) * 75636, (c[1] - p.fix.lat) * 111195)));
        if (o.step === p.i || edge < 50 && Math.abs(o.step - p.i) === 1) right++;
        if (o.off) off++;
        if (o.say) said.push(o.say);
        assert.ok(s);
      }
      if (o.arrived || o.left < 60) ends++; else console.log('  niet aangekomen:', r.from, r.to, o);
      assert.ok(said.length <= r.steps.length * 2 + 2, said.join(' | '));
    }
    console.log(`  ${n} metingen: juiste stap ${(right / n * 100).toFixed(2)} %, vals van de route ${off}, aangekomen ${ends}/${good.length}`);
    assert.equal(off, 0); assert.ok(right / n >= .99); assert.equal(ends, good.length);
  });
}
test('volger: verkeerde piste genomen wordt snel gemeld', () => {
  // van dezelfde top twee verschillende routes; volg de ene, rijd de andere
  const L = G.lifts.filter(l => !['magic_carpet', 'rope_tow'].includes(l.t)), T = [];
  let n = 0;
  for (const a of L) {
    const rs = L.filter(b => b.a === a.a && b !== a).map(b => R.route({ from: { lift: a.id }, to: { lift: b.id }, level: 'alles' })).filter(r => r.ok && r.steps[0]?.type === 'run');
    const A = rs[0], B = rs.find(r => r.steps[0].ids[0] !== A?.steps[0].ids[0]);
    if (!A || !B) continue;
    // hoe ver ligt B van A af?
    const P = A.steps.flatMap(s => s.coords), far = f => Math.min(...P.slice(1).map((c, i) => { const p = P[i], K = 75636, M = 111195, dx = (c[0] - p[0]) * K, dy = (c[1] - p[1]) * M, q = dx * dx + dy * dy, u = Math.max(0, Math.min(1, q ? (((f.lon - p[0]) * K) * dx + ((f.lat - p[1]) * M) * dy) / q : 0)); return Math.hypot((f.lon - p[0]) * K - u * dx, (f.lat - p[1]) * M - u * dy); }));
    let first = null, hit = null;
    R.resetTrack(A);
    for (const p of ride(B, 6, { gaps: false, stops: false })) { const o = R.track(A, p.fix), d = far(p.fix); if (first == null && d > 130) first = p.fix.t; if (o.off) { hit = p.fix.t; break; } }
    if (first == null) continue;
    n++; assert.ok(hit, `${a.label}: afwijking niet gezien`);
    T.push((hit - first) / 1000);
  }
  T.sort((x, y) => x - y);
  console.log(`  ${n} keer verkeerd: melding na mediaan ${T[n >> 1]} s, langste ${T[n - 1]} s nadat je 130 m van de route bent`);
  assert.ok(n >= 40 && T[n - 1] <= 15);
});
test('volger: volgende stap, afstand en tekst', () => {
  const r = go(cases.routes.find(c => c.van === 'Kreuzjoch X-Press')), say = [];
  let last = null;
  for (const p of ride(r, 3)) { const o = R.track(r, p.fix); if (o.say) say.push(o.say); if (last && o.step === last.step) assert.ok(o.toNext <= last.toNext + 1); last = o; }
  console.log('  ' + say.join(' | '));
  assert.equal(say.at(-1), 'Je bent er.');
  assert.ok(last.arrived);
  assert.ok(runName({ n: '54' }).r === '54');
});
