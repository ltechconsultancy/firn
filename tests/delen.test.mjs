// Delen: mp4 lezen en schrijven, tijd van een clip, afbeeldingen, video over eigen clip, terugval en Insta360-bestanden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { launch, open, ready, tracks } from './lib/app.mjs';
import { env, ROOT } from './lib/env.mjs';
import { clip, pull, probe, decode } from './lib/delen.mjs';
import * as mp4 from '../web/js/delen-mp4.js';
import * as tijd from '../web/js/delen-tijd.js';
import { makeGpx, fileName } from '../web/js/gpx.js';

const OUT = `${ROOT}/tests/.cache/uit/`; fs.mkdirSync(OUT, { recursive: true });
const blob = f => new Blob([fs.readFileSync(f)]), local = (...a) => new Date(...a).getTime();
const GEWOON = () => clip('gewoon.mp4', { s: 4, w: 1280, h: 720, made: '2026-12-24T09:38:50Z' }), GEDRAAID = () => clip('gedraaid.mp4', { s: 1, w: 640, h: 360, rot: 90, sound: false });
const DAY = [{ id: '1', a: Date.UTC(2026, 11, 24, 7, 42), b: Date.UTC(2026, 11, 24, 15, 0) }, { id: '2', a: Date.UTC(2026, 11, 25, 7, 25), b: Date.UTC(2026, 11, 25, 14, 0) }];

test('mp4 lezen: B-beelden, HEVC, gedraaid, geluid en tijd', async () => {
  const a = await mp4.read(blob(GEWOON()));
  assert.equal(a.video.n, 120); assert.ok(Math.abs(a.video.until - 4) < .01, a.video.until); assert.ok(Math.abs(a.video.at(0)) < 1e-6); assert.match(a.video.string, /^avc1\.6400/); assert.equal(a.audio.codec, 'mp4a');
  assert.equal(a.made, Date.UTC(2026, 11, 24, 9, 38, 50)); assert.deepEqual(mp4.descSize(a.video.desc), [1280, 720]); assert.ok([...a.video.key].filter(Boolean).length >= 2);
  const t = [...Array(120).keys()].map(i => a.video.at(i)).sort((x, y) => x - y); for (let i = 0; i < 120; i++) assert.ok(Math.abs(t[i] - i / 30) < 1e-3); // elk beeld precies één keer
  const h = await mp4.read(blob(clip('hevc.mp4', { s: 1, w: 640, h: 360, codec: 'libx265', sound: false }))); assert.match(h.video.string, /^hvc1\.1\.6\.L\d+/); assert.equal(h.audio, null);
  const r = await mp4.read(blob(GEDRAAID())); assert.ok([90, 270].includes(r.video.rot));
  await assert.rejects(mp4.read(new Blob(['dit is geen video, maar gewoon tekst'])));
});
test('mp4 schrijven: ffprobe en ffmpeg zijn het ermee eens, geluid is bit voor bit hetzelfde, geen gegevens over plek of tijd', async () => {
  const f = GEWOON(), b = blob(f), a = await mp4.read(b), get = mp4.reader(b, a.video), S = [];
  for (let i = 0; i < a.video.n; i++) S.push({ data: (await get(i)).slice(), size: a.video.size[i], t: a.video.at(i) * 1e6, key: !!a.video.key[i] });
  const out = OUT + 'geschreven.mp4'; fs.writeFileSync(out, Buffer.from(await mp4.write({ w: 1280, h: 720, desc: a.video.desc, samples: S }, 4e6, mp4.cut(b, a.audio, 1, 3)).arrayBuffer()));
  const q = probe(out), [v, s] = q.streams; assert.equal(decode(out), ''); assert.equal(+v.nb_read_frames, 120); assert.ok(Math.abs(v.duration - 4) < .02); assert.ok(Math.abs(s.duration - 2) < .06, s.duration);
  assert.deepEqual(Object.keys(q.format.tags).sort(), ['compatible_brands', 'major_brand', 'minor_version']); assert.ok(!v.tags?.creation_time);
  const pk = (x, ...o) => execFileSync('ffmpeg', ['-v', 'error', ...o, '-i', x, '-vn', '-c', 'copy', '-f', 'adts', '-']); assert.ok(pk(f).includes(pk(out).subarray(400, 4000)));
});
test('H.264 met startcodes wordt een geldige mp4', () => {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', GEWOON(), '-an', '-c', 'copy', '-bsf:v', 'h264_mp4toannexb', '-t', '1', '-f', 'h264', '-'], { maxBuffer: 1e8 }), l = mp4.nals(raw), sps = l.find(n => (n[0] & 31) === 7), pps = l.find(n => (n[0] & 31) === 8);
  assert.deepEqual(mp4.spsSize(sps), [1280, 720]); assert.deepEqual(mp4.descSize(mp4.avcC(sps, pps)), [1280, 720]); const d = mp4.lengths(l); assert.ok(d.length > 1000 && new DataView(d.buffer).getUint32(0) < d.length);
});
test('opnametijd: namen van camera\'s, plaatselijke tijd in de kop, eindtijd, en niets verzinnen', () => {
  const t = local(2026, 11, 24, 10, 15, 30);
  for (const n of ['VID_20261224_101530_00_012.mp4', '2026-12-24 10.15.30.mp4', 'IMG_20261224_101530.jpg', 'Screenrecord-2026-12-24-10-15-30.mp4']) assert.deepEqual(tijd.fromName(n), [t], n);
  assert.deepEqual(tijd.fromName('PXL_20261224_091530123.mp4'), [Date.UTC(2026, 11, 24, 9, 15, 30)]); assert.deepEqual(tijd.fromName('vakantie 20269924_991530.mp4'), []);
  const ok = Date.UTC(2026, 11, 24, 9, 15, 30), day = DAY;
  assert.equal(tijd.guess({ name: 'clip.mp4', dur: 20, made: ok }, day).t, ok);
  assert.equal(tijd.guess({ name: 'clip.mp4', dur: 20, modified: ok }, day).t, ok - 20000);
  const export_ = tijd.guess({ name: 'export.mp4', dur: 20, made: Date.UTC(2026, 11, 24, 20, 0) }, day); assert.equal(export_.t, null); // 's avonds geëxporteerd: niet raden
  assert.equal(tijd.guess({ name: 'VID_20261225_101530.mp4', dur: 5 }, day, '1').day, '2');
});
test('GPX per afdaling: marge vooraf en achteraf, en een naam die sorteert', async () => {
  const E = await env(), T = await tracks(), { parseCsv, analyse, buildIndex } = await import('../web/js/analyse.js'), A = analyse(parseCsv(T.old[0].csv), buildIndex(E.runs, E.lifts), E.dem), s = A.segments.find(q => q.type === 'run' && q.no === 5);
  const times = x => [...x.matchAll(/<time>([^<]+)<\/time><ext/g)].map(m => Date.parse(m[1])), std = times(makeGpx(A.points, { seg: s }).xml), own = times(makeGpx(A.points, { seg: s, before: 15, after: 0 }).xml);
  assert.ok(Math.abs(s.t0 - std[0] - 60e3) <= 1000 && Math.abs(std.at(-1) - s.t1 - 60e3) <= 1000); assert.ok(Math.abs(s.t0 - own[0] - 15e3) <= 1000 && own.at(-1) <= s.t1);
  assert.match(fileName(s.t0, s), /^firn-2026-12-24-\d{4}-afdaling-05-[a-z0-9-]+\.gpx$/);
});

