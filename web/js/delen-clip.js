// Je cijfers over je eigen foto of clip, of los op een doorzichtige of effen ondergrond.
import { num, kmh } from './ui.js';
import { D } from './data.js';
import * as F from './film.js';
import { toX, toY } from './geo.js';
import { cables } from './delen-kaart.js';
import * as B from './delen-beeld.js';
import { look } from './delen-stuk.js';
import { read, cut } from './delen-mp4.js';
import { pick, encoder, frames, player, near, SIZES } from './delen-codec.js';
import { gate, Stop } from './delen-film.js';

export const STYLES = { blok: 'Blok', strak: 'Strak', meter: 'Meter' };
export const PARTS = { v: 'Snelheid', z: 'Hoogte', map: 'Kaartje', name: 'Piste', prof: 'Hoogtelijn' };
export const CORNERS = { lb: 'Linksonder', rb: 'Rechtsonder', lt: 'Linksboven', rt: 'Rechtsboven' };
export const SCALE = { S: .8, M: 1, L: 1.25 };
/** Kleuren om weg te halen in CapCut. Groen eet ook de lime cijfers op, blauw niet. */
export const KEYS = { groen: ['#00FF00', 'Groen'], blauw: ['#0000FF', 'Blauw'], zwart: ['#000000', 'Zwart'] };

/** Alles wat de overlay nodig heeft rond spoortijd a..b (ms). */
export function prepare(d, a, b) {
  for (const s of d.A.segments) if (s.type !== 'still') { if (s.t0 < a && s.t1 > a) a = s.t0; if (s.t0 < b && s.t1 > b) b = s.t1; } // hele afdalingen, dan klopt de hoogtelijn
  const c = F.clip(d.A, 'dag'), x = { d, a, b, S: d.A.segments }, from = Math.max(c.a, a - 90e3), to = Math.min(c.b, b + 90e3); // nooit het stuk van en naar je bed
  if (to - from < 2000) return { ...x, path: null };
  x.path = new F.Path(d.A, from, to, cables(d.A)); x.from = from; x.to = to;
  return x;
}
const segAt = (S, t) => { let r = null; for (const s of S) if (t >= s.t0 - 1500 && t <= s.t1 + 1500) { r = s; if (t >= s.t0 && t <= s.t1) break; } return r; };
/** Cijfers op spoortijd t, of null buiten de opname. */
export function values(x, t) {
  if (!x.path || t < x.from || t > x.to) return null;
  const o = x.path.at(t), q = x.path.at(Math.round(t / 200) * 200), s = segAt(x.S, t); // getallen vijf keer per seconde, stip vloeiend
  return { ...o, v: Math.min(q.v, s?.type === 'run' ? s.top : 99), z: q.z, seg: s, gap: o.gap };
}

