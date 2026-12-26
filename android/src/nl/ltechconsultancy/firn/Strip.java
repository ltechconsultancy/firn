package nl.ltechconsultancy.firn;

import java.util.ArrayList;
import java.util.List;

/**
 * Wat er in de kaartstrook staat: jij, de lijn (de route voor je, of je spoor achter je) en de kant op die rechts is.
 * De strook is breed en laag, dus de rijrichting wijst altijd naar rechts. Pure Java, meters zoals in Terrain; NoteArt tekent.
 */
final class Strip {
    /** De hele route, één keer doorgegeven door de pagina: "lat,lon;lat,lon" in graden x 1e5. */
    static final class Line {
        final double[] x, y, s;

        Line(String text) {
            String[] p = text.isEmpty() ? new String[0] : text.split(";");
            x = new double[p.length];
            y = new double[p.length];
            s = new double[p.length];
            for (int i = 0; i < p.length; i++) {
                int c = p[i].indexOf(',');
                y[i] = Terrain.y(Integer.parseInt(p[i].substring(0, c)) / 1e5);
                x[i] = Terrain.x(Integer.parseInt(p[i].substring(c + 1)) / 1e5);
                s[i] = i == 0 ? 0 : s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
            }
        }

        /** Punt op zoveel meter langs de lijn. */
        double[] at(double m) {
            int i = 1;
            while (i < s.length - 1 && s[i] < m) i++;
            double l = s[i] - s[i - 1], f = l == 0 ? 0 : Math.max(0, Math.min(1, (m - s[i - 1]) / l));
            return new double[]{x[i - 1] + (x[i] - x[i - 1]) * f, y[i - 1] + (y[i] - y[i - 1]) * f};
        }
    }

    final double x, y, right, span, me;   // jij; richting die rechts is (radialen); breedte in meter; jouw plek in de strook, 0..1
    final List<double[]> line;            // {x, y}
    double[] turn;                        // hier afslaan, met dit bordje
    String color = "", num = "";

    private Strip(double x, double y, double right, double span, double me, List<double[]> line) {
        this.x = x;
        this.y = y;
        this.right = right;
        this.span = span;
        this.me = me;
        this.line = line;
    }

    String key() { return Math.round(x / 8) + "," + Math.round(y / 8) + "," + Math.round(right * 18 / Math.PI) + "," + Math.round(span); }

    /** Meter over de grond per meter over de strook: waar komt (px, py)? {langs, dwars}, met 0 bij jou, dwars omhoog. */
    double[] at(double px, double py) {
        double dx = px - x, dy = py - y, c = Math.cos(right), s = Math.sin(right);
        return new double[]{dx * c + dy * s, dy * c - dx * s};
    }

    /** Op stappen van 10 graden, dan draait de strook niet bij elke meting. */
    private static double dir(double dx, double dy) { return Math.round(Math.atan2(dy, dx) * 18 / Math.PI) * Math.PI / 18; }

    /** De route: 'along' meter gedaan, over 'm' meter afslaan. */
    static Strip route(Line l, double lat, double lon, double along, double m, String color, String num) {
        if (l == null || l.x.length < 2 || !(along >= 0)) return null;
        double span = m == m ? Math.max(500, Math.min(1500, Math.ceil(m * 1.7 / 100) * 100)) : 900;
        double[] me = l.at(along), far = l.at(along + (m > 60 && m < span ? m : span * 0.5));
        double x = lat == lat ? Terrain.x(lon) : me[0], y = lat == lat ? Terrain.y(lat) : me[1];
        if (Math.hypot(x - me[0], y - me[1]) < 40) { // op de lijn tekenen, gps zwabbert
            x = me[0];
            y = me[1];
        }
        List<double[]> p = new ArrayList<>();
        double from = along - span * 0.5, to = along + span * 1.6;
        p.add(l.at(from));
        for (int i = 0; i < l.x.length; i++) if (l.s[i] > from && l.s[i] < to) p.add(new double[]{l.x[i], l.y[i]});
        p.add(l.at(to));
        Strip s = new Strip(x, y, dir(far[0] - x, far[1] - y), span, 0.22, p);
        if (m == m && m < span) {
            s.turn = l.at(along + m);
            s.color = color;
            s.num = num;
        }
        return s;
    }

    /** Je spoor van de laatste minuten, oud naar nieuw. Te kort: niets. */
    static Strip trail(List<double[]> p) {
        if (p.size() < 5) return null;
        double[] me = p.get(p.size() - 1), from = p.get(0);
        for (int i = p.size() - 1; i >= 0; i--) {
            from = p.get(i);
            if (Math.hypot(from[0] - me[0], from[1] - me[1]) > 450) break;
        }
        double d = Math.hypot(from[0] - me[0], from[1] - me[1]);
        if (d < 80) return null;
        return new Strip(me[0], me[1], dir(me[0] - from[0], me[1] - from[1]), 900, 0.72, p);
    }
}
