package nl.ltechconsultancy.firn;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/** Een knop in de melding. Niet exported: alleen onze eigen PendingIntents komen hier. Werkt ook op het vergrendelscherm, zonder de app te openen. */
public class NoteReceiver extends BroadcastReceiver {
    static PendingIntent intent(Context c, String act) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, NoteReceiver.class).setData(Uri.parse("firn:" + act)).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @Override public void onReceive(Context c, Intent i) {
        String act = i.getData() == null ? "" : i.getData().getSchemeSpecificPart();
        if (act.startsWith("demo")) {
            DemoService d = DemoService.instance;
            if (d != null) d.tap(act.equals("demo-stop"));
        } else Rec.act(c.getApplicationContext(), act);
    }
}
