package nl.ltechconsultancy.firn;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.File;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URL;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/** Update.java tegen een webserver op dit toestel. Er gaat niets naar buiten. */
public class UpdateTest {
    static int n;
    static void ok(boolean b, String s) { if (!b) throw new AssertionError(s); n++; }

    /** Alleen voor de test: ook gewoon http naar 127.0.0.1. */
    static final Update.Allow LOCAL = u -> "127.0.0.1".equals(u.getHost());

    static void send(HttpExchange x, int code, byte[] b) throws IOException {
        x.sendResponseHeaders(code, b.length == 0 ? -1 : b.length);
        if (b.length > 0) x.getResponseBody().write(b);
        x.close();
    }

    static String answer(String tag, String body, String name, long size, String url, String digest) {
        return "{\"url\":\"https://api.github.com/x\",\"id\":123456789,\"prerelease\":false,\"author\":{\"login\":\"x\",\"n\":[1,2.5,-3e2,true,null,{}]},"
                + "\"tag_name\":\"" + tag + "\",\"body\":\"" + body + "\",\"assets\":["
                + "{\"name\":\"notities.txt\",\"size\":3,\"browser_download_url\":\"https://x/n\",\"digest\":null},"
                + "{\"name\":\"" + name + "\",\"size\":" + size + ",\"browser_download_url\":\"" + url + "\""
                + (digest == null ? "" : ",\"digest\":\"" + digest + "\"") + "}]}";
    }

    static String why(Callable c) {
        try {
            c.call();
            return null;
        } catch (Update.Fail f) {
            return f.why;
        }
    }

    interface Callable { void call() throws Update.Fail; }

    static void versions() {
        ok(Update.newer("v0.3.10", "0.3.9"), "0.3.10 > 0.3.9");
        ok(!Update.newer("0.3.9", "0.3.10"), "0.3.9 < 0.3.10");
        ok(Update.newer("0.4", "0.3.9") && Update.newer("1.0.0", "0.9.9") && Update.newer("0.3.1.1", "0.3.1"), "meer of minder delen");
        ok(!Update.newer("v0.3.1", "0.3.1") && !Update.newer("0.3", "0.3.0"), "gelijk is niet nieuwer");
        ok(Update.newer("v0.3.2-beta", "0.3.1") && !Update.newer("0.3.1-beta", "0.3.1"), "achtervoegsel telt niet");
        for (String s : new String[]{null, "", "nieuw", "v", "0..1", "1.2.3x", "99999999999"}) ok(!Update.newer(s, "0.3.1"), "onleesbaar " + s);
    }

    static void limits() {
        long day = 86_400_000L, now = 1_700_000_000_000L;
        ok(Update.mayCheck(false, 0, 0, now), "eerste keer");
        ok(!Update.mayCheck(false, now - day + 1, 0, now) && Update.mayCheck(false, now - day, 0, now), "vanzelf 1x per dag");
        ok(!Update.mayCheck(false, 0, now - 3_600_000, now), "na zelf kijken niet ook nog vanzelf");
        ok(!Update.mayCheck(true, 0, now - 59_999, now) && Update.mayCheck(true, 0, now - 60_000, now), "met de hand 1x per minuut");
        ok(Update.mayCheck(true, now, 0, now), "vanzelf kijken houdt de knop niet tegen");
        ok(Update.mayCheck(false, now + day, 0, now) && Update.mayCheck(true, 0, now + day, now), "klok teruggezet");
    }

