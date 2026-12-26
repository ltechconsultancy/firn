package nl.ltechconsultancy.firn;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * De cijfers van vandaag voor de melding, meting voor meting bijgehouden: ook met de app dicht. Dezelfde regels als web/js/analyse.js,
 * maar vooruit rekenend en zonder hoogtemodel; bij Dagen telt altijd de volledige berekening. Pure Java, tijden in UTC ms.
 */
final class Day {
    static final int STIL = 0, LIFT = 1, PISTE = 2;
    private static final double LIFT_R = 45, RUN_R = 45, MIN_DROP = 40, STEP = 4;
    private static final long KEEP = 900_000, STOP = 180_000, EVERY = 20_000;

    /** Eén seconde: opgetelde weg en daling tot hier. */
    private static final class P {
        long t;
        double x, y, z, v, w, dist, down; // w = snelheid die past bij de afgelegde weg, 0 bij een gps-piek
    }

    private static final class Ride {
        double rest, last, off, v1, v2; // v1, v2: som en kwadraat van de snelheid
        long restT, seen;
        int n, vn;
    }

    // ---- voor de melding
    int state = STIL;
    long since;
    Names.Name on;                 // lift of piste van nu; null = onbekend of ernaast
    Names.Name last;               // de vorige, voor in een pauze
    double speed = Double.NaN;     // m/s
    long at;                       // tijd van de laatste meting
    final List<float[]> profile = new ArrayList<>(); // minuten sinds het begin, hoogte

    private final Terrain ter;
    private final Names names;
    private int runs, lifts;
    private double drop, dist, top;

    private final List<P> ring = new ArrayList<>(); // het laatste kwartier, vanaf 'head'
    private int head;
    private P p, from;             // nu, en het begin van dit stuk
    private double ref = Double.NaN, segTop;
    private final double[] zs = new double[9];
    private int zn;
    private boolean baro, first = true;
    private long t0, stillFrom, profileT;
    private final Map<Integer, Ride> rides = new HashMap<>();
    private int liftLine = -1, awayN;
    private final Map<Integer, double[]> along = new HashMap<>(); // liften naast elkaar: som van de afstand, aantal
    private boolean liftUp;
    private Names.Name next;
    private int hold;

    Day(Terrain ter, Names names) {
        this.ter = ter;
        this.names = names;
    }

    /** Een regel uit het spoorbestand, om na een herstart bij te lezen. */
    void line(String s) {
        String[] f = s.split(",", -1);
        if (f.length < 3) return;
        try {
            add(Long.parseLong(f[0]), Double.parseDouble(f[1]), Double.parseDouble(f[2]), num(f, 3), num(f, 4), num(f, 5), num(f, 6));
        } catch (NumberFormatException e) {
            // halve regel aan het eind
        }
    }

    private static double num(String[] f, int i) {
        return i < f.length && !f[i].isEmpty() ? Double.parseDouble(f[i]) : Double.NaN;
    }

    void add(long t, double lat, double lon, double alt, double pressureAlt, double v, double acc) {
        if (p != null && t <= p.t || acc > 80) return;
        double x = Terrain.x(lon), y = Terrain.y(lat), dt = p == null ? 0 : (t - p.t) / 1000.0, line = p == null ? 0 : Math.hypot(x - p.x, y - p.y);
        if (p != null && dt < 60 && line > 42 * dt + 12 + Math.min(Double.isNaN(acc) ? 0 : acc, 25) * 0.6) return; // sprong die niet kan
        if (first) {
            baro = !Double.isNaN(pressureAlt);
            t0 = t;
            first = false;
        }
        P q = new P();
        q.t = t;
        q.x = x;
        q.y = y;
        q.v = Double.isNaN(v) ? dt > 0 && dt < 10 ? line / dt : 0 : v;
        double z = baro ? pressureAlt : alt;
        if (dt > 30) zn = 0;
        if (!Double.isNaN(z)) zs[zn++ % zs.length] = z;
        int m = Math.min(zn, zs.length);
        double sum = 0;
        for (int i = 0; i < m; i++) sum += zs[i];
        q.z = m == 0 ? Double.NaN : sum / m;
        speed = Double.isNaN(v) ? Double.NaN : v;
        at = t;
        if (p == null) {
            p = from = q;
            ref = q.z;
            stillFrom = since = t;
            ring.add(q);
            chart();
            return;
        }
        double mv = (q.v + p.v) / 2;
        q.dist = p.dist + (dt > 4 ? line : mv > 0.8 ? mv * dt : 0);
        q.down = p.down;
        if (dt > 30) ref = q.z;
        if (q.z - ref < -STEP) {
            q.down += ref - q.z;
            ref = q.z;
        } else if (q.z - ref > STEP || Double.isNaN(ref)) ref = q.z;
        double pace = Math.max(line / dt, over(q, 3000));
        q.w = q.v <= 45 && q.v <= pace * 1.2 + 3 && !(acc > 25) ? q.v : 0;
        P old = p;
        p = q;
        ring.add(q);
        while (ring.get(head).t < t - KEEP) {
            P gone = ring.get(head++);
            if (gone.t >= from.t && state != LIFT) segTop = Math.max(segTop, gone.w);
        }
        if (head > 500) {
            ring.subList(0, head).clear();
            head = 0;
        }
        still(old, dt);
        lift(acc);
        if (state != LIFT) piste();
        chart();
    }

