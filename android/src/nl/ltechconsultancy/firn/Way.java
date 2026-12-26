package nl.ltechconsultancy.firn;

/**
 * Aanloop van de navigatie: op weg naar het begin, in de auto, in het hotel of lopend. Beslist alleen hoe vaak de gps nodig is.
 * Dicht bij het begin of bij een lift of piste elke seconde, verder weg losse controlepunten die altijd op tijd zijn voor een auto.
 * Pure Java, getest op de JVM. Of je er bent, en wanneer de opname begint, zegt de pagina (web/js/aanloop.js). 'now' = elapsedRealtime in ms.
 */
final class Way {
    static final class Goal {
        final double lat, lon;
        final String label;
        final long until; // UTC: daarna heeft wachten geen zin meer

        Goal(double lat, double lon, String label, long until) {
            this.lat = lat;
            this.lon = lon;
            this.label = label;
            this.until = until;
        }
    }

    private static final long S = 1000;
    static final double GOAL = 1200, LINE = 300, SAME = 40, GOOD_ACC = 50;
    static final long LOOK = 45 * S, STILL = 120 * S, STILL_WAIT = 30 * S, SEEN = 10 * S, MAX = 300 * S;

    final Goal goal;
    boolean gps;
    long wakeAt;

    private final Terrain ter;
    private boolean visible;
    private long goodAt;                       // laatste goede meting, of het begin van het kijken
    private double ax = Double.NaN, ay;        // hier staat hij sinds stillAt
    private long stillAt;
    private int misses;

    Way(Goal goal, Terrain ter, boolean visible, long now) {
        this.goal = goal;
        this.ter = ter;
        this.visible = visible;
        look(now);
    }

    private void look(long now) {
        gps = true;
        goodAt = now;
        wakeAt = now + LOOK;
    }

    private void rest(long ms, long now) {
        gps = false;
        wakeAt = now + (visible ? Math.min(SEEN, ms) : ms);
    }

    void visible(boolean v, long now) {
        if (v && !visible && !gps) look(now);
        visible = v;
    }

    void tick(long now) {
        if (gps && now - goodAt >= LOOK) rest(Math.min(MAX, ++misses * 60 * S), now); // binnen, of in een tunnel
        else if (!gps && now >= wakeAt) look(now);
        else if (gps) wakeAt = goodAt + LOOK;
    }

    void fix(double lat, double lon, double v, double acc, long now) {
        if (!(acc <= GOOD_ACC)) return;
        misses = 0;
        goodAt = now;
        double x = Terrain.x(lon), y = Terrain.y(lat), d = Math.hypot(x - Terrain.x(goal.lon), y - Terrain.y(goal.lat));
        if (!(Math.hypot(x - ax, y - ay) <= SAME + acc / 2)) {
            ax = x;
            ay = y;
            stillAt = now;
        }
        if (d < GOAL || ter.near(x, y, LINE, Terrain.LIFT) || ter.near(x, y, LINE, Terrain.RUN)) {
            if (now - stillAt >= STILL) rest(now - stillAt >= 5 * STILL ? 2 * STILL_WAIT : STILL_WAIT, now);
            else if (!gps) look(now);
            else wakeAt = now + LOOK;
            return;
        }
        // hoe lang duurt het minstens tot een van beide dichtbij is? Ook wie nu stilstaat kan zo wegrijden.
        double left = Math.min(d - GOAL, ter.far(x, y) - LINE), speed = v == v ? Math.max(14, v * 1.3) : 35;
        rest((long) Math.max(20 * S, Math.min(MAX, left / speed * S)), now);
    }
}
