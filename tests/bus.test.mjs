// Bus en trein: dienstregeling, rekenen, haltes, mijn halte, navigatie. Draaien: node --test tests/bus.test.mjs
// Alle ritten in de Android-simulatie van Automatisch: SOORT=bus node --test tests/auto.test.mjs
import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, open, ready, tracks } from './lib/app.mjs';
import { ROOT, env } from './lib/env.mjs';
import * as B from '../web/js/bus.js';
import { parseCsv, buildIndex, analyse } from '../web/js/analyse.js';

const J = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/bus.json'), 'utf8')), T = s => Date.parse(s + '+01:00'), Z = s => Date.parse(s + '+02:00'), BOUW = path.join(ROOT, 'tools/bus/bouw.mjs');
B.use(J);
const HZ = [11.87286, 47.28923], ROS = [11.89944, 47.23719], HALTE = { latitude: 47.2597, longitude: 11.8942, accuracy: 12 };
const dep = (l, k = 'dep') => l.map(x => (x[k] == null ? '-' : B.hhmm(x[k]))).join(' '), naar = (h, s, p) => B.tussen(h, B.GEBIED[s] || s, T('2026-12-28T00:10'), p);
let b; before(async () => { b = await launch(); }); after(async () => b.close());
afterEach(async () => { for (const c of b?.contexts() || []) await c.close(); });
const LS = { cam: { center: [11.8942, 47.2597], zoom: 14.4, bearing: 0 } }, idle = { tracks: [], recording: null };
const start = async o => { const s = await open(b, { native: idle, ...o, ls: { ...LS, ...o?.ls } }); await ready(s.page); await s.page.waitForFunction(() => import('/js/bus.js').then(m => m.ready())); return s; };
const text = (p, s) => p.evaluate(s => document.querySelector(s)?.textContent.replace(/\s+/g, ' ') || '', s), go = (p, h) => p.evaluate(h => { location.hash = h; }, h);

