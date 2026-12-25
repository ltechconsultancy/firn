// MP4 lezen en schrijven, zonder bibliotheek. Lezen: gewone mp4 of mov van een camera (één moov, geen losse fragmenten).
// Schrijven: H.264-beeld en eventueel het geluid van de bron, bit voor bit overgenomen. Er gaat geen plek, toestel of
// opnametijd in het bestand: geen udta, geen meta, en de tijdvelden staan op nul.

const EPOCH = 2082844800; // mp4 telt vanaf 1904
const str = (b, o, n = 4) => String.fromCharCode(...b.subarray(o, o + n));
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const bytes = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());

// ---------- lezen ----------
function* boxes(b, from = 0, to = b.length) {
  const v = view(b);
  for (let o = from; o + 8 <= to;) {
    let n = v.getUint32(o), h = 8; if (n === 1) { n = Number(v.getBigUint64(o + 8)); h = 16; } else if (n === 0) n = to - o;
    if (n < h || o + n > to) return;
    yield { type: str(b, o + 4), a: o + h, b: o + n, o }; o += n;
  }
}
const kid = (b, p, ...path) => { let q = p; for (const t of path) { let f = null; for (const x of boxes(b, q.a, q.b)) if (x.type === t) { f = x; break; } if (!f) return null; q = f; } return q; };
export class Mp4Error extends Error {}

