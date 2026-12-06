package app.gravilog.mobile;

import android.net.Uri;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.json.JSONObject;

final class OneDriveGraph {
    enum WriteMode { CONTENT, SESSION }

    private static final String GRAPH = "https://graph.microsoft.com/v1.0/me/drive";
    private static final int JSON_LIMIT = 1024 * 1024;
    private static final int CHUNK = 5 * 1024 * 1024;
    private final OneDriveHttp.Transport transport;
    private final String token;

    OneDriveGraph(OneDriveHttp.Transport transport, String token) {
        this.transport = transport;
        this.token = token;
    }

    String driveId() throws Exception {
        OneDriveHttp.Reply reply = graph("GET", "?$select=id,driveType", Map.of(), null, JSON_LIMIT);
        reply.require(200);
        JSONObject drive = reply.json();
        if (!"personal".equals(drive.optString("driveType"))) throw new OneDriveHttp.Problem("请选择个人 OneDrive 帐户。");
        return drive.getString("id");
    }

    JSONObject select(String path) throws Exception {
        String route = path.trim().equals("/") ? "/root" : "/root:/" + encodePath(path.trim()) + ":";
        JSONObject folder = metadata(route);
        if (folder == null || folder.optJSONObject("folder") == null || folder.optJSONObject("remoteItem") != null) {
            throw new OneDriveHttp.Problem("找不到 OneDrive 文件夹。请输入相对于 OneDrive 根目录的路径。");
        }
        if (diary(folder.getString("id")) == null) {
            throw new OneDriveHttp.Problem("这个 OneDrive 文件夹没有 diary.json。请选择现有的日记目录。");
        }
        return folder;
    }

    JSONObject diary(String folder) throws Exception {
        return fileMetadata(child(folder, "diary.json"));
    }

    byte[] download(JSONObject file) throws Exception {
        OneDriveHttp.Reply reply = graph("GET", item(file.getString("id")) + "/content", Map.of(), null, DiaryFiles.LIMIT);
        for (int redirects = 0; redirects < 3 && (reply.code == 302 || reply.code == 307); redirects++) {
            reply = transport.send("GET", storageUrl(reply.location), Map.of(), null, DiaryFiles.LIMIT);
        }
        reply.require(200);
        return reply.body;
    }

    JSONObject read(String folder, String path) throws Exception {
        return fileMetadata(child(folder, path));
    }

    String replaceDiary(String folder, String expected, byte[] bytes, WriteMode mode) throws Exception {
        JSONObject current = diary(folder);
        if (current == null || !expected.equals(revision(current))) return null;
        JSONObject committed = mode == WriteMode.CONTENT
                ? replaceContent(current, bytes)
                : replaceWithSession(folder, "diary.json", current, bytes);
        return committed == null ? null : revision(committed);
    }

    // Confirm the account supports a conditional final commit before touching diary.json.
    WriteMode verifyConditionalCommit(String folder) throws Exception {
        String name = "gravilog-sync-check-" + UUID.randomUUID() + ".tmp";
        String probe = null;
        try {
            JSONObject initial = create(folder, name, new byte[]{1});
            probe = initial.getString("id");
            if (verifyContentWrite(folder, name, initial)) return WriteMode.CONTENT;
            JSONObject current = fileMetadata(child(folder, name));
            if (current == null || !probe.equals(current.optString("id"))) throw unsafeWrite();
            verifySessionWrite(folder, name, current);
            return WriteMode.SESSION;
        } finally {
            if (probe != null) {
                OneDriveHttp.Reply reply = graph("DELETE", item(probe), Map.of(), null, JSON_LIMIT);
                reply.require(204, 404);
            }
        }
    }

    private boolean verifyContentWrite(String folder, String name, JSONObject initial) throws Exception {
        byte[] second = {2};
        try {
            JSONObject updated = replaceContent(initial, second);
            return isNewVersion(initial, updated) && replaceContent(initial, new byte[]{3}) == null
                    && hasContent(folder, name, updated, second);
        } catch (UnsupportedContentWrite ignored) {
            return false;
        }
    }

    private void verifySessionWrite(String folder, String name, JSONObject initial) throws Exception {
        byte[] latest = {4};
        String staleTag = etag(initial);
        String pending = upload(item(initial.getString("id")) + "/createUploadSession", name, "replace", staleTag, true,
                new byte[]{5});
        try {
            JSONObject updated = replaceWithSession(folder, name, initial, latest);
            if (!isNewVersion(initial, updated) || commit(folder, name, pending, staleTag) != null
                    || !hasContent(folder, name, updated, latest)) throw unsafeWrite();
        } finally {
            cancel(pending);
        }
    }

