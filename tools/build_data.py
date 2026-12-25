#!/usr/bin/env python3
"""Bouwt web/data uit ruwe OpenSkiMap- en OSM-bestanden.
Gebruik: build_data.py <map met runs/lifts.geojson en osm.json> <web/data>"""
import json, sys, re, unicodedata, math, urllib.request, collections
src, out = sys.argv[1], sys.argv[2]
UA = {'User-Agent': 'Firn/0.1 (prive skikaart, niet-commercieel)'}
W, S, E, N = 11.60, 47.02, 12.20, 47.42
AREAS = {  # OpenSkiMap-naam -> (id, LiftRadar-id)
    'Hintertuxer Gletscher': ('hintertux', 'hintertux'),
    'Mayrhofen Hippach': ('mayrhofen', 'mayrhofen'),
    'Zillertal Arena': ('arena', 'zillertal-arena'),
    'Gerlosstein / Hainzenberg': ('arena', 'zillertal-arena'),
    'Hochzillertal-Hochfügen': ('hochzillertal', 'hochzillertal-hochfuegen'),
    'Spieljoch - Fügen': ('spieljoch', 'spieljochbahn-fuegen'),
}


def feats(f):
    for l in open(f'{src}/{f}.geojson', encoding='utf8'):
        l = l.strip().strip(',')
        if '"type":"Feature"' in l and 'FeatureCollection' not in l[:40]:
            yield json.loads(l)


def first(c):
    while not isinstance(c[0], (int, float)):
        c = c[0]
    return c


def rnd(c, n=5):
    if isinstance(c[0], (int, float)):
        return [round(c[0], n), round(c[1], n)] + ([round(c[2])] if len(c) > 2 else [])
    return [rnd(x, n) for x in c]


def dist(a, b):
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * 111320


def length(c):
    return sum(dist(c[i], c[i + 1]) for i in range(len(c) - 1))


def area(p):
    for s in p['skiAreas']:
        a = AREAS.get((s['properties'] or {}).get('name'))
        if a:
            return a


def clean(q):
    return {k: v for k, v in q.items() if v not in (None, '', False)}


def write(name, fs):
    json.dump({'type': 'FeatureCollection', 'features': fs}, open(f'{out}/{name}.geojson', 'w'),
              ensure_ascii=False, separators=(',', ':'))
    print(name, len(fs))


runs, lifts = [], []
for f in feats('runs'):
    c = first(f['geometry']['coordinates'])
    if not (W < c[0] < E and S < c[1] < N):
        continue
    p = f['properties']
    if p['status'] != 'operating' or not {'downhill', 'snow_park', 'connection'} & set(p['uses']):
        continue
    a = area(p)
    if not a:
        continue
    g = f['geometry']
    q = {'id': p['id'][:10], 'n': p['name'], 'r': p['ref'], 'd': p['difficulty'] or 'other', 'a': a[0],
         'g': p['grooming'], 'lit': bool(p['lit'])}
    if g['type'] == 'LineString':
        co = g['coordinates']
        q['len'] = round(length(co))
        z = [x[2] for x in co if len(x) > 2] or (p.get('elevationProfile') or {}).get('heights')
        if z:
            q['top'], q['bot'] = round(max(z)), round(min(z))
    runs.append({'type': 'Feature', 'properties': clean(q),
                 'geometry': {'type': g['type'], 'coordinates': rnd(g['coordinates'])}})
for f in feats('lifts'):
    g = f['geometry']
    c = first(g['coordinates'])
    if not (W < c[0] < E and S < c[1] < N):
        continue
    p = f['properties']
    a = area(p)
    if p['status'] != 'operating' or not a:
        continue
    co = g['coordinates'] if g['type'] == 'LineString' else max(g['coordinates'], key=length)
    z = [x[2] for x in co if len(x) > 2]
    q = {'id': p['id'][:10], 'n': p['name'], 't': p['liftType'], 'a': a[0], 'len': round(length(co)),
         'cap': p['capacity'], 'occ': p['occupancy'], 'dur': p['duration']}
    if z:
        q['bot'], q['top'] = round(min(z)), round(max(z))
    lifts.append({'type': 'Feature', 'properties': clean(q), 'geometry': {'type': 'LineString', 'coordinates': rnd(co)}})