/** Leest de inhoudsopgave. Geeft { dur (s), made (ms of null), video, audio }; een spoor heeft alle beeldjes met plek, maat en tijd. */
export async function read(blob) {
  let moov = null, o = 0, frag = false;
  while (o + 8 <= blob.size) {
    const h = await bytes(blob, o, o + 16), v = view(h); let n = v.getUint32(0); const t = str(h, 4);
    if (n === 1) n = Number(v.getBigUint64(8)); else if (n === 0) n = blob.size - o;
    if (o === 0 && !['ftyp', 'wide', 'moov', 'mdat', 'free', 'skip'].includes(t) || n < 8) throw new Mp4Error('geen mp4');
    if (t === 'moov') { if (n > 64e6) throw new Mp4Error('te groot'); moov = await bytes(blob, o, o + n); }
    if (t === 'moof') frag = true;
    o += n;
  }
  if (!moov) throw new Mp4Error('geen inhoudsopgave');
  if (frag) throw new Mp4Error('in fragmenten');
  const root = [...boxes(moov)][0], v = view(moov), mv = kid(moov, root, 'mvhd'), long = moov[mv.a] === 1;
  const made = long ? Number(v.getBigUint64(mv.a + 4)) : v.getUint32(mv.a + 4), ts = v.getUint32(mv.a + (long ? 20 : 12)), len = long ? Number(v.getBigUint64(mv.a + 24)) : v.getUint32(mv.a + 16);
  const out = { dur: len / ts, made: made > EPOCH + 1e9 ? (made - EPOCH) * 1000 : null, video: null, audio: null };
  for (const t of boxes(moov, root.a, root.b)) {
    if (t.type !== 'trak') continue;
    const h = kid(moov, t, 'mdia', 'hdlr'), kind = h && str(moov, h.a + 8), slot = { vide: 'video', soun: 'audio' }[kind];
    if (slot && !out[slot]) { const q = track(moov, t, ts); if (q?.n) out[slot] = q; }
  }
  return out;
}
function track(b, t, movieTs) {
  const v = view(b), md = kid(b, t, 'mdia', 'mdhd'), l = b[md.a] === 1, ts = v.getUint32(md.a + (l ? 20 : 12)), S = kid(b, t, 'mdia', 'minf', 'stbl'); if (!S) return null;
  const box = n => kid(b, S, n), u = o => v.getUint32(o), sd = box('stsd'), e = [...boxes(b, sd.a + 8, sd.b)][0]; if (!e) return null;
  const T = { ts, codec: e.type, entry: b.slice(e.o, e.b), n: 0, rot: 0, shift: 0 };
  const tk = kid(b, t, 'tkhd'), m = tk.a + (b[tk.a] === 1 ? 52 : 40); T.rot = (Math.round(Math.atan2(v.getInt32(m + 4), v.getInt32(m)) * 180 / Math.PI) + 360) % 360;
  if (e.b - e.a >= 78) { T.w = v.getUint16(e.a + 24); T.h = v.getUint16(e.a + 26); } // alleen zinvol bij beeld
  for (const n of ['avcC', 'hvcC', 'av1C']) for (const x of boxes(b, e.a + 78, e.b)) if (x.type === n) { T.desc = b.slice(x.a, x.b); T.string = codecString(e.type, T.desc); }
  const z = box('stsz') , c = box('stsc'), co = box('stco'), c64 = box('co64'), tt = box('stts'), ct = box('ctts'), ss = box('stss'); if (!z || !c || !tt || !(co || c64)) return null;
  const n = T.n = u(z.a + 8), fix = u(z.a + 4), F = () => new Float64Array(n);
  T.size = F(); T.off = F(); T.dts = F(); T.pts = F(); T.key = new Uint8Array(n).fill(ss ? 0 : 1);
  for (let i = 0; i < n; i++) T.size[i] = fix || u(z.a + 12 + i * 4);
  const cb = co || c64, chunks = u(cb.a + 4), runs = u(c.a + 4);
  for (let r = 0, i = 0; r < runs; r++) {
    const a = u(c.a + 8 + r * 12), per = u(c.a + 12 + r * 12), to = r + 1 < runs ? u(c.a + 20 + r * 12) : chunks + 1;
    for (let k = a; k < to; k++) { let o = co ? u(co.a + 8 + (k - 1) * 4) : Number(v.getBigUint64(c64.a + 8 + (k - 1) * 8)); for (let j = 0; j < per && i < n; j++, i++) { T.off[i] = o; o += T.size[i]; } }
  }
  for (let r = 0, i = 0, d = 0, R = u(tt.a + 4); r < R; r++) for (let k = u(tt.a + 8 + r * 8), w = u(tt.a + 12 + r * 8); k-- && i < n; i++) { T.dts[i] = d; d += w; T.end = d; }
  T.pts.set(T.dts);
  if (ct) for (let r = 0, i = 0, R = u(ct.a + 4); r < R; r++) for (let k = u(ct.a + 8 + r * 8), w = v.getInt32(ct.a + 12 + r * 8); k-- && i < n; i++) T.pts[i] += w;
  if (ss) for (let r = 0, R = u(ss.a + 4); r < R; r++) T.key[u(ss.a + 8 + r * 4) - 1] = 1;
  const el = kid(b, t, 'edts', 'elst'); // begin overslaan (B-beelden, aanloop van het geluid) of juist later beginnen
  if (el) { const x = b[el.a] === 1; let o = el.a + 8; for (let r = u(el.a + 4); r--; o += x ? 20 : 12) { const d = x ? Number(v.getBigUint64(o)) : u(o), s = x ? Number(v.getBigInt64(o + 8)) : v.getInt32(o + 4); if (s < 0) T.shift -= d / movieTs; else { T.shift += s / ts; break; } } }
  T.at = i => T.pts[i] / ts - T.shift; // s vanaf het begin van de film
  let hi = 0; for (let i = 0; i < n; i++) hi = Math.max(hi, T.pts[i]);
  T.until = (hi + T.end - T.dts[n - 1]) / ts - T.shift; // het laatst getoonde beeld, niet het laatst opgeslagen
  return T;
}
const hex = n => n.toString(16).toUpperCase();
export function codecString(type, d) {
  if (type.startsWith('avc')) return `${type}.${[1, 2, 3].map(i => d[i].toString(16).padStart(2, '0')).join('')}`;
  if (type.startsWith('hvc') || type.startsWith('hev')) {
    let c = view(d).getUint32(2), r = 0; for (let i = 0; i < 32; i++) { r = (r << 1 | c & 1) >>> 0; c >>>= 1; }
    let s = [...d.subarray(6, 12)]; while (s.length && !s[s.length - 1]) s.pop();
    return [type, ['', 'A', 'B', 'C'][d[1] >> 6] + (d[1] & 31), hex(r), (d[1] & 32 ? 'H' : 'L') + d[12], ...s.map(hex)].join('.');
  }
  return type;
}
/** Leest beeldjes achter elkaar uit het bestand in happen van een paar MB. */
export function reader(blob, T) {
  let a = 0, buf = new Uint8Array(0);
  return async i => {
    const o = T.off[i], n = T.size[i];
    if (o < a || o + n > a + buf.length) { a = o; buf = await bytes(blob, o, Math.min(blob.size, o + Math.max(n, 4e6))); }
    return buf.subarray(o - a, o - a + n);
  };
}

