package nl.ltechconsultancy.firn;

import android.Manifest;
import android.app.AlarmManager;
import android.app.KeyguardManager;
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
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.util.List;
import java.util.Locale;

/** Opnamestand en alles wat activity, service en receiver delen. */
final class Rec {
    static final String TAG = "firn";
    static final int NID_REC = 1, NID_BROKEN = 2, NID_DAY = 3, NID_DEMO = 4, NID_VOLG = 5;
    /** Het oude kanaal "opname" stond op stil en klein; dat kan een app later niet meer verhogen. */
    private static final String CH_OLD = "opname", CH_REC = "live", CH_BROKEN = "onderbroken", CH_DAY = "dag";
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
        if (!on) board.nav = null;
        RecorderService s = RecorderService.instance;
        if (s == null) return;
        s.visible(visible);
        if (was && !on) idle(c);
        s.note(true);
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
            s.note(true);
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
        board.nav = null;
        idle(c);
        changed();
    }

    /** Heeft de service niets meer te doen, dan weg ermee. */
    static void idle(Context c) {
        MAIN.post(() -> {
            RecorderService s = RecorderService.instance;
            if (s == null || goal != null || activeId(c) != null || volg(c).length > 0) return;
            if (auto(c)) s.note(true);
            else s.shutdown();
        });
    }

    /** Wordt je plek gedeeld? Leeg = nee. */
    static Volg[] volg(Context c) { return Volgen.active(c); }
    static void volgOver(Context c, Volg v, String why) { Volgen.over(c, v, why); }
    static void volgStuck(Context c) { Volgen.showAsleep(c); }
    static void volgSend(Context c, Volg v, Volg.Ask a, Volg.Done done) { Volgen.send(c, v, a, done); }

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

    private static Names names;

    /** Hoe ze heten, regel voor regel bij terrain(). */
    static synchronized Names names(Context c) {
        if (names == null) {
            try {
                names = Names.read(c.getAssets().open("web/data/namen.txt"));
            } catch (IOException | RuntimeException e) {
                Log.w(TAG, "namen", e);
                names = new Names();
            }
        }
        return names;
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
                if (activeId(c) == null && !auto(c) && goal == null && volg(c).length == 0) s.shutdown();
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
            if (auto(c) || goal != null || volg(c).length > 0) r.autoChanged(true); // morgen weer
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
        Volgen.resume(c);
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
            NotificationChannel old = nm.getNotificationChannel(CH_OLD);
            // DEFAULT: dan staat hij ook op het vergrendelscherm en in de statusbalk. Geluid en trillen staan uit, dus hij blijft stil.
            NotificationChannel ch = new NotificationChannel(CH_REC, "Navigatie en opname", old != null && old.getImportance() == NotificationManager.IMPORTANCE_NONE
                    ? NotificationManager.IMPORTANCE_NONE : NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("De doorlopende melding: afslagen, snelheid en open liften. Maakt geen geluid.");
            ch.setSound(null, null);
            ch.enableVibration(false);
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CH_OLD) != null) {
            try {
                nm.deleteNotificationChannel(CH_OLD);
            } catch (RuntimeException e) { // er hangt nog een lopende dienst aan: de volgende keer
                Log.i(TAG, "oud kanaal: " + e);
            }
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

    // ------------------------------------------------------------------ de doorlopende melding

    static final Board board = new Board();
    private static boolean loaded;

    /** Keuzes uit de app: stijl (zwart, lime, kaart), compact, privé, live. */
    static Look style(Context c) { return Look.of(prefs(c).getString("noteStyle", "zwart")); }
    static boolean wide(Context c) { return !prefs(c).getBoolean("noteSmall", false); }
    static boolean secret(Context c) { return prefs(c).getBoolean("noteSecret", false); }
    static boolean live(Context c) { return prefs(c).getBoolean("noteLive", false); }
    static boolean map(Context c) { return style(c).map && wide(c); }

    static void setNote(Context c, String key, String value) {
        SharedPreferences.Editor e = prefs(c).edit();
        switch (key) {
            case "style": e.putString("noteStyle", Look.of(value).key); break;
            case "small": e.putBoolean("noteSmall", value.equals("true")); break;
            case "secret": e.putBoolean("noteSecret", value.equals("true")); break;
            case "live": e.putBoolean("noteLive", value.equals("true")).remove("noteLiveNo"); break;
            default: return;
        }
        e.commit();
        note(true);
        DemoService d = DemoService.instance;
        if (d != null) MAIN.post(d::show);
    }

    /** Kan dit toestel Live Updates tonen (Android 16, en niet uitgezet)? */
    static boolean liveOk(Context c) {
        return Build.VERSION.SDK_INT >= 36 && notificationManager(c).canPostPromotedNotifications();
    }

    /** Geplaatst, maar de telefoon maakte er geen Live Update van: dan niet blijven proberen tot Android of de app vernieuwd is. */
    static boolean liveNo(Context c) { return build().equals(prefs(c).getString("noteLiveNo", "")); }

    /** De melding opnieuw bekijken. now: meteen, ook met het scherm uit. */
    static void note(boolean now) {
        RecorderService s = RecorderService.instance;
        if (s != null) s.note(now);
    }

    static void noteNav(String text) {
        board.nav = text == null || text.isEmpty() ? null : Nav.parse(text);
        note(false);
    }

    /** Wat we van de skigebieden weten, bewaard: ook na een herstart zonder de app te openen. */
    static synchronized void noteAreas(Context c, String text) {
        prefs(c).edit().putString("areas", text).apply();
        board.areas = Area.parse(text);
        loaded = true;
        note(true);
    }

    static synchronized void loadAreas(Context c) {
        if (loaded) return;
        loaded = true;
        board.areas = Area.parse(prefs(c).getString("areas", ""));
        board.place = prefs(c).getString("place", "");
    }

    static void place(Context c, String area) {
        if (area.equals(board.place)) return;
        board.place = area;
        prefs(c).edit().putString("place", area).apply();
    }

    /** Scherm aan in een pauze of bij het wachten: hooguit eens per uur vanzelf nakijken, en alleen als de liften draaien. */
    static void look(Context c) {
        Area a = board.area(board.place);
        long t = now();
        if (visible || a == null || !a.stale(t) || Math.abs(t - looked) < 3600_000L) return;
        looked = t;
        Refresher.start(c, a.key, false);
    }

    private static long looked;

    private static boolean locked(Context c) {
        KeyguardManager k = c.getSystemService(KeyguardManager.class);
        PowerManager p = c.getSystemService(PowerManager.class);
        return k != null && k.isKeyguardLocked() || p != null && !p.isInteractive();
    }

    /** Hoe de melding er nu uitziet, los van wat erin staat: verandert dit, dan moet hij opnieuw. */
    static String face(Context c) {
        return style(c).key + wide(c) + (secret(c) && locked(c)) + live(c) + liveNo(c);
    }

    static NoteView.Taps taps(Context c) {
        return new NoteView.Taps() {
            @Override public PendingIntent open() { return Rec.open(c, 0, null); }
            @Override public PendingIntent act(String act) { return NoteReceiver.intent(c, act); }
        };
    }

    static Notification build(Context c, Note n) { return make(c, n).build(); }

    private static Notification.Builder make(Context c, Note n) {
        notificationManager(c);
        loadAreas(c);
        boolean secret = secret(c), live = n.nav() && live(c) && liveOk(c) && !liveNo(c);
        Note hidden = secret ? Note.hidden(n) : null;
        if (secret && locked(c)) return NoteView.builder(c, CH_REC, hidden, style(c), null, null, false, false, taps(c));
        boolean map = n.strip != null;
        Notification.Builder b = NoteView.builder(c, CH_REC, n, style(c), map ? terrain(c) : null, map ? names(c) : null, wide(c), live, taps(c));
        if (secret) b.setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(build(c, hidden));
        if (live) MAIN.postDelayed(() -> promoted(c), 1500);
        return b;
    }

    static void show(Context c, Note n) {
        try {
            notificationManager(c).notify(NID_REC, build(c, n));
        } catch (RuntimeException e) {
            Log.w(TAG, "melding", e);
        }
    }

    /** Heeft de telefoon er echt een Live Update van gemaakt? Zo niet, dan terug naar de eigen opmaak. */
    private static void promoted(Context c) {
        if (Build.VERSION.SDK_INT < 36 || !live(c) || liveNo(c)) return;
        for (StatusBarNotification s : notificationManager(c).getActiveNotifications()) {
            Notification n = s.getNotification();
            if (s.getId() != NID_REC || !n.extras.getBoolean("android.requestPromotedOngoing") || (n.flags & Notification.FLAG_PROMOTED_ONGOING) != 0) continue;
            prefs(c).edit().putString("noteLiveNo", build()).commit();
            note(true);
            changed();
        }
    }

    /** De pagina voert uit wat er in de melding getikt is: stem en stoppen met navigeren. */
    interface Acts { void act(String act); }
    static volatile Acts acts;

    /** Knop in de melding (NoteReceiver, main thread). */
    static void act(Context c, String act) {
        RecorderService s = RecorderService.instance;
        Acts page = acts;
        switch (act) {
            case "say":
                if (page != null) page.act(act);
                break;
            case "navstop":
            case "stop":
                Nav n = board.nav;
                boolean done = act.equals("navstop") && n != null && n.get("k").equals("end"); // je bent er al: één tik is genoeg
                if (!board.tap(act, now()) && !done) {
                    note(true);
                    MAIN.postDelayed(() -> note(true), Board.ARMED_MS + 100); // geen tweede tik: knop weer gewoon
                    return;
                }
                if (act.equals("stop")) stop(c);
                else {
                    board.nav = null;
                    if (page != null) page.act(act);
                    // doet de pagina niets meer, dan stoppen we het zelf
                    MAIN.postDelayed(() -> {
                        if (navigating && board.nav == null) navigate(c, false);
                    }, page == null ? 0 : 3000);
                }
                break;
            case "pause":
            case "resume":
                if (s != null) s.pause(act.equals("pause"));
                break;
            case "unshare":
                if (!board.tap(act, now())) {
                    note(true);
                    MAIN.postDelayed(() -> note(true), Board.ARMED_MS + 100);
                    return;
                }
                Volgen.stop(c);
                break;
            case "again":
                Refresher.start(c, board.place, true);
                break;
            default:
        }
        note(true);
    }

    /** Alles voor de Toestelcheck en de instellingen. */
    static JSONObject noteJson(Context c) throws JSONException {
        NotificationManager nm = notificationManager(c);
        NotificationChannel ch = nm.getNotificationChannel(CH_REC);
        Object lock = JSONObject.NULL;
        try { // de keuze in Android zelf; niet elke telefoon laat hem lezen
            lock = Settings.Secure.getInt(c.getContentResolver(), "lock_screen_show_notifications") != 0;
        } catch (Settings.SettingNotFoundException | RuntimeException e) { /* onbekend */ }
        return new JSONObject().put("style", style(c).key).put("small", !wide(c)).put("secret", secret(c)).put("live", live(c)).put("canLive", liveOk(c)).put("liveNo", liveNo(c))
                .put("allowed", notifyOk(c)).put("channel", ch != null && ch.getImportance() != NotificationManager.IMPORTANCE_NONE).put("quiet", ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_MIN)
                .put("channelLock", ch == null || ch.getLockscreenVisibility() != Notification.VISIBILITY_SECRET).put("lock", lock).put("demo", DemoService.instance != null);
    }

    static String noteChannel() { return CH_REC; }
    static String noteBroken() { return CH_BROKEN; }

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
