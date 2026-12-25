package android.os;
public class HandlerThread { public boolean quit; public HandlerThread(String n) {} public void start() {} public Looper getLooper() { return new Looper(); } public boolean quitSafely() { return quit = true; } }
