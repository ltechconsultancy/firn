package android.content;
public class Context {
    public static final int RECEIVER_NOT_EXPORTED = 4;
    @SuppressWarnings("unchecked") public <T> T getSystemService(Class<T> k) { return (T) sim.Sim.service(k); }
    public Intent registerReceiver(BroadcastReceiver r, IntentFilter f) { sim.Sim.receiver = r; return null; }
    public Intent registerReceiver(BroadcastReceiver r, IntentFilter f, int x) { sim.Sim.receiver = r; return null; }
    public void unregisterReceiver(BroadcastReceiver r) { sim.Sim.receiver = null; }
}
