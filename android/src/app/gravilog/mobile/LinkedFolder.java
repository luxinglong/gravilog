package app.gravilog.mobile;

import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.util.Arrays;
import java.util.UUID;

final class LinkedFolder {
    private static final String PREVIOUS = ".gravilog-previous.tmp";
    private final ContentResolver resolver;
    private final Uri tree;
    private final Uri root;
    private final SharedPreferences recovery;

    LinkedFolder(Context context, Uri tree) {
        resolver = context.getContentResolver();
        recovery = context.getSharedPreferences("folder-transactions", Context.MODE_PRIVATE);
        this.tree = tree;
        root = document(DocumentsContract.getTreeDocumentId(tree));
    }

    private Uri document(String id) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, id);
    }

    String name() throws IOException {
        try (Cursor cursor = resolver.query(root, new String[]{Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE},
                null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && Document.MIME_TYPE_DIR.equals(cursor.getString(1))) {
                return cursor.getString(0);
            }
        }
        throw new IOException("Folder unavailable");
    }

    private Uri child(Uri parent, String name, boolean directory) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent));
        String[] columns = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE};
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            if (cursor == null) throw new IOException("Cannot list folder");
            Uri result = null;
            while (cursor.moveToNext()) {
                if (!name.equals(cursor.getString(1))) continue;
                if (result != null || directory != Document.MIME_TYPE_DIR.equals(cursor.getString(2))) {
                    throw new IOException("Ambiguous or invalid file: " + name);
                }
                result = document(cursor.getString(0));
            }
            return result;
        }
    }

    private Uri parent(String path, boolean create) throws IOException {
        Uri current = root;
        String[] parts = path.split("/");
        for (int i = 0; i < parts.length - 1; i++) {
            Uri next = child(current, parts[i], true);
            if (next == null && create) {
                DocumentsContract.createDocument(resolver, current, Document.MIME_TYPE_DIR, parts[i]);
                next = child(current, parts[i], true);
                if (next == null) throw new IOException("Cannot create folder");
            }
            if (next == null) return null;
            current = next;
        }
        return current;
    }

    // One provider listing per refresh. Missing or ambiguous metadata disables
    // reuse, so an undownloaded file cannot be hidden by a cached part.
    String partStamps() throws Exception {
        Uri dir = child(root, "parts", true);
        if (dir == null) return "{}";
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(dir));
        String[] columns = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
                Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED};
        org.json.JSONObject stamps = new org.json.JSONObject();
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            if (cursor == null) return "{}";
            while (cursor.moveToNext()) {
                String name = cursor.getString(1);
                if (name == null || name.length() != 69 || !("parts/" + name).matches(DiaryFiles.PART)) continue;
                String hash = name.substring(0, 64);
                if (stamps.has(hash) || stamps.length() >= 32768) return "{}";
                String stamp = "";
                if (!Document.MIME_TYPE_DIR.equals(cursor.getString(2)) && cursor.getLong(3) > 0 && cursor.getLong(4) > 0) {
                    stamp = cursor.getLong(3) + ":" + cursor.getLong(4) + ":" + cursor.getString(0);
                }
                stamps.put(hash,stamp);
            }
        }
        return stamps.toString();
    }

    byte[] read(String path) throws IOException {
        Uri parent = parent(path, false);
        if (parent == null) return null;
        Uri file = child(parent, filename(path), false);
        if ("diary.json".equals(path) && recovery.getBoolean(tree.toString(), false)) {
            if (file == null) {
                Uri previous = child(root, PREVIOUS, false);
                if (previous != null) file = rename(previous, root, path);
            }
            if (file != null) clearTransaction();
        }
        return bytes(file);
    }

    private byte[] bytes(Uri file) throws IOException {
        if (file == null) return null;
        try (InputStream in = resolver.openInputStream(file)) {
            if (in == null) throw new IOException("Cannot open diary");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) {
                if (out.size() + count > DiaryFiles.LIMIT) throw new IOException("Diary file is too large");
                out.write(buffer, 0, count);
            }
            return out.toByteArray();
        }
    }

    private String filename(String path) {
        return path.substring(path.lastIndexOf('/') + 1);
    }

    private Uri rename(Uri file, Uri parent, String name) throws IOException {
        if (child(parent, name, false) != null) throw new IOException("Target already exists");
        Uri moved = DocumentsContract.renameDocument(resolver, file, name);
        if (moved == null || !moved.equals(child(parent, name, false))) throw new IOException("Cannot publish file");
        return moved;
    }

    private void clearTransaction() {
        recovery.edit().remove(tree.toString()).commit();
    }

    boolean write(String path, byte[] data, String expectedDiary) throws Exception {
        if (!DiaryFiles.revision(read("diary.json")).equals(expectedDiary)) return false;
        Uri parent = parent(path, true);
        String name = filename(path);
        Uri old = child(parent, name, false);
        if (!"diary.json".equals(path) && old != null) {
            if (Arrays.equals(data, bytes(old))) return true;
            throw new IOException("Canvas asset already exists with different content");
        }

        String tempName = ".gravilog-" + UUID.randomUUID() + ".tmp";
        Uri temp = DocumentsContract.createDocument(resolver, parent, "application/octet-stream", tempName);
        if (temp == null) throw new IOException("Cannot create temporary file");
        Uri backup = null;
        boolean committed = false;
        try {
            try (ParcelFileDescriptor fd = resolver.openFileDescriptor(temp, "wt")) {
                if (fd == null) throw new IOException("Cannot open temporary file");
                try (ParcelFileDescriptor.AutoCloseOutputStream out =
                             new ParcelFileDescriptor.AutoCloseOutputStream(ParcelFileDescriptor.dup(fd.getFileDescriptor()))) {
                    out.write(data);
                    out.getFD().sync();
                }
            }
            if (!Arrays.equals(data, bytes(temp))) throw new IOException("Incomplete write");
            if (!DiaryFiles.revision(read("diary.json")).equals(expectedDiary)) return false;
            if ("diary.json".equals(path) && old != null) {
                Uri priorBackup = child(root, PREVIOUS, false);
                if (priorBackup != null && !DocumentsContract.deleteDocument(resolver, priorBackup)) {
                    throw new IOException("Cannot rotate recovery file");
                }
                if (!recovery.edit().putBoolean(tree.toString(), true).commit()) {
                    throw new IOException("Cannot record folder transaction");
                }
                backup = rename(old, root, PREVIOUS);
                if (!DiaryFiles.revision(bytes(backup)).equals(expectedDiary)) return false;
            }
            rename(temp, parent, name);
            committed = true;
            if (backup != null) clearTransaction();
            return true;
        } finally {
            if (!committed) {
                if (backup != null) {
                    if (child(root, "diary.json", false) == null) rename(backup, root, "diary.json");
                    clearTransaction();
                }
                try {
                    DocumentsContract.deleteDocument(resolver, temp);
                } catch (Exception ignored) {
                    // A temporary file can be removed after the next sync.
                }
            }
        }
    }
}
