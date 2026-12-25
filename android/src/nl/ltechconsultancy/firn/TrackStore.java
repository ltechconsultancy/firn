package nl.ltechconsultancy.firn;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Spoorbestanden files/tracks/&lt;startMs&gt;.csv. Pure Java (geen Android), getest op de JVM.
 * Regel: t_ms,lat,lon,altGps_m,altBaro_m,speed_mps,acc_m,bearing_deg
 */
final class TrackStore {

    static final class Info {
        String id;
        long startedAt, endedAt, bytes;
        int points;
    }

    static final class Stats {
        int points;
        long firstT, lastT, maxGapMs;
        double distanceM;
    }

    static final class Gap {
        long longestS, expected;
    }

    /**
     * Langste gat en verwacht aantal punten (1 per s). 'endT' is stoppen (of nu, bij een lopende opname):
     * een opname die Android afbrak telt zo ook mee. Het wachten op de eerste fix telt niet.
     */
    static Gap gap(Stats s, long startedAt, long endT) {
        long from = s.points > 0 ? s.firstT : startedAt;
        long last = s.points > 0 ? s.lastT : startedAt;
        long end = Math.max(endT, last);
        Gap g = new Gap();
        g.longestS = Math.round(Math.max(s.maxGapMs, end - last) / 1000.0);
        g.expected = Math.round((end - from) / 1000.0) + (s.points > 0 ? 1 : 0);
        return g;
    }

    private final File dir;
    private final Map<String, Info> cache = new HashMap<>();

    TrackStore(File dir) {
        this.dir = dir;
    }

    File dir() {
        dir.mkdirs();
        return dir;
    }

    /** Alleen cijfers. Vangt ook '1.76665E12' op (JS-getal dat als String binnenkomt). */
    static String cleanId(String id) {
        if (id == null || id.length() > 30) return null;
        if (id.matches("[0-9]{1,18}")) return id;
        if (!id.matches("[0-9]+(\\.[0-9]+)?([eE]\\+?[0-9]{1,2})?")) return null;
        try {
            String s = String.valueOf(new BigDecimal(id).longValueExact());
            return s.length() <= 18 ? s : null;
        } catch (ArithmeticException e) {
            return null;
        }
    }

    File file(String id) {
        return new File(dir(), id + ".csv");
    }

    File battFile(String id) {
        return new File(dir(), id + ".batt.csv");
    }

    /** Ids van alle sporen, nieuwste eerst (numeriek, niet alfabetisch). */
    List<String> ids() {
        List<Long> n = new ArrayList<>();
        String[] names = dir().list();
        if (names != null) {
            for (String name : names) {
                if (name.matches("[0-9]{1,18}\\.csv")) n.add(Long.parseLong(name.substring(0, name.length() - 4)));
            }
        }
        Collections.sort(n, Collections.reverseOrder());
        List<String> out = new ArrayList<>();
        for (Long l : n) out.add(String.valueOf(l));
        return out;
    }

