package nl.ltechconsultancy.firn;

import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Volgen, de zender: wat er van je plek gedeeld wordt, hoe vaak, en wat er nog verstuurd moet worden als er geen bereik was.
 * Weet niets van de opname en kan die niet storen. Het versturen zelf zit in Volgen, het ritme van de gps in RecorderService.
 * Pure Java, getest op de JVM. 'now' = elapsedRealtime in ms, 'utc' = klok in ms. Alles onder het eigen slot.
 */
final class Volg {
    static final long S = 1000, MAX = 7 * 24 * 3600 * S;
    /** Iemand kijkt, of niemand; onderweg, of stil. */
    static final long LOOK = 7 * S, LOOK_STILL = 30 * S, ALONE = 60 * S, ALONE_STILL = 180 * S;
    private static final long STILL = 180 * S, STEP = 4 * S;
    private static final int POINTS = 60, BLOCKS = 20, INDEX = 3000;
    private static final double SAME = 40, GOOD = 60;

    /** Een stuk spoor: tijd van het eerste punt en per punt s, lat, lon, hoogte, km/u. Plek als verschil met het vorige punt. */
    private static final class Chunk {
        final long t;
        final List<Integer> a = new ArrayList<>();
        int version = 1, sent;
        Chunk(long t) { this.t = t; }
        boolean full() { return a.size() >= POINTS * 5; }
    }

    /** Eén verzoek aan de server. */
    static final class Ask {
        final String what, body;
        private final Map<Integer, Integer> chunks = new TreeMap<>();
        Ask(String what, String body) {
            this.what = what;
            this.body = body;
        }
    }

    /** Antwoord van de server, op een andere thread. code 0 = geen verbinding. */
    interface Done { void done(int code, String reply); }

    final VolgCode.Link link;
    final String person, secret, name;
    final boolean owner, stats, track, speed, open;
    final boolean group;                      // voor de groep: vast id en geheim van dit toestel, en 'start' in plaats van 'make'
    final long until;                         // UTC

    private double lat = Double.NaN, lon, alt = Double.NaN, acc, head = Double.NaN, v = Double.NaN;
    private long fixUtc, goodAt = -1;
    private double ax = 1e12, ay;
    private long stillAt;
    private boolean paused;
    private final TreeMap<Integer, Chunk> chunks = new TreeMap<>();
    private long lastUtc;                     // laatste punt van het spoor
    private int la, lo;
    private double tx = 1e12, ty;

    private String on = "", day = "";
    private boolean made, busy;
    private long started = Long.MIN_VALUE / 2, failedAt;
    private int fails;
    private String over = "";                 // tijd | weg: klaar, en waarom
    int eyes, people = 1;
    long okUtc;                               // laatste keer dat de server het kreeg

    Volg(VolgCode.Link link, boolean owner, String name, long until, boolean stats, boolean track, boolean speed, boolean open) {
        this(link, VolgCode.random(8), VolgCode.random(24), owner, name, until, stats, track, speed, open, false);
    }

    /** Je plek voor de groep. person en secret kreeg dit toestel bij de uitnodiging. */
    static Volg group(VolgCode.Link link, String person, String secret, String name, long until, boolean stats, boolean track, boolean speed) {
        return new Volg(link, person, secret, false, name, until, stats, track, speed, false, true);
    }

    private Volg(VolgCode.Link link, String person, String secret, boolean owner, String name, long until, boolean stats, boolean track, boolean speed, boolean open, boolean group) {
        this.group = group;
        this.link = link;
        this.person = person;
        this.secret = secret;
        this.owner = owner;
        this.name = name;
        this.until = until;
        this.stats = stats;
        this.track = track;
        this.speed = speed;
        this.open = open;
    }

    // ------------------------------------------------------------------ wat er binnenkomt

    synchronized void fix(long utc, double lat, double lon, double alt, double v, double acc, double head, long now) {
        if (lat != lat || lon != lon || utc < fixUtc || acc > GOOD && this.lat == this.lat && now - goodAt < 60 * S) return; // een grove plek alleen als er lang niets beters was
        this.lat = lat;
        this.lon = lon;
        this.alt = alt;
        this.acc = acc;
        this.v = v;
        if (v == v && v > 1) this.head = head;
        fixUtc = utc;
        goodAt = now;
        double x = Terrain.x(lon), y = Terrain.y(lat);
        if (Math.hypot(x - ax, y - ay) > SAME + Math.min(acc, GOOD) / 2) {
            ax = x;
            ay = y;
            stillAt = now;
        }
        if (track && acc <= GOOD && utc - lastUtc >= STEP && Math.hypot(x - tx, y - ty) >= 10) point(utc, x, y);
    }

