const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Readable } = require('node:stream');
const { windowsUpdater } = require('../desktop/windows-update.cjs');

const bytes = Buffer.from('verified setup fixture');
const name = 'Gravilog-Setup-x64.exe';
const url = 'https://github.com/luxinglong/gravilog/releases/download/v0.2.18/' + name;
const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-test-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

function fixture(body = bytes, redirect = null) {
  const app = {
    getVersion: () => '0.2.17', quit: vi.fn(),
    getPath: key => key === 'exe' ? path.join(root, 'current app', 'Gravilog.exe') : root,
  };
  const source = { webContents: { send: vi.fn() }, isDestroyed: () => false, setProgressBar: vi.fn() };
  const launch = vi.fn(() => {
    const child = new EventEmitter();
    child.unref = vi.fn();
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const asset = { name, browser_download_url: url, size: bytes.length, digest, state: 'uploaded' };
  const net = {
    fetch: async () => ({ ok: true, json: async () => [{ tag_name: 'v0.2.18', assets: [asset] }] }),
    request: options => {
      expect(options).toMatchObject({ url, redirect: 'manual', credentials: 'omit' });
      const request = new EventEmitter();
      request.abort = () => request.emit('abort');
      request.followRedirect = () => request.emit('response', Object.assign(Readable.from([body]), { statusCode: 200 }));
      request.end = () => redirect ? request.emit('redirect', 302, 'GET', redirect) : request.followRedirect();
      return request;
    },
  };
  return { updater: windowsUpdater(app, net, launch), source, app, launch };
}

test('only verified downloads launch the visible unattended installer in the current directory', async () => {
  const { updater, source, launch, app } = fixture(bytes, 'https://release-assets.githubusercontent.com/file');
  await expect(updater.install(source)).rejects.toThrow();
  expect(await updater.check()).toEqual({ version: '0.2.18', size: bytes.length });
  const downloading = updater.download(source);
  await expect(updater.download(source)).rejects.toThrow(/progress/);
  await downloading;
  expect(source.webContents.send.mock.calls.map(([, data]) => data.phase)).toEqual(['downloading', 'verifying']);
  expect(source.setProgressBar).toHaveBeenLastCalledWith(-1);
  await updater.install(source);
  expect(launch).toHaveBeenCalledOnce();
  const [file, args, options] = launch.mock.calls[0];
  expect(await fs.readFile(file)).toEqual(bytes);
  expect(args).toContain('/SILENT');
  expect(args).toContain('/NORESTART');
  expect(args).toContain('/GRAVILOGPID=' + process.pid);
  expect(args).toContain('/DIR=' + path.join(root, 'current app'));
  expect(options.detached).toBe(true);
  expect(app.quit).toHaveBeenCalledOnce();
});

test.each([
  [Buffer.alloc(bytes.length), null],
  [bytes.subarray(1), null],
  [Buffer.concat([bytes, bytes]), null],
  [bytes, 'https://example.com/Gravilog.exe'],
  [bytes, 'http://github.com/example'],
  [bytes, 'https://other@github.com/example'],
])('rejects corrupt data and foreign redirects %#', async (body, redirect) => {
  const { updater, source, launch } = fixture(body, redirect);
  await updater.check();
  await expect(updater.download(source)).rejects.toThrow();
  await expect(updater.install(source)).rejects.toThrow();
  expect(launch).not.toHaveBeenCalled();
  expect(await fs.readdir(root)).toEqual([]);
});

test('a changed staged installer cannot launch or close the diary', async () => {
  const { updater, source, app, launch } = fixture();
  await updater.check();
  await updater.download(source);
  const cache = path.join(root, 'update-cache');
  await fs.writeFile(path.join(cache, (await fs.readdir(cache))[0], name), 'changed');
  await expect(updater.install(source)).rejects.toThrow(/Invalid staged/);
  expect(launch).not.toHaveBeenCalled();
  expect(app.quit).not.toHaveBeenCalled();
});
