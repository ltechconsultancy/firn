package nl.ltechconsultancy.firn;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import java.io.File;
import java.io.IOException;
import java.util.List;
import java.util.Locale;

/** Opnamestand en alles wat activity, service en receiver delen. */
final class Rec {
    static final String TAG = "firn";
    static final int NID_REC = 1, NID_BROKEN = 2, NID_DAY = 3;
    private static final String CH_REC = "opname", CH_BROKEN = "onderbroken", CH_DAY = "dag";
    private static final String KEY_ID = "active";
    /** Langer stil dan dit: dat was gisteren, niet meer in hetzelfde bestand doorgaan. */
    static final long STALE_MS = 8 * 3600 * 1000L;
    static final long WATCHDOG_MS = 10 * 60 * 1000L;

    static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** De activity luistert hier om window.onFirnEvent te roepen. */
    static volatile Runnable listener;

    /** Is de app in beeld? Dan elke seconde een verse meting, anders mag de opname bundelen. */
    static volatile boolean visible;

    static void visible(boolean v) {
        visible = v;
        RecorderService s = RecorderService.instance;
        if (s != null) s.visible(v);
    }

    /** Navigeren: elke meting meteen door naar de pagina, ook met het scherm uit. */
    interface Fixes { void fix(Location l); }
    static volatile Fixes fixes;
    static volatile boolean navigating;

    /** Op weg naar het begin van de route: wel metingen voor de pagina, nog geen opname. */
    static volatile Way.Goal goal;

    /** De route zelf (aan), of helemaal klaar (uit). Allebei het eind van de aanloop. */
    static synchronized void navigate(Context c, boolean on) {
        boolean was = goal != null;
        goal = null;
        navigating = on;
        RecorderService s = RecorderService.instance;
        if (s == null) return;
        s.visible(visible);
        if (was && !on) idle(c);
    }

    /** null = gelukt, anders de reden (zoals bij start). Met de app in beeld. */
    static synchronized String approach(Context c, Way.Goal g) {
        if (!fine(c)) return "permission";
        if (!gpsOn(c)) return "gps_off";
        goal = g;
        navigating = true;
        RecorderService s = RecorderService.instance;
        if (s != null) {
            s.visible(visible);
            notificationManager(c).notify(NID_REC, activeId(c) == null ? waiting(c, true) : s.notice(true));
            return null;
        }
        try {
            c.startForegroundService(new Intent(c, RecorderService.class));
        } catch (RuntimeException e) {
            Log.w(TAG, "aanloop", e);
            goal = null;
            navigating = false;
            return "service";
        }
        return null;
    }

    /** Service: de liften zijn dicht en hij is er niet gekomen. De pagina bewaart de route voor morgen. */
    static synchronized void goalOver(Context c, Way.Goal g) {
        if (goal != g) return;
        goal = null;
        navigating = false;
        idle(c);
        changed();
    }

    /** Heeft de service niets meer te doen, dan weg ermee. */
    private static void idle(Context c) {
        MAIN.post(() -> {
            RecorderService s = RecorderService.instance;
            if (s == null || goal != null || activeId(c) != null) return;
            if (auto(c)) notificationManager(c).notify(NID_REC, waiting(c, gpsOn(c)));
            else s.shutdown();
        });
    }

    static void fix(Location l) {
        if (navigating && fixes != null) MAIN.post(() -> {
            Fixes f = fixes;
            if (f != null) f.fix(l);
        });
    }

    private static TrackStore store;

    static void changed() {
        MAIN.post(() -> {
            Runnable r = listener;
            if (r != null) r.run();
        });
    }

    static synchronized TrackStore store(Context c) {
        if (store == null) store = new TrackStore(new File(c.getApplicationContext().getFilesDir(), "tracks"));
        return store;
    }

    static long now() { return System.currentTimeMillis(); }

    private static Terrain terrain;