    static void answers() throws Exception {
        String sha = "sha256:" + String.join("", Collections.nCopies(64, "A"));
        Update.Release r = Update.parse(answer("v0.3.2", "## Nieuw\\r\\n- Updateknop \\u00e9n \\\"meer\\\" <b>\\/</b>", "firn-v0.3.2.APK", 22_000_000, "https://github.com/a/b.apk", sha));
        ok(r.version.equals("0.3.2") && r.size == 22_000_000 && r.url.equals("https://github.com/a/b.apk"), "velden");
        ok(r.sha.equals(String.join("", Collections.nCopies(64, "a"))), "sha in kleine letters");
        ok(r.notes.equals("## Nieuw\n- Updateknop én \"meer\" <b>/</b>"), "tekst: " + r.notes);
        ok(Update.parse(answer("0.3.2", String.join("", Collections.nCopies(9000, "x")), "a.apk", 1, "https://x/a", sha)).notes.length() < 4100, "lange tekst ingekort");
        String[] bad = {
                answer("v0.3.2", "", "a.apk", 5, "https://x/a", null),
                answer("v0.3.2", "", "a.apk", 5, "https://x/a", "md5:abc"),
                answer("v0.3.2", "", "a.apk", 5, "https://x/a", "sha256:12"),
                answer("v0.3.2", "", "a.apk", 0, "https://x/a", sha),
                answer("v0.3.2", "", "a.apk", 900_000_000_000L, "https://x/a", sha),
                answer("v0.3.2", "", "a.zip", 5, "https://x/a", sha),
                answer("concept", "", "a.apk", 5, "https://x/a", sha),
                "{\"message\":\"Not Found\"}", "[]", "<html>", "", "{\"a\":", "{} x",
                String.join("", Collections.nCopies(5000, "["))};
        for (String s : bad) ok("bad".equals(why(() -> Update.parse(s))), "geweigerd: " + s.substring(0, Math.min(90, s.length())));
    }

    static void rules() {
        Update.Release r = new Update.Release();
        r.size = 100;
        r.sha = "ab";
        Set<String> me = new HashSet<>(Arrays.asList("cert1")), other = new HashSet<>(Arrays.asList("cert2")), both = new HashSet<>(Arrays.asList("cert1", "cert2")), none = new HashSet<>();
        ok(Update.refuse(r, 100, "ab", "nl.x", "nl.x", me, me, 6, 5) == null, "alles goed");
        ok("size".equals(Update.refuse(r, 99, "ab", "nl.x", "nl.x", me, me, 6, 5)), "grootte");
        ok("sha".equals(Update.refuse(r, 100, "ac", "nl.x", "nl.x", me, me, 6, 5)), "sha");
        ok("pkg".equals(Update.refuse(r, 100, "ab", "nl.y", "nl.x", me, me, 6, 5)) && "pkg".equals(Update.refuse(r, 100, "ab", null, "nl.x", me, me, 6, 5)), "pakket");
        for (Set<String> c : Arrays.asList(other, both, none)) ok("signer".equals(Update.refuse(r, 100, "ab", "nl.x", "nl.x", c, me, 6, 5)), "ondertekenaar " + c);
        ok("signer".equals(Update.refuse(r, 100, "ab", "nl.x", "nl.x", none, none, 6, 5)), "geen certificaten is nooit goed");
        ok("code".equals(Update.refuse(r, 100, "ab", "nl.x", "nl.x", me, me, 5, 5)) && "code".equals(Update.refuse(r, 100, "ab", "nl.x", "nl.x", me, me, 4, 5)), "versionCode");
    }