    private static boolean isNewVersion(JSONObject previous, JSONObject updated) throws Exception {
        return updated != null && previous.getString("id").equals(updated.optString("id")) && !etag(previous).equals(etag(updated));
    }

    private boolean hasContent(String folder, String name, JSONObject expected, byte[] bytes) throws Exception {
        JSONObject current = fileMetadata(child(folder, name));
        return current != null && revision(expected).equals(revision(current)) && Arrays.equals(bytes, download(current));
    }

    private static IOException unsafeWrite() {
        return new OneDriveHttp.Problem("OneDrive 未通过文件版本保护检查。云端日记保持原样，本机草稿已保留。");
    }

    void writeResource(String folder, String path, byte[] bytes) throws Exception {
        String[] parts = path.split("/");
        String resources = ensureFolder(folder, "resources");
        String attachment = ensureFolder(resources, parts[1]);
        JSONObject current = fileMetadata(child(attachment, parts[2]));
        if (current == null) {
            try {
                create(attachment, parts[2], bytes);
                return;
            } catch (NameConflict ignored) {
                current = fileMetadata(child(attachment, parts[2]));
            }
        }
        if (current == null || !Arrays.equals(bytes, download(current))) {
            throw new OneDriveHttp.Problem("OneDrive 中有同名但内容不同的画布资源。");
        }
    }

    private String ensureFolder(String parent, String name) throws Exception {
        JSONObject folder = metadata(child(parent, name));
        if (folder == null) {
            JSONObject request = new JSONObject().put("name", name).put("folder", new JSONObject())
                    .put("@microsoft.graph.conflictBehavior", "fail");
            OneDriveHttp.Reply reply = graph("POST", item(parent) + "/children", Map.of(), jsonBytes(request), JSON_LIMIT);
            if (reply.code == 409) folder = metadata(child(parent, name));
            else {
                reply.require(201);
                folder = reply.json();
            }
        }
        if (folder == null || folder.optJSONObject("folder") == null || folder.optJSONObject("remoteItem") != null) {
            throw new OneDriveHttp.Problem("OneDrive 画布资源路径被其他文件占用。");
        }
        return folder.getString("id");
    }

    private JSONObject metadata(String route) throws Exception {
        OneDriveHttp.Reply reply = graph("GET", route + "?$select=id,name,eTag,folder,file,remoteItem", Map.of(), null, JSON_LIMIT);
        if (reply.code == 404) return null;
        reply.require(200);
        return reply.json();
    }

    private JSONObject fileMetadata(String route) throws Exception {
        JSONObject file = metadata(route);
        if (file != null && (file.optJSONObject("file") == null || file.optJSONObject("remoteItem") != null)) {
            throw new OneDriveHttp.Problem("OneDrive 的日记路径没有指向普通文件。");
        }
        return file;
    }

    static String revision(JSONObject file) throws Exception {
        return file.getString("id") + "\n" + etag(file);
    }

    private static String etag(JSONObject file) throws Exception {
        String value = file.getString("eTag");
        if (value.isEmpty() || value.equals("*") || value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
            throw new OneDriveHttp.Problem("OneDrive 未提供有效的文件版本。");
        }
        return value;
    }

    private JSONObject create(String folder, String name, byte[] bytes) throws Exception {
        String result = upload(child(folder, name) + "/createUploadSession", name, "fail", "", false, bytes);
        return new JSONObject(result);
    }

    private JSONObject replaceContent(JSONObject current, byte[] bytes) throws Exception {
        OneDriveHttp.Reply reply = graph("PUT", item(current.getString("id")) + "/content",
                Map.of("If-Match", etag(current), "Content-Type", "application/octet-stream"), bytes, JSON_LIMIT);
        if (reply.code == 412 || reply.code == 404) return null;
        if (reply.code == 400 || reply.code == 405 || reply.code == 501) throw new UnsupportedContentWrite();
        reply.require(200);
        return reply.json();
    }

    private JSONObject replaceWithSession(String folder, String name, JSONObject current, byte[] bytes) throws Exception {
        String expected = etag(current);
        String url;
        try {
            url = upload(item(current.getString("id")) + "/createUploadSession", name, "replace", expected, true, bytes);
        } catch (NameConflict ignored) {
            return null;
        }
        JSONObject result = null;
        try {
            result = commit(folder, name, url, expected);
            return result;
        } finally {
            if (result == null) cancel(url);
        }
    }

