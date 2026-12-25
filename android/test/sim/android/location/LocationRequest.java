package android.location;
public class LocationRequest {
    public static final int QUALITY_HIGH_ACCURACY = 100; public long interval, delay;
    public static class Builder { final LocationRequest r = new LocationRequest(); public Builder(long ms) { r.interval = ms; } public Builder setMinUpdateIntervalMillis(long m) { return this; } public Builder setQuality(int q) { return this; } public Builder setMaxUpdateDelayMillis(long m) { r.delay = m; return this; } public LocationRequest build() { return r; } }
}