# --- LiftRadar-id's koppelen op naam, nummer en maten van de kaart ---
def norm(s):
    s = unicodedata.normalize('NFKD', (s or '').lower().replace('ß', 'ss'))
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r'\b(\d+ ?er|\d+|eub|ksb|sb|sl|dsb|dsl|esl|gondelbahn|schlepplift|sesselbahn|sessellift|bahn|lift|nr)\b', ' ', s)
    return re.sub(r'(bahn|lift|express|xpress|jet)$', '', re.sub(r'[^a-z0-9]', '', s))


def num(s):
    m = re.match(r'\s*(\d+[a-z]?)\b', s or '')
    return (m.group(1) if m else '').lower()


def get(u):
    return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30))


link = {'lifts': {}, 'slopes': {}}
for lr, aid in sorted({(a[1], a[0]) for a in AREAS.values()}):
    u = get(f'https://liftradar.eu/json/at/{lr}.json')['details']
    d = get(u if u.startswith('http') else 'https://liftradar.eu/' + u.lstrip('/'))
    for kind, pool in (('lifts', lifts), ('slopes', runs)):
        own = [f['properties'] for f in pool if f['properties']['a'] == aid]
        cand = []
        for x in d[kind] or []:
            for p in own:
                sc = 0
                a_, b_ = norm(x['name']), norm(p.get('n'))
                if a_ and b_:
                    sc += 5 if a_ == b_ else 3 if min(len(a_), len(b_)) > 3 and (a_ in b_ or b_ in a_) else 0
                # nummer staat in OSM soms in ref, soms als naam ("54"); bij LiftRadar in ref of voorin de naam
                mine = {str(p.get('r', '')).lower().strip(), num(p.get('n'))} - {''}
                theirs = {(x['ref'] or '').lower().strip(), num(x['name'])} - {''}
                if kind == 'slopes' and mine and theirs and not mine & theirs:
                    continue  # nummers spreken elkaar tegen: nooit koppelen
                if kind == 'slopes' and mine & theirs:
                    sc += 4
                # LiftRadar meet op dezelfde kaart: begin- en eindhoogte zijn dan (vrijwel) gelijk
                if p.get('top') and x.get('map_top_m') and x.get('map_bottom_m'):
                    if abs(x['map_top_m'] - p['top']) <= 2 and abs(x['map_bottom_m'] - p['bot']) <= 2:
                        sc += 5
                if sc >= 4:
                    cand.append((sc, x['id'], p['id']))
        cand.sort(reverse=True)
        used, got = set(), {}
        for sc, xi, pi in cand:  # lift: 1 op 1; een piste kan uit meer kaartstukken bestaan
            if pi in used or (kind == 'lifts' and xi in got):
                continue
            got.setdefault(xi, []).append(pi)
            used.add(pi)
        link[kind].update({f'{lr}/{k}': v for k, v in got.items()})
        miss = [x['name'] for x in d[kind] or [] if x['id'] not in got]
        print(f'  koppeling {lr} {kind}: {len(got)}/{len(d[kind] or [])}', miss[:12])
json.dump(link, open(f'{out}/link.json', 'w'), separators=(',', ':'))
write('runs', runs)
write('lifts', lifts)


# --- Ondergrond uit OSM ---
def simp(c, tol):
    if len(c) < 3:
        return c
    keep, st, k = [0, len(c) - 1], [(0, len(c) - 1)], math.cos(math.radians(47.2))
    while st:
        i, j = st.pop()
        ax, ay = c[i][0] * k, c[i][1]
        bx, by = c[j][0] * k - ax, c[j][1] - ay
        L, m, mi = bx * bx + by * by, 0, 0
        for n in range(i + 1, j):
            px, py = c[n][0] * k - ax, c[n][1] - ay
            t = max(0, min(1, (px * bx + py * by) / L)) if L else 0
            q = math.hypot(px - t * bx, py - t * by) * 111320
            if q > m:
                m, mi = q, n
        if m > tol:
            keep.append(mi)
            st += [(i, mi), (mi, j)]
    return [c[i] for i in sorted(keep)]


def ll(g):
    return [[p['lon'], p['lat']] for p in g if p]


