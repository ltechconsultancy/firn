package android.location;
public class Location {
    public final long t; public final double lat, lon, alt; public final float acc, v;
    public Location(long t, double lat, double lon, float acc) { this(t, lat, lon, 2000, 8, acc); }
    public Location(long t, double lat, double lon, double alt, float v, float acc) { this.t = t; this.lat = lat; this.lon = lon; this.alt = alt; this.v = v; this.acc = acc; }
    public long getTime() { return t; } public double getLatitude() { return lat; } public double getLongitude() { return lon; }
    public boolean hasAltitude() { return true; } public double getAltitude() { return alt; }
    public boolean hasSpeed() { return true; } public float getSpeed() { return v; }
    public boolean hasAccuracy() { return true; } public float getAccuracy() { return acc; }
    public boolean hasBearing() { return false; } public float getBearing() { return 0; }
}