    private void point(long utc, double x, double y) {
        Chunk c = chunks.isEmpty() ? null : chunks.lastEntry().getValue();
        if (c == null || c.full()) {
            int i = chunks.isEmpty() ? 0 : chunks.lastKey() + 1;
            if (i >= INDEX) return;
            chunks.put(i, c = new Chunk(utc));
            la = lo = 0;
        }
        int a = (int) Math.round(lat * 1e5), o = (int) Math.round(lon * 1e5);
        c.a.add((int) ((utc - c.t) / S));
        c.a.add(a - la);
        c.a.add(o - lo);
        c.a.add(alt == alt ? (int) Math.round(alt) : -999);
        c.a.add(speed && v == v ? (int) Math.round(v * 3.6) : -1);
        c.version++;
        la = a;
        lo = o;
        lastUtc = utc;
        tx = x;
        ty = y;
    }

    /** Laatste plek op het vlak van Terrain, of null. */
    synchronized double[] spot() { return lat == lat ? new double[]{Terrain.x(lon), Terrain.y(lat)} : null; }

    /** Automatisch staat in pauze: dan is het zeker stil, ook zonder metingen. */
    synchronized void paused(boolean p) { paused = p; }

    /** Waar op, en de cijfers van vandaag (alleen tijdens een opname). null = onbekend. */
    synchronized void info(Names.Name n, Day d) {
        on = n == null ? "" : ",\"on\":{\"l\":" + n.lift + ",\"n\":" + VolgCode.quote(n.num) + ",\"m\":" + VolgCode.quote(n.name) + ",\"k\":" + VolgCode.quote(n.kind) + "}";
        day = d == null || !stats ? "" : String.format(Locale.ROOT, ",\"d\":{\"r\":%d,\"l\":%d,\"m\":%.0f,\"a\":%.0f}", d.runs(), d.lifts(), d.drop(), d.dist());
    }

    // ------------------------------------------------------------------ het ritme

    private boolean still(long now) { return paused || goodAt >= 0 && now - stillAt >= STILL; }

    private long every(long now) { return eyes > 0 ? still(now) ? LOOK_STILL : LOOK : still(now) ? ALONE_STILL : ALONE; }

    /** Zo vaak is een meting nodig als de opname er geen levert, in ms. */
    synchronized long gps(long now) {
        if (paused) return 0;
        if (goodAt < 0) return 1000; // eerst een plek vinden
        if (now - goodAt > 90 * S) return ALONE; // binnen: niet blijven zoeken
        return eyes > 0 ? still(now) ? 15 * S : 5 * S : still(now) ? 120 * S : ALONE;
    }

    private boolean backlog() {
        for (Chunk c : chunks.values()) if (c.full() && c.sent != c.version) return true;
        return false;
    }

    private long nextAt(long now) {
        if (fails > 0) return failedAt + Math.min(120, 8L << Math.min(4, fails)) * S; // 16, 32, 64, 120 s; steeds één poging
        if (!made) return started;
        return started + (backlog() ? 1500 : every(now) - 800);
    }

    /** Een antwoord dat nooit komt mag niet blokkeren. */
    private boolean busy(long now) { return busy && now - started < 60 * S; }

    synchronized boolean due(long now) { return !busy(now) && over.isEmpty() && now >= nextAt(now) && (!made || lat == lat); }

    /** Wekker voor als er geen meting langskomt. Wat ruimer, zodat hij meestal niet nodig is. */
    synchronized long wakeAt(long now, long utc) {
        long end = now + Math.max(0, until - utc);
        return busy(now) ? Math.min(end, started + 60 * S) : Math.min(end, Math.max(now + 500, nextAt(now) + (made && fails == 0 && !backlog() ? 6 * S : 0)));
    }

    /** "" = loopt nog. */
    synchronized String over(long utc) {
        if (over.isEmpty() && utc >= until) over = "tijd";
        return over;
    }

    synchronized boolean made() { return made; }
    synchronized boolean failing() { return fails > 0; }

    // ------------------------------------------------------------------ versturen

    private String who() { return "{\"id\":\"" + link.id + "\",\"p\":\"" + person + "\",\"s\":\"" + secret + "\""; }

    synchronized Ask ask(long now, long utc) throws GeneralSecurityException {
        busy = true;
        started = now;
        if (!made && group) return new Ask("start", who() + ",\"life\":" + Math.max(60 * S, Math.min(MAX, until - utc)) + "}");
        if (!made) return owner ? new Ask("make", who() + ",\"life\":" + Math.max(60 * S, Math.min(MAX, until - utc)) + ",\"open\":" + open + "}") : new Ask("join", who() + "}");
        StringBuilder t = new StringBuilder();
        Map<Integer, Integer> send = new TreeMap<>();
        for (Map.Entry<Integer, Chunk> e : chunks.entrySet()) {
            Chunk c = e.getValue();
            if (c.sent == c.version || send.size() >= BLOCKS) continue;
            send.put(e.getKey(), c.version);
            t.append(t.length() == 0 ? "" : ",").append('[').append(e.getKey()).append(",\"")
                    .append(VolgCode.seal(link, person, "t" + e.getKey(), "{\"t\":" + c.t + ",\"a\":" + c.a.toString().replace(" ", "") + "}")).append("\"]");
        }
        Ask a = new Ask("send", who() + ",\"n\":\"" + VolgCode.seal(link, person, "n", state(now, utc)) + "\",\"t\":[" + t + "]}");
        a.chunks.putAll(send);
        return a;
    }

