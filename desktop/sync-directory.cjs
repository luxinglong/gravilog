const { BrowserWindow, dialog, ipcMain } = require('electron');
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
    if (code === 'EDIRCHANGED' || code === 'ENOENT') {
      message = '同步目录已移动或当前不可访问。请检查 OneDrive 后重新打开原目录。';
    } else if (code === 'ENOSPC') {
      message = '电脑存储空间不足，无法写入日记。';
    } else if (temporaryWindowsErrors.has(code)) {
      message = '同步文件仍被占用或写入权限不足。请等待 OneDrive 同步完成，并关闭可能占用日记文件的程序。';
    } else {
      message = '无法访问同步文件。请检查 OneDrive 是否正在运行，并确认日记文件已下载到此设备。';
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
        if (!windows || !['read', 'write'].includes(action)) throw error;
        console.error(`Windows diary ${action} failed`, error);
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

  async function filePath(root, relative, create) {
    if (relative === 'diary.json') return path.join(root, relative);
    if (typeof relative !== 'string' || !/^resources\/[\w-]+\/(preview\.png|scene\.excalidraw\.json)$/.test(relative)) {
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
    candidate = { root, dev, ino, id: randomUUID() };
    return { ...describe(candidate), existing: windows ? !!data?.length : sameDirectory || data !== null };
  });

  handle('remember', async (_event, id) => {
    await activeRoot(id);
    const record = selectedLink(id);
    const { root, dev, ino } = record;
    await atomicWrite(settings, JSON.stringify({ root, dev, ino }));
    linked = record;
    if (candidate?.id === id) candidate = null;
  });

  handle('recovery', async (_event, id, snapshot) => {
    const { root, dev, ino } = selectedLink(id);
    const key = revision(JSON.stringify([root, dev, ino]));
    const file = path.join(profile, `sync-draft-${key}.json`);
    if (snapshot === null) return fs.rm(file, { force: true });
    if (snapshot !== undefined) {
      if (typeof snapshot.doc !== 'string') throw new Error('Invalid recovery draft');
      return atomicWrite(file, JSON.stringify(snapshot));
    }
    const data = await readRegular(file);
    return data === null ? null : JSON.parse(data);
  });

  handle('read', async (_event, id, relative) => {
    const root = await activeRoot(id);
    const data = await readRegular(await filePath(root, relative, false));
    if (windows && relative === 'diary.json' && data?.length === 0) {
      return { data: null, revision: revision(data) };
    }
    return { data, revision: relative === 'diary.json' ? revision(data) : undefined };
  });

  handle('write', async (_event, id, relative, data, expected) => {
    const root = await activeRoot(id);
    if (!(data instanceof Uint8Array)) throw new Error('Invalid diary data');
    const unchanged = async () => {
      await activeRoot(id);
      return revision(await readRegular(path.join(root, 'diary.json'))) === expected;
    };
    if (!await unchanged()) return { changed: true };
    const file = await filePath(root, relative, true);
    const previous = await readRegular(file);
    if (relative !== 'diary.json' && previous?.equals(data)) return { changed: false };
    let changed = false;
    const conflict = new Error('Diary changed');
    await atomicWrite(file, data, async () => {
      if (!await unchanged()) throw conflict;
    }).catch(error => {
      if (error !== conflict) throw error;
      changed = true;
    });
    return { changed, revision: relative === 'diary.json' ? revision(data) : undefined };
  });
}

module.exports = { registerSyncDirectory };
