// Hoe vers is de liftstatus, in woorden: elk moment van de dag, elke tijdzone, volle opslag. Zonder browser. Draaien: node --test tests/stand.test.mjs
process.env.TZ = 'Europe/Vienna';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
let full = false, now = 0; const mem = new Map(), real = Date;
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('vol'); mem.set(k, v); } };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.dispatchEvent = () => {};
globalThis.Date = class extends real { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } };
const T = (d, s) => real.parse(`2026-12-${d}T${s}:00+01:00`), read = n => JSON.parse(fs.readFileSync(new URL(`./live/${n}.json`, import.meta.url)));
let stand = T(25, '13:40'), broken = /niets/; const calls = [];
globalThis.fetch = async u => { const m = /at\/(.+?)(\.details)?\.json/.exec(u); if (!m) throw new Error('geen net'); calls.push(m[0]); if (broken.test(u)) return new Response('', { status: 500 }); return new Response(JSON.stringify({ ...read((m[2] ? 'lrd_' : 'lr_') + m[1]), fetched_at: new real(stand).toISOString() })); };
const L = await import('../web/js/live.js'), LR = () => L.liftKeys().filter(k => k.startsWith('lr'));
const at = async (t, a) => { now = t; await L.loadAll(LR()); const z = L.look(a); return [z.k, z.kop, z.sub, z.next].join(' | '); };

test('de hele dag door: wat er staat klopt met de klok en noemt altijd wanneer er gekeken is', async () => {
  assert.equal(L.look('mayrhofen', now = T(25, '14:20')).k, 'leeg');
  assert.equal(await at(T(25, '14:20'), 'mayrhofen'), 'nu | Nagekeken 14:20 | Liften, stand 13:40 | ');
  assert.equal(await at(T(25, '21:15'), 'mayrhofen'), 'dicht | Liften dicht | Nagekeken 21:15, stand 13:40 | Open morgen vanaf 07:30');
  assert.equal(await at(T(25, '21:15'), null), 'dicht | Liften dicht | Nagekeken 21:15, stand 13:40 | Open morgen vanaf 07:30');
  assert.equal(await at(T(25, '21:40'), 'mayrhofen'), 'dicht | Liften dicht | Nagekeken 21:15, stand 13:40 | Open morgen vanaf 07:30', 'binnen het uur: niet gekeken, dus ook niet zeggen');
  assert.equal(await at(T(26, '00:10'), 'mayrhofen'), 'vroeg | Liften nog dicht | Nagekeken 00:10, stand gisteren 13:40 | Open vanaf 07:30');
  assert.equal(await at(T(26, '07:29'), 'spieljoch'), 'vroeg | Liften nog dicht | Nagekeken 07:29, stand gisteren 13:40 | Open vanaf 08:30');
  assert.equal(await at(T(26, '08:35'), 'mayrhofen'), 'oud | Geen liftstatus van vandaag | Nagekeken 08:35, stand gisteren 13:40 | ');
  assert.equal(await at(T(26, '21:15'), 'hintertux'), 'dicht | Liften dicht | Nagekeken 21:15, stand gisteren 13:40 | ', 'tijden van Hintertux kennen we niet: dan ook geen opening');
});
test('elk gebied sluit op zijn eigen tijd; buiten het seizoen geen opening', async () => {
  mem.clear(); stand = T(25, '13:40'); await at(T(25, '16:45'));
  assert.equal(L.look('spieljoch').k, 'dicht'); assert.equal(L.look('mayrhofen').k, 'nu'); assert.ok(!L.fresh(stand, now, 'spieljoch') && L.fresh(stand, now, 'mayrhofen'));
  now = real.parse('2027-04-20T21:00:00+02:00'); mem.clear(); await L.loadAll(LR()); assert.equal(L.look('spieljoch').next, '', 'Spieljoch stopt op 29 maart');
});
test('telefoon in een andere tijdzone: openingstijden blijven die van Tirol', async () => {
  for (const z of ['America/New_York', 'Asia/Bangkok', 'Europe/London']) {
    process.env.TZ = z;
    assert.ok(L.fresh(T(25, '13:40'), T(25, '14:00')), z + ' open'); assert.ok(!L.fresh(T(25, '13:40'), T(25, '17:30')), z + ' dicht');
    assert.equal(L.opening('mayrhofen', T(26, '05:00')).s, 'vroeg', z);
  }
  process.env.TZ = 'Europe/Vienna';
});
test('verversen: gelukt, te vroeg, deels en helemaal niet', async () => {
  mem.clear(); now = T(25, '21:15'); stand = T(25, '13:40'); calls.length = 0;
  let x = await L.refresh('mayrhofen'); assert.deepEqual([x.r, x.note], ['nieuw', '']); assert.equal(calls.length, 10);
  now += 5 * 60e3; x = await L.refresh('mayrhofen'); assert.deepEqual([x.r, x.note, calls.length], ['wacht', 'Net al nagekeken, weer vanaf 22:15.', 10]); assert.match(L.look('mayrhofen').sub, /Nagekeken 21:15/);
  now = T(25, '22:16'); x = await L.refresh('mayrhofen'); assert.deepEqual([x.r, x.note], ['zelfde', '']); assert.equal(L.look('mayrhofen').sub, 'Nagekeken 22:16, stand 13:40');
  mem.clear(); broken = /mayrhofen/; now = T(25, '23:30'); x = await L.refresh(null); assert.deepEqual([x.r, x.note], ['nieuw', 'Nu nagekeken: Hintertux, Hochzillertal, Zillertal Arena en Spieljoch. Niet gelukt: Mayrhofen.']);
  assert.match(L.look(null).sub, /Niet binnen: Mayrhofen$/, 'een gebied dat ontbreekt blijft genoemd');
  x = await L.refresh('mayrhofen'); assert.deepEqual([x.r, x.note], ['mislukt', 'Ophalen lukte niet om 23:30.']); broken = /niets/;
});
test('opslag vol: het antwoord geldt toch, zolang de app open is', async () => {
  mem.clear(); full = true; now = T(25, '14:20') + 864e5 * 2; stand = now - 60e3; await L.loadAll(LR()); full = false;
  assert.equal(mem.size, 0); assert.equal(L.look('mayrhofen').kop, 'Nagekeken 14:20');
});
