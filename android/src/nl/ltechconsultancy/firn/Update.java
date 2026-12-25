package nl.ltechconsultancy.firn;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Updateknop, het deel zonder Android: versies vergelijken, het antwoord van GitHub lezen, ophalen en controleren.
 * Er gaat niets over de gebruiker mee: geen token, geen toestel-id, alleen "Firn/<versie>". Pure Java, getest op de JVM.
 */
final class Update {
    static final long AUTO_EVERY_MS = 24 * 3600_000L, MANUAL_EVERY_MS = 60_000L;
    static final int MAX_ANSWER = 1_000_000, REDIRECTS = 5;
    static final long MAX_APK = 300_000_000L;

    static final class Release {
        String version, notes, url, sha;
        long size;
    }

    /** why: net | rate | http | bad | insecure | stopped | size | sha | storage */
    static final class Fail extends IOException {
        final String why;

        Fail(String why) {
            super(why);
            this.why = why;
        }
    }

    interface Allow { boolean url(URL u); }

    interface Progress { void at(long bytes); }

    /** Alleen https, ook na een omleiding. */
    static final Allow HTTPS = u -> "https".equalsIgnoreCase(u.getProtocol());

    // ------------------------------------------------------------------ versies

    /** "v0.3.10" -> [0,3,10]. null als er geen getal in staat. Alles na een streepje telt niet. */
    static long[] parts(String v) {
        if (v == null) return null;
        String s = v.trim();
        if (s.startsWith("v") || s.startsWith("V")) s = s.substring(1);
        if (!s.matches("[0-9]{1,9}(\\.[0-9]{1,9}){0,5}([-+ ].*)?")) return null;
        String[] p = s.split("[-+ ]", 2)[0].split("\\.");
        long[] out = new long[p.length];
        for (int i = 0; i < p.length; i++) out[i] = Long.parseLong(p[i]);
        return out;
    }

