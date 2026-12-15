const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const desktopModule = path.join(__dirname, '..', 'desktop', 'sync-directory.cjs');
const entry = 'gravilog-preview://app/index.html';

async function setupDesktop(profile, directory, { windows, filesystem = fs } = {}) {
  const handlers = new Map();
  const electron = {
    BrowserWindow: { fromWebContents: () => null },
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [directory] }) },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
  };
  const module = { exports: {} };
  const source = await fs.readFile(desktopModule, 'utf8');
  vm.runInNewContext(source, {
    require: name => {
      if (name === 'electron') return electron;
      if (name === 'node:fs/promises') return filesystem;
      if (name === 'node:timers/promises') return { setTimeout: async () => {} };
      return require(name);
    }, module, Uint8Array,
  }, { filename: desktopModule });
  module.exports.registerSyncDirectory(entry, profile, { windows });
  return (action, ...args) => handlers.get(`diary-sync:${action}`)({ senderFrame: { url: entry } }, ...args);
}

test('remembers the selected directory across restarts and refuses to write over a newer diary', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-sync-'));
  try {
    const file = path.join(directory, 'diary.json');
    await fs.writeFile(file, '{"doc":"first"}');
    const first = await setupDesktop(profile, directory);
    expect(await first('restore')).toBeNull();
    const chosen = await first('choose');
    await first('remember', chosen.id);

    const restarted = await setupDesktop(profile, directory);
    const restored = await restarted('restore');
    expect(restored.name).toBe(path.basename(directory));
    expect(chosen.displayPath).toBe(await fs.realpath(directory));
    expect(restored.displayPath).toBe(chosen.displayPath);
    expect(restored.id).not.toBe(chosen.id);
    const { data, revision } = await restarted('read', restored.id, 'diary.json');
    expect(data.toString()).toBe('{"doc":"first"}');

    await fs.writeFile(file, '{"doc":"changed on another device"}');
    const attempted = Buffer.from('{"doc":"local draft"}');
    expect(await restarted('write', restored.id, 'diary.json', attempted, revision)).toEqual({ changed: true });
    expect(await fs.readFile(file, 'utf8')).toBe('{"doc":"changed on another device"}');

    await fs.unlink(file);
    expect(await restarted('read', restored.id, 'diary.json')).toEqual({ data: null, revision: null });
    expect(await restarted('write', restored.id, 'diary.json', attempted, revision)).toEqual({ changed: true });
    await expect(fs.stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});


test.each([false, true])('Windows retries a locked diary without overwriting a concurrent edit (%s)', async (remoteEdit) => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-win-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-win-sync-'));
  const file = path.join(await fs.realpath(directory), 'diary.json');
  let attempts = 0;
  try {
    await fs.writeFile(file, '{"doc":"original"}');
    const filesystem = { ...fs, async rename(from, to) {
      if (to === file && ++attempts === 1) {
        if (remoteEdit) await fs.writeFile(file, '{"doc":"new remote version"}');
        throw Object.assign(new Error('File is locked'), { code: 'EPERM' });
      }
      return fs.rename(from, to);
    } };
    const ipc = await setupDesktop(profile, directory, { windows: true, filesystem });
    const selected = await ipc('choose');
    await ipc('remember', selected.id);
    const { revision } = await ipc('read', selected.id, 'diary.json');
    const result = await ipc('write', selected.id, 'diary.json', Buffer.from('{"doc":"my edit"}'), revision);
    expect(result.changed).toBe(remoteEdit);
    expect(attempts).toBe(remoteEdit ? 1 : 2);
    expect(await fs.readFile(file, 'utf8')).toBe(remoteEdit ? '{"doc":"new remote version"}' : '{"doc":"my edit"}');
    expect(await fs.readdir(directory)).toEqual(['diary.json']);
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('keeps drafts across restarts and revalidates unchanged resources before skipping writes', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-sync-'));
  try {
    const api = await setupDesktop(profile, directory);
    const { id } = await api('choose');
    await api('remember', id);
    const draft = { doc: '<p>未同步日记</p>', stats: { '2026-12-15': 5 } };
    await api('recovery', id, draft);
    const restarted = await setupDesktop(profile, directory);
    const link = await restarted('restore');
    expect(await restarted('recovery', link.id)).toEqual(draft);
    await restarted('recovery', link.id, null);
    expect(await restarted('recovery', link.id)).toBeNull();

    const relative = 'resources/canvas_1-aabb/preview.png';
    const file = path.join(directory, relative);
    const check = () => restarted('resources', link.id, [relative]);
    expect(await check()).toEqual([]);
    const data = Buffer.from('preview');
    await restarted('write', link.id, relative, data, null);
    expect(await check()).toEqual([relative]);
    await fs.writeFile(file, 'other content');
    expect(await check()).toEqual([]);
    await restarted('write', link.id, relative, data, null);
    expect(await fs.readFile(file, 'utf8')).toBe('preview');
    await fs.unlink(file);
    expect(await check()).toEqual([]);
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});
