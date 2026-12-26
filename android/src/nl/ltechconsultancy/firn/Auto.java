package nl.ltechconsultancy.firn;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

/**
 * Beslist wanneer er opgenomen wordt: wacht -> neemt op <-> pauze -> dag klaar (weer wacht). Pure Java, getest op de JVM.
 *
 * De service geeft metingen, beweging en de klok door en volgt daarna de velden 'gps', 'coarse', 'motion', 'quick' en 'wakeAt'
 * en de lijst 'events'. Bij twijfel doorgaan met opnemen. 'now' = elapsedRealtime, 't' = UTC, allebei in ms.
 */
final class Auto {
    static final int WACHT = 0, OPNEMEN = 1, PAUZE = 2;
    static final int START = 0, PAUSE = 1, RESUME = 2, STILL_HERE = 3, DONE = 4, MOVED = 5;

    static final class Event {
        int type;
        long from, to; // UTC
    }

    private static final long S = 1000, MIN = 60_000L, NEVER = Long.MAX_VALUE / 4;
    /** Zo dicht bij een lift of piste gaat de gps echt meekijken; verderop alleen losse controlepunten. */
    static final double NEAR = 150, LEAVE = 300, AWAY = 1000;
    static final double LIFT_R = 45, RUN_R = 35, ROAD_R = 15, SAME = 40;
    static final long STILL_WAIT = 3, STILL = 5, STILL_LONG = 45; // minuten
    static final int EVENING = 17 * 60 + 30, NIGHT = 22 * 60 + 30, MORNING = 6 * 60;
    static final long QUIET_EVENING = 60 * MIN, BEFORE = 3 * MIN, AFTER = 3 * MIN;
    /** Slechter dan dit telt niet als plek. */
    static final double GOOD_ACC = 50, SURE_ACC = 35;

    // ---- wat de service nu moet doen
    int state = WACHT;
    boolean gps, coarse;
    boolean motion, quick;   // seintje bij echt verplaatsen, en bij elke beweging
    long wakeAt = NEVER;
    final List<Event> events = new ArrayList<>();

    // ---- voor het scherm en de melding
    long since;              // UTC, sinds wanneer deze toestand
    long leftAt;             // UTC, toen het seintje kwam waarna hij echt vertrokken bleek; 0 = gezien op een controlepunt
    double pauseLat, pauseLon;

    private final Terrain ter;
    private final boolean sensor;  // is er een bewegingssensor die de telefoon wakker maakt?
    private boolean enabled, navigating;
    private long restUntil;        // UTC: met de hand gestopt, morgen weer

    Auto(Terrain ter, boolean sensor) {
        this.ter = ter;
        this.sensor = sensor;
    }

    // ------------------------------------------------------------------ van buiten

    /** Schakelaar Automatisch. rest: tot dan (UTC) niet uit zichzelf beginnen. */
    void enable(boolean on, long rest, long now, long t) {
        boolean first = on && !enabled;
        enabled = on;
        restUntil = rest;
        if (state == WACHT && first) toWait(now, t, true);
        tick(now, t);
    }

    void navigating(boolean on, long now, long t) {
        navigating = on;
        if (on && state == PAUZE) resume(t);
        tick(now, t);
    }

    /** Met de hand gestart, of een opname die al liep. seen: er is al geskied, dus de dag mag vanzelf klaar zijn. */
    void started(boolean seen, long now, long t) {
        state = OPNEMEN;
        since = t;
        gps = true;
        coarse = false;
        fresh(now);
        this.seen = seen;
        firstSki = seen ? 0 : NEVER;
        lastSki = t;
        tick(now, t);
    }

    /** Met de hand gestopt. */
    void stopped(long now, long t) {
        if (enabled) restUntil = nextMorning(t);
        toWait(now, t, false);
        tick(now, t);
    }

    long rest() { return restUntil; }

    /** Zo lang mag je na de tik op Pauze nog rustig verder lopen, de hut in. */
    static final long WALK_IN = 3 * MIN;

    boolean canPause() { return state == OPNEMEN && sensor && !navigating && goodT > 0; }

