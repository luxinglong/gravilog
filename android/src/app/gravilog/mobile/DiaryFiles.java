package app.gravilog.mobile;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import org.json.JSONObject;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

public final class DiaryFiles {
    static final String PART = "parts/[a-f0-9]{64}\\.json";
    static final int LIMIT = 64 * 1024 * 1024;
    private final File root;
    private final Context context;
    private final SharedPreferences settings;
    private Uri candidate;
    private final JournalDatabase journal;

    @JavascriptInterface
    public synchronized String folderPartStamps(String id) {
        try { return new LinkedFolder(context, folder(id)).partStamps(); }
        catch (Exception ignored) { return "{}"; }
    }

    @JavascriptInterface
    public synchronized String cachedPart(String scope, String hash, String stamp) {
        try {
            byte[] bytes = journal.read(scope, hash, stamp);
            return bytes == null ? "" : Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Exception ignored) { return ""; }
    }

    @JavascriptInterface
    public synchronized boolean cachePart(String scope, String hash, String data, String stamp) {
        try {
            if (data.length() > LIMIT * 4L / 3 + 4) return false;
            journal.put(scope, hash, stamp, Base64.decode(data, Base64.DEFAULT));
            return true;
        } catch (Exception ignored) { return false; }
    }

    @JavascriptInterface
    public synchronized void retainParts(String id, String key, String hashes) {
        try { journal.retain(id, key, new org.json.JSONArray(hashes)); }
        catch (Exception ignored) { /* Reclaim on the next verified commit. */ }
    }

    DiaryFiles(Context context) {
        this.context = context;
        journal = new JournalDatabase(context);
        root = new File(context.getFilesDir(), "journal");
        settings = context.getSharedPreferences("diary-folder", Context.MODE_PRIVATE);
    }

    private Uri savedFolder() {
        String value = settings.getString("folder", "");
        return value.isEmpty() ? null : Uri.parse(value);
    }

    private String id(Uri uri) throws Exception {
        return "folder-" + revision(uri.toString().getBytes(StandardCharsets.UTF_8));
    }

    private Uri folder(String id) throws Exception {
        if ("android-local".equals(id)) return null;
        if (candidate != null && id(candidate).equals(id)) return candidate;
        Uri saved = savedFolder();
        if (saved != null && id(saved).equals(id)) return saved;
        throw new IOException("Folder changed");
    }

    private static boolean isCloudCache(String id, String name) {
        return ("draft.json".equals(name) || "base.json".equals(name)) && id.matches("onedrive-[a-f0-9]{64}");
    }

    private String folderRecord(Uri uri, boolean verify) throws Exception {
        if (uri == null) return "null";
        String name = verify ? new LinkedFolder(context, uri).name() : settings.getString("name", "同步目录");
        return new JSONObject().put("id", id(uri)).put("name", name).toString();
    }

    synchronized String select(Uri uri, int flags) {
        try {
            if (!"com.android.externalstorage.documents".equals(uri.getAuthority())) {
                return "{\"error\":\"请选择手机内部存储中的 FolderSync 本地目录。\"}";
            }
            int access = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            if ((flags & access) != access) return "{\"error\":\"需要允许读写这个目录。\"}";
            context.getContentResolver().takePersistableUriPermission(uri, access);
            String result = folderRecord(uri, true);
            candidate = uri;
            return result;
        } catch (Exception error) {
            return "{\"error\":\"无法保存目录访问权限\"}";
        }
    }

    @JavascriptInterface
    public synchronized String restoreFolder() {
        try {
            return folderRecord(savedFolder(), false);
        } catch (Exception error) {
            return "{\"error\":\"无法读取目录设置\"}";
        }
    }

    @JavascriptInterface
    public synchronized String rememberFolder(String id) {
        try {
            Uri dir = folder(id);
            if (dir == null) return "";
            String name = new LinkedFolder(context, dir).name();
            if (!settings.edit().putString("folder", dir.toString()).putString("name", name).commit()) {
                throw new IOException("Cannot save folder");
            }
            candidate = null;
            return "";
        } catch (Exception error) {
            return "无法记住同步目录";
        }
    }

    private AtomicFile diaryFile(String name) throws IOException {
        if (!name.equals("diary.json") && !name.equals("draft.json") && !name.matches("base-onedrive-[a-f0-9]{64}\\.json") && !name.matches("draft-(folder|onedrive)-[a-f0-9]{64}\\.json") &&
                !name.matches(PART) && !name.matches("resources/[A-Za-z0-9_-]+/(preview\\.png|scene\\.excalidraw\\.json)")) {
            throw new IOException("Invalid diary path");
        }
        return new AtomicFile(new File(root, name));
    }

