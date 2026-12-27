// Automatisch opnemen, een hele week (het plan 'Automatisch opnemen'): Android-simulatie draaien en de sporen nakijken met analyse.js.
// node --test tests/auto.test.mjs   (SOORT=ritten: alleen rijden en wandelen; SOORT='dagen 1': veertien andere skidagen; SOORT=bus: alle bus- en treinritten, en twee skidagen met de bus)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, env } from './lib/env.mjs';
import { parseCsv, buildIndex, analyse } from '../web/js/analyse.js';
import { makeGpx } from '../web/js/gpx.js';

const E = await env(), ix = buildIndex(E.runs, E.lifts), dir = process.env.WEEK || fs.mkdtempSync(path.join(os.tmpdir(), 'firn-auto-'));
const jdk = (process.env.JAVA_HOME || '/usr'), A = path.join(ROOT, 'android'), S = path.join(A, 'src/nl/ltechconsultancy/firn');
execFileSync('node', [path.join(ROOT, 'tests/lib/week.mjs'), dir, ...(process.env.SOORT || '').split(' ')], { stdio: 'ignore' });
const W = JSON.parse(fs.readFileSync(path.join(dir, 'waarheid.json'))), T = fs.readFileSync(path.join(dir, 'week.csv'), 'utf8').split('\n').filter(Boolean).map(l => l.split(',').map(Number));
const find = p => fs.readdirSync(p, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? find(path.join(p, e.name)) : e.name.endsWith('.java') ? [path.join(p, e.name)] : []));
execFileSync(path.join(jdk, 'bin/javac'), ['-encoding', 'UTF-8', '-d', path.join(dir, 'c'), ...['TrackStore', 'TrackWriter', 'BattLog', 'Assets', 'BatchGate', 'Baro', 'Auto', 'Way', 'Heading', 'Terrain', 'Names', 'Day', 'Area', 'Nav', 'Strip', 'Note', 'NoteClock', 'VolgCode', 'Volg', 'Board', 'RecorderService'].map(n => path.join(S, n + '.java')), ...find(path.join(A, 'test/sim')), ...['FirnTest', 'AutoTest'].map(n => path.join(A, 'test', n + '.java'))]);
process.on('exit', () => { if (!process.env.WEEK) fs.rmSync(dir, { recursive: true, force: true }); });

const at = t => { let a = 0, b = T.length - 1; while (a < b) { const m = (a + b + 1) >> 1; T[m][0] <= t ? (a = m) : (b = m - 1); } return a; };
const hm = t => new Date(t + 3600e3).toISOString().slice(5, 16).replace('T', ' ');
const runs = s => s.segments.filter(q => q.type === 'run'), lifts = s => s.segments.filter(q => q.type === 'lift');
const real = W.dagen.map(d => { // wat er te vinden is als alles was opgenomen
  const rows = parseCsv(d.csv);
  if (d.stop) for (const r of rows) if (r[0] >= d.stop[0]) r[0] += d.stop[1];
  const all = rows.filter(r => !(r[0] > d.dood[0] && r[0] < d.dood[1]));
  return analyse(all, ix, E.dem);
});

