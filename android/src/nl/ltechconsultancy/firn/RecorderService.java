package nl.ltechconsultancy.firn;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener2;
import android.hardware.SensorManager;
import android.hardware.TriggerEvent;
import android.hardware.TriggerEventListener;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.location.LocationRequest;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import java.io.BufferedReader;
import java.io.FileReader;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * De opname: 1 meting per seconde van de gps-chip, barometer als die er is, direct naar het spoorbestand.
 * Stopt alleen via Rec.stop().
 *
 * Gewoon: elke seconde een levering, wakelock zolang de opname loopt.
 * Gebundeld (alleen als BatchGate zag dat het op dit toestel goed gaat, en de app niet in beeld is): de chip
 * spaart 7 s op en de processor mag slapen. Android houdt hem wakker tijdens een levering; een wekker slaat
 * alarm als er te lang niets komt. Alles hieronder draait op de thread 'opname', tenzij anders vermeld.
 */
public class RecorderService extends Service implements LocationListener, SensorEventListener2 {
    private static final long HOLD_SWITCH_MS = 1500, HOLD_BARO_MS = 300;
    /** Zo staat de gps nu: uit, even kijken (metingen in 'peek', nog niet in het spoor) of opnemen. */
    private static final int UIT = 0, KIJK = 1, NEEM_OP = 2;

    static volatile RecorderService instance;

    private HandlerThread thread;
    private Handler h;
    private PowerManager.WakeLock wake;
    private volatile TrackWriter writer;
    private volatile String id;

    private volatile Location last;
    private volatile long lastFixAt;           // elapsedRealtime
    private long lastBattLog;
    private volatile boolean screenOn;

    // ---- de melding: wat erin staat komt uit Rec.board, hier staat wanneer hij bijgewerkt wordt
    private static final long TICK_MOVING = 5000, TICK_WAIT = 60_000;
    private final NoteClock clock = new NoteClock();
    private Day day;                           // cijfers van vandaag, null zolang ze nog gelezen worden
    private volatile boolean must;             // meteen bijwerken: andere stand, een tik, of het scherm gaat aan
    private volatile double lat = Double.NaN, lon = Double.NaN; // laatste plek, ook een grove
    private double seenX = 1e9, seenY;         // hier zochten we het skigebied erbij
    private final Runnable draw = this::draw;

    /** Alles op de thread 'opname' en het opruimen: zo blijft er na stoppen nooit een wakelock of gps-aanvraag hangen. */
    private final Object lock = new Object();
    private volatile BatchGate gate;
    private final List<Location> pending = new ArrayList<>();
    private boolean holding;                   // metingen even vasthouden tot alles binnen is
    private long guardAt;
    private volatile long requestedAt;
    private final Runnable release = () -> {
        synchronized (lock) {
            release();
        }
    };
    private final Runnable lateSync = () -> {
        synchronized (lock) {
            lateSync();
        }
    };
    private final AlarmManager.OnAlarmListener silent = this::silent;

    private final Baro pressure = new Baro();
    private Sensor baro;
    private boolean baroBatch;                 // zo staat de barometer nu ingesteld
    private volatile boolean baroClockOk = true;

    private Auto auto;
    private int gps = UIT;
    /** Grove plek: alleen meekijken met wat andere apps vragen (gratis), of zelf vragen. */
    private static final int MEE = 1, VRAAG = 2;
    private int roughly = UIT;
    private final List<Location> peek = new ArrayList<>();
    private final List<Float> peekBaro = new ArrayList<>();
    private PowerManager.WakeLock nudge;       // even wakker blijven tussen een seintje en onze thread
    private Sensor still, moving;              // seintje bij echt verplaatsen, en (als hij er is) bij elke beweging
    private boolean stillOn, movingOn;
    private long autoAt;
    private volatile boolean limited;          // door Android zelf herstart: dan mag de service misschien niet bij de locatie
    private final AlarmManager.OnAlarmListener autoAlarm = () -> {
        synchronized (lock) {
            autoAt = 0;
            step(() -> auto.tick(SystemClock.elapsedRealtime(), Rec.now()));
        }
    };
    private final Runnable autoTimer = autoAlarm::onAlarm;
    private final TriggerEventListener onMove = new TriggerEventListener() {
        @Override public void onTrigger(TriggerEvent e) { moved(e.sensor); }
    };
    /** Grove plek van het netwerk, of een meting die een andere app vroeg. */
    private final LocationListener rough = new LocationListener() {
        @Override public void onLocationChanged(Location l) {
            synchronized (lock) {
                if (thread == null || auto.state != Auto.WACHT) return;
                lat = l.getLatitude();
                lon = l.getLongitude();
                step(() -> auto.coarseFix(l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : 2000,
                        SystemClock.elapsedRealtime(), Rec.now()));
            }
        }
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
        @Override public void onProviderEnabled(String provider) {}
        @Override public void onProviderDisabled(String provider) {}
    };

    // ---- aanloop van de navigatie: metingen voor de pagina, zonder opname (Way)
    private Way way;
    private boolean wayOn;
    private long wayAt;
    private PowerManager.WakeLock wayLock;
    private final LocationListener wayFix = new LocationListener() {
        @Override public void onLocationChanged(Location l) {
            synchronized (lock) {
                if (thread == null || !wayOn) return;
                wayLock.acquire(60_000);
                toPage(l, SystemClock.elapsedRealtime());
                way();
                share();
            }
        }
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
        @Override public void onProviderEnabled(String provider) {}
        @Override public void onProviderDisabled(String provider) {}
    };
    private final AlarmManager.OnAlarmListener wayAlarm = () -> {
        synchronized (lock) {
            wayAt = 0;
            if (thread == null) return;
            if (way != null) way.tick(SystemClock.elapsedRealtime());
            way();
            share();
        }
    };
    private final Runnable wayTimer = wayAlarm::onAlarm;