// ---------- H.264 ----------
/** Maat uit de SPS: wat de encoder echt gemaakt heeft, na het bijsnijden. */
export function spsSize(sps) {
  const b = []; for (let i = 1; i < sps.length; i++) if (!(i > 2 && sps[i] === 3 && !sps[i - 1] && !sps[i - 2])) b.push(sps[i]);
  let p = 0; const bit = () => b[p >> 3] >> (7 - (p++ & 7)) & 1, u = n => { let r = 0; while (n--) r = r * 2 + bit(); return r; }, ue = () => { let z = 0; while (!bit() && z < 32) z++; return 2 ** z - 1 + u(z); }, se = () => { const k = ue(); return k & 1 ? (k + 1) / 2 : -k / 2; };
  const prof = u(8); u(16); ue(); let chroma = 1;
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(prof)) { chroma = ue(); if (chroma === 3) bit(); ue(); ue(); bit(); if (bit()) for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) if (bit()) { let last = 8, next = 8; for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + se() + 256) % 256; last = next || last; } } }
  ue(); const poc = ue(); if (poc === 0) ue(); else if (poc === 1) { bit(); se(); se(); for (let n = ue(); n--;) se(); }
  ue(); bit(); const w = (ue() + 1) * 16, hm = ue() + 1, fr = bit(); if (!fr) bit(); bit();
  let l = 0, r = 0, t = 0, d = 0; if (bit()) { l = ue(); r = ue(); t = ue(); d = ue(); }
  const cx = chroma === 1 || chroma === 2 ? 2 : 1, cy = (chroma === 1 ? 2 : 1) * (2 - fr);
  return [w - (l + r) * cx, hm * 16 * (2 - fr) - (t + d) * cy];
}
export const descSize = d => spsSize(d.subarray(8, 8 + (d[6] << 8 | d[7])));
/** Knipt een stroom met startcodes (zo komt hij uit MediaCodec) in losse stukken. */
export function nals(b) {
  const at = []; for (let i = 0; i + 2 < b.length; i++) if (!b[i] && !b[i + 1] && b[i + 2] === 1) { at.push(i); i += 2; }
  return at.map((o, k) => { let e = k + 1 < at.length ? at[k + 1] : b.length; while (k + 1 < at.length && !b[e - 1] && e > o + 3) e--; return b.subarray(o + 3, e); });
}
export function avcC(sps, pps) { return Uint8Array.from([1, sps[1], sps[2], sps[3], 255, 225, sps.length >> 8, sps.length & 255, ...sps, 1, pps.length >> 8, pps.length & 255, ...pps]); }
/** Van startcodes naar lengtes, zonder SPS en PPS (die staan in de kop). */
export function lengths(list) {
  const l = list.filter(n => ![7, 8, 9].includes(n[0] & 31)), o = new Uint8Array(l.reduce((a, n) => a + n.length + 4, 0)), v = view(o); let p = 0;
  for (const n of l) { v.setUint32(p, n.length); o.set(n, p + 4); p += n.length + 4; } return o;
}

// ---------- schrijven ----------
const cat = l => { const o = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of l) { o.set(x, p); p += x.length; } return o; };
const u32 = (...a) => { const o = new Uint8Array(a.length * 4), v = view(o); a.forEach((x, i) => v.setUint32(i * 4, x >>> 0)); return o; }, u16 = (...a) => Uint8Array.from(a.flatMap(x => [x >> 8 & 255, x & 255])), asc = s => Uint8Array.from(s, c => c.charCodeAt(0));
const box = (t, ...p) => { const b = cat(p); return cat([u32(b.length + 8), asc(t), b]); }, full = (t, ver, flags, ...p) => box(t, u32(ver * 2 ** 24 + flags), ...p);
const runs = a => { const o = []; for (const x of a) { if (o.length && o[o.length - 1][1] === x) o[o.length - 1][0]++; else o.push([1, x]); } return o; };
const UNIT = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000], MTS = 1000;

/**
 * video: { w, h, desc, color, samples: [{ data: Uint8Array of Blob, size, t (µs), key }] } in de volgorde van de encoder; end: einde in µs.
 * audio: { entry, ts, sizes, durs, data: Blob, skip: tikken die aan het begin weg moeten, lead: s stilte vooraf } of null.
 */