    private JSONObject commit(String folder, String name, String url, String expected) throws Exception {
        JSONObject request = new JSONObject().put("name", name).put("@microsoft.graph.conflictBehavior", "replace")
                .put("@microsoft.graph.sourceUrl", url);
        OneDriveHttp.Reply reply = graph("PUT", child(folder, name), Map.of("If-Match", expected), jsonBytes(request), JSON_LIMIT);
        if (reply.code == 412) return null;
        reply.require(200, 201);
        return reply.json();
    }

    private String upload(String route, String name, String conflict, String expected, boolean defer, byte[] bytes) throws Exception {
        if (bytes.length == 0 || bytes.length > DiaryFiles.LIMIT) throw new OneDriveHttp.Problem("OneDrive 文件大小无效。");
        JSONObject request = new JSONObject().put("deferCommit", defer).put("item", new JSONObject()
                .put("@microsoft.graph.conflictBehavior", conflict).put("name", name));
        Map<String, String> conditions = expected.isEmpty() ? Map.of() : Map.of("If-Match", expected);
        OneDriveHttp.Reply reply = graph("POST", route, conditions, jsonBytes(request), JSON_LIMIT);
        if (reply.code == 409 || reply.code == 412 || (!expected.isEmpty() && reply.code == 404)) throw new NameConflict();
        reply.require(200, 201);
        String url = storageUrl(reply.json().getString("uploadUrl"));
        try {
            for (int start = 0; start < bytes.length; start += CHUNK) {
                int end = Math.min(start + CHUNK, bytes.length);
                reply = transport.send("PUT", url, Map.of("Content-Type", "application/octet-stream",
                        "Content-Range", "bytes " + start + "-" + (end - 1) + "/" + bytes.length),
                        Arrays.copyOfRange(bytes, start, end), JSON_LIMIT);
                if (reply.code == 409 || reply.code == 412) throw new NameConflict();
                // For a deferred session even the last fragment must leave the commit pending.
                if (defer || end < bytes.length) reply.require(202);
                else reply.require(200, 201);
            }
            return defer ? url : reply.json().toString();
        } catch (Exception error) {
            cancel(url);
            throw error;
        }
    }

    private void cancel(String url) {
        try {
            transport.send("DELETE", url, Map.of(), null, JSON_LIMIT);
        } catch (IOException ignored) {
            // The unpublished fragments expire on the server.
        }
    }

    private OneDriveHttp.Reply graph(String method, String route, Map<String, String> extras, byte[] body, int limit)
            throws IOException {
        Map<String, String> headers = new HashMap<>(extras);
        headers.put("Authorization", "Bearer " + token);
        if (body != null) headers.putIfAbsent("Content-Type", "application/json");
        return transport.send(method, GRAPH + route, headers, body, limit);
    }

    private static String storageUrl(String value) throws IOException {
        try {
            URI address = URI.create(value);
            String host = address.getHost().toLowerCase(Locale.ROOT);
            if ("https".equals(address.getScheme()) && address.getUserInfo() == null && address.getPort() == -1
                    && (host.endsWith(".1drv.com") || host.endsWith(".onedrive.com") || host.equals("storage.live.com"))) {
                return value;
            }
        } catch (IllegalArgumentException | NullPointerException ignored) {
            // Reject missing addresses and URLs outside OneDrive storage hosts.
        }
        throw new OneDriveHttp.Problem("OneDrive 返回了无效的文件传输地址。");
    }

    private static byte[] jsonBytes(JSONObject object) { return object.toString().getBytes(StandardCharsets.UTF_8); }
    private static String item(String id) { return "/items/" + Uri.encode(id); }
    private static String child(String parent, String path) throws IOException {
        return item(parent) + ":/" + encodePath(path) + ":";
    }

    private static String encodePath(String path) throws IOException {
        StringBuilder encoded = new StringBuilder();
        for (String segment : path.split("/", -1)) {
            if (segment.trim().isEmpty() || segment.equals(".") || segment.equals("..") || segment.contains("\\")) {
                throw new OneDriveHttp.Problem("OneDrive 目录路径无效。请使用 / 分隔各层目录。");
            }
            if (encoded.length() != 0) encoded.append('/');
            encoded.append(Uri.encode(segment));
        }
        return encoded.toString();
    }

    private static final class NameConflict extends IOException {}
    private static final class UnsupportedContentWrite extends IOException {}
}
