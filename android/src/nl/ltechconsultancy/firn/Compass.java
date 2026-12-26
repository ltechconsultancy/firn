package nl.ltechconsultancy.firn;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.SystemClock;
import android.view.WindowManager;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Kijkrichting ten opzichte van het echte noorden. Staat alleen aan als de pagina erom vraagt (stip in beeld, of Toestelcheck) én de app te zien is.
 * De WebView kent wel deviceorientationabsolute, maar die zegt niet hoe goed de meting is en rekent met het magnetische noorden.
 */
final class Compass implements SensorEventListener {
    static final int MAP = 1, CHECK = 2;
    /** Hooguit 15 keer per seconde; sneller zie je niet en kost alleen stroom. */
    private static final int EVERY_US = 66_000, FIELD_US = 200_000;

    interface Out {
        void turned(double heading, int error);
    }

    private final Context c; // de activity: die kent de schermrotatie
    private final Out out;
    private final float[] m = new float[9];

    private int wants;                 // main thread
    private boolean visible, running;
    private double lat = 47.2, lon = 11.85; // Zillertal, tot de pagina iets beters weet
    private float declination;
    private double normal, field;
    private int status = -1;
    private int turned;
    private long turnedAt, sentAt;
    private double sent;
    private int sentError;

    private volatile double heading = Double.NaN; // ook voor de bridge-thread
    private volatile int error;
    private volatile long at;

    Compass(Context c, Out out) {
        this.c = c;
        this.out = out;
    }

    static Sensor sensor(SensorManager sm) {
        if (sm == null || sm.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) == null) return null;
        Sensor s = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        return s != null ? s : sm.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
    }

    /** Bekende plek, voor het verschil tussen het magnetische en het echte noorden. */
    void place(double lat, double lon) {
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat == 0 && lon == 0)) return;
        this.lat = lat;
        this.lon = lon;
        if (running) earth();
    }

    private void earth() {
        GeomagneticField g = new GeomagneticField((float) lat, (float) lon, 1500, System.currentTimeMillis());
        declination = g.getDeclination();
        normal = g.getFieldStrength() / 1000; // nT naar µT
    }

    void want(int who, boolean on) {
        wants = on ? wants | who : wants & ~who;
        apply();
    }

    /** onStart/onStop van de activity: scherm uit is kompas uit, ook tijdens navigeren. */
    void visible(boolean v) {
        visible = v;
        apply();
    }

    private void apply() {
        boolean run = wants != 0 && visible;
        if (run == running) return;
        SensorManager sm = c.getSystemService(SensorManager.class);
        Sensor s = sensor(sm);
        if (s == null) return;
        running = run;
        heading = Double.NaN;
        sentAt = at = 0;
        field = 0;
        status = -1;
        if (!run) {
            sm.unregisterListener(this);
            return;
        }
        earth();
        sm.registerListener(this, sm.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD), FIELD_US);
        sm.registerListener(this, s, EVERY_US);
    }

    @Override public void onSensorChanged(SensorEvent e) {
        float[] v = e.values;
        if (e.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
            double f = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
            field = field == 0 ? f : field + 0.2 * (f - field); // één uitschieter is nog geen storing
            status = e.accuracy;
            return;
        }
        long now = SystemClock.elapsedRealtime();
        if (now - at < 55) return; // sommige telefoons leveren sneller dan gevraagd
        SensorManager.getRotationMatrixFromVector(m, v);
        double h = Heading.of(m, rotation(now));
        if (Double.isNaN(h)) return;
        h = Heading.norm(h + declination);
        int err = Heading.error(v.length > 4 ? v[4] : 0, status, field, normal);
        heading = h;
        error = err;
        at = now;
        if ((wants & MAP) == 0) return;
        // stil in de hand is niets sturen, behalve elke seconde een teken van leven
        if (now - sentAt < 1000 && Math.abs(Heading.diff(h, sent)) < 1 && Math.abs(err - sentError) < 5) return;
        sentAt = now;
        sent = h;
        sentError = err;
        out.turned(h, err);
    }

    @SuppressWarnings("deprecation")
    private int rotation(long now) {
        if (turnedAt == 0 || now - turnedAt > 500) {
            turnedAt = now;
            turned = c.getSystemService(WindowManager.class).getDefaultDisplay().getRotation() * 90; // Surface.ROTATION_90 = 1
        }
        return turned;
    }

    @Override public void onAccuracyChanged(Sensor s, int accuracy) {} // staat ook bij elke meting

    /** Voor de Toestelcheck: {"present","heading","error","ageMs"}. Bridge-thread. */
    JSONObject json() throws JSONException {
        double h = heading;
        long t = at;
        boolean ok = t > 0 && !Double.isNaN(h);
        return new JSONObject().put("present", sensor(c.getSystemService(SensorManager.class)) != null)
                .put("heading", ok ? (Object) Math.round(h) : JSONObject.NULL)
                .put("error", ok ? (Object) error : JSONObject.NULL)
                .put("ageMs", ok ? (Object) (SystemClock.elapsedRealtime() - t) : JSONObject.NULL);
    }
}