    /** De laatste stand, zoals de kijker hem leest. */
    private String state(long now, long utc) {
        boolean still = still(now), fresh = utc - fixUtc < 30 * S;
        StringBuilder b = new StringBuilder(String.format(Locale.ROOT, "{\"s\":%d,\"t\":%d,\"la\":%.5f,\"lo\":%.5f,\"ac\":%.0f", utc, fixUtc, lat, lon, acc));
        if (alt == alt) b.append(",\"al\":").append(Math.round(alt));
        if (head == head) b.append(",\"h\":").append(Math.round(head));
        if (speed && fresh && v == v) b.append(",\"v\":").append(v < 0.6 ? 0 : Math.round(v * 3.6));
        b.append(",\"w\":").append(VolgCode.quote(name)).append(",\"e\":").append(every(now) / S);
        if (still) b.append(",\"st\":\"s\"");
        return b.append(on).append(day).append('}').toString();
    }

    private static final Pattern NUM = Pattern.compile("\"(eyes|people)\":(\\d{1,6})\\b");

    /** Antwoord van de server. code 0 = geen verbinding. */
    synchronized void done(Ask a, int code, String reply, long now, long utc) {
        busy = false;
        if (code == 404 || code == 403) {
            over = "weg"; // gestopt door de maker, verlopen of niet meer bekend
            return;
        }
        if (code != 200) {
            fails++;
            failedAt = now;
            if (code == 413) for (Chunk c : chunks.values()) c.sent = c.version; // server vol: dan zonder dit stuk spoor verder
            return;
        }
        fails = 0;
        okUtc = utc;
        if (!made) {
            made = true;
            started = now - ALONE; // en meteen de eerste plek erachteraan
            return;
        }
        for (Map.Entry<Integer, Integer> e : a.chunks.entrySet()) {
            Chunk c = chunks.get(e.getKey());
            if (c == null) continue;
            c.sent = e.getValue();
            if (c.full() && c.sent == c.version && !e.getKey().equals(chunks.lastKey())) chunks.remove(e.getKey());
        }
        Matcher m = NUM.matcher(reply == null ? "" : reply);
        while (m.find()) if (m.group(1).equals("eyes")) eyes = Integer.parseInt(m.group(2));
        else people = Integer.parseInt(m.group(2));
    }

    String stopBody() { return who() + "}"; }

    // ------------------------------------------------------------------ bewaren: het proces kan stoppen

    synchronized String save() {
        StringBuilder b = new StringBuilder("firn-volg 1\n");
        for (Object o : new Object[]{(group ? "groep " : "") + link.server, link.id, link.key, person, secret, owner, until, stats, track, speed, open, made, la, lo, lastUtc, name.replace('\n', ' ')}) b.append(o).append('\n');
        for (Map.Entry<Integer, Chunk> e : chunks.entrySet()) {
            Chunk c = e.getValue();
            b.append(e.getKey()).append(' ').append(c.t).append(' ').append(c.version).append(' ').append(c.sent);
            for (int i : c.a) b.append(' ').append(i);
            b.append('\n');
        }
        return b.toString();
    }

    /** null = niet te lezen. */
    static Volg load(String s) {
        try {
            String[] l = s.split("\n");
            if (!l[0].equals("firn-volg 1")) return null;
            boolean group = l[1].startsWith("groep ");
            Volg v = new Volg(new VolgCode.Link(group ? l[1].substring(6) : l[1], l[2], l[3]), l[4], l[5], l[6].equals("true"), l[16], Long.parseLong(l[7]),
                    l[8].equals("true"), l[9].equals("true"), l[10].equals("true"), l[11].equals("true"), group);
            v.made = l[12].equals("true");
            v.la = Integer.parseInt(l[13]);
            v.lo = Integer.parseInt(l[14]);
            v.lastUtc = Long.parseLong(l[15]);
            for (int i = 17; i < l.length; i++) {
                String[] p = l[i].split(" ");
                Chunk c = new Chunk(Long.parseLong(p[1]));
                c.version = Integer.parseInt(p[2]);
                c.sent = Integer.parseInt(p[3]);
                for (int k = 4; k < p.length; k++) c.a.add(Integer.parseInt(p[k]));
                v.chunks.put(Integer.parseInt(p[0]), c);
            }
            return v;
        } catch (RuntimeException e) {
            return null;
        }
    }
}