export function write(video, end, audio) {
  const TS = 90000, S = video.samples, tick = S.map(s => Math.round(s.t * TS / 1e6)), order = [...tick].sort((a, b) => a - b), off = tick.map((t, i) => t - order[i]), last = Math.max(order[order.length - 1] + 1, Math.round(end * TS / 1e6));
  const tracks = [{ ts: TS, sizes: S.map(s => s.size), durs: order.map((t, i) => (i + 1 < order.length ? order[i + 1] : last) - t), len: last, video: true }];
  if (audio?.sizes.length) tracks.push({ ts: audio.ts, sizes: audio.sizes, durs: audio.durs, len: audio.durs.reduce((a, b) => a + b, 0) });
  // stukken van een halve seconde, beeld en geluid om en om
  for (const t of tracks) { t.chunks = []; let c = null, d = 0; t.sizes.forEach((n, i) => { if (!c || d - c.d >= t.ts / 2) t.chunks.push(c = { d, i, n: 0, size: 0, at: d / t.ts }); c.n++; c.size += n; d += t.durs[i]; }); }
  const all = tracks.flatMap((t, k) => t.chunks.map(c => ({ c, k }))).sort((a, b) => a.c.at - b.c.at || a.k - b.k);
  const dur = Math.round(Math.max(last / TS) * MTS);
  const stbl = (t, k) => {
    const sc = runs(t.chunks.map(c => c.n)); let first = 1; const map = sc.map(([n, per]) => { const r = [first, per, 1]; first += n; return r; });
    return box('stbl', full('stsd', 0, 0, u32(1), t.video ? sample(video) : audio.entry), full('stts', 0, 0, u32(runs(t.durs).length, ...runs(t.durs).flat())),
      ...(t.video && off.some(x => x) ? [full('ctts', 1, 0, u32(runs(off).length, ...runs(off).flat()))] : []),
      ...(t.video ? [full('stss', 0, 0, u32(S.filter(s => s.key).length, ...S.flatMap((s, i) => (s.key ? [i + 1] : []))))] : []),
      full('stsc', 0, 0, u32(map.length, ...map.flat())), full('stsz', 0, 0, u32(0, t.sizes.length, ...t.sizes)), full('stco', 0, 0, u32(t.chunks.length, ...t.chunks.map(c => c.off || 0))));
  };
  const trak = (t, k) => {
    const len = Math.min(dur, Math.round((t.len - (t.video ? 0 : audio.skip)) / t.ts * MTS));
    return box('trak', full('tkhd', 0, 3, u32(0, 0, k + 1, 0, len, 0, 0), u16(0, t.video ? 0 : 1, t.video ? 0 : 0x100, 0), u32(...UNIT), u32(t.video ? video.w * 65536 : 0, t.video ? video.h * 65536 : 0)),
      box('edts', full('elst', 0, 0, !t.video && audio.lead > .02 ? u32(2, Math.round(audio.lead * MTS), -1, 0x10000, len, audio.skip, 0x10000) : u32(1, len, t.video ? 0 : audio.skip, 0x10000))),
      box('mdia', full('mdhd', 0, 0, u32(0, 0, t.ts, t.len), u16(0x55C4, 0)), full('hdlr', 0, 0, u32(0), asc(t.video ? 'vide' : 'soun'), u32(0, 0, 0), asc('\0')),
        box('minf', t.video ? full('vmhd', 0, 1, u16(0, 0, 0, 0)) : full('smhd', 0, 0, u16(0, 0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl(t, k))));
  };
  const moov = () => box('moov', full('mvhd', 0, 0, u32(0, 0, MTS, dur, 0x10000), u16(0x100, 0), u32(0, 0), u32(...UNIT), u32(0, 0, 0, 0, 0, 0), u32(tracks.length + 1)), ...tracks.map(trak));
  const ftyp = box('ftyp', asc('isom'), u32(512), asc('isomiso2avc1mp41')); let o = ftyp.length + moov().length + 8, total = 8; // inhoudsopgave vooraan: dan speelt hij meteen
  for (const { c } of all) { c.off = o; o += c.size; total += c.size; }
  if (o > 4e9) throw new Error('te groot');
  const parts = [ftyp, moov(), u32(total), asc('mdat')]; let p = 0; for (const c of tracks[1]?.chunks || []) { c.p = p; p += c.size; }
  for (const { c, k } of all) { if (k) parts.push(audio.data.slice(c.p, c.p + c.size)); else for (let i = c.i; i < c.i + c.n; i++) parts.push(S[i].data); }
  return new Blob(parts, { type: 'video/mp4' });
}
const PRIM = { bt709: 1, bt470bg: 5, smpte170m: 6 }, TRC = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }, MAT = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };
function sample({ w, h, desc, color }) {
  const c = color || {}, colr = box('colr', asc('nclx'), u16(PRIM[c.primaries] || 1, TRC[c.transfer] || 1, MAT[c.matrix] ?? 1), Uint8Array.of(c.fullRange ? 128 : 0));
  return box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xFFFF), box('avcC', desc), colr, box('pasp', u32(1, 1)));
}
/** Geluid van a tot b (s) uit de bron, ongewijzigd. Hele geluidsblokjes; wat er te veel voor zit slaat de speler over. */
export function cut(blob, T, a, b) {
  if (!T || !T.n) return null; let i = 0; while (i < T.n - 1 && T.at(i + 1) <= a) i++; let e = i; while (e < T.n && T.at(e) < b) e++;
  if (e <= i || T.at(i) >= b) return null;
  const sizes = [], durs = [], parts = [];
  for (let k = i; k < e; k++) { sizes.push(T.size[k]); durs.push((k + 1 < T.n ? T.dts[k + 1] : T.end) - T.dts[k]); const o = T.off[k], l = parts[parts.length - 1]; if (l && l[1] === o) l[1] = o + T.size[k]; else parts.push([o, o + T.size[k]]); }
  return { entry: T.entry, ts: T.ts, sizes, durs, skip: Math.max(0, Math.round((a - T.at(i)) * T.ts)), lead: Math.max(0, T.at(i) - a), data: new Blob(parts.map(([x, y]) => blob.slice(x, y))) };
}
