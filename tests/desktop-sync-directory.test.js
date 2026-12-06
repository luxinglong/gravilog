const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const desktopModule = path.join(__dirname, '..', 'desktop', 'sync-directory.cjs');
const entry = 'gravilog-preview://app/index.html';

async function setupDesktop(profile, directory) {
  const handlers = new Map();
  const electron = {
    BrowserWindow: { fromWebContents: () => null },
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [directory] }) },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
  };
  const module = { exports: {} };
  const source = await fs.readFile(desktopModule, 'utf8');
  vm.runInNewContext(source, {
    require: name => name === 'electron' ? electron : require(name), module, Uint8Array,
  }, { filename: desktopModule });
  module.exports.registerSyncDirectory(entry, profile);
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
