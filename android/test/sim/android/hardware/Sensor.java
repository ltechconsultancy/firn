package android.hardware;
public class Sensor { public static final int TYPE_PRESSURE = 6, TYPE_SIGNIFICANT_MOTION = 17, TYPE_MOTION_DETECT = 30; public static int fifo = 100; public int getFifoReservedEventCount() { return fifo; } public int getFifoMaxEventCount() { return fifo; } }