test('de dienstregeling klopt met de controle, en de controle ziet fouten', { skip: !fs.existsSync(BOUW) }, async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'firn-bus-')), 'bus.json'); execFileSync('node', [BOUW, f], { stdio: 'ignore' });
  assert.equal(fs.readFileSync(f, 'utf8'), JSON.stringify(J), 'web/data/bus.json is niet bijgewerkt: draai node tools/bus/bouw.mjs'); fs.rmSync(path.dirname(f), { recursive: true });
  const m = await import(BOUW); assert.deepEqual(m.controle(), []);
  const r = m.diensten[0].r[1], fout = (doe, terug, re) => { doe(); const l = m.controle(); terug(); assert.ok(l.some(x => re.test(x)), `${re} niet gezien: ${l}`); };
  fout(() => { r.t[2][1] -= 20; }, () => { r.t[2][1] += 20; }, /loopt terug/); fout(() => m.diensten[0].r.push(r), () => m.diensten[0].r.pop(), /dubbel/);
  const a = r.t[0][0]; fout(() => { r.t[0][0] = 'mayrhofen'; }, () => { r.t[0][0] = a; }, /volgorde of plek/); fout(() => { m.diensten[0].tot = '2026-01-01'; }, () => { m.diensten[0].tot = J.diensten[0].tot; }, /geldigheid/);
  assert.deepEqual(m.controle(), []);
});
test('tijden zoals ze in de officiële tabellen staan', () => {
  // lijn 4, skiroute open: Landhaus Alpenherz naar Kaltenbach, en terug
  assert.match(dep(naar('alpenherz', 'hochzillertal')), /^08:55 09:33 09:54 10:30 11:30 /); assert.match(dep(naar('alpenherz', 'hochzillertal'), 'arr'), /^09:00 09:38 09:59 10:35 11:35 /);
  assert.equal(dep(naar('hzt', 'alpenherz')), '13:50 14:20 14:50 15:20 15:50 16:20 16:50 17:20 17:50 18:00'); assert.equal(dep(naar('hzt', 'alpenherz'), 'arr'), '13:55 14:25 14:55 15:25 15:55 16:25 16:55 17:25 17:55 18:26');
  assert.match(dep(naar('firstmtn', 'hochzillertal')), /^08:03 08:39 09:13 09:43 10:13 11:13 /); assert.match(dep(naar('hzt', 'firstmtn'), 'arr'), /^14:05 14:20 14:35 14:50 /); assert.match(dep(naar('skiroute', 'hzt')), /^08:18 08:51 09:29 09:50 10:00 10:15 10:26 10:30 /);
  // skiroute dicht: andere tabel
  const d = B.tussen('hzt', 'alpenherz', T('2027-03-20T12:00')); assert.equal(dep(d), '14:00 14:30 15:00 15:30 16:00 16:30 17:00 17:30 18:00'); assert.equal(dep(B.tussen('alpenherz', 'hzt', T('2027-03-20T12:00')).slice(0, 2)), '08:53 09:33');
  // Arena lijn 8: aankomst terug staat niet in de tabel, Krapferhäusl alleen om 15:15 en 16:30
  assert.equal(dep(naar('alpenherz', 'arena')), '08:08 08:38 09:08 09:38 10:08 11:08'); assert.equal(dep(naar('ros', 'alpenherz')), '14:30 15:15 16:00 16:30 17:20'); assert.equal(dep(naar('ros', 'alpenherz'), 'arr'), '- - - - -'); assert.equal(dep(naar('ros', 'krapf').filter(x => x.l === 'a8')), '15:15 16:30');
  // Thurnbach staat onderaan de tabel, maar de korte ritten beginnen daar
  assert.equal(dep(naar('a8_thurnbachb', 'kar')), '08:00 08:42 09:00 09:42 10:00 11:00');
  // trein
  assert.match(dep(naar('aschau', 'kaltenbach').filter(x => x.l === 'zb')), /^06:01 06:25 06:51 07:48 08:34 09:04 .* 18:34 19:27 20:04$/); assert.match(dep(naar('aschau', 'mayrhofen').filter(x => x.l === 'zb'), 'arr'), /^07:20 07:45 08:39 08:59 .* 19:59 20:55$/);
});
test('dagen: werkdag, zaterdag, feestdag, na middernacht, buiten het seizoen', () => {
  const bus = s => dep(B.tussen('aschau', 'zell', T(s + 'T12:00')).filter(x => x.l === 'b8330'));
  assert.equal(bus('2027-01-07'), '06:38 08:33 09:33 10:33 11:33 13:33 14:33 17:33 18:33 19:33 20:58 22:00'); // donderdag
  assert.equal(bus('2027-01-09'), '00:23 10:33 11:33 13:33 14:33 17:33 20:58 22:00 00:23'); // zaterdag: de late bus van vrijdag en die van vanavond
  assert.equal(bus('2027-01-06'), '10:33 17:33 20:58 22:00'); assert.equal(bus('2027-01-10'), '00:23 10:33 17:33 20:58 22:00'); // Driekoningen en zondag
  const laat = B.tussen('aschau', 'zell', T('2027-01-10T00:05')); assert.equal(dep(laat.slice(0, 1)), '00:23', 'zondag om 00:05 komt de bus van zaterdag nog'); assert.equal(laat[0].at, T('2027-01-10T00:23'));
  assert.equal(B.periode('h4', T('2027-04-07T10:00')).k, 'beperkt'); assert.equal(B.periode('h4', T('2027-05-07T10:00')).k, 'voorbij'); assert.equal(B.periode('a8', T('2026-12-19T10:00')).k, 'nog niet'); assert.equal(B.periode('a8', Z('2027-04-11T23:30')), null);
  assert.equal(naar('alpenherz', 'hochzillertal', 100).length, 0); assert.equal(B.tussen('aufenfeld', 'ros', Z('2027-03-29T08:00'))[0].at, Z('2027-03-29T08:10'), 'zomertijd');
  assert.ok(!B.tussen('aschau', 'kar', Z('2027-04-14T08:00')).length && B.tussen('aschau', 'ros', Z('2027-04-14T08:00')).length, 'Karspitzbahn alleen tot en met 11 april');
});
test('de skiroute: echte stand van vandaag gaat voor, morgen weer de verwachting', () => {
  const n = T('2026-12-28T12:00'); assert.deepEqual(B.dienst('h4', n), { als: 'open', echt: false });
  B.setRoute('dicht', n); assert.deepEqual(B.dienst('h4', n), { als: 'dicht', echt: true }); assert.equal(B.tussen('hzt', 'alpenherz', n)[0].dep, 840); assert.equal(B.dienst('h4', n, 1).als, 'open'); B.setRoute(null, n);
  assert.equal(B.tussen('hzt', 'alpenherz', n)[0].dep, 830);
});
test('naar de lift en naar huis: halte in de buurt, looptijd, laatste bus', () => {
  const p = [11.8942, 47.2597], n = T('2026-12-28T08:35'); let x = B.naarLift(p, HZ, 'firstmtn', n); assert.equal(x.halte.id, 'firstmtn'); assert.equal(x.rit.dep, 519); assert.equal(x.rit.arr, 540);
  assert.equal(B.naarLift(p, ROS, null, n).rit.l, 'a8'); assert.equal(B.naarLift(p, HZ, 'firstmtn', T('2026-12-28T08:39:30')).rit.dep, 519, 'net gemist'); assert.equal(B.naarLift([11.8729, 47.2890], HZ, null, n), null, 'je bent er al'); assert.equal(B.naarLift([11.863, 47.167], HZ, 'firstmtn', n), null, 'vanuit Mayrhofen is er geen rechtstreekse');
  x = B.naarHuis(HZ, 'firstmtn', T('2026-12-28T16:10')); assert.equal(x.rit.dep, 980); assert.ok(!x.mis); assert.equal(B.naarHuis(HZ, 'firstmtn', T('2026-12-28T18:05')).mis, true);
  assert.ok(B.naarHuis([11.89039, 47.26487], 'firstmtn', T('2026-12-28T16:10')).voet <= 12, 'eind van de skiroute: lopen kan ook'); assert.equal(B.naarHuis([11.83, 47.165], 'firstmtn', n), null, 'op de berg');
});
test('mijn rit rekent met dezelfde tijden, en weet waar je rechtstreeks komt', () => {
  const n = T('2026-12-28T08:00'), d = (a, z, q = n) => dep(B.straks(B.rit(a, z), q).next.slice(0, 3));
  assert.equal(d('alpenherz', 'hochzillertal'), '08:55 09:33 09:54'); assert.equal(d('alpenherz', 'arena'), '08:08 08:38 09:08'); assert.equal(d('hochzillertal', 'alpenherz'), '13:50 14:20 14:50'); assert.equal(B.rit('alpenherz', 'arena').soort, 'heen'); assert.equal(B.rit('arena', 'alpenherz').soort, 'terug');
  assert.equal(B.rit('mayrhofen', 'hochzillertal'), null, 'overstappen kan niet'); assert.equal(B.rit('alpenherz', 'bestaatniet'), null); assert.equal(B.plaats('constructor'), null); assert.equal(B.alsGebied('hzt'), 'hochzillertal');
  const l = B.straks(B.rit('arena', 'alpenherz'), T('2026-12-28T20:00')); assert.equal(l.next.length, 0); assert.equal(B.hhmm(l.morgen.dep), '14:30');
  // wat de kiezer aanbiedt is precies wat tussen() ooit vindt
  const dagen = ['2026-12-28', '2027-01-02', '2027-01-03', '2027-03-20', '2027-04-08', '2027-04-14'].map(x => T(x + 'T12:00')), P = [...J.haltes.map(h => h.id), 'hochzillertal', 'arena'];
  for (const a of ['alpenherz', 'aschau', 'arena', 'a6_hausleoabz', 'krapf']) for (const z of P) if (a !== z) assert.equal(B.rechtstreeks(a, z).length > 0, dagen.some(q => B.tussen(B.GEBIED[a] || a, B.GEBIED[z] || z, q).length), `${a} ${z}`);
});
test('mijn rit: kiezen, omdraaien, bewaren, terugrit in de middag, wissen, onbekende halte', async () => {
  let { page: p, errors, seen, ctx } = await start({ now: T('2026-12-28T08:35'), hash: '#bus', ls: { halte: 'alpenherz' } }); const rit = () => p.evaluate(() => JSON.parse(localStorage.getItem('rit')));
  await p.waitForSelector('.rit'); assert.match(await text(p, '.rit'), /VanLandhaus AlpenherzNaarSkigebied of halte/, 'mijn halte is alvast Van'); assert.equal(await rit(), null);
  await p.click('[data-k=naar]'); await p.waitForSelector('#bg'); assert.match(await text(p, '#bg'), /^Hochzillertal.*Zillertal Arena/); await p.fill('#bq', 'mayrhofen'); assert.match(await text(p, '#bl'), /Geen halte gevonden waar je vanaf Landhaus Alpenherz rechtstreeks komt/); await p.fill('#bq', '');
  await p.click('#bg [data-id=hochzillertal]'); await p.waitForSelector('.rit .bus-r'); assert.deepEqual(await rit(), { van: 'alpenherz', naar: 'hochzillertal' }); assert.match(await text(p, '.rit'), /08:55over 20 min.*09:33.*09:54.*Laatste 18:26.*Terug om 13:50, de laatste 18:00/);
  await p.click('[data-act=ritom]'); assert.deepEqual(await rit(), { van: 'hochzillertal', naar: 'alpenherz' }); assert.match(await text(p, '.rit'), /VanHochzillertalNaarLandhaus Alpenherz ?13:50.*Laatste terug 18:00.*Heen om 08:55/);
  await go(p, 'kaart'); await p.waitForSelector('.bus-k'); assert.match(await text(p, '.bus-k'), /08:55 naar Hochzillertal/, "ook omgedraaid: 's ochtends naar de lift"); await go(p, 'bus'); await p.waitForSelector('.rit'); await p.click('[data-act=ritom]');
  await p.evaluate(ms => window.__shift(ms), 7 * 3600e3); await go(p, 'sneeuw'); await p.waitForSelector('[data-zone=bus]'); assert.match(await text(p, '[data-zone=bus]'), /Terug naar Landhaus Alpenherz15:50Van Hochzillertal.*Laatste terug 18:00/); await go(p, 'kaart'); await p.waitForSelector('.bus-k'); assert.match(await text(p, '.bus-k'), /15:50 terug van Hochzillertal.*Laatste 18:00/);
  await go(p, 'bus'); await p.waitForSelector('.rit'); assert.match(await text(p, '.rit'), /VanLandhaus AlpenherzNaarHochzillertal/, 'op het scherm blijft je keuze staan'); await p.click('[data-act=ritwis]'); assert.equal(await rit(), null); assert.match(await text(p, '.rit'), /NaarSkigebied of halte/); assert.equal(await p.evaluate(() => localStorage.getItem('halte')), '"alpenherz"');
  assert.ok(!seen.some(u => /alpenherz/i.test(u)), 'mijn rit gaat nergens heen'); assert.deepEqual(errors, []); await ctx.close();
  ({ page: p, errors } = await start({ now: T('2026-12-28T08:35'), hash: '#bus', ls: { rit: { van: 'weg', naar: 'arena' } } })); await p.waitForSelector('.rit'); assert.match(await text(p, '.rit'), /VanKies je halteNaarZillertal Arena/); await go(p, 'kaart'); await p.waitForTimeout(300); assert.equal(await text(p, '.bus-k'), ''); assert.deepEqual(errors, []);
});
test('een dag in bus en trein is geen afdaling en geen lift', async () => {
  const E = await env(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'firn-bus-')); execFileSync('node', [path.join(ROOT, 'tests/lib/week.mjs'), dir, 'bus'], { stdio: 'ignore' });
  const W = JSON.parse(fs.readFileSync(path.join(dir, 'waarheid.json'))), L = fs.readFileSync(path.join(dir, 'week.csv'), 'utf8').split('\n').filter(Boolean).map(l => l.split(',')), ix = buildIndex(E.runs, E.lifts), R = W.reizen.filter(r => r[1] < T('2026-12-28T06:00')); fs.rmSync(dir, { recursive: true });
  assert.ok(R.length >= 12, R.length + ' ritten');
  const csv = L.filter(l => +l[0] >= R[0][0] && +l[0] <= R.at(-1)[1]).map(l => [l[0], l[1], l[2], l[3], '', l[4], l[5]].join(',')).join('\n'), A = analyse(parseCsv(csv), ix, E.dem);
  assert.equal(A.stats.runs, 0, 'afdalingen'); assert.equal(A.stats.lifts, 0, 'liften');
});
test('tik op een halte: vertrekken, hele dag, laatste terug en mijn halte', async () => {
  const { page: p, errors, seen } = await start({ now: T('2026-12-28T08:35') });
  const at = await p.evaluate(async () => { const m = (await import('/js/app.js'))._map(); await new Promise(r => (m.loaded() ? r() : m.once('idle', r))); const q = m.project([11.8941, 47.2596]); return [q.x, q.y]; }); await p.waitForTimeout(800);
  await p.touchscreen.tap(...at); await p.waitForSelector('#sheet .bus-g'); const t = await text(p, '#sheet');
  assert.match(t, /first mountain Zillertal.*Naar Hochzillertal08:39over 4 min.*aan 09:00.*skiroute Aschau open, verwacht.*Naar Zillertal Arena09:02.*Karspitzbahn 09:15, Rosenalmbahn 09:18.*Terug van Hochzillertal13:50.*Laatste terug 18:00.*staat niet in de dienstregeling/);
  await p.click('#sheet [data-k="firstmtnheen-hochzillertal"]'); assert.match(await text(p, '#sheet .bus-d'), /08:39aan 09:0009:13/);
  assert.equal(await text(p, '.bus-k'), '', 'zonder mijn halte staat er niets op de kaart'); await p.click('#sheet [data-act=bushalte]'); assert.match(await text(p, '#sheet .bus-m'), /Dit is mijn halte/); await p.click('#sheet .x');
  assert.match(await text(p, '.bus-k'), /08:39 naar HochzillertalLijn 4, over 4 min\. Arena 09:02/);
  await go(p, 'sneeuw'); await p.waitForSelector('[data-zone=bus]'); assert.match(await text(p, '[data-zone=bus]'), /Vanaf first mountain Zillertal08:39Naar Hochzillertal/); await go(p, 'opnemen'); await p.waitForSelector('.start'); assert.match(await text(p, '[data-zone=bus]'), /Naar Arena/);
  await p.click('[data-zone=bus] [data-act=bus]'); await p.waitForSelector('.bus-p'); await p.evaluate(ms => window.__shift(ms), 7.5 * 3600e3); await p.evaluate(() => import('/js/bussen.js').then(m => m.refresh()));
  assert.match(await text(p, '.bus-p'), /mijn halte ?Terug van Hochzillertal16:20.*Laatste terug 18:00/, "'s middags eerst terug"); await go(p, 'kaart'); await p.waitForSelector('.bus-k'); assert.match(await text(p, '.bus-k'), /16:20 terug van Hochzillertal.*Laatste 18:00/);
  assert.ok(!seen.some(u => /firstmtn|47\.259|11\.894/i.test(u)), 'mijn halte gaat nergens heen'); assert.deepEqual(errors, []);
});
test('voorstel als je bij een halte bent, alleen ’s ochtends en ’s avonds; nee is nee', async () => {
  let s = await start({ now: T('2026-12-28T07:50'), geo: HALTE }); await s.page.waitForSelector('.bus-v'); assert.match(await text(s.page, '.bus-v'), /Is dit je halte\?first mountain Zillertal/); await s.page.click('.bus-v [data-act=busnee]'); assert.equal(await s.page.$('.bus-v'), null); await s.ctx.close();
  s = await start({ now: T('2026-12-28T20:10'), geo: HALTE }); await s.page.click('.bus-v [data-act=bushalte]'); assert.match(await text(s.page, '.bus-k'), /Morgen 08:02 naar Arena/); await s.ctx.close();
  s = await start({ now: T('2026-12-28T13:00'), geo: HALTE }); await s.page.waitForTimeout(600); assert.equal(await s.page.$('.bus-v'), null); await s.ctx.close();
  s = await start({ now: T('2026-12-28T07:50'), geo: { latitude: 47.1656, longitude: 11.8145, accuracy: 5 } }); await s.page.waitForTimeout(600); assert.equal(await s.page.$('.bus-v'), null);
});
test('kaartlaag aan en uit, tijden buiten het seizoen, en een telefoon in een andere tijdzone', async () => {
  let { page: p, errors } = await start({ now: T('2026-12-28T09:00') }); const lagen = () => p.evaluate(() => import('/js/app.js').then(a => ['bus0', 'halte', 'trein0'].map(l => !!a._map().getLayer(l)))); assert.deepEqual(await lagen(), [true, true, true]);
  await p.click('[data-act=layers]'); await p.click('[data-v=bus]'); await p.waitForFunction(() => import('/js/app.js').then(a => !a._map().getLayer('bus0'))); assert.equal(await p.getAttribute('[data-v=bus]', 'aria-checked'), 'false'); assert.deepEqual(errors, []); await p.context().close();
  ({ page: p } = await start({ now: Z('2027-04-20T09:00'), hash: '#bus/firstmtn' })); assert.match(await text(p, '.bus-p'), /Naar HochzillertalReed tot en met 4 april\. Nieuwe tijden hebben we nog niet\.Kijk op de officiële pagina/); assert.equal(await p.getAttribute('.bus-p .links a', 'href'), 'https://www.hochzillertal.com/skiregion/skibus-zug'); await p.context().close();
  ({ page: p } = await start({ now: T('2026-12-28T08:35'), hash: '#bus/firstmtn', tz: 'Europe/London' })); assert.match(await text(p, '.bus-p'), /08:39over 4 min.*klok van Oostenrijk/);
});
test('navigatie: bus in de aanloop, in de melding, en naar huis aan het eind', async () => {
  const now = T('2026-12-28T08:35'), { page: p, errors } = await start({ now, geo: HALTE, ls: { halte: 'firstmtn' } }), out = k => p.evaluate(k => window.__log.filter(l => l[0] === k).at(-1)?.[1] || '', k);
  await p.evaluate(() => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D.lifts.find(f => f.properties.n === 'Hochzillertal I').properties.id, true))); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start'); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const fix = (o, dt = 0) => p.evaluate(async ([o, dt]) => { if (dt) window.__shift(dt); window.onFirnFix({ t: Date.now(), acc: 6, speed: .2, alt: 560, ...o }); }, [o, dt]);
  await fix({ lat: 47.2597, lon: 11.8942 }); assert.match(await text(p, '.nv-bus'), /Bus 4 om 08:39 vanaf first mountain Zillertal, aan 09:00Je staat bij de halte/); assert.match(await out('note'), /k=way/); assert.match(await out('note'), /bus=Bus 4 om 08:39, aan 09:00/);
  await fix({ lat: 47.272, lon: 11.894, speed: 14 }, 6 * 60e3); assert.equal(await text(p, '.nv-bus'), '', 'in de bus zelf geen volgende bus');
  // aankomst in het dal: de bus naar je eigen halte
  await p.evaluate(async () => { window.__shift(7.4 * 3600e3); const n = await import('/js/nav.js'), S = n._s; S.way = null; S.end = true; S.pos = [11.8729, 47.2891]; S.vague = 0; n.draw(); });
  await p.waitForFunction(() => /Bus 4 om 16:20 vanaf Dalstation Hochzillertal, aan 16:35/.test(document.querySelector('.nv-bus')?.textContent || '')); assert.deepEqual(errors, []);
});
