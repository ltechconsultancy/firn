package nl.ltechconsultancy.firn;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import java.util.ArrayList;
import java.util.List;

/**
 * Toestelcheck, Voorbeeld tonen: alle standen na elkaar als echte melding, met testgegevens en het woord Voorbeeld. Ook op het vergrendelscherm.
 * Een echte dienst, want alleen dan geeft Android het hele vlak onze kleur, en alleen dan loopt hij door met het scherm uit.
 */
public class DemoService extends Service {
    static final long EACH_MS = 8000;
    static volatile DemoService instance;

    private List<Note> all = new ArrayList<>();
    private int at;
    private final Runnable next = () -> step(1);

    static boolean start(Context c) {
        try {
            c.startForegroundService(new Intent(c, DemoService.class));
            return true;
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "voorbeeld", e);
            return false;
        }
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        instance = this;
        at = 0;
        all = new ArrayList<>(NoteDemo.all(Rec.terrain(this), Rec.names(this), Rec.now()).values());
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(Rec.NID_DEMO, make(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
            else startForeground(Rec.NID_DEMO, make());
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "voorbeeld", e);
            end();
            return START_NOT_STICKY;
        }
        plan();
        Rec.changed();
        return START_NOT_STICKY;
    }

    private Notification make() {
        Note n = all.get(at);
        n.count = (at + 1) + " van " + all.size();
        boolean live = n.nav() && Rec.live(this) && Rec.liveOk(this) && !Rec.liveNo(this);
        return NoteView.builder(this, Rec.noteChannel(), n, Rec.style(this), Rec.terrain(this), Rec.names(this), Rec.wide(this), live, new NoteView.Taps() {
            @Override public PendingIntent open() { return NoteReceiver.intent(DemoService.this, "demo-next"); }
            @Override public PendingIntent act(String act) { return NoteReceiver.intent(DemoService.this, act.endsWith("stop") ? "demo-stop" : "demo-next"); }
        }).build();
    }

    private void plan() {
        Rec.MAIN.removeCallbacks(next);
        Rec.MAIN.postDelayed(next, EACH_MS);
    }

    /** Opnieuw tekenen, bijvoorbeeld na een andere stijl. Main thread. */
    void show() {
        if (instance != this) return;
        Rec.notificationManager(this).notify(Rec.NID_DEMO, make());
        plan();
    }

    private void step(int by) {
        if (at + by >= all.size()) {
            end();
            return;
        }
        at += by;
        show();
    }

    /** Knop in het voorbeeld: Stop sluit het af, elke andere knop gaat naar de volgende. */
    void tap(boolean stop) {
        if (stop) end();
        else step(1);
    }

    void end() {
        Rec.MAIN.removeCallbacks(next);
        instance = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        Rec.changed();
    }

    @Override public void onTimeout(int startId) { end(); }

    @Override public void onDestroy() {
        Rec.MAIN.removeCallbacks(next);
        if (instance == this) instance = null;
        super.onDestroy();
    }
}
