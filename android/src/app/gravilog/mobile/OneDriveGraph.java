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
import org.json.JSONArray;
import org.json.JSONObject;

final class OneDriveGraph {
    enum WriteMode { CONTENT, SESSION }

    private static final String GRAPH = "https://graph.microsoft.com/v1.0/me/drive";
    private static final String DOWNLOAD = "@microsoft.graph.downloadUrl";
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

    // Resolve the user's actual Documents folder independently of its localized
    // display name. All subsequent navigation uses stable drive item IDs.
    JSONObject browse(String id, boolean documents) throws Exception {
        String route = documents ? "/special/documents" : id.isEmpty() ? "/root" : item(validId(id));
        JSONObject current = requireFolder(metadata(route));
        String folder = current.getString("id");
        JSONArray children = new JSONArray();
        boolean diary = false;
        String url = GRAPH + item(folder) + "/children?$select=id,name,folder,file,remoteItem&$top=100";
        for (int page = 0; !url.isEmpty(); page++) {
            if (page >= 100 || !url.startsWith("https://graph.microsoft.com/v1.0/")) {
                throw new OneDriveHttp.Problem("无法继续列出此目录，请使用手动输入路径。");
            }
            OneDriveHttp.Reply reply = transport.send("GET", url,
                    Map.of("Authorization", "Bearer " + token), null, JSON_LIMIT);
            reply.require(200);
            JSONObject result = reply.json();
            JSONArray entries = result.getJSONArray("value");
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.getJSONObject(i);
                if (entry.optJSONObject("remoteItem") != null) continue;
                String name = entry.getString("name");
                if (entry.optJSONObject("folder") != null) {
                    children.put(new JSONObject().put("id", entry.getString("id")).put("name", name));
                } else if ("diary.json".equalsIgnoreCase(name) && entry.optJSONObject("file") != null) {
                    diary = true;
                }
            }
            url = result.optString("@odata.nextLink", "");
        }
        return new JSONObject().put("id", folder).put("name", current.getString("name"))
                .put("folders", children).put("hasDiary", diary);
    }

    private static String validId(String id) throws IOException {
        if (id.isEmpty() || id.equals(".") || id.equals("..") || id.contains("/") || id.contains("\\")) {
            throw new OneDriveHttp.Problem("OneDrive 文件夹标识无效，请重新选择。");
        }
        return id;
    }

    private static JSONObject requireFolder(JSONObject folder) throws Exception {
        if (folder == null || folder.optJSONObject("folder") == null) {
            throw new OneDriveHttp.Problem("当前账号下找不到该文件夹。请从 OneDrive 根目录浏览，并检查电脑是否已上传。");
        }
        if (folder.optJSONObject("remoteItem") != null) {
            throw new OneDriveHttp.Problem("暂不支持共享快捷方式，请选择个人 OneDrive 中的原始日记目录。");
        }
        return folder;
    }

    JSONObject select(String path, String id) throws Exception {
        String route = !id.isEmpty() ? item(validId(id)) : path.equals("/") ? "/root" : "/root:/" + encodePath(path);
        JSONObject folder = requireFolder(metadata(route));
        if (diary(folder.getString("id")) == null) {
            throw new OneDriveHttp.Problem("未找到 diary.json。请确认已上传到这个文件夹，再刷新重试。");
        }
        return folder;
    }

    JSONObject diary(String folder) throws Exception {
        return fileMetadata(child(folder, "diary.json"));
    }

    // A 304 is the only response allowed to stand in for the known revision.
    // A missing diary can be a desktop delete/rename in progress, never a blank diary.
    JSONObject checkDiary(String folder, String known) throws Exception {
        int split = known.indexOf('\n');
        String tag = split > 0 ? known.substring(split + 1) : "";
        // Only send one quoted entity tag. Never accept wildcards, lists or
        // header delimiters from an imported or damaged local revision.
        Map<String, String> headers = tag.matches("(?:W/)?\"[!#-~]+\"")
                ? Map.of("If-None-Match", tag) : Map.of();
        return downloadMetadata(child(folder, "diary.json"), headers, true);
    }

    private JSONObject downloadMetadata(String route, Map<String, String> headers, boolean poll) throws Exception {
        OneDriveHttp.Reply reply = graph("GET", route + "?$select=id,eTag,file,remoteItem," + DOWNLOAD,
                headers, null, JSON_LIMIT);
        if (reply.code == 304 && !headers.isEmpty()) return null;
        if (reply.code == 404 && poll) throw new OneDriveHttp.Problem("暂时找不到 OneDrive 日记，请检查同步目录。", true, 0);
        if (reply.code == 404) return null;
        // Some providers reject the optional annotation. Keep the original
        // metadata + /content path available without relaxing file validation.
        if (reply.code == 400) {
            JSONObject file = fileMetadata(route);
            if (file == null && poll) throw new OneDriveHttp.Problem("找不到 OneDrive 日记，请检查同步目录。");
            return file;
        }
        reply.require(200);
        return requireFile(reply.json());
    }

    // Only immutable GETs run in parallel. The caller owns authentication,
    // rate limits, directory selection and all conditional writes.
    static final int WIDTH = 4;
    static final int MAX_PART = 256 * 1024;
    Object[] readParts(String folder, JSONArray refs, java.util.concurrent.ExecutorService pool) throws Exception {
        if (refs.length() < 1 || refs.length() > WIDTH) throw new OneDriveHttp.Problem("无效的分片数量。");
        int budget = 384 * 1024;
        java.util.List<java.util.concurrent.Callable<byte[]>> jobs = new java.util.ArrayList<>();
        for (int i = 0; i < refs.length(); i++) {
            JSONObject ref = refs.getJSONObject(i);
            String hash = ref.getString("hash");
            int size = ref.getInt("size");
            if (!hash.matches("[a-f0-9]{64}") || size < 1 || size > MAX_PART || (budget -= size) < 0)
                throw new OneDriveHttp.Problem("无效的分片索引。");
            jobs.add(() -> {
                JSONObject file = read(folder, "parts/" + hash + ".json");
                if (file == null) throw new OneDriveHttp.Problem("部分日记仍在上传，稍后重试。", true, 0);
                byte[] data = download(file, size);
                if (data.length != size || !hash.equals(DiaryFiles.revision(data)))
                    throw new OneDriveHttp.Problem("日记分片校验失败，请检查 OneDrive。");
                return data;
            });
        }
        Object[] results = new Object[jobs.size()];
        int i = 0;
        for (java.util.concurrent.Future<byte[]> job : pool.invokeAll(jobs)) {
            try { results[i] = job.get(); }
            catch (java.util.concurrent.ExecutionException failure) {
                if (!(failure.getCause() instanceof Exception)) throw failure;
                results[i] = failure.getCause();
            }
            i++;
        }
        return results;
    }

    byte[] download(JSONObject file) throws Exception {
        return download(file, DiaryFiles.LIMIT);
    }

    private byte[] download(JSONObject file, int limit) throws Exception {
        String direct = file.optString(DOWNLOAD, "");
        if (!direct.isEmpty()) {
            OneDriveHttp.Reply reply = followDownload(storageGet(direct, limit), limit);
            // Signed links can expire independently of the Graph access token.
            if (reply.code != 401 && reply.code != 403 && reply.code != 404) {
                reply.require(200);
                return reply.body;
            }
        }
        OneDriveHttp.Reply reply = followDownload(graph("GET", item(file.getString("id")) + "/content",
                Map.of(), null, limit), limit);
        reply.require(200);
        return reply.body;
    }

    private OneDriveHttp.Reply storageGet(String url, int limit) throws IOException {
        return transport.send("GET", storageUrl(url, "下载"), Map.of(), null, limit);
    }

    private OneDriveHttp.Reply followDownload(OneDriveHttp.Reply reply, int limit) throws IOException {
        for (int redirects = 0; redirects < 3 && (reply.code == 302 || reply.code == 307); redirects++) {
            reply = storageGet(reply.location, limit);
        }
        return reply;
    }

    JSONObject read(String folder, String path) throws Exception {
        return downloadMetadata(child(folder, path), Map.of(), false);
    }

    byte[] downloadDiary(String folder, JSONObject file) throws Exception {
        String expected = revision(file);
        byte[] data = download(file);
        JSONObject after = diary(folder);
        if (after == null || !expected.equals(revision(after))) {
            throw new OneDriveHttp.Problem("OneDrive 日记刚刚更新，正在重新读取。", true, 0);
        }
        return data;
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

    void writePart(String folder, String path, byte[] bytes) throws Exception {
        if (!path.equals("parts/" + DiaryFiles.revision(bytes) + ".json")) {
            throw new OneDriveHttp.Problem("日记分片校验失败。");
        }
        // The parts folder already exists after desktop migration. Fail on
        // conflicts and verify a duplicate left by an interrupted upload.
        try {
            create(folder, path, bytes);
        } catch (NameConflict duplicate) {
            JSONObject current = read(folder, path);
            if (current == null || !Arrays.equals(bytes, download(current))) {
                throw new OneDriveHttp.Problem("OneDrive 中的日记分片损坏，请从备份恢复。");
            }
        }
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
        return requireFile(metadata(route));
    }

    private static JSONObject requireFile(JSONObject file) throws Exception {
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
        String result = upload(child(folder, name) + ":/createUploadSession", name.substring(name.lastIndexOf('/') + 1), "fail", "", false, bytes);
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
        String url = storageUrl(reply.json().optString("uploadUrl", ""), "上传");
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

    // Graph returns preauthenticated URLs. Validate every hop, but do not
    // re-encode the signed query or expose it in errors, logs or UI.
    private static String storageUrl(String value, String operation) throws IOException {
        String prefix = "OneDrive " + operation + "地址";
        if (value == null || value.isEmpty()) throw new OneDriveHttp.Problem(prefix + "为空，请重试。");
        URI address;
        try {
            for (int i = 0; i < value.length(); i++) {
                char ch = value.charAt(i);
                if (ch <= ' ' || ch == 127 || ch == '\\' || ch == '#') throw new IllegalArgumentException();
            }
            // Signed parameters can contain unescaped braces around a file ID.
            int query = value.indexOf('?');
            address = URI.create(query < 0 ? value : value.substring(0, query)).parseServerAuthority();
        } catch (IllegalArgumentException | java.net.URISyntaxException invalid) {
            throw new OneDriveHttp.Problem(prefix + "格式异常，已停止传输。");
        }
        String host = address.getHost();
        if (!"https".equalsIgnoreCase(address.getScheme()) || host == null || address.getRawUserInfo() != null
                || !(host.equalsIgnoreCase(address.getRawAuthority())
                || (host + ":443").equalsIgnoreCase(address.getRawAuthority()))) {
            throw new OneDriveHttp.Problem(prefix + "未使用标准 HTTPS 连接，已停止传输。");
        }
        host = host.toLowerCase(Locale.ROOT);
        if (host.endsWith(".1drv.com") || host.endsWith(".onedrive.com")
                || host.endsWith(".microsoftpersonalcontent.com")
                || host.equals("onedrive.live.com") || host.endsWith(".onedrive.live.com")
                || host.equals("storage.live.com") || host.endsWith(".storage.live.com")) {
            return value;
        }
        // Only the public domain suffix is useful for support, never the link.
        int last = host.lastIndexOf('.');
        String suffix = last > 0 ? host.substring(host.lastIndexOf('.', last - 1) + 1) : "";
        String hint = suffix.matches("[a-z0-9-]{1,63}\\.[a-z]{2,24}") ? "（" + suffix + "）" : "";
        throw new OneDriveHttp.Problem(prefix + "的域名暂不支持" + hint + "，已停止传输。");
    }

    private static byte[] jsonBytes(JSONObject object) { return object.toString().getBytes(StandardCharsets.UTF_8); }
    private static String item(String id) { return "/items/" + Uri.encode(id); }
    private static String child(String parent, String path) throws IOException {
        return item(parent) + ":/" + encodePath(path);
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