    /** Liften, pisten en wegen uit de kaart. Zonder dat bestand werkt alleen opnemen met de hand. */
    static synchronized Terrain terrain(Context c) {
        if (terrain == null) {
            try {
                terrain = Terrain.read(c.getAssets().open("web/data/terrein.txt"));
            } catch (IOException | RuntimeException e) {
                Log.w(TAG, "terrein", e);
                terrain = new Terrain();
            }
        }
        return terrain;
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("rec", Context.MODE_PRIVATE);
    }

    // ------------------------------------------------------------------ bundelen, onthouden na de opname

    private static String build() {
        return Build.FINGERPRINT + "/" + BuildInfo.VERSION;
    }

    /** Twee opnames achter elkaar mislukt: niet meer proberen tot Android of de app vernieuwd is. */
    static String batchNever(Context c) {
        SharedPreferences p = prefs(c);
        if (Build.VERSION.SDK_INT < 31) return "oud";
        if (!unrestricted(c)) return "accu";
        return p.getInt("batchBad", 0) >= 2 && build().equals(p.getString("batchBuild", "")) ? "eerder" : null;
    }

    static void batchResult(Context c, String mode, boolean proven, boolean failed) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit().putString("lastMode", mode);
        boolean same = build().equals(p.getString("batchBuild", ""));
        if (failed) e.putInt("batchBad", (same ? p.getInt("batchBad", 0) : 0) + 1).putString("batchBuild", build());
        else if (proven) e.putInt("batchBad", 0);
        e.apply();
    }

    static String lastMode(Context c) {
        return prefs(c).getString("lastMode", null);
    }

    static String activeId(Context c) {
        return prefs(c).getString(KEY_ID, null);
    }

    // ------------------------------------------------------------------ automatisch

    static boolean auto(Context c) {
        return prefs(c).getBoolean("auto", false);
    }

    /** Tot dan (UTC) begint er niets vanzelf: vandaag is met de hand gestopt. */
    static long rest(Context c) {
        return prefs(c).getLong("rest", 0);
    }

    /** Schakelaar Automatisch. null = gelukt, anders de reden (zoals bij start). Aanzetten met de app in beeld. */
    static synchronized String setAuto(Context c, boolean on) {
        if (on) {
            if (!fine(c)) return "permission";
            if (!gpsOn(c)) return "gps_off";
        }
        prefs(c).edit().putBoolean("auto", on).putLong("rest", 0).commit();
        if (on) {
            try {
                c.startForegroundService(new Intent(c, RecorderService.class));
            } catch (RuntimeException e) {
                Log.w(TAG, "auto", e);
                prefs(c).edit().putBoolean("auto", false).commit();
                return "service";
            }
        } else {
            boolean idle = activeId(c) == null;
            if (idle) notificationManager(c).cancel(NID_BROKEN);
            if (idle) watchdog(c, false);
            MAIN.post(() -> {
                RecorderService s = RecorderService.instance;
                if (s == null) return;
                if (activeId(c) == null && !auto(c) && goal == null) s.shutdown();
                else s.autoChanged(false);
            });
        }
        changed();
        return null;
    }

    /** Service: automatisch begonnen. */
    static synchronized boolean begin(Context c, String id) {
        try {
            if (activeId(c) != null || !store(c).file(id).createNewFile()) return false;
            prefs(c).edit().putString(KEY_ID, id).commit();
            logBattery(c, id, 0);
            return true;
        } catch (IOException e) {
            Log.w(TAG, "start", e);
            return false;
        }
    }

    /** Service: dag klaar. Heen- en terugreis eraf (het volledige spoor blijft bewaard) en een melding. */
    static synchronized void dayDone(Context c, String id, long from, long to, long screenOnS) {
        prefs(c).edit().remove(KEY_ID).putString("day", id).commit();
        logBattery(c, id, screenOnS);
        long a = Long.parseLong(id), b = to;
        try {
            store(c).trim(id, from, to);
            TrackStore.Stats s = store(c).stats(id);
            if (s.points > 0) {
                a = s.firstT;
                b = s.lastT;
            }
        } catch (IOException e) {
            Log.w(TAG, "knippen", e);
        }
        dayNotice(c, a, b);
        changed();
    }

    static String day(Context c) { return prefs(c).getString("day", null); }

    /** Toch doorgaan: dezelfde dag weer openen. Met de app in beeld. */
    static synchronized String goOn(Context c) {
        String id = day(c);
        if (id == null || !store(c).file(id).exists()) return "gone";
        if (activeId(c) != null) return null; // er loopt alweer iets
        if (!fine(c)) return "permission";
        if (!gpsOn(c)) return "gps_off";
        store(c).untrim(id);
        prefs(c).edit().remove("day").putString(KEY_ID, id).putLong("rest", 0).commit();
        notificationManager(c).cancel(NID_DAY);
        try {
            c.startForegroundService(new Intent(c, RecorderService.class));
        } catch (RuntimeException e) {
            Log.w(TAG, "doorgaan", e);
            return "service";
        }
        changed();
        return null;
    }

    // ------------------------------------------------------------------ toestemmingen

    static boolean fine(Context c) {
        return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean coarse(Context c) {
        return c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean notifyOk(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        return nm != null && nm.areNotificationsEnabled();
    }

    static boolean unrestricted(Context c) {
        PowerManager pm = c.getSystemService(PowerManager.class);
        return pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName());
    }

    static boolean gpsOn(Context c) {
        LocationManager lm = c.getSystemService(LocationManager.class);
        try {
            return lm != null && lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
        } catch (RuntimeException e) {
            return false;
        }
    }

    // ------------------------------------------------------------------ start / stop

    /** null = gelukt, anders de reden. Aanroepen terwijl de app zichtbaar is. */
    static synchronized String start(Context c) {
        if (!fine(c)) return "permission";
        if (!gpsOn(c)) return "gps_off";
        String id = activeId(c);
        if (id != null && RecorderService.instance == null && stale(c, id)) {
            abandon(c);
            id = null;
        }
        boolean fresh = id == null;
        try {
            if (fresh) {
                id = String.valueOf(System.currentTimeMillis());
                if (!store(c).file(id).createNewFile()) return "storage";
                prefs(c).edit().putString(KEY_ID, id).putLong("rest", 0).commit();
                logBattery(c, id, 0);
            }
            RecorderService s = RecorderService.instance;
            // Aangekomen bij het begin van de route, misschien met het scherm uit: dan mag een service niet starten. Deze draait al.
            if (fresh && goal != null && s != null) MAIN.post(s::begun);
            else c.startForegroundService(new Intent(c, RecorderService.class));
        } catch (IOException e) {
            Log.w(TAG, "start", e);
            return "storage";
        } catch (RuntimeException e) {
            Log.w(TAG, "start", e);
            if (fresh) {
                prefs(c).edit().remove(KEY_ID).commit();
                store(c).delete(id);
            }
            return "service";
        }
        notificationManager(c).cancel(NID_BROKEN);
        changed();
        return null;
    }

    static synchronized void stop(Context c) {
        String id = activeId(c);
        if (id == null) return;
        prefs(c).edit().remove(KEY_ID).commit();
        RecorderService s = RecorderService.instance;
        logBattery(c, id, s != null ? s.screenOnSeconds() : lastScreenOn(c, id));
        notificationManager(c).cancel(NID_BROKEN);
        boolean on = auto(c);
        if (on) prefs(c).edit().putLong("rest", Auto.nextMorning(System.currentTimeMillis())).commit();
        watchdog(c, on);
        // Op de main thread. Nog niet gestart? Dan ziet onStartCommand zelf dat er niets actief is.
        MAIN.post(() -> {
            RecorderService r = RecorderService.instance;
            if (r == null || activeId(c) != null) return;
            if (auto(c) || goal != null) r.autoChanged(true); // morgen weer
            else r.shutdown();
        });
        changed();
    }

    /** Opname als afgelopen markeren zonder stopregel (te oud om door te gaan). */
    static synchronized void abandon(Context c) {
        prefs(c).edit().remove(KEY_ID).commit();
        notificationManager(c).cancel(NID_BROKEN);
        watchdog(c, auto(c));
        changed();
    }

    static boolean stale(Context c, String id) {
        try {
            return System.currentTimeMillis() - store(c).endedAt(id) > STALE_MS;
        } catch (IOException | NumberFormatException e) {
            return false;
        }
    }

    /** Bij het openen van de app: loopt er een opname die (bijna) stilligt, of staat Automatisch stil, dan de service (opnieuw) starten. */
    static void resume(Context c) {
        String id = activeId(c);
        if (id == null && !auto(c)) return;
        RecorderService s = RecorderService.instance;
        if (s != null && s.receivedWithin(10_000)) return;
        if (s == null && id != null && stale(c, id)) {
            abandon(c);
            if (!auto(c)) return;
        }
        if (!fine(c)) return;
        try {
            c.startForegroundService(new Intent(c, RecorderService.class));
            notificationManager(c).cancel(NID_BROKEN);
        } catch (RuntimeException e) {
            Log.w(TAG, "resume", e);
        }
    }

    // ------------------------------------------------------------------ batterijlog

    static int[] battery(Context c) {
        Intent i = c.getApplicationContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (i == null) return new int[]{-1, 0, Integer.MIN_VALUE};
        int level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        int status = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        boolean charging = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
                || status == BatteryManager.BATTERY_STATUS_CHARGING;
        return new int[]{level < 0 || scale <= 0 ? -1 : Math.round(level * 100f / scale), charging ? 1 : 0,
                i.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE)};
    }

    static void logBattery(Context c, String id, long screenOnS) {
        try {
            int[] b = battery(c);
            BattLog.Line l = new BattLog.Line();
            l.t = System.currentTimeMillis();
            l.pct = b[0];
            l.charging = b[1] == 1;
            if (b[2] != Integer.MIN_VALUE) l.tempC = b[2] / 10.0;
            BatteryManager bm = c.getSystemService(BatteryManager.class);
            if (bm != null) {
                int uah = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER);
                if (uah > 0) l.chargeUah = uah;
            }
            l.screenOnS = screenOnS;
            l.uptime = SystemClock.uptimeMillis();
            l.elapsed = SystemClock.elapsedRealtime();
            BattLog.append(store(c).battFile(id), l);
        } catch (IOException | RuntimeException e) {
            Log.w(TAG, "batterijlog", e);
        }
    }

    static long lastScreenOn(Context c, String id) {
        List<BattLog.Line> l = BattLog.read(store(c).battFile(id));
        return l.isEmpty() ? 0 : l.get(l.size() - 1).screenOnS;
    }

    // ------------------------------------------------------------------ meldingen

    static NotificationManager notificationManager(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH_REC) == null) {
            NotificationChannel ch = new NotificationChannel(CH_REC, "Opname", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CH_BROKEN) == null) {
            nm.createNotificationChannel(new NotificationChannel(CH_BROKEN, "Opname onderbroken",
                    NotificationManager.IMPORTANCE_HIGH));
        }
        if (nm.getNotificationChannel(CH_DAY) == null) {
            nm.createNotificationChannel(new NotificationChannel(CH_DAY, "Dag opgeslagen", NotificationManager.IMPORTANCE_DEFAULT));
        }
        return nm;
    }

    private static PendingIntent open(Context c, int code, String extra) {
        Intent i = new Intent(c, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (extra != null) i.putExtra(extra, true);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static String clock(long t) {
        return new java.text.SimpleDateFormat("H:mm", new Locale("nl", "NL")).format(new java.util.Date(t));
    }

    /** Automatisch aan, nog niets aan het opnemen. */
    static Notification waiting(Context c, boolean gpsOn) {
        notificationManager(c);
        long rest = rest(c);
        Way.Goal g = goal;
        Notification.Builder b = new Notification.Builder(c, CH_REC)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(!gpsOn ? "Gps staat uit" : g != null ? "Navigatie staat klaar" : "Wacht op de piste")
                .setContentText(g != null ? "Begin bij " + g.label + ". De opname start daar vanzelf."
                        : !gpsOn ? "Automatisch opnemen kan zo niet beginnen"
                        : rest > System.currentTimeMillis() ? "Klaar voor vandaag, morgen begint Firn weer vanzelf" : "Opnemen begint vanzelf bij de lift")
                .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setContentIntent(open(c, 0, null));
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    private static void dayNotice(Context c, long from, long to) {
        try {
            notificationManager(c).notify(NID_DAY, new Notification.Builder(c, CH_DAY)
                    .setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle("Dag opgeslagen")
                    .setContentText("Van " + clock(from) + " tot " + clock(to) + ". Tik voor je afdalingen.")
                    .setAutoCancel(true)
                    .setContentIntent(open(c, 4, MainActivity.EXTRA_DAY))
                    .addAction(new Notification.Action.Builder(null, "Toch doorgaan", open(c, 5, MainActivity.EXTRA_GO_ON)).build())
                    .build());
        } catch (RuntimeException e) {
            Log.w(TAG, "melding", e);
        }
    }

    static Notification recording(Context c, long startedAt, double distanceM, boolean gpsOn, boolean pause) {
        notificationManager(c);
        Notification.Builder b = new Notification.Builder(c, CH_REC)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(pause ? "Pauze" : "Opname loopt")
                .setContentText(!gpsOn ? "Gps staat uit" : pause ? "Gaat vanzelf verder als je vertrekt. " + km(distanceM) : "Afstand " + km(distanceM))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(true)
                .setWhen(startedAt)
                .setUsesChronometer(true) // duur loopt vanzelf, zonder dat wij de melding bijwerken
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setContentIntent(open(c, 0, null))
                // Stop opent de app (telefoon eerst ontgrendelen) en vraagt daar om bevestiging.
                .addAction(new Notification.Action.Builder(null, "Stop", open(c, 1, MainActivity.EXTRA_STOP)).build());
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    static String km(double m) {
        return String.format(new Locale("nl", "NL"), "%.1f km", m / 1000);
    }

    /** Na de updateknop: de app is door Android gesloten. Automatisch opnemen gaat pas weer door na een tik. */
    static void showUpdated(Context c, boolean auto) {
        try {
            notificationManager(c).notify(NID_BROKEN, new Notification.Builder(c, CH_BROKEN)
                    .setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle("Firn is bijgewerkt")
                    .setContentText(auto ? "Tik om automatisch opnemen weer te starten" : "Tik om te openen")
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(true)
                    .setContentIntent(open(c, 2, null))
                    .build());
        } catch (RuntimeException e) {
            Log.w(TAG, "melding", e);
        }
    }

    static void showBroken(Context c) {
        try {
            notificationManager(c).notify(NID_BROKEN, new Notification.Builder(c, CH_BROKEN)
                    .setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(activeId(c) == null ? "Automatisch opnemen staat stil" : "Opname onderbroken")
                    .setContentText(activeId(c) == null ? "Tik om verder te gaan" : "Tik om door te gaan")
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(true)
                    .setContentIntent(open(c, 2, null))
                    .build());
        } catch (RuntimeException e) {
            Log.w(TAG, "melding", e);
        }
    }

    // ------------------------------------------------------------------ waakhond

    /** Kijken of de service nog leeft: tijdens een opname elke 10 minuten, met Automatisch aan elk kwartier, 's nachts niet. */
    static void watchdog(Context c, boolean on) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        PendingIntent p = PendingIntent.getBroadcast(c, 3, new Intent(c, ResumeReceiver.class).setAction(ResumeReceiver.CHECK),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        long in = WATCHDOG_MS;
        if (activeId(c) == null) {
            int m = Auto.minute(System.currentTimeMillis());
            in = m >= Auto.NIGHT || m < Auto.MORNING ? Math.floorMod(Auto.MORNING + 1 - m, 1440) * 60_000L : 15 * 60_000L;
        }
        if (on) am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + in, p);
        else am.cancel(p);
    }
}
