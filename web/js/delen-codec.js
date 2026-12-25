// Beeld naar H.264 en camerabeeld terug naar losse plaatjes. Eerst WebCodecs in de WebView zelf, en als dat niet goed gaat
// de encoder van Android (FirnDeel, Codec.java). Of iets werkt zegt alleen een echte proef: isConfigSupported zegt soms ja
// terwijl de chip een andere maat maakt of kleuren verschuift.
import { write, descSize, spsSize, nals, avcC, lengths, reader } from './delen-mp4.js';

const nap = ms => new Promise(r => setTimeout(r, ms));
const J = async f => { try { return JSON.parse(await f()); } catch { return null; } };
const shell = () => window.FirnDeel;
/** Uitvoermaten per formaat. Sommige chips kunnen alleen maten die door 16 deelbaar zijn; de tweede en derde zijn dat. */
export const SIZES = { '9:16': [[1080, 1920], [1008, 1792], [720, 1280]], '4:5': [[1080, 1350], [1024, 1280], [768, 960]], '1:1': [[1080, 1080], [1072, 1072], [720, 720]], '16:9': [[1920, 1080], [1792, 1008], [1280, 720]] };
export const near = (w, h) => [[w, h], ...[1, .75].map(k => [Math.round(w * k / 16) * 16, Math.round(h * k / 16) * 16])].filter(([a, b], i, l) => l.findIndex(x => x[0] === a && x[1] === b) === i);
const rateOf = (w, h, fps) => Math.round(w * h * fps * .2); // 1080x1920 op 30: 12,4 Mbit/s, ruim genoeg voor sneeuw en geel op zwart

// ---------- encoders ----------
class Web {
  static kind = 'webview';
  static ok = () => 'VideoEncoder' in window && 'VideoFrame' in window;
  constructor(o) { Object.assign(this, o); this.out = []; }
  async open() {
    const { w, h, fps } = this, big = w * h * fps > 1920 * 1088 * 31; let err;
    for (const codec of big ? ['avc1.64002A', 'avc1.4D002A', 'avc1.42E02A'] : ['avc1.640028', 'avc1.4D0028', 'avc1.42E028']) {
      const cfg = { codec, width: w, height: h, bitrate: this.rate || rateOf(w, h, fps), framerate: fps, latencyMode: 'quality', avc: { format: 'avc' } };
      try { if (!(await VideoEncoder.isConfigSupported(cfg)).supported) continue; } catch (e) { err = e; continue; }
      this.enc = new VideoEncoder({ output: (c, m) => this.take(c, m), error: e => { this.err = e; } });
      try { this.enc.configure(cfg); return this; } catch (e) { err = e; }
    }
    throw err || new Error('geen H.264');
  }
  take(c, m) {
    const d = new Uint8Array(c.byteLength); c.copyTo(d);
    if (m?.decoderConfig?.description) { const x = m.decoderConfig.description; this.desc ||= new Uint8Array(x.buffer ? x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) : x.slice(0)); this.color ||= m.decoderConfig.colorSpace; }
    this.out.push({ data: d, size: d.length, t: c.timestamp, key: c.type === 'key' });
  }
  async add(cv, t, key) {
    if (this.err) throw this.err;
    const f = new VideoFrame(cv, { timestamp: t, alpha: 'discard' });
    try { this.enc.encode(f, { keyFrame: key }); } finally { f.close(); }
    for (let t0 = performance.now(), n = this.out.length; this.enc.encodeQueueSize > 3 && !this.err; await nap(2)) if (this.out.length > n) { n = this.out.length; t0 = performance.now(); } else if (performance.now() - t0 > 60000) throw new Error('encoder staat stil');
  }
  async end() { let done = 0; await Promise.race([this.enc.flush().then(() => { done = 1; }), nap(90000)]); if (this.err || !done) throw this.err || new Error('encoder staat stil'); this.close(); return this.out; }
  close() { if (this.enc && this.enc.state !== 'closed') this.enc.close(); }
}
const b64 = async blob => { const r = new FileReader(); await new Promise((y, n) => { r.onload = y; r.onerror = n; r.readAsDataURL(blob); }); return r.result.slice(r.result.indexOf(',') + 1); };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/** De videochip via Android. Elk beeld gaat als JPEG over de brug: trager, maar niet afhankelijk van de WebView. */
class Shell {
  static kind = 'android';
  static ok = () => !!shell()?.encOpen;
  constructor(o) { Object.assign(this, o); this.out = []; }
  async open() { const r = await J(() => shell().encOpen(this.w, this.h, this.fps, this.rate || rateOf(this.w, this.h, this.fps))); if (!r?.ok) throw new Error(r?.reason || 'geen encoder'); this.on = true; return this; }
  take(r) {
    if (!r?.ok) throw new Error(r?.reason || 'encoder gestopt');
    for (const c of r.out || []) {
      const l = nals(un64(c.data)), sps = l.find(n => (n[0] & 31) === 7), pps = l.find(n => (n[0] & 31) === 8);
      if (sps && pps && !this.desc) this.desc = avcC(sps, pps);
      const d = lengths(l); if (d.length) this.out.push({ data: d, size: d.length, t: c.t, key: l.some(n => (n[0] & 31) === 5) });
    }
    this.color = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };
  }
  async add(cv, t, key) { const s = await b64(await new Promise(r => cv.toBlob(r, 'image/jpeg', .94))); this.take(await J(() => shell().encFrame(s, t, !!key))); await nap(0); }
  async end() { const r = await J(() => shell().encEnd()); this.on = false; this.take(r); return this.out; }
  close() { if (this.on) { this.on = false; J(() => shell().encEnd()); } }
}

