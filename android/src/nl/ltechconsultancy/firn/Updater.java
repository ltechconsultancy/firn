package nl.ltechconsultancy.firn;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Updateknop, het Android-deel: kijken, na een tik downloaden, controleren en via PackageInstaller installeren.
 * Eén per proces, zodat een download doorloopt als de pagina opnieuw laadt. De zinnen staan in web/js/update.js.
 *
 * status: idle | checking | downloading | ready (gecontroleerd op de telefoon) | permission | installing | confirm
 */
final class Updater {
    static final String ACTION = "nl.ltechconsultancy.firn.INSTALL";

    private static Updater instance;

    static synchronized Updater get(Context c) {
        if (instance == null) instance = new Updater(c.getApplicationContext());
        return instance;
    }

    /** De activity: window.onFirnUpdate() aanroepen. */
    volatile Runnable listener;

    private final Context app;
    private final SharedPreferences prefs;
    private String status = "idle", msg;
    private Update.Release rel;
    private long done, told;
    private AtomicBoolean job;
    private Intent confirm;       // venster van Android dat nog open moet
    private boolean installNext;  // download klaar terwijl de app niet in beeld was

    private Updater(Context c) {
        app = c;
        prefs = c.getSharedPreferences("update", Context.MODE_PRIVATE);
        String v = prefs.getString("version", null);
        if (v != null && Update.newer(v, BuildInfo.VERSION)) {
            rel = new Update.Release();
            rel.version = v;
            rel.notes = prefs.getString("notes", "");
            rel.url = prefs.getString("url", "");
            rel.sha = prefs.getString("sha", "");
            rel.size = prefs.getLong("size", 0);
            clean(file(rel)); // halve downloads van een vorige keer
            if (file(rel).length() == rel.size) {
                status = "ready";
                installNext = prefs.getBoolean("waiting", false);
            }
        } else {
            forget(); // al bijgewerkt, of niets bekend: oude downloads weg
        }
        String to = prefs.getString("installing", null);
        if (to != null && !Update.newer(to, BuildInfo.VERSION)) {
            msg = "installed";
            prefs.edit().remove("installing").apply();
        }
    }

    /** Kwam deze nieuwe versie via de updateknop? */
    synchronized boolean installedByUs() {
        return "installed".equals(msg);
    }

    private File dir() {
        File d = new File(app.getCacheDir(), "update");
        d.mkdirs();
        return d;
    }

    private File file(Update.Release r) {
        return new File(dir(), "firn-" + r.version.replaceAll("[^0-9A-Za-z.]", "_") + ".apk");
    }

    private void clean(File keep) {
        File[] all = dir().listFiles();
        if (all != null) for (File f : all) if (!f.equals(keep)) f.delete();
    }

    private void forget() {
        rel = null;
        prefs.edit().remove("waiting").remove("version").remove("notes").remove("url").remove("sha").remove("size").apply();
        clean(null);
    }

    private void remember(Update.Release r) {
        rel = r;
        prefs.edit().putString("version", r.version).putString("notes", r.notes).putString("url", r.url)
                .putString("sha", r.sha).putLong("size", r.size).apply();
    }

    private void tell() {
        Rec.MAIN.post(() -> {
            Runnable r = listener;
            if (r != null) r.run();
        });
    }

    private synchronized void end(String status, String msg) {
        this.status = status;
        this.msg = msg;
        tell();
    }

    private boolean busy() {
        return status.equals("checking") || status.equals("downloading") || status.equals("installing");
    }

    private boolean recording() {
        return Rec.activeId(app) != null; // ook gepauzeerd
    }