for (const how of ['gewoon', 'snel bundelt', 'geensensor']) {
  test('hele week automatisch, ' + how, () => {
    execFileSync(path.join(jdk, 'bin/java'), ['-cp', path.join(dir, 'c'), 'nl.ltechconsultancy.firn.AutoTest', dir, path.join(ROOT, 'web/data/terrein.txt'), String(W.herstart), String(W.eind), ...how.split(' ')], { stdio: ['ignore', 'pipe', 'inherit'] });
    const res = fs.readFileSync(path.join(dir, 'uitkomst.txt'), 'utf8').trim().split('\n').map(l => l.split(','));
    const files = fs.readdirSync(path.join(dir, 'sporen')).filter(f => /^\d+\.csv$/.test(f)).sort();
    const gps = res.filter(r => r[0] === 'gps').map(r => [+r[2], +r[3]]);
    const line = [], checks = [];
    let worst = 0, missed = 0;
    assert.equal(files.length, W.dagen.length, 'één spoor per skidag, geen valse start bij autorijden, winkelen of après-ski: ' + files.map(f => hm(parseInt(f, 10))));
    files.forEach((f, k) => {
      const d = W.dagen[k], raw = fs.readFileSync(path.join(dir, 'sporen', f), 'utf8'), rows = parseCsv(raw), A1 = analyse(rows, ix, E.dem), R = real[k];
      const first = [runs(R)[0], runs(A1)[0]], day = res.filter(r => r[0] === 'dag')[k];
      // elke echte afdaling en lift moet er zijn, op dezelfde tijd, op hooguit de 15 s van het hervatten na
      const lost = [...runs(R), ...lifts(R)].filter(q => !(d.naam === 'hochzillertal' && q.t1 > W.herstart - 60e3 && q.t0 < W.herstart + 300e3) && !A1.segments.some(p => p.type === q.type && Math.min(p.t1, q.t1) - Math.max(p.t0, q.t0) > Math.min(0.8 * (q.t1 - q.t0), q.t1 - q.t0 - 15e3)));
      missed += lost.length;
      // hervatten: van echt vertrek tot de eerste gemeten plek
      let slow = 0, when = 0;
      for (let i = 1; i < rows.length; i++) {
        if (!(rows[i - 1][6] !== rows[i - 1][6]) || rows[i][6] !== rows[i][6]) continue;
        let j = at(rows[i][0]), still = 0; // terug tot hij 8 seconden stilstond (of tot het gat waarin hij zat)
        while (j > 0 && still < 8 && T[j][0] - T[j - 1][0] < 1500) { still = T[j][4] > 0.7 ? 0 : still + 1; j--; }
        j += still - 1;
        const s = Math.max(0, rows[i][0] - (T[j + 1]?.[0] ?? 0)) / 1000;
        if (s > slow) { slow = s; when = T[j][0]; }
      }
      const holes = rows.slice(1).map((r, i) => (r[0] - rows[i][0]) / 1000).filter(g => g > 30);
      worst = Math.max(worst, slow);
      const want = (rows[rows.length - 1][0] - rows[0][0]) / 1000 - holes.reduce((x, y) => x + y, 0), got = makeGpx(A1.points, {}).count;
      checks.push([got > want - 60, `${d.naam}: GPX loopt door in de pauze, ${got} van ${Math.round(want)} punten`]);
      line.push(`${d.naam}: ${hm(rows[0][0])} tot ${hm(rows[rows.length - 1][0])} (echt ${hm(d.t0)} tot ${hm(d.t1)}), ${runs(A1).length}/${runs(R).length} afdalingen, ${lifts(A1).length}/${lifts(R).length} liften, klaar om ${hm(+day[2])}, hervat binnen ${slow.toFixed(1)} s (${hm(when)}), ${holes.length} gaten, ontbreekt ${lost.map(q => q.type + ' ' + q.name + ' ' + hm(q.t0) + ' ' + JSON.stringify(A1.segments.filter(p => p.type === q.type && p.t0 < q.t1 && p.t1 > q.t0).map(p => [p.name, Math.round((p.t0 - q.t0) / 1e3), Math.round((p.t1 - q.t1) / 1e3)])))}`);
      checks.push([Math.abs(first[0].t0 - first[1].t0) < 5e3, d.naam + ': eerste afdaling compleet'],
        [rows[0][0] <= lifts(R)[0].t0 + 5e3, d.naam + ': de eerste lift zit er ook helemaal bij'],
        [rows[0][0] > d.t0 - 10 * 60e3 && rows[rows.length - 1][0] < d.t1 + 6 * 60e3, d.naam + ': heen- en terugreis eraf']);
    });
    console.log([how, ...line, `gps aan: wacht ${gps[0].map(x => Math.round(x / 60)).join(' van ')} min, opnemen ${gps[1].map(x => Math.round(x / 60)).join(' van ')}, pauze ${gps[2].map(x => Math.round(x / 60)).join(' van ')}`].join('\n  '));
    const stand = res.filter(r => r[0] === 'stand').map(r => [+r[1], +r[2]]);
    if (process.env.SOORT === undefined && how !== 'geensensor') for (const [a, b] of W.stil) assert.ok(!stand.some(([t, s]) => s === 2 && t > a && t < b + 60e3), 'een stilstaande lift is geen pauze');
    if (W.stil.length && how !== 'geensensor') assert.ok(stand.some(([t, s]) => s === 2 && t > W.dagen[1].t0 && t < W.dagen[1].t1 - 3600e3), 'lunch zonder ontvangst is wel een pauze');
    for (const c of checks) assert.ok(...c);
    assert.equal(missed, 0, 'gemiste afdalingen of liften');
    assert.ok(worst <= 15, `hervatten na ${worst} s`);
    if (how === 'geensensor') return; // zonder bewegingssensor neemt Firn door en kijkt hij vaker
    assert.ok(gps[0][0] / gps[0][1] < (process.env.SOORT ? 0.08 : 0.02) && gps[2][0] <= gps[2][1] * 0.15, 'gps in wacht en pauze alleen om te controleren');
  });
}
