#!/usr/bin/env python3
"""Bakt web/data/net.json: het netwerk voor de navigatie (web/js/route.js), uit runs.geojson, lifts.geojson en het hoogtemodel van de app.
Gebruik: python3 tools/build_net.py [web/data] [--verslag]

Regels (bewust streng, liever een gat melden dan een sprong verzinnen):
- Een piste loopt omlaag volgens het hoogtemodel. Vlakke stukken volgen de tekenrichting; tweerichting alleen als OSM dat zegt
  of als het een naamloze, vlakke verbinding is.
- Pisten raken elkaar waar hun lijnen elkaar kruisen, of waar een begin of eind vlak bij een andere piste ligt (GAP) en het terrein
  ertussen begaanbaar is (link_ok): niet omhoog glijden, niet over een steile rand.
- Een lift raakt alleen iets bij zijn stations, nooit onder de kabel.
- Wat daarna nog niet klopt met de officiele pistekaart staat in FIXES, met bron. Verder niets.
"""
import hashlib, json, math, os, sys
import numpy as np
from PIL import Image
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree
from shapely import set_precision

HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith('--')]
DATA = args[0] if args else os.path.join(HERE, '..', 'web', 'data')
SAY = '--verslag' in sys.argv

LAT0, LON0 = 47.2, 11.9  # gelijk aan web/js/geo.js
MX, MY = 111320 * math.cos(math.radians(LAT0)), 111195

GAP = 45           # m: los begin of eind van een piste naar een andere piste
GAP_NEAR = 15      # m: idem als dat eind al ergens op aansluit
GAP_SAME = 90      # m: idem binnen hetzelfde getekende pistevlak
STATION = 70       # m: piste die langs een liftstation loopt
STATION_END = 130  # m: begin of eind van een piste bij een liftstation
WALK = 150         # m: lopen tussen twee liftstations

# Tweerichting volgens OSM (oneway=no); dat veld zit niet in runs.geojson. Gelezen uit de ruwe OpenSkiMap-data van 25-12-2026.
TWOWAY = {'0e9dc5a745', '1a6c901b88', '1d48d2dd81', '1e707cf822', '3b07bf3fb0', '3ca552b969', '412d375569', '91dd72c96e', '9a6b7060e4',
          'af27cbb86d', 'b0fb053bba', 'b62520f6bc', 'c60a343823', 'cc7c752d05', 'e05ac994b5', 'f7582eb798'}
# Stoeltjesliften die volgens OSM (oneway=no) ook mensen mee naar beneden nemen. Gondels en kabelbanen doen dat altijd.
CHAIR_DOWN = {'389636953b',  # Kombibahn Penken, way/97725127
              '5016f8af40',  # Teufeltal, way/31895940
              '67ed961c40',  # Gefrorene Wand 3b, way/4388477
              '95056a38cc',  # Lärchwald-Express, way/29160843
              'ea16bd20ea'}  # Krummbach X-Press, way/46766438
# Skiroutes volgens de exploitant (LiftRadar "ski_route" en de stippellijn op de pistekaart) waar OpenStreetMap een gewone piste van maakt.
# Niet geprepareerd en niet altijd gecontroleerd: alleen op niveau "alles".
SKIROUTE = {'c2fd44fa19',  # Hintertux 1a Waldabfahrt
            '23ffe3586d', 'a69d3c26cf',  # Hintertux 2 Unterm Eisbruch
            'd266429425',  # Hintertux 11b Sonnenhang
            'eb936d5660', '8ba49a37bb'}  # Hintertux 13 Gletscherzunge