def rings(ways):
    ws, res = [w[:] for w in ways if len(w) > 1], []
    while ws:
        r = ws.pop()
        while r[0] != r[-1]:
            for i, w in enumerate(ws):
                if w[0] == r[-1]:
                    r += w[1:]
                    ws.pop(i)
                    break
                if w[-1] == r[-1]:
                    r += w[::-1][1:]
                    ws.pop(i)
                    break
            else:
                break
        if r[0] == r[-1] and len(r) > 3:
            res.append(r)
    return res


def inside(pt, r):
    x, y, c = pt[0], pt[1], False
    for i in range(len(r) - 1):
        (x1, y1), (x2, y2) = r[i], r[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def ft(props, t, c):
    return {'type': 'Feature', 'properties': props, 'geometry': {'type': t, 'coordinates': rnd(c)}}


base, pts = collections.defaultdict(list), []
MAJOR = ('motorway', 'trunk', 'primary', 'secondary')
ROADS = MAJOR + ('tertiary', 'unclassified', 'residential')
for e in json.load(open(f'{src}/osm.json'))['elements']:
    t = e.get('tags', {})
    nm = t.get('name')
    cls = ('glacier' if t.get('natural') == 'glacier'
           else 'wood' if t.get('landuse') == 'forest' or t.get('natural') == 'wood'
           else 'water' if t.get('natural') == 'water'
           else 'town' if t.get('landuse') == 'residential' else None)
    if cls:
        if e['type'] == 'way':
            polys = [[ll(e['geometry'])]]
        else:
            mem = [m for m in e.get('members', []) if m.get('geometry')]
            polys = [[r] for r in rings([ll(m['geometry']) for m in mem if m.get('role') != 'inner'])]
            for h in rings([ll(m['geometry']) for m in mem if m.get('role') == 'inner']):
                for po in polys:
                    if inside(h[0], po[0]):
                        po.append(h)
                        break
        for po in polys:
            po = [simp(r, 9) for r in po]
            if len(po[0]) < 4 or length(po[0]) < (250 if cls == 'wood' else 120):
                continue
            base[cls].append(ft({}, 'Polygon', [po[0]] + [r for r in po[1:] if len(r) > 3 and length(r) > 200]))
    elif e['type'] == 'way' and (t.get('highway') in ROADS or t.get('railway') or t.get('waterway')):
        k = 'river' if t.get('waterway') else 'rail' if t.get('railway') else 'road'
        w = 1 if t.get('highway') in MAJOR or t.get('waterway') == 'river' else 2 if t.get('highway') == 'tertiary' else 3
        base[k].append(ft({'k': w}, 'LineString', simp(ll(e['geometry']), 5)))
    if e['type'] == 'node':
        c = [e['lon'], e['lat']]
    elif e.get('bounds'):
        b = e['bounds']
        c = [(b['minlon'] + b['maxlon']) / 2, (b['minlat'] + b['maxlat']) / 2]
    else:
        continue
    k, q = None, {}
    if t.get('place'):
        k, q['s'] = 'place', {'town': 1, 'village': 2}.get(t['place'], 3)
    elif t.get('natural') == 'peak':
        k = 'peak'
    elif t.get('tourism') == 'alpine_hut' or t.get('amenity') in ('restaurant', 'cafe', 'bar'):
        k = 'food'
    elif t.get('amenity') == 'toilets':
        k = 'wc'
    elif t.get('emergency') or t.get('amenity') == 'first_aid':
        k = 'sos'
    if not k or (k not in ('wc', 'sos') and not nm):
        continue
    if k == 'peak':
        try:
            q['e'] = round(float(re.sub(r'[^\d.]', '', t.get('ele', ''))))
        except ValueError:
            continue
    pts.append((k, nm, c, q))
net = [p for f in runs + lifts for p in ([first(f['geometry']['coordinates'])] if f['geometry']['type'] != 'LineString'
                                         else f['geometry']['coordinates'][::3])]
grid = {(round(p[0] * 300), round(p[1] * 400)) for p in net}


def near(c):  # horeca, wc en hulp alleen dicht bij een piste of lift
    x, y = round(c[0] * 300), round(c[1] * 400)
    return any((x + i, y + j) in grid for i in (-1, 0, 1) for j in (-1, 0, 1))


for k in list(base):
    write(f'base_{k}', base[k])
write('poi', [ft({'k': k, **({'n': nm} if nm else {}), **q}, 'Point', c)
              for k, nm, c, q in pts if k in ('place', 'peak') or near(c)])
