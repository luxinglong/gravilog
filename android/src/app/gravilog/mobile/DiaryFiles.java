package app.gravilog.mobile;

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
    static final int LIMIT = 64 * 1024 * 1024;
    private final File root;

    DiaryFiles(File appFiles) {
        root = new File(appFiles, "journal");
    }

    private AtomicFile diaryFile(String name) throws IOException {
        if (!name.equals("diary.json") && !name.equals("draft.json") &&
                !name.matches("resources/[A-Za-z0-9_-]+/(preview\\.png|scene\\.excalidraw\\.json)")) {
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

    private static String revision(byte[] data) throws Exception {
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
    public synchronized String readFile(String name) {
        try {
            byte[] data = read(name);
            return new JSONObject().put("revision", name.equals("diary.json") ? revision(data) : "")
                    .put("data", data == null ? JSONObject.NULL : Base64.encodeToString(data, Base64.NO_WRAP)).toString();
        } catch (Exception error) {
            return "{\"error\":\"无法读取日记文件\"}";
        }
    }

    @JavascriptInterface
    public synchronized String writeFile(String name, String data, String expectedRevision) {
        try {
            if (name.equals("diary.json") && !revision(read(name)).equals(expectedRevision)) {
                return "{\"changed\":true}";
            }
            if (data.length() > LIMIT * 4L / 3 + 4) throw new IOException("Diary file is too large");
            byte[] decoded = Base64.decode(data, Base64.DEFAULT);
            write(name, decoded);
            return new JSONObject().put("revision", name.equals("diary.json") ? revision(decoded) : "").toString();
        } catch (Exception error) {
            return "{\"error\":\"无法保存日记文件\"}";
        }
    }

    @JavascriptInterface
    public synchronized void clearDraft() {
        try {
            diaryFile("draft.json").delete();
        } catch (IOException ignored) {
            // The draft path is an internal constant.
        }
    }
}