    /** Hoogste snelheid die drie metingen lang gehaald is; één uitschieter telt niet. */
    private double topUntil(long end) {
        double best = 0, a = 0, b = 0;
        long prev = 0;
        for (int i = Math.max(head, index(from.t)); i < ring.size(); i++) {
            P q = ring.get(i);
            if (q.t < from.t) continue;
            if (q.t > end) break;
            if (q.t - prev > 4500) a = b = 0;
            best = Math.max(best, Math.min(q.w, Math.min(a, b)));
            a = b;
            b = q.w;
            prev = q.t;
        }
        return best;
    }

    /** Snelheid uit de afstand over de laatste ms. */
    private double over(P q, long ms) {
        P back = null;
        for (int i = ring.size() - 1; i >= head; i--) {
            P o = ring.get(i);
            if (o.t < q.t - ms) break;
            back = o;
        }
        return back == null ? 0 : Math.hypot(q.x - back.x, q.y - back.y) / ((q.t - back.t) / 1000.0);
    }

    private P find(long t) {
        return ring.get(index(t));
    }

    /** Laatste meting op of voor t. */
    private int index(long t) {
        int a = head, b = ring.size() - 1;
        while (a < b) {
            int m = (a + b + 1) >>> 1;
            if (ring.get(m).t <= t) a = m;
            else b = m - 1;
        }
        return a;
    }

    /** Het stuk vanaf 'from' is een afdaling als het genoeg daalt. */
    private void close(P end) {
        if (end.t > from.t && end.down - from.down >= MIN_DROP) {
            runs++;
            drop += end.down - from.down;
            dist += end.dist - from.dist;
            top = Math.max(top, Math.max(segTop, topUntil(end.t)));
        }
        segTop = 0;
    }

    private void still(P old, double dt) {
        boolean slow = true;
        P back = null;
        for (int i = ring.size() - 1; i >= head; i--) {
            P q = ring.get(i);
            if (q.t < p.t - 15_000) break;
            back = q;
        }
        if (back == null || p.t - back.t < 10_000 || Math.hypot(p.x - back.x, p.y - back.y) >= 9 || p.v >= 1.2) slow = false;
        if (!slow && dt <= 60) {
            stillFrom = 0;
            return;
        }
        if (stillFrom == 0) stillFrom = dt > 60 ? old.t : back.t;
        if (state == LIFT || p.t - stillFrom < STOP) return;
        if (state != STIL) {
            P end = find(stillFrom);
            if (end.t >= from.t) close(end);
            last = on != null ? on : last;
            state = STIL;
            since = stillFrom;
            on = null;
        }
        from = p; // hier begint het volgende stuk
        segTop = 0;
    }

    // ------------------------------------------------------------------ lift

    private static boolean closed(String kind) {
        return kind.equals("gondola") || kind.equals("cable_car") || kind.equals("mixed_lift");
    }

