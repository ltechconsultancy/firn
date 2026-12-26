// Aanloop zonder scherm: wanneer ben je bij het begin, en wanneer juist niet. Draaien: node --test tests/aanloop.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/env.mjs';
import { parse, watch } from '../web/js/aanloop.js';
import * as N from '../web/js/route.js';
import { toX, toY, toLon, toLat } from '../web/js/geo.js';
const json = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data', f))), text = fs.readFileSync(path.join(ROOT, 'web/data/terrein.txt'), 'utf8');
const T = parse(text); N.load(json('net.json'), { poi: json('poi.geojson').features });
const lines = text.split('\n').filter(Boolean).map((l, i) => { const p = l.split(' '), c = []; let la = 0, lo = 0; for (let k = 1; k + 1 < p.length; k += 2) { la += +p[k]; lo += +p[k + 1]; c.push([toX(lo / 1e5), toY(la / 1e5)]); } return { k: l[0], c, m: T.len[i] }; });
/** Met v m/s langs een lijn, elke seconde een meting met wat ruis, hoogte loopt af of op met slope. */
function* along(c, v, slope, { dt = 1, noise = 4 } = {}) {
  let t = 1e12, z = 2500, left = 0, a = 7; const rnd = () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return (a / 0x7fffffff - .5) * 2 * noise; };
  for (let i = 1; i < c.length; i++) { const d = Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); for (; left < d; left += v * dt) { const f = left / d; yield { t: (t += dt * 1000), lon: toLon(c[i - 1][0] + (c[i][0] - c[i - 1][0]) * f + rnd()), lat: toLat(c[i - 1][1] + (c[i][1] - c[i - 1][1]) * f + rnd()), alt: (z += slope * v * dt), speed: v, acc: 6 }; } left -= d; }
}
const run = (at, F) => { const w = watch(at); let i = 0; for (const f of F) { i++; const r = w(f); if (r) return [r, i]; } return null; };
const FAR = [[11, 46]];

test('autorijden: op geen enkele weg in het dal begint de route, ook niet onder een lift door of langs een piste', () => {
  const roads = lines.filter(l => l.k === 'W' && l.m > 300); let bad = 0; assert.ok(roads.length > 300);
  for (const l of roads) for (const v of [8, 14, 22]) for (const s of [-.08, 0, .08]) if (run(FAR, along(l.c, v, s))) bad++;
  assert.equal(bad, 0, `${bad} keer onterecht op ${roads.length} wegen`);
});
test('langs elk dalstation rijden is geen aankomst; stilstaan en lopen wel', () => {
  for (const s of N.stations()) {
    const x = toX(s.lon), y = toY(s.lat), at = [[s.lon, s.lat]], still = n => [...Array(n)].map((_, i) => ({ t: 1e12 + 1e6 + i * 1000, lon: s.lon, lat: s.lat, speed: .3, acc: 12, alt: 600 }));
    assert.equal(run(at, along([[x - 800, y + 20], [x + 800, y + 20]], 11, 0)), null, s.label + ': erlangs');
    const drive = [...along([[x - 1500, y], [x, y]], 14, 0)], t = drive.at(-1).t, stop = n => still(n).map((f, i) => ({ ...f, t: t + 1000 + i * 1000, alt: 2500 }));
    assert.equal(run(at, [...drive, ...stop(15)]), null, 'kort stoplicht'); assert.equal(run(at, [...drive, ...stop(40)])?.[0], 'begin', 'geparkeerd');
    const foot = run(at, along([[x - 200, y], [x, y]], 1.3, 0)); assert.equal(foot?.[0], 'begin', s.label + ': te voet');
    assert.equal(run(at, still(30).map(f => ({ ...f, lon: toLon(x + 250) }))), null, '250 m verderop nog niet');
  }
});
test('elke lift en elke echte afdaling wordt binnen anderhalve minuut herkend', () => {
  const L = lines.filter(l => l.k === 'L' && l.m > 300), R = lines.filter(l => l.k === 'R' && l.m > 900), miss = l => l.length;
  const slow = L.filter(l => !(run(FAR, along(l.c, 5, .3))?.[1] <= 90)); assert.ok(miss(slow) <= L.length * .03, `${slow.length} van ${L.length} liften gemist`);
  const no = R.filter(l => !(run(FAR, along(l.c, 9, -.2))?.[1] <= 90)); assert.ok(miss(no) <= R.length * .12, `${no.length} van ${R.length} pisten gemist`); // sommige pisten lopen over een weg: dan liever wachten
  console.log(`${L.length - slow.length} van ${L.length} liften, ${R.length - no.length} van ${R.length} pisten`);
});
test('losse of slechte metingen tellen niet', () => {
  const s = N.stations()[0], w = watch([[s.lon, s.lat]]); for (let i = 0; i < 60; i++) assert.equal(w({ t: 1e12 + i * 1000, lon: s.lon, lat: s.lat, acc: 200 }), null);
  const v = watch([[s.lon, s.lat]]); assert.equal(v({ t: 1e12, lon: s.lon, lat: s.lat, acc: 8, speed: 0 }), null); assert.equal(v({ t: 1e12 + 30e3, lon: s.lon, lat: s.lat, acc: 8, speed: 0 }), 'begin', 'met een gat ertussen (spaarstand) wel');
});
test('waar begin je? dichtbij, open, en vanwaar het doel te bereiken is', () => {
  const lift = n => N.graph().lifts.find(l => l.label.startsWith(n)).id, egg = { to: { lift: lift('6er Knorren') }, level: 'gemiddeld' }, hotel = [11.87, 47.193];
  const a = N.starts({ ...egg, at: hotel }); assert.ok(a[0].route.ok && a[0].m < 6000, a[0].label); assert.ok(a.length > 1, 'er valt iets te kiezen');
  const b = N.starts({ ...egg, at: hotel, closed: new Set([a[0].lift]) }); assert.notEqual(b[0].lift, a[0].lift, 'een dichte lift niet voorstellen'); assert.ok(b[0].route.ok);
  assert.ok(N.starts({ ...egg, at: [6.05, 51.28] })[0].route.ok, 'vanuit Nederland'); assert.ok(N.starts(egg)[0].route.ok, 'zonder plek');
  const h = N.starts({ to: { run: N.graph().runs.find(r => /Harakiri/.test(r.label)).id }, level: 'gemiddeld', at: hotel }); assert.equal(h.length, 1); assert.equal(h[0].route.reason, 'too_hard'); assert.ok(h[0].route.alternatives.some(q => q.kind === 'harder'));
});