// ---------- kaartje ----------
const PPM = .34; // eenheden per meter: 320 breed is ruim 900 m
function miniMap(x, c, sc) {
  const p = x.path; let b = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.n; i++) b = [Math.min(b[0], p.x[i]), Math.min(b[1], p.y[i]), Math.max(b[2], p.x[i]), Math.max(b[3], p.y[i])];
  const m = 620, k = Math.min(PPM * sc, 3600 / (Math.max(b[2] - b[0], b[3] - b[1]) + 2 * m)); b = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
  const cv = Object.assign(document.createElement('canvas'), { width: Math.ceil((b[2] - b[0]) * k), height: Math.ceil((b[3] - b[1]) * k) }), g = cv.getContext('2d'), X = q => (q - b[0]) * k, Y = q => (b[3] - q) * k, w = v => v * sc;
  g.fillStyle = c.dark ? '#1D242B' : '#EEF4F9'; g.fillRect(0, 0, cv.width, cv.height); g.lineJoin = g.lineCap = 'round';
  const near = f => { const l = f.geometry.type === 'LineString' ? f.geometry.coordinates : null; if (!l) return null; const q = l.map(a => [toX(a[0]), toY(a[1])]); return q.some(a => a[0] > b[0] && a[0] < b[2] && a[1] > b[1] && a[1] < b[3]) ? q : null; };
  const go = (q, color, lw) => { g.beginPath(); q.forEach((a, i) => g[i ? 'lineTo' : 'moveTo'](X(a[0]), Y(a[1]))); g.strokeStyle = color; g.lineWidth = lw; g.stroke(); };
  for (const f of D.lifts) { const q = near(f); if (q) go(q, c.dark ? '#AEBBC7' : '#5E6B77', w(3)); }
  const runs = D.runs.map(f => [f, near(f)]).filter(a => a[1]); for (const [, q] of runs) go(q, c.dark ? '#0A0D10' : '#FFFFFF', w(15)); for (const [f, q] of runs) go(q, c[f.properties.c === 'zwart' && c.dark ? 'ink' : f.properties.c] || c.route, w(8));
  const l = []; for (let i = 0; i < p.n; i++) l.push([p.x[i], p.y[i]]); go(l, '#FFFFFF', w(19)); go(l, '#0A0A0A', w(14)); go(l, c.accent, w(8));
  return { cv, X, Y, k };
}
function map(p, x, v, l, t, s, round) {
  const { g } = p, sc = g.getTransform().a, key = sc.toFixed(3) + p.c.accent + p.c.dark, m = x.mk === key ? x.mini : (x.mk = key, x.mini = miniMap(x, p.c, sc));
  g.save(); g.beginPath(); if (round) g.arc(l + s / 2, t + s / 2, s / 2, 0, 7); else g.rect(l, t, s, s); g.clip();
  const w = s * m.k / (PPM), px = m.X(v.x), py = m.Y(v.y); g.fillStyle = p.c.dark ? '#1D242B' : '#EEF4F9'; g.fillRect(l, t, s, s);
  g.drawImage(m.cv, px - w / 2, py - w / 2, w, w, l, t, s, s); g.restore();
  B.dot(g, l + s / 2, t + s / 2, 20, p.c.accent);
}
const osm = (p, x, y, w) => { const { g } = p, s = '© OpenStreetMap', q = p.width(s, 21, { weight: 500 }) + 16; g.fillStyle = p.c.paper; g.fillRect(x + (w - q) / 2, y, q, 32); p.text(s, x + (w - q) / 2 + 8, y + 23, 21, { weight: 500, track: 0 }); };

// ---------- tekenen ----------
/**
 * Overlay op tijd t. w, h: beeldpunten. o: { style, show: { v, z, map, name, prof }, corner, size, mark, name }.
 * Maten zijn in eenheden met de korte zijde op 1080. In staand beeld blijft alles vrij van de knoppen van Reels en TikTok.
 */
