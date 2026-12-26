package nl.ltechconsultancy.firn;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.GnssStatus;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Toestelcheck: niets aannemen, meten. Sensoren en gps staan alleen aan zolang het scherm open is. */
final class DeviceCheck implements SensorEventListener, LocationListener {

    private static final String[] NAMES = {"pressure", "accelerometer", "gyroscope", "magnetometer", "stepCounter"};
    private static final int[] TYPES = {Sensor.TYPE_PRESSURE, Sensor.TYPE_ACCELEROMETER, Sensor.TYPE_GYROSCOPE,
            Sensor.TYPE_MAGNETIC_FIELD, Sensor.TYPE_STEP_COUNTER};

    private final Context c;
    private final Compass compass;
    private final double[] value = new double[5];
    private final long[] at = new long[5];

    private boolean wanted, visible, running;   // alleen main thread
    private volatile Location location;
    private volatile int seen, used;
    private boolean l5;
    private int l1Max;
    private GnssStatus.Callback gnss;

    private JSONObject lastRec;
    private String lastRecKey;

    DeviceCheck(Context c, Compass compass) {
        this.c = c.getApplicationContext();
        this.compass = compass;
    }

    /** deviceTest(on) van het web. Main thread. */
    void set(boolean on) {
        wanted = on;
        apply();
    }

    /** onStart/onStop van de activity. Main thread. */
    void visible(boolean v) {
        visible = v;
        apply();
    }

    private void apply() {
        boolean run = wanted && visible;
        if (run == running) {
            // al bezig, maar toestemming kan net gegeven zijn
            if (running && gnss == null) startGps();
            return;
        }
        running = run;
        compass.want(Compass.CHECK, run);
        SensorManager sm = c.getSystemService(SensorManager.class);
        if (run) {
            synchronized (this) {
                for (int i = 0; i < 5; i++) at[i] = 0;
            }
            location = null;
            seen = used = 0;
            if (sm != null) {
                for (int type : TYPES) {
                    Sensor s = sm.getDefaultSensor(type);
                    if (s != null) sm.registerListener(this, s, SensorManager.SENSOR_DELAY_NORMAL);
                }
            }
            startGps();
        } else {
            if (sm != null) sm.unregisterListener(this);
            LocationManager lm = c.getSystemService(LocationManager.class);
            lm.removeUpdates(this);
            if (gnss != null) lm.unregisterGnssStatusCallback(gnss);
            gnss = null;
            seen = used = 0;
        }
    }

