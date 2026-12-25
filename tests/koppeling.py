"""F10: hoeveel liften en pisten van LiftRadar aan de kaart hangen, en of een koppeling zichzelf tegenspreekt."""
import json, os, re, sys, unicodedata
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
J = lambda p: json.load(open(os.path.join(R, p), encoding='utf8'))
link, runs, lifts = J('web/data/link.json'), {}, {}
for f in J('web/data/runs.geojson')['features']: runs[f['properties']['id']] = f['properties']
for f in J('web/data/lifts.geojson')['features']: lifts[f['properties']['id']] = f['properties']
AREA = {'hintertux': 'hintertux', 'mayrhofen': 'mayrhofen', 'zillertal-arena': 'arena', 'hochzillertal-hochfuegen': 'hochzillertal', 'spieljochbahn-fuegen': 'spieljoch'}
def num(s):
    m = re.search(r'\bNr\.? ?(\d+[a-z]?)\b', s or '') or re.match(r'\s*(\d{1,3}[a-z]?)\b(?!er)', s or '')
    return m.group(1).lower() if m else None
def words(s):
    s = unicodedata.normalize('NFKD', (s or '').lower().replace('ß', 'ss'))
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return {w for w in re.findall(r'[a-z]{4,}', s) if w not in ('bahn', 'lift', 'abfahrt', 'piste', 'talabfahrt', 'penken', 'eggalm', 'rastkogel', 'ahorn', 'express')}
out = {'lifts': [0, 0], 'slopes': [0, 0]}; bad = []
seen = {'lifts': {}, 'slopes': {}}
for lr, a in AREA.items():
    d = J(f'tests/live/lrd_{lr}.json')
    for kind, pool in (('lifts', lifts), ('slopes', runs)):
        for x in d[kind]:
            ids = link[kind].get(f"{lr}/{x['id']}", [])
            out[kind][1] += 1; out[kind][0] += bool(ids)
            for i in ids:
                p = pool.get(i)
                if not p: bad.append((kind, lr, x['name'], i, 'id bestaat niet')); continue
                if p['a'] != a: bad.append((kind, lr, x['name'], p.get('n'), 'ander gebied'))
                if i in seen[kind]: bad.append((kind, lr, x['name'], p.get('n'), 'dubbel met ' + seen[kind][i]))
                seen[kind][i] = x['name']
                if kind == 'slopes':
                    n, m = (num(x['name']) or (x['ref'] if x['ref'] and len(x['ref']) < 4 else None)), (str(p.get('r', '')).lower() or num(p.get('n')))
                    if n and m and n not in re.split(r'[;,/ ]+', m): bad.append((kind, lr, x['name'], f"{p.get('r')} {p.get('n')}", f'nummer {n} tegen {m}'))
                else:
                    u, v = words(x['name']), words(p.get('n'))
                    if u and v and not any(q in w or w in q for q in u for w in v): bad.append((kind, lr, x['name'], p.get('n'), 'andere naam', x.get('map_bottom_m'), p.get('bot'), x.get('map_top_m'), p.get('top')))
json.dump({'lifts': out['lifts'], 'slopes': out['slopes'], 'bad': bad}, sys.stdout, ensure_ascii=False)
