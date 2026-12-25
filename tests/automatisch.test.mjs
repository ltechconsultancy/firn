// Scherm Opnemen met Automatisch: schakelaar, wacht, pauze, dag klaar en doorgaan. node --test tests/automatisch.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, tracks, DEVICE, NOW } from './lib/app.mjs';
const b = await launch(), T = await tracks();
after(() => b.close());
const idle = auto => ({ tracks: [...T.old], recording: null, auto }), busy = auto => ({ tracks: [T.today, ...T.old], recording: T.today.id, auto });
const log = p => p.evaluate(() => window.__log), text = p => p.textContent('.page');
const small = p => p.evaluate(() => [...document.querySelectorAll('.page button')].filter(e => { const r = e.getBoundingClientRect(); return r.height < 48 || r.right > innerWidth + 1; }).map(e => e.textContent));

test('schakelaar aan en uit, en de reden als het niet kan', async () => {
  const s = await open(b, { native: idle(), hash: '#opnemen' }), p = s.page;
  await p.click('[data-act=auto]');
  await p.waitForSelector('[data-act=auto][aria-checked=true]');
  assert.match(await text(p), /Wacht op de lift/);
  assert.deepEqual((await log(p)).filter(l => l[0] === 'auto'), [['auto', true]]);
  assert.deepEqual(await small(p), []);
  await p.waitForTimeout(700); await p.click('[data-act=auto]');
  await p.waitForSelector('[data-act=auto][aria-checked=false]');
  assert.deepEqual(s.errors, []); await s.ctx.close();
  const n = await open(b, { native: { ...idle(), device: { ...DEVICE, perm: { location: false, notify: true } } }, hash: '#opnemen' });
  await n.page.click('[data-act=auto]');
  assert.match(await n.page.textContent('#toast'), /toestemming/);
  assert.equal(await n.page.getAttribute('[data-act=auto]', 'aria-checked'), 'false');
  await n.ctx.close();
});

test('pauze: geen snelheid, wel de cijfers; Stoppen in beeld, morgen weer vanzelf', async () => {
  const s = await open(b, { bars: 'knoppen', native: busy({ on: true, state: 'pauze', since: NOW - 12 * 60e3 }), hash: '#opnemen' }), p = s.page;
  await p.waitForSelector('#l-now h3', { timeout: 60000 });
  assert.match(await text(p), /Pauze.*Sinds 10:08.*telt niet mee/s);
  assert.equal(await p.locator('#l-v').count(), 0);
  assert.match(await p.textContent('#nav'), /Pauze/);
  assert.deepEqual(await small(p), []);
  const box = await p.locator('[data-act=ask]').boundingBox(), bar = await p.locator('#nav').boundingBox();
  assert.ok(box.y + box.height <= bar.y, 'Stoppen staat zonder scrollen in beeld');
  await p.click('[data-act=ask]');
  assert.match(await p.textContent('#modal'), /morgen wel/);
  await p.click('[data-act=stop]'); await p.click('[data-go=opnemen]');
  await p.waitForFunction(() => /Klaar voor vandaag/.test(document.querySelector('.page')?.textContent));
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('dag klaar: bekijken of toch doorgaan', async () => {
  const s = await open(b, { now: NOW + 8 * 3600e3, native: { tracks: [T.today, ...T.old], recording: null, auto: { on: true, day: T.today.id } }, hash: '#opnemen' }), p = s.page;
  assert.match(await text(p), /Dag opgeslagen/);
  await p.click('[data-act=goon]');
  await p.waitForSelector('#l-v');
  assert.ok((await log(p)).some(l => l[0] === 'goOn'));
  assert.deepEqual(s.errors, []); await s.ctx.close();
  const o = await open(b, { now: NOW + 30 * 3600e3, native: { tracks: [T.today, ...T.old], recording: null, auto: { on: true, day: T.today.id } }, hash: '#opnemen' });
  assert.equal(await o.page.locator('[data-act=goon]').count(), 0, 'een dag later staat die kaart er niet meer');
  await o.ctx.close();
});

test('brug voor navigeren: metingen, stem en trillen', async () => {
  const s = await open(b, { native: idle(), hash: '#opnemen' }), p = s.page;
  await ready(p);
  const r = await p.evaluate(async () => { const n = await import('/js/native.js'), a = n.navigate(true), v = n.state(); return { a, on: v.navigating, rec: v.recording, voice: v.voice, say: n.say('Over 200 meter links'), vib: n.vibrate([200, 100, 200]), off: n.navigate(false), after: n.state().recording }; });
  assert.deepEqual(r, { a: { ok: true }, on: true, rec: true, voice: 'ok', say: { ok: true }, vib: { ok: true }, off: { ok: true }, after: true });
  await s.ctx.close();
});
