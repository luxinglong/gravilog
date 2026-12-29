package app.gravilog.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

final class OneDriveBridge {
    interface Ui {
        void openBrowser(Uri uri);
        void deliver(String request, String response);
    }

    private static final String RESOURCE = "resources/[A-Za-z0-9_-]+/(preview\\.png|scene\\.excalidraw\\.json)";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final SharedPreferences settings;
    private final OneDriveAuth auth;
    private final Ui ui;
    private final Map<String, OneDriveGraph.WriteMode> verifiedFolders = new HashMap<>();
    private String lastToken;
    private String driveId;
    private JSONObject candidate;
    // Reuse the metadata from a poll only for the immediately following diary
    // read. The post-download version check still guards against concurrent edits.
    private JSONObject checkedDiary;
    private String checkedFolder;
    private long checkedAt;
    private static final int READ_CHUNK = 384 * 1024;
    private String transferId;
    private byte[] transferBytes;

    // Keep a large download out of the JSON -> evaluateJavascript string.
    // Reads are sequential. A superseded transfer fails rather than mixing files.
    private synchronized JSONObject transfer(byte[] bytes, String revision) throws Exception {
        transferId = UUID.randomUUID().toString();
        transferBytes = bytes;
        return new JSONObject().put("transfer", transferId).put("length", bytes.length).put("revision", revision);
    }

    @JavascriptInterface
    public synchronized String readChunk(String id, int offset) {
        if (transferBytes == null || !transferId.equals(id) || offset < 0 || offset >= transferBytes.length) return "";
        int count = Math.min(READ_CHUNK, transferBytes.length - offset);
        String encoded = Base64.encodeToString(transferBytes, offset, count, Base64.NO_WRAP);
        if (offset + count == transferBytes.length) transferBytes = null;
        return encoded;
    }

    OneDriveBridge(Context context, Ui ui) {
        settings = context.getSharedPreferences("diary-onedrive", Context.MODE_PRIVATE);
        auth = new OneDriveAuth(context, settings);
        this.ui = ui;
    }

    @JavascriptInterface
    public boolean configured() { return auth.configured(); }

    @JavascriptInterface
    public void request(String request, String operation, String args) {
        if (!request.matches("[0-9]{1,10}") || worker.isShutdown()) return;
        worker.execute(() -> {
            try {
                JSONObject result = run(operation, new JSONObject(args));
                ui.deliver(request, result == null ? "null" : result.toString());
            } catch (Exception error) {
                ui.deliver(request, error(error));
            }
        });
    }

    void callback(Uri uri) {
        if (!OneDriveAuth.isCallback(uri)) return;
        worker.execute(() -> {
            try {
                JSONObject saved = savedFolder();
                if (auth.finish(uri, saved == null ? null : saved.getString("drive"))) {
                    ui.deliver("signin", "{}");
                }
            } catch (Exception error) {
                ui.deliver("signin", error(error));
            }
        });
    }

    void close() { worker.shutdown(); }

    private JSONObject run(String operation, JSONObject args) throws Exception {
        if (!"read".equals(operation)) checkedDiary = null;
        switch (operation) {
            case "restore":
                return savedFolder();
            case "authorize":
                ui.openBrowser(auth.begin(args.optString("clientId", "")));
                return null;
            case "unlink":
                auth.disconnect();
                clearCandidate();
                return null;
            case "suspend":
                if (!settings.edit().remove("folder").commit()) throw new OneDriveHttp.Problem("无法切换同步目录。");
                clearCandidate();
                return null;
            case "browse":
                OneDriveGraph drive = graph();
                return drive.browse(args.optString("id", ""), args.optBoolean("documents")).put("drive", driveId);
            case "select":
                return select(args);
            case "remember":
                return remember(args.getString("id"));
            case "revision":
            case "read":
            case "write":
                return fileOperation(operation, args);
            default:
                throw new OneDriveHttp.Problem("无法完成 OneDrive 操作。");
        }
    }

    private JSONObject select(JSONObject args) throws Exception {
        OneDriveGraph graph = graph();
        String path = args.getString("path").trim();
        String folderId = args.optString("id", "");
        if (!folderId.isEmpty() && !driveId.equals(args.getString("drive"))) {
            throw new OneDriveHttp.Problem("当前账号已变更，请重新选择 OneDrive 文件夹。");
        }
        JSONObject folder = graph.select(path, folderId);
        String id = folder.getString("id");
        String key = DiaryFiles.revision((driveId + "\n" + id).getBytes(StandardCharsets.UTF_8));
        candidate = new JSONObject().put("id", "onedrive-" + key)
                .put("name", "OneDrive / " + (path.trim().equals("/") ? "" : path.trim()))
                .put("folder", id).put("drive", driveId);
        return candidate;
    }