    // ---- volgen: je plek delen (Volg zegt hoe vaak). Mag de opname nooit raken: alles gaat door share() en vangt zijn eigen fouten
    private long shareGps;                     // 0 = uit, anders om de zoveel ms een meting
    private long shareAt;
    private boolean hush, shareBad;
    private final LocationListener shareFix = new LocationListener() {
        @Override public void onLocationChanged(Location l) {
            synchronized (lock) {
                if (thread == null || shareGps == 0) return;
                shared(l, SystemClock.elapsedRealtime());
                share();
            }
        }
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
        @Override public void onProviderEnabled(String provider) {}
        @Override public void onProviderDisabled(String provider) {}
    };
    private final AlarmManager.OnAlarmListener shareAlarm = () -> {
        synchronized (lock) {
            shareAt = 0;
            share();
        }
    };
    private final Runnable shareTimer = shareAlarm::onAlarm;

    private long screenOnMs, screenOnSince = -1;
    private BroadcastReceiver screen;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        boolean restarted = intent == null; // Android herstart ons na het stoppen van het proces
        String active = Rec.activeId(this);
        boolean on = Rec.auto(this);
        try {
            startForeground(Rec.NID_REC, first(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } catch (RuntimeException e) {
            // vanuit de achtergrond mag een locatieservice niet starten
            Log.w(Rec.TAG, "startForeground", e);
            if (active != null || on) Rec.showBroken(this);
            else if (volg().length > 0) Rec.volgStuck(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (active != null && restarted && writer == null && Rec.stale(this, active)) {
            Rec.abandon(this);
            active = null;
        }
        if (active == null && !on && Rec.goal == null && volg().length == 0) {
            shutdown();
            return START_NOT_STICKY;
        }
        instance = this;
        boolean redo = limited || !receivedWithin(10_000);
        limited = restarted;
        try {
            listen(active, redo);
        } catch (IOException | RuntimeException e) {
            Log.w(Rec.TAG, "opname", e);
            Rec.showBroken(this);
            shutdown();
            return START_NOT_STICKY;
        }
        if (active != null || on || volg().length > 0) Rec.watchdog(this, true);
        if (restarted && active == null && !on) {
            // alleen delen: de melding "Wordt gevolgd" staat er weer, en de kijker ziet hoe oud de plek is
        } else if (restarted && active == null) {
            Rec.showBroken(this); // in de wachtstand is niet te zien of de locatie het nog doet
        } else if (restarted) {
            // soms draait de service wel maar levert Android vanuit de achtergrond geen locatie
            final long since = SystemClock.elapsedRealtime();
            h.postDelayed(() -> {
                if (lastFixAt < since) Rec.showBroken(this);
                else limited = false;
            }, 60_000);
        }
        Rec.changed();
        return START_STICKY;
    }

    private void open(String active) throws IOException {
        if (writer != null && active.equals(id)) return;
        if (writer != null) writer.close();
        boolean first = id == null;
        id = active;
        writer = new TrackWriter(Rec.store(this), active);
        synchronized (this) {
            screenOnMs = Rec.lastScreenOn(this, active) * 1000;
            if (screenOnSince >= 0) screenOnSince = SystemClock.elapsedRealtime();
        }
        last = null;
        lastFixAt = 0;
        day = null;
        h.post(() -> readDay(active));
        // regel bij (her)start, behalve als Rec.start er net een schreef
        if (first && writer.points() > 0) Rec.logBattery(this, active, screenOnMs / 1000);
        lastBattLog = SystemClock.elapsedRealtime();
    }

    private void listen(String active, boolean redo) throws IOException {
        if (thread == null) {
            thread = new HandlerThread("opname");
            thread.start();
            h = new Handler(thread.getLooper());

            PowerManager pm = getSystemService(PowerManager.class);
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "firn:opname");
            wake.setReferenceCounted(false);
            nudge = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "firn:seintje");
            nudge.setReferenceCounted(false);
            wayLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "firn:onderweg");
            wayLock.setReferenceCounted(false);

            SensorManager sm = getSystemService(SensorManager.class);
            baro = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_PRESSURE);
            still = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION);
            moving = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_MOTION_DETECT);
            newGate();
            screen = new BroadcastReceiver() {
                @Override public void onReceive(Context c, Intent i) {
                    if (Intent.ACTION_USER_PRESENT.equals(i.getAction())) note(true); // ontgrendeld
                    else screen(Intent.ACTION_SCREEN_ON.equals(i.getAction()));
                }
            };
            IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_ON);
            f.addAction(Intent.ACTION_USER_PRESENT);
            f.addAction(Intent.ACTION_SCREEN_OFF);
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, f, Context.RECEIVER_NOT_EXPORTED);
            else registerReceiver(screen, f);
            screen(pm.isInteractive());
            auto = new Auto(Rec.terrain(this), still != null);
        }
        synchronized (lock) {
            boolean more = active != null && !active.equals(id); // nieuw, of weer opgepakt
            if (active != null) open(active);
            // opnieuw aangeroepen (app geopend, metingen bleven uit): gps opnieuw vragen
            if (redo) {
                if (!pending.isEmpty()) release();
                gate.restart();
                setGps(UIT);
            }
            long now = SystemClock.elapsedRealtime(), t = Rec.now();
            boolean seen = writer != null && writer.points() > 0 && Rec.auto(this);
            step(() -> {
                auto.enable(Rec.auto(this), Rec.rest(this), now, t);
                if (more) auto.started(seen, now, t);
                auto.navigating(riding(), now, t);
            });
        }
    }

    /** Navigeren over de route zelf. In de aanloop weet Automatisch van niets: die mag gewoon pauzeren en de dag afsluiten. */
    private static boolean riding() {
        return Rec.navigating && Rec.goal == null;
    }

    /** Main thread: bij het begin van de route begint de opname. Deze service draait al, dus dat mag ook met het scherm uit. */
    void begun() {
        String active = Rec.activeId(this);
        if (active == null || instance != this) return;
        try {
            listen(active, false);
        } catch (IOException | RuntimeException e) {
            Log.w(Rec.TAG, "opname", e);
            Rec.showBroken(this);
            return;
        }
        Rec.watchdog(this, true);
        note(true);
        Rec.changed();
    }

    // ------------------------------------------------------------------ aanloop: doen wat 'way' zegt

    private void toPage(Location l, long now) {
        Rec.fix(l);
        shared(l, now);
        if (way != null) way.fix(l.getLatitude(), l.getLongitude(), l.hasSpeed() ? l.getSpeed() : Double.NaN, l.hasAccuracy() ? l.getAccuracy() : 999, now);
    }

    private static final Volg[] NOBODY = {};

    /** Leeg = er wordt niets gedeeld, of het delen is stuk: dan gaat alles hier gewoon door. */
    private Volg[] volg() {
        try {
            return Rec.volg(this);
        } catch (RuntimeException e) {
            if (!shareBad) Log.w(Rec.TAG, "volgen", e);
            shareBad = true;
            return NOBODY;
        }
    }

    private void shared(Location l, long now) {
        try {
            for (Volg v : volg()) v.fix(l.getTime(), l.getLatitude(), l.getLongitude(), l.hasAltitude() ? l.getAltitude() : Double.NaN, l.hasSpeed() ? l.getSpeed() : Double.NaN,
                    l.hasAccuracy() ? l.getAccuracy() : 999, l.hasBearing() ? l.getBearing() : Double.NaN, now);
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "volgen", e);
        }
    }

    /** Gestart, gestopt of klaar. Elke thread. */
    void shareChanged() {
        Handler to = h;
        if (to == null) return;
        to.post(() -> {
            synchronized (lock) {
                share();
            }
        });
        note(true);
    }

    /** Onder 'lock'. Neemt de opname, Automatisch of de aanloop al metingen, dan zijn die genoeg. */
    private void share() {
        if (thread == null || hush) return;
        try {
            long now = SystemClock.elapsedRealtime(), utc = Rec.now(), every = 0, at = 0;
            for (final Volg v : volg()) {
                String over = v.over(utc);
                if (!over.isEmpty()) {
                    Rec.volgOver(this, v, over);
                    continue;
                }
                v.paused(auto != null && auto.state == Auto.PAUZE);
                long want = v.gps(now);
                if (want > 0) every = every == 0 ? want : Math.min(every, want);
                if (v.due(now)) send(v, now, utc);
                long wake = v.wakeAt(now, utc);
                at = at == 0 ? wake : Math.min(at, wake);
            }
            shareGps(gps != UIT || wayOn ? 0 : every);
            if (at == 0 ? shareAt == 0 : shareAt != 0 && at >= shareAt && at < shareAt + 5000) return; // niet elke seconde een nieuwe wekker
            shareAt = at;
            h.removeCallbacks(shareTimer);
            AlarmManager am = getSystemService(AlarmManager.class);
            if (at == 0) am.cancel(shareAlarm);
            else try {
                am.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, "firn:volgen", shareAlarm, h);
            } catch (RuntimeException e) {
                h.postDelayed(shareTimer, at - now);
            }
        } catch (java.security.GeneralSecurityException | RuntimeException e) {
            Log.w(Rec.TAG, "volgen", e);
        }
    }

    private void send(Volg v, long now, long utc) throws java.security.GeneralSecurityException {
        v.info(spot(v), day);
        Volg.Ask a = v.ask(now, utc);
        Rec.volgSend(this, v, a, (code, reply) -> {
            int was = v.eyes;
            v.done(a, code, reply, SystemClock.elapsedRealtime(), Rec.now());
            Handler to = h;
            if (to != null) to.post(() -> {
                synchronized (lock) {
                    share();
                }
            });
            if (v.eyes != was) {
                note(false);
                Rec.changed();
            }
        });
    }

    private void shareGps(long want) {
        if (want == shareGps) return;
        LocationManager lm = getSystemService(LocationManager.class);
        if (shareGps != 0) lm.removeUpdates(shareFix);
        shareGps = want;
        if (want != 0) lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, want, 0f, shareFix, thread.getLooper());
    }

    /** De piste of lift waar je op zit. Tijdens een opname weet Day dat beter dan de dichtstbijzijnde lijn. */
    private Names.Name spot(Volg v) {
        if (day != null) return day.on;
        double[] p = v.spot();
        if (p == null) return null;
        Terrain.Hit near = Rec.terrain(this).nearest(p[0], p[1]);
        return near.dist < 25 ? Rec.names(this).get(near.line) : null;
    }

    private void wayOff() {
        if (!wayOn) return;
        wayOn = false;
        getSystemService(LocationManager.class).removeUpdates(wayFix);
        wayLock.acquire(4000); // de pagina moet de laatste meting nog verwerken
    }

    /** Onder 'lock'. Neemt de opname of Automatisch zelf al metingen, dan gaan die ook naar de pagina en is dit niet nodig. */
    private void way() {
        Way.Goal g = Rec.goal;
        long now = SystemClock.elapsedRealtime();
        if (g != null && Rec.now() >= g.until) {
            Rec.goalOver(this, g);
            g = null;
        }
        if (g == null) way = null;
        else if (way == null || way.goal != g) way = new Way(g, Rec.terrain(this), Rec.visible, now);
        boolean on = way != null && way.gps && gps == UIT;
        if (!on) wayOff();
        else if (!wayOn) {
            wayOn = true;
            wayLock.acquire(60_000);
            try {
                getSystemService(LocationManager.class).requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, wayFix, thread.getLooper());
            } catch (RuntimeException e) {
                Log.w(Rec.TAG, "aanloop", e);
            }
        }
        long at = way == null ? 0 : Math.max(now + 200, Math.min(way.wakeAt, now + g.until - Rec.now()));
        if (at == 0 ? wayAt == 0 : wayAt != 0 && at >= wayAt - 500 && at <= wayAt + (way.gps ? 20_000 : 500)) return; // niet elke seconde een nieuwe wekker
        wayAt = at;
        h.removeCallbacks(wayTimer);
        AlarmManager am = getSystemService(AlarmManager.class);
        if (at == 0) am.cancel(wayAlarm);
        else try {
            am.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, "firn:aanloop", wayAlarm, h);
        } catch (RuntimeException e) {
            h.postDelayed(wayTimer, at - now);
        }
    }

    // ------------------------------------------------------------------ automatisch: doen wat 'auto' zegt

    private void newGate() {
        // slaapt de processor, dan moet ook de barometer zijn metingen kunnen opsparen
        boolean baroFits = baro == null || baro.getFifoReservedEventCount() >= 16 || baro.getFifoMaxEventCount() >= 100;
        String never = Rec.batchNever(this);
        gate = new BatchGate(Rec.visible || riding(), never != null ? never : baroFits ? null : "baro", SystemClock.elapsedRealtime());
    }

    /** Einde van een opname: onthouden hoe het bundelen ging. */
    private void gateResult() {
        BatchGate g = gate;
        if (g == null) return;
        boolean failed = g.off() && !"oud accu baro eerder".contains(g.why());
        Rec.batchResult(this, modeJson(), g.proven(), failed);
    }

    /** Eén gebeurtenis verwerken en daarna gps, sensoren, wekker en melding gelijkzetten. Onder 'lock'. */
    private void step(Runnable r) {
        if (thread == null) return;
        int was = auto.state;
        r.run();
        while (!auto.events.isEmpty()) handle(auto.events.remove(0));
        if (thread == null) return;
        if (auto.gps) wayOff();
        setGps(!auto.gps ? UIT : auto.state == Auto.OPNEMEN ? NEEM_OP : KIJK);
        rough(auto.state != Auto.WACHT || !Rec.auto(this) ? UIT : auto.coarse ? VRAAG : MEE);
        arm(auto.motion, auto.quick);
        long now = SystemClock.elapsedRealtime(), at = Math.max(now + 200, auto.wakeAt);
        boolean needed = gps != NEEM_OP; // tijdens het opnemen komt er elke seconde een meting langs
        if (!needed) at = now + 5 * 60_000; // en anders is er geen ontvangst
        if (at > now + 48 * 3600_000L) {
            if (autoAt != 0) getSystemService(AlarmManager.class).cancel(autoAlarm);
            autoAt = 0;
        } else if (autoAt == 0 || at < autoAt - 500 || needed && at > autoAt + 500 || !needed && at > autoAt + 60_000) {
            autoAt = at;
            try {
                getSystemService(AlarmManager.class).setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, "firn:auto", autoAlarm, h);
            } catch (RuntimeException e) { // zonder wekker: een gewone timer, die loopt zolang de processor wakker is
                h.removeCallbacks(autoTimer);
                h.postDelayed(autoTimer, at - now);
            }
        }
        if (auto.state != was) {
            Log.i(Rec.TAG, "automatisch " + was + " -> " + auto.state);
            note(true);
            Rec.watchdog(this, true);
            Rec.changed();
        }
        way();
        share();
    }

    private void handle(Auto.Event e) {
        long now = SystemClock.elapsedRealtime();
        try {
            switch (e.type) {
                case Auto.START: // de metingen van vlak ervoor horen er ook bij
                    while (peek.size() > 1 && peek.get(0).getTime() < e.from) {
                        peek.remove(0);
                        peekBaro.remove(0);
                    }
                    String day = peek.isEmpty() ? String.valueOf(Rec.now()) : String.valueOf(peek.get(0).getTime() - 1);
                    if (!Rec.begin(this, day)) {
                        auto.stopped(now, Rec.now());
                        Rec.showBroken(this);
                        break;
                    }
                    open(day);
                    flushPeek(now);
                    break;
                case Auto.PAUSE:
                    if (writer != null) writer.sync();
                    dropPeek();
                    break;
                case Auto.STILL_HERE:
                    fill(e.to, null, now);
                    dropPeek();
                    break;
                case Auto.MOVED:
                    if (!peek.isEmpty()) fill(peek.get(peek.size() - 1).getTime(), peek.get(peek.size() - 1), now);
                    auto.anchored();
                    dropPeek();
                    break;
                case Auto.RESUME:
                    fill(peek.isEmpty() ? Rec.now() : peek.get(0).getTime(), peek.isEmpty() ? null : peek.get(0), now);
                    flushPeek(now);
                    break;
                default: // DONE
                    TrackWriter w = writer;
                    String done = id;
                    closeTrack();
                    gateResult();
                    newGate();
                    if (w != null) w.close();
                    if (done != null) Rec.dayDone(this, done, e.from, e.to, screenOnSeconds());
            }
        } catch (IOException x) {
            Log.w(Rec.TAG, "automatisch", x);
        }
    }

    /**
     * De pauze in het spoor: elke seconde een punt op dezelfde plek, zodat het spoor doorloopt (Insta360).
     * De laatste seconden, tussen vertrek en de eerste meting, in een rechte lijn naar die meting ('next').
     * Geen onnauwkeurigheid erbij: zo is te zien dat ze niet gemeten zijn.
     */
    private void fill(long to, Location next, long now) throws IOException {
        TrackWriter w = writer;
        if (w == null || w.points() == 0 || to - w.lastT() > 24 * 3600_000L) return;
        double alt = last != null && last.hasAltitude() ? last.getAltitude() : Double.NaN;
        double la = auto.pauseLat, lo = auto.pauseLon, d = next == null ? 0 : TrackStore.metres(la, lo, next.getLatitude(), next.getLongitude());
        // vertrokken een paar seconden voor het seintje; op een controlepunt ontdekt: teruggerekend met 4 m/s
        long go = d < 8 ? to : Math.max(w.lastT(), Math.min(to - (long) (d / 15 * 1000), auto.leftAt > 0 ? auto.leftAt - 5000 : to - (long) (d / 4 * 1000)));
        for (long t = w.lastT() + 1000; t < to - 500; t += 1000) {
            double f = t <= go ? 0 : (t - go) / (double) (to - go);
            double y = la + f * ((next == null ? la : next.getLatitude()) - la), x = lo + f * ((next == null ? lo : next.getLongitude()) - lo);
            double z = f > 0 && next.hasAltitude() ? alt + f * (next.getAltitude() - alt) : alt, v = f > 0 ? d / (to - go) * 1000 : 0;
            if (w.add(t, y, x, z, Double.NaN, v, Double.NaN, Double.NaN, now) && day != null) day.add(t, y, x, z, Double.NaN, v, Double.NaN);
        }
        w.sync();
    }

    private void flushPeek(long now) {
        for (int i = 0; i < peek.size(); i++) {
            Location l = peek.get(i);
            if (write(l, peekBaro.get(i), now)) last = l;
        }
        dropPeek();
    }

    private void dropPeek() {
        peek.clear();
        peekBaro.clear();
    }

    private void closeTrack() {
        writer = null;
        id = null;
        last = null;
        day = null;
    }

    private void setGps(int want) {
        if (want == gps) return;
        int was = gps;
        gps = want;
        if (want == UIT) {
            getSystemService(LocationManager.class).removeUpdates(this);
            getSystemService(AlarmManager.class).cancel(silent);
            guardAt = 0;
            gate.paused();
            h.removeCallbacks(release);
            holding = false;
            pending.clear();
            if (baro != null) getSystemService(SensorManager.class).unregisterListener(this);
            if (wake.isHeld()) wake.release();
            return;
        }
        if (was != UIT) return; // zelfde aanvraag, alleen gaan de metingen nu ergens anders heen
        wake.acquire();
        baroBatch = false;
        if (baro != null) getSystemService(SensorManager.class).registerListener(this, baro, 1_000_000, h);
        try {
            request(false);
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "gps", e);
        }
    }

    private void rough(int want) {
        if (want == roughly) return;
        roughly = want;
        LocationManager lm = getSystemService(LocationManager.class);
        lm.removeUpdates(rough);
        if (want == UIT) return;
        if (want == VRAAG) nudge.acquire(12_000);
        try {
            lm.requestLocationUpdates(want == VRAAG ? LocationManager.NETWORK_PROVIDER : LocationManager.PASSIVE_PROVIDER,
                    want == VRAAG ? 1000L : 60_000L, want == VRAAG ? 0f : 100f, rough, thread.getLooper());
        } catch (RuntimeException e) { // geen netwerklocatie op dit toestel: na 10 s volgt gps
            Log.i(Rec.TAG, "geen grove plek: " + e);
        }
    }

    /** Beide sensoren geven één seintje en staan dan uit. 'moving' reageert sneller, maar ook op friemelen: alleen in een pauze. */
    private void arm(boolean s, boolean m) {
        SensorManager sm = getSystemService(SensorManager.class);
        if (still != null && s != stillOn) {
            stillOn = s ? sm.requestTriggerSensor(onMove, still) : sm.cancelTriggerSensor(onMove, still) && false;
        }
        if (moving != null && m != movingOn) {
            movingOn = m ? sm.requestTriggerSensor(onMove, moving) : sm.cancelTriggerSensor(onMove, moving) && false;
        }
    }

    /** Main thread. */
    private void moved(Sensor which) {
        Handler to = h;
        PowerManager.WakeLock n = nudge;
        if (to == null || n == null) return;
        n.acquire(2000);
        to.post(() -> {
            synchronized (lock) {
                if (which == still) stillOn = false;
                else movingOn = false;
                step(() -> auto.motion(which == still, SystemClock.elapsedRealtime(), Rec.now()));
            }
        });
    }

    /** Main thread: schakelaar Automatisch om, of met de hand gestopt terwijl Automatisch aan blijft. */
    void autoChanged(boolean stopped) {
        TrackWriter w = null;
        synchronized (lock) {
            if (thread == null) return;
            if (stopped) {
                if (!pending.isEmpty()) release();
                w = writer;
                closeTrack();
                dropPeek();
                gateResult();
                newGate();
            }
            long now = SystemClock.elapsedRealtime(), t = Rec.now();
            step(() -> {
                auto.enable(Rec.auto(this), Rec.rest(this), now, t);
                if (stopped) auto.stopped(now, t);
            });
            note(true);
        }
        if (w != null) w.close();
    }

    int autoState() {
        Auto a = auto;
        return a == null ? Auto.OPNEMEN : a.state;
    }

    long autoSince() {
        Auto a = auto;
        return a == null ? 0 : a.since;
    }

    /** Vervangt de vorige aanvraag van deze listener. */
    private void request(boolean batch) {
        requestedAt = SystemClock.elapsedRealtime();
        LocationManager lm = getSystemService(LocationManager.class);
        if (batch && Build.VERSION.SDK_INT >= 31) {
            final Handler to = h;
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, new LocationRequest.Builder(1000)
                    .setMinUpdateIntervalMillis(1000)
                    .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
                    .setMaxUpdateDelayMillis(BatchGate.BATCH_MS)
                    .build(), to::post, this);
        } else {
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this, thread.getLooper());
        }
    }

    // ------------------------------------------------------------------ gewoon of gebundeld

    /** Main thread: de app komt in beeld of verdwijnt. */
    void visible(boolean v) {
        Handler to = h;
        if (to == null) return;
        to.post(() -> {
            synchronized (lock) {
                if (thread == null) return;
                long now = SystemClock.elapsedRealtime();
                if (way != null) way.visible(v, now);
                step(() -> auto.navigating(riding(), now, Rec.now()));
                int was = gate.mode();
                gate.visible(v || riding(), now);
                if (gate.mode() != was) switchMode();
            }
        });
    }

    /** Wekker: te lang geen metingen terwijl de processor mocht slapen. */
    private void silent() {
        synchronized (lock) {
            guardAt = 0;
            if (thread == null || gps != NEEM_OP || gate.mode() == BatchGate.GEWOON) return;
            long now = SystemClock.elapsedRealtime();
            if (now - Math.max(lastFixAt, requestedAt) < BatchGate.GUARD_MS - 1000) {
                guard(now);
                return;
            }
            gate.silent(now);
            switchMode();
        }
    }

    private void guard(long now) {
        long at = Math.max(now, Math.max(lastFixAt, requestedAt)) + BatchGate.GUARD_MS;
        if (at - guardAt < 2000) return; // losse leveringen: niet elke seconde een nieuwe wekker
        guardAt = at;
        try {
            getSystemService(AlarmManager.class).setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, guardAt, "firn:stil", silent, h);
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "wekker", e);
            gate.forbid("wekker"); // zonder vangnet niet slapen
            switchMode();
        }
    }

    /** De stand van 'gate' doorvoeren. Terug naar gewoon: eerst ophalen wat de chip nog heeft. */
    private void switchMode() {
        boolean batch = gate.mode() != BatchGate.GEWOON;
        wake.acquire(); // in de stand gebundeld laat release() hem weer los
        try {
            if (!batch) {
                hold(HOLD_SWITCH_MS);
                if (Build.VERSION.SDK_INT >= 31) {
                    getSystemService(LocationManager.class).requestFlush(LocationManager.GPS_PROVIDER, this, 1);
                }
                getSystemService(AlarmManager.class).cancel(silent);
                guardAt = 0;
                if (baro != null) getSystemService(SensorManager.class).flush(this);
            }
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "flush", e);
        }
        try {
            request(batch);
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "gps", e);
        }
        if (batch) guard(SystemClock.elapsedRealtime());
        if (!holding) release();
        Log.i(Rec.TAG, "opname " + modeJson());
    }

    private void hold(long ms) {
        holding = true;
        h.removeCallbacks(release);
        h.postDelayed(release, ms);
    }

    @Override public void onFlushComplete(int requestCode) {
        synchronized (lock) {
            if (holding && baro == null && gate.mode() == BatchGate.GEWOON) release();
        }
    }

    /** Barometer in dezelfde stand als de gps: opsparen zolang de processor mag slapen. */
    private void baroMode() {
        boolean batch = gate.mode() != BatchGate.GEWOON;
        if (baro == null || batch == baroBatch) return;
        baroBatch = batch;
        SensorManager sm = getSystemService(SensorManager.class);
        sm.unregisterListener(this);
        sm.registerListener(this, baro, 1_000_000, batch ? (int) (BatchGate.BATCH_MS * 1000) : 0, h);
    }

    String modeJson() {
        BatchGate g = gate;
        if (g == null) return null;
        String m = g.mode() == BatchGate.GEWOON ? "gewoon" : g.mode() == BatchGate.PROEF ? "proef" : "gebundeld";
        return "{\"mode\":\"" + m + "\",\"why\":\"" + g.why() + "\",\"proven\":" + g.proven() + ",\"off\":" + g.off()
                + ",\"bundledPct\":" + g.bundledPct() + "}";
    }

    // ------------------------------------------------------------------ metingen

    @Override public void onLocationChanged(Location l) {
        deliver(Collections.singletonList(l));
    }

    @Override public void onLocationChanged(List<Location> l) {
        deliver(l);
    }

    private void deliver(List<Location> l) {
        long now = SystemClock.elapsedRealtime();
        List<Location> in = new ArrayList<>(l);
        Collections.sort(in, (a, b) -> Long.compare(a.getTime(), b.getTime()));
        long[] t = new long[in.size()];
        float[] acc = new float[t.length];
        for (int i = 0; i < t.length; i++) {
            t[i] = in.get(i).getTime();
            acc[i] = in.get(i).hasAccuracy() ? in.get(i).getAccuracy() : 999;
        }
        synchronized (lock) {
            if (thread == null || t.length == 0 || gps == UIT) return;
            if (gps == KIJK) {
                lastFixAt = now;
                for (int i = 0; i < in.size() && gps != UIT; i++) {
                    if (gps == NEEM_OP) pending.add(in.get(i)); // net begonnen: de rest hoort bij het spoor
                    else one(in.get(i), now, i == in.size() - 1);
                }
                if (!pending.isEmpty()) release();
                return;
            }
            if (writer == null) return;
            int was = gate.mode();
            gate.report(t, acc, now);
            pending.addAll(in);
            lastFixAt = now;
            int mode = gate.mode();
            // van proef naar gebundeld blijft de aanvraag gelijk: de chip niet laten herstarten
            if (mode != was && (was == BatchGate.GEWOON || mode == BatchGate.GEWOON)) {
                switchMode();
                return;
            }
            if (mode != BatchGate.GEWOON) {
                guard(now);
                if (baro != null && !holding) { // eerst de opgespaarde luchtdruk erbij
                    // niet tijdens de proef: een tijdslimiet zou de vaste wakelock vervangen
                    if (mode == BatchGate.GEBUNDELD) wake.acquire(HOLD_BARO_MS + 1000);
                    if (getSystemService(SensorManager.class).flush(this)) hold(HOLD_BARO_MS);
                }
            }
            if (!holding) release();
        }
    }

    @Override public void onFlushCompleted(Sensor s) {
        synchronized (lock) {
            if (holding && gate.mode() != BatchGate.GEWOON) release();
        }
    }

    /** Alles wat klaarligt op volgorde wegschrijven. */
    private void release() {
        holding = false;
        h.removeCallbacks(release);
        TrackWriter w = writer;
        String cur = id; // close() op de main thread kan 'id' tussendoor leegmaken
        if (w == null || cur == null || thread == null) {
            pending.clear();
            return;
        }
        long now = SystemClock.elapsedRealtime(), oldest = 0;
        boolean firstFix = last == null, added = false;
        Collections.sort(pending, (a, b) -> Long.compare(a.getTime(), b.getTime()));
        List<Location> todo = new ArrayList<>(pending);
        pending.clear();
        hush = true; // eerst de hele bundel, dan pas delen: de nieuwste plek telt
        for (Location l : todo) {
            boolean single = todo.size() == 1 && gate.mode() == BatchGate.GEWOON;
            long at = single ? now : gate.elapsed(l.getTime());
            float p = baro == null || (!single && !baroClockOk) ? Float.NaN : pressure.near(at);
            if (gps != NEEM_OP || writer != w) break; // zojuist in pauze gegaan
            if (!write(l, p, now)) continue;
            last = l;
            added = true;
            if (!single) oldest = Math.max(oldest, now - at);
            toPage(l, now);
            step(() -> auto.fix(l.getTime(), l.getLatitude(), l.getLongitude(), l.hasAltitude() ? l.getAltitude() : Double.NaN,
                    l.hasSpeed() ? l.getSpeed() : Double.NaN, l.hasAccuracy() ? l.getAccuracy() : 999, now));
        }
        hush = false;
        share();
        if (gps != NEEM_OP || writer != w) return;
        try {
            // een bundel is al oud, en in de slaapstand lopen timers niet: meteen veilig op de opslag
            if (oldest > 2000 || gate.mode() == BatchGate.GEBUNDELD) w.sync();
        } catch (IOException e) {
            Log.w(Rec.TAG, "sync", e);
        }
        scheduleSync(w, now);
        baroMode();
        if (added) {
            if (now - lastBattLog >= BattLog.EVERY_MS && cur.equals(Rec.activeId(this))) {
                lastBattLog = now;
                Rec.logBattery(this, cur, screenOnSeconds());
            }
            // met het scherm uit ziet niemand de melding; bij scherm aan wordt hij meteen bijgewerkt
            if (screenOn && clock.due(Rec.board.nav != null, now)) note(false);
            if (firstFix) Rec.changed();
        }
        if (gate.mode() == BatchGate.GEBUNDELD && wake.isHeld()) wake.release();
    }

    /** Meting tijdens het kijken: bewaren tot blijkt of hij erbij hoort. */
    private void one(Location l, long now, boolean newest) {
        peek.add(l);
        peekBaro.add(baro == null || !newest ? Float.NaN : pressure.near(now));
        if (peek.size() > 1800) {
            peek.remove(0);
            peekBaro.remove(0);
        }
        toPage(l, now);
        step(() -> auto.fix(l.getTime(), l.getLatitude(), l.getLongitude(), l.hasAltitude() ? l.getAltitude() : Double.NaN,
                l.hasSpeed() ? l.getSpeed() : Double.NaN, l.hasAccuracy() ? l.getAccuracy() : 999, now));
    }

    private boolean write(Location l, float p, long now) {
        TrackWriter w = writer;
        double z = l.hasAltitude() ? l.getAltitude() : Double.NaN, b = Float.isNaN(p) ? Double.NaN : altitude(p);
        double v = l.hasSpeed() ? l.getSpeed() : Double.NaN, acc = l.hasAccuracy() ? l.getAccuracy() : Double.NaN;
        try {
            boolean ok = w != null && w.add(l.getTime(), l.getLatitude(), l.getLongitude(), z, b, v, acc, l.hasBearing() ? l.getBearing() : Double.NaN, now);
            if (ok && day != null) day.add(l.getTime(), l.getLatitude(), l.getLongitude(), z, b, v, acc);
            return ok;
        } catch (IOException e) {
            Log.w(Rec.TAG, "schrijven", e); // schijf vol: blijven proberen
            return false;
        }
    }

    /** Vangnet als er geen metingen meer komen. Bij elke seconde een meting gaat hij nooit af. */
    private void scheduleSync(TrackWriter w, long now) {
        long in = w.syncIn(now);
        if (in < 0) h.removeCallbacks(lateSync);
        else if (!h.hasCallbacks(lateSync)) h.postDelayed(lateSync, in);
    }

    private void lateSync() {
        TrackWriter w = writer;
        if (w == null || thread == null) return;
        long now = SystemClock.elapsedRealtime();
        try {
            w.syncIfDue(now);
        } catch (IOException e) {
            Log.w(Rec.TAG, "sync", e);
        }
        if (w.syncIn(now) >= 0) h.postDelayed(lateSync, Math.max(500, w.syncIn(now)));
    }

    private static double altitude(float hPa) {
        return SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, hPa);
    }

    // ------------------------------------------------------------------ de melding

    /** Laat de melding opnieuw bekijken. now: ook als hij net nog bijgewerkt is, of het scherm uit staat. Elke thread. */
    void note(boolean now) {
        Handler to = h;
        if (to == null || !now && !screenOn) return;
        if (now) must = true;
        to.removeCallbacks(draw);
        to.post(draw);
    }

    private void draw() {
        synchronized (lock) {
            if (thread == null) return;
            boolean force = must;
            must = false;
            h.removeCallbacks(draw);
            if (screenOn || force) {
                place();
                Note n = Rec.board.note(now(), Rec.goal == null ? null : Rec.goal.label, Rec.map(this), Rec.now());
                if (clock.ask(n.key() + Rec.face(this), n.nav(), force, SystemClock.elapsedRealtime())) Rec.show(this, n);
                if (screenOn) { // zonder nieuwe metingen moet er ook iets veranderen: "geen gps sinds", de duur, de sluitingstijd
                    h.postDelayed(draw, n.kind < Note.PAUSE ? TICK_MOVING : TICK_WAIT);
                    if (n.kind >= Note.PAUSE) Rec.look(this);
                }
            }
        }
    }

    private Board.Now now() {
        Board.Now n = new Board.Now();
        String active = Rec.activeId(this);
        n.day = day;
        n.gpsOn = Rec.gpsOn(this);
        n.auto = Rec.auto(this);
        n.share = volg();
        n.startedAt = active == null ? 0 : Long.parseLong(active);
        n.rest = Rec.rest(this);
        n.pause = auto != null && auto.state == Auto.PAUZE;
        n.canPause = auto != null && auto.canPause();
        n.since = auto == null ? 0 : auto.since;
        return n;
    }

    /** De allereerste, meteen bij het starten van de service. */
    private Notification first() {
        synchronized (lock) {
            return Rec.build(this, Rec.board.note(now(), Rec.goal == null ? null : Rec.goal.label, false, Rec.now()));
        }
    }

    /** In welk skigebied ben je? Alleen opnieuw zoeken na een kilometer. */
    private void place() {
        Location l = last;
        double y = l != null ? l.getLatitude() : lat, x = l != null ? l.getLongitude() : lon;
        if (x != x || Math.hypot(Terrain.x(x) - seenX, Terrain.y(y) - seenY) < 1000) return;
        seenX = Terrain.x(x);
        seenY = Terrain.y(y);
        Terrain.Hit near = Rec.terrain(this).nearest(seenX, seenY);
        Names.Name n = near.dist < 30_000 ? Rec.names(this).get(near.line) : null;
        if (n != null) Rec.place(this, n.area);
    }

    /** Cijfers van vandaag uit het spoor dat er al is (na een herstart). Daarna telt elke meting mee. */
    private void readDay(String active) {
        synchronized (lock) {
            TrackWriter w = writer;
            if (thread == null || w == null || !active.equals(id)) return;
            Day d = new Day(Rec.terrain(this), Rec.names(this));
            try {
                if (w.points() > 0) {
                    w.sync();
                    try (BufferedReader in = new BufferedReader(new FileReader(Rec.store(this).file(active)))) {
                        for (String s; (s = in.readLine()) != null; ) d.line(s);
                    }
                }
            } catch (IOException | RuntimeException e) {
                Log.w(Rec.TAG, "cijfers", e);
            }
            day = d;
        }
        note(false);
    }

    /** Knop Pauze of Verder in de melding. */
    void pause(boolean on) {
        Handler to = h;
        if (to == null) return;
        nudge.acquire(2000); // niet weer in slaap vallen voordat onze thread eraan toe is
        to.post(() -> {
            synchronized (lock) {
                if (thread == null) return;
                if (!pending.isEmpty()) release();
                long now = SystemClock.elapsedRealtime(), t = Rec.now();
                step(() -> {
                    if (on) auto.pauseNow(now, t);
                    else auto.resumeNow(now, t);
                });
            }
        });
    }

    // op Android 10 zijn deze drie verplicht
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(String provider) {
        note(true);
        Rec.changed();
    }
    @Override public void onProviderDisabled(String provider) {
        note(true);
        Rec.changed();
    }

    @Override public void onSensorChanged(SensorEvent e) {
        long now = SystemClock.elapsedRealtime(), at = e.timestamp / 1_000_000;
        // sommige toestellen geven sensoren een andere klok; dan telt het moment van binnenkomst
        if (!baroBatch) {
            baroClockOk = Math.abs(now - at) < 2000;
            if (!baroClockOk) gate.forbid("baro"); // luchtdruk zou bij de verkeerde plek komen
        }
        pressure.add(baroClockOk ? at : now, e.values[0]);
    }

    @Override public void onAccuracyChanged(Sensor s, int accuracy) {}

    private synchronized void screen(boolean on) {
        long now = SystemClock.elapsedRealtime();
        if (screenOnSince >= 0) screenOnMs += now - screenOnSince;
        screenOnSince = on ? now : -1;
        screenOn = on;
        Handler to = h;
        clock.screen = on;
        if (to == null) return;
        to.removeCallbacks(draw);
        if (on || Rec.secret(this)) note(true); // privé: al verbergen voordat het vergrendelscherm te zien is
    }

    synchronized long screenOnSeconds() {
        return (screenOnMs + (screenOnSince >= 0 ? SystemClock.elapsedRealtime() - screenOnSince : 0)) / 1000;
    }

    // ------------------------------------------------------------------ voor state()

    Location lastFix() { return last; }

    int points() {
        TrackWriter w = writer;
        return w == null ? -1 : w.points();
    }

    TrackStore.Stats stats() {
        TrackWriter w = writer;
        return w == null ? null : w.stats();
    }

    boolean receivedWithin(long ms) {
        BatchGate g = gate;
        if (limited) return false;
        if (thread != null && gps != NEEM_OP) return true; // wacht of pauze: stil hoort zo
        if (g != null && g.mode() != BatchGate.GEWOON) ms += BatchGate.GUARD_MS;
        return lastFixAt > 0 && SystemClock.elapsedRealtime() - Math.max(lastFixAt, requestedAt) < ms;
    }

    // ------------------------------------------------------------------ einde

    void shutdown() {
        if (thread != null && (id != null || gate.off() || gate.proven())) gateResult();
        end();
        stopForeground(STOP_FOREGROUND_REMOVE);
        Rec.notificationManager(this).cancel(Rec.NID_REC);
        stopSelf();
    }

    private void end() {
        if (instance == this) instance = null;
        TrackWriter w;
        synchronized (lock) {
            if (thread != null) {
                if (!pending.isEmpty()) release(); // kan nog iets aanzetten, dus vóór het opruimen
                getSystemService(LocationManager.class).removeUpdates(this);
                getSystemService(LocationManager.class).removeUpdates(rough);
                wayOff();
                way = null;
                wayAt = 0;
                getSystemService(AlarmManager.class).cancel(wayAlarm);
                shareGps(0);
                shareAt = 0;
                getSystemService(AlarmManager.class).cancel(shareAlarm);
                getSystemService(AlarmManager.class).cancel(silent);
                getSystemService(AlarmManager.class).cancel(autoAlarm);
                arm(false, false);
                gps = UIT;
                roughly = UIT;
                autoAt = 0;
                dropPeek();
                SensorManager sm = getSystemService(SensorManager.class);
                if (sm != null) sm.unregisterListener(this);
                if (screen != null) unregisterReceiver(screen);
                screen = null;
                h.removeCallbacksAndMessages(null);
                thread.quitSafely();
                thread = null;
            }
            if (wake != null && wake.isHeld()) wake.release();
            if (nudge != null && nudge.isHeld()) nudge.release();
            if (wayLock != null && wayLock.isHeld()) wayLock.release();
            w = writer;
            closeTrack();
        }
        if (w != null) w.close();
    }

    @Override public void onDestroy() {
        end();
        super.onDestroy();
    }
}
