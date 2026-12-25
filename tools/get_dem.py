#!/usr/bin/env python3
"""Hoogtetegels (terrarium, 512 px webp) voor het Zillertal van Mapterhorn. Gebruik: get_dem.py <web/data/dem>"""
import math, os, sys, time, urllib.request
out = sys.argv[1]
W, S, E, N = 11.58, 47.01, 12.22, 47.43
tot = n = 0


def xy(lon, lat, z):
    k, r = 2 ** z, math.radians(lat)
    return int((lon + 180) / 360 * k), int((1 - math.asinh(math.tan(r)) / math.pi) / 2 * k)


for z in range(7, 13):
    (x0, y0), (x1, y1) = xy(W, N, z), xy(E, S, z)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            p = f'{out}/{z}/{x}/{y}.webp'
            if not os.path.exists(p):
                os.makedirs(os.path.dirname(p), exist_ok=True)
                q = urllib.request.Request(f'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
                                           headers={'User-Agent': 'Firn/0.1 (prive skikaart, niet-commercieel)'})
                b = urllib.request.urlopen(q, timeout=60).read()
                open(p, 'wb').write(b)
                time.sleep(.05)
            tot += os.path.getsize(p)
            n += 1
print(n, 'tegels', round(tot / 1e6, 1), 'MB')