// ---------- proef ----------
const QUAD = ['#CAFC03', '#0B6BD3', '#DB1F26', '#9B5CFF'];
/** Maakt vier beelden met een kleur in elke hoek en kijkt of ze er zo weer uitkomen. */
async function trial(K, w, h, fps) { // een vastgelopen chip mag de proef niet ophouden
  return Promise.race([attempt(K, w, h, fps), nap(25000).then(() => 'geen antwoord')]);
}
async function attempt(K, w, h, fps) {
  const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d'), e = new K({ w, h, fps });
  try {
    await e.open();
    for (let i = 0; i < 4; i++) { QUAD.forEach((c, k) => { g.fillStyle = c; g.fillRect((k & 1) * w / 2, (k >> 1) * h / 2, w / 2, h / 2); }); g.fillStyle = '#0A0A0A'; g.fillRect(w / 2 - 60 + i * 20, h / 2 - 60, 120, 120); await e.add(cv, Math.round(i * 1e6 / fps), i === 0); }
    const out = await e.end();
    if (out.length !== 4 || !e.desc || !out[0].key) return `${out.length} van 4 beelden`;
    const [a, b] = descSize(e.desc); if (a !== w || b !== h) return `maakt ${a} x ${b}`;
    if ('VideoDecoder' in window) {
      const pic = await first({ string: `avc1.${[...e.desc.subarray(1, 4)].map(x => x.toString(16).padStart(2, '0')).join('')}`, desc: e.desc, w, h, color: e.color }, out);
      if (pic) { // alleen als terugkijken lukt; anders telt de maat uit de stroom zelf
        g.drawImage(pic, 0, 0, w, h); pic.close();
        for (const [k, c] of QUAD.entries()) { const x = (k & 1) ? w - 12 : 12, y = (k >> 1) ? h - 12 : 12, p = g.getImageData(x, y, 1, 1).data, q = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); if (Math.max(...q.map((v, i) => Math.abs(v - p[i]))) > 60) return `verkeerde kleur in hoek ${k + 1}`; }
      }
    }
    return '';
  } catch (x) { return String(x?.message || x).slice(0, 90); } finally { e.close(); }
}
async function first(T, out) {
  let pic = null, bad = false; const d = new VideoDecoder({ output: f => { if (pic) f.close(); else pic = f; }, error: () => { bad = true; } });
  try { d.configure({ codec: T.string, codedWidth: T.w, codedHeight: T.h, description: T.desc }); for (const s of out) d.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: s.t, data: s.data })); await Promise.race([d.flush(), nap(5000)]); } catch { bad = true; }
  if (d.state !== 'closed') d.close(); if (bad) { pic?.close(); return null; } return pic;
}
const found = new Map(), banned = new Set();
/** Deze encoder haalde de proef maar liep onderweg vast: vanaf nu overslaan. Geeft terug of er nog een andere is. */
export function ban(kind) { banned.add(kind); found.clear(); return [Web, Shell].some(K => K.ok() && !banned.has(K.kind)); }
/** Beste encoder voor een lijst maten, na een echte proef. Geeft { K, kind, w, h, fps, log } of { K: null, log }. */
export function pick(sizes, fps = 30) {
  const key = sizes.join() + fps;
  if (!found.has(key)) found.set(key, (async () => {
    const log = [];
    for (const [w, h] of sizes) for (const K of [Web, Shell]) { if (banned.has(K.kind)) { log.push(`${K.kind}: liep vast`); continue; } if (!K.ok()) { if (w === sizes[0][0]) log.push(`${K.kind}: niet aanwezig`); continue; } const why = await trial(K, w, h, fps); log.push(`${K.kind} ${w}x${h}: ${why || 'goed'}`); if (!why) return { K, kind: K.kind, w, h, fps, log }; }
    found.delete(key); return { K: null, log };
  })());
  return found.get(key);
}
/** Opent de gekozen encoder. film(): alles afmaken en er een mp4 van maken. */
export async function encoder(p, rate) {
  const e = await new p.K({ ...p, rate }).open(); let n = 0, from = 0;
  const pack = () => { // lange video's: elke 8 MB uit het geheugen van de pagina, de browser mag dat op schijf zetten
    let q = 0; for (let i = from; i < e.out.length; i++) q += e.out[i].size; if (q < 8e6) return;
    const l = e.out.slice(from), b = new Blob(l.map(s => s.data)); let o = 0; for (const s of l) { s.data = b.slice(o, o + s.size); o += s.size; } from = e.out.length;
  };
  const tag = x => Object.assign(x instanceof Error ? x : new Error(String(x)), { encoder: p.kind });
  return {
    async add(cv, t) { try { await e.add(cv, t, n++ % (p.fps * 2) === 0); } catch (x) { throw tag(x); } if (n % 60 === 0) pack(); }, close: () => e.close(),
    async film(end, audio = null) { let s; try { s = await e.end(); if (s.length < n * .98) throw new Error('beelden kwijt'); } catch (x) { throw tag(x); } return write({ w: p.w, h: p.h, desc: e.desc, color: e.color, samples: s }, end, audio); },
  };
}

