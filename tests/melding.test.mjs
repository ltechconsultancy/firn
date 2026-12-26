// De melding: wat de app aan Android doorgeeft, het scherm Melding, de Toestelcheck en verversen zonder de app. Wat Android ermee doet staat in android/test/NoteTest.java.
import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, open, ready, shot, NOW, DEVICE } from './lib/app.mjs';
import { env, ROOT } from './lib/env.mjs';
import { ride } from './lib/rit.mjs';
import { skidag, DAGEN } from './lib/skidag.mjs';
import { parseCsv, buildIndex, analyse } from '../web/js/analyse.js';
let b;
const OUT = process.env.SHOTS, PENKEN = { latitude: 47.1705, longitude: 11.8006, accuracy: 5 }, idle = { tracks: [], recording: null };
before(async () => { b = await launch(); });
after(async () => b.close());
afterEach(async () => { for (const c of b?.contexts() || []) await c.close(); });
const log = (p, k) => p.evaluate(k => window.__log.filter(l => l[0] === k), k);
const obj = t => Object.fromEntries(t.split('\n').filter(Boolean).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const until = async (f, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 100)); } throw new Error('te lang gewacht: ' + f); };

test('skigebieden: aantallen, tijden, sneeuw en temperatuur, elk met hoe oud het is', async () => {
  const { page: p, errors } = await open(b, { native: idle }); await ready(p);
  const text = await until(async () => { const l = await log(p, 'noteAreas'), t = l.at(-1)?.[1]; return t && t.split('\n').every(x => x.split('\t')[2] && x.split('\t')[18]) && t; });
  const l = text.split('\n').map(x => x.split('\t'));
  assert.equal(l.length, 5); assert.ok(l.every(x => x.length === 20), 'twintig velden, zoals Area.java ze leest');
  await p.evaluate(() => { localStorage.setItem('area', '"arena"'); return import('/js/melding.js').then(m => m.areas()); });
  assert.match((await log(p, 'noteAreas')).at(-1)[1], /^arena\t/, 'het gebied dat je op de kaart hebt eerst');
  const m = l.find(x => x[0] === 'mayrhofen');
  assert.ok(+m[2] > 0 && +m[3] >= +m[2] && +m[5] >= +m[4]); assert.ok(NOW - m[6] < 12 * 3600e3 && NOW - m[7] < 60e3 * 5, 'stand en nagekeken');
  assert.match(m[10] + m[11], /^\d\d:\d\d\d\d:\d\d$/); assert.ok(+m[17] > 0); assert.ok(+m[18] < 10 && +m[19] > 0);
  assert.ok(m[15] === '' || +m[16] > 0, 'verse sneeuw nooit zonder tijd');
  assert.deepEqual(errors, []);
});

test('navigatie: bij elke meting doorgeven, ook met het scherm uit; knoppen in de melding doen het', async () => {
  const { page: p, errors } = await open(b, { native: idle, geo: PENKEN }); await ready(p);
  await p.waitForFunction(() => /stand \d/.test(document.querySelector('.low').textContent), null, { timeout: 90000 });
  await p.evaluate(() => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D.lifts.find(f => f.properties.n === 'Eggalmbahn').properties.id, true)));
  await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 }); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const r = await p.evaluate(() => import('/js/nav.js').then(n => n._s.r)), F = ride(r, NOW, { noise: 6 });
  const line = (await log(p, 'noteRoute')).map(l => l[1]).filter(Boolean); assert.equal(line.length, 1, 'de lijn één keer'); assert.match(line[0], /^47\d{5},11\d{5};/);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => !window.__zicht, configurable: true }); window.__log.splice(0); window.FirnNative.navigate = () => '{"ok":true}'; });
  // de klok loopt mee met de rit
  const got = await p.evaluate(F => import('/js/nav.js').then(n => { const t0 = Date.now(), o = []; for (const f of F) { const now = Date.now; Date.now = () => f.t - F[0].t + t0; n.fix({ ...f, t: Date.now() }); o.push(window.__log.filter(l => l[0] === 'note').at(-1)[1] + `\nnu=${Date.now()}`); Date.now = now; } return o; }), F.map(f => ({ ...f })));
  const s = got.map(obj);
  assert.ok(s.every(o => +o.t === +o.nu || o.k === 'end'), 'de tijd van de meting gaat mee');
  assert.deepEqual([...new Set(s.map(o => o.k))].filter(k => k !== 'off').sort(), ['end', 'lift', 'nav']);
  const turn = s.filter(o => ['links', 'rechts', 'rechtdoor'].includes(o.ico)); assert.ok(turn.length > 20 && turn.every(o => o.lead && o.name && +o.m >= 0 && o.c));
  assert.ok(s.filter(o => o.k === 'lift').every(o => +o.min >= 1 && o.lead.startsWith('Na de lift')));
  const go = s.filter(o => o.k === 'nav' || o.k === 'lift'); assert.ok(go.every(o => +o.done >= 0 && +o.done <= 1 && o.route.split(',').length === r.steps.length && +o.left >= 0)); assert.ok(+go.at(-1).along > +go[0].along + 500, 'verder langs de lijn');
  assert.ok(go.some(o => o['then.name']), 'daarna');
  assert.ok((await log(p, 'noteRoute')).length <= 2, 'alleen opnieuw bij een nieuwe route');
  // terug naar het begin van een nieuwe rit voor de knoppen
  await p.evaluate(() => { window.__zicht = 1; return import('/js/nav.js').then(n => { n._s.end = false; }); });
  await p.evaluate(() => { window.__log.splice(0); window.onFirnNote('say'); });
  assert.equal(obj((await log(p, 'note')).at(-1)[1]).say, '0', 'stem uit, en de knop weet het meteen');
  await p.evaluate(() => { window.__log.splice(0); window.onFirnNote('navstop'); });
  assert.equal((await log(p, 'note')).at(-1)[1], '', 'gestopt: melding leeg'); assert.equal(await p.evaluate(() => import('/js/nav.js').then(n => n.underway())), false);
  assert.deepEqual(errors, []);
});