# Geen piste meer of nooit geweest: niet in het netwerk.
SKIP = {'dbba06b3df'}  # Arena "ehemalige Mittelstationspiste" (freeride, backcountry)
MBB = 'pistekaart Mayrhofner Bergbahnen (2020-21_MBB_Pano_MBB_LEGENDE_DE.pdf)'
# Uitzonderingen: plekken waar de kaartdata een gat heeft en de officiele pistekaart de verbinding wel toont.
# (soort, van, naar, reden, bron). Plek = 'lift:<id>:b|t' of 'run:<id>:<deel 0..1>'.
FIXES = [
    ('link', 'run:a7b00e0d86:1', 'lift:9ff00657:b', 'Talabfahrt 77b houdt 230 m voor de Eggalmbahn in Lanersbach op', MBB + ': 77b eindigt bij het dalstation van de Eggalmbahn'),
    ('link', 'run:ff09cc204d:1', 'lift:c34f9fe2:b', 'Talabfahrt 1 Schwarze Pfanne houdt 150 m voor het dalstation op',
     'OSM-verbindingen way/1163943396 en way/702586418 (niet in runs.geojson); skiresort.info: "down to Hintertux or to the valley station of the Gletscherbahn"'),
    ('link', 'run:3ab79570fc:1', 'lift:e141e2ba:b', 'Piste 11 Kaserer houdt 170 m boven Kaserer 1 op, door de slinkende gletsjer is de lijn oud', MBB + ': piste 11 komt uit bij het dal van de Kaserer-liften'),
]

# ---------------------------------------------------------------- hoogtemodel
Z, N = 12, 512
_tiles = {}


def tile(x, y):
    k = (x, y)
    if k not in _tiles:
        f = os.path.join(DATA, 'dem', str(Z), str(x), f'{y}.webp')
        if os.path.exists(f):
            a = np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
            _tiles[k] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        else:
            _tiles[k] = None
    return _tiles[k]


