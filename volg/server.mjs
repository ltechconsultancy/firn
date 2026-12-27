// Firn, de server. Eén adres voor alles:
//   /            de website, alleen met toegang        /in, /beheer   uitnodiging openen, mensen uitnodigen
//   /groep/api   plekken van de groep, met toegang     /volg/         losse volglink, zonder toegang
// Plekken zijn versleuteld en hier niet te lezen: de sleutel staat achter # in de link. Geen afhankelijkheden, Node 22 of nieuwer. Uitleg: README.md.
import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import * as fs from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const S = 1000, MIN = 60 * S, DAY = 24 * 60 * MIN, COOKIE = '__Host-firn', STAY = 180 * DAY;
export const LIMIT = {
  life: 7 * DAY,        // langer kan niet
  sessions: 500, people: 12,
  body: 96 * 1024,      // één verzoek
  block: 6000,          // tekens per versleuteld blok
  blocks: 24,           // spoorstukken per verzoek
  index: 3000,          // spoorstukken per persoon
  store: 6e6,           // tekens per sessie
  watch: 25 * S,        // zo lang telt een kijker na zijn laatste vraag
  members: 200, devices: 5, // uitgenodigde mensen, toestellen per persoon
  wide: 30,             // meer toestellen dan dit kan niet, ook niet op een link voor een groepje
};
// tempo: [hoeveel ineens, hoeveel per seconde erbij]
const RATE = { make: [12, 12 / 3600], miss: [40, 0.5], ip: [240, 12], send: [40, 1], read: [120, 20], join: [20, 0.05], beheer: [20, 0.2], in: [15, 0.05] };

const ID = /^[A-Za-z0-9_-]{22}$/, PERSON = /^[A-Za-z0-9_-]{11}$/, SECRET = /^[A-Za-z0-9_-]{32,64}$/, BLOCK = /^[A-Za-z0-9_-]{38,}$/;
const sha = s => createHash('sha256').update(s).digest();
const cookie = (p, v) => `${COOKIE}=${p}.${v}; Path=/; Max-Age=${STAY / S}; HttpOnly; Secure; SameSite=Lax`;
const random = n => randomBytes(n).toString('base64url'), same = (hex, text) => timingSafeEqual(Buffer.from(hex, 'hex'), sha(text));
const file = id => sha('firn-volg ' + id).toString('hex') + '.json'; // de bestandsnaam verraadt het id niet

/** Alle sessies, in het geheugen en op schijf. now() is los te zetten voor de tests. */
export class Store {
  constructor(dir, { now = Date.now, limit = {} } = {}) {
    this.dir = dir; this.now = now; this.limit = { ...LIMIT, ...limit };
    this.all = new Map(); this.dirty = new Set();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.access = this.read('toegang.json') || { gid: random(16), members: [] }; // wie er in mag: namen, en links en toestellen alleen als hash
    this.group = Object.assign(this.read('groep.json') || { rev: 0, size: 0, people: [] }, { id: this.access.gid, eyes: new Map() });
    if (!fs.existsSync(join(dir, 'toegang.json'))) this.write('toegang.json', this.access); // het id van de groep moet blijven
    for (const p of [...this.group.people]) if (!this.device(p.p)) this.leave(p);
    for (const f of fs.readdirSync(dir)) {
      const p = join(dir, f);
      if (!/^[0-9a-f]{64}\.json(\.nieuw)?$/.test(f)) continue;
      try {
        if (f.endsWith('.nieuw')) throw 0;
        const s = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (!(s.until > this.now())) throw 0;
        s.eyes = new Map();
        this.all.set(s.id, s);
      } catch { fs.rmSync(p, { force: true }); }
    }
  }