test('aanloop: hemelsbreed en richting naar het begin', async () => {
  const { page: p, errors } = await open(b, { native: idle, geo: { latitude: 47.21, longitude: 11.70, accuracy: 5 } }); await ready(p);
  await p.evaluate(() => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D.lifts.find(f => f.properties.n === '6er Knorren').properties.id, true)));
  await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 }); await p.click('.nv-start'); await p.waitForSelector('.nv-maps');
  await p.evaluate(() => window.onFirnFix({ t: Date.now(), lat: 47.21, lon: 11.70, acc: 5, speed: 0 }));
  const o = obj((await log(p, 'note')).at(-1)[1]); assert.equal(o.k, 'way'); assert.ok(+o.m > 1000 && +o.deg >= 0 && +o.deg < 360 && o.name);
  assert.deepEqual(errors, []);
});

test('scherm Melding: stijl, uitgebreid of compact, privé, voorbeeld; te vinden bij i, Opnemen en Toestelcheck', async () => {
  for (const dark of [false, true]) {
    const { page: p, errors } = await open(b, { native: idle, hash: '#info', dark, scale: OUT ? 2 : 1 }); await ready(p);
    await p.click('[data-act=melding]'); await p.waitForSelector('.stijl');
    assert.equal(await p.locator('.stijl [aria-pressed=true]').getAttribute('data-v'), 'zwart', 'zwart is de standaard');
    for (const e of await p.locator('.page button:visible').all()) assert.ok((await e.boundingBox()).height >= 48);
    if (OUT) await shot(p, `${OUT}/${dark ? '191-scherm-melding-donker' : '190-scherm-melding'}.png`, dark);
    await p.click('.stijl [data-v=kaart]'); await p.click('[data-k=small][data-v=true]'); await p.click('[data-k=secret]');
    assert.deepEqual((await log(p, 'setNote')).map(l => l.slice(1)), [['style', 'kaart'], ['small', 'true'], ['secret', 'true']]);
    assert.equal(await p.locator('.stijl [aria-pressed=true]').getAttribute('data-v'), 'kaart'); assert.equal(await p.getAttribute('[data-k=secret]', 'aria-checked'), 'true');
    assert.equal(await p.locator('[data-k=live]').count(), 0, 'Live alleen als de telefoon het kan');
    await p.click('[data-act=demo]'); assert.deepEqual((await log(p, 'noteDemo')).at(-1), ['noteDemo', true]); assert.match(await p.textContent('[data-act=demo]'), /Stop voorbeeld/);
    await p.evaluate(() => { location.hash = 'opnemen'; }); await p.waitForSelector('.start'); assert.match(await p.textContent('[data-act=melding]'), /Stijl Kaart/);
    await p.evaluate(() => { location.hash = 'toestel'; }); await p.waitForSelector('[data-row=Melding]');
    const row = p.locator('[data-row=Melding]'); assert.equal(await row.getAttribute('data-st'), 'ok'); assert.match(await row.textContent(), /Op vergrendelscherm tonen/, 'wat HyperOS apart vraagt');
    if (OUT) { await row.evaluate(e => e.scrollIntoView({ block: 'center' })); await shot(p, `${OUT}/${dark ? '193-toestelcheck-melding-donker' : '192-toestelcheck-melding'}.png`, dark); }
    await row.locator('[data-act=melding]').click(); await p.waitForSelector('.stijl');
    assert.deepEqual(errors, []); await p.context().close();
  }
});

