package nl.ltechconsultancy.firn;
import java.io.*; import java.nio.file.*;
public class DayTest { public static void main(String[] a) throws Exception { Terrain t = Terrain.read(new FileInputStream(a[0]+"/terrein.txt")); Names n = Names.read(new FileInputStream(a[0]+"/namen.txt"));
  for (int i=1;i<a.length;i++) { Day d = new Day(t,n); long s=System.nanoTime(); int c=0; for (String l : Files.readAllLines(Paths.get(a[i]))) { int w=d.lifts(); d.line(l); c++; if (System.getenv("LOG")!=null && d.lifts()!=w) System.err.println("J "+d.since/1000+" "+(d.on==null?null:d.on.name)+" nu "+d.at/1000); }
    System.out.printf("{\"runs\":%d,\"lifts\":%d,\"drop\":%.0f,\"dist\":%.0f,\"top\":%.1f,\"us\":%.1f}%n", d.runs(), d.lifts(), d.drop(), d.dist(), d.top()*3.6, (System.nanoTime()-s)/1e3/c); } } }