// ---------- camerabeeld ----------
/** Beelden van een clip op volgorde, van a tot b (s). one(bron, tijd in s, gedraaid) tekent er een. fps: niet meer dan dit per seconde. */
export async function frames(blob, info, a, b, fps, one, stop) {
  const T = info?.video;
  if (T?.string && 'VideoDecoder' in window) {
    const r = await decode(blob, T, a, b, fps, one, stop); if (r !== false) return 'webcodecs';
  }
  await seekAll(blob, a, b, Math.min(fps, 30), one, stop); return 'video';
}
async function decode(blob, T, a, b, fps, one, stop) {
  const cfg = { codec: T.string, codedWidth: T.w, codedHeight: T.h, description: T.desc };
  try { if (!(await VideoDecoder.isConfigSupported(cfg)).supported) return false; } catch { return false; }
  let k = 0; for (let i = 0; i < T.n; i++) if (T.key[i] && T.at(i) <= a + 1e-3) k = i;
  let e = k; for (let i = k; i < T.n; i++) if (T.at(i) < b) e = i;
  const q = []; let err = null, drawn = 0, next = -1, fed = k, done = false, gone = null;
  const d = new VideoDecoder({ output: f => q.push(f), error: x => { err = x; } }), get = reader(blob, T);
  try {
    d.configure(cfg);
    for (let t0 = performance.now(); ;) {
      if (stop()) return null;
      if (err) { if (drawn) throw err; return false; } // nog niets gemaakt: dan de andere weg proberen
      if (q.length) {
        const f = q.shift(); t0 = performance.now();
        try { const t = f.timestamp / 1e6; if (t >= a - 1e-3 && t < b) { const slot = Math.floor((t - a) * fps + .02); if (slot > next) { next = slot; await one(f, t, T.rot); drawn++; } } } finally { f.close(); } // meteen teruggeven, de chip heeft er maar een paar
        continue;
      }
      if (fed <= e && d.decodeQueueSize < 6) { d.decode(new EncodedVideoChunk({ type: T.key[fed] ? 'key' : 'delta', timestamp: Math.round(T.at(fed) * 1e6), data: await get(fed) })); fed++; if (d.decodeQueueSize < 6) continue; }
      else if (fed > e && !gone) { gone = d.flush().then(() => { done = true; }, x => { err ||= x; }); }
      if (done && !q.length) return drawn > 0 || (b - a) * 1 < .05 ? true : false;
      if (performance.now() - t0 > 12000) { if (drawn) throw new Error('decoder staat stil'); return false; }
      await nap(1);
    }
  } finally { q.forEach(f => f.close()); if (d.state !== 'closed') d.close(); }
}
/** Een <video> die op een tijd stilstaat. Ook voor het voorbeeld tijdens het schuiven. */
export async function player(blob) {
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' }), url = v.src = URL.createObjectURL(blob);
  const on = (n, ms) => new Promise((y, x) => { const t = setTimeout(() => x(new Error('video laadt niet')), ms); v.addEventListener(n, () => { clearTimeout(t); y(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); x(new Error('video niet te lezen')); }, { once: true }); });
  try { if (v.readyState < 1) await on('loadedmetadata', 15000); } catch (e) { URL.revokeObjectURL(url); throw e; }
  return { v, w: v.videoWidth, h: v.videoHeight, dur: v.duration, async to(t) { const x = Math.max(0, Math.min(v.duration - .01, t)); if (Math.abs(v.currentTime - x) < .0005 && v.readyState >= 2) return v; const p = on('seeked', 8000); v.currentTime = x; await p; return v; }, close() { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); } };
}
async function seekAll(blob, a, b, fps, one, stop) {
  const p = await player(blob);
  try { for (let i = 0; a + i / fps < Math.min(b, p.dur); i++) { if (stop()) return; const t = a + i / fps; await one(await p.to(t + .001), t, 0); } } finally { p.close(); }
}
export { spsSize };
