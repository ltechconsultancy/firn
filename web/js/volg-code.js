// Volgen: de link, het slot en het lezen van wat de server heeft. Gebruikt door de app en door de kijkpagina (volg/pub).
// Dezelfde regels in Java: android/.../VolgCode.java. Uitleg van het protocol: volg/README.md.
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = u => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/** Alles wat na # staat: versie, id van de sessie, sleutel. Alleen https, behalve op je eigen computer. */
export function readLink(text) {
  const m = String(text).trim().match(/(https?:\/\/[^\s#]+)#1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/);
  if (!m) return null;
  let u;
  try { u = new URL(m[1]); } catch { return null; }
  if (u.username || u.password || u.search || u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) return null;
  return { server: u.origin + u.pathname.replace(/\/+$/, ''), host: u.host, id: m[2], key: m[3] };
}
/** Uitnodiging voor de groep: https://adres/in#<geheim>.<sleutel>. */
export function readInvite(text) {
  const m = String(text).trim().match(/(https?:\/\/[^\s#/]+)\/in#([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/);
  if (!m) return null;
  let u; try { u = new URL(m[1]); } catch { return null; }
  if (u.username || u.password || u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) return null;
  return { base: u.origin, host: u.host, t: m[2], key: m[3] };
}
export const makeLink = l => `${l.server}/#1.${l.id}.${l.key}`;

const imported = new Map();
const keyOf = k => { if (!imported.has(k)) imported.set(k, crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, ['encrypt', 'decrypt'])); return imported.get(k); };
/** Hoort bij deze sessie, deze persoon en deze plek: de server kan blokken niet omwisselen. what = 'n' (nu) of 't0', 't1', ... */
const bound = (id, p, what) => enc.encode(`firn1|${id}|${p}|${what}`);
export async function open(l, p, what, block) {
  const u = unb64(block);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: bound(l.id, p, what) }, await keyOf(l.key), u.subarray(12))));
}
export async function seal(l, p, what, o, iv = crypto.getRandomValues(new Uint8Array(12))) {
  const s = JSON.stringify(o), body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bound(l.id, p, what) }, await keyOf(l.key), enc.encode(pad(s))));
  const u = new Uint8Array(12 + body.length); u.set(iv); u.set(body, 12);
  return b64(u);
}
/** Aangevuld met spaties tot een veelvoud van 64: de lengte zegt dan niets over de inhoud. */
const pad = s => { const n = enc.encode(s).length; return s + ' '.repeat((64 - n % 64) % 64); };

/** Spoorstuk {t, a: [s, lat, lon, hoogte, km/u, ...]} naar punten [tijd, lat, lon, hoogte, km/u]. */
export function points(c) {
  const o = []; let la = 0, lo = 0;
  if (!c || !Array.isArray(c.a)) return o;
  for (let i = 0; i + 4 < c.a.length; i += 5) {
    la += c.a[i + 1]; lo += c.a[i + 2];
    if (Math.abs(la) <= 90e5 && Math.abs(lo) <= 180e5) o.push([c.t + c.a[i] * 1000, la / 1e5, lo / 1e5, c.a[i + 3] < -500 ? null : c.a[i + 3], c.a[i + 4] < 0 ? null : c.a[i + 4]]);
  }
  return o;
}

export const COLORS = ['#CAFC03', '#FF6FB5', '#00C8FF', '#FF9500', '#A98BFF', '#00D084', '#FFE600', '#FF5A4F', '#7FE7FF', '#C9A27A', '#FFFFFF', '#9AA7B3'];
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028-\u202e\u2066-\u2069]/g, '').slice(0, n);
const num = v => (Number.isFinite(v) ? v : null);

