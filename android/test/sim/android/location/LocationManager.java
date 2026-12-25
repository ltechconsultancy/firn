package android.location;
public class LocationManager {
    public static final String GPS_PROVIDER = "gps", NETWORK_PROVIDER = "network", PASSIVE_PROVIDER = "passive";
    public void requestLocationUpdates(String p, long ms, float d, LocationListener l, android.os.Looper x) { if (p.equals("gps")) sim.Sim.request(l, 0); else sim.Sim.rough(l, p.equals("network")); }
    public void requestLocationUpdates(String p, LocationRequest r, java.util.concurrent.Executor e, LocationListener l) { sim.Sim.request(l, r.delay); }
    public void removeUpdates(LocationListener l) { sim.Sim.remove(l); }
    public void requestFlush(String p, LocationListener l, int code) { sim.Sim.flushGps(() -> l.onFlushComplete(code)); }
}
