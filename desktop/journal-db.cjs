// Private acceleration index. No sync authority or unsaved edits live here.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const grace = 30 * 86400000;

function open(profile) {
  const db = new DatabaseSync(path.join(profile, 'journal.sqlite'));
  try {
    db.exec(`
      PRAGMA busy_timeout=100;
      PRAGMA trusted_schema=OFF;
      CREATE TABLE IF NOT EXISTS cache (
        scope TEXT, hash TEXT, stamp TEXT, bytes BLOB,
        PRIMARY KEY(scope,hash)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS heads (
        scope TEXT PRIMARY KEY, journal TEXT, checksum TEXT, seq INTEGER
      );
      CREATE TABLE IF NOT EXISTS inventory (
        scope TEXT, hash TEXT, retired INTEGER, seq INTEGER,
        PRIMARY KEY(scope,hash)
      ) WITHOUT ROWID;`);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function transaction(db, run) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = run();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function store(db, scope, rows) {
  if (!rows.length) return;
  transaction(db, () => {
    const put = db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?,?,?)');
    for (const [hash, stamp, data] of rows) put.run(scope, hash, stamp, data);
  });
}

// Only retire *observed* references. New/unknown files are never candidates.
// A discontinuity (including a fork or rollback) discards retirement evidence.
function observe(db, scope, index, now = Date.now()) {
  return transaction(db, () => {
    const head = db.prepare('SELECT * FROM heads WHERE scope=?').get(scope);
    if (!head || head.checksum !== index.checksum || head.journal !== index.journal) {
      const continuous = head && head.journal === index.journal && head.checksum === index.parents[0];
      const seq = continuous ? head.seq + 1 : 0;
      if (!continuous) db.prepare('DELETE FROM inventory WHERE scope=?').run(scope);
      db.exec('CREATE TEMP TABLE IF NOT EXISTS live(hash TEXT PRIMARY KEY) WITHOUT ROWID; DELETE FROM live');
      const include = db.prepare('INSERT OR IGNORE INTO live VALUES(?)');
      for (const ref of index.parts) include.run(ref.hash);
      db.prepare('DELETE FROM cache WHERE scope=? AND hash NOT IN (SELECT hash FROM live)').run(scope);
      db.prepare('UPDATE inventory SET retired=?,seq=? WHERE scope=? AND retired IS NULL AND hash NOT IN (SELECT hash FROM live)')
        .run(now, seq, scope);
      db.prepare(`INSERT OR IGNORE INTO inventory(scope,hash) SELECT ?,hash FROM live`).run(scope);
      db.prepare('UPDATE inventory SET retired=NULL,seq=NULL WHERE scope=? AND retired IS NOT NULL AND hash IN (SELECT hash FROM live)').run(scope);
      db.prepare('INSERT OR REPLACE INTO heads VALUES(?,?,?,?)').run(scope, index.journal, index.checksum, seq);
    }
    return db.prepare(`SELECT hash FROM inventory WHERE scope=? AND retired<=?
      AND seq <= (SELECT seq-32 FROM heads WHERE scope=?) ORDER BY retired,hash LIMIT 64`)
      .all(scope, now - grace, scope).map(row => row.hash);
  });
}

const { promisify } = require('node:util');
const gzip = promisify(require('node:zlib').gzip);
const gunzip = promisify(require('node:zlib').gunzip);
const fs = require('node:fs/promises');

async function historyDirectory(root, create) {
  const dir = path.join(root, 'history');
  if (create) await fs.mkdir(dir, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e; });
  if (!(await fs.lstat(dir)).isDirectory()) throw new Error('Invalid journal archive directory');
  return dir;
}

// Each pack can be extracted with standard gzip and JSON tools. Re-read the
// durable pack and verify every original byte before retiring any loose file.
async function pack(root, rows, revision, readRegular) {
  const dir = await historyDirectory(root, true);
  const entries = Object.fromEntries(rows.map(({hash, data}) => [hash, data.toString('utf8')]));
  const bytes = await gzip(JSON.stringify(entries));
  const name = revision(bytes) + '.json.gz';
  const file = path.join(dir, name);
  let fd;
  try {
    fd = await fs.open(file, 'wx', 0o600);
    await fd.writeFile(bytes);
    await fd.sync();
  } catch (error) {
    if (fd || error.code !== 'EEXIST') throw error;
  } finally {
    await fd?.close();
  }
  const saved = await unpack(root, name, revision, readRegular);
  for (const {hash} of rows) {
    if (typeof saved[hash] !== 'string' || revision(saved[hash]) !== hash) throw new Error('Archive verification failed');
  }
  return file;
}

async function unpack(root, name, revision, readRegular) {
  const dir = await historyDirectory(root, false);
  const file = path.join(dir, name);
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error('Invalid archive');
  const bytes = await readRegular(file);
  if (!bytes || name !== revision(bytes) + '.json.gz') throw new Error('Incomplete archive');
  return JSON.parse(await gunzip(bytes, { maxOutputLength: 16 * 1024 * 1024 }));
}

// Used only if a rollback or a delayed cloud update needs a retired part.
async function recover(root, hash, revision, readRegular) {
  const dir = await historyDirectory(root, false);
  for (const name of (await fs.readdir(dir)).sort()) {
    if (!/^[a-f0-9]{64}\.json\.gz$/.test(name)) continue;
    try {
      const text = (await unpack(root, name, revision, readRegular))[hash];
      if (typeof text === 'string' && revision(text) === hash) return Buffer.from(text);
    } catch { /* A different pack may still contain the requested bytes. */ }
  }
  return null;
}

module.exports = { open, store, observe, grace, pack, recover };
