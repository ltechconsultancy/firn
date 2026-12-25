// Nep-rit over een route: één meting per seconde, met vaart naar helling, wachten bij de lift en samenhangende gps-ruis.
export function ride(r, t0, { noise = 6, seed = 7 } = {}) {
  let a = seed; const rnd = () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; }, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2832 * rnd());
  const out = [], MX = 75700, MY = 111195;
  let ex = 0, ey = 0, i = 0;
  const put = (c, step, speed) => {
    ex = ex * .92 + gauss() * noise * .39; ey = ey * .92 + gauss() * noise * .39;
    out.push({ i, t: t0 + i++ * 1000, lon: c[0] + ex / MX, lat: c[1] + ey / MY, alt: (c[2] || 1500) + 48, speed: +speed.toFixed(1), acc: noise, step });
  };
  for (const s of r.steps) {
    const c = s.coords, lift = s.type === 'lift', v0 = lift ? s.m / Math.max(30, s.s - (s.wait || 0)) : 0;
    if (lift) for (let k = 0; k < Math.min(60, s.wait || 0); k++) put(c[0], s.i, 0);
    let left = 0;
    for (let k = 1; k < c.length; k++) {
      const d = Math.hypot((c[k][0] - c[k - 1][0]) * MX, (c[k][1] - c[k - 1][1]) * MY); if (!d) continue;
      const g = (c[k - 1][2] - c[k][2]) / d, v = lift ? v0 : s.type === 'walk' ? 1.2 : g < .02 ? 2.5 : Math.min(15, 5 + g * 30);
      for (; left < d; left += v) { const f = left / d; put(c[k - 1].map((q, j) => q + (c[k][j] - q) * f), s.i, v); }
      left -= d;
    }
  }
  const e = r.steps.at(-1); for (let k = 0; k < 10; k++) put(e.coords.at(-1), e.i, 0);
  return out;
}
