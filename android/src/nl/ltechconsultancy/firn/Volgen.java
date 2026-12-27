package nl.ltechconsultancy.firn;

import android.app.Notification;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Volgen, de kant van Android: aan- en uitzetten, bewaren en het verkeer met de server. Eén verzoek tegelijk, op een eigen thread.
 * Er kunnen er twee naast elkaar lopen: je plek voor de groep, en een losse volglink. Nooit iets zonder dat de gebruiker het aanzette.
 */
final class Volgen {
    private static final String STOPS = "volgStop", BOOT = "volgBoot", SERVER = "volgServer", ENDED = "volgKlaar", GROUP = "groep";
    private static final int LINK = 0, GROEP = 1;
    private static final ExecutorService NET = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "volgen");
        t.setPriority(Thread.MIN_PRIORITY);
        return t;
    });
    private static boolean loaded, asleep; // asleep: de telefoon is herstart, de gebruiker moet het eerst zien
    private static final Volg[] volg = new Volg[2];
    private static final long[] savedAt = new long[2];

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("volg", Context.MODE_PRIVATE); }
    private static File file(Context c, int k) { return new File(c.getApplicationContext().getFilesDir(), k == LINK ? "volg.txt" : "volg-groep.txt"); }
    private static int boot(Context c) { return Settings.Global.getInt(c.getContentResolver(), Settings.Global.BOOT_COUNT, 0); }

    private static synchronized boolean load(Context c) {
        if (!loaded) {
            loaded = true;
            for (int k = 0; k < 2; k++) try {
                if (file(c, k).exists()) volg[k] = Volg.load(new String(Files.readAllBytes(file(c, k).toPath()), StandardCharsets.UTF_8));
            } catch (IOException e) {
                Log.w(Rec.TAG, "volgen lezen", e);
            }
            asleep = any() && prefs(c).getInt(BOOT, -1) != boot(c);
            for (int k = 0; k < 2; k++) if (volg[k] != null && !volg[k].over(Rec.now()).isEmpty()) forget(c, k, "tijd");
        }
        return any();
    }

    private static boolean any() { return volg[LINK] != null || volg[GROEP] != null; }

    /** Waar de service naar kijkt: leeg = er wordt niets gedeeld. */
    static synchronized Volg[] active(Context c) {
        if (!load(c) || asleep) return NONE;
        return volg[LINK] == null ? new Volg[]{volg[GROEP]} : volg[GROEP] == null ? new Volg[]{volg[LINK]} : new Volg[]{volg[GROEP], volg[LINK]};
    }
    private static final Volg[] NONE = {};

    static synchronized boolean sleeping(Context c) { return load(c) && asleep; }

    private static synchronized void save(Context c, int k, boolean now) {
        long t = System.currentTimeMillis();
        if (volg[k] == null || !now && Math.abs(t - savedAt[k]) < 60_000) return;
        savedAt[k] = t;
        File f = file(c, k), n = new File(f.getPath() + ".nieuw");
        try (FileOutputStream o = new FileOutputStream(n)) {
            o.write(volg[k].save().getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.w(Rec.TAG, "volgen bewaren", e);
            return;
        }
        if (!n.renameTo(f)) Log.w(Rec.TAG, "volgen bewaren");
    }

    private static synchronized void forget(Context c, int k, String why) {
        volg[k] = null;
        if (!any()) asleep = false;
        file(c, k).delete();
        prefs(c).edit().putString(ENDED, why).commit();
    }

    // ------------------------------------------------------------------ aan en uit

    static String server(Context c) {
        return !BuildInfo.VOLG_URL.isEmpty() ? BuildInfo.VOLG_URL : prefs(c).getString(SERVER, "");
    }

    /** null = gelukt, anders de reden. Met de app in beeld. link: meedoen met die van een ander. */
    static String start(Context c, JSONObject o) {
        String text = o.optString("link", ""), name = o.optString("name", "").replaceAll("\\p{Cntrl}", " ").trim();
        JSONObject g = o.optBoolean("groep") ? group(c) : null;
        int k = o.optBoolean("groep") ? GROEP : LINK;
        VolgCode.Link link = k == GROEP ? g == null ? null : new VolgCode.Link(g.optString("base") + "/groep", g.optString("id"), g.optString("key"))
                : text.isEmpty() ? server(c).isEmpty() ? null : VolgCode.make(server(c) + "/volg") : VolgCode.read(text);
        long now = System.currentTimeMillis(), until = Math.min(o.optLong("until", 0), now + Volg.MAX);
        if (link == null) return k == GROEP ? "toegang" : text.isEmpty() ? "server" : "link";
        if (name.isEmpty()) return "name";
        if (until < now + 60_000) return "time";
        if (!Rec.fine(c)) return "permission";
        if (!Rec.gpsOn(c)) return "gps_off";
        if (k == LINK) stop(c, k); // voor de groep begint de server zelf opnieuw
        boolean stats = o.optBoolean("stats", true), track = o.optBoolean("track", true), speed = o.optBoolean("speed", true);
        String who = name.substring(0, Math.min(24, name.length()));
        synchronized (Volgen.class) {
            if (asleep) return "asleep"; // eerst kiezen wat er met het andere delen gebeurt
            volg[k] = k == GROEP ? Volg.group(link, g.optString("p"), g.optString("s"), who, until, stats, track, speed) : new Volg(link, text.isEmpty(), who, until, stats, track, speed, o.optBoolean("open", true));
            prefs(c).edit().putInt(BOOT, boot(c)).remove(ENDED).commit();
            if (k == GROEP) { // een oude stop die nog wachtte op bereik mag dit niet meer wissen
                Set<String> s = new LinkedHashSet<>(prefs(c).getStringSet(STOPS, new LinkedHashSet<>()));
                if (s.removeIf(x -> x.contains(" " + link.server + " "))) prefs(c).edit().putStringSet(STOPS, s).commit();
            }
            save(c, k, true);
        }
        String no = run(c);
        if (no != null) forget(c, k, "");
        return no;
    }

    /** De service laten lopen en meteen laten kijken. */
    private static String run(Context c) {
        RecorderService s = RecorderService.instance;
        if (s == null) {
            try {
                c.startForegroundService(new Intent(c, RecorderService.class));
            } catch (RuntimeException e) {
                Log.w(Rec.TAG, "volgen", e);
                return "service";
            }
        } else s.shareChanged();
        Rec.changed();
        return null;
    }

    /** Verder na een herstart van de telefoon, na een tik in de app. */
    static String wake(Context c) {
        if (!load(c)) return "gone";
        if (!Rec.fine(c)) return "permission";
        if (!Rec.gpsOn(c)) return "gps_off";
        synchronized (Volgen.class) {
            asleep = false;
            prefs(c).edit().putInt(BOOT, boot(c)).commit();
        }
        Rec.notificationManager(c).cancel(Rec.NID_VOLG);
        return run(c);
    }

    /** Bij het openen van de app: weer verder als Android de service stopte, en alsnog wissen wat eerder niet lukte. */
    static void resume(Context c) {
        erase(c);
        if (active(c).length > 0 && RecorderService.instance == null && Rec.fine(c)) run(c);
    }

    static void stop(Context c) {
        stop(c, LINK);
        stop(c, GROEP);
    }

    /** which: link | groep, anders allebei. */
    static void stop(Context c, String which) {
        if (!"groep".equals(which)) stop(c, LINK);
        if (!"link".equals(which)) stop(c, GROEP);
    }

    private static void stop(Context c, int k) {
        synchronized (Volgen.class) {
            load(c);
            Volg v = volg[k];
            if (v == null) return;
            Set<String> s = new LinkedHashSet<>(prefs(c).getStringSet(STOPS, new LinkedHashSet<>()));
            s.add(v.until + " " + v.link.server + " " + v.stopBody());
            prefs(c).edit().putStringSet(STOPS, s).commit(); // eerst opschrijven, dan pas proberen
            forget(c, k, "");
        }
        Rec.notificationManager(c).cancel(Rec.NID_VOLG);
        erase(c);
        ended(c);
    }

    /** Service: de tijd is om, of de server zegt dat het klaar is. */
    static void over(Context c, Volg v, String why) {
        synchronized (Volgen.class) {
            if (volg[v.group ? GROEP : LINK] == v) forget(c, v.group ? GROEP : LINK, why);
        }
        ended(c);
        notice(c, v.group ? "De groep ziet je plek niet meer" : "Je wordt niet meer gevolgd", why.equals("tijd") ? "De gekozen tijd is om. Je plek is gewist." : "Het delen is gestopt. Je plek is gewist.");
    }

    // ------------------------------------------------------------------ de groep

    /** {base, id, key, p, s, name}, of null. Alleen in de eigen map van de app. */
    private static JSONObject group(Context c) {
        try {
            String t = prefs(c).getString(GROUP, null);
            return t == null ? null : new JSONObject(t);
        } catch (JSONException e) {
            return null;
        }
    }

    static boolean groupIn(Context c, JSONObject o) throws JSONException {
        String base = VolgCode.server(o.optString("base"));
        if (base == null || !o.optString("id").matches("[\\w-]{22}") || !o.optString("key").matches("[\\w-]{22}") || !o.optString("p").matches("[\\w-]{11}") || !o.optString("s").matches("[\\w-]{32}")) return false;
        stop(c, GROEP);
        prefs(c).edit().putString(GROUP, o.put("base", base).toString()).commit();
        Rec.changed();
        return true;
    }

    static void groupOut(Context c) {
        stop(c, GROEP);
        JSONObject g = group(c);
        prefs(c).edit().remove(GROUP).commit();
        if (g != null) NET.execute(() -> call(g.optString("base") + "/toegang/api/uit", "{\"p\":\"" + g.optString("p") + "\",\"s\":\"" + g.optString("s") + "\"}", null));
        Rec.changed();
    }

    private static void ended(Context c) {
        RecorderService s = RecorderService.instance;
        if (s != null) s.shareChanged();
        Rec.idle(c);
        Rec.changed();
    }

    /** Wissen op de server. Geen bereik: een paar keer opnieuw, en anders bij het openen van de app. Na de eindtijd wist de server zelf. */
    private static void erase(Context c) { erase(c.getApplicationContext(), 0); }

    private static void erase(Context c, int again) {
        if (prefs(c).getStringSet(STOPS, new LinkedHashSet<>()).isEmpty()) return;
        NET.execute(() -> {
            boolean left = false;
            for (String x : new LinkedHashSet<>(prefs(c).getStringSet(STOPS, new LinkedHashSet<>()))) {
                if (!prefs(c).getStringSet(STOPS, new LinkedHashSet<>()).contains(x)) continue; // intussen weer begonnen
                String[] p = x.split(" ", 3);
                int code = Long.parseLong(p[0]) < System.currentTimeMillis() ? 404 : post(p[1], "stop", p[2], null);
                if (code != 200 && code != 404 && code != 403) {
                    left = true;
                    continue;
                }
                synchronized (Volgen.class) {
                    Set<String> s = new LinkedHashSet<>(prefs(c).getStringSet(STOPS, new LinkedHashSet<>()));
                    s.remove(x);
                    prefs(c).edit().putStringSet(STOPS, s).commit();
                }
            }
            if (left && again < 6) Rec.MAIN.postDelayed(() -> erase(c, again + 1), 10_000L << again);
            Rec.changed();
        });
    }

    // ------------------------------------------------------------------ het verkeer

    /** Service, onder zijn slot. done komt op de thread 'volgen'. Houdt de processor wakker tot het antwoord er is. */
    static void send(Context c, Volg v, Volg.Ask a, Volg.Done done) {
        PowerManager.WakeLock w = c.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "firn:volgen");
        w.acquire(40_000);
        NET.execute(() -> {
            try {
                boolean was = v.made(), bad = v.failing();
                String[] reply = {""};
                done.done(post(v.link.server, a.what, a.body, reply), reply[0]);
                save(c, v.group ? GROEP : LINK, was != v.made());
                if (was != v.made() || bad != v.failing()) Rec.changed(); // anders blijft "Geen bereik" staan
            } finally {
                w.release();
            }
        });
    }

    /** 0 = geen verbinding. Volgt geen doorverwijzing en schrijft niets over de inhoud in het logboek. */
    private static int post(String server, String what, String body, String[] reply) { return call(server + "/api/" + what, body, reply); }

    private static int call(String url, String body, String[] reply) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10_000);
            c.setReadTimeout(15_000);
            c.setUseCaches(false);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("User-Agent", "Firn");
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(b.length);
            try (OutputStream o = c.getOutputStream()) { o.write(b); }
            int code = c.getResponseCode();
            String text = "";
            try (InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream()) {
                byte[] buf = new byte[4096];
                int n = 0;
                for (int r; in != null && n < buf.length && (r = in.read(buf, n, buf.length - n)) > 0; ) n += r;
                text = new String(buf, 0, n, StandardCharsets.UTF_8);
            }
            // een 403 of 404 van iets anders dan onze server (hotelwifi met een inlogpagina) telt als geen verbinding
            if (!text.startsWith("{") || code >= 400 && !text.contains("\"fout\"")) return 0;
            if (reply != null) reply[0] = text;
            return code;
        } catch (IOException | RuntimeException e) {
            return 0;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // ------------------------------------------------------------------ laten zien

    static void notice(Context c, String title, String text) {
        try {
            Rec.notificationManager(c).notify(Rec.NID_VOLG, new Notification.Builder(c, Rec.noteBroken()).setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text)
                    .setAutoCancel(true).setOnlyAlertOnce(true).setContentIntent(Rec.taps(c).open()).build());
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "melding", e);
        }
    }

    /** Na een herstart, of als Android de service stopte: niets verstuurd tot de gebruiker het ziet. */
    static void showAsleep(Context c) { notice(c, "Je plek wordt niet meer gedeeld", "Tik om verder te gaan met delen, of om te stoppen."); }

    /** Voor de pagina. */
    static synchronized JSONObject json(Context c) throws JSONException {
        boolean some = load(c);
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject().put("server", server(c)).put("fixed", !BuildInfo.VOLG_URL.isEmpty()).put("ended", some ? "" : p.getString(ENDED, ""))
                .put("erasing", !p.getStringSet(STOPS, new LinkedHashSet<>()).isEmpty()).putOpt("groep", group(c));
        if (volg[LINK] != null) o.put("on", json(volg[LINK]).put("link", volg[LINK].link.toString()));
        if (volg[GROEP] != null) o.put("deel", json(volg[GROEP]));
        return o;
    }

    private static JSONObject json(Volg v) throws JSONException {
        return new JSONObject().put("me", v.person).put("owner", v.owner).put("name", v.name).put("until", v.until).put("made", v.made())
                .put("eyes", v.eyes).put("people", v.people).put("failing", v.failing()).put("ok", v.okUtc).put("asleep", asleep).put("speed", v.speed).put("stats", v.stats).put("track", v.track);
    }

    static boolean setServer(Context c, String url) {
        String s = url == null || url.trim().isEmpty() ? "" : VolgCode.server(url);
        if (s == null || !BuildInfo.VOLG_URL.isEmpty()) return false;
        prefs(c).edit().putString(SERVER, s).commit();
        return true;
    }

    static void seen(Context c) { prefs(c).edit().remove(ENDED).commit(); }

    private Volgen() { }
}
