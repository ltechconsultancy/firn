// Volgen: de server, het slot, de kijkpagina en de app. Draaien: node --test tests/volg.test.mjs
// De zender zelf (Volg.java in de echte dienst): android/test/VolgTest.java, via android/test.sh.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, open, ready, tracks } from './lib/app.mjs';
import { ROOT } from './lib/env.mjs';
import { execFileSync } from 'node:child_process';
import { serve, Store, handle, manage, LIMIT } from '../volg/server.mjs';
import * as C from '../web/js/volg-code.js';

const SHOT = process.env.SHOT, shot = (p, n) => SHOT && p.screenshot({ path: path.join(ROOT, 'screenshots', n + '.png') });
const L = { server: 'https://firn.example.org/volg', id: 'AAECAwQFBgcICQoLDA0ODw', key: 'EBESExQVFhcYGRobHB0eHw' }, sec = c => c.repeat(32), wie = i => `persoon000${i}`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'firn-volg-')), wait = ms => new Promise(ok => setTimeout(ok, ms));
const GEHEIM = 'x7'.repeat(16); let b, dir, web, open_, beheer, S, base; const errs = [], log = console.log, err = console.error;
before(async () => {
  dir = tmp(); web = tmp(); open_ = tmp();
  execFileSync('sh', [path.join(ROOT, 'site/bouw.sh'), path.join(ROOT, 'web'), web], { stdio: 'ignore' });
  fs.mkdirSync(path.join(open_, GEHEIM)); fs.writeFileSync(path.join(open_, GEHEIM, 'latest.json'), '{"v":1}'); fs.writeFileSync(path.join(open_, 'kort.txt'), 'x');
  const [hash, link] = execFileSync('node', [path.join(ROOT, 'volg/beheer.mjs'), 'https://x'], { encoding: 'utf8' }).trim().split('\n').map(l => l.replace(/^[^=:]+[=:] ?/, '')); beheer = link.split('#')[1];
  S = serve({ dir, root: path.join(ROOT, 'volg/pub'), site: web, opened: open_, beheer: hash, proxy: true });
  await new Promise(ok => S.server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${S.server.address().port}`;
  b = await launch();
});
after(async () => { await b?.close(); await S?.close(); for (const d of [dir, web, open_]) fs.rmSync(d, { recursive: true, force: true }); });
const api = async (what, o, ip = '10.0.0.1') => { const r = await fetch(`${base}/${/\//.test(what) ? what : 'volg/api/' + what}`, { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o), headers: { 'x-forwarded-for': ip } }); return [r.status, await r.json()]; };

/** Een persoon die zijn plek stuurt, met een echte rit als spoor. */
async function sender(csv, { link = L, p = wie(1), s = sec('a'), make = true, name = 'Sanne', ip } = {}) {
  const rows = csv.split('\n').filter(l => /^\d{13},/.test(l)).map(l => l.split(',').map(Number)), all = rows.filter((_, i) => i % 6 === 0);
  const [code] = await api(make ? 'make' : 'join', { id: link.id, p, s, life: 4 * 3600e3 }, ip); assert.equal(code, 200);
  return async (n, extra = {}, late = 0) => { // de eerste n punten, het laatste is van 'late' ms geleden
    const now = Date.now(), pts = all.slice(0, n), off = now - late - pts.at(-1)[0], t = [], z = pts.at(-1), y = pts.at(-4);
    for (let i = 0; i < pts.length; i += 60) {
      const q = pts.slice(i, i + 60), a = []; let la = 0, lo = 0;
      for (const r of q) { const A = Math.round(r[1] * 1e5), O = Math.round(r[2] * 1e5); a.push(Math.round((r[0] - q[0][0]) / 1000), A - la, O - lo, Math.round(r[3]), Math.round((r[5] || 0) * 3.6)); la = A; lo = O; }
      t.push([i / 60, await C.seal(link, p, 't' + i / 60, { t: q[0][0] + off, a })]);
    }
    const h = (Math.atan2((z[2] - y[2]) * .68, z[1] - y[1]) * 180 / Math.PI + 360) % 360;
    const nu = { s: now, t: now - late, la: z[1], lo: z[2], ac: 5, al: Math.round(z[3]), h: Math.round(h), v: 43, w: name, e: 7, on: { l: false, n: '7', m: 'Lärchwald', k: 'rood' }, d: { r: 6, l: 7, m: 4280, a: 23400 }, ...extra };
    const blok = await C.seal(link, p, 'n', nu);
    for (let i = 0; i < Math.max(1, t.length); i += 20) { const [c] = await api('send', { id: link.id, p, s, n: blok, t: t.slice(i, i + 20) }, ip); assert.equal(c, 200); }
  };
}

test('server: geheim, verloop, wissen, limieten, en niets te lezen', () => {
  const d = tmp(); let now = 1e12; const st = new Store(d, { now: () => now, limit: { sessions: 2, people: 3, store: 9000 } }), h = (w, o, r) => handle(st, w, o, r), one = { id: L.id, p: wie(1), s: sec('a') }, blok = 'A'.repeat(100);
  const weg = JSON.stringify([404, { fout: 'weg' }]);
  assert.equal(h('make', { ...one, life: 3600e3 })[0], 200); assert.equal(h('make', { ...one, life: 3600e3 })[0], 200, 'nog eens vragen mag'); assert.equal(h('make', { ...one, s: sec('b'), life: 3600e3 })[0], 403);
  assert.equal(h('send', { ...one, n: blok, t: [[0, blok], [1, blok]] })[0], 200);
  for (const s of [undefined, '', sec('b'), 5, null, {}]) for (const w of ['send', 'stop']) assert.equal(h(w, { ...one, s, n: blok })[0], 403, 'zonder geheim niet schrijven');
  assert.equal(h('send', { ...one, p: wie(2), n: blok })[0], 403);
  // lezen: alleen wat nieuw is, en nooit iets van het geheim
  const r = h('read', { id: L.id, v: wie(7) })[1]; assert.equal(r.people[0].t.length, 2); assert.ok(!JSON.stringify(r).includes('aaaa') && !/hash|owner/.test(JSON.stringify(r)));
  assert.equal(h('read', { id: L.id, v: wie(7), after: r.rev })[1].people[0].t, undefined); assert.equal(h('send', { ...one, n: blok })[1].eyes, 1); now += 26e3; assert.equal(h('send', { ...one, n: blok })[1].eyes, 0, 'kijker weg');
  h('read', { id: L.id, v: wie(8), p: one.p }); assert.equal(h('send', { ...one, n: blok })[1].eyes, 0, 'jezelf tellen we niet');
  // meer mensen, elk hun eigen geheim en kleur
  const two = { id: L.id, p: wie(2), s: sec('c') }; assert.equal(h('join', two)[0], 200); assert.equal(h('join', { ...two, s: sec('d') })[0], 403); assert.equal(h('send', { ...two, n: blok })[0], 200);
  assert.deepEqual(h('read', { id: L.id })[1].people.map(p => p.c), [0, 1]); assert.equal(h('join', { ...two, p: wie(3) })[0], 200); assert.equal(h('join', { ...two, p: wie(4) })[0], 429, 'vol');
  assert.equal(h('stop', two)[0], 200); assert.deepEqual(h('read', { id: L.id })[1].people.map(p => p.p), [wie(1), wie(3)]);
  // rommel en te groot
  for (const o of [null, [], 'x', { ...one, n: 5 }, { ...one, n: '<script>' }, { ...one, t: [[-1, blok]] }, { ...one, t: [[1.5, blok]] }, { ...one, t: [['__proto__', blok]] }, { ...one, t: [[0, 'A'.repeat(LIMIT.block + 1)]] }, { ...one, t: Array(30).fill([0, blok]) }]) assert.equal(h('send', o)[0], 400, JSON.stringify(o)?.slice(0, 60));
  assert.equal(h('send', { ...one, t: [[5, 'A'.repeat(5000)], [6, 'A'.repeat(5000)]] })[0], 413); assert.equal(h('send', { ...one, n: blok }, k => k !== 'send')[0], 429);
  // op schijf: na een herstart weer verder, en het id staat niet in de bestandsnaam
  const files = () => fs.readdirSync(d).filter(f => f !== 'toegang.json'); st.flush(); const f = files(); assert.equal(f.length, 1); assert.ok(!f[0].includes(L.id)); assert.ok(!fs.readFileSync(path.join(d, f[0]), 'utf8').includes(sec('a')), 'geheim alleen als hash');
  assert.equal(handle(new Store(d, { now: () => now }), 'send', { ...one, n: blok })[0], 200);
  // stoppen door de maker wist alles; onbekend, gestopt en verlopen geven precies hetzelfde
  assert.equal(h('stop', one)[0], 200); assert.deepEqual(files(), []); assert.equal(JSON.stringify(h('read', { id: L.id })), weg);
  assert.equal(h('make', { ...one, life: 90 * 864e5 })[1].until, now + 7 * 864e5, 'nooit langer dan 7 dagen'); assert.equal(h('make', { ...one, id: 'B'.repeat(22), life: 60e3 })[0], 200); assert.equal(h('make', { ...one, id: 'C'.repeat(22), life: 60e3 })[0], 429, 'server vol');
  st.flush(); now += 61e3; for (const w of ['read', 'send', 'join', 'stop']) assert.equal(JSON.stringify(h(w, { ...one, id: 'B'.repeat(22) })), weg); assert.equal(JSON.stringify(h('read', { id: 'D'.repeat(22) })), weg); assert.equal(JSON.stringify(h('read', { id: 'kort' })), weg);
  assert.equal(files().length, 1, 'verlopen is ook van de schijf'); now += 7 * 864e5; st.sweep(); assert.deepEqual(files(), []); fs.rmSync(d, { recursive: true });
});

test('server: koppen, geen koekjes, geen bestanden van buiten, tempo per adres, stil logboek', async () => {
  const said = []; console.log = console.error = (...a) => said.push(a.join(' '));
  try {
    const r = await fetch(base + '/volg/'), csp = r.headers.get('content-security-policy');
    assert.equal(r.status, 200); assert.match(csp, /default-src 'none'/); assert.ok(!/unsafe|https?:|\*/.test(csp), csp); assert.equal(r.headers.get('referrer-policy'), 'no-referrer'); assert.match(r.headers.get('x-robots-tag'), /noindex/); assert.equal(r.headers.get('set-cookie'), null);
    for (const p of ['/volg/server.mjs', '/volg/..%2fserver.mjs', '/volg/kaart', '/volg/__proto__']) assert.equal((await fetch(base + p)).status, 404, p);
    assert.equal((await api('make', '{')) [0], 400); assert.equal((await api('niets', {}))[0], 404); assert.equal((await fetch(base + '/volg/api/read')).status, 405);
    const big = await fetch(base + '/volg/api/send', { method: 'POST', body: 'x'.repeat(LIMIT.body + 10) }).then(x => x.status, () => 'dicht'); assert.ok(big === 413 || big === 'dicht', String(big));
    let last; for (let i = 0; i < 50; i++) last = await api('read', { id: 'Z'.repeat(22) }, '10.9.9.9'); assert.equal(last[0], 429, 'raden stopt snel'); assert.equal((await api('read', { id: 'Z'.repeat(22) }, '10.9.9.8'))[0], 404);
    let n = 0; for (let i = 0; i < 20; i++) n += (await api('make', { id: String(i).padStart(22, 'Q'), p: wie(1), s: sec('a'), life: 60e3 }, '10.9.9.7'))[0] === 200; assert.equal(n, 12, 'nieuwe links per adres');
  } finally { console.log = log; console.error = err; }
  assert.deepEqual(said, [], 'niets in het logboek');
});

test('het slot: browser en Java geven hetzelfde, en alleen met de goede sleutel', async () => {
  const rows = fs.readFileSync(path.join(ROOT, 'android/test/volg-slot.txt'), 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('\t')); assert.ok(rows.length >= 2);
  for (const [key, id, p, what, iv, text, blok] of rows) {
    const l = { id, key }; assert.equal(await C.seal(l, p, what, JSON.parse(text), C.unb64(iv)), blok); assert.deepEqual(await C.open(l, p, what, blok), JSON.parse(text));
    for (const [k, i, q, w] of [[C.b64(new Uint8Array(16)), id, p, what], [key, 'Z'.repeat(22), p, what], [key, id, wie(9), what], [key, id, p, 't99']]) await assert.rejects(C.open({ id: i, key: k }, q, w, blok));
  }
  const link = C.makeLink(L); assert.deepEqual(C.readLink(`Volg me: ${link} !`), { ...L, host: 'firn.example.org' });
  for (const x of ['', link.slice(0, -1), link + 'x', link.replace('https', 'http'), link.replace('//', '//a:b@'), link.replace('#1.', '#2.')]) assert.equal(C.readLink(x), null, x);
  assert.deepEqual(C.points({ t: 1000, a: [0, 4720000, 1180000, 2000, 30, 5, 10, -20, -999, -1] }), [[1000, 47.2, 11.8, 2000, 30], [6000, 47.2001, 11.7998, null, null]]);
});

const look = async (o = {}) => { // kijkpagina: elk verzoek naar buiten is fout
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'nl-NL', ...o }), p = await c.newPage(), bad = [], sent = [];
  p.on('pageerror', e => bad.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/404 \(Not Found\)|ERR_FAILED|ERR_INTERNET/.test(m.text())) bad.push(m.text()); });
  p.on('request', r => { sent.push(r.url() + (r.postData() || '')); if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) bad.push('naar buiten: ' + r.url()); });
  return { c, p, bad, sent, text: () => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')) };
};
test('kijkpagina: nagebootste rit met twee mensen, versheid, volgen, spoor, stoppen', async () => {
  const { today, old } = await tracks(), a = await sender(today.csv, { ip: '10.1.0.1' }), z = await sender(old[0].csv, { p: wie(2), s: sec('b'), make: false, name: 'Tom', ip: '10.1.0.2' });
  await a(900); const v = await look(), url = `${base}/volg/#1.${L.id}.${L.key}`; await v.p.goto(url);
  await v.p.waitForFunction(() => /Lärchwald/.test(document.body.innerText) && document.querySelector('.me')); let t = await v.text();
  assert.match(t, /Sanne LIVE/i); assert.match(t, /Plek van \d s geleden/); assert.match(t, /43km\/u|43 ?km\/u/); assert.match(t, /4\.280 ?m/); assert.match(t, /23,4 ?km/); assert.match(t, /OpenStreetMap/); assert.match(t, /Te volgen tot/);
  await v.p.waitForTimeout(2500); await shot(v.p, '220-kijkpagina');
  const at = () => v.p.evaluate(() => { const r = document.querySelector('.me .pin').getBoundingClientRect(); return [r.x + 19, r.y + 19]; });
  // de rit gaat verder: de stip beweegt, met Volg aan blijft hij in beeld; daarna doet Tom mee
  await a(1000, { v: 51 }); await z(700, { v: undefined, d: undefined, on: { l: true, n: '', m: 'Horbergbahn', k: 'gondola' } }); await v.p.waitForFunction(() => document.querySelectorAll('.me').length === 2 && /51/.test(document.body.innerText)); await v.p.waitForTimeout(1300);
  let [x, y] = await at(), card = await v.p.evaluate(() => document.querySelector('#card').getBoundingClientRect().top); assert.ok(x > 100 && x < 290 && y > 60 && y < card - 20, `stip in het vrije stuk: ${x}, ${y}, kaartje vanaf ${card}`);
  await v.p.click('#whole'); await v.p.waitForTimeout(1500); assert.equal(await v.p.getAttribute('#follow', 'aria-pressed'), 'false'); await shot(v.p, '221-kijkpagina-hele-spoor-twee-mensen');
  await v.p.click('.who button:nth-child(2)'); t = await v.text(); assert.match(t, /Tom/); assert.match(t, /Horbergbahn/); assert.ok(!/snelheid/.test(t), 'snelheid niet gedeeld'); assert.equal(await v.p.getAttribute('#follow', 'aria-pressed'), 'true');
  assert.equal(await v.p.evaluate(() => document.documentElement.scrollWidth), 390); for (const h of await v.p.$$eval('button', l => l.filter(x => x.offsetParent).map(x => x.offsetHeight))) assert.ok(h >= 48);
  // de sleutel en de plek komen nooit bij de server
  assert.ok(v.sent.length > 5 && !v.sent.some(q => q.includes(L.key))); S.store.flush(); const disk = fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join(''); assert.ok(!/Sanne|Horberg|47\.\d/.test(disk) && !disk.includes(L.key));
  // oude plek: nooit live
  await z(700, {}, 240e3); await v.p.waitForFunction(() => /Plek van 4 min geleden/.test(document.body.innerText)); t = await v.text(); assert.ok(!/LIVE/i.test(t)); // wel bereik, geen gps
  await z(700, { st: 's' }, 240e3); await v.p.waitForFunction(() => /Staat stil, plek van 4 min/.test(document.body.innerText));
  for (const p of S.store.get(L.id).people) p.at -= 300e3; await v.p.waitForFunction(() => /Geen bereik sinds \d\d:\d\d/.test(document.body.innerText)); t = await v.text(); assert.ok(!/LIVE/i.test(t) && !/snelheid/.test(t)); assert.ok(await v.p.evaluate(() => document.querySelector('.me.old'))); await shot(v.p, '222-kijkpagina-geen-bereik');
  // kijker zelf zonder internet
  await v.c.setOffline(true); await v.p.waitForFunction(() => /zelf offline/.test(document.body.innerText), null, { timeout: 30000 }); await v.c.setOffline(false);
  // Tom stopt: alleen hij weg. Sanne stopt: nette pagina, en niets meer op de server
  await api('stop', { id: L.id, p: wie(2), s: sec('b') }, '10.1.0.2'); await v.p.waitForFunction(() => document.querySelectorAll('.me').length === 1, null, { timeout: 30000 });
  await api('stop', { id: L.id, p: wie(1), s: sec('a') }, '10.1.0.1'); await v.p.waitForFunction(() => /Hier is niets te zien/.test(document.body.innerText)); assert.deepEqual(await v.c.cookies(), []); assert.equal(await v.p.evaluate(() => localStorage.length), 0); await shot(v.p, '223-kijkpagina-gestopt');
  assert.deepEqual(v.bad, []); await v.c.close();
  // onbekend = dezelfde pagina; zonder sleutel een andere uitleg; Duits en groot scherm in het donker
  const w = await look({ locale: 'de-AT' }); await w.p.goto(url); await w.p.waitForFunction(() => /nichts zu sehen/.test(document.body.innerText)); await w.p.goto(base + '/volg/#1.' + L.id); await w.p.waitForFunction(() => /nicht vollständig/.test(document.body.innerText)); await w.c.close();
  const G = { ...L, id: 'G'.repeat(22) }, g = await sender(today.csv, { link: G, ip: '10.1.0.3' }); await g(1400); const d = await look({ viewport: { width: 1360, height: 820 }, colorScheme: 'dark' }); await d.p.goto(`${base}/volg/#1.${G.id}.${G.key}`); await d.p.waitForFunction(() => document.querySelector('.me')); await d.p.waitForTimeout(3000); await shot(d.p, '224-kijkpagina-computer-donker'); assert.deepEqual(d.bad, []); await d.c.close();
});