// ---------- in de app ----------
const U = "import('/js/delen.js').then(m => m._u())";
const until = async (p, f, ms = 240e3) => { for (const e = Date.now() + ms; !await p.evaluate(f);) { if (Date.now() > e) throw new Error('duurt te lang: ' + f); await p.waitForTimeout(250); } };
let b, T; const start = async (opt = {}, what = '13') => {
  b ||= await launch(); T ||= await tracks();
  const s = await open(b, { hash: `#deel/${T.old[0].id}/${what}`, ...opt, native: { tracks: [...T.old, T.today], recording: null, ...opt.native } });
  await ready(s.page); await until(s.page, `${U}.then(u => !!u?.ready)`); return s;
};
test.after(() => b?.close());
const pickFile = async (p, f) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act=choose]')]); await c.setFiles(f); await until(p, `${U}.then(u => !!u.clip) `); await until(p, "!!document.querySelector('.dl-view canvas')"); };

test('elk sjabloon in elk formaat: goede maat, bron bij elke kaart, merk en naam alleen als je dat wilt, geen internet', { timeout: 900e3 }, async () => {
  const s = await start({ ls: { delen: { format: '1:1' } } }), p = s.page, n0 = s.seen.length;
  const r = await p.evaluate(async id => {
    const said = [], f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { said.push(t); return f.call(this, t, ...a); };
    const K = await import('/js/delen-stuk.js'), B = await import('/js/delen-beeld.js'), d = await K.piece(id, '13'), out = [];
    for (const kind of K.kinds(d)) for (const format of kind === 'dag' ? ['1:1'] : Object.keys(B.FORMATS)) for (const mark of format === '1:1' ? [true, false] : [true]) { said.length = 0; const c = await K.still(d, { kind, format, dark: false, name: mark ? 'Testnaam' : '', mark }); out.push({ kind, format, mark, w: c.width, h: c.height, osm: said.includes('© OpenStreetMap'), firn: said.includes('FIRN'), name: said.includes('Testnaam') }); }
    CanvasRenderingContext2D.prototype.fillText = f; return { out, has: B.HASMAP };
  }, T.old[0].id);
  assert.deepEqual([...new Set(r.out.map(x => x.kind))], ['dag', 'afdaling', 'top', 'hoogte', 'week']);
  for (const x of r.out) { assert.deepEqual([x.w, x.h], { '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080] }[x.format]); assert.equal(x.osm, !!r.has[x.kind], x.kind); assert.equal(x.firn, x.mark, x.kind); assert.equal(x.name, x.mark, x.kind); }
  await until(p, `${U}.then(u => !!u.cv)`); await p.click('[data-act=send]'); await until(p, "__log.some(l => l[0] === 'deel')"); await p.click('[data-act=save]'); await until(p, "__log.some(l => l[0] === 'bewaar')");
  assert.match(await p.evaluate(() => __files[0].name), /^firn-2026-12-24-afdaling-[a-z0-9-]+-1x1\.png$/); await pull(p, '__files[0].blob', OUT + 'deel.png');
  const png = fs.readFileSync(OUT + 'deel.png'); assert.equal(png.readUInt32BE(16), 1080); assert.ok(!/tEXt|eXIf|iTXt/.test(png.toString('latin1'))); // geen gegevens in het bestand
  assert.equal(s.seen.length, n0); assert.deepEqual(s.errors, []); await s.ctx.close();
});
test('video: precies 10, 15 of 30 s, en elk beeld ligt vast op zijn eigen tijd', { timeout: 600e3 }, async () => {
  const s = await start({ ls: { delen: { format: '1:1' } } }), r = await s.page.evaluate(async id => {
    const K = await import('/js/delen-stuk.js'), V = await import('/js/delen-film.js'), d = await K.piece(id, '13'), out = {}, cv = Object.assign(document.createElement('canvas'), { width: 270, height: 270 }), g = cv.getContext('2d', { willReadFrequently: true });
    const pix = () => g.getImageData(0, 0, 270, 270).data, diff = (a, c) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - c[i]) + Math.abs(a[i + 1] - c[i + 1]) > 40) n++; return n / (a.length / 4) * 100; };
    for (const secs of [10, 15, 30]) for (const all of [false, true]) { const p = await V.plan(d, { format: '1:1', dark: true, mark: true, secs, all }, 270, 270, () => false); out[secs + (all ? ' dag' : '')] = p.n; if (secs === 10 && !all) { await p.draw(g, 60, 270, 270, 9000); const a = pix(); await p.draw(g, 150, 270, 270, 9000); const b2 = pix(); await p.draw(g, 60, 270, 270, 9000); out.same = diff(a, pix()); out.moves = diff(a, b2); const f = CanvasRenderingContext2D.prototype.fillText; out.osm = 0; CanvasRenderingContext2D.prototype.fillText = function (t, ...q) { if (t === '© OpenStreetMap') out.osm++; return f.call(this, t, ...q); }; for (const i of [0, p.n - 85, p.n - 1]) await p.draw(g, i, 270, 270, 9000); CanvasRenderingContext2D.prototype.fillText = f; } p.close(); }
    return out;
  }, T.old[0].id);
  assert.deepEqual([r['10'], r['15'], r['30'], r['10 dag'], r['15 dag'], r['30 dag']], [300, 450, 900, 300, 450, 900]); assert.ok(r.same < 2, `zelfde beeld, zelfde tekening: ${r.same} % anders`); assert.ok(r.moves > 10, r.moves); // de kaart mag een naam net iets anders zetten assert.equal(r.osm, 3, 'bronvermelding ook op de eindkaart');
  assert.deepEqual(s.errors, []); await s.ctx.close();
});
test('eigen clip: tijd uit de naam, overlay erin, geluid erbij, alles op de galerij te zetten', { timeout: 600e3 }, async () => {
  const s = await start({ ls: { delen: { tab: 'clip' } } }), p = s.page, f = clip('VID_20261224_093925_00_012.mp4', { s: 3, w: 1280, h: 720 });
  await pickFile(p, f); assert.equal(await p.evaluate(`${U}.then(u => u.clip.t0)`), Date.UTC(2026, 11, 24, 8, 39, 25)); assert.match(await p.textContent('#dl-opt'), /09:39:25.*bestandsnaam/s);
  await p.click('[data-act=shift][data-n="-0.1"]'); await p.click('[data-act=shift][data-n="10"]'); assert.equal(await p.textContent('#dl-shift'), '+9,9 s');
  await p.click('[data-act=make]'); await until(p, `${U}.then(u => !!u.out)`, 500e3); const made = await p.evaluate(`${U}.then(u => u.out.made)`); assert.equal(made.kind, 'webview'); assert.equal(made.way, 'webcodecs'); assert.equal(made.sound, true);
  await p.click('[data-act=save]'); await until(p, "__log.some(l => l[0] === 'bewaar')"); await pull(p, '__files[0].blob', OUT + 'clip.mp4');
  const q = probe(OUT + 'clip.mp4'); assert.equal(decode(OUT + 'clip.mp4'), ''); assert.deepEqual([q.streams[0].codec_name, q.streams[0].width, q.streams[0].height, +q.streams[0].nb_read_frames, q.streams[1].codec_name], ['h264', 1280, 720, 90, 'aac']); assert.ok(Math.abs(q.format.duration - 3) < .05);
  assert.deepEqual(Object.keys(q.format.tags).sort(), ['compatible_brands', 'major_brand', 'minor_version']); assert.deepEqual(s.errors, []); await s.ctx.close();
});
test('clip zonder bruikbare tijd: zelf kiezen; clip van een andere dag: die dag erbij', { timeout: 400e3 }, async () => {
  const s = await start({ ls: { delen: { tab: 'clip' } } }), p = s.page; await pickFile(p, GEDRAAID());
  assert.equal(await p.evaluate(`${U}.then(u => u.clip.src.w < u.clip.src.h)`), true, 'draaiing uit de kop'); assert.match(await p.textContent('#dl-opt'), /geen opnametijd/); assert.equal(await p.isDisabled('[data-act=make]'), true);
  await p.click('[data-act=pickrun]'); await p.click('#modal .item:nth-child(3)'); assert.equal(await p.isDisabled('[data-act=make]'), false);
  await pickFile(p, clip('VID_20261225_093000_00_001.mp4', { s: 1, w: 640, h: 360, sound: false })); assert.equal(await p.evaluate(`${U}.then(u => u.id)`), T.today.id);
  assert.deepEqual(s.errors, []); await s.ctx.close();
});
/** Zet een echte H.264-encoder (ffmpeg) achter window.FirnDeel, met dezelfde afspraken als Codec.java. */
async function shell(s) {
  let ff, out = [], fps = 30;
  await s.ctx.exposeFunction('__enc', async (what, a, b2, c) => {
    if (what === 'open') { fps = c; out = []; ff = spawn('ffmpeg', ['-v', 'error', '-f', 'image2pipe', '-framerate', String(c), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-x264-params', 'aud=1:bframes=0:keyint=60', '-f', 'h264', '-']); ff.stdout.on('data', d => out.push(d)); return '{"ok":true}'; }
    if (what === 'frame') { ff.stdin.write(Buffer.from(a, 'base64')); return '{"ok":true,"out":[]}'; }
    ff.stdin.end(); await new Promise(r => ff.on('close', r)); const raw = Buffer.concat(out), at = []; for (let i = raw.indexOf('0000000109', 0, 'hex'); i >= 0; i = raw.indexOf('0000000109', i + 5, 'hex')) at.push(i);
    return JSON.stringify({ ok: true, out: at.map((o, i) => ({ t: Math.round(i * 1e6 / fps), data: raw.subarray(o, at[i + 1]).toString('base64') })) });
  });
  await s.page.evaluate(() => { Object.assign(FirnDeel, { encOpen: (w, h, fps) => __enc('open', w, h, fps), encFrame: d => __enc('frame', d), encEnd: () => __enc('end') }); });
}
test('terugval: zonder werkende WebCodecs doet de encoder van Android het, zonder die ook een nette melding', { timeout: 600e3 }, async () => {
  const s = await start({ ls: { delen: { tab: 'clip' } } }), p = s.page; await shell(s);
  await p.evaluate(() => { const E = VideoEncoder; window.VideoEncoder = class { static isConfigSupported = c => E.isConfigSupported(c); constructor(o) { this.o = o; this.state = 'configured'; this.encodeQueueSize = 0; } configure() {} encode() { this.o.error(new Error('chip doet het niet')); } async flush() {} close() { this.state = 'closed'; } }; }); // zegt ja, kan het niet
  await pickFile(p, clip('kort.mp4', { s: 1, w: 640, h: 360, made: '2026-12-24T08:39:25Z' })); await p.click('[data-act=make]'); await until(p, `${U}.then(u => !!u.out || !u.busy)`, 300e3);
  assert.equal(await p.evaluate(`${U}.then(u => u.out?.made.kind)`), 'android'); await pull(p, `${U}.then(u => u.out.blob)`, OUT + 'terugval.mp4'); assert.equal(decode(OUT + 'terugval.mp4'), ''); const q = probe(OUT + 'terugval.mp4'); assert.deepEqual([q.streams[0].width, +q.streams[0].nb_read_frames, q.streams[1].codec_name], [640, 30, 'aac']); await s.ctx.close();
  // haalt de proef, maar loopt vast tijdens de echte video: dan vanzelf opnieuw met de andere
  const h = await start({ ls: { delen: { tab: 'clip' } } }), q2 = h.page; await shell(h); await q2.evaluate(() => { const E = VideoEncoder; let n = 0; window.VideoEncoder = class { static isConfigSupported = c => E.isConfigSupported(c); constructor(o) { const e = new E(o); if (n++) e.encode = () => o.error(new Error('halverwege vast')); return e; } }; });
  await pickFile(q2, clip('kort.mp4', { s: 1, w: 640, h: 360, made: '2026-12-24T08:39:25Z' })); await q2.click('[data-act=make]'); await until(q2, `${U}.then(u => !!u.out || !u.busy)`, 300e3); assert.equal(await q2.evaluate(`${U}.then(u => u.out?.made.kind)`), 'android'); await h.ctx.close();
  const n = await start({ ls: { delen: { tab: 'los', move: true, format: '1:1' } } }); await n.page.evaluate(() => { delete window.VideoEncoder; }); await n.page.click('[data-act=make]'); await until(n.page, "/kan hier geen video maken/.test(document.querySelector('#toast').textContent)"); assert.equal(await n.page.evaluate(`${U}.then(u => !!u.busy)`), false); await n.ctx.close();
});
test('annuleren stopt meteen en het scherm mag weer uit', { timeout: 300e3 }, async () => {
  const s = await start({ ls: { delen: { tab: 'los', move: true, format: '1:1' } } }), p = s.page; await p.click('[data-act=make]'); await until(p, "/\\d%/.test(document.querySelector('#dl-pct')?.textContent)"); await p.click('[data-act=cancel]');
  await until(p, "!document.querySelector('.dl-busy')", 20e3); assert.ok(await p.isVisible('[data-act=make]')); assert.deepEqual(await p.evaluate(() => __log.filter(l => l[0] === 'screen').at(-1)), ['screen', false]); assert.deepEqual(s.errors, []); await s.ctx.close();
});
test('tijdlijn: Insta-knop per afdaling, meer tegelijk is een bestand per afdaling, Delen gaat heen en terug', { timeout: 300e3 }, async () => {
  b ||= await launch(); T ||= await tracks(); const s = await open(b, { hash: '#dag/' + T.old[0].id, native: { tracks: T.old, recording: null } }), p = s.page; await ready(p); await until(p, '!!window.firnDay');
  const n = await p.locator('.seg [data-act=insta]').count(); assert.equal(n, 28); const bx = await p.locator('.seg .playone').first().boundingBox(); assert.ok(bx.width >= 48 && bx.height >= 48);
  await p.locator('.seg [data-act=insta]').nth(2).click(); assert.match(await p.textContent('.choice'), /Afdaling 3/); await p.click('[data-act=marge][data-k=voor][data-v="30"]');
  await p.click('[data-act=pickrun]'); await p.click('[data-act=run][data-n="5"]'); await p.click('[data-act=run][data-n="7"]'); assert.match(await p.textContent('#pickdone'), /3 gekozen/); await p.click('#pickdone'); await p.click('[data-act=gpx]');
  await until(p, "__log.some(l => l[0] === 'deel')"); const l = await p.evaluate(() => __log.find(q => q[0] === 'deel')[1]); assert.equal(l.length, 3); assert.match(l[0], /-afdaling-03-/); assert.match(l[2], /-afdaling-07-/); await p.click('[data-act=close]');
  await p.locator('.seg:has([data-act=insta]) [data-act=seg]').first().click(); await p.click('[data-act=deel]'); await until(p, `${U}.then(u => !!u?.ready)`); assert.match(await p.evaluate(() => location.hash), /^#deel\/\d+\/\d+$/); await p.evaluate(() => onFirnBack()); await until(p, "location.hash.startsWith('#dag/')"); assert.deepEqual(s.errors, []); await s.ctx.close();
});