    /** Knop Pauze: dezelfde pauze als vanzelf, dus ook vanzelf weer verder. false = kan nu niet. */
    boolean pauseNow(long now, long t) {
        if (!canPause()) return false;
        pauseAt(t, gx, gy, now, t);
        walkIn = now + WALK_IN;
        tick(now, t);
        return true;
    }

    /** Knop Verder. */
    void resumeNow(long now, long t) {
        if (state == PAUZE) resume(t);
        tick(now, t);
    }

    /** De plek van de pauze schoof mee met iemand die de hut in liep; de service heeft het stukje ertussen al ingevuld. */
    void anchored() {
        pauseLat = Terrain.lat(py);
        pauseLon = Terrain.lon(px);
    }

    static long nextMorning(long t) {
        int m = minute(t);
        return t + ((m < 5 * 60 ? 5 * 60 : 29 * 60) - m) * MIN;
    }

    /** Minuten sinds middernacht op de telefoon. */
    static int minute(long t) {
        return (int) Math.floorMod((t + TimeZone.getDefault().getOffset(t)) / MIN, 1440L);
    }

    private static boolean night(long t) {
        int m = minute(t);
        return m >= NIGHT || m < MORNING;
    }

    private void emit(int type, long from, long to) {
        Event e = new Event();
        e.type = type;
        e.from = from;
        e.to = to;
        events.add(e);
    }

    // ------------------------------------------------------------------ beweging en klok

    /** real: echt verplaatst (significant motion), anders alleen bewogen. */
    void motion(boolean real, long now, long t) {
        moved = true;
        lastMotion = now;
        if (state == PAUZE && !gps && (real || now >= holdUntil)) {
            look(now);
            byMotion = true;
            leftAt = t;
        }
        tick(now, t);
    }

    void tick(long now, long t) {
        if (state != WACHT && over(t)) {
            emit(DONE, firstSki <= 0 || firstSki == NEVER ? 0 : firstSki - BEFORE, lastSki + AFTER);
            toWait(now, t, false);
        }
        quick = false;
        if (state == WACHT) waiting(now, t);
        else if (state == PAUZE) pausing(now, t);
        else recording(now, t);
    }

    // ------------------------------------------------------------------ wacht

    private boolean moved;
    private long nextCheck, lookSince, lookGood, lastMotion = -NEVER, coarseSince;
    private double dist = 1e9;       // laatst bekende afstand tot een lift of piste
    private int out, misses, fails;
    private boolean around;          // in deze kijkbeurt al vlak bij een lift of piste geweest
    private long stillAt = -NEVER;
    private double stillX = Double.NaN, stillY; // hier stond hij stil; een beetje draaien is geen vertrek

    private void toWait(long now, long t, boolean checkNow) {
        state = WACHT;
        since = t;
        gps = coarse = false;
        moved = checkNow;
        nextCheck = checkNow ? now : now + 60 * S;
        stillX = Double.NaN;
        misses = fails = 0;
        fresh(now);
        seen = false;
    }

    private void look(long now) {
        gps = true;
        coarse = false;
        lookSince = lookGood = now;
        got = around = byMotion = false;
        leftAt = 0;
        out = 0;
        bins.clear();
        rides.clear();
        track.clear();
    }

    private void waiting(long now, long t) {
        if (!enabled) {
            gps = coarse = motion = false;
            wakeAt = NEVER;
            return;
        }
        long quiet = Math.max(restUntil - t, night(t) ? (Math.floorMod(MORNING - minute(t), 1440)) * MIN : 0);
        if (quiet > 0) {
            gps = coarse = motion = false;
            moved = true; // 's ochtends meteen een keer kijken waar we zijn
            nextCheck = now;
            wakeAt = now + quiet + S;
            return;
        }
        if (coarse && now - coarseSince >= 10 * S) { // geen grove plek te krijgen
            coarse = false;
            look(now);
        }
        if (gps && now - lookGood >= 60 * S) { // geen ontvangst: binnen, of in een dalstation
            gps = false;
            boolean close = dist < 500;
            nextCheck = now + (close && misses < 5 ? 45 * S : 180 * S);
            moved = close && misses++ < 5;
        }
        if (!gps && !coarse) {
            boolean day = minute(t) < EVENING;
            // Vlak bij een lift ook zonder seintje: in de rij staan en dan zweven merkt de sensor misschien niet.
            boolean queue = dist == 0 && now - stillAt < 20 * MIN;
            long due = moved || !sensor ? nextCheck : queue ? Math.max(nextCheck, lookGood + 60 * S)
                    : day && dist < 20_000 ? Math.max(nextCheck, lookSince + 15 * MIN) : NEVER;
            if (now >= due) {
                boolean m = moved;
                moved = false;
                if (dist > 3000) {
                    coarse = true;
                    coarseSince = now;
                } else {
                    look(now);
                    byMotion = m;
                }
            } else {
                motion = sensor;
                wakeAt = due;
                return;
            }
        }
        motion = false;
        wakeAt = coarse ? coarseSince + 10 * S : lookGood + 60 * S;
    }

