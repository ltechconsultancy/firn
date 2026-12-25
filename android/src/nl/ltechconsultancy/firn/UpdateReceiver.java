package nl.ltechconsultancy.firn;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Uitkomst van de installatie door Android (PackageInstaller). Niet exported: alleen onze eigen PendingIntent komt hier. */
public class UpdateReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (Updater.ACTION.equals(i.getAction())) Updater.get(c).outcome(i);
    }
}