    @SuppressWarnings("deprecation")
    private void startGps() {
        if (!Rec.fine(c)) return;
        LocationManager lm = c.getSystemService(LocationManager.class);
        try {
            gnss = new GnssStatus.Callback() {
                @Override public void onSatelliteStatusChanged(GnssStatus s) {
                    satellites(s);
                }
            };
            lm.registerGnssStatusCallback(gnss, Rec.MAIN);
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this, Looper.getMainLooper());
        } catch (RuntimeException e) {
            gnss = null;
            Log.w(Rec.TAG, "gnss", e);
        }
    }

    private void satellites(GnssStatus s) {
        Set<Integer> all = new HashSet<>(), fix = new HashSet<>();
        int l1 = 0;
        boolean low = false;
        for (int i = 0; i < s.getSatelliteCount(); i++) {
            int key = s.getConstellationType(i) * 1000 + s.getSvid(i);
            all.add(key);
            if (s.usedInFix(i)) fix.add(key);
            if (s.hasCarrierFrequencyHz(i)) {
                if (s.getCarrierFrequencyHz(i) < 1.3e9f) low = true; // L5 / E5 / B2
                else l1++;
            }
        }
        synchronized (this) {
            l5 |= low;
            l1Max = Math.max(l1Max, l1);
        }
        seen = all.size();
        used = fix.size();
    }

    @Override public synchronized void onSensorChanged(SensorEvent e) {
        for (int i = 0; i < 5; i++) {
            if (e.sensor.getType() != TYPES[i]) continue;
            float[] v = e.values;
            value[i] = i == 0 || i == 4 ? v[0] : Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
            at[i] = SystemClock.elapsedRealtime();
        }
    }

    @Override public void onAccuracyChanged(Sensor s, int accuracy) {}
    @Override public void onLocationChanged(Location l) { location = l; }
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {}

    private static Object n(Object o) {
        return o == null ? JSONObject.NULL : o;
    }

    private static double round(double v, int f) {
        return Math.round(v * f) / (double) f;
    }

    /** Bridge-thread. */
    String json() throws JSONException {
        JSONObject out = new JSONObject();
        String maker = Build.MANUFACTURER, model = Build.MODEL;
        out.put("model", model.toLowerCase().startsWith(maker.toLowerCase()) ? model : maker + " " + model);
        out.put("android", Build.VERSION.RELEASE);

        long now = SystemClock.elapsedRealtime();
        JSONObject sensors = new JSONObject();
        SensorManager sm = c.getSystemService(SensorManager.class);
        for (int i = 0; i < 5; i++) {
            Sensor s = sm == null ? null : sm.getDefaultSensor(TYPES[i]);
            JSONObject o = new JSONObject();
            o.put("present", s != null);
            o.put("name", n(s == null ? null : s.getName()));
            Double v = null;
            Long age = null;
            synchronized (this) {
                if (at[i] > 0) {
                    v = round(value[i], 100);
                    age = now - at[i];
                }
            }
            o.put("value", n(v));
            o.put("ageMs", n(age));
            // stappenteller levert alleen met de toestemming 'lichamelijke activiteit'; die vragen we niet
            if (TYPES[i] == Sensor.TYPE_STEP_COUNTER && s != null && v == null
                    && c.checkSelfPermission("android.permission.ACTIVITY_RECOGNITION") != 0) {
                o.put("needsPermission", true);
            }
            sensors.put(NAMES[i], o);
        }
        out.put("sensors", sensors);
        out.put("compass", compass.json());

        Location l = location;
        RecorderService rec = RecorderService.instance;
        Location r = rec == null ? null : rec.lastFix();
        if (l == null || (r != null && r.getElapsedRealtimeNanos() > l.getElapsedRealtimeNanos())) l = r;
        JSONObject g = new JSONObject();
        g.put("enabled", Rec.gpsOn(c));
        g.put("satsSeen", seen);
        g.put("satsUsed", used);
        synchronized (this) {
            g.put("dualFreq", n(l5 ? Boolean.TRUE : l1Max >= 8 ? Boolean.FALSE : null));
        }
        g.put("acc", n(l != null && l.hasAccuracy() ? round(l.getAccuracy(), 10) : null));
        g.put("ageMs", n(l == null ? null : Math.max(0, now - l.getElapsedRealtimeNanos() / 1_000_000)));
        out.put("gnss", g);

        int[] b = Rec.battery(c);
        out.put("battery", new JSONObject().put("pct", b[0]).put("charging", b[1] == 1)
                .put("unrestricted", Rec.unrestricted(c)));
        out.put("perm", new JSONObject().put("location", Rec.fine(c)).put("notify", Rec.notifyOk(c)));
        out.put("storageFreeMb", c.getFilesDir().getUsableSpace() / (1024 * 1024));
        String mode = rec == null ? Rec.lastMode(c) : rec.modeJson();
        out.put("recorder", mode == null ? JSONObject.NULL : new JSONObject(mode).put("active", rec != null));
        out.put("lastRecording", n(lastRecording()));
        return out.toString();
    }

    /** Een lopende opname kent zijn eigen cijfers; van een oude lezen we het bestand één keer. */
    private synchronized JSONObject lastRecording() throws JSONException {
        TrackStore store = Rec.store(c);
        List<String> ids = store.ids();
        if (ids.isEmpty()) return null;
        String id = ids.get(0);
        boolean active = id.equals(Rec.activeId(c));
        String key = id + ' ' + store.battFile(id).length() + ' '
                + (active ? "a" + SystemClock.elapsedRealtime() / 5000 : store.file(id).length());
        if (key.equals(lastRecKey)) return lastRec;
        RecorderService rec = RecorderService.instance;
        try {
            TrackStore.Stats s = active && rec != null ? rec.stats() : null;
            if (s == null) s = store.stats(id);
            List<BattLog.Line> batt = BattLog.read(store.battFile(id));
            TrackStore.Gap gap = TrackStore.gap(s, Long.parseLong(id), active ? System.currentTimeMillis()
                    : batt.isEmpty() ? 0 : batt.get(batt.size() - 1).t);
            JSONObject o = new JSONObject().put("id", id).put("points", s.points)
                    .put("longestGapS", gap.longestS).put("expected", gap.expected);
            BattLog.Summary m = BattLog.summarize(batt);
            o.put("battery", m == null ? JSONObject.NULL : new JSONObject()
                    .put("pctPerHour", n(m.pctPerHour)).put("mAhPerHour", n(m.mAhPerHour))
                    .put("awakePct", n(m.awakePct)).put("screenOnMin", m.screenOnMin)
                    .put("tempMinC", n(m.tempMinC)).put("charged", m.charged));
            lastRec = o;
            lastRecKey = key;
            return o;
        } catch (IOException | NumberFormatException e) {
            Log.w(Rec.TAG, "lastRecording", e);
            return null;
        }
    }
}
