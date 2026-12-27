// Bewaart de app, de kaart en de bustijden, zodat Firn ook zonder internet opent. Gemaakt door bouw.sh; @V@ is de versie.
// Alles van één versie staat onder v/<versie>/, dus oud en nieuw lopen nooit door elkaar. Bestanden worden op hun inhoud bewaard
// (lijst.json): een nieuwe versie haalt alleen op wat echt anders is. Live gegevens en alle andere paden raakt dit bestand niet aan.
const V = '@V@', BAK = 'firn-site', HIER = new URL('./', self.location).href;
const naam = h => HIER + 'bewaard/' + h; // alleen een naam in de bewaarplaats, dit adres bestaat niet op de server
const lijsten = {};
let uit = false; // toegang ingetrokken: niets meer bewaren
const bak = () => caches.open(BAK);
const opSlot = r => r.status === 401 || r.status === 403;

/** De bestandenlijst van een versie: { pad: hash }. */
async function lijst(v) {
  if (lijsten[v]) return lijsten[v];
  const c = await bak(), n = naam('lijst-' + v); let r = await c.match(n);
  if (!r) {
    r = await fetch(`${HIER}v/${v}/lijst.json`);
    if (opSlot(r)) await dicht();
    if (!r.ok) throw new Error('geen lijst');
    const t = await r.text(); JSON.parse(t);
    r = new Response(t, { headers: { 'x-op': String(Date.now()) } }); await c.put(n, r.clone());
  }
  const l = await r.json();
  return (lijsten[v] = { ...l, pad: Object.fromEntries([...l.kern, ...l.groot, ...l.los].map(x => [x[0], x[1]])) });
}
const isBlad = (t, v) => t.includes(`data-site="${v || ''}`);

async function haal(v, p, h, req) {
  const r = await fetch(req || `${HIER}v/${v}/${p.split('/').map(encodeURIComponent).join('/')}`);
  if (opSlot(r)) await dicht(); // en nooit bewaren
  else if (r.status === 200 && h && !uit) await (await bak()).put(naam(h), r.clone()).catch(() => {}); // vol: dan maar niet
  return r;
}

/** Alles bewaren wat nodig is om zonder internet te openen. */
async function vul() {
  uit = false;
  const c = await bak(), r = await fetch(HIER, { cache: 'no-cache' }), t = r.ok ? await r.text() : '';
  if (!isBlad(t, V)) throw new Error('nog niet klaar'); // straks opnieuw, wat er al is blijft bewaard
  const l = await lijst(V), rij = [...l.kern];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let x; (x = rij.shift());) if (!await c.match(naam(x[1])) && !(await haal(V, x[0], x[1])).ok) throw new Error(x[0]);
  }));
  await c.put(naam('blad-' + V), new Response(t, { headers: { 'content-type': 'text/html; charset=utf-8', ...(r.headers.get('content-security-policy') ? { 'content-security-policy': r.headers.get('content-security-policy') } : {}) } }));
}
self.addEventListener('install', e => e.waitUntil(vul().then(() => self.skipWaiting())));
self.addEventListener('message', e => { if (e.data?.firn === 'vul') e.waitUntil(vul().catch(() => {})); if (e.data?.firn === 'slot') e.waitUntil(dicht()); });

self.addEventListener('activate', e => e.waitUntil((async () => {
  // deze versie en de vorige blijven: een pagina die nog open staat houdt zijn eigen bestanden
  const c = await bak(), alle = await c.keys(), oud = [];
  for (const q of alle) { const m = /\/bewaard\/lijst-(.+)$/.exec(q.url); if (m && m[1] !== V) oud.push([m[1], +(await c.match(q)).headers.get('x-op')]); }
  const houd = new Set([V, ...oud.sort((a, b) => b[1] - a[1]).slice(0, 1).map(x => x[0])]), h = new Set();
  for (const v of houd) { h.add(naam('lijst-' + v)); h.add(naam('blad-' + v)); for (const x of Object.values((await lijst(v)).pad)) h.add(naam(x)); }
  for (const q of alle) if (!h.has(q.url)) await c.delete(q);
  await self.clients.claim();
})()));

/** De toegang is ingetrokken: alles weg, en pagina's die nog open staan laden opnieuw. */
async function dicht() {
  uit = true;
  await caches.delete(BAK);
  for (const k of Object.keys(lijsten)) delete lijsten[k];
  await self.registration.unregister();
  for (const k of await self.clients.matchAll({ type: 'window' })) k.postMessage({ firn: 'slot' });
}

/** De pagina zelf: eerst van internet, dus een nieuwe versie is er meteen. Duurt dat te lang of is er geen internet, dan de bewaarde. */
async function blad(e) {
  const net = (async () => {
    const r = await fetch(HIER, { cache: 'no-cache' });
    if (opSlot(r)) { await dicht(); return r; }
    if (!r.ok || !isBlad(await r.clone().text())) throw new Error('ander antwoord');
    return r;
  })();
  e.waitUntil(net.catch(() => {})); // ook na het wachten nog kijken of de toegang er nog is
  const eigen = async () => (await bak()).match(naam('blad-' + V));
  const eerst = await Promise.race([net.catch(() => null), new Promise(ok => setTimeout(ok, 3000, null))]);
  return eerst || await eigen() || net.catch(() => fetch(HIER));
}
async function bestand(req, v, p) {
  const l = await lijst(v).catch(() => null), h = l?.pad[p], r = h && await (await bak()).match(naam(h));
  // opnieuw ingepakt: een bewaard antwoord onthoudt zijn oude adres, en daar zou een script dan zijn andere bestanden zoeken
  return r ? new Response(r.body, { status: 200, headers: r.headers }) : haal(v, p, h, req);
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(HIER)) return;
  const p = u.href.slice(HIER.length).split(/[?#]/)[0];
  if (e.request.mode === 'navigate' && (p === '' || p === 'index.html')) return e.respondWith(blad(e));
  const m = /^v\/([0-9a-f]{12})\/(.+)$/.exec(p);
  if (m && e.request.mode !== 'navigate' && !m[2].endsWith('lijst.json')) e.respondWith(bestand(e.request, m[1], decodeURIComponent(m[2])));
});
