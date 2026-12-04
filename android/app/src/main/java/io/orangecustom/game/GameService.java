package io.orangecustom.game;

import android.app.*;
import android.content.*;
import android.os.*;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.*;
import java.util.zip.*;
import org.json.*;

/** A separate process owns one embedded Node instance; UI recreation never restarts it. */
public final class GameService extends Service {
    private volatile String state = "starting", error = "";
    private volatile boolean stopping, nativeRunning;
    private PowerManager.WakeLock wakeLock;
    private final IGameService.Stub binder = new IGameService.Stub() {
        public String getState() { return state; }
        public String getError() { return error; }
        public void stopGame() { requestStop(); }
        public void saveGame() { try { post("checkpoint"); } catch (Exception failure) { throw new IllegalStateException(failure); } }
        public void restoreGame(String stage) { try { BackupSupport.queue(GameService.this, new File(stage)); requestStop(); } catch (Exception failure) { throw new IllegalStateException(failure); } }
    };
    private static native int startNode(String root, String data, String cache);
    public IBinder onBind(Intent intent) { return binder; }
    public void onCreate() {
        super.onCreate();
        String channel = "game-host";
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(channel, "游戏服务", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, GameService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
        startForeground(1, new Notification.Builder(this, channel).setSmallIcon(io.orangecustom.game.R.drawable.ic_orange).setContentTitle("Orange Custom").setContentText("本机游戏服务运行中").setContentIntent(open).addAction(new Notification.Action.Builder(null, "保存并退出", stop).build()).setOngoing(true).build());
        wakeLock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, getPackageName() + ":host");
        wakeLock.acquire();
        new Thread(() -> {
            try {
                File root = deploy(); BackupSupport.apply(this); File data = new File(getNoBackupFilesDir(), "game-data");
                if (!data.isDirectory() && !data.mkdirs()) throw new IOException("无法创建数据目录");
                // Refuse unrelated listeners rather than opening another application's local page.
                try (java.net.ServerSocket probe = new java.net.ServerSocket()) { probe.setReuseAddress(true); probe.bind(new InetSocketAddress("127.0.0.1", 24566)); }
                System.loadLibrary("node"); System.loadLibrary("orange_runtime");
                new Thread(() -> waitForReady(), "orange-ready").start();
                nativeRunning = true;
                int code = startNode(root.getAbsolutePath(), data.getAbsolutePath(), getCacheDir().getAbsolutePath());
                nativeRunning = false;
                if (!stopping) { error = "游戏服务已结束（" + code + "），请重新启动应用"; state = "error"; }
                else { BackupSupport.apply(this); finishStop(); }
            } catch (Throwable failure) { nativeRunning = false; if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); error = failure.toString(); state = "error"; android.util.Log.e("OrangeGame", error, failure); }
        }, "orange-node").start();
    }
    public int onStartCommand(Intent intent, int flags, int id) {
        if (intent != null && "stop".equals(intent.getAction())) requestStop();
        return START_NOT_STICKY;
    }
    private static byte[] readBytes(InputStream input) throws IOException { ByteArrayOutputStream output = new ByteArrayOutputStream(); byte[] block = new byte[8192]; int count; while ((count = input.read(block)) != -1) output.write(block, 0, count); return output.toByteArray(); }
    private String expectedBuild;
    private File deploy() throws Exception {
        JSONObject info;
        try (InputStream stream = getAssets().open("game.json")) { info = new JSONObject(new String(readBytes(stream), java.nio.charset.StandardCharsets.UTF_8)); }
        expectedBuild = info.getString("build");
        File base = new File(getNoBackupFilesDir(), "runtime"), destination = new File(base, expectedBuild);
        if (new File(destination, ".complete").isFile()) return destination;
        base.mkdirs(); File archive = new File(getCacheDir(), "game.zip");
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = getAssets().open("game.zip"); OutputStream output = new FileOutputStream(archive)) {
            byte[] block = new byte[65536]; int size; while ((size = input.read(block)) != -1) { output.write(block, 0, size); digest.update(block, 0, size); }
        }
        StringBuilder hash = new StringBuilder(); for (byte b : digest.digest()) hash.append(String.format("%02x", b & 255));
        if (!hash.toString().equals(info.getString("sha256"))) throw new IOException("游戏资源校验失败");
        File stage = new File(base, expectedBuild + ".tmp"); stage.mkdirs();
        try (ZipInputStream zip = new ZipInputStream(new FileInputStream(archive))) {
            ZipEntry entry; byte[] buffer = new byte[65536];
            while ((entry = zip.getNextEntry()) != null) {
                File file = new File(stage, entry.getName());
                if (!file.getCanonicalPath().startsWith(stage.getCanonicalPath() + File.separator)) throw new IOException("资源路径无效");
                if (entry.isDirectory()) { file.mkdirs(); continue; }
                file.getParentFile().mkdirs();
                try (OutputStream out = new FileOutputStream(file)) { int size; while ((size = zip.read(buffer)) != -1) out.write(buffer, 0, size); }
            }
        }
        new File(stage, ".complete").createNewFile();
        if (!stage.renameTo(destination)) throw new IOException("无法切换游戏资源");
        archive.delete(); return destination;
    }
    private JSONObject config() throws Exception {
        HttpURLConnection request = (HttpURLConnection) new URL("http://127.0.0.1:24566/api/config").openConnection();
        request.setConnectTimeout(1000); request.setReadTimeout(1000);
        try (InputStream input = request.getInputStream()) { return new JSONObject(new String(readBytes(input), java.nio.charset.StandardCharsets.UTF_8)); }
        finally { request.disconnect(); }
    }
    private void waitForReady() {
        for (int i = 0; i < 120 && state.equals("starting") && !stopping; i++) {
            try { JSONObject info = config(); if (!expectedBuild.equals(info.getString("build")) || !"android".equals(info.optString("platform"))) throw new IOException("本机服务构建不匹配"); state = "ready"; return; }
            catch (Exception ignored) { try { Thread.sleep(250); } catch (InterruptedException stop) { return; } }
        }
        if (state.equals("starting")) { error = "启动超时，请查看应用日志后重启"; state = "error"; }
    }
    private void requestStop() {
        if (stopping) return; stopping = true; state = "stopping";
        if (!nativeRunning) { finishStop(); return; }
        new Thread(() -> {
            try {
                post("quit");
            } catch (Exception failure) { error = "保存退出失败：" + failure.getMessage(); state = "error"; stopping = false; }
        }, "orange-stop").start();
    }
    private void post(String path) throws Exception {
        String key = config().getString("hostKey"); HttpURLConnection request = (HttpURLConnection) new URL("http://127.0.0.1:24566/api/" + path).openConnection();
        request.setConnectTimeout(2000); request.setReadTimeout(5000); request.setRequestMethod("POST"); request.setRequestProperty("X-Forge-Key", key);
        try (InputStream ignored = request.getInputStream()) {} finally { request.disconnect(); }
    }
    private void finishStop() { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); android.os.Process.killProcess(android.os.Process.myPid()); }
    public void onDestroy() { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); super.onDestroy(); }
}
