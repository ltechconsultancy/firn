package nl.ltechconsultancy.firn;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * files/tracks/&lt;id&gt;.batt.csv: t_ms,pct,charge_uAh,temp_c,charging,screenOn_s,uptime_ms,elapsed_ms.
 * screenOn_s telt op vanaf de start van de opname. Pure Java, getest op de JVM.
 */
final class BattLog {
    static final long EVERY_MS = 10 * 60 * 1000;
    /** Korter dan dit is een percentage per uur vooral ruis (accu telt in hele procenten). */
    static final long MIN_RATE_MS = 15 * 60 * 1000;
    static final long UNKNOWN = Long.MIN_VALUE;

    static final class Line {
        long t, chargeUah = UNKNOWN, screenOnS, uptime, elapsed;
        int pct = -1;
        double tempC = Double.NaN;
        boolean charging;
    }

    static final class Summary {
        Double pctPerHour, mAhPerHour, awakePct, tempMinC;
        double screenOnMin;
        boolean charged;
    }

    static String format(Line l) {
        return l.t + "," + (l.pct < 0 ? "" : l.pct) + "," + (l.chargeUah == UNKNOWN ? "" : l.chargeUah) + ","
                + (Double.isNaN(l.tempC) ? "" : String.format(Locale.ROOT, "%.1f", l.tempC)) + ","
                + (l.charging ? 1 : 0) + "," + l.screenOnS + "," + l.uptime + "," + l.elapsed + "\n";
    }

    static Line parse(String s) {
        String[] p = s.split(",", -1);
        if (p.length != 8) return null;
        try {
            Line l = new Line();
            l.t = Long.parseLong(p[0]);
            if (!p[1].isEmpty()) l.pct = Integer.parseInt(p[1]);
            if (!p[2].isEmpty()) l.chargeUah = Long.parseLong(p[2]);
            if (!p[3].isEmpty()) l.tempC = Double.parseDouble(p[3]);
            l.charging = p[4].equals("1");
            l.screenOnS = Long.parseLong(p[5]);
            l.uptime = Long.parseLong(p[6]);
            l.elapsed = Long.parseLong(p[7]);
            return l;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    static synchronized void append(File f, Line l) throws IOException {
        try (FileOutputStream out = new FileOutputStream(f, true)) {
            out.write(format(l).getBytes(StandardCharsets.US_ASCII));
            out.getFD().sync();
        }
    }

    static List<Line> read(File f) {
        List<Line> out = new ArrayList<>();
        if (!f.exists()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.US_ASCII))) {
            String s;
            while ((s = r.readLine()) != null) {
                Line l = parse(s);
                if (l != null) out.add(l);
            }
        } catch (IOException ignored) {
        }
        return out;
    }

    /** null bij minder dan twee regels. */
    static Summary summarize(List<Line> lines) {
        if (lines.size() < 2) return null;
        Summary s = new Summary();
        long elapsed = 0, awake = 0, chargeElapsed = 0;
        double pctDrop = 0, chargeDrop = 0, temp = Double.NaN;
        Line prev = null;
        for (Line l : lines) {
            if (!Double.isNaN(l.tempC)) temp = Double.isNaN(temp) ? l.tempC : Math.min(temp, l.tempC);
            if (l.charging) s.charged = true;
            if (prev != null) {
                long de = l.elapsed - prev.elapsed, du = l.uptime - prev.uptime;
                // herstart van de telefoon: klokken beginnen opnieuw, dat stuk niet meetellen
                boolean sameBoot = de > 0 && du >= 0 && Math.abs((l.t - prev.t) - de) < 60_000;
                if (sameBoot) {
                    elapsed += de;
                    awake += Math.min(du, de);
                    if (l.pct >= 0 && prev.pct >= 0) {
                        pctDrop += prev.pct - l.pct;
                        if (l.pct > prev.pct) s.charged = true;
                    }
                    if (l.chargeUah != UNKNOWN && prev.chargeUah != UNKNOWN) {
                        chargeDrop += prev.chargeUah - l.chargeUah;
                        chargeElapsed += de;
                    }
                }
            }
            prev = l;
        }
        s.screenOnMin = round(lines.get(lines.size() - 1).screenOnS / 60.0);
        if (!Double.isNaN(temp)) s.tempMinC = temp;
        if (elapsed > 0) s.awakePct = round(100.0 * awake / elapsed);
        if (!s.charged && elapsed >= MIN_RATE_MS) {
            s.pctPerHour = round(pctDrop / (elapsed / 3600000.0));
            if (chargeElapsed >= MIN_RATE_MS && chargeDrop > 0) {
                s.mAhPerHour = round(chargeDrop / 1000.0 / (chargeElapsed / 3600000.0));
            }
        }
        return s;
    }

    private static double round(double v) {
        return Math.round(v * 10) / 10.0;
    }
}
