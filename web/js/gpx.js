// GPX 1.1 voor Insta360: 1 punt per seconde, UTC met Z, hoogte op zeeniveau, snelheid mee.
const esc = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
export const isoZ = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const MARGIN = 60, MAX_FILL = 30000; // een clip begint vaak eerder dan de afdaling

/**
 * P: points uit analyse(). seg: een afdaling of null voor de hele dag. shift: seconden erbij (camera loopt voor = plus). before en after: seconden extra rond een los stuk.
 * Punten komen precies op hele seconden. Gaten tot 30 s worden recht opgevuld, langere gaten blijven leeg.
 */
export function makeGpx(P, { seg = null, shift = 0, name = 'Firn', before = MARGIN, after = MARGIN } = {}) {
  const from = seg ? Math.max(P.t[0], seg.t0 - before * 1000) : P.t[0], to = seg ? Math.min(P.t[P.n - 1], seg.t1 + after * 1000) : P.t[P.n - 1];
  const out = [];
  let i = 0, count = 0;
  for (let T = Math.ceil(from / 1000) * 1000; T <= to; T += 1000) {
    while (i < P.n - 2 && P.t[i + 1] < T) i++;
    const a = P.t[i], b = P.t[i + 1];
    if (T < a || T > b || b - a > MAX_FILL) continue;
    const f = b > a ? (T - a) / (b - a) : 0, mix = q => q[i] + (q[i + 1] - q[i]) * f;
    const e = mix(P.alt), v = Math.max(0, mix(P.v));
    out.push(`<trkpt lat="${mix(P.slat || P.lat).toFixed(6)}" lon="${mix(P.slon || P.lon).toFixed(6)}">${e === e ? `<ele>${e.toFixed(1)}</ele>` : ''}<time>${isoZ(T + shift * 1000)}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:speed>${v.toFixed(2)}</gpxtpx:speed></gpxtpx:TrackPointExtension></extensions></trkpt>`);
    count++;
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Firn" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd http://www.garmin.com/xmlschemas/TrackPointExtension/v2 http://www8.garmin.com/xmlschemas/TrackPointExtensionv2.xsd">
<metadata><name>${esc(name)}</name>${count ? `<time>${isoZ(Math.ceil(from / 1000) * 1000 + shift * 1000)}</time>` : ''}</metadata>
<trk><name>${esc(name)}</name><type>skiing</type><trkseg>
${out.join('\n')}
</trkseg></trk>
</gpx>
`;
  return { xml, count  };
}
/** firn-2026-12-24-0933-afdaling-05-66-rastkogel.gpx: op naam gesorteerd staat alles op volgorde. */
export function fileName(ms, seg) {
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  if (!seg) return `firn-${day}.gpx`;
  const slug = seg.name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').slice(0, 32).replace(/^-|-$/g, '');
  return `firn-${day}-${p(d.getHours())}${p(d.getMinutes())}-${seg.type === 'lift' ? 'lift' : `afdaling-${p(seg.no)}`}${slug ? '-' + slug : ''}.gpx`;
}
