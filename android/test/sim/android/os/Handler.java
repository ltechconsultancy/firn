package android.os;
/** Timers lopen op uptime: ze staan stil als de processor slaapt. */
public class Handler {
    public Handler(Looper l) {}
    public boolean post(Runnable r) { return postDelayed(r, 0); }
    public boolean postDelayed(Runnable r, long ms) { sim.Sim.timers.add(new sim.Sim.Timer(sim.Sim.uptime + ms, r)); return true; }
    public void removeCallbacks(Runnable r) { sim.Sim.timers.removeIf(t -> t.r == r); }
    public void removeCallbacksAndMessages(Object o) { sim.Sim.timers.clear(); }
    public boolean hasCallbacks(Runnable r) { return sim.Sim.timers.stream().anyMatch(t -> t.r == r); }
}
