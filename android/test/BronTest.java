package nl.ltechconsultancy.firn;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URL;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.GZIPOutputStream;

/** Bron.get tegen een webserver op dit toestel. Er gaat niets naar buiten. */
public class BronTest {
    static int n;
    static void ok(boolean b, String s) { if (!b) throw new AssertionError(s); n++; }
    static void send(HttpExchange x, int code, String type, byte[] b) throws IOException {
        if (type != null) x.getResponseHeaders().set("Content-Type", type);
        x.sendResponseHeaders(code, b.length == 0 ? -1 : b.length);
        if (b.length > 0) x.getResponseBody().write(b);
        x.close();
    }
    static byte[] gz(byte[] b) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); try (GZIPOutputStream g = new GZIPOutputStream(o)) { g.write(b); } return o.toByteArray(); }
    static boolean fails(String u, int code) { int[] st = {0}; try { Bron.get(new URL(u), "x", st); return false; } catch (IOException e) { return st[0] == code; } }

    public static void main(String[] a) throws Exception {
        AtomicReference<String> seen = new AtomicReference<>("");
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        byte[] page = "<html>Königsleiten</html>".getBytes("UTF-8");
        s.createContext("/goed", x -> { seen.set(x.getRequestHeaders().entrySet().toString()); x.getResponseHeaders().set("Content-Encoding", "gzip"); x.getResponseHeaders().set("Set-Cookie", "a=b"); send(x, 200, "text/html; charset=utf-8", gz(page)); });
        s.createContext("/weg", x -> { x.getResponseHeaders().set("Location", "/goed"); send(x, 302, "text/html", page); });
        s.createContext("/groot", x -> { x.getResponseHeaders().set("Content-Encoding", "gzip"); send(x, 200, "text/html", gz(new byte[Bron.MAX + 10])); });
        s.createContext("/json", x -> send(x, 200, "application/json", page));
        s.createContext("/dicht", x -> send(x, 403, "text/html", page));
        s.start();
        try {
            String o = "http://127.0.0.1:" + s.getAddress().getPort();
            int[] st = {0};
            for (int i = 0; i < 2; i++) ok(new String(Bron.get(new URL(o + "/goed"), "Firn/9 (prive ski-app, niet-commercieel)", st), "UTF-8").equals("<html>Königsleiten</html>"), "tekst");
            ok(seen.get().contains("Firn/9 (prive ski-app") && !seen.get().toLowerCase().contains("cookie"), "kopregels " + seen.get());
            ok(fails(o + "/weg", 302), "volgt geen doorverwijzing");
            ok(fails(o + "/groot", 200), "te groot, ook ingepakt");
            ok(fails(o + "/json", 200), "alleen html");
            ok(fails(o + "/dicht", 403), "geweigerd");
        } finally { s.stop(0); }
        ok("key".equals(Bron.start("https://voorbeeld.nl/", "9", 0, null)) && "key".equals(Bron.start(null, "9", 0, null)), "alleen de lijst");
        for (String u : Bron.PAGES.values()) ok(u.startsWith("https://"), "https");
        ok(Bron.take("arena") == null, "leeg");
        System.out.println("BronTest: " + n + " goed");
    }
}
