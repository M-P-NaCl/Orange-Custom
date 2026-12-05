package io.orangecustom.game;

import android.content.Context;
import java.io.*;
import java.util.*;
import java.util.zip.*;
import org.json.*;

/** Explicit user backups only; these contain private game states and seat credentials. */
final class BackupSupport {
    private static final Set<String> FILES = new HashSet<>(Arrays.asList("library.json", "rooms.json", "host-key", "library.json.pre-nodes.bak"));
    // Older backups may contain retired cloud files; accept the archive and discard those entries.
    private static final Set<String> LEGACY_CLOUD_FILES = new HashSet<>(Arrays.asList("photon.json", "photon-identity", "photon-rooms.json"));
    static byte[] read(InputStream input) throws IOException { ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[16384]; int n; while ((n = input.read(buffer)) != -1) out.write(buffer, 0, n); return out.toByteArray(); }
    static File export(Context context, String browser, int protocol, String rules) throws Exception {
        File directory = new File(context.getCacheDir(), "exports"); directory.mkdirs(); File archive = File.createTempFile("backup-", ".tmp", directory);
        JSONObject manifest = new JSONObject().put("format", "orange-custom-backup").put("version", 1).put("protocol", protocol).put("rules", rules);
        try (ZipOutputStream zip = new ZipOutputStream(new FileOutputStream(archive))) {
            put(zip, "manifest.json", manifest.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            put(zip, "browser.json", browser.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            for (String name : FILES) { File source = new File(context.getNoBackupFilesDir(), "game-data/" + name); if (source.isFile()) { zip.putNextEntry(new ZipEntry(name)); try (InputStream input = new FileInputStream(source)) { byte[] buffer = new byte[65536]; int n; while ((n = input.read(buffer)) != -1) zip.write(buffer, 0, n); } zip.closeEntry(); } }
        }
        return archive;
    }
    private static void put(ZipOutputStream zip, String name, byte[] bytes) throws IOException { zip.putNextEntry(new ZipEntry(name)); zip.write(bytes); zip.closeEntry(); }
    static File prepare(Context context, File archive, int protocol, String rules) throws Exception {
        File stage = new File(context.getNoBackupFilesDir(), "restore-" + UUID.randomUUID()); stage.mkdirs();
        Set<String> seen = new HashSet<>(); long total = 0;
        try {
            try (ZipInputStream zip = new ZipInputStream(new FileInputStream(archive))) {
                ZipEntry entry;
                while ((entry = zip.getNextEntry()) != null) {
                    String name = entry.getName();
                    if (!FILES.contains(name) && !LEGACY_CLOUD_FILES.contains(name) && !name.equals("manifest.json") && !name.equals("browser.json")) throw new IOException("备份包含未知文件");
                    if (!seen.add(name)) throw new IOException("备份文件重复");
                    ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[65536]; int n;
                    while ((n = zip.read(buffer)) != -1) { total += n; if (total > 256L * 1024 * 1024) throw new IOException("备份解压后过大"); out.write(buffer, 0, n); }
                    byte[] bytes = out.toByteArray();
                    if (name.equals("manifest.json")) { JSONObject manifest = new JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8)); if (!"orange-custom-backup".equals(manifest.getString("format")) || manifest.getInt("version") != 1 || manifest.getInt("protocol") != protocol || !rules.equals(manifest.getString("rules"))) throw new IOException("备份版本或规则不兼容"); }
                    else if (name.equals("browser.json")) new JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
                    else if (LEGACY_CLOUD_FILES.contains(name)) {
                        if (name.equals("photon-rooms.json")) new JSONArray(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
                        else if (name.endsWith(".json")) new JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
                    } else {
                        if (name.endsWith(".json")) { String value = new String(bytes, java.nio.charset.StandardCharsets.UTF_8); new JSONObject(value); }
                        try (OutputStream output = new FileOutputStream(new File(stage, name))) { output.write(bytes); }
                    }
                }
            }
            if (!seen.containsAll(Arrays.asList("manifest.json", "browser.json", "host-key", "rooms.json"))) throw new IOException("备份缺少必要数据");
            new File(stage, ".ready").createNewFile(); return stage;
        } catch (Exception failure) { remove(stage); throw failure; }
    }
    static void queue(Context context, File stage) throws Exception {
        File parent = context.getNoBackupFilesDir();
        if (!stage.getCanonicalPath().startsWith(parent.getCanonicalPath() + "/restore-") || !new File(stage, ".ready").isFile()) throw new IOException("恢复目录无效");
        File old = new File(parent, "game-data-before-restore-" + UUID.randomUUID());
        JSONObject journal = new JSONObject().put("stage", stage.getName()).put("old", old.getName());
        File temporary = new File(parent, "restore-journal.tmp"); try (FileOutputStream output = new FileOutputStream(temporary)) { output.write(journal.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)); output.getFD().sync(); }
        if (!temporary.renameTo(new File(parent, "restore-journal.json"))) throw new IOException("无法登记恢复任务");
    }
    /** Called only after Node exits, or before it starts. Old data remains available for recovery. */
    static void apply(Context context) throws Exception {
        File parent = context.getNoBackupFilesDir(), journal = new File(parent, "restore-journal.json"); if (!journal.isFile()) return;
        JSONObject item; try (InputStream input = new FileInputStream(journal)) { item = new JSONObject(new String(read(input), java.nio.charset.StandardCharsets.UTF_8)); }
        String stageName = item.getString("stage"), oldName = item.getString("old");
        if (!stageName.matches("restore-[a-f0-9-]+") || !oldName.matches("game-data-before-restore-[a-f0-9-]+")) throw new IOException("恢复任务路径无效");
        File stage = new File(parent, stageName), old = new File(parent, oldName), data = new File(parent, "game-data");
        if (stage.isDirectory()) {
            if (data.exists() && !old.exists() && !data.renameTo(old)) throw new IOException("无法保留原存档");
            if (!data.exists() && !stage.renameTo(data)) { if (old.exists() && old.renameTo(data)) journal.delete(); throw new IOException("恢复失败，原数据已保留"); }
            if (data.exists() && stage.exists()) throw new IOException("恢复任务状态冲突，原数据已保留");
        } else if (!data.exists() && old.exists()) { if (!old.renameTo(data)) throw new IOException("无法恢复原存档"); }
        if (!data.isDirectory()) throw new IOException("恢复数据缺失");
        if (!journal.delete()) throw new IOException("无法完成恢复任务");
    }
    private static void remove(File file) { if (file.isDirectory()) { File[] children = file.listFiles(); if (children != null) for (File child : children) remove(child); } file.delete(); }
    static void discard(File stage) { remove(stage); }
}
