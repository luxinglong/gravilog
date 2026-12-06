const { app, BrowserWindow, dialog, ipcMain, Menu, net } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { constants, createWriteStream, rmSync } = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { promisify } = require('node:util');
const releaseNotes = require('./release-notes.json');

const exec = promisify(execFile);
const repository = 'luxinglong/gravilog';
const bundleId = 'com.luxinglong.gravilog.preview';
const downloadHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);

function stableVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value)) return null;
  return value.split('.').map(Number);
}

function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function selectUpdate(releases, installed) {
  const current = stableVersion(installed);
  if (!current) throw new Error('Invalid installed version');
  let selected = null;
  for (const release of releases) {
    if (release.draft || release.prerelease || !release.tag_name?.startsWith('v')) continue;
    const version = release.tag_name.slice(1);
    const parts = stableVersion(version);
    if (!parts || compareVersions(parts, selected?.parts ?? current) <= 0) continue;
    const filename = `Gravilog-${version}-mac-arm64.dmg`;
    const url = `https://github.com/${repository}/releases/download/v${version}/${filename}`;
    const asset = release.assets?.find(item => item.name === filename && item.browser_download_url === url);
    if (!asset || asset.state !== 'uploaded') continue;
    selected = { version, parts, url, size: asset.size, digest: asset.digest };
  }
  if (selected && (!/^sha256:[\da-f]{64}$/.test(selected.digest) ||
      !Number.isSafeInteger(selected.size) || selected.size <= 0 || selected.size > 512 * 1024 * 1024)) {
    throw new Error('Missing or invalid release checksum or file size');
  }
  return selected;
}

