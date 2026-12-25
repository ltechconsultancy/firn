# Bakt web/data/steil/z/x/y.webp (z10 tot 12): steilheid uit het hoogtemodel van de app, 30, 35, 40 en 45 graden en meer. Indicatie, geen lawineadvies.
import os, sys, glob
import numpy as np
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
F = {tuple(map(int, os.path.basename(f)[:-4].split('_'))): f for f in glob.glob(os.path.join(ROOT, 'tests/.cache/*.u16'))}
if not F: sys.exit('Draai eerst tests/lib/dem_cache.py')
x0, y0 = min(k[0] for k in F), min(k[1] for k in F); x0 -= x0 % 4; y0 -= y0 % 4
nx = max(k[0] for k in F) - x0 + 1; ny = max(k[1] for k in F) - y0 + 1; nx += -nx % 4; ny += -ny % 4
H = np.full((ny * 512, nx * 512), np.nan, 'f4')
for (x, y), f in F.items(): H[(y - y0) * 512:(y - y0 + 1) * 512, (x - x0) * 512:(x - x0 + 1) * 512] = np.fromfile(f, '<u2').reshape(512, 512) / 10
def blur(a): # 3x3, tegen ruis van losse pixels
    p = np.pad(a, 1, 'edge'); return (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] + 4 * a) / 8
rows = np.arange(ny * 512) + y0 * 512 + .5
lat = np.arctan(np.sinh(np.pi * (1 - 2 * rows / (512 * 4096)))); m = 40075016.7 * np.cos(lat) / (512 * 4096) # meter per pixel
gy, gx = np.gradient(blur(H)); s = np.degrees(np.arctan(np.hypot(gx, gy) / m[:, None]))
COL = [(0, 0, 0, 0), (255, 214, 0, 255), (255, 138, 0, 255), (226, 26, 60, 255), (122, 12, 120, 255)]
out = os.path.join(ROOT, 'web/data/steil'); tot = 0
for z, k in ((12, 2), (11, 2), (10, 4)):
    a = s; f = 2 ** (12 - z) * (2 if z == 12 else 1) # z12 op 256 px: fijner is ruis
    a = np.nanmean(a.reshape(a.shape[0] // f, f, a.shape[1] // f, f), axis=(1, 3)) if f > 1 else a
    c = np.digitize(np.nan_to_num(a), [30, 35, 40, 45]); T = 256 if z == 12 else 512; n = 2 ** (12 - z)
    pal = np.array(COL, 'u1')
    for j in range(c.shape[0] // T):
        for i in range(c.shape[1] // T):
            t = c[j * T:(j + 1) * T, i * T:(i + 1) * T]
            if not any((x0 + i * n + a, y0 + j * n + b) in F for a in range(n) for b in range(n)): continue # buiten het gebied
            p = os.path.join(out, str(z), str(x0 // n + i)); os.makedirs(p, exist_ok=True); p = os.path.join(p, f'{y0 // n + j}.webp')
            Image.fromarray(pal[t], 'RGBA').save(p, 'WEBP', lossless=True, quality=100, method=4, exact=False); tot += os.path.getsize(p)
print('steil:', round(tot / 1024), 'kB,', 'deel >= 30 graden:', round(float((s >= 30).mean() * 100), 1), '%')