    /** Volgende controlepunt: op tijd om er bij de lift te zijn, ook met de skibus. */
    private void checkLater(double d, double v, long now, boolean moving) {
        gps = coarse = false;
        dist = d;
        double max = d > 20_000 ? 900 : 300;
        nextCheck = now + (long) (Math.max(25, Math.min(max, (d - NEAR) / Math.max(5, v * 1.2))) * S);
        moved = moving;
    }

    /** Grove plek (netwerk) of een meting die een andere app vroeg. */
    void coarseFix(double lat, double lon, double acc, long now, long t) {
        if (state != WACHT || !enabled || gps) return;
        double d = Math.max(0, ter.far(Terrain.x(lon), Terrain.y(lat)) - acc);
        boolean asked = coarse;
        if (d > 1500) {
            if (asked || d < dist) checkLater(d, 15, now, moved);
        } else if (asked || dist > 3000 && now >= nextCheck) {
            dist = d;
            look(now);
        }
        tick(now, t);
    }

    private void waitFix(double x, double y, double v, double acc, long now, long t) {
        double d = ter.near(x, y, LEAVE, Terrain.LIFT) || ter.near(x, y, LEAVE, Terrain.RUN) ? 0 : ter.far(x, y);
        boolean near = ter.near(x, y, NEAR, Terrain.LIFT) || ter.near(x, y, NEAR, Terrain.RUN);
        misses = 0;
        dist = near ? 0 : Math.max(d, NEAR);
        around |= near;
        if (ski()) {
            state = OPNEMEN;
            since = t;
            emit(START, skiFrom - BEFORE, 0);
            firstSki = skiFrom;
            lastSki = t;
            seen = true;
                return;
        }
        if (!around && !near || d > 0) {
            if (++out >= 3 || !around) {
                checkLater(d > 0 ? d : NEAR + 125, v, now, v > 1.5);
                return;
            }
        } else {
            out = 0;
        }
        // hier stond hij net ook al stil: niet blijven kijken
        boolean same = stillX == stillX && Math.hypot(x - stillX, y - stillY) < SAME + acc / 2;
        if (!same) {
            stillX = Double.NaN;
            fails = 0;
        }
        boolean slow = same && byMotion && Math.hypot(x - stillX, y - stillY) > 12; // schuifelt naar het poortje?
        if (same && fast == 0 && now - firstGood > (slow ? 60 : byMotion ? 20 : 4) * S || still(STILL_WAIT, t)) {
            if (!same) {
                stillX = meanX;
                stillY = meanY;
                stillAt = now;
            }
            gps = false;
            moved = false;
            fails++;
            nextCheck = now + Math.min(60, 20L * Math.max(0, fails - 2)) * S;
        }
    }

    // ------------------------------------------------------------------ alles wat een meting is

    private boolean got;
    private long goodAt, goodT;      // laatste goede meting
    private double gx, gy;

