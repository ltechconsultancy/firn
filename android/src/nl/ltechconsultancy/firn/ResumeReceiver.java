package nl.ltechconsultancy.firn;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Herstart van de telefoon, update van de app, of de waakhond: draait de service niet terwijl er wel een opname
 * loopt of Automatisch aan staat, dan een melding. Zelf starten mag niet vanuit de achtergrond.
 */
public class ResumeReceiver extends BroadcastReceiver {
    static final String CHECK = "nl.ltechconsultancy.firn.CHECK";

    @Override public void onReceive(Context c, Intent i) {
        String id = Rec.activeId(c);
        boolean auto = Rec.auto(c);
        if (id == null && !auto) return;
        if (RecorderService.instance == null) {
            if (id != null && Rec.stale(c, id)) {
                Rec.abandon(c);
                if (!auto) return;
            }
            Rec.showBroken(c);
        }
        Rec.watchdog(c, true);
    }
}