    private JSONObject remember(String id) throws Exception {
        JSONObject folder = folder(id);
        if (!settings.edit().putString("folder", folder.toString()).commit()) {
            throw new OneDriveHttp.Problem("无法记住 OneDrive 同步目录。");
        }
        candidate = null;
        return null;
    }

    private JSONObject fileOperation(String operation, JSONObject args) throws Exception {
        String id = args.getString("id");
        JSONObject selected = folder(id);
        OneDriveGraph graph = graph();
        if (!driveId.equals(selected.getString("drive"))) {
            throw new OneDriveHttp.Problem("请使用此前连接此日记目录的个人 OneDrive 帐户。");
        }
        String folder = selected.getString("folder");
        if ("revision".equals(operation)) {
            JSONObject file = graph.diary(folder);
            checkedDiary = file;
            checkedFolder = id;
            checkedAt = android.os.SystemClock.elapsedRealtime();
            return new JSONObject().put("revision", file == null ? "" : OneDriveGraph.revision(file));
        }
        String path = args.getString("path");
        boolean diary = "diary.json".equals(path);
        if (!diary && !path.matches(RESOURCE)) throw new OneDriveHttp.Problem("OneDrive 文件路径无效。");
        if ("read".equals(operation)) {
            JSONObject recent = checkedDiary;
            checkedDiary = null;
            JSONObject file = diary && recent != null && id.equals(checkedFolder)
                    && android.os.SystemClock.elapsedRealtime() - checkedAt < 3000
                    ? recent : graph.read(folder, path);
            if (file == null) return new JSONObject().put("data", JSONObject.NULL).put("revision", "");
            byte[] data = graph.download(file);
            String revision = diary ? OneDriveGraph.revision(file) : "";
            // Version the exact bytes we downloaded. Refuse a read that raced another writer.
            if (diary) {
                JSONObject after = graph.diary(folder);
                if (after == null || !revision.equals(OneDriveGraph.revision(after))) {
                    throw new OneDriveHttp.Problem("OneDrive 日记刚刚更新，请重试读取。");
                }
            }
            if (data.length > READ_CHUNK) return transfer(data, revision);
            return new JSONObject().put("data", Base64.encodeToString(data, Base64.NO_WRAP)).put("revision", revision);
        }
        String base64 = args.getString("data");
        if (base64.length() > DiaryFiles.LIMIT * 4L / 3 + 4) throw new OneDriveHttp.Problem("OneDrive 文件过大。");
        byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
        if (bytes.length > DiaryFiles.LIMIT) throw new OneDriveHttp.Problem("OneDrive 文件过大。");
        OneDriveGraph.WriteMode mode = verifiedFolders.get(id);
        if (mode == null) {
            mode = graph.verifyConditionalCommit(folder);
            verifiedFolders.put(id, mode);
        }
        if (diary) {
            String revision = graph.replaceDiary(folder, args.getString("revision"), bytes, mode);
            return revision == null ? new JSONObject().put("changed", true) : new JSONObject().put("revision", revision);
        }
        graph.writeResource(folder, path, bytes);
        return new JSONObject();
    }

    private OneDriveGraph graph() throws Exception {
        String token = auth.token();
        OneDriveGraph graph = new OneDriveGraph(OneDriveHttp::send, token);
        if (!token.equals(lastToken)) {
            checkedDiary = null;
            driveId = graph.driveId();
            lastToken = token;
        }
        return graph;
    }

    private JSONObject folder(String id) throws Exception {
        if (candidate != null && id.equals(candidate.getString("id"))) return candidate;
        JSONObject saved = savedFolder();
        if (saved != null && id.equals(saved.getString("id"))) return saved;
        throw new OneDriveHttp.Problem("OneDrive 连接已变更，请重新选择目录。");
    }

    private JSONObject savedFolder() throws Exception {
        String saved = settings.getString("folder", "");
        return saved.isEmpty() ? null : new JSONObject(saved);
    }

    private synchronized void clearCandidate() {
        transferBytes = null;
        candidate = null;
        verifiedFolders.clear();
        lastToken = null;
        driveId = null;
    }

    private static String error(Exception error) {
        if (error instanceof java.net.SocketTimeoutException || error instanceof java.net.SocketException
                || error instanceof java.net.UnknownHostException || error instanceof java.io.EOFException) {
            return "{\"retryable\":true,\"error\":\"连接 OneDrive 超时或中断，请检查网络。\"}";
        }
        String message = error instanceof OneDriveHttp.Problem ? error.getMessage() : "无法完成 OneDrive 操作。请检查网络后重试。";
        return "{\"error\":" + JSONObject.quote(message) + "}";
    }
}
