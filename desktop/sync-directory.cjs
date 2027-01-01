const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { createHash, randomUUID } = require('node:crypto');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const temporaryWindowsErrors = new Set(['EBUSY', 'EACCES', 'EPERM', 'EAGAIN']);
const windowsRetryDelays = [120, 300, 650, 1200];

function registerSyncDirectory(entry, profile, { windows = false } = {}) {
  const settings = path.join(profile, 'sync-directory.json');
  let linked;
  let candidate;

  async function withRetry(operation) {
    for (const delay of windows ? windowsRetryDelays : []) {
      try {
        return await operation();
      } catch (error) {
        if (!temporaryWindowsErrors.has(error.code)) throw error;
        await wait(delay);
      }
    }
    return operation();
  }

  function explainFailure(error) {
    const code = error.code;
    let message;
    if (code === 'EDIRCHANGED') {
      message = '同步目录的位置或标识已改变。请核对后重新选择原目录。';
    } else if (code === 'ENOENT') {
      message = '暂时找不到同步目录或文件。请检查云盘是否已连接。';
    } else if (code === 'ENOSPC') {
      message = '电脑存储空间不足，无法写入日记。';
    } else if (temporaryWindowsErrors.has(code)) {
      message = '同步文件仍被占用或访问权限不足。请检查云盘和目录权限后重试。';
    } else {
      message = '无法访问同步文件。请确认云盘已连接，日记文件已下载到本机。';
    }
    return /^E[A-Z]+$/.test(code || '') ? `${message}（${code}）` : message;
  }

  function handle(action, operation) {
    ipcMain.handle(`diary-sync:${action}`, async (event, ...args) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent || frame.url !== entry) throw new Error('Invalid sync request');
      try {
        return await operation(event, ...args);
      } catch (error) {
        // Electron drops error.code when an IPC invocation rejects. Send only
        // safe diagnostics, never a filesystem path or journal contents.
        if (action === 'parts' || action === 'read' || action === 'revision') {
          const { code } = error;
          if (action === 'parts') {
            if (code === 'ENOENT') return { error: '日记分片尚未下载完成。请等待云盘同步 parts 文件夹后重试。' };
            if (code === 'EPARTINVALID') return { error: '日记分片校验失败。请确认云盘同步完成后重试，原文件已保留。' };
            if (code === 'EPARTCHANGED') return { error: '读取时日记分片仍在变化。请稍后重试。' };
          }
          if (code) return { error: explainFailure(error), retryable: code !== 'EDIRCHANGED' && code !== 'ENOSPC' };
        }
        if (!windows || !['read', 'write'].includes(action)) throw error;
        return { error: explainFailure(error) };
      }
    });
  }

  function selectedLink(id) {
    if (candidate?.id === id) return candidate;
    if (!linked || linked.id !== id) throw new Error('Sync directory has changed');
    return linked;
  }

  async function activeRoot(id) {
    const link = selectedLink(id);
    const canonical = await withRetry(() => fs.realpath(link.root));
    const stat = await withRetry(() => fs.lstat(link.root));
    const samePath = windows ? canonical.toLowerCase() === link.root.toLowerCase() : canonical === link.root;
    if (!samePath || !stat.isDirectory() || stat.dev !== link.dev || stat.ino !== link.ino) {
      throw Object.assign(new Error('Sync directory has moved or been replaced'), { code: 'EDIRCHANGED' });
    }
    return link.root;
  }

  const partPath = /^parts\/([a-f0-9]{64})\.json$/;
  async function filePath(root, relative, create) {
    if (relative === 'diary.json') return path.join(root, relative);
    if (typeof relative !== 'string' || !partPath.test(relative) && !/^resources\/[\w-]+\/(preview\.png|scene\.excalidraw\.json)$/.test(relative)) {
      throw new Error('Invalid diary resource path');
    }
    const parts = relative.split('/');
    let directory = root;
    for (const part of parts.slice(0, -1)) {
      directory = path.join(directory, part);
      if (create) await fs.mkdir(directory).catch(error => { if (error.code !== 'EEXIST') throw error; });
      if (!(await fs.lstat(directory)).isDirectory()) throw new Error('Invalid diary resource directory');
    }
    return path.join(directory, parts.at(-1));
  }

  async function readRegularOnce(file) {
    let handle;
    try {
      const beforeOpen = windows ? await fs.lstat(file) : null;
      if (beforeOpen && !beforeOpen.isFile()) throw new Error('Expected a regular diary file');
      handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const opened = await handle.stat();
      if (!opened.isFile()) throw new Error('Expected a regular diary file');
      if (beforeOpen && (beforeOpen.dev !== opened.dev || beforeOpen.ino !== opened.ino)) {
        throw Object.assign(new Error('File changed while opening'), { code: 'EBUSY' });
      }
      return await handle.readFile();
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    } finally {
      await handle?.close();
    }
  }

  function readRegular(file) {
    return withRetry(() => readRegularOnce(file));
  }

  function revision(data) {
    return data === null ? null : createHash('sha256').update(data).digest('hex');
  }

  async function atomicWrite(file, data, beforeRename) {
    const temp = path.join(path.dirname(file), `.gravilog-${randomUUID()}.tmp`);
    let replaced = false;
    try {
      await fs.writeFile(temp, data, { flag: 'wx', mode: 0o600 });
      await withRetry(async () => {
        if (beforeRename) await beforeRename();
        await fs.rename(temp, file);
      });
      replaced = true;
    } finally {
      if (!replaced) {
        await fs.rm(temp, { force: true }).catch(error => console.warn('Unable to remove a sync temporary file', error));
      }
    }
  }

  function describe(link) {
    return { id: link.id, name: path.basename(link.root) || link.root, displayPath: link.root };
  }

  handle('restore', async () => {
    if (linked) return describe(linked);
    const data = await readRegular(settings);
    if (data === null) return null;
    linked = { ...JSON.parse(data), id: randomUUID() };
    return describe(linked);
  });

  handle('choose', async (event) => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: '选择日记同步目录', properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled) return null;
    const root = await fs.realpath(result.filePaths[0]);
    const { dev, ino } = await fs.stat(root);
    const sameDirectory = linked?.root === root;
    const data = await readRegular(path.join(root, 'diary.json'));
    if (!data?.length && (await fs.readdir(root)).some(name => name.toLowerCase() === 'parts')) {
      throw new Error('Journal index is still syncing');
    }
    candidate = { root, dev, ino, id: randomUUID() };
    return { ...describe(candidate), existing: windows ? !!data?.length : sameDirectory || data !== null };
  });

  handle('journal-copy', async (_event, id, expected) => {
    const source = await activeRoot(id);
    if (!expected || revision(await readRegular(path.join(source, 'diary.json'))) !== expected) {
      throw new Error('Source diary has changed');
    }
    // Exclusive creation leaves an earlier copy, even an interrupted one, untouched.
    const root = path.join(source, 'Gravilog 2-' + randomUUID().slice(0, 8));
    await fs.mkdir(root, { mode: 0o700 });
    const { dev, ino } = await fs.lstat(root);
    candidate = { root, dev, ino, id: randomUUID() };
    return describe(candidate);
  });

  handle('revision', async (_event, id) =>
    revision(await readRegular(path.join(await activeRoot(id), 'diary.json'))));

  handle('remember', async (_event, id) => {
    await activeRoot(id);
    const record = selectedLink(id);
    const { root, dev, ino } = record;
    await atomicWrite(settings, JSON.stringify({ root, dev, ino }));
    resourceStamps.clear();
    linked = record;
    if (candidate?.id === id) candidate = null;
  });

  // Cache escaped fragments for a single linked diary. Every checkpoint
  // still replaces one complete, independently readable V1 recovery file.
  // Clearing a synced draft can leave the immutable in-memory base intact.
  let recoveryBase;
  if (windows) handle('recovery-blocks', async (_event, id, change) => {
    const key = scopeKey(id);
    const { base, start, tail, insert, meta } = change;
    if (base !== null && (recoveryBase?.id !== id || recoveryBase.version !== base)) return null;
    const previous = base === null ? [] : recoveryBase.parts;
    if (![start, tail].every(n => Number.isSafeInteger(n) && n >= 0) ||
        start + tail > previous.length || !Array.isArray(insert) ||
        !meta || typeof meta !== 'object' || Array.isArray(meta) || 'doc' in meta) {
      throw new Error('Invalid recovery range');
    }
    const { Buffer } = require('node:buffer');
    const parts = previous.slice(0, start);
    for (const html of insert) {
      if (typeof html !== 'string') throw new Error('Invalid recovery block');
      const escaped = JSON.stringify(html).slice(1, -1);
      parts.push(escaped.length > 8192 ? Buffer.from(escaped) : escaped);
    }
    for (let i = previous.length - tail; i < previous.length; i++) parts.push(previous[i]);

    // Stream cached image buffers directly instead of building a second
    // full UTF-16 document and encoding it on Electron's UI thread.
    function* chunks() {
      let text = JSON.stringify(meta).slice(0, -1) + (Object.keys(meta).length ? ',' : '') + '"doc":"';
      for (const part of parts) {
        if (typeof part === 'string') {
          text += part;
          if (text.length < 65536) continue;
        }
        if (text) yield Buffer.from(text);
        text = '';
        if (typeof part !== 'string') yield part;
      }
      yield Buffer.from(text + '"}');
    }
    await atomicWrite(path.join(profile, `sync-draft-${key}.json`), chunks());
    const version = randomUUID();
    recoveryBase = { id, version, parts };
    return version;
  });

  handle('recovery', async (_event, id, snapshot) => {
    const key = scopeKey(id);
    const file = path.join(profile, `sync-draft-${key}.json`);
    if (snapshot === null) return fs.rm(file, { force: true });
    if (snapshot !== undefined) {
      if (typeof snapshot.doc !== 'string') throw new Error('Invalid recovery draft');
      recoveryBase = null;
      return atomicWrite(file, JSON.stringify(snapshot));
    }
    const data = await readRegular(file);
    return data === null ? null : JSON.parse(data);
  });

  handle('read', async (_event, id, relative) => {
    const root = await activeRoot(id);
    const file = await filePath(root, relative, false);
    const data = await readRegular(file);
    if (data === null && partPath.test(relative)) {
      // Displaced desktop receipts can name a retired part. Recover its
      // value for conflict review without republishing a superseded index.
      const hash = partPath.exec(relative)[1];
      const archived = await require('./journal-db.cjs').recover(root, hash, revision, readRegular).catch(() => null);
      if (archived) return { data: archived };
    }
    if (data && partPath.test(relative)) {
      if (revision(data) !== partPath.exec(relative)[1]) throw new Error('Journal part failed verification');
      resourceStamps.set(file, await resourceStamp(file));
    }
    if (windows && relative === 'diary.json' && data?.length === 0) {
      return { data: null, revision: revision(data) };
    }
    return { data, revision: relative === 'diary.json' ? revision(data) : undefined };
  });

  // Bound filesystem concurrency, preserving the caller's order.
  async function mapResources(items, operation) {
    const result = [];
    for (let i = 0; i < items.length; i += 8) {
      result.push(...await Promise.all(items.slice(i, i + 8).map(operation)));
    }
    return result;
  }

  // Only reuse resources verified previously in this session.
  // Recheck file identity and timestamps so removed or changed files are repaired.
  const resourceStamps = new Map();
  async function resourceStamp(file) {
    const stat = await withRetry(() => fs.lstat(file, { bigint: true }));
    if (!stat.isFile()) throw new Error('Expected a regular diary resource');
    return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
  }
  handle('resources', async (_event, id, paths) => {
    const root = await activeRoot(id);
    const active = new Set(paths.map(relative => path.join(root, relative)));
    for (const key of resourceStamps.keys()) {
      if (!active.has(key)) resourceStamps.delete(key);
    }
    const unchanged = await mapResources(paths, async relative => {
      const key = path.join(root, relative);
      if (!resourceStamps.has(key)) return;
      try {
        const file = await filePath(root, relative, false);
        if (resourceStamps.get(key) === await resourceStamp(file)) return relative;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    });
    return unchanged.filter(Boolean);
  });

  // Directory sync can deliver a new index before its parts, or remove an
  // old part independently. Never publish a root referencing unverified data.
  async function verifyJournalParts(root, data) {
    const decoder = require('node:buffer').Buffer;
    if (!decoder.from(data.subarray(0, 80)).toString().includes('gravilog-journal')) return;
    const index = JSON.parse(decoder.from(data).toString('utf8'));
    if (index.format !== 'gravilog-journal') return;
    if (!Array.isArray(index.parts) || index.parts.length > 16384) throw new Error('Invalid journal');
    await mapResources(index.parts, async ref => {
      const relative = 'parts/' + ref.hash + '.json';
      if (!partPath.test(relative)) throw new Error('Invalid journal part');
      const file = await filePath(root, relative, false);
      const stamp = await resourceStamp(file);
      if (resourceStamps.get(file) === stamp) return;
      const content = await readRegular(file);
      if (!content || content.length !== ref.size || revision(content) !== ref.hash || await resourceStamp(file) !== stamp) throw new Error('Damaged journal part');
      resourceStamps.set(file, stamp);
    });
  }

  function scopeKey(id) {
    const { root, dev, ino } = selectedLink(id);
    return revision(JSON.stringify([root, dev, ino]));
  }

  // A cache failure must leave the normal verified file reader available.
  function journalDatabase() {
    try { return require('./journal-db.cjs').open(profile); }
    catch { return null; }
  }

  async function recoverMissing(root, file, hash) {
    const bytes = await require('./journal-db.cjs').recover(root, hash, revision, readRegular);
    if (!bytes) throw Object.assign(new Error('Missing journal part'), { code: 'ENOENT' });
    // Never replace a file that arrived while the archive was being read.
    const temp = path.join(path.dirname(file), '.gravilog-' + randomUUID() + '.tmp');
    await fs.writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
    try {
      // A cloud download may have won the race. Verify its bytes below too.
      await fs.link(temp, file).catch(error => { if (error.code !== 'EEXIST') throw error; });
    } finally {
      await fs.rm(temp, { force: true });
    }
  }

  handle('parts', async (_event, id, refs) => {
    const root = await activeRoot(id);
    if (!Array.isArray(refs) || refs.length > 64) throw new Error('Invalid journal request');
    const scope = scopeKey(id);
    const db = journalDatabase();
    let lookup;
    try {
      try { lookup = db?.prepare('SELECT bytes FROM cache WHERE scope=? AND hash=? AND stamp=?'); }
      catch { /* Fall through to files. */ }
      const rows = [];
      let total = 0;
      const result = [];
      for (const { hash, size } of refs) {
        const relative = 'parts/' + hash + '.json';
        if (!partPath.test(relative) || !Number.isSafeInteger(size) || size <= 0 || (total += size) > 67108864)
          throw new Error('Invalid journal reference');
        const file = await filePath(root, relative, false);
        let stamp;
        try { stamp = await resourceStamp(file); }
        catch (e) {
          if (e.code !== 'ENOENT') throw e;
          // Only rehydrate parts actually referenced by the current disk index.
          const index = JSON.parse(await readRegular(path.join(root, 'diary.json')));
          if (!validRoot(index) || !index.parts.some(ref => ref.hash === hash && ref.size === size)) throw e;
          await recoverMissing(root, file, hash);
          stamp = await resourceStamp(file);
        }
        let data;
        try { data = lookup?.get(scope, hash, stamp)?.bytes; } catch { /* cache miss */ }
        if (!data || data.length !== size || revision(data) !== hash) {
          // Downloading a placeholder can itself change ctime. Repeat the
          // read under the new stamp, never cache bytes from the previous one.
          for (let attempt = 0; ; attempt++) {
            data = await readRegular(file);
            if (!data) throw Object.assign(new Error('Missing journal part'), { code: 'ENOENT' });
            const after = await resourceStamp(file);
            if (after === stamp) break;
            if (attempt) throw Object.assign(new Error('Unstable journal part'), { code: 'EPARTCHANGED' });
            stamp = after;
          }
          if (data.length !== size || revision(data) !== hash)
            throw Object.assign(new Error('Journal part failed verification'), { code: 'EPARTINVALID' });
          rows.push([hash, stamp, data]);
        }
        result.push(data);
        resourceStamps.set(file, stamp);
      }
      try { if (db) require('./journal-db.cjs').store(db, scope, rows); } catch { /* optional cache */ }
      return result;
    } finally {
      db?.close();
    }
  });

  function validRoot(index) {
    if (index?.format !== 'gravilog-journal' || index.version !== 3 || !/^[a-f0-9]{32}$/.test(index.journal) ||
        !Array.isArray(index.parents) || index.parents.length > 32 || !Array.isArray(index.parts) ||
        index.parts.length < 3 || index.parts.length > 16384) return false;
    const { checksum, ...plain } = index;
    let size = 0;
    return revision(JSON.stringify(plain)) === checksum && index.parents.every(hash => /^[a-f0-9]{64}$/.test(hash)) &&
      index.parts.every(ref => /^[a-f0-9]{64}$/.test(ref.hash) && Number.isSafeInteger(ref.size) &&
        ref.size > 0 && (size += ref.size) <= 67108864);
  }

  let maintenance;
  async function maintain(id, expected) {
    const root = await activeRoot(id);
    const scope = scopeKey(id);
    const source = path.join(root, 'diary.json');
    const draft = path.join(profile, 'sync-draft-' + scope + '.json');
    const data = await readRegular(source);
    if (!data || linked?.id !== id || revision(data) !== expected) return;
    const index = JSON.parse(data);
    if (!validRoot(index)) return;
    const db = journalDatabase();
    if (!db) return;
    try {
      const journal = require('./journal-db.cjs');
      const hashes = journal.observe(db, scope, index);
      if (!hashes.length) return;
      const safe = async () => {
        if (linked?.id !== id || await activeRoot(id) !== root || await readRegular(draft) !== null) return false;
        const names = await fs.readdir(root);
        if (names.some(name => name !== 'diary.json' && /\.json$/i.test(name))) return false;
        return revision(await readRegular(source)) === expected;
      };
      if (!await safe()) return;
      await verifyJournalParts(root, data);
      const live = new Set(index.parts.map(ref => ref.hash));
      const rows = [];
      let total = 0;
      const forget = db.prepare('DELETE FROM inventory WHERE scope=? AND hash=? AND retired IS NOT NULL');
      for (const hash of hashes) {
        if (live.has(hash) || !/^[a-f0-9]{64}$/.test(hash)) continue;
        const relative = 'parts/' + hash + '.json';
        const file = await filePath(root, relative, false);
        const stat = await fs.lstat(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
        if (!stat) { forget.run(scope, hash); continue; }
        if (!stat.isFile() || stat.nlink !== 1 || stat.mtimeMs > Date.now() - journal.grace || stat.size > 4194304) continue;
        if (total + stat.size > 4194304) break;
        const stamp = await resourceStamp(file);
        const content = await readRegular(file);
        if (revision(content) !== hash) continue;
        total += stat.size;
        rows.push({ file, relative, stamp, hash, data: content });
      }
      if (!rows.length || !await safe()) return;
      const pack = await journal.pack(root, rows, revision, readRegular);
      const packStamp = await resourceStamp(pack);
      for (const { hash, relative, file, stamp } of rows) {
        if (!await safe() || await resourceStamp(pack) !== packStamp ||
            await filePath(root, relative, false) !== file || await resourceStamp(file) !== stamp) return;
        await fs.unlink(file);
        resourceStamps.delete(file);
        forget.run(scope, hash);
      }
    } finally {
      db.close();
    }
  }
  handle('maintain', async (_event, id, expected) => {
    if (maintenance) return;
    maintenance = maintain(id, expected);
    try { await maintenance; } finally { maintenance = null; }
  });

  handle('write', async (_event, id, relative, data, expected) => {
    await maintenance?.catch(() => {});
    const root = await activeRoot(id);
    if (!(data instanceof Uint8Array)) throw new Error('Invalid diary data');
    const unchanged = async () => {
      await activeRoot(id);
      return revision(await readRegular(path.join(root, 'diary.json'))) === expected;
    };
    const file = await filePath(root, relative, true);
    if (relative === 'diary.json') await verifyJournalParts(root, data);
    if (relative !== 'diary.json') {
      const previous = await readRegular(file);
      if (partPath.test(relative) && (revision(data) !== partPath.exec(relative)[1] || previous && !previous.equals(data))) {
        throw new Error('Invalid or damaged immutable journal part');
      }
      if (previous?.equals(data)) {
        resourceStamps.set(file, await resourceStamp(file));
        return { changed: false };
      }
      if (!await unchanged()) return { changed: true };
    }
    let changed = false;
    const conflict = new Error('Diary changed');
    await atomicWrite(file, data, async () => {
      if (!await unchanged()) throw conflict;
    }).catch(error => {
      if (error !== conflict) throw error;
      changed = true;
    });
    if (relative !== 'diary.json') resourceStamps.set(file, await resourceStamp(file));
    if (changed) return { changed: true };
    return { changed: false, revision: relative === 'diary.json' ? revision(data) : undefined };
  });
}

// Electron does not wait for asynchronous beforeunload work. Hold the native
// close event until the renderer has flushed the editor and its write queue.
function guardDiaryClose(window, entry) {
  let closing = false;
  let approved = false;
  let quitting = false;
  const onQuit = () => { quitting = true; };
  app.on('before-quit', onQuit);
  window.once('closed', () => app.removeListener('before-quit', onQuit));
  window.on('close', async event => {
    if (approved || window.webContents.getURL() !== entry || window.webContents.isCrashed()) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    try {
      approved = await window.webContents.executeJavaScript(
        'typeof prepareDiaryClose !== "function" || prepareDiaryClose()'
      );
    } catch (error) {
      console.error('无法确认日记保存状态', error);
    }
    if (window.isDestroyed()) return;
    closing = false;
    if (approved) {
      if (quitting) app.quit();
      else window.close();
    } else {
      quitting = false;
      dialog.showErrorBox('日记尚未保存', '已取消关闭。请检查存储空间和同步目录，处理未保存的修改后重试。');
    }
  });
}

module.exports = { registerSyncDirectory, guardDiaryClose };
