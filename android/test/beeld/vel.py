# Per stand één vel: zwart, lime en kaart naast elkaar, boven op een licht en onder op een donker vergrendelscherm. python3 vel.py <map met beelden> <uitvoermap>
import glob, os, re, sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
names = sorted({re.sub(r'-(zwart|lime|kaart)(-donker)?\.png$', '', os.path.basename(f)) for f in glob.glob(src + '/*-zwart.png')})
def sheet(rows, to, s=.5, gap=14):
    rows = [[Image.open(f).convert('RGB') for f in r if os.path.exists(f)] for r in rows]
    rows = [[i.resize((int(i.width * s), int(i.height * s)), Image.LANCZOS) for i in r] for r in rows if r]
    c = Image.new('RGB', (max(sum(i.width + gap for i in r) - gap for r in rows), sum(max(i.height for i in r) + gap for r in rows) - gap), '#FFFFFF'); y = 0
    for r in rows:
        x = 0
        for i in r: c.paste(i, (x, y)); x += i.width + gap
        y += max(i.height for i in r) + gap
    c.save(to, optimize=True)
for n in names: sheet([[f'{src}/{n}-{k}{d}.png' for k in ('zwart', 'lime', 'kaart')] for d in ('', '-donker')], f'{out}/{n}.png')
live = sorted(glob.glob(src + '/*-live.png'))
if live: sheet([live[:4], live[4:], [f.replace('.png', '-donker.png') for f in live[:4]]], f'{out}/162-melding-live-update.png')
