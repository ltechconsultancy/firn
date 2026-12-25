package android.os;
public class PowerManager {
    public static final int PARTIAL_WAKE_LOCK = 1;
    public boolean isInteractive() { return sim.Sim.screenOn; }
    public WakeLock newWakeLock(int f, String t) { WakeLock w = new WakeLock(); sim.Sim.locks.add(w); if (t.endsWith("opname")) sim.Sim.wake = w; return w; }
    public static class WakeLock {
        public long until = -1;
        public void setReferenceCounted(boolean b) {}
        public void acquire() { until = Long.MAX_VALUE; }
        public void acquire(long ms) { until = sim.Sim.elapsed + ms; } // vervangt ook een onbeperkte, net als in Android
        public boolean isHeld() { return until > sim.Sim.elapsed; }
        public void release() { until = -1; }
    }
}
