package sim;

import android.app.*; import android.content.*; import android.hardware.*; import android.location.*; import android.os.*;
import java.util.*;

/** Virtuele tijd, een processor die kan slapen en een gps-chip zoals Android 15 hem aanstuurt (GnssLocationProvider). */
public class Sim {
    public static long elapsed, uptime;
    public static class Timer { public final long at; public final Runnable r; public Timer(long at, Runnable r) { this.at = at; this.r = r; } }
    public static List<Timer> timers = new ArrayList<>();
    public static List<String> log = new ArrayList<>();
    public static int errors, notifications, wakeups, deliveries;
    public static boolean screenOn, baro, noAlarm, sensorBatch;
    public static PowerManager.WakeLock wake;
    public static BroadcastReceiver receiver;
    public static Map<AlarmManager.OnAlarmListener, Long> alarms = new HashMap<>(); public static List<PowerManager.WakeLock> locks = new ArrayList<>();
    public static SensorEventListener2 sensorL; public static Sensor sensor = new Sensor();
    public static List<SensorEvent> fifo = new ArrayList<>();

    // ---- het toestel
    public static long UTC = 1766650000000L;
    public static boolean canBatch, otherApp, sameTime, deadAsleep, lossyAsleep, noFlush, speed;
    public static long flushEvery = 7000, switchGap;
    public static long noFixFrom = -1, noFixTo = -1; public static float acc = 4;
    static LocationListener gps; static long delay, chipFrom, flushAt; static boolean batching;
    static List<Location> chip = new ArrayList<>();
    static int system; // wakelocks van Android zelf tijdens een levering
    public static List<Long> times = new ArrayList<>(); static int seen;
    /** Hoe oud is de oudste meting die er was maar nog niet zeker op de opslag staat? */
    public static long unsafe(long syncedAt) { while (seen < times.size() && times.get(seen) <= syncedAt) seen++; return seen < times.size() ? elapsed - times.get(seen) : 0; }
    public static long fixes; // seconden waarin de chip een plek had kunnen geven

    public static void reset() {
        elapsed = 1_000_000; uptime = 500_000; timers.clear(); log.clear(); errors = notifications = wakeups = deliveries = 0;
        screenOn = baro = noAlarm = sensorBatch = canBatch = otherApp = sameTime = deadAsleep = lossyAsleep = noFlush = speed = false;
        flushEvery = 7000; switchGap = 0; noFixFrom = noFixTo = -1; acc = 4; gps = null; delay = 0; chipFrom = 0; batching = false; chip.clear(); system = 0;
        times.clear(); seen = 0; fixes = 0; wake = null; receiver = null; alarms.clear(); locks.clear(); triggers.clear(); rough = null; asked = motion = quick = false; world = null; UTC = 1766650000000L; gpsMs = 0; firstFixAt = 0; offSince = -NEVER; walked = 0; sensorL = null; fifo.clear();
    }
    static final AlarmManager AM = new AlarmManager(); static final PowerManager PM = new PowerManager(); static final SensorManager SM = new SensorManager(); static final LocationManager LM = new LocationManager(); static final NotificationManager NM = new NotificationManager();
    public static Object service(Class<?> k) { return k == AlarmManager.class ? AM : k == PowerManager.class ? PM : k == SensorManager.class ? SM : k == LocationManager.class ? LM : NM; }

    // ---- een echte wereld: waar is de skiër, en wat merkt de telefoon daarvan (AutoTest)
    static final long NEVER = 1L << 50;
    public interface World { Location at(long utc); boolean moving(); boolean fidget(); int cover(); }
    public static World world; public static boolean motion, quick; public static final Sensor STILL = new Sensor(), MOVING = new Sensor();
    public static Map<Sensor, TriggerEventListener> triggers = new HashMap<>();
    static LocationListener rough; static boolean asked; static long offSince = -NEVER, firstFixAt; static int walked;
    public static long gpsMs; // zo lang stond de gps aan
    public static void rough(LocationListener l, boolean ask) { rough = l; asked = ask; }
    public static void remove(LocationListener l) { if (l == rough) { rough = null; asked = false; } else if (l == gps) request(null, 0); }
    static void trigger(Sensor s) { TriggerEventListener l = triggers.remove(s); if (l != null) post(() -> { TriggerEvent e = new TriggerEvent(); e.sensor = s; l.onTrigger(e); }); }
    /** Slaapt alles? Dan meteen door naar de volgende hele seconde. */
    public static void leap() { if (!awake() && !batching && gps == null && elapsed % 1000 != 0) elapsed += 980 - elapsed % 1000 / 20 * 20; step(); }
    static void live() {
        Location l = world.at(UTC + elapsed);
        walked = world.moving() ? walked + 1 : 0;
        if (walked >= 6) trigger(STILL); // echt verplaatsen, na een paar seconden
        if (walked >= 3 || world.fidget()) trigger(MOVING);
        if (rough != null && asked && l != null && elapsed % 3000 == 0) { LocationListener r = rough; Location g = new Location(l.t, l.lat + 1e-3, l.lon - 1e-3, 250); post(() -> r.onLocationChanged(g)); }
        if (l == null) return;
        fixes++;
        if (gps == null || elapsed < chipFrom || elapsed < firstFixAt || world.cover() == 2) return;
        times.add(elapsed);
        if (batching) chip.add(l); else send(Collections.singletonList(l));
    }

