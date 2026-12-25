package android.app;
public class Service extends android.content.Context {
    public static final int START_STICKY = 1, START_NOT_STICKY = 2, STOP_FOREGROUND_REMOVE = 1;
    public android.os.IBinder onBind(android.content.Intent i) { return null; }
    public int onStartCommand(android.content.Intent i, int f, int id) { return 0; }
    public void startForeground(int id, Notification n, int t) {}
    public void stopForeground(int f) {}
    public void stopSelf() {}
    public void onDestroy() {}
}
