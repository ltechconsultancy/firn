// Schermafbeeldingen zoals op de Xiaomi 15T (394x853 op 3.25 = 1280x2772), licht en donker. Gebruik: node tests/screenshots.mjs [licht|donker] [naam,naam]
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, ready, shot, tracks, BARO, DEVICE, NOW, NOON } from './lib/app.mjs';
import { ROOT } from './lib/env.mjs';
import { clip } from './lib/delen.mjs';
import { ride } from './lib/rit.mjs';
const modes = ['licht', 'donker'].filter(m => !process.argv[2] || process.argv[2] === m || process.argv[2] === 'alles'), only = (process.argv[3] || '').split(',').filter(Boolean);
const b = await launch(), T = await tracks();
// een moment midden in een snelle afdaling, tussen 11:00 en 13:00
const rows = T.today.csv.split('\n').map(l => l.split(',')), fast = rows.findIndex((r, i) => +r[0] > NOW + 60 * 60e3 && +r[5] > 15 && rows.slice(i, i + 5).every(q => +q[5] > 14 && +q[6] < 7 && +q[0] - +r[0] < 5500)), skiing = +rows[fast + 1][0] + 100;
const idle = { tracks: [...T.old], recording: null }, busy = { tracks: [T.today, ...T.old], recording: T.today.id };
const cam = (lon, lat, zoom, bearing = 0) => ({ cam: { center: [lon, lat], zoom, bearing } });
const quiet = p => p.evaluate("import('/js/app.js').then(x => new Promise(r => { const m = x._map(); m.once('idle', r); m.triggerRepaint(); })).then(() => 1)");
const scroll = (p, sel) => p.evaluate(s => { const g = document.querySelector('.page'), e = [...g.querySelectorAll('h2, h3')].find(x => x.textContent.startsWith(s)); g.scrollTop += (e.closest('.card') || e).getBoundingClientRect().top - 62; }, sel);
const item = (p, k, n) => p.evaluate(([k, n]) => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D[k].find(f => f.properties.n === n).properties.id, true)), [k, n]);
const snow = p => p.waitForFunction(() => document.querySelector('.snw .sn-r') && document.querySelector('.sn-c:not([hidden])') && !/opgehaald/.test(document.querySelector('.sn-h').textContent), null, { timeout: 30000 });
// terugkijken: klok stil, precies op een punt in de film
const film = (p, f, o = {}) => p.evaluate(([f, o]) => import('/js/terugkijk.js').then(async x => { const S = x._t(); x._hold(); S.mix = null; if (f === 'einde') { S.f = S.R.dur; x._finish(); S.mix = null; x._frame(1e9); } else { if (o.look) S.look = o.look; const t = o.top ? S.A.points.t[S.c.seg.topI] - 2000 : 0; x._frame(t ? (await import('/js/film.js')).toFilm(S.R.parts, t) : f * S.R.dur); if (o.look) document.querySelector('#tk-behind').hidden = false; } await new Promise(r => { S.map.once('idle', r); S.map.triggerRepaint(); }); await new Promise(r => setTimeout(r, 400)); await new Promise(r => { S.map.once('idle', r); S.map.triggerRepaint(); }); return 1; }), [f, o]);
const plays = async p => { while (!await p.evaluate(() => import('/js/terugkijk.js').then(x => x._t()?.playing))) await p.waitForTimeout(200); };
const vs = async (p, f) => { await plays(p); await p.click('[data-act=race]'); await p.waitForSelector('[data-act=pickrace]', { timeout: 60000 }); if (f == null) return; await p.click('[data-act=pickrace]'); await plays(p); await film(p, f); };
// delen
const deel = '#deel/' + T.old[0].id + '/', dl = async p => { while (!await p.evaluate(() => import('/js/delen.js').then(m => !!m._u()?.ready))) await p.waitForTimeout(200); };
const choose = async p => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act=choose]')]); await c.setFiles(clip('VID_20261224_093925_00_012.mp4', { s: 8 })); await p.waitForSelector('.dl-view canvas', { timeout: 60000 }); };
const later = { native: { tracks: [T.today, ...T.old], recording: null }, now: NOW + 6.5 * 3600e3 }, mh = '#terug/' + T.old[0].id + '/', td = '#terug/' + T.today.id + '/';
// navigatie: route naar een lift of piste, en daarna stil op een punt van de rit
const PEN = { geo: { latitude: 47.1705, longitude: 11.8006, accuracy: 5 }, native: { tracks: [], recording: null }, ls: cam(11.803, 47.1655, 13) };
const bring = async (p, k, n) => { await p.waitForFunction(() => /stand \d|dicht/.test(document.querySelector('.low').textContent)); await item(p, k, n); await p.waitForTimeout(900); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start, .nv-why', { timeout: 30000 }); await p.waitForTimeout(1200); };
const go = async (p, n, pick, now = NOW) => { await bring(p, 'lifts', n); await p.click('.nv-start'); await p.waitForSelector('.nv-top'); const r = await p.evaluate("import('/js/nav.js').then(n => n._s.r)"), F = ride(r, now, { noise: 3 }), i = pick(r, F); await p.evaluate(async F => { const n = await import('/js/nav.js'); for (const f of F) window.onFirnFix(f); n._s.seen = Date.now(); n._s.free = false; await new Promise(r => setTimeout(r, 1500)); await n.act({ dataset: { do: 'follow' } }); await new Promise(r => setTimeout(r, 1500)); }, F.slice(0, i + 1)); return { r, F, i }; };
const before = (type, m) => (r, F) => { const k = r.steps.findIndex((s, i) => i && s.type === type && r.steps[i - 1].type === (type === 'lift' ? 'run' : 'run') && (type === 'lift' || s.turn === 'links' || s.turn === 'rechts')), j = F.findIndex(f => f.step === r.steps[k].i); let d = 0, i = j; while (i > 0 && d < m) { i--; d += F[i].speed; } return i; };
// 's avonds: LiftRadar met zijn laatste stand van 13:40
const mid = u => { const m = /json\/at\/(.+?)(\.details)?\.json$/.exec(u); if (!m) return null; const j = JSON.parse(fs.readFileSync(path.join(ROOT, `tests/live/${m[2] ? 'lrd' : 'lr'}_${m[1]}.json`))); j.fetched_at = '2026-12-25T13:40:00+01:00'; return JSON.stringify(j); };
const avond = { now: Date.parse('2026-12-25T21:15:00+01:00'), net: mid, bars: 'knoppen', ls: cam(11.803, 47.168, 13.2) }, dicht = p => p.waitForFunction(() => /Liften dicht/.test(document.querySelector('.low').textContent));
const DORP = { bars: 'knoppen', geo: { latitude: 47.22, longitude: 11.87, accuracy: 5 }, native: { tracks: [], recording: null }, ls: cam(11.83, 47.18, 12) };
const aanloop = async (p, [lon, lat, speed]) => { await bring(p, 'lifts', '6er Knorren'); await p.click('.nv-start'); await p.waitForSelector('.nv-maps'); await p.evaluate(f => { const t = Date.now(); window.onFirnFix({ ...f, t, alt: 600, acc: 5 }); }, { lon, lat, speed }); await p.waitForTimeout(2600); };
const hut = +rows[rows.findIndex((r, i) => +r[0] > +rows[0][0] + 2 * 3600e3 && [0, 300, 700, 1100, 1500].every(k => +rows[i + k]?.[5] < 0.6) && +rows[i + 1500][0] - +r[0] < 1600e3)][0]; // de lunch
const STIP = (err = 10, ls = {}) => ({ geo: PEN.geo, bars: 'knoppen', native: { ...idle, compass: { h: 60, err } }, ls: { ...cam(11.8006, 47.1705, 14), ...ls } });
const wijst = async p => { await p.click('[data-act=loc]'); await p.waitForSelector('.me.kijkt'); await p.waitForTimeout(1500); await quiet(p); };
const kompasrij = async p => { if (!await p.locator('[data-row=Kompas]').isVisible()) await p.click('[data-klap=check-sensoren]'); await p.evaluate(() => document.querySelector('[data-row=Kompas]').scrollIntoView({ block: 'center' })); };
const late = { native: { tracks: [T.today, ...T.old], recording: null }, now: NOW + 8 * 3600e3 };
const L = [
  ['01-kaart', { ls: cam(11.803, 47.1655, 13) }, async p => quiet(p)],
  ['02-kaart-hele-dal', {}, async p => quiet(p)],
  ['03-kaart-piste', { ls: cam(11.803, 47.1655, 13) }, async p => { await p.waitForFunction(() => /stand \d/.test(document.querySelector('.low').textContent)); await item(p, 'runs', 'Harakiri'); await p.waitForTimeout(1200); await quiet(p); }],
  ['04-kaart-lift-dicht', { ls: cam(11.67, 47.07, 13) }, async p => { await item(p, 'lifts', 'Schlegeis'); await p.waitForTimeout(1200); await quiet(p); }],
  ['05-kaart-3d', { ls: cam(11.8, 47.168, 12.6) }, async p => { await p.click('[data-act=d3]'); await p.waitForTimeout(3500); await quiet(p); }],
  ['06-kaart-tijdens-opname', { native: busy, now: skiing, ls: cam(11.8, 47.168, 12.7) }, async p => { await p.waitForSelector('.me', { timeout: 30000 }); await p.waitForFunction("import('/js/app.js').then(x => x._map().getSource('track'))"); await p.waitForTimeout(2500); }],
  ['07-zoeken', {}, async p => { await p.click('[data-act=search]'); await p.fill('#q', 'pen'); await p.waitForSelector('#res button'); await p.evaluate(() => document.activeElement.blur()); }],
  ['08-opnemen', { hash: '#opnemen' }, async p => p.waitForSelector('.start')],
  ['09-opname-loopt', { hash: '#opnemen', native: busy, now: skiing - 4000 }, async p => { await p.waitForSelector('#l-now h3', { timeout: 30000 }); await p.waitForTimeout(1500); }],
  ['10-opname-stoppen', { hash: '#opnemen', native: busy, now: skiing - 4000 }, async p => { await p.waitForSelector('#l-now h3', { timeout: 30000 }); await p.click('[data-act=ask]'); }],
  ['11-dagen', { hash: '#dagen' }, async p => p.waitForFunction(() => document.querySelectorAll('.nums.c4').length === 3, null, { timeout: 60000 })],
  ['12-dag', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await p.waitForTimeout(3000); }],
  ['12-dag-paars', { hash: '#dag/' + T.old[0].id, ls: { lagen: { route: 'paars' } } }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await p.waitForTimeout(3000); }],
  ['13-dag-hoogte-tijdlijn', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await scroll(p, 'Hoogte'); const r = await p.locator('#prof').boundingBox(); await p.mouse.move(r.x + r.width * .68, r.y + 60); await p.waitForTimeout(400); }],
  ['14-naar-insta360', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForSelector('[data-act=insta]', { timeout: 60000 }); await p.click('[data-act=insta]'); await p.click('[data-act=pickrun]'); await p.click('[data-act=run][data-n="7"]'); }],
  ['15-sneeuw', { hash: '#sneeuw' }, async p => { await p.waitForSelector('.wx'); }],
  ['16-sneeuw-weer', { hash: '#sneeuw' }, async p => { await p.waitForSelector('.wx'); await p.evaluate(() => { const g = document.querySelector('.page'), e = [...g.querySelectorAll('h3')].find(x => x.textContent.startsWith('Weer')); g.scrollTop += e.getBoundingClientRect().top - 60; }); }],
  ['17-toestelcheck', { hash: '#toestel' }, async p => p.waitForSelector('[data-row=Gps][data-st=ok]')],
  ['18-toestelcheck-met-barometer', { hash: '#toestel', native: { ...idle, device: BARO } }, async p => p.waitForSelector('[data-row=Barometer][data-st=ok]')],
  ['19-legenda-bronnen', { hash: '#info' }, async p => p.waitForSelector('h1')],
  ['20-geen-internet-oude-status', { ls: cam(11.803, 47.1655, 13) }, async (p, s) => { await p.waitForFunction(() => /stand 09:4/.test(document.querySelector('.low').textContent)); await s.ctx.setOffline(true); await p.evaluate(() => { window.__shift(22 * 3600e3); document.dispatchEvent(new Event('visibilitychange')); }); await item(p, 'runs', 'Harakiri'); await p.waitForTimeout(1500); await quiet(p); }],
  // 106 tot 109: weergave. De telefoon staat hier steeds andersom dan de keuze: het bestand 'donker' is een lichte telefoon met keuze Donker
  ['106-weergave-kaartlagen', { anders: true, bars: 'knoppen', ls: cam(11.803, 47.168, 13.2) }, async p => { await p.click('[data-act=layers]'); await quiet(p); }],
  ['107-weergave-legenda', { anders: true, bars: 'knoppen', hash: '#info' }, async p => p.waitForSelector('.weergave')],
  ['108-weergave-eigen-ondergrond', { anders: true, bars: 'knoppen', ls: { ...cam(11.803, 47.168, 13.2), lagen: { base: 'winter' } } }, async p => { await p.click('[data-act=layers]'); await quiet(p); }],
  ['109-weergave-dag', { anders: true, bars: 'knoppen', hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await p.waitForTimeout(3000); }],
  // 120 tot 128: navigatie starten waar je ook bent
  ['120-aanloop-begin-voorgesteld', DORP, async p => { await bring(p, 'lifts', '6er Knorren'); await p.waitForTimeout(1200); await quiet(p); }],
  ['121-aanloop-begin-kiezen', DORP, async p => { await bring(p, 'lifts', '6er Knorren'); await p.click('.nv-from'); await p.waitForSelector('[data-do=pick]'); }],
  ['122-aanloop-3-km', DORP, async p => aanloop(p, [11.872, 47.216, 13])],
  ['123-aanloop-te-voet', DORP, async p => { await aanloop(p, [11.8605, 47.1925, 1.3]); await quiet(p); }],
  ['124-aanloop-ingeklapt', DORP, async p => { await aanloop(p, [11.872, 47.216, 13]); await p.click('[data-klap=nav]', { position: { x: 200, y: 40 } }); await p.click('[data-klap=nav-balk]'); await p.waitForTimeout(900); await quiet(p); }],
  ['125-aanloop-schone-kaart', DORP, async p => { await aanloop(p, [11.872, 47.216, 13]); await p.click('.nv [data-kaal]'); await p.waitForTimeout(1200); await quiet(p); }],
  ['126-aanloop-thuis', { ...DORP, geo: { latitude: 51.28, longitude: 6.05, accuracy: 10 } }, async p => aanloop(p, [6.05, 51.28, 0])],
  ['127-aanloop-zonder-gps', { ...DORP, geo: null }, async p => { await bring(p, 'lifts', '6er Knorren'); await p.click('.nv-start'); await p.waitForSelector('.nv-maps'); await p.waitForTimeout(1500); await quiet(p); }],
  ['128-aanloop-avond-bewaren', { ...DORP, ...avond, geo: DORP.geo }, async p => { await dicht(p); await bring(p, 'lifts', '6er Knorren'); await p.waitForTimeout(1200); await quiet(p); }],
  ['129-aanloop-bewaard', { ...DORP, ...avond, geo: DORP.geo }, async p => { await dicht(p); await bring(p, 'lifts', '6er Knorren'); await p.click('[data-do=later]'); await p.waitForTimeout(3800); await p.click('.side [data-act=nav]'); await p.waitForSelector('[data-do=saved]'); }],
  // 60 tot 66: automatisch opnemen. 62, 64 en 66 met de balk met drie knoppen
  ['60-automatisch-uit', { hash: '#opnemen' }, async p => p.waitForSelector('.auto')],
  ['61-automatisch-wacht', { hash: '#opnemen', native: { ...idle, auto: { on: true } } }, async p => p.waitForSelector('.auto')],
  ['62-automatisch-neemt-op', { hash: '#opnemen', bars: 'knoppen', native: { ...busy, auto: { on: true } }, now: skiing - 4000 }, async p => { await p.waitForSelector('#l-now h3', { timeout: 30000 }); await p.waitForTimeout(1500); }],
  ['63-automatisch-pauze', { hash: '#opnemen', native: { ...busy, auto: { on: true, state: 'pauze', since: hut } }, now: hut + 23 * 60e3 }, async p => { await p.waitForSelector('#l-now h3', { timeout: 30000 }); await p.waitForTimeout(1500); }],
  ['64-automatisch-dag-opgeslagen', { hash: '#opnemen', bars: 'knoppen', ...late, native: { ...late.native, auto: { on: true, day: T.today.id } } }, async p => p.waitForSelector('[data-act=goon]')],
  ['65-automatisch-morgen-weer', { hash: '#opnemen', ...late, native: { ...late.native, auto: { on: true, rest: NOW + 20 * 3600e3 } } }, async p => p.waitForSelector('.auto')],
  ['66-automatisch-stoppen', { hash: '#opnemen', bars: 'knoppen', native: { ...busy, auto: { on: true } }, now: skiing - 4000 }, async p => { await p.waitForSelector('#l-now h3', { timeout: 30000 }); await p.click('[data-act=ask]'); }],
  // 30 tot 39: sneeuwkaart, inklappen, weer per uur. Data van 25-12-2026 rond 12:30
  ['30-sneeuwkaart-verwacht', { now: NOON, hash: '#kaart/sneeuw', ls: cam(11.86, 47.175, 10.9) }, async p => { await snow(p); await p.click('[data-sn=to][data-p="23"]'); await quiet(p); }],
  ['31-sneeuwkaart-tik', { now: NOON, hash: '#kaart/sneeuw', ls: cam(11.803, 47.15, 12.6) }, async p => { await snow(p); await quiet(p); await p.touchscreen.tap(215, 330); await p.waitForFunction(() => / m$/.test(document.querySelector('.sn-pin span')?.textContent || '')); await quiet(p); }],
  ['32-sneeuwkaart-radar', { now: NOON, hash: '#kaart/sneeuw', ls: cam(11.88, 47.2, 10.6) }, async p => { await snow(p); await p.click('[data-k=now]'); await snow(p); await quiet(p); }],
  ['33-sneeuwkaart-ligt-er-nu', { now: NOON, hash: '#kaart/sneeuw', ls: cam(11.84, 47.17, 11) }, async p => { await snow(p); await p.click('[data-k=sg]'); await snow(p); await p.waitForFunction(() => /meetstations/.test(document.querySelector('.sn-s').textContent)); await quiet(p); await p.touchscreen.tap(190, 300); await p.waitForFunction(() => /Gemeten/.test(document.querySelector('.sn-pin')?.textContent || '')); await quiet(p); }],
  ['34-sneeuwkaart-verschil', { now: NOON, hash: '#kaart/sneeuw', ls: cam(11.84, 47.17, 11) }, async p => { await snow(p); await p.click('[data-k=sg]'); await snow(p); await p.click('[data-sn=diff][data-v="1"]'); await quiet(p); }],
  ['35-sneeuw-alles-ingeklapt', { now: NOON, hash: '#sneeuw', ls: { snowopen: { hintertux: false } } }, async p => p.waitForSelector('.fold')],
  ['36-sneeuw-subkoppen-dicht', { now: NOON, hash: '#sneeuw', ls: { snowopen: Object.fromEntries(['lift', 'sneeuw', 'lawine', 'weer', 'uur', 'station'].map(x => ['hintertux/' + x, false])) } }, async p => p.waitForFunction(() => document.querySelectorAll('.sub .val').length === 7)],
  ['37-sneeuw-weer-per-uur', { now: NOON, hash: '#sneeuw', ls: { snowopen: { ...Object.fromEntries(['lift', 'sneeuw', 'lawine', 'weer', 'station'].map(x => ['hintertux/' + x, false])), 'hintertux/uur': true } } }, async p => { await p.waitForSelector('.hrs'); await p.evaluate(() => { document.querySelector('.page').scrollTop = 330; }); }],
  ['38-sneeuw-14-dagen', { now: NOON, bars: 'knoppen', hash: '#sneeuw', ls: { snowopen: { ...Object.fromEntries(['lift', 'sneeuw', 'lawine', 'weer', 'station'].map(x => ['hintertux/' + x, false])), 'hintertux/vooruit': true } } }, async p => { await p.waitForSelector('.fc'); await p.evaluate(() => { const g = document.querySelector('.page'); g.scrollTop += document.querySelector('.sums').getBoundingClientRect().top - 110; }); }],
  ['56-sneeuw-liftpagina-knoppenbalk', { now: NOON, bars: 'knoppen', hash: '#sneeuw' }, async p => p.waitForSelector('.links')],
  ['57-sneeuwkaart-7-dagen', { now: NOON, hash: '#kaart/sneeuw', ls: cam(11.88, 47.2, 10.2) }, async p => { await snow(p); await p.click('[data-far="1"]'); await p.waitForFunction(() => /Grof/.test(document.querySelector('.sn-h').textContent)); await quiet(p); }],
  ['39-sneeuwkaart-knoppenbalk', { now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: cam(11.86, 47.175, 10.9) }, async p => { await snow(p); await p.click('[data-sn=to][data-p="47"]'); await quiet(p); }],
  ['21-tijdlijn-met-afspelen', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await scroll(p, 'Tijdlijn'); }],
  ['22-terugkijken-afdaling', { hash: mh + 13 }, async p => { await plays(p); await film(p, 0, { top: true }); }],
  ['23-terugkijken-zelf-draaien', { hash: mh + 13 }, async p => { await plays(p); await film(p, .55, { look: { b: 75, p: -12, z: -.9 } }); }],
  ['24-terugkijken-einde', { hash: mh + 13 }, async p => { await plays(p); await film(p, 'einde'); }],
  ['24-terugkijken-einde-paars', { hash: mh + 13, ls: { lagen: { route: 'paars' } } }, async p => { await plays(p); await film(p, 'einde'); }],
  ['25-terugkijken-lift', { hash: mh + 11 }, async p => { await plays(p); await film(p, .55); }],
  ['26-terugkijken-hele-dag', { hash: mh + 'dag' }, async p => { await plays(p); await film(p, .62); }],
  ['27-race-kiezen', { ...later, hash: td + '47' }, async p => { await vs(p, null); }],
  ['28-race', { ...later, hash: td + '47' }, async p => { await vs(p, .6); }],
  ['29-race-einde', { ...later, hash: td + '47' }, async p => { await vs(p, 'einde'); }],
  // 40 tot 49: kaartlagen en kleuren
  ['40-lagen-paneel', { ls: cam(11.803, 47.168, 13.2) }, async p => { await quiet(p); await p.click('[data-act=layers]'); await quiet(p); }],
  ['41-ondergrond-winter', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { base: 'winter' } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['42-ondergrond-nacht', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { base: 'nacht' } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['43-ondergrond-contrast', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { base: 'contrast' } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['44-ondergrond-hoogtelijnen', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { base: 'lijnen' } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['45-ondergrond-satelliet', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { base: 'sat' } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['46-steilheid', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { steep: true } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['47-pistekleuren-kleurenblind', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { colors: 'blind' } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['48-pistekleuren-steilheid', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { colors: 'steil' } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  ['49-mijn-sporen', { ls: { ...cam(11.803, 47.168, 13.2), lagen: { tracks: true } } }, async p => { await p.waitForTimeout(1500); await quiet(p); }],
  // 50 tot 55: pisten en liften die samenlopen. De beelden '-voor' zijn van 0.1.1, op dezelfde plek
  ['50-overlap-penken-na', { ls: cam(11.803, 47.1705, 13.6) }, async p => quiet(p)],
  ['51-overlap-hintertux-na', { ls: cam(11.668, 47.066, 13.3) }, async p => quiet(p)],
  ['52-overlap-rosenalm-na', { ls: cam(11.955, 47.232, 13.2) }, async p => quiet(p)],
  ['53-uitgelicht', { ls: cam(11.803, 47.1705, 13.6) }, async p => { await quiet(p); await item(p, 'lifts', '6er Knorren'); await p.waitForTimeout(1200); await quiet(p); }],
  ['54-welke-bedoel-je', { ls: cam(11.803, 47.1705, 13.6) }, async p => { await quiet(p); for (const [x, y] of [[128, 260], [125, 380], [250, 480], [240, 460], [235, 440]]) { await p.touchscreen.tap(x, y); await p.waitForTimeout(500); if (await p.locator('[data-act=one]').count()) break; } await quiet(p); }],
  ['55-overlap-3d', { ls: cam(11.803, 47.168, 13) }, async p => { await p.click('[data-act=d3]'); await p.waitForTimeout(3500); await quiet(p); }],
  ['70-waarheen', PEN, async p => { await p.click('.side [data-act=nav]'); await p.waitForSelector('.nv-quick'); }],
  ['71-breng-me-hierheen', PEN, async p => { await p.waitForFunction(() => /stand \d|dicht/.test(document.querySelector('.low').textContent)); await item(p, 'lifts', 'Eggalmbahn'); await p.waitForTimeout(1200); await quiet(p); }],
  ['72-route-resultaat', PEN, async p => { await bring(p, 'lifts', 'Eggalmbahn'); await quiet(p); }],
  ['73-route-te-zwaar', PEN, async p => { await bring(p, 'runs', 'Harakiri'); await quiet(p); }],
  ['74-naar-het-dal', PEN, async p => { await p.click('.side [data-act=nav]'); await p.click('[data-do=dal]'); await p.waitForSelector('[data-do=base]'); }],
  ['75-onderweg-afslag', PEN, async p => { await go(p, 'Eggalmbahn', before('run', 180)); await quiet(p); }],
  ['76-onderweg-naar-lift', PEN, async p => { await go(p, 'Eggalmbahn', before('lift', 90)); await p.click('.nv-main'); await p.waitForTimeout(1500); await quiet(p); }],
  ['77-onderweg-in-de-lift', PEN, async p => { await go(p, 'Eggalmbahn', (r, F) => { const s = r.steps.find(x => x.type === 'lift'), q = F.map((f, i) => [f, i]).filter(([f]) => f.step === s.i); return q[Math.round(q.length * .55)][1]; }); await quiet(p); }],
  ['78-nieuwe-route', PEN, async p => { await go(p, 'Eggalmbahn', before('run', 300)); await p.evaluate(async t => { const n = await import('/js/nav.js'), c = n._s.pos; for (let i = 0; i < 25; i++) window.onFirnFix({ t: t + i * 1000, lat: c[1] + .0002 * i, lon: c[0] + .00012 * i, acc: 4, speed: 8 }); n._s.seen = Date.now(); }, NOW + 36e5); await p.waitForTimeout(1500); await quiet(p); }],
  ['79-aangekomen', PEN, async p => { await go(p, 'Finkenberger Almbahn I', (r, F) => F.length - 1); await quiet(p); }],
  // 80 tot 89: delen en Insta360 per afdaling
  ['80-dag-delen', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await p.waitForTimeout(1200); }],
  ['81-delen-afbeelding', { hash: deel + 13 }, async p => { await dl(p); await p.waitForSelector('.dl-view canvas', { timeout: 240000 }); }],
  ['82-delen-afbeelding-paars', { hash: deel + 13, ls: { lagen: { route: 'paars' }, delen: { format: '1:1' } } }, async p => { await dl(p); await p.waitForSelector('.dl-view canvas', { timeout: 240000 }); await p.click('[data-k=kind][data-v=top]'); await p.waitForTimeout(3000); }],
  ['83-delen-video', { hash: deel + 13, ls: { delen: { tab: 'video', format: '4:5' } } }, async p => { await dl(p); await p.waitForSelector('.dl-view[data-klaar]', { timeout: 240000 }); }],
  ['84-delen-bezig', { hash: deel + 13, ls: { delen: { tab: 'clip' } } }, async p => { await dl(p); await choose(p); await p.click('[data-act=make]'); await p.waitForFunction(() => parseInt(document.querySelector('#dl-pct')?.textContent) > 24, null, { timeout: 240000 }); }],
  ['85-delen-eigen-clip', { hash: deel + 13, ls: { delen: { tab: 'clip', style: 'meter' } } }, async p => { await dl(p); await choose(p); await p.fill('#dl-scrub', '520'); await p.waitForTimeout(2500); }],
  ['86-delen-eigen-clip-tijd', { hash: deel + 13, ls: { delen: { tab: 'clip', style: 'strak' } } }, async p => { await dl(p); await choose(p); await p.evaluate(() => { document.querySelector('#dl-opt').scrollTop = 170; }); await p.waitForTimeout(1500); }],
  ['87-delen-losse-overlay', { hash: deel + 13, ls: { delen: { tab: 'los', format: '1:1' } } }, async p => { await dl(p); await p.waitForSelector('.dl-view.check canvas', { timeout: 60000 }); }],
  ['88-insta360-tijdlijn', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await scroll(p, 'Tijdlijn'); }],
  ['89-insta360-meer-afdalingen', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await p.locator('.seg [data-act=insta]').nth(1).click(); await p.click('[data-act=pickrun]'); for (const n of [3, 5]) await p.click(`[data-act=run][data-n="${n}"]`); }],
  ['89-insta360-extra-tijd', { hash: '#dag/' + T.old[0].id }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await p.locator('.seg [data-act=insta]').nth(4).click(); }],
  // 90 tot 97: alles in te klappen, en de schone kaart
  ['90-sneeuwkaart-dicht', { now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: { ...cam(11.86, 47.175, 10.9), klap: { sneeuw: false } } }, async p => { await snow(p); await p.evaluate(() => { const i = document.querySelector('.snw input'); i.value = 30; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(700); await quiet(p); }],
  ['90-radar-dicht', { now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: { ...cam(11.86, 47.175, 10.9), klap: { sneeuw: false } } }, async p => { await snow(p); await p.click('.sn-h .grip'); await p.click('.sn-t [data-k=now]'); await snow(p); await p.click('.sn-h .grip'); await p.waitForTimeout(700); await quiet(p); }],
  ['90-sneeuwkaart-open', { now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: cam(11.86, 47.175, 10.9) }, async p => { await snow(p); await p.waitForTimeout(700); await quiet(p); }],
  ['91-schone-kaart-sneeuw', { now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: { ...cam(11.86, 47.175, 10.9), kaalwist: true } }, async p => { await snow(p); await p.click('[data-sn=to][data-p="47"]'); await p.click('.side [data-kaal]'); await p.waitForTimeout(700); await quiet(p); }],
  ['92-schone-kaart-opname', { native: busy, now: skiing, bars: 'knoppen', hash: '#kaart', ls: { kaalwist: true } }, async p => { await p.waitForTimeout(3000); await p.click('.side [data-kaal]'); await p.waitForTimeout(1500); }],
  ['93-knoppen-en-kaartje-dicht', { bars: 'knoppen', ls: { ...cam(11.803, 47.168, 13.2), klap: { zijknoppen: false, kaartje: false } } }, async p => { await quiet(p); await item(p, 'lifts', '6er Knorren'); await p.waitForTimeout(1200); await quiet(p); }],
  ['93-kaart-verversknop', { bars: 'knoppen', ls: { ...cam(11.803, 47.168, 13.2), lagen: { steep: true }, klap: { schaal: false } } }, async p => { await quiet(p); await p.waitForFunction(() => /stand \d/.test(document.querySelector('.low').textContent)); await p.click('[data-act=fresh]'); await p.waitForFunction(() => document.querySelector('[data-act=fresh]').getAttribute('aria-busy') === 'false'); }],
  ['94-navigatie-dicht', { ...PEN, bars: 'knoppen' }, async p => { await go(p, 'Eggalmbahn', before('run', 180)); await p.click('.nv-main'); await p.click('.nv-left'); await p.waitForTimeout(1500); await quiet(p); }],
  ['94-navigatie-open', { ...PEN, bars: 'knoppen' }, async p => { await go(p, 'Eggalmbahn', before('run', 180)); await quiet(p); }],
  ['95-schone-kaart-afslag', { ...PEN, bars: 'knoppen', ls: { ...PEN.ls, kaalwist: true } }, async p => { await go(p, 'Eggalmbahn', before('run', 120)); await p.click('.nv-bar [data-kaal]'); await p.waitForTimeout(1500); await quiet(p); }],
  ['96-terugkijken-dicht', { bars: 'knoppen', hash: mh + 13, ls: { klap: { terugkijken: false } } }, async p => { await plays(p); await film(p, .55); }],
  ['96-terugkijken-open', { bars: 'knoppen', hash: mh + 13 }, async p => { await plays(p); await film(p, .55); }],
  // 130 tot 144: richting bij je stip
  ['130-stip-kijkrichting', STIP(), wijst],
  ['131-stip-kompas-matig', STIP(38), wijst],
  ['132-stip-rijrichting', { ...STIP(), ls: cam(11.8, 47.168, 14), native: { ...busy, compass: { h: 60, err: 10 } }, now: skiing }, async p => { await p.waitForSelector('.me.rijdt', { timeout: 30000 }); await p.waitForTimeout(2500); }],
  ['133-stip-3d-gedraaid', STIP(), async p => { await wijst(p); await p.click('[data-act=d3]'); await p.waitForTimeout(1500); await p.evaluate("import('/js/app.js').then(x => { x._map().jumpTo({ bearing: 120 }); })"); await quiet(p); }],
  ['134-stip-3d-rijrichting', { ...STIP(), ls: cam(11.8, 47.168, 14), native: { ...busy, compass: null }, now: skiing }, async p => { await p.waitForSelector('.me.rijdt', { timeout: 30000 }); await p.click('[data-act=d3]'); await p.waitForTimeout(3500); }],
  ['135-stip-satelliet', STIP(10, { lagen: { base: 'sat' } }), wijst],
  ['136-stip-satelliet-rijdt', { ...STIP(), ls: { ...cam(11.8, 47.168, 14), lagen: { base: 'sat' } }, native: { ...busy, compass: null }, now: skiing }, async p => { await p.waitForSelector('.me.rijdt', { timeout: 30000 }); await p.waitForTimeout(3500); }],
  ['137-stip-sneeuwkaart', { ...STIP(), now: NOON, hash: '#kaart/sneeuw' }, async p => { await snow(p); await wijst(p); }],
  ['138-stip-schone-kaart', STIP(), async p => { await wijst(p); await p.click('.side [data-kaal]'); await p.waitForTimeout(900); await quiet(p); }],
  ['139-stip-onnauwkeurig', { ...STIP(), geo: { ...PEN.geo, accuracy: 900 } }, async p => { await wijst(p); await p.waitForTimeout(4500); }],
  ['140-navigeren-rijrichting', { ...PEN, bars: 'knoppen' }, async p => { await go(p, 'Finkenberger Almbahn I', (r, F) => 60); await p.waitForTimeout(300); }],
  ['141-aanloop-vanaf-jou', { ...DORP, native: { ...DORP.native, compass: { h: 300, err: 12 } } }, async p => { await aanloop(p, [11.8605, 47.1925, 0]); await p.waitForSelector('.nv-ico [data-wijs]'); await quiet(p); }],
  ['142-aanloop-vanaf-jou-ingeklapt', { ...DORP, native: { ...DORP.native, compass: { h: 300, err: 12 } } }, async p => { await aanloop(p, [11.8605, 47.1925, 0]); await p.click('[data-klap=nav]', { position: { x: 200, y: 40 } }); await p.click('[data-klap=nav-balk]'); await p.waitForTimeout(900); await quiet(p); }],
  ['143-aanloop-op-de-kaart', DORP, async p => { await aanloop(p, [11.8605, 47.1925, 0]); await quiet(p); }],
  ['144-toestelcheck-kompas', { bars: 'knoppen', hash: '#toestel' }, async p => { await p.waitForSelector('[data-row=Kompas][data-st=ok]', { state: 'attached' }); await kompasrij(p); }],
  ['144-toestelcheck-kompas-in-de-war', { bars: 'knoppen', hash: '#toestel', native: { ...idle, device: { ...DEVICE, compass: { heading: 210, error: 70 }, sensors: { ...DEVICE.sensors, magnetometer: { name: 'ak0991x', value: 96 } } } } }, async p => { await p.waitForSelector('[data-row=Kompas][data-st=todo]', { state: 'attached' }); await kompasrij(p); }],
  ['97-dag-stukken-dicht', { bars: 'knoppen', hash: '#dag/' + T.old[0].id, ls: { klap: { 'dag-cijfers': false, 'dag-hoogte': false } } }, async p => { await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 }); await scroll(p, 'Cijfers'); await p.waitForTimeout(800); }],
  ['98-verversen-avond', avond, async p => { await dicht(p); await quiet(p); }],
  ['98-verversen-net-gekeken', avond, async p => { await dicht(p); await p.click('[data-act=fresh]'); await p.waitForSelector('[data-act=fresh] .nb'); await quiet(p); }],
  ['98-verversen-overdag', { bars: 'knoppen', ls: cam(11.803, 47.168, 13.2) }, async p => { await p.waitForFunction(() => /stand 09/.test(document.querySelector('.low').textContent)); await quiet(p); }],
  ['99-lift-avond', avond, async p => { await dicht(p); await item(p, 'lifts', '6er Knorren'); await p.waitForTimeout(900); await quiet(p); }],
  ['100-sneeuw-avond', { ...avond, hash: '#sneeuw' }, async p => { await p.waitForFunction(() => /Liften nagekeken/.test(document.querySelector('.head .knop').textContent)); await p.waitForTimeout(500); }],
  ['101-route-voor-morgen', { ...avond, geo: PEN.geo, native: PEN.native }, async p => { await dicht(p); await item(p, 'lifts', 'Eggalmbahn'); await p.waitForTimeout(900); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 }); await p.waitForTimeout(1200); await quiet(p); }],
  ['102-kaart-2d', { bars: 'knoppen', ls: cam(11.803, 47.168, 13.2) }, quiet],
  ['102-kaart-3d', { bars: 'knoppen', ls: cam(11.803, 47.168, 13.2) }, async p => { await p.click('[data-act=d3]'); await p.waitForTimeout(1500); await quiet(p); }],
  ['103-plek-onnauwkeurig', { bars: 'knoppen', ls: cam(11.803, 47.168, 13.2), geo: { ...PEN.geo, accuracy: 3000 } }, async p => { await p.click('[data-act=loc]'); await p.waitForSelector('.me.vaag'); await p.waitForTimeout(1500); }],
  ['104-lagen-boven-sneeuwkaart', { bars: 'knoppen', now: NOON, hash: '#kaart/sneeuw', ls: cam(11.86, 47.175, 10.9) }, async p => { await snow(p); await p.click('[data-act=layers]'); await p.waitForTimeout(800); await quiet(p); }],
  ['105-navigeren-gaat-verder', { ...PEN, bars: 'knoppen', ls: { ...PEN.ls, nav: { dest: { to: { poi: { properties: { k: 'place', n: 'Finkenberg' }, geometry: { coordinates: [11.822, 47.153] } } }, label: 'Finkenberg', k: 'place', sub: '' }, at: NOW - 6e4 } } }, async p => { await p.waitForSelector('.nv-top', { timeout: 30000 }); await p.evaluate(async t => { const n = await import('/js/nav.js'), c = n._s.r.steps[0].coords[0]; window.onFirnFix({ t, lat: c[1], lon: c[0], acc: 5, speed: 0 }); }, NOW); await p.waitForTimeout(900); }],
  ['97-legenda-stukken-dicht', { bars: 'knoppen', hash: '#info', ls: { klap: { 'leg-bronnen': false } } }, async p => p.waitForTimeout(400)],
];
for (const m of modes) for (const [n, o, f] of L) {
  if (only.length && !only.some(x => n.startsWith(x))) continue;
  const s = await open(b, { scale: 3.25, dark: m === 'donker', native: idle, ...o, ...(o.anders ? { dark: m !== 'donker', native: { ...idle, theme: m === 'donker' ? 'dark' : 'light' } } : {}) });
  try { await ready(s.page); await f(s.page, s); await s.page.waitForTimeout(350); await shot(s.page, path.join(ROOT, 'screenshots', `${n}${m === 'donker' ? '-donker' : ''}.png`), m === 'donker'); if (s.errors.length) console.log(n, m, s.errors); } catch (e) { console.log('MISLUKT', n, m, e.message.slice(0, 200)); }
  await s.ctx.close();
}
await b.close();