    public static void request(LocationListener l, long d) {
        if (gps == null && l != null) firstFixAt = elapsed + (world != null && world.cover() == 1 ? 12_000 : elapsed - offSince < 7200_000 ? 3000 : 9000);
        if (gps != null && l == null) offSince = elapsed;
        boolean was = gps != null, b = l != null && canBatch && !otherApp && d >= 2000;
        if (batching && l != null) flushGps(null); else if (l == null) chip.clear();
        if (l != null && was && b != batching) chipFrom = elapsed + switchGap; // stopNavigating / startBatch
        gps = l; delay = d; batching = b; flushAt = elapsed + flushEvery;
    }
    public static boolean registered() { return gps != null; }
    static void post(Runnable r) { system++; new Handler(null).post(() -> { try { r.run(); } finally { system--; } }); }
    static void send(List<Location> l) { LocationListener g = gps; if (g == null || l.isEmpty()) return; deliveries++; List<Location> c = new ArrayList<>(l); post(() -> { if (gps != null) g.onLocationChanged(c); }); }
    public static void flushGps(Runnable done) {
        if (noFlush) return;
        List<Location> l = new ArrayList<>(chip); chip.clear();
        if (sameTime) for (int i = 0; i < l.size(); i++) { Location o = l.get(i); l.set(i, new Location(UTC + elapsed, o.lat, o.lon, o.acc)); }
        send(l); if (done != null) post(done);
    }
    static float hPa(long at) { return 800 - (at % 3_600_000) / 60_000f; }
    public static void flushSensor() { List<SensorEvent> l = new ArrayList<>(fifo); fifo.clear(); SensorEventListener2 s = sensorL; if (s != null) post(() -> { for (SensorEvent e : l) s.onSensorChanged(e); s.onFlushCompleted(sensor); }); }

    public static boolean awake() { return screenOn || system > 0 || held(); }
    public static boolean held() { for (PowerManager.WakeLock w : locks) if (w.isHeld()) return true; return false; }
    static boolean was = true;
    /** 20 ms verder. */
    public static void step() {
        elapsed += 20;
        if (gps != null) gpsMs += 20;
        if (!alarms.isEmpty()) for (AlarmManager.OnAlarmListener a : new ArrayList<>(alarms.keySet())) if (elapsed >= alarms.get(a)) { alarms.remove(a); post(a::onAlarm); }
        if (batching && elapsed >= flushAt) { flushAt = elapsed + flushEvery; if (!(deadAsleep && !awake())) flushGps(null); }
        if (elapsed % 1000 == 0) second();
        boolean w = awake();
        if (w && !was) wakeups++;
        was = w;
        if (!w) return;
        uptime += 20;
        for (int guard = 0; guard < 100; guard++) {
            Timer n = null; for (Timer t : timers) if (t.at <= uptime && (n == null || t.at < n.at)) n = t;
            if (n == null) break;
            timers.remove(n); n.r.run();
        }
    }
    static void second() {
        if (sensorL != null) { SensorEvent e = new SensorEvent(); e.values = new float[]{hPa(elapsed)}; e.timestamp = elapsed * 1_000_000L; e.sensor = sensor; if (sensorBatch) { fifo.add(e); if (fifo.size() > Sensor.fifo) fifo.remove(0); } else if (awake()) { SensorEventListener2 s = sensorL; post(() -> s.onSensorChanged(e)); } }
        if (world != null) { live(); return; }
        if (elapsed >= noFixFrom && elapsed < noFixTo) return;
        fixes++;
        if (gps == null || elapsed < chipFrom) return;
        if (lossyAsleep && batching && !awake() && elapsed / 1000 % 5 != 0) return;
        Location l = speed ? new Location(UTC + elapsed, 47.2 + fixes * 7e-5, 11.8, 2000 - fixes % 400, 7.8f + fixes % 9, acc) : new Location(UTC + elapsed, 47.2 + fixes * 7e-5, 11.8, acc);
        times.add(elapsed);
        if (batching) chip.add(l); else send(Collections.singletonList(l));
    }
}