    /** Een gps-meting. In de stand OPNEMEN is hij al weggeschreven, anders bewaart de service hem tot START of RESUME. */
    void fix(long t, double lat, double lon, double alt, double v, double acc, long now) {
        double x = Terrain.x(lon), y = Terrain.y(lat);
        boolean good = acc <= GOOD_ACC;
        if (good) {
            if (acc <= SURE_ACC) evidence(t, x, y, alt);
            else liftNow = pisteNow = false;
            bin(t, x, y, acc);
            fast = v >= 1 && acc <= 20 ? fast + 1 : 0; // binnen zegt de snelheid niets
            if (fast >= 3) walkedT = t;
            gx = x;
            gy = y;
            goodAt = now;
            goodT = t;
            lookGood = now;
            if (!got) {
                got = true;
                firstGood = now;
            }
            if (state == WACHT) waitFix(x, y, v, acc, now, t);
            else if (state == PAUZE) pauseFix(x, y, v, acc, now, t);
            else recordFix(x, y, acc <= SURE_ACC, t);
        }
        if (good || now >= wakeAt) tick(now, t);
    }

    // ------------------------------------------------------------------ neemt op

    private boolean seen;            // er is echt geskied of een lift genomen
    private long firstSki = NEVER, lastSki, awaySince;

    private void fresh(long now) {
        bins.clear();
        rides.clear();
        track.clear();
        liftNow = pisteNow = false;
        goodAt = now;
        goodT = 0;
        awaySince = 0;
        got = false;
    }

    private void recordFix(double x, double y, boolean sure, long t) {
        if (sure && (ski() || dropping(x, y))) {
            if (!seen) firstSki = skiFrom;
            seen = true;
            lastSki = t;
        }
        if (t % 10_000 < 1000) { // kost wat, hoeft niet elke seconde
            boolean here = ter.near(x, y, AWAY, Terrain.LIFT) || ter.near(x, y, AWAY, Terrain.RUN);
            if (here) awaySince = 0;
            else if (awaySince == 0) awaySince = t;
        }
    }

    private boolean over(long t) {
        if (!enabled || navigating || !seen) return false;
        int m = minute(t);
        if ((m >= EVENING || m < MORNING) && t - lastSki >= QUIET_EVENING) return true;
        return awaySince > 0 && t - awaySince >= (m < 15 * 60 ? 30 : 10) * MIN && t - lastSki >= 10 * MIN;
    }

    private void recording(long now, long t) {
        gps = true;
        coarse = motion = false;
        wakeAt = now + MIN;
        if (!sensor) return; // zonder bewegingssensor geen pauze: liever stroom dan een gemiste afdaling
        boolean blind = goodT > 0 && now - goodAt >= 10 * MIN;
        double x = blind ? gx : meanX(t), y = blind ? gy : meanY;
        if (x != x) return;
        long need = !enabled || navigating || onLift(x, y) ? STILL_LONG : STILL;
        if (blind ? now - goodAt < Math.max(10, need) * MIN : !still(need, t)) return;
        pauseAt(blind ? goodT : t - need * MIN, blind ? gx : meanX, blind ? gy : meanY, now, t);
        pausing(now, t);
    }

    private void pauseAt(long from, double x, double y, long now, long t) {
        state = PAUZE;
        since = from;
        px = x;
        py = y;
        pauseLat = Terrain.lat(py);
        pauseLon = Terrain.lon(px);
        gps = false;
        fails = 0;
        walkIn = 0;
        holdUntil = now;
        nextCheck = now + interval(t);
        emit(PAUSE, since, 0);
    }

