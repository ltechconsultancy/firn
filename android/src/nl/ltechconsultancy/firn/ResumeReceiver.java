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
        if (RecorderService.instance == null && (Volgen.sleeping(c) || Rec.volg(c).length > 0)) Volgen.showAsleep(c); // delen gaat pas verder na een tik
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction()) && Updater.get(c).installedByUs() && id == null) {
            // eigen updateknop (kan niet tijdens een opname): zeggen dat het gelukt is
            Rec.showUpdated(c, auto);
            if (auto) Rec.watchdog(c, true);
            return;
        }
        if (id == null && !auto) {
            if (Rec.volg(c).length > 0) Rec.watchdog(c, true);
            return;
        }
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
