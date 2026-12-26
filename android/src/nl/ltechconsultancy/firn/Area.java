package nl.ltechconsultancy.firn;

import java.util.Calendar;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * Stand van één skigebied, zoals de pagina hem doorgaf (web/js/melding.js). Bewaard, dus er ook met de app dicht.
 * Zegt eerlijk hoe oud iets is: dezelfde regels als opening(), fresh() en look() in web/js/live.js. Pure Java, tijden in ms.
 */
final class Area {
    static final TimeZone THERE = TimeZone.getTimeZone("Europe/Vienna");
    private static final long H = 3600_000L, DAY = 24 * H;
    static final int NU = 0, DICHT = 1, VROEG = 2, OUD = 3, LEEG = 4;

    String key = "", name = "", src = "";
    int lifts = -1, liftsAll, runs = -1, runsAll;
    long t, at, stand;             // hoe oud de aantallen zijn, wanneer Firn ze haalde, en de tijd die het skigebied er zelf bij zet
    String from = "", to = "";     // openingstijden, klok van het skigebied
    String seasonFrom = "", seasonTo = "";
    boolean odd;                   // andere tijden op sommige dagen: dan zeggen we niets over morgen
    double fresh = Double.NaN, depth = Double.NaN, temp = Double.NaN;
    long freshT, tempT;

    /** Eén regel per gebied, velden met tabs. Onbekend = leeg. */
    static Map<String, Area> parse(String text) {
        Map<String, Area> out = new LinkedHashMap<>();
        if (text != null) for (String l : text.split("\n")) {
            String[] f = l.split("\t", -1);
            if (f.length < 20 || f[0].isEmpty()) continue;
            Area a = new Area();
            a.key = f[0];
            a.name = f[1];
            a.lifts = (int) num(f[2], -1);
            a.liftsAll = (int) num(f[3], 0);
            a.runs = (int) num(f[4], -1);
            a.runsAll = (int) num(f[5], 0);
            a.t = (long) num(f[6], 0);
            a.at = (long) num(f[7], 0);
            a.src = f[8];
            a.stand = (long) num(f[9], 0);
            a.from = f[10];
            a.to = f[11];
            a.seasonFrom = f[12];
            a.seasonTo = f[13];
            a.odd = f[14].equals("1");
            a.fresh = num(f[15], Double.NaN);
            a.freshT = (long) num(f[16], 0);
            a.depth = num(f[17], Double.NaN);
            a.temp = num(f[18], Double.NaN);
            a.tempT = (long) num(f[19], 0);
            out.put(a.key, a);
        }
        return out;
    }

    private static double num(String s, double none) {
        try {
            return s.isEmpty() ? none : Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return none;
        }
    }

    // ------------------------------------------------------------------ klok

    private static Calendar there(long t) {
        Calendar c = Calendar.getInstance(THERE, Locale.ROOT);
        c.setTimeInMillis(t);
        return c;
    }

    static boolean sameDay(long a, long b) {
        Calendar x = there(a), y = there(b);
        return x.get(Calendar.YEAR) == y.get(Calendar.YEAR) && x.get(Calendar.DAY_OF_YEAR) == y.get(Calendar.DAY_OF_YEAR);
    }

    private static int minutes(String hm) {
        return hm.length() == 5 && hm.charAt(2) == ':' ? Integer.parseInt(hm.substring(0, 2)) * 60 + Integer.parseInt(hm.substring(3)) : -1;
    }

    /** Opening of sluiting op de dag van 'now' (plus dagen), of 0 als we dat niet weten. */
    private long on(String hm, long now, int plus) {
        int m = minutes(hm);
        if (m < 0 || Math.abs(now - t) > 14 * DAY || plus > 0 && odd) return 0;
        Calendar c = there(now);
        c.add(Calendar.DAY_OF_MONTH, plus);
        String iso = String.format(Locale.ROOT, "%tF", c);
        if (!seasonFrom.isEmpty() && iso.compareTo(seasonFrom) < 0 || !seasonTo.isEmpty() && iso.compareTo(seasonTo) > 0) return 0;
        c.set(Calendar.HOUR_OF_DAY, m / 60);
        c.set(Calendar.MINUTE, m % 60);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    long closes(long now) { return on(to, now, 0); }

    /** Volgende keer open, of 0. */
    long opens(long now) {
        long a = on(from, now, 0);
        return a > now ? a : on(from, now, 1);
    }

    /** Hoort het gebied nu open te zijn? Kennen we de tijden niet, dan van 7 tot 17 uur. */
    private int hours(long now) {
        long a = on(from, now, 0), b = on(to, now, 0);
        int m = there(now).get(Calendar.HOUR_OF_DAY) * 60 + there(now).get(Calendar.MINUTE);
        if (b > 0 ? now > b : m > 17 * 60) return DICHT;
        if (a > 0 ? now < a : m < 7 * 60) return VROEG;
        return NU;
    }

    /** NU: de aantallen gelden nu. DICHT, VROEG: buiten de openingstijd. OUD: niet van vandaag of ouder dan 6 uur. LEEG: nog nooit iets gehoord. */
    int state(long now) {
        if (t <= 0 || lifts < 0) return LEEG;
        int h = hours(now);
        if (h == DICHT) return DICHT;
        if (now - t < 6 * H && now >= t - H && sameDay(t, now)) return NU;
        return h == VROEG ? VROEG : OUD;
    }

    boolean freshSnow(long now) { return fresh == fresh && freshT > 0 && now - freshT < 24 * H && now >= freshT - H; }
    boolean freshTemp(long now) { return temp == temp && tempT > 0 && now - tempT < 3 * H && now >= tempT - H; }

    /** Heeft vanzelf kijken zin? Van een uur voor openen tot sluiting, en alleen als het laatste antwoord een uur oud is. */
    boolean stale(long now) {
        long a = on(from, now, 0);
        return Math.abs(now - at) >= H && hours(now) != DICHT && (hours(now) == NU || a > 0 && a - now < H);
    }
}
