// Wanneer is deze clip of foto gemaakt? Er is geen veld dat altijd klopt, dus we verzamelen alles en kiezen wat in je spoor past.

const local = (y, m, d, h, i, s) => { const t = new Date(+y, m - 1, +d, +h, +i, +s); return t.getMonth() === m - 1 && +h < 24 && +i < 60 && +s < 61 ? t.getTime() : null; };
/** Tijden in een bestandsnaam: VID_20261225_101530_00_012.mp4, 2026-12-25 10.15.30.jpg, PXL_20261225_091530123.mp4 (die is UTC). */
export function fromName(name) {
  const out = [];
  for (const m of String(name || '').matchAll(/(?<!\d)(20\d\d)[-_.]?([01]\d)[-_.]?([0-3]\d)[-_ T.]{1,3}([0-2]\d)[-_.:hu]?([0-5]\d)[-_.:m]?([0-5]\d)/g)) {
    const [, y, mo, d, h, i, s] = m, t = /^PXL_/.test(name) ? Date.UTC(+y, mo - 1, +d, +h, +i, +s) : local(y, +mo, d, h, i, s);
    if (t) out.push(t);
  }
  return out;
}
/** Opnametijd uit een JPEG (EXIF DateTimeOriginal, zonder tijdzone dus gelezen als plaatselijke tijd), of null. */
export async function fromExif(blob) {
  const b = new Uint8Array(await blob.slice(0, 256e3).arrayBuffer()), v = new DataView(b.buffer); if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
  for (let o = 2; o + 4 < b.length && b[o] === 0xFF; o += 2 + v.getUint16(o + 2)) {
    if (b[o + 1] !== 0xE1 || String.fromCharCode(...b.subarray(o + 4, o + 8)) !== 'Exif') continue;
    const T = o + 10, le = b[T] === 0x49, u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le), find = (dir, tag) => { try { for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12; } catch { /* kapot */ } return 0; };
    try {
      const sub = find(T + u32(T + 4), 0x8769), e = sub && find(T + u32(sub + 8), 0x9003) || find(T + u32(T + 4), 0x132); if (!e) return null;
      const m = String.fromCharCode(...b.subarray(T + u32(e + 8), T + u32(e + 8) + 19)).match(/(\d+):(\d+):(\d+) (\d+):(\d+):(\d+)/); return m ? local(m[1], +m[2], ...m.slice(3)) : null;
    } catch { return null; }
  }
  return null;
}
const SLACK = 90e3; // zoveel mag een clip voor het begin of na het eind van een opname vallen
/**
 * f: { name, dur (s, 0 bij een foto), made (mp4-kop), exif, taken (galerij van Android), modified }. days: [{ id, a, b }].
 * Geeft { t (begin van de clip), why, day } met een passende dag, of { t: null } als er niets past. seen: alles wat we vonden.
 */
export function guess(f, days, first = null) {
  const c = [], D = (f.dur || 0) * 1000, add = (t, why) => { if (t > 1.4e12 && t < 4e12) c.push({ t, why }); }; // onzin zoals 1970 of 2017 valt af
  const zone = t => new Date(t).getTimezoneOffset() * 60e3;
  if (f.exif) add(f.exif, 'uit de foto');
  for (const t of fromName(f.name)) add(t, 'uit de bestandsnaam');
  if (f.made) { add(f.made, 'uit de video'); add(f.made + zone(f.made), 'uit de video'); if (D) add(f.made - D, 'eindtijd uit de video'); } // sommige camera's zetten er plaatselijke tijd in, andere het einde
  if (f.taken) add(f.taken, 'uit de galerij');
  if (f.modified) { if (D) add(f.modified - D, 'uit de bestandstijd'); else add(f.modified, 'uit de bestandstijd'); }
  const order = days.slice().sort((a, b) => (b.id === first) - (a.id === first));
  for (const x of c) for (const d of order) if (x.t >= d.a - SLACK - D && x.t <= d.b + SLACK) return { ...x, day: d.id, seen: c };
  return { t: null, why: '', day: null, seen: c };
}
