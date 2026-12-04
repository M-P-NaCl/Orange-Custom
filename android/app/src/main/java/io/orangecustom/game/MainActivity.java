package io.orangecustom.game;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.*;
import androidx.core.content.FileProvider;
import java.io.*;
import java.util.*;
import org.json.*;

public final class MainActivity extends Activity {
    private WebView web;
    private TextView status;
    private IGameService service;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean bound, loaded, leaving, restarting;
    private final Map<String, File> restores = new HashMap<>();
    private ValueCallback<Uri[]> fileChoice;
    private View fullScreen;
    private WebChromeClient.CustomViewCallback fullScreenCallback;
    private final Map<String, Export> exports = new HashMap<>();
    private Export pendingExport;
    private JavaScriptReplyProxy pendingReply;
    private String pendingId;
    private boolean exportBusy;
    private static final Set<String> ORIGINS = Collections.singleton("http://127.0.0.1:24566");
    private final ServiceConnection connection = new ServiceConnection() {
        public void onServiceConnected(ComponentName name, IBinder binder) { service = IGameService.Stub.asInterface(binder); poll(); }
        public void onServiceDisconnected(ComponentName name) { service = null; if (restarting) { restarting = false; handler.removeCallbacksAndMessages(null); loaded = false; if (web != null) { web.destroy(); web = null; } status.setText("正在恢复备份并重启游戏…"); setContentView(status); } else if (leaving) finish(); else showError("游戏服务已停止，请重新打开应用"); }
    };
    public void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 10);
        status = new TextView(this); status.setText("Orange Custom\n正在启动本机游戏服务…"); status.setPadding(32, 64, 32, 32); setContentView(status);
        android.content.pm.PackageInfo provider = WebView.getCurrentWebViewPackage();
        try { if (provider == null || Integer.parseInt(provider.versionName.split("\\.")[0]) < 120) { status.setText("请先将 Android System WebView / Chrome 更新到 120 或更高版本，再启动游戏"); return; } }
        catch (Exception failure) { status.setText("无法确认网页组件版本，请更新 Android System WebView / Chrome"); return; }
        Intent start = new Intent(this, GameService.class); startForegroundService(start); bound = bindService(start, connection, BIND_AUTO_CREATE);
    }
    private void poll() {
        if (isFinishing() || service == null) return;
        try {
            String state = service.getState();
            if ("error".equals(state)) { showError(service.getError()); return; }
            if ("ready".equals(state) && !loaded) openGame();
        } catch (Exception failure) { showError(failure.toString()); return; }
        handler.postDelayed(this::poll, 500);
    }
    private void showError(String text) { if (web != null) web.setVisibility(View.GONE); status.setText("Orange Custom\n" + text); setContentView(status); }
    private void openGame() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) { showError("请先更新 Android System WebView / Chrome，再启动游戏"); return; }
        loaded = true; web = new WebView(this);
        if (io.orangecustom.game.BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        WebSettings settings = web.getSettings(); settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(true); settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if ("http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getHost()) && uri.getPort() == 24566) return false;
                if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) { try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (ActivityNotFoundException ignored) {} }
                return true;
            }
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError failure) { if (request.isForMainFrame()) Toast.makeText(MainActivity.this, failure.getDescription(), Toast.LENGTH_LONG).show(); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm()).setOnCancelListener(dialog -> result.cancel()).show(); return true;
            }
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm()).setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()).show(); return true;
            }
            public boolean onJsPrompt(WebView view, String url, String message, String initial, JsPromptResult result) {
                EditText input = new EditText(MainActivity.this); input.setText(initial);
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setView(input).setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm(input.getText().toString())).setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()).show(); return true;
            }
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChoice != null) fileChoice.onReceiveValue(null); fileChoice = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(pick, 20); } catch (ActivityNotFoundException failure) { fileChoice.onReceiveValue(null); fileChoice = null; }
                return true;
            }
            public void onShowCustomView(View view, CustomViewCallback callback) { fullScreen = view; fullScreenCallback = callback; setContentView(view); }
            public void onHideCustomView() { if (fullScreen == null) return; fullScreen = null; setContentView(web); fullScreenCallback.onCustomViewHidden(); fullScreenCallback = null; }
        });
        WebViewCompat.addWebMessageListener(web, "OrangeNative", ORIGINS, (view, message, source, mainFrame, reply) -> {
            if (!mainFrame || !"http://127.0.0.1:24566".equals(source.toString())) return;
            String id = "";
            try { JSONObject input = new JSONObject(message.getData()); id = input.getString("id"); handleNative(id, input.getString("op"), input.optJSONObject("args"), reply); }
            catch (Exception failure) { respond(reply, id, null, failure.getMessage()); }
        });
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) { android.graphics.Insets value = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()); view.setPadding(value.left, value.top, value.right, value.bottom); }
            else view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(web); web.loadUrl("http://127.0.0.1:24566/");
    }
    private static final class Export {
        File file; String name, mime; long expected, written; FileOutputStream stream;
    }
    private void handleNative(String id, String op, JSONObject args, JavaScriptReplyProxy reply) throws Exception {
        if ("clipboard".equals(op)) { getSystemService(android.content.ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Orange Custom", args.getString("text"))); respond(reply, id, true, null); return; }
        if ("begin".equals(op)) {
            if (exports.size() >= 3 || exportBusy || pendingExport != null) throw new IOException("请先完成当前文件保存");
            long size = args.getLong("size"); if (size < 0 || size > 256L * 1024 * 1024) throw new IOException("导出文件过大");
            Export file = new Export(); File directory = new File(getCacheDir(), "exports"); directory.mkdirs();
            file.file = File.createTempFile("export-", ".tmp", directory); file.name = new File(args.getString("name").replace('\\', '/')).getName(); file.mime = args.getString("mime").split(";")[0]; file.expected = size; file.stream = new FileOutputStream(file.file);
            String token = UUID.randomUUID().toString(); exports.put(token, file); respond(reply, id, token, null); return;
        }
        if ("restore".equals(op)) {
            File stage = restores.remove(args.getString("token")); if (stage == null || service == null) throw new IOException("恢复任务已失效");
            restarting = true; try { service.restoreGame(stage.getAbsolutePath()); respond(reply, id, true, null); } catch (Exception failure) { restarting = false; throw failure; } return;
        }
        String token = args.getString("token"); Export file = exports.get(token); if (file == null) throw new IOException("导出已失效，请重试");
        if ("abort".equals(op)) { exports.remove(token); file.stream.close(); file.file.delete(); respond(reply, id, true, null); return; }
        if ("chunk".equals(op)) {
            String encoded = args.getString("data"); if (encoded.length() > 65536) throw new IOException("导出块过大");
            byte[] bytes = android.util.Base64.decode(encoded, android.util.Base64.DEFAULT);
            if (file.written + bytes.length > file.expected) throw new IOException("文件长度不匹配");
            file.stream.write(bytes); file.written += bytes.length; respond(reply, id, true, null); return;
        }
        if ("backup".equals(op) || "stage-restore".equals(op)) {
            if ("backup".equals(op) && exportBusy) throw new IOException("请先完成当前文件保存");
            file.stream.close(); if (file.written != file.expected) throw new IOException("文件未传输完整"); exports.remove(token);
            int protocol = args.getInt("protocol"); String rules = args.getString("rules");
            if ("backup".equals(op)) exportBusy = true;
            new Thread(() -> {
                try {
                    if ("backup".equals(op)) {
                        if (service == null) throw new IOException("游戏服务不可用"); service.saveGame(); String browser; try (InputStream input = new FileInputStream(file.file)) { browser = new String(BackupSupport.read(input), java.nio.charset.StandardCharsets.UTF_8); }
                        File zip = BackupSupport.export(this, browser, protocol, rules); Export backup = new Export(); backup.file = zip; backup.name = "OrangeCustom-backup-" + System.currentTimeMillis() + ".ojbackup"; backup.mime = "application/zip";
                        runOnUiThread(() -> { if (isFinishing() || isDestroyed()) { zip.delete(); return; } showExport(backup, id, reply); });
                    } else {
                        File stage = BackupSupport.prepare(this, file.file, protocol, rules); String key = UUID.randomUUID().toString();
                        runOnUiThread(() -> { if (isFinishing() || isDestroyed()) { BackupSupport.discard(stage); return; } restores.put(key, stage); respond(reply, id, key, null); });
                    }
                } catch (Exception failure) { runOnUiThread(() -> { if ("backup".equals(op)) exportBusy = false; respond(reply, id, null, failure.getMessage()); }); } finally { file.file.delete(); }
            }, "orange-backup").start(); return;
        }
        if (!"finish".equals(op)) throw new IOException("不支持的应用操作");
        if (exportBusy) throw new IOException("请先完成当前文件保存");
        file.stream.close(); if (file.written != file.expected) throw new IOException("文件未传输完整");
        exports.remove(token); showExport(file, id, reply);
    }
    private void showExport(Export file, String id, JavaScriptReplyProxy reply) {
        exportBusy = true;
        pendingExport = file; pendingReply = reply; pendingId = id;
        new AlertDialog.Builder(this).setTitle(file.name).setItems(new String[]{"保存文件", "分享文件"}, (dialog, choice) -> {
            try {
                if (choice == 0) {
                    // JSON/ZIP MIME types make DocumentsUI append .json/.zip to our portable formats.
                    String documentMime = file.name.endsWith(".ojgraph") ? "application/vnd.orange-custom.graph" : file.name.endsWith(".ojpack") ? "application/vnd.orange-custom.pack" : file.name.endsWith(".ojbackup") ? "application/vnd.orange-custom.backup" : file.mime;
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(documentMime).putExtra(Intent.EXTRA_TITLE, file.name), 21);
                }
                else {
                    File named = new File(file.file.getParentFile(), UUID.randomUUID() + "/" + file.name); named.getParentFile().mkdirs(); if (!file.file.renameTo(named)) throw new IOException("无法准备分享文件"); file.file = named;
                    Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".exports", named);
                    Intent share = new Intent(Intent.ACTION_SEND).setType(file.mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); share.setClipData(ClipData.newUri(getContentResolver(), file.name, uri)); startActivity(Intent.createChooser(share, "分享文件")); finishExport(true, null, false);
                }
            } catch (Exception failure) { finishExport(false, failure.getMessage(), true); }
        }).setOnCancelListener(dialog -> finishExport(false, null, true)).show();
    }
    private static void respond(JavaScriptReplyProxy reply, String id, Object value, String error) {
        try { JSONObject result = new JSONObject().put("id", id).put("value", value == null ? JSONObject.NULL : value); if (error != null) result.put("error", error); reply.postMessage(result.toString()); } catch (Exception ignored) {}
    }
    private void finishExport(boolean saved, String error, boolean remove) {
        if (pendingReply != null) respond(pendingReply, pendingId, saved, error);
        if (remove && pendingExport != null) pendingExport.file.delete(); pendingExport = null; pendingReply = null; pendingId = null; exportBusy = false;
    }
    protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        if (request == 20 && fileChoice != null) {
            List<Uri> values = new ArrayList<>();
            if (result == RESULT_OK && intent != null) { if (intent.getClipData() != null) for (int i = 0; i < intent.getClipData().getItemCount(); i++) values.add(intent.getClipData().getItemAt(i).getUri()); else if (intent.getData() != null) values.add(intent.getData()); }
            fileChoice.onReceiveValue(values.isEmpty() ? null : values.toArray(new Uri[0])); fileChoice = null;
        }
        if (request == 21 && pendingExport != null) {
            if (result != RESULT_OK || intent == null || intent.getData() == null) { finishExport(false, null, true); return; }
            Export file = pendingExport; Uri uri = intent.getData();
            new Thread(() -> {
                String failure = null;
                try (InputStream input = new FileInputStream(file.file); OutputStream output = getContentResolver().openOutputStream(uri, "wt")) { if (output == null) throw new IOException("无法写入目标文件"); byte[] bytes = new byte[65536]; int size; while ((size = input.read(bytes)) != -1) output.write(bytes, 0, size); }
                catch (Exception error) { failure = error.getMessage(); }
                String error = failure; runOnUiThread(() -> finishExport(error == null, error, true));
            }, "orange-export").start();
        }
    }
    public void onBackPressed() {
        if (fullScreen != null) { web.getWebChromeClient().onHideCustomView(); return; }
        if (web == null) { confirmExit(); return; }
        web.evaluateJavascript("(()=>{const d=document.querySelector('dialog[open]');if(d){if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();return true;}const e=document.activeElement;e?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));if(document.querySelector('.graph-add-menu'))return true;return false;})()", handled -> { if (!"true".equals(handled)) confirmExit(); });
    }
    private void confirmExit() {
        new AlertDialog.Builder(this).setTitle("退出游戏").setMessage("可以保存并退出，或让游戏服务继续在后台运行。").setPositiveButton("保存并退出", (dialog, which) -> { leaving = true; try { if (service != null) service.stopGame(); if (bound) { unbindService(connection); bound = false; } finish(); } catch (Exception failure) { showError(failure.getMessage()); } }).setNegativeButton("后台运行", (dialog, which) -> moveTaskToBack(true)).setNeutralButton("取消", null).show();
    }
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null); if (bound) unbindService(connection);
        if (fileChoice != null) fileChoice.onReceiveValue(null);
        for (Export file : exports.values()) { try { file.stream.close(); } catch (IOException ignored) {} file.file.delete(); }
        for (File stage : restores.values()) BackupSupport.discard(stage);
        finishExport(false, "页面已关闭", true); if (web != null) web.destroy(); super.onDestroy();
    }
}
