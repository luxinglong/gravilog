const { BrowserWindow, dialog, ipcMain } = require('electron');
const { createHash, randomUUID } = require('node:crypto');
const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');

function registerSyncDirectory(entry, profile, { showPath = false } = {}) {
  const settings = path.join(profile, 'sync-directory.json');
  let linked;
  let candidate;

  function handle(action, operation) {
    ipcMain.handle(`diary-sync:${action}`, (event, ...args) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent || frame.url !== entry) throw new Error('Invalid sync request');
      return operation(event, ...args);
    });
  }

  function selectedLink(id) {
    if (candidate?.id === id) return candidate;
    if (!linked || linked.id !== id) throw new Error('Sync directory has changed');
    return linked;
  }

  async function activeRoot(id) {
    const link = selectedLink(id);
    const stat = await fs.lstat(link.root);
    if (await fs.realpath(link.root) !== link.root || !stat.isDirectory() || stat.dev !== link.dev || stat.ino !== link.ino) {
      throw new Error('Sync directory has moved or been replaced');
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

  async function readRegular(file) {
    let handle;
    try {
      const beforeOpen = showPath ? await fs.lstat(file) : null;
      if (beforeOpen && !beforeOpen.isFile()) throw new Error('Expected a regular diary file');
      handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const opened = await handle.stat();
      if (!opened.isFile() || (beforeOpen && (beforeOpen.dev !== opened.dev || beforeOpen.ino !== opened.ino))) {
        throw new Error('Expected a regular diary file');
      }
      return await handle.readFile();
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    } finally {
      await handle?.close();
    }
  }

  function revision(data) {
    return data === null ? null : createHash('sha256').update(data).digest('hex');
  }

  async function atomicWrite(file, data, beforeRename) {
    const temp = path.join(path.dirname(file), `.gravilog-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temp, data, { flag: 'wx', mode: 0o600 });
      if (beforeRename) await beforeRename();
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }

  function describe(link) {
    return { id: link.id, name: path.basename(link.root) || link.root, ...(showPath ? { displayPath: link.root } : {}) };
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
    return { ...describe(candidate), existing: showPath ? !!data?.length : sameDirectory || data !== null };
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
    if (showPath && relative === 'diary.json' && data?.length === 0) {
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
      if (relative === 'diary.json' && !await unchanged()) throw conflict;
    }).catch(error => {
      if (error !== conflict) throw error;
      changed = true;
    });
    return { changed, revision: relative === 'diary.json' ? revision(data) : undefined };
  });
}

module.exports = { registerSyncDirectory };
