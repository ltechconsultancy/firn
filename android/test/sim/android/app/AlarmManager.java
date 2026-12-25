package android.app;
public class AlarmManager {
    public static final int ELAPSED_REALTIME_WAKEUP = 2;
    public interface OnAlarmListener { void onAlarm(); }
    public void setExact(int t, long at, String tag, OnAlarmListener l, android.os.Handler h) { if (sim.Sim.noAlarm) throw new SecurityException("sim"); sim.Sim.alarms.put(l, at); }
    public void cancel(OnAlarmListener l) { sim.Sim.alarms.remove(l); }
}
