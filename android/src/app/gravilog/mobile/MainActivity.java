package app.gravilog.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Rect;
import android.graphics.drawable.ColorDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Bundle;
import android.view.ActionMode;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/app/index.html";
    private static final String MERMAID_PREVIEW = "https://" + HOST + "/app/src/canvas/mermaid/preview.html";
    private static final String CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; "
            + "worker-src 'self' blob:; frame-src " + MERMAID_PREVIEW + "; object-src 'none'; base-uri 'none'; form-action 'none'";
    private static final int OPEN = 1, SAVE = 2, FOLDER = 3;
    private FrameLayout root;
    private WebView web;
    private volatile int windowShortSideDp;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingExport;
    private DiaryFiles diaryFiles;
    private OneDriveBridge oneDrive;
    private AppUpdates updates;
    private ConnectivityManager connectivity;
    // WebView's online event can miss a switch between two connected routes
    // (Wi-Fi, mobile or VPN). The WebView coalesces concurrent checks.
    private final ConnectivityManager.NetworkCallback networkChanges = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network network) {
            runOnUiThread(() -> {
                if (!isDestroyed() && !isFinishing()) {
                    web.evaluateJavascript("window.gravilogNetworkChanged?.()", null);
                }
            });
        }
    };

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setDecorFitsSystemWindows(false);
        // The root draws behind the system bars, including three-button navigation.
        getWindow().setNavigationBarContrastEnforced(false);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarDividerColor(Color.TRANSPARENT);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, ime.bottom));
            return WindowInsets.CONSUMED;
        });
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        refreshWindowSize();
        root.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) ->
                refreshWindowSize());
        setDark(isSystemDark());
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        diaryFiles = new DiaryFiles(this);
        oneDrive = new OneDriveBridge(this, new OneDriveBridge.Ui() {
            @Override
            public void openBrowser(Uri uri) {
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (ActivityNotFoundException error) {
                        deliver("signin", "{\"error\":\"没有可用于微软登录的浏览器。\"}");
                    }
                });
            }

            @Override
            public void deliver(String request, String response) {
                runOnUiThread(() -> {
                    if (!isDestroyed()) web.evaluateJavascript("window.gravilogOneDriveResult && gravilogOneDriveResult("
                            + JSONObject.quote(request) + "," + JSONObject.quote(response) + ")", null);
                });
            }
        });
        updates = new AppUpdates(this, web);
        web.addJavascriptInterface(updates, "GravilogUpdates");
        web.addJavascriptInterface(diaryFiles, "GravilogDiary");
        web.addJavascriptInterface(new DeviceUi(), "GravilogDevice");
        web.addJavascriptInterface(oneDrive, "GravilogOneDrive");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost()) || uri.getPort() != -1
                        || path == null || !path.startsWith("/app/") || path.contains("..") || path.contains("\\")) {
                    return unavailable();
                }
                try {
                    String mime = URLConnection.guessContentTypeFromName(path);
                    if (path.endsWith(".js")) mime = "text/javascript";
                    if (path.endsWith(".woff2")) mime = "font/woff2";
                    if (path.endsWith(".webp")) mime = "image/webp";
                    if (path.endsWith(".svg")) mime = "image/svg+xml";
                    // Only the sandboxed preview needs WebAssembly for the bundled D2 worker.
                    String policy = MERMAID_PREVIEW.equals(uri.toString())
                            ? CSP.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
                            : CSP;
                    return new WebResourceResponse(mime == null ? "application/octet-stream" : mime, "UTF-8",
                            200, "OK", Map.of("Content-Security-Policy", policy, "X-Content-Type-Options", "nosniff"),
                            getAssets().open("web/" + path.substring("/app/".length())));
                } catch (IOException error) {
                    return unavailable();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame() && MERMAID_PREVIEW.equals(url.toString())) return false;
                if (request.isForMainFrame() && request.hasGesture() && !HOST.equals(url.getHost())
                        && ("https".equals(url.getScheme()) || "http".equals(url.getScheme()))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (ActivityNotFoundException ignored) {
                        showMessage("没有可打开链接的应用");
                    }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                String accept = String.join(",", params.getAcceptTypes());
                boolean image = accept.contains("image");
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*");
                if (accept.contains("epub")) {
                    // Some document providers classify EPUB as an ordinary ZIP or binary file.
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "application/epub+zip", "application/zip", "application/octet-stream"
                    });
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                }
                try {
                    startActivityForResult(intent, OPEN);
                } catch (ActivityNotFoundException error) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        try {
            ConnectivityManager manager = getSystemService(ConnectivityManager.class);
            manager.registerDefaultNetworkCallback(networkChanges);
            connectivity = manager;
        } catch (RuntimeException unavailable) {
            // The normal foreground checks still work when monitoring is unavailable.
        }
        web.loadUrl(HOME);
        oneDrive.callback(getIntent().getData());
    }

    @Override
    public void onActionModeStarted(ActionMode mode) {
        super.onActionModeStarted(mode);
        if (web == null || !web.hasFocus() || mode.getType() != ActionMode.TYPE_FLOATING) return;
        String canFold = "document.activeElement === editorHost() && editorHost().isContentEditable && !!getDocSelectionRange()";
        web.evaluateJavascript(canFold, enabled -> {
            if (!"true".equals(enabled) || isDestroyed()) return;
            mode.getMenu().add("折叠段落").setOnMenuItemClickListener(item -> {
                web.evaluateJavascript("if (" + canFold + ") toggleFoldSelection()", result -> mode.finish());
                return true;
            });
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        oneDrive.callback(intent.getData());
    }

    @Override
    protected void onDestroy() {
        if (connectivity != null) connectivity.unregisterNetworkCallback(networkChanges);
        if (updates != null) updates.close();
        if (oneDrive != null) oneDrive.close();
        super.onDestroy();
    }

    private static WebResourceResponse unavailable() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", Map.of(),
                new ByteArrayInputStream(new byte[0]));
    }

    private boolean isSystemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    // Read on the UI thread. The JS interface runs on a bridge thread, and
    // screen.width in a surviving WebView can still describe the other display.
    private void refreshWindowSize() {
        if (isDestroyed()) return;
        Rect bounds = getWindowManager().getCurrentWindowMetrics().getBounds();
        float density = getResources().getDisplayMetrics().density;
        int shortSide = Math.round(Math.min(bounds.width(), bounds.height()) / density);
        if (shortSide <= 0 || windowShortSideDp == shortSide) return;
        windowShortSideDp = shortSide;
        web.evaluateJavascript("window.dispatchEvent(new Event('gravilog-window-changed'))", null);
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (web != null) web.post(this::refreshWindowSize);
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('gravilog-system-appearance'))", null);
    }

    private void setDark(boolean dark) {
        int paper = dark ? 0xff191918 : 0xfffdfcf8;
        getWindow().setBackgroundDrawable(new ColorDrawable(paper));
        root.setBackgroundColor(paper);
        web.setBackgroundColor(paper);
        WindowInsetsController controller = getWindow().getInsetsController();
        if (controller != null) {
            int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            controller.setSystemBarsAppearance(dark ? 0 : mask, mask);
        }
    }

    private void showMessage(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    public final class DeviceUi {
        @JavascriptInterface
        public int windowShortSideDp() {
            return windowShortSideDp;
        }

        @JavascriptInterface
        public boolean isFoldable() {
            // Also recognize Galaxy Z Fold models when the hinge sensor is not exposed.
            return getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_SENSOR_HINGE_ANGLE)
                    || android.os.Build.MODEL.startsWith("SM-F9");
        }

        @JavascriptInterface
        public void selectFolder() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                try {
                    startActivityForResult(intent, FOLDER);
                } catch (ActivityNotFoundException error) {
                    notifyFolder("{\"error\":\"无法打开系统目录选择器\"}");
                }
            });
        }

        @JavascriptInterface
        public boolean systemDark() {
            return isSystemDark();
        }

        @JavascriptInterface
        public void setDarkMode(boolean dark) {
            runOnUiThread(() -> setDark(dark));
        }

        @JavascriptInterface
        public void hideKeyboard() {
            runOnUiThread(() -> {
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) controller.hide(WindowInsets.Type.ime());
            });
        }

        @JavascriptInterface
        public void exportBackup(String name, String json) {
            if (!name.matches("diary_[0-9-]+\\.json")) return;
            byte[] data = json.getBytes(StandardCharsets.UTF_8);
            runOnUiThread(() -> {
                if (pendingExport != null) return;
                if (data.length > DiaryFiles.LIMIT) {
                    showMessage("备份太大，无法导出");
                    return;
                }
                pendingExport = data;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(intent, SAVE);
                } catch (ActivityNotFoundException error) {
                    pendingExport = null;
                    showMessage("无法打开系统文件选择器");
                }
            });
        }
    }

    private void notifyFolder(String result) {
        web.evaluateJavascript("window.gravilogFolderSelected && gravilogFolderSelected(" + JSONObject.quote(result) + ")", null);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (updates.permissionResult(request)) return;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == FOLDER) {
            if (uri == null) notifyFolder("null");
            else new Thread(() -> {
                String selection = diaryFiles.select(uri, data.getFlags());
                runOnUiThread(() -> notifyFolder(selection));
            }).start();
        } else if (request == OPEN && fileCallback != null) {
            ValueCallback<Uri[]> callback = fileCallback;
            fileCallback = null;
            android.content.ClipData items = result == RESULT_OK && data != null ? data.getClipData() : null;
            if (items != null && items.getItemCount() > 0) {
                Uri[] files = new Uri[items.getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = items.getItemAt(i).getUri();
                callback.onReceiveValue(files);
            } else {
                callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
            }
        } else if (request == SAVE) {
            byte[] bytes = pendingExport;
            pendingExport = null;
            if (uri == null || bytes == null) return;
            new Thread(() -> {
                String message;
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                    if (out == null) throw new IOException("Cannot open export file");
                    out.write(bytes);
                    message = "已导出备份";
                } catch (IOException | SecurityException error) {
                    message = "备份导出失败";
                }
                String resultMessage = message;
                runOnUiThread(() -> showMessage(resultMessage));
            }).start();
        }
    }

    @Override
    protected void onPause() {
        if (web != null) web.evaluateJavascript("window.flushEditorDraft && flushEditorDraft()", null);
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.post(this::refreshWindowSize);
        if (updates != null) updates.resumed();
        if (web != null) web.evaluateJavascript("window.gravilogCheckFolder && gravilogCheckFolder(false)", null);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.gravilogBack && gravilogBack()", closed -> {
            if (!"true".equals(closed)) moveTaskToBack(true);
        });
    }
}