test('Toestelcheck zegt wat er mis is met de melding', async () => {
  for (const [note, perm, re] of [[{}, false, /Zonder toestemming/], [{ channel: false }, true, /staat uit bij Android/], [{ lock: false }, true, /niet op je vergrendelscherm/]]) {
    const { page: p } = await open(b, { native: { ...idle, note, device: { ...DEVICE, perm: { location: true, notify: perm } } }, hash: '#toestel' }); await p.waitForSelector('[data-row=Melding]', { timeout: 60000 });
    const row = p.locator('[data-row=Melding]'); assert.equal(await row.getAttribute('data-st'), 'todo'); assert.match(await row.textContent(), re);
    await row.locator('[data-act=settings]').click(); assert.deepEqual((await log(p, 'settings')).at(-1), ['settings', 'note']); await p.context().close();
  }
});

test('ververs.html: zelfde grenzen als de knop in de app, en daarna klaar', async () => {
  const seen = [], { page: p, errors } = await open(b, { native: idle, seen }); await ready(p);
  await until(async () => (await log(p, 'noteAreas')).length); await p.waitForTimeout(1500);
  const lr = () => seen.filter(u => u.includes('liftradar')).length, was = lr(); assert.ok(was > 0);
  const q = await p.context().newPage(); q.on('pageerror', e => errors.push(String(e)));
  await q.addInitScript(o => { window.__firn = o; }, { device: DEVICE, tracks: [] }); await q.addInitScript({ path: path.join(ROOT, 'tests/lib/nep_native.js') });
  const run = async (hash, shift) => { await q.goto('about:blank'); await q.goto(`https://firn.local/ververs.html${hash}`); return (await until(async () => (await log(q, 'done'))[0]))[1]; };
  const dates = now => q.addInitScript(now => { const D0 = Date, off = now - D0.now(); window.Date = class extends D0 { constructor(...a) { if (a.length) super(...a); else super(D0.now() + off); } static now() { return D0.now() + off; } }; }, now);
  await dates(NOW + 5 * 60e3);
  assert.match(await run('#hand/mayrhofen'), /Net al nagekeken, weer vanaf \d\d:\d\d/); assert.equal(lr(), was, 'LiftRadar niet binnen het uur');
  await dates(NOW + 61 * 60e3);
  assert.equal(await run('#hand/mayrhofen'), ''); assert.ok(lr() > was, 'na een uur wel'); const n = lr();
  assert.equal((await log(q, 'noteAreas')).length, 1, 'de nieuwe stand is doorgegeven');
  assert.equal(await run('#mayrhofen'), ''); assert.equal(lr(), n, 'vanzelf ook niet vaker');
  assert.deepEqual(errors, []);
});

test('cijfers in de melding (Day.java) kloppen met Dagen (analyse.js)', async () => {
  const E = await env(), ix = buildIndex(E.runs, E.lifts), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'firn-dag-')), S = path.join(ROOT, 'android/src/nl/ltechconsultancy/firn'), jdk = process.env.JAVA_HOME || path.join(os.homedir(), 'jdk-17');
  try {
    execFileSync(path.join(jdk, 'bin/javac'), ['-encoding', 'UTF-8', '-d', dir, ...['Day', 'Names', 'Terrain'].map(n => path.join(S, n + '.java')), path.join(ROOT, 'android/test/DayTest.java')]);
    const f = [], want = [];
    for (const k of Object.keys(DAGEN)) for (const seed of [1, 2]) { const d = skidag(E, { ...DAGEN[k], start: Date.UTC(2026, 11, 24, 7, 40), seed }), p = path.join(dir, `${k}-${seed}.csv`); fs.writeFileSync(p, d.csv); f.push(p); want.push([k + seed, analyse(parseCsv(d.csv), ix, E.dem).stats]); }
    const o = execFileSync(path.join(jdk, 'bin/java'), ['-cp', dir, 'nl.ltechconsultancy.firn.DayTest', path.join(ROOT, 'web/data'), ...f]).toString().trim().split('\n').map(x => JSON.parse(x));
    want.forEach(([n, s], i) => {
      const j = o[i], pct = (a, b) => Math.abs(a / b * 100 - 100);
      assert.ok(Math.abs(j.runs - s.runs) <= 1, `${n} afdalingen ${j.runs}/${s.runs}`); assert.ok(Math.abs(j.lifts - s.lifts) <= 1, `${n} liften ${j.lifts}/${s.lifts}`);
      assert.ok(pct(j.drop, s.drop) < 5, `${n} gedaald ${j.drop}/${s.drop}`); assert.ok(pct(j.dist, s.dist) < 5, `${n} afstand ${j.dist}/${s.dist}`); assert.ok(Math.abs(j.top - s.top * 3.6) < 6, `${n} top ${j.top}/${s.top * 3.6}`);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
