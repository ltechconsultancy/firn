// Maakt echte voorbeelden van alles wat je kunt delen, met de code van de app zelf. Gebruik: node tests/delen-voorbeelden.mjs [naam,naam]
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, ready, tracks } from './lib/app.mjs';
import { ROOT } from './lib/env.mjs';
import { clip, pull, probe, decode } from './lib/delen.mjs';
const OUT = path.join(ROOT, 'overzicht/delen'), only = (process.argv[2] || '').split(',').filter(Boolean), T = await tracks(), D = T.old[0].id, W = 'WEDSTRIJD';
const beeld = (naam, kind, format, route, dark, what = '13', name = '') => ({ naam: `${naam}.png`, route, run: `V.beeld('${what}', ${JSON.stringify({ kind, format, dark, name, mark: true })})` });
const video = (naam, format, route, dark, secs, what, all = false) => ({ naam: `${naam}.mp4`, route, run: `V.video('${what}', ${JSON.stringify({ format, dark, secs, all, mark: true })})` });
const L = [
  beeld('1-dagkaart-9x16-lime', 'dag', '9:16', 'lime', false, 'dag'), beeld('2-afdaling-4x5-paars', 'afdaling', '4:5', 'paars', false), beeld('3-topsnelheid-9x16-lime', 'top', '9:16', 'lime', false),
  beeld('4-hoogte-1x1-paars-donker', 'hoogte', '1:1', 'paars', true, 'dag'), beeld('5-race-9x16-lime', 'race', '9:16', 'lime', false, W), beeld('6-week-4x5-paars', 'week', '4:5', 'paars', false, 'dag'),
  beeld('1-dagkaart-1x1-paars-donker', 'dag', '1:1', 'paars', true, 'dag'), beeld('2-afdaling-9x16-lime-donker', 'afdaling', '9:16', 'lime', true), beeld('5-race-4x5-paars-donker', 'race', '4:5', 'paars', true, W),
  { naam: '9-losse-overlay-doorzichtig-9x16-paars.png', route: 'paars', run: `V.los({ style: 'meter', format: '9:16' })` },
  { naam: '8-overlay-op-testfoto-strak-lime.jpg', route: 'lime', bron: ['foto.jpg'], run: `V.clip({ style: 'strak' })` },
  { naam: '8-overlay-op-testvideo-16x9-blok-lime.mp4', route: 'lime', bron: ['VID_20261224_093925_00_012.mp4', { s: 8 }], run: `V.clip({ style: 'blok' })` },
  { naam: '8-overlay-op-testvideo-9x16-meter-paars.mp4', route: 'paars', bron: ['VID_20261224_093925_00_013.mp4', { s: 6, w: 1080, h: 1920 }], run: `V.clip({ style: 'meter' })` },
  { naam: '9-losse-overlay-op-blauw-9x16-lime.mp4', route: 'lime', run: `V.los({ style: 'strak', format: '9:16', key: 'blauw' }, 6)` },
  video('7-video-afdaling-9x16-lime', '9:16', 'lime', false, 15, '13'), video('7-video-race-4x5-lime', '4:5', 'lime', true, 10, W), video('7-video-dag-1x1-paars-donker', '1:1', 'paars', true, 10, 'dag', true),
];
const b = await launch();
for (const j of L) {
  if (only.length && !only.some(x => j.naam.startsWith(x))) continue;
  const race = j.run.includes(W), id = race ? T.today.id : D, t0 = Date.now();
  const s = await open(b, { native: { tracks: [...T.old, T.today], recording: null }, ls: { lagen: { route: j.route } } }), p = s.page; await ready(p);
  if (j.bron) {
    let f; if (j.bron[0].endsWith('.jpg')) { f = path.join(ROOT, 'tests/.cache/IMG_20261224_093936.jpg'); const v = clip('VID_20261224_093925_00_012.mp4', { s: 8 }); if (!fs.existsSync(f)) (await import('node:child_process')).execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '4', '-i', v, '-frames:v', '1', f]); } else f = clip(...j.bron);
    await p.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'bron'; document.body.append(i); }); await p.setInputFiles('#bron', f);
  }
  await p.evaluate(async ([id, old]) => {
    const K = await import('/js/delen-stuk.js'), F = await import('/js/film.js'), M = await import('/js/delen-film.js'), C = await import('/js/delen-clip.js'), G = await import('/js/delen-tijd.js'), { hand } = await import('/js/delen-bestand.js');
    const DO = { style: 'blok', corner: 'lb', size: 'M', show: { v: true, z: true, map: true, name: true, prof: true }, mark: true, dark: false }, png = (c, t = 'image/png') => new Promise(r => c.toBlob(r, t, .94)), step = k => { window.__k = k; };
    const get = async what => {
      if (what === 'WEDSTRIJD') { // twee ritten die dicht bij elkaar liggen, dan valt er iets te zien
        const { analyser } = await import('/js/data.js'), T = await analyser(), A = (await (await import('/js/dagen.js')).load(id)).A, O = await T.run(T.parse(FirnNative.readTrack(old, 0)), T), a = F.runIndex(A), b = F.runIndex(O); let best = null;
        for (const m of a) for (const q of F.rivals(m, b)) { const g = F.race({ A, s: A.segments[m.i] }, { A: O, s: O.segments[q.i] }); if (!g || g.len < 1000) continue; const e = Math.abs(g.tb - g.ta), c = Math.abs(e - 6) + (g.sa + g.sb) * .5; if (!best || c < best.c) best = { c, w: `${m.i}~${old}~${q.i}` }; } what = best.w;
      }
      return K.piece(id, what);
    };
    window.V = {
      beeld: async (w, o) => png(await K.still(await get(w), o)), video: async (w, o) => (await M.film(await get(w), o, { step })).blob,
      los: async (o, s) => { const d = await get('13'), t = d.A.points.t[d.seg.topI] - 4000; o = { ...DO, ...o }; if (s) return (await C.loose(C.prepare(d, t, t + s * 1000), t, t + s * 1000, o, { step })).blob; return png((await C.single(null, C.prepare(d, t, t), t + 4000, o, 1080, 1920)).cv); },
      clip: async o => { const d = await get('13'), src = await C.source(document.querySelector('#bron').files[0]), g = G.guess(src, FirnNative.listTracks ? JSON.parse(FirnNative.listTracks()).map(t => ({ id: t.id, a: t.startedAt, b: t.endedAt })) : [], id), x = C.prepare(d, g.t, g.t + src.dur * 1000); o = { ...DO, ...o }; if (src.photo) return png((await C.single(src, x, g.t, o, ...C.outSize(src.w, src.h))).cv, 'image/jpeg'); return (await C.burn(src, x, g.t, 0, src.dur, o, { step })).blob; },
    };
  }, [id, D]);
  const watch = setInterval(async () => console.log('   ', j.naam, Math.round((await p.evaluate(() => window.__k || 0).catch(() => 0)) * 100) + '%'), 60e3);
  try { await pull(p, j.run, path.join(OUT, j.naam)); } catch (e) { console.log('MIS', j.naam, e.message.slice(0, 300)); } clearInterval(watch);
  const f = path.join(OUT, j.naam); let x = ''; if (f.endsWith('.mp4') && fs.existsSync(f)) { const q = probe(f); x = q.streams.map(v => `${v.codec_name} ${v.width || ''}x${v.height || ''} ${v.nb_read_frames} ${(+v.duration).toFixed(2)}s`).join(', ') + ' ' + (decode(f) || 'ok'); }
  console.log(j.naam, Math.round((Date.now() - t0) / 1000) + ' s', x, s.errors); await s.ctx.close();
}
await b.close();