    /** Als getallen: 0.3.10 is nieuwer dan 0.3.9. Onleesbaar is nooit nieuwer. */
    static boolean newer(String found, String mine) {
        long[] a = parts(found), b = parts(mine);
        if (a == null || b == null) return false;
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            long x = i < a.length ? a[i] : 0, y = i < b.length ? b[i] : 0;
            if (x != y) return x > y;
        }
        return false;
    }

    /** Vanzelf hooguit 1x per dag, met de hand hooguit 1x per minuut. Een klok die terugging blokkeert niets. */
    static boolean mayCheck(boolean manual, long lastAuto, long lastManual, long now) {
        if (manual) return now < lastManual || now - lastManual >= MANUAL_EVERY_MS;
        long last = Math.max(lastAuto, lastManual);
        return now < last || now - last >= AUTO_EVERY_MS;
    }

    // ------------------------------------------------------------------ antwoord lezen

    /** Antwoord van releases/latest. Zonder APK, grootte of sha256 is het niet bruikbaar. */
    static Release parse(String json) throws Fail {
        Object o = new Json(json).document();
        if (!(o instanceof Map)) throw new Fail("bad");
        Map<?, ?> m = (Map<?, ?>) o;
        Object tag = m.get("tag_name"), body = m.get("body"), assets = m.get("assets");
        if (!(tag instanceof String) || parts((String) tag) == null || !(assets instanceof List)) throw new Fail("bad");
        for (Object a : (List<?>) assets) {
            if (!(a instanceof Map)) continue;
            Map<?, ?> x = (Map<?, ?>) a;
            Object name = x.get("name"), size = x.get("size"), url = x.get("browser_download_url"), digest = x.get("digest");
            if (!(name instanceof String) || !((String) name).toLowerCase(Locale.ROOT).endsWith(".apk")) continue;
            if (!(size instanceof Long) || (Long) size <= 0 || (Long) size > MAX_APK || !(url instanceof String)
                    || !(digest instanceof String) || !((String) digest).toLowerCase(Locale.ROOT).matches("sha256:[0-9a-f]{64}")) {
                throw new Fail("bad");
            }
            Release r = new Release();
            String t = ((String) tag).trim();
            r.version = t.startsWith("v") || t.startsWith("V") ? t.substring(1) : t;
            r.notes = body instanceof String ? ((String) body).replace("\r", "").trim() : "";
            if (r.notes.length() > 4000) r.notes = r.notes.substring(0, 4000) + " ...";
            r.url = (String) url;
            r.size = (Long) size;
            r.sha = ((String) digest).substring(7).toLowerCase(Locale.ROOT);
            return r;
        }
        throw new Fail("bad");
    }

    /** Kleine JSON-lezer: op de JVM is org.json er niet. */
    private static final class Json {
        private final String s;
        private int i, depth;

        Json(String s) { this.s = s == null ? "" : s; }

        Object document() throws Fail {
            Object v = value();
            space();
            if (i != s.length()) throw new Fail("bad");
            return v;
        }

        private void space() {
            while (i < s.length() && " \t\r\n".indexOf(s.charAt(i)) >= 0) i++;
        }

        private char peek() throws Fail {
            space();
            if (i >= s.length()) throw new Fail("bad");
            return s.charAt(i);
        }

        private Object value() throws Fail {
            char c = peek();
            if (c == '"') return string();
            if (c == '{' || c == '[') {
                if (++depth > 40) throw new Fail("bad");
                Object v = c == '{' ? object() : array();
                depth--;
                return v;
            }
            if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
            if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
            if (s.startsWith("null", i)) { i += 4; return null; }
            int from = i;
            while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
            String n = s.substring(from, i);
            try {
                if (n.matches("-?[0-9]{1,18}")) return Long.valueOf(n);
                return Double.valueOf(n);
            } catch (NumberFormatException e) {
                throw new Fail("bad");
            }
        }

        private Map<String, Object> object() throws Fail {
            Map<String, Object> m = new LinkedHashMap<>();
            i++;
            if (peek() == '}') { i++; return m; }
            while (true) {
                if (peek() != '"') throw new Fail("bad");
                String k = string();
                if (peek() != ':') throw new Fail("bad");
                i++;
                m.put(k, value());
                char c = peek();
                i++;
                if (c == '}') return m;
                if (c != ',') throw new Fail("bad");
            }
        }

        private List<Object> array() throws Fail {
            List<Object> l = new ArrayList<>();
            i++;
            if (peek() == ']') { i++; return l; }
            while (true) {
                l.add(value());
                char c = peek();
                i++;
                if (c == ']') return l;
                if (c != ',') throw new Fail("bad");
            }
        }

        private String string() throws Fail {
            StringBuilder b = new StringBuilder();
            i++;
            while (i < s.length()) {
                char c = s.charAt(i++);
                if (c == '"') return b.toString();
                if (c != '\\') { b.append(c); continue; }
                if (i >= s.length()) break;
                char e = s.charAt(i++);
                if (e == 'n') b.append('\n');
                else if (e == 't') b.append('\t');
                else if (e == 'r') b.append('\r');
                else if (e == 'b') b.append('\b');
                else if (e == 'f') b.append('\f');
                else if (e == '"' || e == '\\' || e == '/') b.append(e);
                else if (e == 'u' && i + 4 <= s.length() && s.substring(i, i + 4).matches("[0-9a-fA-F]{4}")) {
                    b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                    i += 4;
                } else throw new Fail("bad");
            }
            throw new Fail("bad");
        }
    }

    // ------------------------------------------------------------------ ophalen

    /** GET met zelf gevolgde omleidingen: elk adres moet door 'allow'. */
    private static HttpURLConnection open(String address, String version, String accept, Allow allow) throws IOException {
        URL url = new URL(address);
        for (int hop = 0; hop <= REDIRECTS; hop++) {
            if (!allow.url(url)) throw new Fail("insecure");
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(10_000);
            c.setReadTimeout(20_000);
            c.setRequestProperty("User-Agent", "Firn/" + version);
            c.setRequestProperty("Accept", accept);
            c.setRequestProperty("Accept-Encoding", "identity"); // grootte moet precies kloppen
            int code = c.getResponseCode();
            if (code == 200) return c;
            String to = c.getHeaderField("Location");
            c.disconnect();
            if (code == 403 || code == 429) throw new Fail("rate");
            if (code < 300 || code > 399 || to == null) throw new Fail("http");
            url = new URL(url, to);
        }
        throw new Fail("http");
    }

    static String fetch(String address, String version, Allow allow) throws Fail {
        try {
            HttpURLConnection c = open(address, version, "application/vnd.github+json", allow);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 14);
                byte[] buf = new byte[1 << 13];
                long end = System.nanoTime() + 30_000_000_000L;
                for (int n; (n = in.read(buf)) >= 0; ) {
                    out.write(buf, 0, n);
                    if (out.size() > MAX_ANSWER) throw new Fail("bad");
                    if (System.nanoTime() > end) throw new Fail("net");
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            } finally {
                c.disconnect();
            }
        } catch (Fail f) {
            throw f;
        } catch (IOException | RuntimeException e) {
            throw new Fail("net");
        }
    }

    /**
     * Naar 'to'. Grootte en sha256 moeten kloppen met het antwoord, anders is het bestand weg.
     * Netwerkfout en schrijffout krijgen elk hun eigen reden.
     */
    static void download(Release r, File to, String version, Allow allow, AtomicBoolean stop, Progress progress) throws Fail {
        boolean ok = false;
        try {
            HttpURLConnection c = open(r.url, version, "application/octet-stream", allow);
            MessageDigest sha = sha();
            long got = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = create(to)) {
                byte[] buf = new byte[1 << 16];
                for (int n; (n = in.read(buf)) >= 0; ) {
                    if (stop.get()) throw new Fail("stopped");
                    got += n;
                    if (got > r.size) throw new Fail("size");
                    sha.update(buf, 0, n);
                    try {
                        out.write(buf, 0, n);
                    } catch (IOException e) {
                        throw new Fail("storage");
                    }
                    progress.at(got);
                }
            } finally {
                c.disconnect();
            }
            if (stop.get()) throw new Fail("stopped");
            if (got != r.size) throw new Fail("size");
            if (!hex(sha.digest()).equals(r.sha)) throw new Fail("sha");
            ok = true;
        } catch (Fail f) {
            throw f;
        } catch (IOException | RuntimeException e) {
            throw new Fail(stop.get() ? "stopped" : "net");
        } finally {
            if (!ok) to.delete();
        }
    }

    private static OutputStream create(File f) throws Fail {
        try {
            return new FileOutputStream(f);
        } catch (IOException e) {
            throw new Fail("storage");
        }
    }

    static MessageDigest sha() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
        return s.toString();
    }

    static String sha256(File f) throws IOException {
        MessageDigest sha = sha();
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[1 << 16];
            for (int n; (n = in.read(buf)) >= 0; ) sha.update(buf, 0, n);
        }
        return hex(sha.digest());
    }

    // ------------------------------------------------------------------ regels voor weigeren

    /**
     * Alles moet kloppen voor Android het te zien krijgt. null = goed, anders: size | sha | pkg | signer | code.
     * certs = sha256 van de ondertekencertificaten.
     */
    static String refuse(Release r, long size, String sha, String pkg, String myPkg,
                         Set<String> certs, Set<String> myCerts, long code, long myCode) {
        if (r == null || size != r.size) return "size";
        if (r.sha == null || !r.sha.equals(sha)) return "sha";
        if (pkg == null || !pkg.equals(myPkg)) return "pkg";
        if (certs == null || myCerts == null || certs.isEmpty() || !certs.equals(myCerts)) return "signer";
        if (code <= myCode) return "code";
        return null;
    }

    private Update() { }
}