export function overlay(g, w, h, x, t, o, c) {
  const v = values(x, t), u = Math.min(w, h) / 1080, W = w / u, H = h / u, tall = H > 1500 && W < 1200, z = tall ? B.zone(H) : { t: 48, b: H - 48, l: 48, r: W - 48, rb: W - 48 };
  if (!v) return null;
  const k = SCALE[o.size] || 1, S = o.show, P = new B.Pen(g, W, H, c), low = o.corner[1] === 'b', left = o.corner[0] === 'l', R = low ? z.rb : z.r;
  g.save(); g.setTransform(u, 0, 0, u, 0, 0);
  // elk blok tekent zichzelf op (0,0) en krijgt hier zijn plek; hoek en maat zijn gekozen
  const put = (bx, by, fn) => { g.save(); g.translate(bx, by); g.scale(k, k); fn(); g.restore(); };
  const st = o.style, num1 = S.v || S.z, nw = st === 'meter' ? (S.v ? 330 : 270) : st === 'strak' ? 400 : 372, nh = st === 'meter' ? (S.v ? 330 : 92) : st === 'strak' ? (S.v ? 178 : 0) + (S.z ? 66 : 0) : (S.v ? 164 : 22) + (S.z ? 74 : 0), ms = 300, mh = ms + 32, ph = 104, gap = 22;
  const wide = R - z.l, bar = S.prof ? ph * k + gap : 0, side = !tall && S.prof && wide - (num1 ? nw * k + gap : 0) - (S.map ? ms * k + gap : 0) > 420; // liggend beeld: hoogtelijn tussen cijfers en kaartje
  const edge = low ? z.b - (side ? 0 : bar) : z.t + (side ? 0 : bar), Y = q => (low ? edge - q * k : edge);
  if (num1) put(left ? z.l : R - nw * k, Y(nh), () => numbers(P, v, S, st, nw, nh, left, x));
  if (S.map) put(left ? R - ms * k : z.l, Y(mh), () => { if (st !== 'meter') { const e = st === 'blok' ? 6 : 3; g.fillStyle = st === 'blok' ? c.ink : '#0A0A0A'; g.fillRect(-e, -e, ms + 2 * e, ms + 2 * e); } else { g.fillStyle = 'rgba(10,10,10,.75)'; g.beginPath(); g.arc(ms / 2, ms / 2, ms / 2 + 8, 0, 7); g.fill(); } map(P, x, v, 0, 0, ms, st === 'meter'); osm(P, 0, ms, ms); });
  if (S.prof) { const a = side ? z.l + (left ? (num1 ? nw * k + gap : 0) : S.map ? ms * k + gap : 0) : z.l, b = side ? R - (left ? (S.map ? ms * k + gap : 0) : num1 ? nw * k + gap : 0) : R; put(a, low ? z.b - ph * k : z.t, () => profile(P, x, v, t, (b - a) / k, ph, st)); }
  if (S.name && v.seg && v.seg.type !== 'still') { const f = low ? z.t : z.b - 84 * k; put(z.l, f, () => named(P, v.seg, (z.r - z.l) / k - (o.mark ? 190 : 0), st)); }
  if (o.mark) put(z.r - 160 * k, low ? z.t + 20 * k : z.b - 64 * k, () => { P.credit(0, 160, 0, { map: false }); });
  g.restore();
  return v;
}
const HALO = { halo: 11, track: .005 }; // zwarte rand: op sneeuw is wit alleen niet te lezen
function numbers(p, v, S, st, w, h, left, x) {
  const { g, c } = p, sp = v.gap ? '–' : kmh(v.v), al = num(v.z) + ' m';
  if (st === 'blok') {
    p.box(0, 0, w, h, { sh: 10 });
    if (S.v) { g.fillStyle = c.accent; g.fillRect(6, 6, w - 12, 152); p.text(sp, 24, 132, 150, { color: c.on, track: -.04 }); p.text('km/u', w - 24, 132, 42, { color: c.on, align: 'right' }); if (S.z) { g.fillStyle = c.ink; g.fillRect(0, 158, w, 6); } }
    if (S.z) { p.text(al, 24, h - 24, 50); p.text('hoogte', w - 24, h - 26, 30, { weight: 500, color: c.muted, align: 'right', track: 0 }); }
    return;
  }
  const W = '#FFFFFF';
  if (st === 'strak') {
    const X = left ? 0 : w, A = left ? 'left' : 'right';
    if (S.v) { const u = p.width('km/u', 48); if (left) { const q = p.text(sp, -6, 150, 200, { color: W, ...HALO, track: -.03, halo: 18 }); p.text('km/u', q + 10, 150, 48, { color: W, ...HALO }); } else { p.text('km/u', w, 150, 48, { color: W, align: 'right', ...HALO }); p.text(sp, w - u - 14, 150, 200, { color: W, align: 'right', ...HALO, track: -.03, halo: 18 }); } }
    if (S.z) p.text(al, X, h - 14, 56, { color: W, align: A, ...HALO });
    return;
  }
  if (!S.v) { g.fillStyle = 'rgba(10,10,10,.75)'; g.fillRect(0, 0, w, h); p.text(al, w / 2, 64, 56, { color: W, align: 'center' }); return; }
  // ronde meter: boog in de kleuren van Mijn route
  const r = w / 2, a0 = Math.PI * .75, sweep = Math.PI * 1.5, max = Math.max(80, Math.ceil(((v.seg?.type === 'run' ? v.seg.top : x.d.A.stats.top) * 3.6 + 5) / 20) * 20), f = Math.min(1, v.gap ? 0 : v.v * 3.6 / max), n = c.ramp.length;
  g.fillStyle = 'rgba(10,10,10,.75)'; g.beginPath(); g.arc(r, r, r, 0, 7); g.fill(); g.lineCap = 'butt';
  g.lineWidth = 26; g.strokeStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.arc(r, r, r - 26, a0, a0 + sweep); g.stroke();
  for (let i = 0; i < 60 * f; i++) { const q = i / 60, col = c.ramp[Math.min(n - 1, Math.floor(q * max / 20))]; g.strokeStyle = col; g.beginPath(); g.arc(r, r, r - 26, a0 + sweep * q - .004, a0 + sweep * Math.min(f, (i + 1) / 60) + .004); g.stroke(); }
  const e = a0 + sweep * f; g.strokeStyle = W; g.lineWidth = 8; g.beginPath(); g.moveTo(r + Math.cos(e) * (r - 46), r + Math.sin(e) * (r - 46)); g.lineTo(r + Math.cos(e) * (r - 6), r + Math.sin(e) * (r - 6)); g.stroke();
  p.text(sp, r, r + 34, 134, { color: W, align: 'center', track: -.04 }); p.text('km/u', r, r + 78, 34, { color: W, align: 'center' });
  if (S.z) p.text(al, r, h - 26, 42, { color: W, align: 'center' });
}
function profile(p, x, v, t, w, h, st) {
  const { g, c } = p, s = v.seg && v.seg.type !== 'still' ? v.seg : null, a = Math.max(x.from, s ? s.t0 : x.a), b = Math.min(x.to, s ? s.t1 : x.b), key = a + '|' + b;
  if (x.pk !== key) { const n = 200, z = []; for (let i = 0; i <= n; i++) z.push(x.path.at(a + (b - a) * i / n).z); x.pk = key; const lo = Math.min(...z), hi = Math.max(...z); x.pf = q => { const i = Math.max(0, Math.min(n - 1e-6, q * n)), j = Math.floor(i); return .1 + .72 * (z[j] + (z[j + 1] - z[j]) * (i - j) - lo) / Math.max(30, hi - lo); }; }
  const k = Math.max(0, Math.min(1, (t - a) / (b - a || 1))), blok = st === 'blok', m = blok ? 20 : st === 'meter' ? 20 : 0, y = blok ? 10 : 4, q = w - 2 * m, hh = h - 2 * y;
  if (blok) p.box(0, 0, w, h, { sh: 0 }); else if (st === 'meter') { g.fillStyle = 'rgba(10,10,10,.75)'; g.fillRect(0, 0, w, h); }
  const line = blok ? c.ink : '#FFFFFF';
  if (st === 'strak') p.curve(x.pf, m, y, q, hh, { line: '#0A0A0A', lw: 15, base: false });
  p.curve(x.pf, m, y, q, hh, { fill: blok ? c.soft : 'rgba(255,255,255,.2)' }); p.curve(x.pf, m, y, q, hh, { fill: c.accent, to: Math.max(.002, k) }); p.curve(x.pf, m, y, q, hh, { line, lw: 5, base: false });
  B.dot(g, m + k * q, y + hh - x.pf(k) * hh, 16, c.accent);
}
function named(p, s, max, st) {
  const n = B.title(s).toUpperCase(), h = 84, sh = 58, k = Math.max(sh * 1.12, s.main?.r ? p.width(s.main.r, sh * .62) + sh * .5 : 0), sz = 46, w = Math.min(max, k + p.width(n, sz, { track: -.015 }) + 58);
  if (st === 'blok') p.box(0, 0, w, h, { sh: 10 }); else if (st === 'meter') { p.g.fillStyle = 'rgba(10,10,10,.75)'; p.g.fillRect(0, 0, w, h); }
  const l = st === 'strak' ? 0 : 16; p.shield(s, l, 13, sh);
  p.text(n, l + k + 18, 58, sz, { max: w - l - k - 32, ...(st === 'blok' ? {} : { color: '#FFFFFF' }), ...(st === 'strak' ? HALO : {}) });
}