    synchronized Info info(String id) throws IOException {
        File f = file(id);
        long len = f.length();
        Info c = cache.get(id);
        if (c != null && c.bytes == len) return c;
        Info i = new Info();
        i.id = id;
        i.bytes = len;
        i.startedAt = Long.parseLong(id);
        i.endedAt = i.startedAt;
        byte[] buf = new byte[64 * 1024];
        try (InputStream in = new FileInputStream(f)) {
            int r;
            while ((r = in.read(buf)) > 0) {
                for (int k = 0; k < r; k++) if (buf[k] == '\n') i.points++;
            }
        }
        String last = lastLine(f);
        if (last != null) {
            long t = timeOf(last);
            if (t > 0) i.endedAt = t;
        }
        if (rawFile(id).exists()) { // geknipt: de dag begint bij de eerste regel, niet bij het starten
            try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(new FileInputStream(f), StandardCharsets.US_ASCII))) {
                String first = r.readLine();
                if (first != null && timeOf(first) > 0) i.startedAt = timeOf(first);
            }
        }
        cache.put(id, i);
        return i;
    }

    /** Tijd van de laatste meting (of de start), zonder het hele bestand te lezen. */
    long endedAt(String id) throws IOException {
        String last = lastLine(file(id));
        long t = last == null ? 0 : timeOf(last);
        return t > 0 ? t : Long.parseLong(id);
    }

    List<Info> list() {
        List<Info> out = new ArrayList<>();
        for (String id : ids()) {
            try {
                out.add(info(id));
            } catch (IOException ignored) {
                // net verwijderd of onleesbaar: overslaan
            }
        }
        return out;
    }

    /** CSV vanaf byte 'from', alleen hele regels. */
    String read(String id, long from) throws IOException {
        File f = file(id);
        if (!f.exists()) return "";
        try (RandomAccessFile in = new RandomAccessFile(f, "r")) {
            long len = in.length();
            if (from < 0) from = 0;
            if (from >= len) return "";
            byte[] b = new byte[(int) (len - from)];
            in.seek(from);
            in.readFully(b);
            int end = b.length;
            while (end > 0 && b[end - 1] != '\n') end--;
            return new String(b, 0, end, StandardCharsets.US_ASCII);
        }
    }

    /** Het volledige spoor van een dag waar de heen- of terugreis af is. */
    File rawFile(String id) {
        return new File(dir(), id + ".raw.csv");
    }

    /**
     * Knipt een afgelopen spoor op tijd (from t/m to). Het volledige spoor blijft staan als rawFile.
     * Geeft false als er niets te knippen is, of niets zou overblijven.
     */
    synchronized boolean trim(String id, long from, long to) throws IOException {
        File f = file(id), raw = rawFile(id), tmp = new File(dir(), id + ".tmp");
        int all = 0, kept = 0;
        try (java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(new FileInputStream(f), StandardCharsets.US_ASCII));
             java.io.FileOutputStream out = new java.io.FileOutputStream(tmp)) {
            java.io.BufferedOutputStream b = new java.io.BufferedOutputStream(out, 64 * 1024);
            for (String l; (l = in.readLine()) != null; ) {
                all++;
                long t = timeOf(l);
                if (t < from || t > to) continue;
                kept++;
                b.write((l + "\n").getBytes(StandardCharsets.US_ASCII));
            }
            b.flush();
            out.getFD().sync();
        }
        if (kept == 0 || kept == all || raw.exists() && !raw.delete() || !f.renameTo(raw)) {
            tmp.delete();
            return false;
        }
        cache.remove(id);
        if (tmp.renameTo(f)) return true;
        raw.renameTo(f); // dan maar ongeknipt
        return false;
    }

    /** Toch doorgaan: het volledige spoor terugzetten. */
    synchronized void untrim(String id) {
        File raw = rawFile(id);
        if (!raw.exists()) return;
        cache.remove(id);
        raw.renameTo(file(id));
    }

    synchronized boolean delete(String id) {
        cache.remove(id);
        battFile(id).delete();
        rawFile(id).delete();
        File f = file(id);
        return !f.exists() || f.delete();
    }

    Stats stats(String id) throws IOException {
        Stats s = new Stats();
        String all = read(id, 0);
        double prevLat = Double.NaN, prevLon = Double.NaN;
        int start = 0;
        while (start < all.length()) {
            int end = all.indexOf('\n', start);
            if (end < 0) break;
            String[] p = all.substring(start, end).split(",", -1);
            start = end + 1;
            if (p.length < 8) continue;
            long t;
            try {
                t = Long.parseLong(p[0]);
            } catch (NumberFormatException e) {
                continue;
            }
            if (s.points == 0) s.firstT = t;
            else s.maxGapMs = Math.max(s.maxGapMs, t - s.lastT);
            s.lastT = t;
            s.points++;
            double lat = num(p[1]), lon = num(p[2]);
            if (counts(lat, lon, num(p[5]), num(p[6]))) {
                if (!Double.isNaN(prevLat)) s.distanceM += metres(prevLat, prevLon, lat, lon);
                prevLat = lat;
                prevLon = lon;
            } else if (!Double.isNaN(lat)) {
                // stilstand of slecht: anker niet verslepen met ruis, wel bijhouden waar we zijn
                prevLat = lat;
                prevLon = lon;
            }
        }
        return s;
    }

    /** Telt een punt mee voor de afstand in de melding? (de echte cijfers rekent het webdeel) */
    static boolean counts(double lat, double lon, double speed, double acc) {
        if (Double.isNaN(lat) || Double.isNaN(lon)) return false;
        if (!Double.isNaN(acc) && acc > 40) return false;
        return Double.isNaN(speed) || speed >= 1.0;
    }

    static double metres(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371000, d2r = Math.PI / 180;
        double a = Math.sin((lat2 - lat1) * d2r / 2), b = Math.sin((lon2 - lon1) * d2r / 2);
        double h = a * a + Math.cos(lat1 * d2r) * Math.cos(lat2 * d2r) * b * b;
        return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
    }

    static double num(String s) {
        if (s.isEmpty()) return Double.NaN;
        try {
            return Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }

    static long timeOf(String line) {
        int c = line.indexOf(',');
        try {
            return Long.parseLong(c < 0 ? line : line.substring(0, c));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /** Laatste complete regel, of null. */
    static String lastLine(File f) throws IOException {
        if (!f.exists()) return null;
        try (RandomAccessFile in = new RandomAccessFile(f, "r")) {
            long len = in.length();
            int n = (int) Math.min(len, 4096);
            byte[] b = new byte[n];
            in.seek(len - n);
            in.readFully(b);
            int end = n;
            while (end > 0 && b[end - 1] != '\n') end--;
            if (end == 0) return null;
            int s = end - 1;
            while (s > 0 && b[s - 1] != '\n') s--;
            return new String(b, s, end - 1 - s, StandardCharsets.US_ASCII);
        }
    }
}
