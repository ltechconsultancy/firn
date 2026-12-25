package nl.ltechconsultancy.firn;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.zip.GZIPInputStream;

/**
 * Haalt de openbare liftpagina's van skigebieden op. Een WebView mag dat zelf niet (CORS). Alleen deze lijst, geen cookies,
 * geen doorverwijzingen, niets over de gebruiker mee. In de openbare versie is de lijst leeg. Pure Java.
 */
final class Bron {
    interface Done { void done(String key, boolean ok, int status); }

    static final int MAX = 3_000_000, LIMIT_MS = 20_000;
    static final long GAP_MS = 55_000;
    static final Map<String, String> PAGES = new HashMap<>();
    private static final Map<String, Long> started = new HashMap<>();
    private static final Map<String, byte[]> got = new ConcurrentHashMap<>();
    private static final ThreadPoolExecutor pool = new ThreadPoolExecutor(1, 1, 30, TimeUnit.SECONDS, new LinkedBlockingQueue<>(), r -> {
        Thread t = new Thread(r, "bron");
        t.setDaemon(true);
        return t;
    });
    static { pool.allowCoreThreadTimeOut(true); }

    /** Begint op de achtergrond. null = begonnen, anders de reden: key (staat niet op de lijst) | wacht (net nog gedaan). nowMs = klok die altijd doorloopt. */
    static String start(String key, String version, long nowMs, Done cb) {
        String url = key == null ? null : PAGES.get(key);
        if (url == null) return "key";
        synchronized (started) {
            Long last = started.get(key);
            if (last != null && nowMs - last < GAP_MS) return "wacht";
            started.put(key, nowMs);
        }
        pool.execute(() -> {
            int[] status = {0};
            boolean ok = false;
            try {
                got.put(key, get(new URL(url), "Firn/" + version + " (prive ski-app, niet-commercieel)", status));
                ok = true;
            } catch (IOException | RuntimeException e) {
                got.remove(key);
            }
            cb.done(key, ok, status[0]);
        });
        return null;
    }

    /** De opgehaalde pagina, één keer af te halen. */
    static byte[] take(String key) {
        return key == null ? null : got.remove(key);
    }

    static byte[] get(URL url, String agent, int[] status) throws IOException {
        long end = System.nanoTime() + LIMIT_MS * 1_000_000L;
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestProperty("User-Agent", agent);
            c.setRequestProperty("Accept", "text/html");
            c.setRequestProperty("Accept-Encoding", "gzip");
            status[0] = c.getResponseCode();
            String type = c.getContentType();
            if (status[0] != 200 || type == null || !type.startsWith("text/html")) throw new IOException("status " + status[0]);
            try (InputStream raw = c.getInputStream();
                 InputStream in = "gzip".equalsIgnoreCase(c.getContentEncoding()) ? new GZIPInputStream(raw) : raw) {
                ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 17);
                byte[] buf = new byte[1 << 15];
                for (int n; (n = in.read(buf)) >= 0; ) {
                    out.write(buf, 0, n);
                    if (out.size() > MAX) throw new IOException("te groot");
                    if (System.nanoTime() > end) throw new IOException("te traag");
                }
                return out.toByteArray();
            }
        } finally {
            c.disconnect();
        }
    }

    private Bron() { }
}