async function download(update, destination) {
  const signal = AbortSignal.timeout(20 * 60 * 1000);
  const request = net.request({ url: update.url, redirect: 'manual', credentials: 'omit' });
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, { once: true });

  const hash = createHash('sha256');
  let total = 0;
  const verify = new Transform({
    transform(chunk, _encoding, done) {
      total += chunk.length;
      if (total > update.size) return done(new Error('Update exceeded its published size'));
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    let hops = 0;
    const response = await new Promise((resolve, reject) => {
      request.on('redirect', (_status, _method, address) => {
        const url = new URL(address);
        if (++hops > 5 || url.protocol !== 'https:' || !downloadHosts.has(url.hostname) || url.username || url.password || url.port) {
          reject(new Error('Unexpected update download address'));
          request.abort();
          return;
        }
        request.followRedirect();
      });
      request.on('error', reject);
      request.on('abort', () => reject(new Error('Update download interrupted')));
      request.once('response', resolve);
      request.end();
    });
    if (response.statusCode !== 200) throw new Error(`Download failed (${response.statusCode})`);
    await pipeline(response, verify, createWriteStream(destination, { flags: 'wx', mode: 0o600 }), { signal });
    if (total !== update.size || `sha256:${hash.digest('hex')}` !== update.digest) throw new Error('Update checksum mismatch');
  } finally {
    signal.removeEventListener('abort', abort);
    request.abort();
  }
}

async function stageUpdate(update, installed) {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-download-'));
  const dmg = path.join(scratch, 'update.dmg');
  const mount = path.join(scratch, 'volume');
  let stage;
  let attached = false;
  try {
    stage = await fs.mkdtemp(path.join(path.dirname(installed), '.gravilog-update-'));
    await download(update, dmg);
    await fs.mkdir(mount);
    await exec('/usr/bin/hdiutil', ['attach', dmg, '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount], { timeout: 60000 });
    attached = true;
    const candidate = path.join(stage, 'Gravilog.app');
    const bundled = path.join(mount, 'Gravilog.app');
    if (!(await fs.lstat(bundled)).isDirectory()) throw new Error('Update does not contain Gravilog.app');
    await exec('/usr/bin/ditto', [bundled, candidate], { timeout: 120000 });
    await exec('/usr/bin/codesign', ['--verify', '--deep', '--strict', '-R', `=identifier "${bundleId}"`, candidate], { timeout: 60000 });
    const { stdout } = await exec('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', path.join(candidate, 'Contents', 'Info.plist')]);
    if (stdout.trim() !== update.version) throw new Error('Update version does not match release tag');
    return { root: stage, candidate };
  } catch (error) {
    if (stage) await fs.rm(stage, { recursive: true, force: true, maxRetries: 3 }).catch(console.error);
    throw error;
  } finally {
    if (attached) await exec('/usr/bin/hdiutil', ['detach', mount], { timeout: 30000 }).then(() => { attached = false; }).catch(console.error);
    if (!attached) await fs.rm(scratch, { recursive: true, force: true }).catch(console.error);
  }
}

function registerUpdate(entry, showWindow) {
  const installed = path.resolve(path.dirname(process.execPath), '../..');
  let prepared;
  let preparing = false;
  let installing = false;
  let restartApproved = false;

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [
      { role: 'about' },
      { id: 'release-notes', label: '本次更新…', click: () => {
        dialog.showMessageBox(showWindow(), {
          type: 'info',
          message: `Gravilog v${app.getVersion()} · 本次更新`,
          detail: releaseNotes.map(note => `• ${note}`).join('\n\n'),
          buttons: ['好'],
        }).catch(console.error);
      } },
      { id: 'check-for-updates', label: '检查更新…', click: () => {
        const contents = showWindow().webContents;
        const check = () => contents.send('gravilog-update:check');
        if (contents.isLoadingMainFrame()) contents.once('did-finish-load', check);
        else check();
      } },
      { type: 'separator' }, { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]));

  function handle(action, callback) {
    ipcMain.handle(`gravilog-update:${action}`, (event, ...args) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent || frame.url !== entry) throw new Error('Invalid update request');
      return callback(BrowserWindow.fromWebContents(event.sender), ...args);
    });
  }

  handle('prepare', async (window) => {
    if (preparing || installing) return false;
    preparing = true;
    restartApproved = false;
    try {
      if (!prepared) {
        const response = await net.fetch(`https://api.github.com/repos/${repository}/releases?per_page=30`, {
          credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(`Release lookup failed (${response.status})`);
        const update = selectUpdate(await response.json(), app.getVersion());
        if (!update) {
          await dialog.showMessageBox(window, { message: `当前为 v${app.getVersion()}，暂无可用更新。` });
          return false;
        }
        const choice = await dialog.showMessageBox(window, {
          message: `发现新版本 v${update.version}`, detail: '更新下载完成后，可以在保存日记后重启安装。',
          buttons: ['下载更新', '稍后'], defaultId: 0, cancelId: 1,
        });
        if (choice.response !== 0) return false;
        if (!app.isPackaged || !installed.endsWith('.app')) throw new Error('Updates require an installed app bundle');
        await fs.access(path.dirname(installed), constants.W_OK);
        prepared = await stageUpdate(update, installed);
      }
      const choice = await dialog.showMessageBox(window, {
        message: '更新已下载并校验', detail: '点击「保存并重启」后，Gravilog 会先完成同步，再安装更新。',
        buttons: ['保存并重启', '稍后'], defaultId: 0, cancelId: 1,
      });
      restartApproved = choice.response === 0;
      return restartApproved;
    } catch (error) {
      console.error('Unable to prepare Gravilog update', error);
      await dialog.showMessageBox(window, {
        type: 'error', message: '无法准备更新',
        detail: '请检查网络，并确认 Gravilog 位于可以写入的应用程序目录，再点击更新重试。',
      });
      return false;
    } finally {
      preparing = false;
    }
  });

  handle('install', async () => {
    if (!prepared || !restartApproved || installing) throw new Error('No verified update is ready');
    installing = true;
    try {
      const helper = path.join(process.resourcesPath, 'gravilog-install-update');
      const profile = app.commandLine.getSwitchValue('user-data-dir');
      const child = spawn(helper, [String(process.pid), installed, prepared.candidate, profile], {
        detached: true, stdio: 'ignore',
      });
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.unref();
      setImmediate(() => app.quit());
    } catch (error) {
      installing = false;
      throw error;
    }
  });

  app.on('will-quit', () => {
    if (installing || !prepared) return;
    try { rmSync(prepared.root, { recursive: true, force: true }); }
    catch (error) { console.error('Unable to clean up staged Gravilog update', error); }
  });
}

module.exports = { registerUpdate, selectUpdate };
