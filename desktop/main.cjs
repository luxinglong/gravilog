const { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, shell } = require('electron');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerSyncDirectory } = require('./sync-directory.cjs');
const { registerUpdate } = require('./update.cjs');
const { registerEditorMenu } = require('./editor-menu.cjs');

const scheme = 'gravilog-preview';
const host = 'app';
const entry = `${scheme}://${host}/index.html`;
const title = '重力日记';
const webRoot = path.join(__dirname, 'web');

// Reuse the preview's storage profile and origin so directory links still resolve.
const userData = app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'), 'Gravilog Preview');
mkdirSync(userData, { recursive: true });
app.setPath('userData', userData);

protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function serveResource(request) {
  const url = new URL(request.url);
  if (url.host !== host) return new Response(null, { status: 404 });

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  } catch {
    return new Response(null, { status: 400 });
  }

  const file = path.resolve(webRoot, `.${pathname}`);
  const relative = path.relative(webRoot, file);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return new Response(null, { status: 404 });
  }

  return net.fetch(pathToFileURL(file).href);
}

function showWindow() {
  const existing = BrowserWindow.getAllWindows()[0];
  if (existing) {
    existing.show();
    return existing;
  }

  const window = new BrowserWindow({
    title,
    show: false,
    width: 1260,
    height: 860,
    minWidth: 800,
    minHeight: 580,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      preload: path.join(__dirname, 'sync-preload.cjs'),
    },
  });

  window.once('ready-to-show', () => window.show());
  window.on('page-title-updated', (event) => event.preventDefault());
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(url).protocol)) {
      shell.openExternal(url).catch(console.error);
    }
    return { action: 'deny' };
  });

  window.loadURL(entry).catch((error) => {
    dialog.showErrorBox('Gravilog', `无法加载编辑器。\n${error.message}`);
  });
  return window;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    ipcMain.on('gravilog-appearance:set', (event, dark) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent || frame.url !== entry || typeof dark !== 'boolean') return;
      nativeTheme.themeSource = dark ? 'dark' : 'light';
    });
    registerSyncDirectory(entry, userData);
    registerEditorMenu(entry);
    registerUpdate(entry, showWindow);
    protocol.handle(scheme, serveResource);
    app.on('activate', showWindow);
    showWindow();
  });
  app.on('window-all-closed', () => {});
}
