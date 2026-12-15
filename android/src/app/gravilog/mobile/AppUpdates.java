package app.gravilog.mobile;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class AppUpdates extends PackageInstaller.SessionCallback {
    private static final int PERMISSION = 41;
    private final Activity activity;
    private final WebView web;
    private final PackageManager packages;
    private final PackageInfo current;
    private final PackageInstaller installer;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final String action = "app.gravilog.mobile.UPDATE." + UUID.randomUUID();
    private AndroidRelease release;
    private File apk;
    private volatile boolean closed;
    private volatile int sessionId = -1;
    private boolean busy, awaitingPermission, confirming;

    AppUpdates(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        packages = activity.getPackageManager();
        installer = packages.getPackageInstaller();
        try {
            current = packages.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
        IntentFilter filter = new IntentFilter(action);
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(result, filter, Context.RECEIVER_NOT_EXPORTED);
        else activity.registerReceiver(result, filter);
        installer.registerSessionCallback(this);
        worker.execute(() -> {
            File[] stale = activity.getCacheDir().listFiles((dir, name) ->
                    name.startsWith("gravilog-update-") && name.endsWith(".apk"));
            if (stale != null) for (File file : stale) file.delete();
        });
    }

    private void emit(String phase, long value) {
        activity.runOnUiThread(() -> {
            if (closed) return;
            String version = release == null ? "" : release.version;
            web.evaluateJavascript("window.gravilogUpdateEvent?.(" + JSONObject.quote(phase) + ","
                    + value + "," + JSONObject.quote(version) + ")", null);
        });
    }

    private void fail(String reason) {
        activity.runOnUiThread(() -> {
            busy = confirming = awaitingPermission = false;
            sessionId = -1;
            discard();
            emit(reason, 0);
        });
    }

    private void discard() {
        if (apk != null) apk.delete();
        apk = null;
    }

    @JavascriptInterface public String version() { return current.versionName; }

    @JavascriptInterface public void check() {
        activity.runOnUiThread(() -> {
            if (busy || closed) return;
            busy = true;
            discard();
            release = null;
            worker.execute(() -> {
                try {
                    AndroidRelease found = AndroidRelease.check(current.getLongVersionCode());
                    activity.runOnUiThread(() -> {
                        release = found;
                        busy = false;
                        emit(found == null ? "latest" : "available", found == null ? 0 : found.size);
                    });
                } catch (Exception e) { fail("checkFailed"); }
            });
        });
    }

    @JavascriptInterface public void download() {
        activity.runOnUiThread(() -> {
            if (busy || closed) return;
            if (release == null) { fail("checkFailed"); return; }
            busy = true;
            if (packages.canRequestPackageInstalls()) {
                startDownload();
                return;
            }
            awaitingPermission = true;
            emit("permission", 0);
            try {
                activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + current.packageName)), PERMISSION);
            } catch (RuntimeException e) { fail("denied"); }
        });
    }

    boolean permissionResult(int request) {
        if (request != PERMISSION || !awaitingPermission) return false;
        awaitingPermission = false;
        if (packages.canRequestPackageInstalls()) startDownload();
        else fail("denied");
        return true;
    }

    private void startDownload() {
        emit("downloading", 0);
        worker.execute(() -> {
            File file = null;
            try {
                file = File.createTempFile("gravilog-update-", ".apk", activity.getCacheDir());
                release.download(file, bytes -> emit("downloading", bytes));
                emit("verifying", 0);
                PackageInfo candidate = packages.getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
                if (candidate == null || !current.packageName.equals(candidate.packageName)
                        || !release.version.equals(candidate.versionName) || release.code != candidate.getLongVersionCode()
                        || release.code <= current.getLongVersionCode() || candidate.signingInfo == null
                        || !Arrays.equals(current.signingInfo.getApkContentsSigners(), candidate.signingInfo.getApkContentsSigners()))
                    throw new SecurityException();
                File verified = file;
                activity.runOnUiThread(() -> {
                    if (closed) { verified.delete(); return; }
                    apk = verified;
                    busy = false;
                    emit("ready", 0);
                });
            } catch (Exception e) {
                if (file != null) file.delete();
                fail(e instanceof SecurityException ? "invalid" : "downloadFailed");
            }
        });
    }

    @JavascriptInterface public void install() {
        activity.runOnUiThread(() -> {
            if (busy || closed) return;
            if (apk == null || !activity.hasWindowFocus()) { fail("installFailed"); return; }
            busy = true;
            File file = apk;
            worker.execute(() -> commit(file));
        });
    }

    private void commit(File file) {
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(current.packageName);
        params.setSize(release.size);
        if (Build.VERSION.SDK_INT >= 31)
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        try {
            sessionId = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(sessionId)) {
                try (FileInputStream in = new FileInputStream(file);
                        OutputStream out = session.openWrite("base.apk", 0, release.size)) {
                    byte[] buffer = new byte[65536];
                    long written = 0;
                    for (int n; (n = in.read(buffer)) != -1;) {
                        out.write(buffer, 0, n);
                        written += n;
                        session.setStagingProgress((float) written / release.size);
                    }
                    session.fsync(out);
                    if (closed || written != release.size) throw new IllegalStateException();
                }
                Intent intent = new Intent(action).setPackage(current.packageName);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
                PendingIntent callback = PendingIntent.getBroadcast(activity, sessionId, intent, flags);
                session.commit(callback.getIntentSender());
            }
        } catch (Exception e) {
            if (sessionId >= 0) {
                try { installer.abandonSession(sessionId); } catch (RuntimeException ignored) {}
            }
            fail("installFailed");
        } finally {
            file.delete();
        }
    }

    private final BroadcastReceiver result = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (sessionId < 0 || intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != sessionId) return;
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent prompt = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                confirming = true;
                emit("confirm", 0);
                try { activity.startActivity(prompt); }
                catch (RuntimeException e) {
                    try { installer.abandonSession(sessionId); } catch (RuntimeException ignored) {}
                    fail("installFailed");
                }
            } else if (status == PackageInstaller.STATUS_SUCCESS) {
                sessionId = -1;
                emit("installed", 100);
            } else {
                fail(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : "installFailed");
            }
        }
    };

    void resumed() {
        if (!confirming || sessionId < 0) return;
        confirming = false;
        PackageInstaller.SessionInfo info = installer.getSessionInfo(sessionId);
        if (info != null) onProgressChanged(sessionId, info.getProgress());
    }

    @Override public void onProgressChanged(int id, float progress) {
        if (id == sessionId && !confirming) emit("installing", Math.min(99, (int) (100 * progress)));
    }
    @Override public void onFinished(int id, boolean success) {
        if (id == sessionId && !success) web.postDelayed(() -> {
            if (id == sessionId) fail("installFailed");
        }, 1000);
    }
    @Override public void onCreated(int id) {}
    @Override public void onBadgingChanged(int id) {}
    @Override public void onActiveChanged(int id, boolean active) {}

    void close() {
        closed = true;
        installer.unregisterSessionCallback(this);
        activity.unregisterReceiver(result);
        worker.shutdownNow();
        discard();
    }
}
