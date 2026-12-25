// De stand van een lopende opname. Rekent alleen het laatste stuk van de dag opnieuw uit: alles tot en met
// een lift waar al twee liften na kwamen verandert niet meer. Zonder DOM, dus ook in node te testen.
// Dagen en de export rekenen altijd de hele dag door met analyse(); dit is alleen voor het live scherm.
const LATER = 2, REST = 600e3; // zoveel liften erna, en zo lang geleden, voordat een stuk vastligt

const none = () => ({ runs: 0, lifts: 0, dist: 0, drop: 0, climb: 0, top: 0, topT: null, tSki: 0, tLift: 0, tStill: 0, maxAlt: null, minAlt: null });
/** Zelfde optelling als figures() in analyse.js, maar dan per stuk. */
function count(S, segs, P, a, b) {
  for (const s of segs) {
    if (s.type === 'run') {
      S.runs++; S.dist += s.dist; S.drop += s.drop; S.tSki += s.dur - s.stops; S.tStill += s.stops;
      if (s.top > S.top) { S.top = s.top; S.topT = P.t[s.topI]; }
    } else if (s.type === 'lift') { S.lifts++; S.tLift += s.dur; S.climb += s.climb; } else S.tStill += s.dur;
  }
  for (let i = a; i <= b; i++) {
    const z = P.alt[i];
    if (z !== z) continue;
    if (S.maxAlt === null || z > S.maxAlt) S.maxAlt = z;
    if (S.minAlt === null || z < S.minAlt) S.minAlt = z;
  }
  return S;
}

export class Stand {
  constructor() { this.rows = []; this.parts = []; this.segs = []; this.S = none(); this.n = 0; this.t0 = null; this.gap = 0; }
  /**
   * rows: nieuwe regels uit parseCsv. run: rows -> analyse (mag een Promise zijn).
   * Geeft { points, segments, stats, parts, tail }: points hoort bij tail; parts zijn de stukken die vastliggen.
   */
  async add(rows, run) {
    for (const r of rows) this.rows.push(r);
    const A = await run(this.rows), P = A.points;
    let tail = A.segments;
    for (const s of tail) if (s.type === 'run') s.no += this.S.runs;
    this.t0 ??= A.stats.t0;
    this.gap = Math.max(this.gap, A.stats.gap);
    let from = 0;
    const k = this.cut(tail, P);
    if (k >= 0) {
      const done = tail.slice(0, k + 1), end = tail[k].i1, t = P.t[end];
      tail = tail.slice(k + 1);
      count(this.S, done, P, 0, end);
      this.parts = [...this.parts, { points: P, segments: done }];
      this.segs = [...this.segs, ...done];
      this.n += end;
      this.rows = this.rows.filter(r => r[0] >= t); // het laatste punt van de lift is ook het eerste van de rest
      from = end;
    }
    const n = P.n || 0;
    return {
      points: P, segments: [...this.segs, ...tail], parts: this.parts, tail: { points: P, segments: tail },
      stats: { ...count({ ...this.S }, tail, P, from, n < 2 ? -1 : n - 1), t0: this.t0, t1: A.stats.t1, gap: this.gap, source: A.stats.source, n: this.n + n - from },
    };
  }
  cut(segs, P) {
    let later = 0;
    for (let i = segs.length - 1; i >= 0; i--) {
      if (segs[i].type !== 'lift') continue;
      if (later >= LATER && P.t[P.n - 1] - segs[i].t1 > REST) return i;
      later++;
    }
    return -1;
  }
}
