package nl.ltechconsultancy.firn;

import android.app.*; import android.content.Context; import android.location.Location;
import java.io.File; import java.io.IOException; import java.util.*;

/** Alleen wat RecorderService nodig heeft. */
final class Rec {
    static final String TAG = "firn"; static final int NID_REC = 1;
    static volatile boolean visible, navigating; static String active, result, never; static boolean proven, failed, auto; static TrackStore store; static int broken, battLines, sent;
    static long rest; static Terrain terrain = new Terrain(); static List<String> days = new ArrayList<>();
    static volatile Way.Goal goal; static int over; static java.util.function.Consumer<Location> page;
    static void goalOver(Context c, Way.Goal g) { goal = null; navigating = false; over++; }
    static long now() { return sim.Sim.UTC + sim.Sim.elapsed; }
    static boolean auto(Context c) { return auto; }
    static long rest(Context c) { return rest; }
    static Terrain terrain(Context c) { return terrain; }
    static void fix(Location l) { if (navigating) { sent++; if (page != null) page.accept(l); } }
    static boolean begin(Context c, String id) { try { active = id; return store.file(id).createNewFile(); } catch (IOException e) { return false; } }
    static void dayDone(Context c, String id, long from, long to, long s) { active = null; days.add(id + "," + now()); try { store.trim(id, from, to); } catch (IOException e) { throw new RuntimeException(e); } }
    static String activeId(Context c) { return active; }
    static Board board = new Board(); static Names names = new Names(); static Note shown; static boolean secret, map; static int looks; static String face = "";
    static Notification build(Context c, Note n) { shown = n; return new Notification(); }
    static void show(Context c, Note n) { shown = n; notificationManager(c).notify(NID_REC, null); }
    static boolean secret(Context c) { return secret; } static boolean map(Context c) { return map; } static void look(Context c) { looks++; } static String face(Context c) { return face; }
    static Names names(Context c) { return names; } static void place(Context c, String a) { board.place = a; }
    static boolean gpsOn(Context c) { return true; }
    static void showBroken(Context c) { broken++; }
    static boolean stale(Context c, String id) { return false; }
    static void abandon(Context c) {}
    static void watchdog(Context c, boolean on) {}
    static void changed() {}
    static TrackStore store(Context c) { return store; }
    static long lastScreenOn(Context c, String id) { return 0; }
    static void logBattery(Context c, String id, long s) { battLines++; }
    static String batchNever(Context c) { return never; }
    static void batchResult(Context c, String m, boolean p, boolean f) { result = m; proven = p; failed = f; }
    static NotificationManager notificationManager(Context c) { return c.getSystemService(NotificationManager.class); }
    static String km(double m) { return String.format("%.1f km", m / 1000); }
}
