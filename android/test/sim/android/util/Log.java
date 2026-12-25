package android.util;
public class Log { public static int w(String t, String m, Throwable e) { e.printStackTrace(); sim.Sim.errors++; return 0; } public static int i(String t, String m) { sim.Sim.log.add(sim.Sim.elapsed / 1000 + " " + m); return 0; } }