    private void lift(double acc) {
        double r = LIFT_R + Math.max(0, Math.min(30, (Double.isNaN(acc) ? 10 : acc) - 10)) * 0.5;
        List<Terrain.Hit> hits = ter.hits(p.x, p.y, r, Terrain.LIFT);
        if (state == LIFT) {
            Ride me = rides.get(liftLine);
            Terrain.Hit h = beside(hits, me);
            double len = ter.length.get(liftLine), pos = h == null ? 0 : liftUp ? h.s : len - h.s;
            boolean backwards = h != null && me != null && pos < me.last - 45, arrived = h != null && pos >= len - 14;
            if (h != null && !backwards) {
                awayN = 0;
                if (me != null) me.last = Math.max(me.last, pos);
            }
            if (!arrived && h != null && !backwards) return;
            if (!arrived && ++awayN < 6) return;
            last = on;
            on = null;
            state = PISTE;
            since = p.t;
            from = p;
            segTop = 0;
            rides.clear();
            along.clear();
            return;
        }
        int best = -1;
        double score = 0;
        for (Terrain.Hit h : hits) for (int dir = 0; dir < 2; dir++) {
            double len = ter.length.get(h.line), pos = dir == 0 ? h.s : len - h.s;
            int key = h.line * 2 + dir;
            Ride q = rides.get(key);
            if (q == null || p.t - q.seen > 90_000 || pos < q.last - 45 || pos - q.last > 14 * (p.t - q.seen) / 1000.0 + 60) {
                rides.put(key, q = new Ride());
                q.rest = q.last = pos;
                q.restT = p.t;
            }
            if (pos < q.rest + 18 && q.last < q.rest + 25) { // nog in de rij
                q.rest = Math.min(q.rest, pos);
                q.restT = p.t;
                q.n = q.vn = 0;
                q.off = q.v1 = q.v2 = 0;
            }
            q.last = Math.max(q.last, pos);
            q.seen = p.t;
            q.n++;
            q.off += h.dist;
            if (p.v > 1) {
                q.vn++;
                q.v1 += p.v;
                q.v2 += p.v * p.v;
            }
            double gone = pos - q.rest, sec = Math.max(1, (p.t - q.restT) / 1000.0), pace = gone / sec, mean = q.off / q.n;
            Names.Name n = names.get(h.line);
            String kind = n == null ? "" : n.kind;
            if (pace < 0.5 || pace > (kind.equals("cable_car") ? 14 : 9) || q.n < sec * 0.7 || rose(q.restT) * (dir == 0 ? 1 : -1) < 0) continue;
            if (dir == 0 ? gone < Math.min(120, len * 0.6) || len > 400 && rose(q.restT) < 12 && gone < 300
                    : !closed(kind) || gone < len * 0.8 || mean > 16 || !even(q)) continue; // omlaag: pas zeker aan het eind, skiën onder de kabel is geen lift
            double s = gone - mean * 14 - (dir == 0 ? 0 : 150);
            if (best < 0 || s > score) {
                best = key;
                score = s;
            }
        }
        for (Iterator<Ride> i = rides.values().iterator(); i.hasNext(); ) if (p.t - i.next().seen > 90_000) i.remove();
        if (best < 0) return;
        Ride q = rides.get(best);
        P end = find(q.restT);
        if (end.t >= from.t) close(end);
        lifts++;
        liftLine = best >> 1;
        liftUp = (best & 1) == 0;
        last = on != null ? on : last;
        on = names.get(liftLine);
        state = LIFT;
        since = q.restT;
        awayN = 0;
        double at = q.last;
        rides.clear();
        Ride me = new Ride();
        me.last = at;
        rides.put(liftLine, me);
        next = null;
    }

    /** Een bak hangt met een vaste snelheid aan de kabel; een skiër niet. */
    private static boolean even(Ride q) {
        if (q.vn == 0) return false;
        double m = q.v1 / q.vn;
        return Math.sqrt(Math.max(0, q.v2 / q.vn - m * m)) / m <= 0.3;
    }