    private boolean online() {
        ConnectivityManager cm = app.getSystemService(ConnectivityManager.class);
        if (cm == null) return true;
        Network n = cm.getActiveNetwork();
        NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private static String result(String reason) {
        return reason == null ? "{\"ok\":true}" : "{\"ok\":false,\"reason\":\"" + reason + "\"}";
    }

    synchronized String info() {
        try {
            ConnectivityManager cm = app.getSystemService(ConnectivityManager.class);
            return new JSONObject().put("version", BuildInfo.VERSION).put("status", status)
                    .put("msg", msg == null ? JSONObject.NULL : msg)
                    .put("release", rel == null ? JSONObject.NULL : new JSONObject()
                            .put("version", rel.version).put("size", rel.size).put("notes", rel.notes))
                    .put("done", done)
                    .put("metered", cm != null && cm.isActiveNetworkMetered())
                    .put("recording", recording())
                    .put("auto", Rec.auto(app))
                    .toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    // ------------------------------------------------------------------ kijken

    synchronized String check(boolean manual) {
        if (busy() || status.equals("confirm") || status.equals("permission")) return result("busy");
        if (!Rec.visible) return result("background"); // nooit in de achtergrond
        long now = System.currentTimeMillis();
        if (!Update.mayCheck(manual, prefs.getLong("auto", 0), prefs.getLong("manual", 0), now)) return result("wacht");
        if (!online()) {
            if (manual) end(status, "offline");
            return result("offline");
        }
        prefs.edit().putLong(manual ? "manual" : "auto", now).apply();
        String before = status;
        String kept = manual ? null : msg; // vanzelf kijken wist niet wat er net gebeurd is
        status = "checking";
        msg = kept;
        tell();
        new Thread(() -> {
            try {
                Update.Release r = Update.parse(Update.fetch(BuildInfo.UPDATE_URL, BuildInfo.VERSION, Update.HTTPS));
                synchronized (this) {
                    if (!Update.newer(r.version, BuildInfo.VERSION)) {
                        forget();
                        end("idle", manual ? "none" : kept);
                    } else {
                        boolean same = rel != null && rel.sha.equals(r.sha) && rel.size == r.size && rel.version.equals(r.version);
                        remember(r);
                        if (!same) clean(null);
                        end(file(r).length() == r.size ? "ready" : "idle", same ? kept : null);
                    }
                }
            } catch (Update.Fail f) {
                end(before, manual ? f.why : kept); // vanzelf mislukt: stil
            } catch (RuntimeException e) {
                Log.w(Rec.TAG, "update", e);
                end(before, manual ? "bad" : kept);
            }
        }, "update-kijk").start();
        return result(null);
    }

    // ------------------------------------------------------------------ downloaden (alleen na een tik)

    synchronized String download() {
        if (busy()) return result("busy");
        if (recording()) { end(status, "recording"); return result("recording"); }
        if (rel == null) return result("none");
        if (status.equals("ready") || status.equals("confirm") || status.equals("permission")) return install();
        if (!online()) { end("idle", "offline"); return result("offline"); }
        clean(null);
        // het bestand zelf, de kopie van Android en het uitpakken
        if (dir().getUsableSpace() < rel.size * 3 + 50_000_000L) { end("idle", "space"); return result("space"); }
        Update.Release r = rel;
        AtomicBoolean stop = new AtomicBoolean();
        job = stop;
        done = 0;
        status = "downloading";
        msg = null;
        tell();
        File part = new File(dir(), "deel-" + System.nanoTime() + ".part");
        new Thread(() -> {
            String why = null;
            try {
                Update.download(r, part, BuildInfo.VERSION, Update.HTTPS, stop, n -> progress(stop, n));
            } catch (Update.Fail f) {
                why = f.why;
            }
            synchronized (this) {
                if (job != stop || stop.get()) { part.delete(); return; } // gestopt: cancel() heeft het al gezegd
                if (why == null && !part.renameTo(file(r))) why = "storage";
                if (why == null) why = verify(file(r), r);
                if (why != null) {
                    part.delete();
                    file(r).delete();
                    end("idle", why.equals("storage") && dir().getUsableSpace() < r.size ? "space" : why);
                    return;
                }
                status = "ready";
                if (Rec.visible) install();
                else installNext = true;
                tell();
            }
        }, "update-haal").start();
        return result(null);
    }

    private void progress(AtomicBoolean stop, long n) {
        long now = System.nanoTime();
        synchronized (this) {
            if (job != stop || stop.get()) return;
            done = n;
            if (now - told < 300_000_000L) return;
            told = now;
        }
        tell();
    }

    synchronized String cancel() {
        if (!status.equals("downloading")) return result("none");
        job.set(true);
        clean(null);
        end("idle", "stopped");
        return result(null);
    }

    // ------------------------------------------------------------------ controleren en installeren

    /** null = in orde. */
    private String verify(File apk, Update.Release r) {
        try {
            PackageManager pm = app.getPackageManager();
            @SuppressWarnings("deprecation")
            int flags = PackageManager.GET_SIGNING_CERTIFICATES | PackageManager.GET_SIGNATURES;
            PackageInfo new_ = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
            PackageInfo mine = pm.getPackageInfo(app.getPackageName(), flags);
            if (new_ == null) return "invalid";
            return Update.refuse(r, apk.length(), Update.sha256(apk), new_.packageName, app.getPackageName(),
                    certs(new_), certs(mine), new_.getLongVersionCode(), mine.getLongVersionCode());
        } catch (IOException | PackageManager.NameNotFoundException | RuntimeException e) {
            Log.w(Rec.TAG, "update controle", e);
            return "invalid";
        }
    }

    @SuppressWarnings("deprecation")
    private static Set<String> certs(PackageInfo p) {
        // sommige Android-versies vullen signingInfo niet voor een los bestand: dan de oude lijst
        Signature[] s = p.signingInfo != null ? p.signingInfo.getApkContentsSigners() : null;
        if (s == null || s.length == 0) s = p.signatures;
        Set<String> out = new HashSet<>();
        if (s != null) for (Signature x : s) out.add(Update.hex(Update.sha().digest(x.toByteArray())));
        return out;
    }

    synchronized String install() {
        if (status.equals("installing") || status.equals("downloading")) return result("busy");
        if (recording()) { end(status.equals("confirm") ? "ready" : status, "recording"); return result("recording"); }
        if (rel == null || !file(rel).exists()) { end("idle", null); return result("none"); }
        if (!app.getPackageManager().canRequestPackageInstalls()) {
            prefs.edit().putBoolean("waiting", true).apply();
            end("permission", null);
            return result("permission");
        }
        Update.Release r = rel;
        File apk = file(r);
        status = "installing";
        msg = null;
        confirm = null;
        installNext = false;
        prefs.edit().remove("waiting").apply();
        tell();
        new Thread(() -> write(apk, r), "update-zet").start();
        return result(null);
    }

    private void write(File apk, Update.Release r) {
        String why = verify(apk, r);
        if (why != null) {
            apk.delete();
            end("idle", why);
            return;
        }
        PackageInstaller pi = app.getPackageManager().getPackageInstaller();
        int id = -1;
        try {
            prefs.edit().remove("session").apply(); // meldingen van oude sessies tellen niet meer
            for (PackageInstaller.SessionInfo s : pi.getMySessions()) {
                try {
                    pi.abandonSession(s.getSessionId());
                } catch (RuntimeException ignored) {
                    // al weg
                }
            }
            PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            p.setAppPackageName(app.getPackageName());
            p.setSize(r.size);
            if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            id = pi.createSession(p);
            try (PackageInstaller.Session s = pi.openSession(id)) {
                MessageDigest sha = Update.sha();
                try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("firn.apk", 0, r.size)) {
                    byte[] buf = new byte[1 << 16];
                    for (int n; (n = in.read(buf)) >= 0; ) {
                        sha.update(buf, 0, n);
                        out.write(buf, 0, n);
                    }
                    s.fsync(out);
                }
                // precies wat Android krijgt nog eens nagekeken, en er mag intussen geen opname begonnen zijn
                why = !Update.hex(sha.digest()).equals(r.sha) ? "sha" : recording() ? "recording" : null;
                if (why != null) {
                    s.abandon();
                    if (why.equals("sha")) apk.delete();
                    end(why.equals("sha") ? "idle" : "ready", why);
                    return;
                }
                Intent back = new Intent(app, UpdateReceiver.class).setAction(ACTION);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent done = PendingIntent.getBroadcast(app, id, back, flags); // Android vult de uitkomst in
                synchronized (this) {
                    prefs.edit().putInt("session", id).putString("installing", r.version).commit();
                    status = "confirm";
                }
                s.commit(done.getIntentSender());
                tell();
            }
        } catch (IOException | RuntimeException e) {
            Log.w(Rec.TAG, "update installeren", e);
            if (id >= 0) {
                try {
                    pi.abandonSession(id);
                } catch (RuntimeException ignored) {
                    // al weg
                }
            }
            String text = String.valueOf(e.getMessage());
            end("ready", e instanceof SecurityException ? "blocked"
                    : text.contains("ENOSPC") || dir().getUsableSpace() < r.size ? "space" : "failed");
        }
    }

    /** Uitkomst van de sessie, via UpdateReceiver. */
    synchronized void outcome(Intent i) {
        int id = i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
        if (id != prefs.getInt("session", -1)) return; // van een sessie die we zelf weggooiden
        int code = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (code == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @SuppressWarnings("deprecation")
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            confirm = ask;
            status = "confirm";
            if (Rec.visible) ask(); // anders bij terugkomst
            tell();
            return;
        }
        confirm = null;
        prefs.edit().remove("session").apply();
        if (code == PackageInstaller.STATUS_SUCCESS) { // meestal is de app dan al weg
            end("idle", "installed");
            return;
        }
        prefs.edit().remove("installing").apply();
        String why;
        switch (code) {
            case PackageInstaller.STATUS_FAILURE_ABORTED: why = "cancelled"; break;
            case PackageInstaller.STATUS_FAILURE_BLOCKED: why = "blocked"; break;
            case PackageInstaller.STATUS_FAILURE_STORAGE: why = "space"; break;
            case PackageInstaller.STATUS_FAILURE_CONFLICT: why = "conflict"; break;
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE: why = "incompatible"; break;
            case PackageInstaller.STATUS_FAILURE_INVALID: why = "invalid"; break;
            default: why = "failed";
        }
        Log.w(Rec.TAG, "update: " + code + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        if (why.equals("invalid") && rel != null) file(rel).delete();
        end(rel != null && file(rel).exists() ? "ready" : "idle", why);
    }

    private void ask() {
        Intent ask = confirm;
        confirm = null;
        try {
            app.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "update venster", e);
            end("ready", "noconfirm");
        }
    }

    // ------------------------------------------------------------------ rondom

    /** Scherm naar de instelling "apps installeren" van Firn. */
    String allow(MainActivity a) {
        a.runOnUiThread(() -> {
            if (!a.startSafely(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName())))) {
                a.startSafely(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + app.getPackageName())));
            }
        });
        return result(null);
    }

    /** Terug in de app: na de instelling verder, of het venster van Android alsnog openen. */
    synchronized void resumed() {
        if (status.equals("permission")) {
            if (app.getPackageManager().canRequestPackageInstalls()) install();
            else msg = "permission_off";
        } else if (status.equals("confirm") && confirm != null) {
            ask();
        } else if (status.equals("ready") && installNext) {
            install();
        }
        tell();
    }

    /** Begint er een opname terwijl Android nog op antwoord wacht, dan gaat de installatie niet door. */
    synchronized void recordingChanged() {
        if (!status.equals("confirm") || !recording()) return;
        int id = prefs.getInt("session", -1);
        prefs.edit().remove("session").remove("installing").apply();
        confirm = null;
        try {
            app.getPackageManager().getPackageInstaller().abandonSession(id);
        } catch (RuntimeException ignored) {
            // al klaar of weg
        }
        end("ready", "recording");
    }

    /** window.FirnUpdate. Alles synchroon, JSON terug; daarna meldt window.onFirnUpdate() elke verandering. */
    static final class Js {
        private final MainActivity a;
        private final Updater u;

        Js(MainActivity a) {
            this.a = a;
            this.u = Updater.get(a);
        }

        @JavascriptInterface public String info() { return a.pageOk ? u.info() : "{}"; }

        /** manual=false: hooguit 1x per dag. reason: busy | background | wacht | offline. */
        @JavascriptInterface public String check(boolean manual) { return a.pageOk ? u.check(manual) : result("busy"); }

        /** Alleen na een tik. reason: busy | recording | none | offline | space. */
        @JavascriptInterface public String download() { return a.pageOk ? u.download() : result("busy"); }

        @JavascriptInterface public String cancel() { return a.pageOk ? u.cancel() : result("none"); }

        /** reason: busy | recording | none | permission. */
        @JavascriptInterface public String install() { return a.pageOk ? u.install() : result("busy"); }

        @JavascriptInterface public String allow() { return a.pageOk ? u.allow(a) : result("busy"); }
    }
}
