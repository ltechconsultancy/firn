# Bakt web/data/lijnen.json: hoogtelijnen elke 50 m uit het hoogtemodel van de app. { "2100": [[lon, lat, dlon, dlat, ...], ...] } in 1e-5 graad.
import os, sys, glob, json
import numpy as np, contourpy
from scipy.ndimage import gaussian_filter
from skimage.measure import approximate_polygon
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
F = {tuple(map(int, os.path.basename(f)[:-4].split('_'))): f for f in glob.glob(os.path.join(ROOT, 'tests/.cache/*.u16'))}
if not F: sys.exit('Draai eerst tests/lib/dem_cache.py')
x0, y0 = min(k[0] for k in F), min(k[1] for k in F); nx = max(k[0] for k in F) - x0 + 1; ny = max(k[1] for k in F) - y0 + 1
H = np.zeros((ny * 256, nx * 256), 'f4')
for (x, y), f in F.items(): H[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = (np.fromfile(f, '<u2').reshape(512, 512) / 10).reshape(256, 2, 256, 2).mean((1, 3))
H = gaussian_filter(H, 1.1) # vakjes van 26 m, licht vloeiend
N = 256 * 4096
lon = lambda c: (c + .5 + x0 * 256) / N * 360 - 180
lat = lambda r: np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (r + .5 + y0 * 256) / N))))
g = contourpy.contour_generator(z=H, name='serial'); out = {}; pts = 0
for e in range(600, 3500, 50):
    L = []
    for l in g.lines(float(e)):
        if len(l) < 18: continue # losse kringetjes
        l = approximate_polygon(l, .42)
        q = np.stack([np.round(lon(l[:, 0]) * 1e5), np.round(lat(l[:, 1]) * 1e5)], 1).astype(int)
        keep = (q[:, 0] > 1158000) & (q[:, 0] < 1222000) & (q[:, 1] > 4701000) & (q[:, 1] < 4743000)
        if keep.sum() < 4: continue
        q = q[keep.argmax():len(keep) - keep[::-1].argmax()]
        d = np.diff(q, axis=0, prepend=0); L.append(d.ravel().tolist()); pts += len(q)
    if L: out[e] = L
p = os.path.join(ROOT, 'web/data/lijnen.json'); json.dump(out, open(p, 'w'), separators=(',', ':'))
print('hoogtelijnen:', sum(map(len, out.values())), 'lijnen,', pts, 'punten,', round(os.path.getsize(p) / 1024), 'kB')
