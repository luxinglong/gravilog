package app.gravilog.mobile;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;

import java.io.ByteArrayOutputStream;
import java.io.IOException;

// App-private, reconstructible part cache. Never owns a pending edit, the
// offline merge base or an authorization token for a cloud commit.
final class JournalDatabase extends SQLiteOpenHelper {
    private static final int CHUNK = 256 * 1024;
    private static final String HASH = "[a-f0-9]{64}";

    JournalDatabase(Context context) {
        super(context, "journal.sqlite", null, 1);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE parts(scope TEXT, hash TEXT, seq INTEGER, stamp TEXT, bytes BLOB," +
                "PRIMARY KEY(scope,hash,seq)) WITHOUT ROWID");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        db.execSQL("DROP TABLE IF EXISTS parts");
        onCreate(db);
    }

    private static void check(String scope, String hash) throws IOException {
        if (!scope.matches("(onedrive|folder)-" + HASH + ":[a-f0-9]{32}") || !hash.matches(HASH))
            throw new IOException("Invalid cache key");
    }

    byte[] read(String scope, String hash, String stamp) throws Exception {
        check(scope, hash);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (Cursor cursor = getReadableDatabase().rawQuery(
                "SELECT bytes FROM parts WHERE scope=? AND hash=? AND stamp=? ORDER BY seq", new String[]{scope, hash, stamp})) {
            while (cursor.moveToNext()) {
                byte[] chunk = cursor.getBlob(0);
                if (chunk.length > CHUNK || bytes.size() + chunk.length > DiaryFiles.LIMIT) return null;
                bytes.write(chunk);
            }
        }
        return bytes.size() == 0 ? null : bytes.toByteArray();
    }

    void put(String scope, String hash, String stamp, byte[] bytes) throws Exception {
        check(scope, hash);
        if (bytes.length > DiaryFiles.LIMIT || !DiaryFiles.revision(bytes).equals(hash)) throw new IOException();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete("parts", "scope=? AND hash=?", new String[]{scope,hash});
            // Keep even unusually large calendar/profile parts below CursorWindow limits.
            for (int offset = 0; offset < bytes.length; offset += CHUNK) {
                byte[] chunk = java.util.Arrays.copyOfRange(bytes, offset, Math.min(bytes.length, offset + CHUNK));
                db.execSQL("INSERT INTO parts VALUES(?,?,?,?,?)", new Object[]{scope,hash,offset / CHUNK,stamp,chunk});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    void retain(String id, String journal, JSONArray hashes) throws Exception {
        if (!id.matches("(onedrive|folder)-" + HASH) || hashes.length() > 16384) throw new IOException();
        String scope = id + ":" + journal;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.execSQL("CREATE TEMP TABLE IF NOT EXISTS live(hash TEXT PRIMARY KEY)");
            db.execSQL("DELETE FROM live");
            for (int i = 0; i < hashes.length(); i++) {
                String hash = hashes.getString(i);
                check(scope, hash);
                db.execSQL("INSERT OR IGNORE INTO live VALUES(?)", new Object[]{hash});
            }
            db.delete("parts", "scope LIKE ? AND (scope<>? OR hash NOT IN (SELECT hash FROM live))",
                    new String[]{id + ":%",scope});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }
}
