package nl.ltechconsultancy.firn;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Schrijft een spoorbestand. Elke regel gaat direct naar het besturingssysteem (een crash van de app
 * kost niets); fsync bij de eerste meting nadat de oudste niet-gesynchroniseerde regel 7,5 s oud is, en
 * zonder nieuwe metingen na uiterlijk 8,5 s (syncIn). Een lege batterij kost dus hooguit zo'n 9 s.
 * Een halve laatste regel wordt bij het openen weggehaald.
 */
final class TrackWriter {
    static final long SYNC_AFTER_MS = 7500, SYNC_LATEST_MS = 8500;

    private final FileOutputStream out;
    private long dirtySince = -1;
    private boolean closed;

    private int points;
    private long firstT, lastT, maxGapMs;
    private double distanceM, lat = Double.NaN, lon = Double.NaN;

    // voor de tests: wat staat er gegarandeerd op de opslag
    long syncedBytes;
    private long bytes;

    TrackWriter(TrackStore store, String id) throws IOException {
        File f = store.file(id);
        repair(f);
        TrackStore.Stats s = store.stats(id);
        points = s.points;
        firstT = s.firstT;
        lastT = s.lastT;
        maxGapMs = s.maxGapMs;
        distanceM = s.distanceM;
        bytes = f.length();
        syncedBytes = bytes;
        out = new FileOutputStream(f, true);
    }

    /** NaN = onbekend (leeg veld). 'now' is een monotone klok in ms. Geeft false bij een dubbele meting. */
    synchronized boolean add(long t, double la, double lo, double altGps, double altBaro,
                             double speed, double acc, double bearing, long now) throws IOException {
        if (closed) return false;
        // dezelfde seconde nog eens: overslaan. Een grote sprong terug (klok gecorrigeerd) wel opslaan.
        if (points > 0 && t <= lastT && lastT - t < 10000) return false;
        byte[] b = line(t, la, lo, altGps, altBaro, speed, acc, bearing).getBytes(StandardCharsets.US_ASCII);
        out.write(b);
        bytes += b.length;
        if (dirtySince < 0) dirtySince = now;
        if (points++ == 0) firstT = t;
        else maxGapMs = Math.max(maxGapMs, t - lastT);
        lastT = t;
        if (TrackStore.counts(la, lo, speed, acc)) {
            if (!Double.isNaN(lat)) distanceM += TrackStore.metres(lat, lon, la, lo);
        }
        if (!Double.isNaN(la) && !Double.isNaN(lo)) {
            lat = la;
            lon = lo;
        }
        syncIfDue(now);
        return true;
    }

    synchronized void syncIfDue(long now) throws IOException {
        if (!closed && dirtySince >= 0 && now - dirtySince >= SYNC_AFTER_MS) sync();
    }

    /** Over hoeveel ms er uiterlijk gesynchroniseerd moet worden als er niets meer binnenkomt; -1 = niets te doen. */
    synchronized long syncIn(long now) {
        return closed || dirtySince < 0 ? -1 : Math.max(0, dirtySince + SYNC_LATEST_MS - now);
    }

    synchronized void sync() throws IOException {
        if (closed || dirtySince < 0) return;
        out.getFD().sync();
        syncedBytes = bytes;
        dirtySince = -1;
    }

    synchronized void close() {
        if (closed) return;
        try {
            sync();
        } catch (IOException ignored) {
        }
        try {
            out.close();
        } catch (IOException ignored) {
        }
        closed = true;
    }

    synchronized int points() { return points; }
    synchronized long lastT() { return lastT; }
    synchronized double distanceM() { return distanceM; }

    /** Zelfde cijfers als TrackStore.stats, zonder het bestand te lezen. */
    synchronized TrackStore.Stats stats() {
        TrackStore.Stats s = new TrackStore.Stats();
        s.points = points;
        s.firstT = firstT;
        s.lastT = lastT;
        s.maxGapMs = maxGapMs;
        s.distanceM = distanceM;
        return s;
    }

    static String line(long t, double la, double lo, double altGps, double altBaro,
                       double speed, double acc, double bearing) {
        return t + "," + f(la, 7) + "," + f(lo, 7) + "," + f(altGps, 1) + "," + f(altBaro, 1) + ","
                + f(speed, 2) + "," + f(acc, 1) + "," + f(bearing, 1) + "\n";
    }

    private static String f(double v, int decimals) {
        if (Double.isNaN(v) || Double.isInfinite(v)) return "";
        return String.format(Locale.ROOT, "%." + decimals + "f", v);
    }

    private static boolean valid(byte[] b, int from, int to) {
        int commas = 0;
        if (from >= to || b[from] < '0' || b[from] > '9') return false;
        for (int i = from; i < to; i++) {
            byte c = b[i];
            if (c == ',') commas++;
            else if (!((c >= '0' && c <= '9') || c == '.' || c == '-')) return false;
        }
        return commas == 7;
    }

    /** Knipt alles na de laatste geldige regel weg (halve regel of nullen na stroomuitval). */
    static void repair(File f) throws IOException {
        if (!f.exists() || f.length() == 0) return;
        try (RandomAccessFile r = new RandomAccessFile(f, "rw")) {
            long len = r.length();
            int n = (int) Math.min(len, 256 * 1024);
            byte[] b = new byte[n];
            r.seek(len - n);
            r.readFully(b);
            int end = n;
            while (end > 0) {
                if (b[end - 1] != '\n') {
                    end--;
                    continue;
                }
                int s = end - 1;
                while (s > 0 && b[s - 1] != '\n') s--;
                if (valid(b, s, end - 1)) break;
                end = s;
            }
            if (end == 0 && n < len) return; // niets herkenbaars in het staartstuk: niets weggooien
            long keep = len - n + end;
            if (keep < len) r.setLength(keep);
        }
    }
}