    /** De lift waar hij in zit. Lopen er twee naast elkaar, dan wint de kabel waar hij het dichtst bij hangt. */
    private Terrain.Hit beside(List<Terrain.Hit> hits, Ride me) {
        Terrain.Hit h = null;
        double most = 0;
        for (Terrain.Hit q : hits) {
            double[] a = along.get(q.line);
            if (a == null) along.put(q.line, a = new double[2]);
            a[0] += q.dist;
            a[1]++;
            most = Math.max(most, a[1]);
            if (q.line == liftLine) h = q;
        }
        double[] own = along.get(liftLine);
        for (Terrain.Hit q : hits) {
            double[] a = along.get(q.line);
            if (q.line == liftLine || a[1] < most * 0.8) continue;
            double len = ter.length.get(q.line), left = liftUp ? len - q.s : q.s, mine = h == null ? 0 : liftUp ? ter.length.get(liftLine) - h.s : h.s;
            boolean ends = mine < 20 && left > 150 && p.v > 1.5; // de andere kabel gaat hier nog door
            if (ends || own == null || a[0] / a[1] + 1.5 < own[0] / own[1]) {
                liftLine = q.line;
                on = names.get(liftLine);
                if (me != null) {
                    rides.put(liftLine, me);
                    me.last = liftUp ? q.s : len - q.s;
                }
                own = a;
                h = q;
            }
        }
        return h;
    }

    private double rose(long since) {
        P a = find(since);
        return p.z - a.z == p.z - a.z ? p.z - a.z : 0;
    }

    // ------------------------------------------------------------------ piste

    private void piste() {
        if (state == STIL) {
            if (p.v < 1.5 || Math.hypot(p.x - from.x, p.y - from.y) < 25) return;
            state = PISTE;
            since = p.t;
        }
        Names.Name best = null;
        double bd = 1e9, own = 1e9;
        for (Terrain.Hit h : ter.hits(p.x, p.y, RUN_R, Terrain.RUN)) {
            Names.Name n = names.get(h.line);
            if (n == null) continue;
            double d = h.dist + (n.num.isEmpty() ? 8 : 0);
            if (n.same(on)) own = Math.min(own, d);
            if (d < bd) {
                bd = d;
                best = n;
            }
        }
        if (best == null ? on == null : best.same(on) || own < bd + 12) {
            hold = 0;
            return;
        }
        if (best == null ? next == null && hold > 0 : best.same(next)) hold++;
        else hold = 1;
        next = best;
        if (hold > 6 || on == null) {
            on = best;
            hold = 0;
        }
    }

    // ------------------------------------------------------------------ uitkomst

    private void chart() {
        if (Double.isNaN(p.z) || !profile.isEmpty() && p.t - profileT < EVERY) return;
        profileT = p.t;
        profile.add(new float[]{(p.t - t0) / 60_000f, (float) p.z});
    }

    /** Je spoor van de laatste kilometer of zo, {x, y} zoals in Terrain, oud naar nieuw. */
    List<double[]> trail() {
        List<double[]> out = new ArrayList<>();
        double way = 0;
        for (int i = ring.size() - 1; i >= head && way < 1400; i--) {
            P q = ring.get(i);
            double[] l = out.isEmpty() ? null : out.get(out.size() - 1);
            double d = l == null ? 99 : Math.hypot(l[0] - q.x, l[1] - q.y);
            if (d < 8) continue;
            if (l != null) way += d;
            out.add(new double[]{q.x, q.y});
        }
        java.util.Collections.reverse(out);
        return out;
    }

    /** Een halve skidag met ronde cijfers, voor het voorbeeld in de Toestelcheck. */
    void sample(long now) {
        runs = 12;
        lifts = 13;
        drop = 4512;
        dist = 22_600;
        top = 72 / 3.6;
        double[] z = {630, 1980, 1430, 2095, 1650, 2095, 1770, 2278, 1500, 1990, 1500, 2250, 1650, 2060, 1890};
        for (int i = 0; i < 225; i++) {
            double f = i / 225.0 * (z.length - 1), k = f - (int) f;
            k = k * k * (3 - 2 * k);
            profile.add(new float[]{i, (float) (z[(int) f] * (1 - k) + z[(int) f + 1] * k + 14 * Math.sin(i * 1.7))});
        }
        t0 = now - 13_500_000;
        first = false;
    }

    private boolean going() { return p != null && state != LIFT && p.down - from.down >= MIN_DROP; }

    int runs() { return runs + (going() ? 1 : 0); }
    int lifts() { return lifts; }
    double drop() { return drop + (going() ? p.down - from.down : 0); }
    double dist() { return dist + (going() ? p.dist - from.dist : 0); }
    /** m/s */
    double top() { return Math.max(top, going() ? Math.max(segTop, topUntil(p.t)) : 0); }
}