test('besloten website en groep: beheer, uitnodiging, delen vanuit de browser, intrekken', async () => {
  // dicht zonder toegang, en overal hetzelfde
  for (const p of ['/', '/index.html', '/bestaat-niet', '/data/runs.geojson', '/kort.txt', '/' + GEHEIM + '/']) { const r = await fetch(base + p); assert.equal(r.status, 403, p); assert.match(await r.text(), /Firn is besloten/); }
  const up = await fetch(`${base}/${GEHEIM}/latest.json`); assert.equal(up.status, 200); assert.equal(await up.text(), '{"v":1}'); assert.equal((await fetch(`${base}/${GEHEIM}/niets.json`)).status, 403);
  for (const w of ['read', 'start', 'send', 'stop']) assert.equal((await api('groep/api/' + w, { p: wie(1), s: sec('a'), life: 3600e3 }, '10.5.0.1'))[0], 403); assert.equal((await api('beheer/api/lijst', { a: 'x' }, '10.5.0.2'))[0], 403);
  // beheer: twee mensen uitnodigen
  const B = await look(), links = []; await B.p.goto(`${base}/beheer#${beheer}`); await B.p.waitForSelector('#maak');
  for (const n of ['Sanne', 'Tom']) { await B.p.fill('#naam', n); await B.p.click('#maak'); await B.p.waitForSelector('#link'); links.push(await B.p.inputValue('#link')); if (n === 'Sanne') await shot(B.p, '230-beheer'); await B.p.click('#klaar'); }
  assert.match(links[0], /\/in#[\w-]{22}\.[\w-]{22}$/); assert.equal(links[0].split('.').pop(), links[1].split('.').pop(), 'zelfde groepssleutel'); assert.match(await B.text(), /nog niet binnen/);
  // naar binnen, met een echte plek van de telefoon
  const plek = { latitude: 47.1668, longitude: 11.8105, accuracy: 6 }, enter = async (i, geo) => { const v = await look({ permissions: ['geolocation'], geolocation: geo }); v.bad.length = 0; await v.p.goto(links[i]); await v.p.waitForSelector('#web'); if (!i) await shot(v.p, '229-uitnodiging'); await v.p.click('#web'); await v.p.waitForFunction(() => window.firnReady, null, { timeout: 60000 }); return v; };
  const a = await enter(0, plek), z = await enter(1, { latitude: 47.17, longitude: 11.82, accuracy: 9 }), koek = (await a.c.cookies())[0]; assert.ok(koek.httpOnly && koek.secure && koek.sameSite === 'Lax'); assert.equal((await a.p.evaluate(() => document.cookie)), '');
  // binnenkomen zet niets aan
  const g = S.store.group; assert.equal(g.people.length, 0); await z.p.evaluate(() => { location.hash = 'volgen'; }); await z.p.waitForSelector('#v-mensen'); assert.match(await z.text(), /Niemand ziet nu waar je bent/); await z.p.waitForFunction(() => /Nu deelt niemand/.test(document.body.innerText));
  await a.p.evaluate(() => { location.hash = 'volgen'; }); await a.p.waitForSelector('[data-act=gstart]'); assert.equal(await a.p.inputValue('#v-naam'), 'Sanne'); await shot(a.p, '231-groep-delen'); await a.p.click('[data-act=gstart]'); assert.match(await a.p.innerText('#modal'), /ook de beheerder niet/); await a.p.click('[data-act=gyes]');
  await a.p.waitForFunction(() => /Wordt gevolgd/.test(document.querySelector('#volgbalk').innerText)); await z.p.waitForFunction(() => /Sanne/.test(document.querySelector('#v-mensen')?.innerText), null, { timeout: 40000 }); assert.equal(g.people.length, 1);
  await a.p.waitForFunction(() => /1 kijkt nu/.test(document.body.innerText), null, { timeout: 90000 }); // de ander kijkt, en dat zie je
  assert.match(await a.text(), /De groep ziet je plek .*1 kijkt nu Laatst verstuurd: \d+ s geleden/i); await shot(a.p, '235-groep-status');
  await z.p.click('[data-act=who]'); await z.p.waitForFunction(() => /Sanne/.test(document.querySelector('#sheet').innerText) && document.querySelector('.volgpin')); assert.ok(await z.p.$('#sheet [data-act=nav]'), 'route ernaartoe'); await z.p.waitForTimeout(1500); await shot(z.p, '232-groep-op-de-kaart');
  S.store.flush(); const disk = fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join(''); assert.ok(!/47\.1|4716/.test(disk)); for (const l of links) for (const x of l.split('#')[1].split('.')) assert.ok(!disk.includes(x), 'link en sleutel staan nergens'); assert.ok(!disk.includes(koek.value.split('.')[1]));
  // delen zonder gps-plek: dan niet zeggen dat de groep je ziet. Komt de plek alsnog, dan wel
  await z.c.setGeolocation(null); await z.p.evaluate(() => { document.querySelector('#sheet [data-act=close]')?.click(); location.hash = 'volgen'; }); await z.p.click('[data-act=gstart]'); if (await z.p.$('[data-act=gyes]')) await z.p.click('[data-act=gyes]');
  await z.p.waitForFunction(() => /zoekt nog je plek/.test(document.body.innerText), null, { timeout: 40000 }); assert.match(await z.text(), /Delen staat aan Nog niet te zien/i); await shot(z.p, '236-groep-zonder-gps');
  await z.c.setGeolocation({ latitude: 47.17, longitude: 11.82, accuracy: 9 }); await z.p.waitForFunction(() => /De groep ziet je plek/i.test(document.body.innerText) && /Laatst verstuurd/.test(document.body.innerText), null, { timeout: 60000 });
  await z.p.click('#volgbalk .uit'); await z.p.click('#modal [data-volg=stop]'); await z.p.waitForFunction(() => document.querySelector('#volgbalk').hidden);
  // stoppen wist; opnieuw delen; dan intrekken: meteen dicht, ook voor wie al binnen is
  await a.p.click('#volgbalk .uit'); await a.p.click('#modal [data-volg=stop]'); await a.p.waitForFunction(() => document.querySelector('#volgbalk').hidden); await wait(400); assert.equal(g.people.length, 0);
  await a.p.click('[data-act=gstart]'); await a.p.waitForFunction(() => /De groep ziet je plek/i.test(document.body.innerText)); await wait(800); assert.equal(S.store.group.people.length, 1);
  await B.p.reload(); await B.p.waitForSelector('[data-weg]'); assert.match(await B.text(), /Sanne nu net gezien, 1 van 5 toestellen/); await B.p.click('[data-weg]'); await B.p.click('[data-weg].zeker'); await B.p.waitForFunction(() => document.querySelectorAll('[data-weg]').length === 1);
  assert.equal(S.store.group.people.length, 0); await a.p.waitForFunction(() => /Firn is besloten/.test(document.body.innerText), null, { timeout: 40000 }); assert.equal(await a.p.evaluate(() => localStorage.getItem('firn-groep')), null); await shot(a.p, '233-besloten');
  await a.p.goto(links[0]); await a.p.click('#web'); await a.p.waitForFunction(() => /werkt niet meer/.test(document.body.innerText)); assert.match(await z.p.title(), /Firn/);
  // hooguit 5 toestellen per link; na een herstart van de server is iedereen er nog
  const t = links[1].split('#')[1].split('.')[0]; let last; for (let i = 0; i < 4; i++) last = await api('toegang/api/in', { t, app: true }, '10.6.0.' + i); assert.equal(last[0], 200); assert.equal((await api('toegang/api/in', { t, app: true }, '10.6.0.8'))[0], 409);
  assert.ok(new Store(dir).auth(last[1].p, last[1].s)); assert.equal(new Store(dir).auth(last[1].p, sec('q')), null);
  for (const v of [a, z, B]) await v.c.close();
});

test('app: uitleg, link maken en delen, balk met kijkers en Stop, meedoen, de ander op de kaart', async () => {
  const { today, old } = await tracks(), J = { ...L, id: 'J'.repeat(22) }, tom = await sender(old[0].csv, { link: J, name: 'Tom', ip: '10.2.0.1' }); await tom(700);
  await api('join', { id: J.id, p: 'ikzelf00001', s: sec('d') }, '10.2.0.2');
  const s = await open(b, { native: { tracks: [], recording: null, volg: { server: 'https://firn.example.org', fixed: true } }, hash: '#opnemen' }), p = s.page, text = q => p.evaluate(q => document.querySelector(q)?.innerText.replace(/\s+/g, ' ') || '', q), calls = k => p.evaluate(k => window.__log.filter(x => x[0] === k).map(x => x[1]), k);
  await p.context().route('https://firn.example.org/**', async r => { const q = await fetch(base + new URL(r.request().url()).pathname, { method: 'POST', body: r.request().postData(), headers: { 'x-forwarded-for': '10.2.0.9' } }); r.fulfill({ status: q.status, body: await q.text(), headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' } }); });
  await ready(p); await p.click('[data-act=volgen]'); await p.waitForSelector('#v-naam'); await p.click('[data-act=start]'); assert.match(await text('#toast'), /naam/);
  await p.fill('#v-naam', 'Sanne'); await p.click('[data-v=dag]'); assert.equal(await p.inputValue('#v-naam'), 'Sanne', 'naam blijft staan'); await p.click('[data-klap=volg-wat]'); await p.click('[data-v=speed]'); await p.evaluate(() => document.querySelector('.page').scrollTo(0, 0)); await p.waitForFunction(() => document.querySelector('#toast').hidden); await shot(p, '225-app-volgen');
  await p.click('[data-act=start]'); assert.match(await text('#modal'), /Iedereen met de link/); await shot(p, '226-app-wie-ziet-het'); await p.click('[data-act=yes]'); await p.waitForFunction(() => window.__log.some(x => x[0] === 'shareText'));
  const [o] = await calls('volgStart'); assert.equal(o.name, 'Sanne'); assert.equal(o.speed, false); assert.equal(o.track, true); assert.equal(new Date(o.until).toLocaleTimeString('nl-NL', { timeZone: 'Europe/Amsterdam' }), '23:59:00'); assert.match((await calls('shareText'))[0], /^Volg Sanne op de kaart: https:\/\/firn\.example\.org\/volg\/#1\./);
  // op elk scherm te zien, met het aantal kijkers
  await p.evaluate(() => { window.__volg.on.eyes = 2; window.onFirnEvent({ type: 'state' }); }); for (const h of ['opnemen', 'kaart', 'sneeuw', 'info', 'volgen']) { await p.evaluate(h => { location.hash = h; }, h); await p.waitForTimeout(250); assert.match(await text('#volgbalk'), /Wordt gevolgd ?2 kijken nu Stop/, h); }
  await shot(p, '227-app-wordt-gevolgd');
  await p.click('#volgbalk .uit'); await p.click('#modal [data-volg=stop]'); assert.equal((await calls('volgStop')).length, 1); assert.ok(await p.isHidden('#volgbalk')); assert.match(await text('#toast'), /gewist/);
  // meedoen: eerst laten zien naar welke server het gaat
  await p.fill('#v-link', 'onzin'); await p.click('[data-act=join]'); assert.match(await text('#toast'), /link klopt niet/); await p.fill('#v-link', 'Volg Tom: ' + C.makeLink(J)); await p.click('[data-act=join]'); assert.match(await text('#modal'), /firn\.example\.org/); await p.click('[data-act=joinyes]');
  await p.waitForSelector('[data-act=who]'); assert.match(await text('#v-mensen'), /Tom .*geleden/); await p.click('[data-act=who]'); await p.waitForFunction(() => /Tom/.test(document.querySelector('.volgpin')?.innerText)); await p.waitForTimeout(2500); await shot(p, '228-app-samen-op-de-kaart');
  // na een herstart van de telefoon: eerst zien, dan pas verder
  await p.evaluate(() => { window.__volg.on.asleep = true; location.hash = 'volgen'; window.onFirnEvent({ type: 'state' }); }); await p.waitForFunction(() => /Delen staat stil/i.test(document.querySelector('.page').innerText)); await p.click('[data-act=wake]'); assert.match(await text('.page'), /Je wordt gevolgd/i);
  // de groep in de app: uitnodiging plakken, binnen zijn zet niets aan, delen los van de volglink
  await p.click('.page [data-act=stop]'); await p.click('#modal [data-volg=stop]'); const uit = manage(S.store, 'maak', { name: 'Sanne' })[1].t;
  await p.fill('#v-link', `Uitnodiging: https://firn.example.org/in#${uit}.${L.key}`); await p.click('[data-act=join]'); assert.match(await text('#modal'), /Niemand ziet waar jij bent/); await p.click('[data-act=inyes]'); await p.waitForSelector('[data-act=gstart]');
  const [g] = await calls('groepIn'); assert.ok(S.store.auth(g.p, g.s)); assert.equal(g.base, 'https://firn.example.org'); assert.equal(g.key, L.key); assert.ok(await p.isHidden('#volgbalk')); assert.equal(S.store.group.people.length, 0); await p.waitForFunction(() => /Nu deelt niemand/.test(document.querySelector('#v-mensen').innerText));
  await p.click('[data-act=gstart]'); await p.click('[data-act=gyes]'); await p.waitForFunction(() => /Delen staat aan/i.test(document.querySelector('.page').innerText)); assert.match(await text('.page'), /Nog niet te zien/, 'de telefoon verstuurde nog niets: niet zeggen dat de groep je ziet'); assert.match(await text('#volgbalk'), /Delen staat aan ?nog niet te zien/); assert.equal((await calls('volgStart')).at(-1).groep, true); assert.ok(await p.$('[data-act=start]'), 'de link voor thuis kan ernaast'); await shot(p, '234-app-groep');
  assert.deepEqual(s.errors, []); await p.context().close();
  // openbare versie: geen server, dan ook geen knoppen; wel een eigen adres en meedoen
  const q = await open(b, { native: { tracks: [], recording: null, volg: { server: '', fixed: false } }, hash: '#opnemen' }); await ready(q.page); assert.equal(await q.page.$('[data-act=volgen]'), null); await q.page.evaluate(() => { location.hash = 'info'; }); await q.page.click('[data-act=volgen]'); await q.page.waitForSelector('#v-server'); assert.ok(await q.page.$('#v-link')); assert.equal(await q.page.$('[data-act=start]'), null);
  await q.page.fill('#v-server', 'http://a.example'); await q.page.click('[data-act=server]'); assert.match(await q.page.innerText('#toast'), /https/); await q.page.fill('#v-server', 'https://a.example'); await q.page.click('[data-act=server]'); await q.page.waitForSelector('[data-act=start]'); assert.deepEqual(q.errors, []); await q.page.context().close();
});