// ---------- bron ----------
/** Bestand openen: foto of video, met maat, duur en alles waar een tijd in kan zitten. */
export async function source(file, extra = {}) {
  const f = { file, name: extra.name || file.name || '', taken: extra.taken || null, modified: file.lastModified > 9e11 && Math.abs(Date.now() - file.lastModified) > 60e3 ? file.lastModified : extra.modified || null };
  if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name)) {
    const { fromExif } = await import('./delen-tijd.js'), bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { ...f, photo: bmp, w: bmp.width, h: bmp.height, dur: 0, exif: await fromExif(file).catch(() => null), close: () => bmp.close() };
  }
  let info = null, bad = ''; try { info = await read(file); } catch (e) { bad = e.message; }
  let pl = null; try { pl = await player(file); } catch (e) { bad ||= e.message; }
  if (!pl && !info?.video) throw new Error('niet te lezen');
  const T = info?.video, turn = T && T.rot % 180 === 90;
  return { ...f, info, bad, pl, w: pl?.w || (turn ? T.h : T.w), h: pl?.h || (turn ? T.w : T.h), dur: T ? T.until : pl.dur, made: info?.made || null, fps: T ? Math.min(240, T.n / Math.max(.1, T.until)) : 30, sound: info?.audio?.codec === 'mp4a', close: () => pl?.close() };
}
/** Uitvoermaat: korte zijde hooguit 1080, even getallen. */
export function outSize(w, h) { const k = Math.min(1, 1080 / Math.min(w, h), 1920 / Math.max(w, h)); return [Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2]; }
function paint(g, src, rot, w, h) {
  if (!rot) return g.drawImage(src, 0, 0, w, h);
  const t = rot % 180 === 90; g.save(); g.translate(w / 2, h / 2); g.rotate(rot * Math.PI / 180); g.drawImage(src, -(t ? h : w) / 2, -(t ? w : h) / 2, t ? h : w, t ? w : h); g.restore();
}
/** Voorbeeld of foto: bron met overlay op spoortijd t. */
export async function single(src, x, t, o, w, h, at = 0) {
  await B.fonts(); const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d');
  if (src?.photo) g.drawImage(src.photo, 0, 0, w, h); else if (src?.pl) g.drawImage(await src.pl.to(at), 0, 0, w, h);
  const seen = overlay(g, w, h, x, t, o, look(o)); return { cv, seen };
}
/** Brandt de overlay in een clip. a, b: stuk van de clip in s; t0: spoortijd (ms) bij het begin van de clip. */
export async function burn(src, x, t0, a, b, o, { step = () => {}, stop = () => false } = {}) {
  await B.fonts();
  const [w0, h0] = outSize(src.w, src.h), fps = Math.min(30, Math.round(src.fps) || 30), p = await pick(near(w0, h0), fps); if (!p.K) throw Object.assign(new Error('geen encoder'), { log: p.log });
  const { w, h } = p, cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d', { alpha: false }), c = look(o), e = await encoder(p); let n = 0, last = -1, way = '';
  try {
    way = await frames(src.file, src.info, a, b, fps, async (f, t, rot) => {
      await gate(stop); paint(g, f, rot, w, h); overlay(g, w, h, x, t0 + t * 1000, o, c);
      last = Math.max(last + 1, Math.round((t - a) * 1e6)); await e.add(cv, last); step(Math.min(1, (t - a) / (b - a)) * .97, n++ % 6 === 0 && cv);
    }, stop);
    if (stop()) throw new Stop(); if (!n) throw new Error('geen beelden');
    const audio = src.sound ? cut(src.file, src.info.audio, a, b) : null;
    return { blob: await e.film(Math.max((b - a) * 1e6, last + 1e6 / fps), audio), w, h, secs: b - a, kind: p.kind, way, sound: !!audio };
  } finally { e.close(); }
}
/** Overlay als video op een effen kleur, van spoortijd a tot b (ms), op ware snelheid. */
export async function loose(x, a, b, o, { step = () => {}, stop = () => false } = {}) {
  await B.fonts(); const FPS = 30, p = await pick(SIZES[o.format], FPS); if (!p.K) throw Object.assign(new Error('geen encoder'), { log: p.log });
  const { w, h } = p, cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d', { alpha: false }), c = look(o), e = await encoder(p), n = Math.round((b - a) / 1000 * FPS);
  try {
    for (let i = 0; i < n; i++) { if (i % 4 === 0) await gate(stop); g.fillStyle = KEYS[o.key][0]; g.fillRect(0, 0, w, h); overlay(g, w, h, x, a + i * 1000 / FPS, o, c); await e.add(cv, Math.round(i * 1e6 / FPS)); step((i + 1) / n * .97, i % 10 === 0 && cv); if (i % 8 === 0) await new Promise(r => setTimeout(r)); }
    return { blob: await e.film(n * 1e6 / FPS), w, h, secs: n / FPS, kind: p.kind };
  } finally { e.close(); }
}
