// Hoogtemodel: terrarium-tegels z12 van 512 px. De tegellader is los, zodat dit ook in node werkt.
const Z = 12, N = 512, WORLD = N * 2 ** Z;
export const DEM_BOUNDS = [11.58, 47.01, 12.22, 47.43];
const px = lon => (lon + 180) / 360 * WORLD;
const py = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * WORLD;

export class Dem {
  /** loader(x, y) -> Promise<Float32Array 512*512 | null> */
  constructor(loader) { this.loader = loader; this.tiles = new Map(); }
  async load(bounds) {
    const jobs = [];
    const x0 = Math.floor(px(bounds[0]) / N), x1 = Math.floor(px(bounds[2]) / N);
    const y0 = Math.floor(py(bounds[3]) / N), y1 = Math.floor(py(bounds[1]) / N);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 80) return;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(this.tile(x, y));
    await Promise.all(jobs);
  }
  tile(x, y) {
    const k = x * 100000 + y;
    let t = this.tiles.get(k);
    if (t === undefined) {
      t = this.loader(x, y).catch(() => null).then(d => { this.tiles.set(k, d); return d; });
      this.tiles.set(k, t);
    }
    return Promise.resolve(t);
  }
  /** Hoogte in meters boven zeeniveau, of NaN buiten het gebied of als de tegel niet geladen is. */
  at(lon, lat) {
    const X = px(lon) - 0.5, Y = py(lat) - 0.5, x = Math.floor(X), y = Math.floor(Y), fx = X - x, fy = Y - y;
    const a = this.p(x, y), b = this.p(x + 1, y), c = this.p(x, y + 1), d = this.p(x + 1, y + 1);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  p(x, y) {
    const tx = Math.floor(x / N), ty = Math.floor(y / N), t = this.tiles.get(tx * 100000 + ty);
    return t instanceof Float32Array ? t[(y - ty * N) * N + x - tx * N] : NaN;
  }
}

/** Lader voor de browser: webp uitpakken via een canvas. */
export async function browserLoader(x, y) {
  const r = await fetch(`data/dem/${Z}/${x}/${y}.webp`);
  if (!r.ok) return null;
  const im = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(N, N) : Object.assign(document.createElement('canvas'), { width: N, height: N });
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0);
  im.close();
  const d = g.getImageData(0, 0, N, N).data, o = new Float32Array(N * N);
  for (let i = 0, j = 0; i < o.length; i++, j += 4) o[i] = d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768;
  return o;
}