  read(name) {
    try { return JSON.parse(fs.readFileSync(join(this.dir, name), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } // kapot: liever niet starten dan iedereen buitensluiten
  }
  write(name, o) {
    const p = join(this.dir, name);
    fs.writeFileSync(p + '.nieuw', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(p + '.nieuw', p);
  }

  /** { m: persoon, d: toestel } bij een toestel-id. Een verlopen uitnodiging telt niet meer. */
  device(id) { for (const m of this.access.members) if (!(m.until <= this.now())) for (const d of m.devices) if (d.id === id) return { m, d }; return null; }
  /** Met id en geheim van het toestel. null = geen toegang (meer). */
  auth(id, secret) {
    const x = typeof id === 'string' && typeof secret === 'string' && this.device(id);
    if (!x || !same(x.d.hash, secret)) return null;
    const t = this.now();
    if (t - x.d.seen > MIN) { x.d.seen = t; this.seen = true; }
    return x;
  }
  /** Iemand deelt niet meer met de groep: alles van dat toestel weg. */
  leave(p) {
    const g = this.group;
    for (const x of Object.values(p.t)) g.size -= x[1].length;
    g.people = g.people.filter(x => x !== p); g.rev++; this.moved = true;
  }

  get(id) {
    const s = this.all.get(id);
    if (s && s.until <= this.now()) return this.drop(s), undefined;
    return s;
  }

  drop(s) {
    this.all.delete(s.id); this.dirty.delete(s);
    fs.rmSync(join(this.dir, file(s.id)), { force: true });
    fs.rmSync(join(this.dir, file(s.id) + '.nieuw'), { force: true });
  }

  flush() {
    if (this.moved) { const { eyes, id, ...rest } = this.group; this.write('groep.json', rest); this.moved = false; }
    if (this.seen) { this.write('toegang.json', this.access); this.seen = false; }
    for (const s of this.dirty) { const { eyes, ...rest } = s; this.write(file(s.id), rest); }
    this.dirty.clear();
  }

  sweep() {
    const t = this.now(), blind = s => { for (const [v, e] of s.eyes) if (t - e.at > this.limit.watch) s.eyes.delete(v); };
    for (const p of [...this.group.people]) if (p.until <= t || p.web && t - p.at > 15 * MIN) this.leave(p); // een gesloten tabblad deelt niet meer
    blind(this.group);
    if (this.access.members.some(m => m.until <= t)) { // uitnodiging voorbij: mensen eruit, plek weg
      for (const m of this.access.members) if (m.until <= t) for (const p of this.group.people.filter(q => q.m === m.id)) this.leave(p);
      this.access.members = this.access.members.filter(m => !(m.until <= t)); this.write('toegang.json', this.access);
    }
    for (const s of [...this.all.values()]) {
      if (s.until <= t) this.drop(s);
      else blind(s);
    }
  }
}

const person = (s, b) => {
  const p = s.people.find(x => x.p === b.p);
  if (!p || typeof b.s !== 'string') return null;
  return same(p.hash, b.s) ? p : null;
};
const add = (s, b, now) => {
  const used = new Set(s.people.map(p => p.c));
  let c = 0; while (used.has(c)) c++;
  s.people.push({ p: b.p, hash: sha(b.s).toString('hex'), c, at: now, f: now, rev: ++s.rev, n: null, t: {} });
};
const eyes = (s, me, now, L) => { let n = 0; for (const e of s.eyes.values()) if (now - e.at <= L.watch && e.me !== me) n++; return n; };
const GONE = [404, { fout: 'weg' }], BAD = [400, { fout: 'verzoek' }], NO = [403, { fout: 'geheim' }], FULL = [429, { fout: 'druk' }], BIG = [413, { fout: 'groot' }], DENY = [403, { fout: 'toegang' }];

/** Wat een kijker krijgt: alleen wat nieuwer is dan 'after'. */
function view(s, b, now, L, extra) {
  if (typeof b.v === 'string' && PERSON.test(b.v) && (s.eyes.has(b.v) || s.eyes.size < 200)) s.eyes.set(b.v, { at: now, me: typeof b.p === 'string' ? b.p : '' });
  const after = Number.isSafeInteger(b.after) ? b.after : 0;
  return [200, { time: now, ...extra, rev: s.rev, eyes: eyes(s, b.p, now, L), people: s.people.map(p => {
    const o = { p: p.p, c: p.c, at: p.at, f: p.f, m: p.m };
    if (p.n && p.rev > after) o.n = p.n;
    const t = Object.entries(p.t).filter(([, x]) => x[0] > after).map(([i, x]) => [+i, x[1]]);
    if (t.length) o.t = t;
    return o;
  }) }];
}
/** Blokken van één persoon opslaan. */
function take(s, p, b, now, L, changed) {
  const t = b.t ?? [], ok = x => typeof x === 'string' && x.length <= L.block && BLOCK.test(x);
  if (b.n != null && !ok(b.n) || !Array.isArray(t)) return BAD;
  if (t.length > L.blocks || !t.every(x => Array.isArray(x) && Number.isSafeInteger(x[0]) && x[0] >= 0 && x[0] < L.index && ok(x[1]))) return BAD;
  const more = t.reduce((n, [i, x]) => n + x.length - (p.t[i]?.[1].length || 0), 0);
  if (s.size + more > L.store) return BIG;
  s.rev++; s.size += more; p.at = now;
  if (b.n) { p.n = b.n; p.rev = s.rev; }
  for (const [i, x] of t) p.t[i] = [s.rev, x];
  changed();
  return [200, { time: now, until: p.until || s.until, eyes: eyes(s, p.p, now, L), people: s.people.length }];
}

/** Wat een verzoek doet: [status, antwoord]. rate(soort, sleutel) zegt of het nog mag. */
export function handle(store, what, b, rate = () => true) {
  const now = store.now(), L = store.limit;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return BAD;
  if (what === 'make') {
    if (!ID.test(b.id) || !PERSON.test(b.p) || !SECRET.test(b.s) || !Number.isSafeInteger(b.life) || b.life < MIN) return BAD;
    const old = store.get(b.id);
    if (old) return person(old, b)?.p === old.owner ? [200, { time: now, until: old.until }] : NO; // antwoord kwijtgeraakt, nog eens gevraagd
    if (store.all.size >= L.sessions || !rate('make')) return FULL;
    const s = { id: b.id, owner: b.p, open: b.open !== false, from: now, until: now + Math.min(L.life, b.life), rev: 0, size: 0, people: [], eyes: new Map() };
    add(s, b, now);
    store.all.set(s.id, s); store.dirty.add(s);
    return [200, { time: now, until: s.until }];
  }
  const s = typeof b.id === 'string' && ID.test(b.id) ? store.get(b.id) : null;
  if (!s) return GONE; // onbekend, verlopen en gestopt: altijd hetzelfde antwoord
  if (what === 'read') {
    return rate('read', s.id) ? view(s, b, now, L, { until: s.until }) : FULL;
  }
  if (what === 'join') {
    if (!PERSON.test(b.p) || !SECRET.test(b.s)) return BAD;
    if (s.people.some(x => x.p === b.p)) return person(s, b) ? [200, { time: now, until: s.until }] : NO;
    if (!s.open) return [403, { fout: 'dicht' }];
    if (s.people.length >= L.people || !rate('join', s.id)) return FULL;
    add(s, b, now); store.dirty.add(s);
    return [200, { time: now, until: s.until }];
  }
  const p = person(s, b);
  if (!p) return NO;
  if (what === 'stop') {
    if (p.p === s.owner) store.drop(s);
    else {
      for (const x of Object.values(p.t)) s.size -= x[1].length;
      s.people = s.people.filter(x => x !== p); s.rev++;
      store.dirty.add(s); store.flush();
    }
    return [200, {}];
  }
  if (what === 'send') return rate('send', p.p) ? take(s, p, b, now, L, () => store.dirty.add(s)) : FULL;
  return BAD;
}

/** Groep: x = store.auth(...). Alleen wie zelf 'start' stuurt is te zien, zolang hij wil. */
export function group(store, what, b, x, rate = () => true) {
  const now = store.now(), L = { ...store.limit, store: store.limit.store * 3 }, g = store.group;
  if (!x) return DENY;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return BAD;
  let p = g.people.find(q => q.p === x.d.id);
  if (p && p.until <= now) { store.leave(p); p = null; }
  if (what === 'read') {
    if (!rate('read', x.d.id)) return FULL;
    for (const q of [...g.people]) if (q.until <= now) store.leave(q);
    return view(g, { ...b, p: x.d.id }, now, L, { me: x.d.id, sharing: p ? p.until : 0 });
  }
  if (what === 'start') {
    if (!Number.isSafeInteger(b.life) || b.life < MIN) return BAD;
    if (!rate('join', x.d.id)) return FULL;
    for (const q of g.people.filter(q => q.p === x.d.id || q.m === x.m.id && !x.m.max)) store.leave(q); // zelfde persoon, ander toestel: het nieuwste telt. Op een link voor een groepje is elk toestel iemand anders
    if (g.people.length >= L.members) return FULL;
    add(g, { p: x.d.id, s: '' }, now);
    p = Object.assign(g.people.at(-1), { m: x.m.id, until: Math.min(now + Math.min(L.life, b.life), x.m.until || Infinity), web: b.web === true });
    store.moved = true;
    return [200, { time: now, until: p.until }];
  }
  if (what === 'stop') { if (p) { store.leave(p); store.flush(); } return [200, {}]; }
  if (what === 'send') {
    if (!p) return GONE;
    return rate('send', p.p) ? take(g, p, b, now, L, () => { store.moved = true; }) : FULL;
  }
  return BAD;
}

/** Een uitnodiging inwisselen. Geeft id en geheim van dit toestel; bewaard wordt alleen de hash. */
export function enter(store, b, had) {
  const now = store.now(), a = store.access, m = typeof b?.t === 'string' && ID.test(b.t) && a.members.find(q => !(q.until <= now) && same(q.hash, b.t));
  if (!m) return DENY;
  if (had?.m === m) return [200, { name: m.name, id: a.gid, p: had.d.id }]; // dit toestel was al binnen
  m.devices = m.devices.filter(d => now - d.seen < STAY);
  if (m.devices.length >= (m.max || store.limit.devices)) return [409, { fout: 'toestellen' }];
  const d = { id: random(8), made: now, seen: now, app: b.app === true }, s = random(24);
  d.hash = sha(s).toString('hex');
  m.devices.push(d); store.write('toegang.json', a);
  return [200, { name: m.name, id: a.gid, p: d.id, s }];
}

/** Beheer: lijst, maak, weg. De beheerder ziet wie er binnen is, niet waar iemand is. */
export function manage(store, what, b) {
  const now = store.now(), a = store.access;
  if (what === 'lijst') return [200, { time: now, max: store.limit.devices, members: a.members.filter(m => !(m.until <= now)).map(m => ({ id: m.id, name: m.name, max: m.max || store.limit.devices, until: m.until || 0, made: m.made, devices: m.devices.length, app: m.devices.some(d => d.app), seen: Math.max(0, ...m.devices.map(d => d.seen)) })) }];
  if (what === 'maak') {
    const name = String(b.name ?? '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 24);
    if (!name) return BAD;
    if (a.members.length >= store.limit.members) return FULL;
    if (b.days != null && !(Number.isSafeInteger(b.days) && b.days > 0 && b.days <= 366) || b.max != null && !(Number.isSafeInteger(b.max) && b.max > 0 && b.max <= store.limit.wide)) return BAD;
    const t = random(16), m = { id: random(8), name, hash: sha(t).toString('hex'), made: now, devices: [], ...(b.days ? { until: now + b.days * DAY } : {}), ...(b.max && b.max !== store.limit.devices ? { max: b.max } : {}) };
    a.members.push(m); store.write('toegang.json', a);
    return [200, { id: m.id, name, t, max: m.max || store.limit.devices, until: m.until || 0 }]; // de link is alleen nu te zien
  }
  if (what === 'weg') {
    const m = a.members.find(q => q.id === b.id);
    if (m) {
      a.members = a.members.filter(q => q !== m); store.write('toegang.json', a);
      for (const p of store.group.people.filter(q => q.m === m.id)) store.leave(p);
      store.flush();
    }
    return [200, {}];
  }
  return BAD;
}

/** Emmertjes: tempo per soort en sleutel, alleen in het geheugen. */
export function buckets(now = Date.now) {
  const m = new Map();
  return Object.assign((kind, key) => {
    const [max, per] = RATE[kind], k = kind + ' ' + key, t = now(), o = m.get(k) || { n: max, t };
    o.n = Math.min(max, o.n + (t - o.t) / S * per); o.t = t;
    m.set(k, o);
    if (o.n < 1) return false;
    o.n--; return true;
  }, { sweep() { const t = now(); for (const [k, o] of m) { const [max, per] = RATE[k.split(' ')[0]]; if (o.n + (t - o.t) / S * per >= max) m.delete(k); } } });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.geojson': 'application/geo+json', '.webmanifest': 'application/manifest+json',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.pbf': 'application/x-protobuf', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.apk': 'application/vnd.android.package-archive' };
const PACK = new Set(['.html', '.js', '.mjs', '.css', '.json', '.geojson', '.webmanifest', '.svg', '.txt', '.ttf', '.wasm']); // de rest is al ingepakt
const BASE = { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Strict-Transport-Security': 'max-age=31536000' };
const SAFE = { ...BASE, 'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
// de website zelf: dezelfde regels als in de app (Assets.java). Hij haalt liftstatus en weer rechtstreeks op
const SITE = { ...BASE, 'Permissions-Policy': 'geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), screen-wake-lock=(self), camera=(), microphone=()',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; manifest-src 'self'; connect-src 'self' https://liftradar.eu https://static.avalanche.report https://api.open-meteo.com https://ensemble-api.open-meteo.com https://dataset.api.hub.geosphere.at https://mapsneu.wien.gv.at; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'" };

/** Bestand op de schijf bij een adres, of null. Nooit buiten de map, geen lijsten, geen verborgen bestanden. */
export function find(root, url) {
  if (!root) return null;
  let p;
  try { p = decodeURIComponent(url); } catch { return null; }
  if (/[\0\\]/.test(p) || p.split('/').some(x => x.startsWith('.'))) return null;
  if (p.endsWith('/')) p += 'index.html';
  try {
    const top = fs.realpathSync(root), f = fs.realpathSync(join(top, p)), st = fs.statSync(f);
    return f.startsWith(top + sep) && st.isFile() ? { f, size: st.size, at: st.mtimeMs } : null;
  } catch { return null; }
}
const packed = new Map(); // ingepakte bestanden en hun merk, tot het bestand verandert
function load(x) {
  const old = packed.get(x.f);
  if (old && old.at === x.at && old.size === x.size) return old;
  const ext = extname(x.f), o = { f: x.f, at: x.at, size: x.size, mime: MIME[ext] || 'application/octet-stream' };
  if (x.size > 8e6) o.tag = `"${x.size.toString(36)}-${Math.round(x.at).toString(36)}"`; // te groot voor het geheugen: van de schijf sturen
  else { o.raw = fs.readFileSync(x.f); o.tag = '"' + sha(o.raw).toString('base64url').slice(0, 20) + '"'; if (PACK.has(ext)) o.gz = gzipSync(o.raw, { level: 7 }); }
  packed.set(x.f, o);
  return o;
}

export function serve({ dir, root, site = '', opened = '', beheer = '', proxy = false, now = Date.now, limit } = {}) {
  const store = new Store(dir, { now, limit }), rate = buckets(now), PAGES = { '/in': 'in.html', '/beheer': 'beheer.html', '/volg': 'index.html' };
  if (beheer && !/^[0-9a-f]{64}$/.test(beheer)) throw new Error('BEHEER_HASH klopt niet: 64 tekens, 0-9 en a-f. Maak hem met node beheer.mjs');
  const server = http.createServer((q, r) => {
    const path = q.url.split('?')[0], ip = proxy && String(q.headers['x-forwarded-for'] || '').split(',').pop().trim() || q.socket.remoteAddress || '';
    const end = (code, body = '', head = {}, safe = SAFE) => { r.writeHead(code, { ...safe, 'Cache-Control': 'no-store', ...head }); r.end(q.method === 'HEAD' ? undefined : body); };
    const pass = () => { // koekje van dit toestel
      const c = String(q.headers.cookie || '').split(/;\s*/).find(x => x.startsWith(COOKIE + '=')), v = c?.slice(COOKIE.length + 1).split('.');
      return v?.length === 2 ? store.auth(v[0], v[1]) : null;
    };
    const api = /^\/(volg|groep|toegang|beheer)\/api\/([a-z]{2,8})$/.exec(path);
    if (api) {
      const [, part, what] = api, own = part === 'beheer', cors = own ? { 'Content-Type': 'application/json' } : { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Type': 'application/json' };
      if (q.method === 'OPTIONS') return end(204, '', { ...cors, ...(own ? {} : { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }) });
      const say = ([code, o], more = {}) => end(code, JSON.stringify(o), { ...cors, ...(code === 429 ? { 'Retry-After': '30' } : {}), ...more });
      if (q.method !== 'POST') return say([405, { fout: 'verzoek' }]);
      if (!rate('ip', ip)) { say(FULL); return q.destroy(); }
      if (Number(q.headers['content-length']) > LIMIT.body) { say(BIG); return q.destroy(); }
      let text = [], size = 0;
      q.on('data', d => { size += d.length; if (size > LIMIT.body) { if (!r.headersSent) say(BIG); q.destroy(); } else text.push(d); });
      q.on('error', () => {});
      q.on('end', () => {
        if (r.headersSent) return;
        let b, a, more;
        try { b = JSON.parse(Buffer.concat(text).toString('utf8')); } catch { return say(BAD); }
        const meter = (k, key) => rate(k, key ?? ip);
        // een koekje telt alleen vanaf onze eigen pagina's
        const home = !q.headers.origin || q.headers.origin.replace(/^https?:\/\//, '') === q.headers.host, mine = () => (home && !b?.s ? pass() : store.auth(b?.p, b?.s));
        try {
          if (part === 'volg') a = handle(store, what, b, meter);
          else if (part === 'groep') a = group(store, what, b, mine(), meter);
          else if (part === 'beheer') a = !beheer || !home || !rate('beheer', ip) ? FULL : typeof b?.a === 'string' && same(beheer, b.a) ? manage(store, what, b) : DENY;
          else if (what === 'in') {
            a = rate('in', ip) ? enter(store, b, home && b?.app !== true ? pass() : null) : FULL;
            if (a[0] === 200 && a[1].s && b.app !== true) { // website: het geheim gaat in een koekje waar scripts niet bij kunnen
              more = { 'Set-Cookie': cookie(a[1].p, a[1].s) };
              a = [200, { ...a[1], s: undefined }];
            }
          } else if (what === 'ik') { const x = mine(); a = x ? [200, { name: x.m.name, id: store.access.gid, p: x.d.id }] : DENY; if (x && !b.s) more = { 'Set-Cookie': cookie(x.d.id, String(q.headers.cookie).split(x.d.id + '.')[1].slice(0, 32)) }; } // weer 180 dagen
          else if (what === 'uit') { // dit toestel vergeten
            const x = mine(); if (x) { x.m.devices = x.m.devices.filter(d => d !== x.d); const p = store.group.people.find(z => z.p === x.d.id); if (p) store.leave(p); store.write('toegang.json', store.access); store.flush(); }
            a = [200, {}]; more = { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` };
          } else a = BAD;
        } catch (e) { console.error('fout in ' + part + ' ' + what + ': ' + (e?.code || e?.name)); a = [500, { fout: 'server' }]; }
        if ((a[0] === 404 || a[0] === 403) && !rate('miss', ip)) a = FULL; // raden heeft geen zin, en vaak raden al helemaal niet
        say(a, more);
      });
      return;
    }
    if (q.method !== 'GET' && q.method !== 'HEAD') return end(405);
    const give = (x, code, safe, cache) => {
      const o = load(x), head = { 'Content-Type': o.mime, ETag: o.tag, Vary: 'Accept-Encoding, Cookie', 'Cache-Control': cache };
      if (code === 200 && q.headers['if-none-match'] === o.tag) return end(304, '', head, safe);
      if (!o.raw) { r.writeHead(code, { ...safe, ...head, 'Content-Length': o.size }); if (q.method === 'HEAD') return r.end(); const f = fs.createReadStream(o.f); f.on('error', () => r.destroy()); r.on('close', () => f.destroy()); return f.pipe(r); }
      const gz = o.gz && /\bgzip\b/.test(q.headers['accept-encoding'] || '');
      end(code, gz ? o.gz : o.raw, { ...head, ...(gz ? { 'Content-Encoding': 'gzip' } : {}), 'Content-Length': (gz ? o.gz : o.raw).length }, safe);
    };
    try {
      if (path === '/gezond') return end(200, 'ok', { 'Content-Type': 'text/plain' });
      if (path === '/robots.txt') return end(200, 'User-agent: *\nDisallow: /\n', { 'Content-Type': 'text/plain' });
      if (path === '/volg') return end(308, '', { Location: '/volg/' });
      if (path === '/beheer' && !beheer) return end(404, 'Niet gevonden', { 'Content-Type': 'text/plain; charset=utf-8' });
      if (PAGES[path]) return give(find(root, '/' + PAGES[path]), 200, SAFE, 'no-cache');
      if (path.startsWith('/volg/')) {
        const f = find(root, path.slice(5));
        return f ? give(f, 200, SAFE, /^\/volg\/(kaart|vendor)\//.test(path) ? 'public, max-age=86400' : 'no-cache') : end(404, 'Niet gevonden', { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      // updates van de app: alleen onder een map met een lange naam, en zonder te zeggen dat die bestaat
      const up = opened && /^\/[A-Za-z0-9_-]{20,}\/./.test(path) && !path.endsWith('/') && find(opened, path);
      if (up) return give(up, 200, SAFE, 'no-cache');
      if (!pass()) { // geen toegang: overal hetzelfde antwoord, ook voor wat niet bestaat
        if (site && /^\/[\w-]+\.webmanifest$/.test(path)) { const f = find(site, path); if (f) return give(f, 200, SAFE, 'no-cache'); } // een browser vraagt dit zonder koekje
        return give(find(root, '/besloten.html'), 403, SAFE, 'no-store');
      }
      const f = find(site, path);
      if (!f) return end(404, 'Niet gevonden', { 'Content-Type': 'text/plain; charset=utf-8' });
      give(f, 200, SITE, /^\/v\/[0-9a-f]{12}\//.test(path) ? 'private, max-age=31536000, immutable' : 'private, no-cache');
    } catch (e) { console.error('fout bij een bestand: ' + (e?.code || e?.name)); if (!r.headersSent) end(500, 'Fout'); else r.destroy(); }
  });
  server.requestTimeout = 20 * S; server.headersTimeout = 10 * S; server.keepAliveTimeout = 30 * S; server.maxConnections = 2000;
  const write = () => { try { store.flush(); } catch (e) { console.error('schrijven mislukt: ' + e.code); } };
  const a = setInterval(write, 3 * S), z = setInterval(() => { store.sweep(); rate.sweep(); }, 20 * S);
  a.unref(); z.unref();
  return { server, store, close: () => { clearInterval(a); clearInterval(z); write(); server.closeAllConnections(); return new Promise(ok => server.close(ok)); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = fileURLToPath(new URL('.', import.meta.url)), E = process.env, port = Number(E.PORT) || 8080;
  const { server, close } = serve({ dir: E.DATA || join(here, 'data'), root: join(here, 'pub'), site: E.SITE_DIR && resolve(E.SITE_DIR), opened: E.OPEN_DIR && resolve(E.OPEN_DIR), beheer: (E.BEHEER_HASH || '').trim().toLowerCase(), proxy: E.PROXY === '1' });
  server.listen(port, () => console.log(`Firn luistert op poort ${port}. Website: ${E.SITE_DIR ? 'ja' : 'nee, SITE_DIR ontbreekt'}. Beheer: ${E.BEHEER_HASH ? 'ja' : 'nee, BEHEER_HASH ontbreekt'}. Updates: ${E.OPEN_DIR ? 'ja' : 'nee'}.`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => close().then(() => process.exit(0)));
}
