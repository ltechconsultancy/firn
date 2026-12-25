package android.content;
public class Intent { public static final String ACTION_SCREEN_ON = "on", ACTION_SCREEN_OFF = "off"; final String a; public Intent(String a) { this.a = a; } public String getAction() { return a; } }
