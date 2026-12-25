"""Pakt de hoogtetegels z12 uit naar ruwe uint16 (decimeters), zodat node ze kan lezen. Uitvoer: tests/.cache"""
import os, sys
import numpy as np
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
src, out = os.path.join(root, 'web/data/dem/12'), os.path.join(root, 'tests/.cache')
os.makedirs(out, exist_ok=True)
for x in os.listdir(src):
    for f in os.listdir(os.path.join(src, x)):
        a = np.asarray(Image.open(os.path.join(src, x, f)).convert('RGB')).astype(np.float32)
        h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        np.clip(np.round(h * 10), 0, 65535).astype('<u2').tofile(os.path.join(out, f'{x}_{f[:-5]}.u16'))