/** Vraagt steeds de laatste stand op en houdt bij wie waar is. me = eigen deelnemer-id, die slaan we over. */
export class Watch {
  constructor(link, { me = '', s, post } = {}) { // s = geheim van dit toestel (groep, in de app); op de website doet het koekje dat
    this.link = link; this.me = me; this.s = s; this.after = 0; this.people = new Map(); this.eyes = 0; this.until = 0; this.gone = false; this.fails = 0; this.okAt = 0;
    this.v = b64(crypto.getRandomValues(new Uint8Array(8)));
    this.post = post || ((what, body) => fetch(`${link.server}/api/${what}`, { method: 'POST', body: JSON.stringify(body), credentials: 'same-origin', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout?.(15000) }));
  }
  /** true = gelukt. Bij 'weg' wordt gone gezet: gestopt, verlopen of nooit bestaan, dat is niet te zien. */
  async poll() {
    let r, b;
    try {
      r = await this.post('read', { id: this.link.id, v: this.v, p: this.me || undefined, s: this.s, after: this.after });
      if (r.status === 404 || r.status === 403) { this.gone = true; this.code = r.status; this.people.clear(); return false; }
      if (!r.ok) throw 0;
      b = await r.json();
    } catch { this.fails++; return false; }
    const got = performance.now(), ids = new Set();
    for (const q of b.people) {
      ids.add(q.p);
      if (q.p === this.me) { if (this.mine?.f !== q.f) this.mine = { f: q.f }; Object.assign(this.mine, { at: q.at, time: b.time, got, sent: this.mine.sent || !!q.n }); continue; } // wat de server van mij heeft
      let o = this.people.get(q.p);
      if (o && o.f !== q.f) o = null; // opnieuw begonnen met delen: het oude spoor weg
      o ||= { f: q.f, p: q.p, now: null, track: new Map(), at: 0 };
      if (q.n) try {
        const n = await open(this.link, q.p, 'n', q.n);
        if (!o.now || n.s >= o.now.s) { o.now = n; o.name = clean(n.w, 24); } // nooit terug naar een oudere stand
      } catch { o.bad = true; }
      for (const [i, x] of q.t || []) try { o.track.set(i, points(await open(this.link, q.p, 't' + i, x))); o.line = null; } catch { o.bad = true; }
      Object.assign(o, { c: q.c, at: q.at, time: b.time, got });
      this.people.set(q.p, o);
    }
    for (const k of this.people.keys()) if (!ids.has(k)) this.people.delete(k);
    if (!ids.has(this.me)) this.mine = null;
    Object.assign(this, { after: b.rev, eyes: b.eyes, until: b.until, left: b.until - b.time, sharing: b.sharing ? b.sharing - b.time + Date.now() : 0, okAt: got, fails: 0 });
    return true;
  }
  list() { return [...this.people.values()].filter(o => o.now && num(o.now.la) != null && num(o.now.lo) != null).sort((a, b) => a.c - b.c); }
}
export const color = o => COLORS[o.c % COLORS.length];

/** Hoe oud is de plek echt? Gerekend met de klok van de server, dus een verkeerde klok op een telefoon maakt niet uit. */
export function age(o, at = performance.now()) {
  const n = o.now, contact = Math.max(0, (o.time - o.at + at - o.got) / 1000), place = contact + Math.max(0, (n.s - n.t) / 1000), every = Math.min(600, num(n.e) || 60);
  const lost = contact > Math.max(50, every + 45);
  return { contact, place, lost, still: n.st === 's', live: !lost && place <= 25, since: Date.now() - contact * 1000, placeAt: Date.now() - place * 1000 };
}
/** Alle punten op volgorde, in stukken: na een gat van drie minuten begint een nieuw stuk. */
export function track(o) {
  if (o.line) return o.line;
  const all = [...o.track.keys()].sort((a, b) => a - b).flatMap(i => o.track.get(i)), out = [];
  let last = null;
  for (const p of all) {
    if (last && p[0] < last[0]) continue;
    if (!last || p[0] - last[0] > 180000) out.push([]);
    out.at(-1).push(p); last = p;
  }
  return o.line = out;
}
/** Veilig te tonen: alles wat van een ander komt, is alleen tekst of een getal. */
export function shown(o) {
  const n = o.now, on = n.on && typeof n.on === 'object' ? n.on : null, d = n.d && typeof n.d === 'object' ? n.d : null;
  return { name: o.name || '?', lat: +n.la, lon: +n.lo, head: num(n.h), alt: num(n.al), speed: num(n.v), acc: num(n.ac),
    on: on && { lift: !!on.l, num: clean(on.n, 6), name: clean(on.m, 60), kind: ['blauw', 'rood', 'zwart', 'route'].includes(on.k) ? on.k : '' },
    day: d && { runs: num(d.r), lifts: num(d.l), drop: num(d.m), dist: num(d.a), top: num(d.x) } };
}
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