    private byte[] read(String name) throws IOException {
        AtomicFile file = diaryFile(name);
        if (file.getBaseFile().length() > LIMIT) throw new IOException("Diary file is too large");
        try {
            return file.readFully();
        } catch (FileNotFoundException error) {
            if (file.getBaseFile().exists()) throw error;
            return null;
        }
    }

    private void write(String name, byte[] data) throws IOException {
        if (data.length > LIMIT) throw new IOException("Diary file is too large");
        AtomicFile file = diaryFile(name);
        FileOutputStream out = file.startWrite();
        try {
            out.write(data);
            out.getFD().sync();
            file.finishWrite(out);
        } catch (IOException error) {
            file.failWrite(out);
            throw error;
        }
    }

    static String revision(byte[] data) throws Exception {
        if (data == null) return "";
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder result = new StringBuilder();
        for (byte value : hash) result.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        return result.toString();
    }

    @JavascriptInterface
    public synchronized String initialize() {
        try {
            File marker = new File(root, "initialized");
            if (read("diary.json") == null) {
                if (marker.exists()) return "日记文件暂不可读";
                write("diary.json", "{\"doc\":\"\",\"dates\":[],\"stats\":{},\"todos\":{}}".getBytes(StandardCharsets.UTF_8));
            }
            if (!marker.exists() && !marker.createNewFile()) return "无法初始化设备存储";
            return "";
        } catch (Exception error) {
            return "无法初始化设备存储";
        }
    }

    @JavascriptInterface
    public synchronized String readRevision(String id) {
        try {
            Uri dir = folder(id);
            if (dir == null) return "{\"error\":\"尚未链接同步目录\"}";
            String value = revision(new LinkedFolder(context, dir).read("diary.json"));
            return new JSONObject().put("revision", value).toString();
        } catch (Exception error) {
            return "{\"error\":\"无法读取同步目录\"}";
        }
    }

    @JavascriptInterface
    public synchronized String readFile(String id, String name) {
        try {
            if (isCloudCache(id, name)) {
                byte[] data = read((name.equals("base.json") ? "base-" : "draft-") + id + ".json");
                return new JSONObject().put("data", data == null ? JSONObject.NULL : Base64.encodeToString(data, Base64.NO_WRAP)).toString();
            }
            Uri dir = folder(id);
            diaryFile(name);
            byte[] data = dir == null ? read(name) : name.equals("draft.json") ? read("draft-" + id + ".json") :
                    new LinkedFolder(context, dir).read(name);
            return new JSONObject().put("revision", name.equals("diary.json") ? revision(data) : "")
                    .put("data", data == null ? JSONObject.NULL : Base64.encodeToString(data, Base64.NO_WRAP)).toString();
        } catch (Exception error) {
            return "{\"error\":\"无法读取日记文件\"}";
        }
    }

    @JavascriptInterface
    public synchronized String writeFile(String id, String name, String data, String expectedRevision) {
        try {
            if (data.length() > LIMIT * 4L / 3 + 4) throw new IOException("Diary file is too large");
            byte[] decoded = Base64.decode(data, Base64.DEFAULT);
            if (name.matches(PART) && !name.equals("parts/" + revision(decoded) + ".json")) throw new IOException("Invalid part");
            if (isCloudCache(id, name)) {
                write((name.equals("base.json") ? "base-" : "draft-") + id + ".json", decoded);
                return "{}";
            }
            Uri dir = folder(id);
            diaryFile(name);
            if (dir != null && !name.equals("draft.json")) {
                if (!new LinkedFolder(context, dir).write(name, decoded, expectedRevision)) {
                    return "{\"changed\":true}";
                }
            } else {
                if (name.equals("diary.json") && !revision(read(name)).equals(expectedRevision)) {
                    return "{\"changed\":true}";
                }
                write(dir == null ? name : "draft-" + id + ".json", decoded);
            }
            return new JSONObject().put("revision", name.equals("diary.json") ? revision(decoded) : "").toString();
        } catch (Exception error) {
            return "{\"error\":\"无法保存日记文件\"}";
        }
    }

    @JavascriptInterface
    public synchronized void clearDraft(String id) {
        try {
            if (isCloudCache(id, "draft.json")) {
                diaryFile("draft-" + id + ".json").delete();
                return;
            }
            Uri dir = folder(id);
            diaryFile(dir == null ? "draft.json" : "draft-" + id + ".json").delete();
        } catch (Exception ignored) {
            // An unavailable folder keeps its recovery copy.
        }
    }
}