    /** Een stilstaande lift is geen pauze. Vlak bij het dal- of bergstation wel: daar staan ook de hutten. */
    private boolean onLift(double x, double y) {
        for (Terrain.Hit h : ter.hits(x, y, LIFT_R, Terrain.LIFT)) {
            if (h.s > 80 && h.s < ter.length.get(h.line) - 80) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ pauze

    private double px, py;
    private long holdUntil, firstGood, walkIn;
    private int away;
    private boolean byMotion, creeping; // creeping: een klein stukje weg, nog even aanzien

    private long interval(long t) {
        long d = t - since;
        return !sensor ? MIN : d < 30 * MIN ? 2 * MIN : d < 120 * MIN ? 5 * MIN : 10 * MIN;
    }

    private void pausing(long now, long t) {
        long look = (byMotion ? 20 : 4) * S; // na een seintje even aanzien, op de klok alleen een controlepunt
        if (gps && (got ? now - firstGood >= (creeping ? 60 * S : look) && away == 0 : now - lookSince >= 45 * S)) {
            gps = false; // nog steeds hier
            if (byMotion) fails++;
            away = 0;
            holdUntil = now + (fails < 2 ? 0 : Math.min(60, 15L * (fails - 1)) * S);
            nextCheck = now + interval(t);
            emit(STILL_HERE, 0, t);
        }
        if (!gps && now >= nextCheck) look(now);
        coarse = false;
        motion = !gps;
        quick = motion && now >= holdUntil;
        if (now - lastMotion > 10 * MIN) fails = 0;
        wakeAt = gps ? got ? firstGood + (creeping ? 60 * S : look) : lookSince + 45 * S : quick ? nextCheck : Math.min(nextCheck, holdUntil);
    }

    private void pauseFix(double x, double y, double v, double acc, long now, long t) {
        double d = Math.hypot(x - px, y - py);
        if (now < walkIn && d < LEAVE && !(v >= 2.5)) { // net zelf op Pauze getikt en nog aan het lopen
            if (acc <= 25 && d > 25) {
                px = x;
                py = y;
                emit(MOVED, 0, t);
            }
            away = 0;
            return;
        }
        boolean gone = acc <= 35 && (d > 35 + acc || v >= 2 && d > 15);
        away = gone ? away + 1 : 0;
        creeping = acc <= 20 && d > 12;
        if (away >= 2) resume(t);
    }

    private void resume(long t) {
        state = OPNEMEN;
        since = t;
        away = 0;
        gps = true;
        goodT = 0;
        bins.clear();
        track.clear();
        awaySince = 0;
        emit(RESUME, 0, 0);
    }

    // ------------------------------------------------------------------ sta ik stil?

    /** Gemiddelde plek per minuut: binnen springt de gps, maar het gemiddelde blijft op zijn plek. */
    private final List<double[]> bins = new ArrayList<>(); // minuut, som x, som y, gewicht, aantal
    private double meanX, meanY;
    private int fast;
    private long walkedT;

    private void bin(long t, double x, double y, double acc) {
        long m = t / MIN;
        double[] b = bins.isEmpty() ? null : bins.get(bins.size() - 1);
        if (b == null || b[0] != m) {
            bins.add(b = new double[]{m, 0, 0, 0, 0});
            if (bins.size() > STILL_LONG + 2) bins.remove(0);
        }
        double w = 1 / Math.max(3, acc);
        b[1] += x * w;
        b[2] += y * w;
        b[3] += w;
        b[4]++;
    }

    private double meanX(long t) {
        return mean(STILL, 0.6, t) ? meanX : Double.NaN;
    }

    private boolean mean(long minutes, double share, long t) {
        long to = t / MIN, from = to - minutes;
        double sx = 0, sy = 0;
        int n = 0;
        for (double[] b : bins) {
            if (b[0] < from || b[0] >= to || b[4] < 5) continue;
            sx += b[1] / b[3];
            sy += b[2] / b[3];
            n++;
        }
        if (n < minutes * share) return false;
        meanX = sx / n;
        meanY = sy / n;
        return true;
    }

    /** Elke minuut op dezelfde plek. Met haperende ontvangst twee keer zo lang kijken. */
    private boolean still(long minutes, long t) {
        if (t - walkedT < 45 * S) return false; // net vertrokken, bijvoorbeeld de lift in
        return still(minutes, 1, t) || minutes < STILL_LONG && still(minutes * 2, 0.6, t);
    }

    private boolean still(long minutes, double share, long t) {
        long to = t / MIN, from = to - minutes;
        if (bins.isEmpty() || bins.get(0)[0] > from || !mean(minutes, share, t)) return false;
        for (double[] b : bins) { // ook de minuut die nu loopt: wie net vertrekt staat niet stil
            if (b[0] < from || b[4] < 5) continue;
            if (Math.hypot(b[1] / b[3] - meanX, b[2] / b[3] - meanY) > SAME) return false;
        }
        return Math.hypot(gx - meanX, gy - meanY) <= SAME * 1.5;
    }

    // ------------------------------------------------------------------ ben ik aan het skiën of in een lift?

    /** Plek langs één kabel, de laatste 90 s. */
    private static final class Ride {
        final List<double[]> last = new ArrayList<>(); // t, plek langs de kabel, op een weg
        double restS;   // hier stond hij het laatst
        long restT;
    }

    private static final int T = 0, X = 1, Y = 2, ALT = 3, ON_ROAD = 4, ON_RUN = 5;
    private final Map<Integer, Ride> rides = new HashMap<>();
    private final List<double[]> track = new ArrayList<>(); // de laatste 2 minuten
    private long skiFrom, pisteFrom, pisteT;
    private boolean liftNow, pisteNow;

    /** Alleen verplaatsing van begin tot eind telt: binnen zwalkt de gps, en dat is geen skiën. */
    private void evidence(long t, double x, double y, double alt) {
        double road = ter.near(x, y, ROAD_R, Terrain.ROAD) ? 1 : 0;
        liftNow = false;
        for (Terrain.Hit h : ter.hits(x, y, LIFT_R, Terrain.LIFT)) {
            Ride r = rides.get(h.line);
            if (r == null) {
                rides.put(h.line, r = new Ride());
                r.restS = h.s;
                r.restT = t;
            }
            r.last.add(new double[]{t, h.s, road});
            while (r.last.get(0)[T] < t - 90 * S) r.last.remove(0);
            double gone = Math.abs(h.s - r.last.get(0)[1]), len = ter.length.get(h.line), on = 0;
            if (gone < 25 && t - r.last.get(0)[T] > 20 * S || Math.abs(h.s - r.restS) < 25) {
                r.restS = h.s;
                r.restT = t;
            }
            for (double[] p : r.last) on += p[2];
            if (len >= 150 && gone >= Math.min(130, len * 0.7) && on < r.last.size() * 0.5) {
                liftNow = true;
                skiFrom = r.restT;
            }
        }
        for (Iterator<Map.Entry<Integer, Ride>> i = rides.entrySet().iterator(); i.hasNext(); ) {
            List<double[]> l = i.next().getValue().last;
            if (t - l.get(l.size() - 1)[T] > 90 * S) i.remove(); // met slechte ontvangst is het nog dezelfde rit
        }
        track.add(new double[]{t, x, y, alt, road, ter.near(x, y, RUN_R, Terrain.RUN) ? 1 : 0});
        while (track.get(0)[T] < t - 2 * MIN) track.remove(0);
        int half = 0;
        while (track.get(half)[T] < t - MIN) half++;
        pisteNow = piste(0) || piste(half);
        if (!pisteNow) return;
        if (t - pisteT > 30 * S) pisteFrom = (long) track.get(piste(0) ? 0 : half)[T];
        pisteT = t;
        if (!liftNow) skiFrom = pisteFrom;
    }

    private boolean piste(int from) {
        double[] a = track.get(from), b = track.get(track.size() - 1);
        double far = Math.hypot(b[X] - a[X], b[Y] - a[Y]);
        if (a[ON_RUN] == 0 || b[ON_RUN] == 0 || b[ON_ROAD] == 1) return false; // eerst een stuk piste af gelopen, dan de auto in
        if (b[T] - a[T] < 40 * S || far < 150 || far < (b[T] - a[T]) / 1000 * 2 // langzamer is wandelen
                || !(a[ALT] - b[ALT] >= 15)) return false;
        double run = 0, road = 0, n = track.size() - from;
        for (int i = from; i < track.size(); i++) {
            run += track.get(i)[ON_RUN];
            road += track.get(i)[ON_ROAD];
        }
        return run >= n * 0.8 && road < n * 0.5;
    }

    private boolean ski() {
        return liftNow || pisteNow;
    }

    /** Naast de piste omlaag, niet over een weg. Alleen om een lopende dag niet te vroeg af te sluiten. */
    private boolean dropping(double x, double y) {
        if (track.isEmpty()) return false;
        double top = -1e9, road = 0;
        for (double[] p : track) {
            top = Math.max(top, p[ALT]);
            road += p[ON_ROAD];
        }
        double[] last = track.get(track.size() - 1);
        if (!(top - last[ALT] >= 40) || road > track.size() * 0.3) return false;
        if (!ter.near(x, y, 500, Terrain.LIFT) && !ter.near(x, y, 500, Terrain.RUN)) return false;
        if (!seen) skiFrom = (long) track.get(0)[T];
        return true;
    }
}
