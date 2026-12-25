package android.location;
public interface LocationListener {
    void onLocationChanged(Location l);
    default void onLocationChanged(java.util.List<Location> l) { for (Location x : l) onLocationChanged(x); }
    default void onFlushComplete(int c) {}
    default void onStatusChanged(String p, int s, android.os.Bundle b) {}
    default void onProviderEnabled(String p) {}
    default void onProviderDisabled(String p) {}
}
