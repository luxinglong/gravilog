const fs = require('node:fs/promises');
const path = require('node:path');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { fetchUpdate } = require('./release-info.cjs');
const { download } = require('./download.cjs');

function windowsUpdater(app, net, launch = spawn) {
  const cache = path.join(app.getPath('userData'), 'update-cache');
  let update, installer, busy = false;

  function exclusive(action) {
    return async source => {
      if (busy) throw new Error('Update in progress');
      busy = true;
      try {
        return await action(source);
      } finally {
        busy = false;
      }
    };
  }

  async function clear() {
    installer = null;
    await fs.rm(cache, { recursive: true, force: true });
  }

  return {
    check: exclusive(async () => {
      update = null;
      // The previous installer can still have its own executable open on relaunch.
      await clear().catch(error => console.warn('Update cleanup deferred', error.code));
      update = await fetchUpdate(net, app.getVersion(), 'win32');
      return update && { version: update.version, size: update.size };
    }),
    download: exclusive(async source => {
      if (!update) throw new Error('No update available');
      await clear();
      await fs.mkdir(cache, { recursive: true });
      const folder = await fs.mkdtemp(path.join(cache, 'setup-'));
      const file = path.join(folder, 'Gravilog-Setup-x64.exe');
      try {
        await download(net, update, file, (phase, bytes) => {
          if (source.isDestroyed()) return;
          source.setProgressBar(bytes / update.size);
          source.webContents.send('gravilog-windows:progress', { phase, bytes });
        });
        installer = file;
      } catch (error) {
        await clear();
        throw error;
      } finally {
        if (!source.isDestroyed()) source.setProgressBar(-1);
      }
    }),
    install: exclusive(async source => {
      if (!installer) throw new Error('No verified update');
      // A user may have deferred installation after download. Recheck the file on disk.
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(installer)) hash.update(chunk);
      if ('sha256:' + hash.digest('hex') !== update.digest || source.isDestroyed()) {
        await clear();
        throw new Error('Invalid staged update');
      }
      const child = launch(installer, [
        '/SP-', '/SILENT', '/NORESTART', '/NOCLOSEAPPLICATIONS', '/NORESTARTAPPLICATIONS',
        '/GRAVILOGPID=' + process.pid, '/DIR=' + path.dirname(app.getPath('exe')),
      ], { detached: true, stdio: 'ignore', cwd: cache });
      await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('spawn', resolve);
      });
      child.unref();
      installer = null;
      app.quit();
    }),
  };
}

module.exports = { windowsUpdater };