    static void network() throws Exception {
        byte[] apk = new byte[900_000];
        new Random(7).nextBytes(apk);
        String sha = Update.hex(Update.sha().digest(apk));
        AtomicReference<String> seen = new AtomicReference<>("");
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        String o = "http://127.0.0.1:" + s.getAddress().getPort();
        s.createContext("/latest", x -> { seen.set(x.getRequestHeaders().entrySet().toString()); send(x, 200, answer("v0.3.2", "Nieuw", "firn-v0.3.2.apk", apk.length, o + "/om", "sha256:" + sha).getBytes("UTF-8")); });
        s.createContext("/om", x -> { x.getResponseHeaders().set("Location", "/apk"); send(x, 302, new byte[0]); });
        s.createContext("/apk", x -> { seen.set(x.getRequestHeaders().entrySet().toString()); send(x, 200, apk); });
        s.createContext("/naarbuiten", x -> { x.getResponseHeaders().set("Location", "http://voorbeeld.invalid/x.apk"); send(x, 302, new byte[0]); });
        s.createContext("/rondje", x -> { x.getResponseHeaders().set("Location", "/rondje"); send(x, 302, new byte[0]); });
        s.createContext("/weg", x -> send(x, 404, new byte[0]));
        s.createContext("/druk", x -> send(x, 403, "rate limit".getBytes("UTF-8")));
        s.createContext("/groot", x -> send(x, 200, new byte[Update.MAX_ANSWER + 10]));
        s.start();
        File dir = Files.createTempDirectory("firn-update").toFile(), to = new File(dir, "a.part");
        try {
            Update.Release r = Update.parse(Update.fetch(o + "/latest", "0.3.1", LOCAL));
            ok(r.version.equals("0.3.2") && r.url.equals(o + "/om"), "antwoord");
            String h = seen.get().toLowerCase();
            ok(seen.get().contains("Firn/0.3.1]") && !h.contains("cookie") && !h.contains("authorization") && !h.contains("accept-language"), "kopregels " + seen.get());

            ok("insecure".equals(why(() -> Update.fetch(o + "/latest", "1", Update.HTTPS))), "http geweigerd");
            ok("insecure".equals(why(() -> Update.fetch("ftp://x/y", "1", Update.HTTPS))) || "net".equals(why(() -> Update.fetch("ftp://x/y", "1", Update.HTTPS))), "ander schema");
            ok("insecure".equals(why(() -> Update.fetch(o + "/naarbuiten", "1", LOCAL))), "omleiding wordt ook gecontroleerd");
            ok("http".equals(why(() -> Update.fetch(o + "/rondje", "1", LOCAL))), "niet eindeloos omleiden");
            ok("http".equals(why(() -> Update.fetch(o + "/weg", "1", LOCAL))), "404");
            ok("rate".equals(why(() -> Update.fetch(o + "/druk", "1", LOCAL))), "403");
            ok("bad".equals(why(() -> Update.fetch(o + "/groot", "1", LOCAL))), "te groot antwoord");

            AtomicLong last = new AtomicLong();
            AtomicBoolean go = new AtomicBoolean();
            Update.download(r, to, "0.3.1", LOCAL, go, at -> { ok(at >= last.get(), "voortgang loopt op"); last.set(at); });
            ok(to.length() == apk.length && Arrays.equals(Files.readAllBytes(to.toPath()), apk) && last.get() == apk.length, "gedownload via omleiding");
            ok(Update.sha256(to).equals(sha), "sha van bestand");
            ok(seen.get().contains("Firn/0.3.1]") && !seen.get().toLowerCase().contains("cookie"), "kopregels download");

            to.delete();
            r.sha = sha.replace(sha.charAt(0), sha.charAt(0) == '0' ? '1' : '0');
            ok("sha".equals(why(() -> Update.download(r, to, "1", LOCAL, go, at -> { }))) && !to.exists(), "foute sha: weg");
            r.sha = sha;
            r.size = apk.length + 1;
            ok("size".equals(why(() -> Update.download(r, to, "1", LOCAL, go, at -> { }))) && !to.exists(), "te kort: weg");
            r.size = apk.length - 1;
            ok("size".equals(why(() -> Update.download(r, to, "1", LOCAL, go, at -> { }))) && !to.exists(), "te lang: weg");
            r.size = apk.length;
            AtomicBoolean stop = new AtomicBoolean();
            ok("stopped".equals(why(() -> Update.download(r, to, "1", LOCAL, stop, at -> stop.set(true)))) && !to.exists(), "stopknop: weg");
            ok("insecure".equals(why(() -> Update.download(r, to, "1", Update.HTTPS, go, at -> { }))) && !to.exists(), "download alleen https");
            ok("storage".equals(why(() -> Update.download(r, new File(dir, "nee/a.part"), "1", LOCAL, go, at -> { }))), "niet te schrijven");
        } finally {
            s.stop(0);
            to.delete();
            dir.delete();
        }
        ok("net".equals(why(() -> Update.fetch(o + "/latest", "1", LOCAL))), "server weg");
    }

    public static void main(String[] a) throws Exception {
        versions();
        limits();
        answers();
        rules();
        network();
        ok(Update.HTTPS.url(new URL("https://api.github.com/")) && !Update.HTTPS.url(new URL("http://api.github.com/")), "https");
        System.out.println("UpdateTest: " + n + " goed");
    }
}
