package nl.ltechconsultancy.firn;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Waar lopen liften, pisten en wegen (web/data/terrein.txt uit tools/terrein.mjs). Pure Java. Alles in meters. */
final class Terrain {
    static final int LIFT = 0, RUN = 1, ROAD = 2;
    private static final double LAT0 = 47.2, LON0 = 11.85, MY = 111_195, MX = MY * Math.cos(LAT0 * Math.PI / 180);
    private static final double CELL = 250;

    static double x(double lon) { return (lon - LON0) * MX; }
    static double y(double lat) { return (lat - LAT0) * MY; }
    static double lon(double x) { return x / MX + LON0; }
    static double lat(double y) { return y / MY + LAT0; }

    static final class Hit {
        int line;
        double dist, s; // afstand tot de lijn, en hoe ver langs de lijn
    }

    private final List<float[]> seg = new ArrayList<>(); // x1, y1, x2, y2, s
    private final List<Integer> of = new ArrayList<>();
    private final List<Integer> kind = new ArrayList<>();
    final List<Double> length = new ArrayList<>();
    private final Map<Long, int[]> grid = new HashMap<>();

    static Terrain read(InputStream in) throws IOException {
        Terrain t = new Terrain();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.US_ASCII))) {
            for (String l; (l = r.readLine()) != null; ) {
                String[] p = l.split(" ");
                if (p.length < 5) continue;
                int k = l.charAt(0) == 'L' ? LIFT : l.charAt(0) == 'R' ? RUN : ROAD;
                int id = t.kind.size();
                t.kind.add(k);
                long la = 0, lo = 0;
                double px = 0, py = 0, s = 0;
                for (int i = 1; i + 1 < p.length; i += 2) {
                    la += Long.parseLong(p[i]);
                    lo += Long.parseLong(p[i + 1]);
                    double qx = x(lo / 1e5), qy = y(la / 1e5);
                    if (i > 1) {
                        t.add(id, px, py, qx, qy, s);
                        s += Math.hypot(qx - px, qy - py);
                    }
                    px = qx;
                    py = qy;
                }
                t.length.add(s);
            }
        }
        return t;
    }

    private void add(int id, double x1, double y1, double x2, double y2, double s) {
        int n = seg.size();
        seg.add(new float[]{(float) x1, (float) y1, (float) x2, (float) y2, (float) s});
        of.add(id);
        for (long u = c(Math.min(x1, x2)); u <= c(Math.max(x1, x2)); u++) {
            for (long v = c(Math.min(y1, y2)); v <= c(Math.max(y1, y2)); v++) {
                int[] a = grid.get(key(u, v));
                int[] b = a == null ? new int[1] : java.util.Arrays.copyOf(a, a.length + 1);
                b[b.length - 1] = n;
                grid.put(key(u, v), b);
            }
        }
    }

    private static long c(double v) { return (long) Math.floor(v / CELL); }
    private static long key(long u, long v) { return u * 1_000_003L + v; }

    /** Per lijn van deze soort binnen r het dichtstbijzijnde punt. */
    List<Hit> hits(double x, double y, double r, int k) {
        List<Hit> out = new ArrayList<>();
        for (long u = c(x - r); u <= c(x + r); u++) {
            for (long v = c(y - r); v <= c(y + r); v++) {
                int[] a = grid.get(key(u, v));
                if (a == null) continue;
                for (int i : a) {
                    if (kind.get(of.get(i)) != k) continue;
                    float[] q = seg.get(i);
                    double f = along(q, x, y), d = Math.hypot(q[0] + (q[2] - q[0]) * f - x, q[1] + (q[3] - q[1]) * f - y);
                    if (d > r) continue;
                    Hit h = null;
                    for (Hit o : out) if (o.line == of.get(i)) h = o;
                    if (h == null) out.add(h = new Hit());
                    else if (h.dist <= d) continue;
                    h.line = of.get(i);
                    h.dist = d;
                    h.s = q[4] + f * Math.hypot(q[2] - q[0], q[3] - q[1]);
                }
            }
        }
        return out;
    }

    interface Seg { void on(int line, float x1, float y1, float x2, float y2); }

    /** Alle stukjes van deze soort in de buurt, elk één keer. */
    void each(double x, double y, double r, int k, Seg to) {
        java.util.BitSet seen = new java.util.BitSet(seg.size());
        for (long u = c(x - r); u <= c(x + r); u++) for (long v = c(y - r); v <= c(y + r); v++) {
            int[] a = grid.get(key(u, v));
            if (a != null) for (int i : a) if (kind.get(of.get(i)) == k && !seen.get(i)) {
                seen.set(i);
                float[] q = seg.get(i);
                to.on(of.get(i), q[0], q[1], q[2], q[3]);
            }
        }
    }

    /** De punten van één lijn. */
    List<double[]> points(int line) {
        List<double[]> out = new ArrayList<>();
        for (int i = 0; i < seg.size(); i++) if (of.get(i) == line) {
            float[] q = seg.get(i);
            if (out.isEmpty()) out.add(new double[]{q[0], q[1]});
            out.add(new double[]{q[2], q[3]});
        }
        return out;
    }

    boolean near(double x, double y, double r, int k) {
        return !hits(x, y, r, k).isEmpty();
    }

    /** Afstand tot de dichtstbijzijnde lift of piste. Loopt alles langs: alleen af en toe gebruiken. */
    double far(double x, double y) { return nearest(x, y).dist; }

    /** Zelfde, met erbij welke lift of piste het is (line = -1: geen). */
    Hit nearest(double x, double y) {
        Hit h = new Hit();
        h.line = -1;
        h.dist = 1e9;
        for (int i = 0; i < seg.size(); i++) {
            if (kind.get(of.get(i)) == ROAD) continue;
            float[] q = seg.get(i);
            double f = along(q, x, y);
            double d = Math.hypot(q[0] + (q[2] - q[0]) * f - x, q[1] + (q[3] - q[1]) * f - y);
            if (d >= h.dist) continue;
            h.dist = d;
            h.line = of.get(i);
        }
        return h;
    }

    private static double along(float[] q, double x, double y) {
        double dx = q[2] - q[0], dy = q[3] - q[1], l = dx * dx + dy * dy;
        return l == 0 ? 0 : Math.max(0, Math.min(1, ((x - q[0]) * dx + (y - q[1]) * dy) / l));
    }
}