def _p(x, y):
    t = tile(x // N, y // N)
    return float('nan') if t is None else float(t[y % N, x % N])


def height(x, y):
    lon, lat = x / MX + LON0, y / MY + LAT0
    w = N * 2 ** Z
    X = (lon + 180) / 360 * w - .5
    Y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * w - .5
    i, j = math.floor(X), math.floor(Y)
    fx, fy = X - i, Y - j
    return (_p(i, j) * (1 - fx) + _p(i + 1, j) * fx) * (1 - fy) + (_p(i, j + 1) * (1 - fx) + _p(i + 1, j + 1) * fx) * fy


def xy(c):
    return ((c[0] - LON0) * MX, (c[1] - LAT0) * MY)


# ---------------------------------------------------------------- invoer
raw = {}
for n in ('runs', 'lifts'):
    raw[n] = open(os.path.join(DATA, n + '.geojson'), 'rb').read()
runs_f = json.loads(raw['runs'])['features']
lifts_f = json.loads(raw['lifts'])['features']
SRC = hashlib.sha1(raw['runs'] + raw['lifts']).hexdigest()[:12]
LEVEL = {'novice': 0, 'easy': 0, 'intermediate': 1, 'advanced': 2, 'expert': 2, 'freeride': 3, 'other': 3}


class Run:
    pass


runs, polys = [], []
for f in runs_f:
    p, g = f['properties'], f['geometry']
    if g['type'] == 'Polygon':
        po = Polygon([xy(c) for c in g['coordinates'][0]], [[xy(c) for c in r] for r in g['coordinates'][1:]]).buffer(0)
        polys.append((po, p))
        continue
    if p['id'] in SKIP:
        continue
    pts = [xy(c) for c in g['coordinates']]
    pts = [q for i, q in enumerate(pts) if not i or math.dist(q, pts[i - 1]) > .2]
    if len(pts) < 2:
        continue
    r = Run()
    r.p, r.id = p, p['id']
    L = LineString(pts)
    s = [min(L.length, i * 10) for i in range(int(L.length // 10) + 2)]
    s = sorted(set(round(v, 3) for v in s))
    h = np.array([height(*L.interpolate(v).coords[0]) for v in s])
    k = 2
    sm = np.array([h[max(0, i - k):i + k + 1].mean() for i in range(len(h))])  # 50 m glad: het model ruist op bomen en kunstsneeuwbulten
    sm[0], sm[-1] = h[0], h[-1]
    net = h[0] - h[-1]
    r.len, r.flip = L.length, False
    steep = abs(net) / L.length
    if net < 0 and (-net > 6 and steep > .025 or -net > 15):
        r.flip = True
        pts, sm, h, s = pts[::-1], sm[::-1], h[::-1], [L.length - v for v in s[::-1]]
        L = LineString(pts)
    r.line, r.s, r.h = L, np.array(s), sm
    r.net, r.steep = abs(net), steep
    r.two = r.id in TWOWAY and steep < .06 or (not p.get('n') and not p.get('r') and steep < .025 and L.length < 700)
    r.sk = p['id'] in SKIROUTE or p.get('g') == 'backcountry' or 'Skiroute' in (p.get('n') or '')
    r.d = p['d']
    if r.d == 'other' and not p.get('n'):  # naamloos tussenstukje zonder kleur: kleur uit de helling
        r.d = 'easy' if steep < .2 else 'intermediate' if steep < .35 else 'advanced'
    r.cuts = []
    runs.append(r)


class Lift:
    pass


lifts = []
for f in lifts_f:
    p, c = f['properties'], f['geometry']['coordinates']
    l = Lift()
    l.p, l.id = p, p['id']
    a, b = c[0], c[-1]
    ha, hb = height(*xy(a)), height(*xy(b))
    if ha > hb:
        c, ha, hb = c[::-1], hb, ha
    l.pts = [xy(q) for q in c]
    l.line = LineString(l.pts)
    l.zb, l.zt = ha, hb
    lifts.append(l)


# ---------------------------------------------------------------- knopen
nodes = []  # [x, y, z]


def node(x, y, z=None):
    nodes.append((x, y, height(x, y) if z is None else z))
    return len(nodes) - 1


def rz(r, s):
    return float(np.interp(s, r.s, r.h))


def cut(r, s, n=None, tol=4):
    """Knoop op piste r bij afstand s. Bestaat er al een vlakbij, dan die (samenvoegen gebeurt via parent)."""
    for c in r.cuts:
        if abs(c[0] - s) <= tol:
            if n is not None and find(c[1]) != find(n):
                union(c[1], n)
            return c[1]
    if n is None:
        q = r.line.interpolate(s)
        n = node(q.x, q.y, rz(r, s))
    r.cuts.append([s, n])
    return n


parent = {}


def find(a):
    while parent.get(a, a) != a:
        a = parent[a]
    return a


def union(a, b):
    a, b = find(a), find(b)
    if a != b:
        parent[max(a, b)] = min(a, b)


links = {}  # (a, b) -> soort


def profile(a, b, step=5):
    d = math.dist(a[:2], b[:2])
    n = max(1, int(math.ceil(d / step)))
    return d, [height(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)], d / n


def link_ok(a, b, walk=False):
    """Kun je van a naar b (rechte lijn)? Glijden: hooguit 1,5 m stijgen. Lopen: hooguit 14 m stijgen (trap naar het station). Nooit steiler dan 60 %, omhoog of omlaag."""
    d, h, st = profile(a, b)
    if d < 1:
        return True
    up = 0
    lo = h[0]
    for v in h[1:]:
        lo = min(lo, v)
        up = max(up, v - lo)
    if up > (min(14, 8 + .1 * d) if walk else 1.5 + .01 * d):
        return False
    w = max(1, int(round(10 / st)))
    return all(abs(h[i] - h[i + w]) / (w * st) < .6 for i in range(len(h) - w)) if len(h) > w else abs(h[0] - h[-1]) / d < .6


def add(a, b, kind):
    a, b = find(a), find(b)
    if a != b:
        links.setdefault((a, b), kind)


tree = STRtree([r.line for r in runs])
ptree = STRtree([p for p, _ in polys])


def polys_at(q):
    return {int(i) for i in ptree.query(Point(q).buffer(3), predicate='intersects')}


# 1. begin en eind van elke piste
for r in runs:
    r.a, r.b = cut(r, 0, tol=0), cut(r, r.line.length, tol=0)
# 2. kruisingen en gedeelde punten
for i, r in enumerate(runs):
    for j in tree.query(r.line.buffer(.6)):
        j = int(j)
        if j <= i:
            continue
        o = runs[j]
        g = r.line.intersection(o.line)
        pts = []
        for q in getattr(g, 'geoms', [g]):
            if q.is_empty:
                continue
            if q.geom_type == 'Point':
                pts.append((q.x, q.y))
            else:
                pts += [q.coords[0], q.coords[-1]]
        for e in (r.line.coords[0], r.line.coords[-1]):  # afronding op 5 decimalen: eindpunt ligt soms net naast de lijn
            if o.line.distance(Point(e)) < 1.5:
                pts.append(e)
        for e in (o.line.coords[0], o.line.coords[-1]):
            if r.line.distance(Point(e)) < 1.5:
                pts.append(e)
        for q in pts:
            s, t = r.line.project(Point(q)), o.line.project(Point(q))
            union(cut(r, s), cut(o, t))
# 3. liftstations
for l in lifts:
    l.b, l.t = node(*l.pts[0], l.zb), node(*l.pts[-1], l.zt)


def degree():
    out, inn = {}, {}
    for r in runs:
        c = sorted(r.cuts)
        for (s, a), (t, b) in zip(c, c[1:]):
            a, b = find(a), find(b)
            if a == b:
                continue
            out.setdefault(a, set()).add(r.id)
            inn.setdefault(b, set()).add(r.id)
            if r.two:
                out.setdefault(b, set()).add(r.id)
                inn.setdefault(a, set()).add(r.id)
    return out, inn


out0, in0 = degree()
# 4. los begin of eind van een piste naar een andere piste
for r in runs:
    for end in (0, 1):
        n = r.b if end else r.a
        z = rz(r, r.line.length if end else 0)
        q = r.line.coords[-1 if end else 0]
        here = (*q, z)
        done = bool((out0 if end else in0).get(find(n), set()) - {r.id})
        mine = polys_at(q)
        for j in tree.query(Point(q).buffer(GAP_SAME)):
            o = runs[int(j)]
            if o is r:
                continue
            d = o.line.distance(Point(q))
            s = o.line.project(Point(q))
            w = o.line.interpolate(s)
            there = (w.x, w.y, rz(o, s))
            same = any(polys[k][0].buffer(2).contains(LineString([q, (w.x, w.y)])) for k in mine) if d > GAP_NEAR and mine else False
            if d > (GAP_SAME if same and not done else GAP_NEAR if done else GAP):
                continue
            a, b = (here, there) if end else (there, here)
            if link_ok(a, b):
                m = cut(o, s)
                add(*((n, m) if end else (m, n)), 0)
# 5. liften en pisten
for l in lifts:
    for n, c in ((l.b, l.pts[0]), (l.t, l.pts[-1])):
        st = (*c, nodes[n][2])
        for j in tree.query(Point(c).buffer(STATION_END)):
            o = runs[int(j)]
            spots = [(o.line.project(Point(c)), STATION), (0, STATION_END), (o.line.length, STATION_END)]
            for s, lim in spots:
                w = o.line.interpolate(s)
                d = math.dist(c, (w.x, w.y))
                if d > lim:
                    continue
                there = (w.x, w.y, rz(o, s))
                enter, leave = link_ok(there, st, True), link_ok(st, there, True)
                if not (enter or leave):
                    continue
                m = cut(o, s)
                if enter:
                    add(m, n, 1)
                if leave:
                    add(n, m, 1)
# 6. lopen tussen stations
for i, l in enumerate(lifts):
    for k in lifts[i + 1:]:
        for a in (l.b, l.t):
            for b in (k.b, k.t):
                if math.dist(nodes[a][:2], nodes[b][:2]) <= WALK:
                    if link_ok(nodes[a], nodes[b], True):
                        add(a, b, 1)
                    if link_ok(nodes[b], nodes[a], True):
                        add(b, a, 1)
# 7. uitzonderingen
runs_by, lifts_by = {r.id: r for r in runs}, {l.id[:8]: l for l in lifts}


def spot(ref):  # 'lift:id:b', 'lift:id:t', 'run:id:<fractie 0..1>'
    k, i, w = ref.split(':')
    if k == 'lift':
        return lifts_by[i].b if w == 'b' else lifts_by[i].t
    r = runs_by[i]
    return cut(r, r.line.length * float(w))


for kind, a, b, why, src in FIXES:
    if kind == 'link':
        add(spot(a), spot(b), 2)
    elif kind == 'cut':
        links.pop((find(spot(a)), find(spot(b))), None)


# ---------------------------------------------------------------- uitvoer
def enc(vals):  # verschillen als korte tekst (zigzag, 5 bits per teken)
    o = []
    last = 0
    for v in vals:
        d, last = v - last, v
        d = d * 2 if d >= 0 else -d * 2 - 1
        while d >= 32:
            o.append(chr((32 | d & 31) + 35 + (1 if (32 | d & 31) + 35 >= 92 else 0)))
            d >>= 5
        o.append(chr(d + 35 + (1 if d + 35 >= 92 else 0)))
    return ''.join(o)


used = {}


def nid(n):
    n = find(n)
    return used.setdefault(n, len(used))


R_OUT, stats = [], {'flip': [], 'two': []}
for r in runs:
    cuts = {}
    for s, n in sorted(r.cuts):
        cuts.setdefault(round(s, 1), find(n))
    line = r.line.simplify(1.5)
    keep = sorted({round(r.line.project(Point(q)), 1) for q in line.coords} | set(cuts) | {0, round(r.line.length, 1)} |
                  {round(v, 1) for v in np.arange(40, r.line.length, 40)} if r.line.length > 60 else {round(r.line.project(Point(q)), 1) for q in line.coords} | set(cuts))
    X, Y, H, C = [], [], [], []
    prev = None
    for s in keep:
        q = r.line.interpolate(s)
        t = (round(q.x), round(q.y))
        if s in cuts:
            m = nid(cuts[s])
            if C and C[-2] == len(X) - 1 and prev == t:
                continue
        elif prev == t:
            continue
        X.append(t[0]), Y.append(t[1]), H.append(round(rz(r, s) * 2))
        prev = t
        if s in cuts:
            C += [len(X) - 1, m]
    # halve breedte uit het pistevlak, voor "ben ik nog op de route"
    w = []
    for f in np.linspace(.05, .95, 15):
        q = r.line.interpolate(f, normalized=True)
        for k in ptree.query(q, predicate='within'):
            w.append(polys[int(k)][0].exterior.distance(q))
    half = round(min(90, max(20, np.percentile(w, 80) * 1.5))) if len(w) > 4 else 25
    p = r.p
    name = p.get('n') or ''
    if 'Skiroute' in name and ',' in name:  # "Winterwanderweg X, Skiroute Y": de app moet de skiroute noemen
        name = next(q.strip() for q in name.split(',') if 'Skiroute' in q)
    R_OUT.append([r.id, name, str(p.get('r') or ''), r.d, p['a'], half, (1 if r.two else 0) + (2 if r.sk else 0), enc(X), enc(Y), enc(H), C])
    if r.flip:
        stats['flip'].append(r)
    if r.two:
        stats['two'].append(r)
L_OUT = []
for l in lifts:
    p = l.p
    q = l.line.simplify(3).coords
    down = 1 if p['t'] in ('gondola', 'cable_car') else 2 if l.id in CHAIR_DOWN else 0
    L_OUT.append([l.id, p.get('n') or '', p['t'], p['a'], p.get('dur') or 0, round(l.line.length), round(l.zb), round(l.zt), down,
                  nid(l.b), nid(l.t), enc([round(c[0]) for c in q]), enc([round(c[1]) for c in q])])
K_OUT = [[], []]
flat = {}
for (a, b), k in links.items():
    a, b = find(a), find(b)
    if a == b or a not in used or b not in used:
        continue
    flat[used[a], used[b]] = max(k, flat.get((used[a], used[b]), 0))
K = []
for (a, b), k in sorted(flat.items()):
    K += [a, b, k]
out = {'v': 1, 'src': SRC, 'nodes': len(used), 'runs': R_OUT, 'lifts': L_OUT, 'links': K}
s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
open(os.path.join(DATA, 'net.json'), 'w', encoding='utf8').write(s)
print(f'net.json {len(s.encode()) // 1024} kB: {len(used)} knopen, {len(R_OUT)} pisten, {len(L_OUT)} liften, {len(flat)} koppelingen')
print(f"omgedraaid: {len(stats['flip'])}, twee kanten op: {len(stats['two'])}")
if SAY:
    for r in stats['flip']:
        print('  omgedraaid', r.id, r.p['a'], r.p.get('n'), r.p.get('r'), f'{r.len:.0f} m, {r.net:.0f} m hoogte')
