const { app, BrowserWindow, dialog, ipcMain, nativeTheme, systemPreferences, net, protocol, shell } = require('electron');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerSyncDirectory, guardDiaryClose } = require('./sync-directory.cjs');
const { registerUpdate } = require('./update.cjs');
const releaseNotes = require('./release-notes.json');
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

// The journal can override nativeTheme. The opening art follows macOS itself.
function systemAppearance() {
  return systemPreferences.getUserDefault('AppleInterfaceStyle', 'string') === 'Dark' ? 'dark' : 'light';
}

function showWindow() {
  const existing = BrowserWindow.getAllWindows()[0];
  if (existing) {
    existing.show();
    return existing;
  }

  const window = new BrowserWindow({
    title,
    backgroundColor: systemAppearance() === 'dark' ? '#19191a' : '#fdfcf8',
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 12 },
    width: 1260,
    height: 860,
    minWidth: 800,
    minHeight: 580,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      preload: path.join(__dirname, 'sync-preload.cjs'),
      additionalArguments: ['--gravilog-system-appearance=' + systemAppearance()],
    },
  });

  const refreshAppearance = () => {
    if (!window.isDestroyed() && window.webContents.getURL() === entry) {
      window.webContents.send('gravilog-appearance:system', systemAppearance());
    }
  };
  const appearanceObserver = systemPreferences.subscribeNotification('AppleInterfaceThemeChangedNotification', refreshAppearance);
  window.once('closed', () => systemPreferences.unsubscribeNotification(appearanceObserver));
  window.webContents.on('did-finish-load', refreshAppearance);
  window.on('focus', refreshAppearance);
  // The renderer may still report visibility while the native window is minimized.
  const sendVisibility = visible => {
    if (!window.isDestroyed() && window.webContents.getURL() === entry) {
      window.webContents.send('gravilog-window:visible', visible);
    }
  };
  for (const event of ['minimize', 'hide']) window.on(event, () => sendVisibility(false));
  for (const event of ['restore', 'show']) window.on(event, () => sendVisibility(true));
  window.webContents.on('did-finish-load', () => sendVisibility(window.isVisible() && !window.isMinimized()));
  guardDiaryClose(window, entry);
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
    ipcMain.on('gravilog-appearance:set', (event, dark, automatic) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent || frame.url !== entry || typeof dark !== 'boolean') return;
      nativeTheme.themeSource = automatic === true ? 'system' : dark ? 'dark' : 'light';
    });
    ipcMain.handle('gravilog-settings:version', event => {
      const frame = event.senderFrame;
      if (!frame || frame.parent || frame.url !== entry) throw new Error('Invalid settings request');
      return { version: app.getVersion(), notes: releaseNotes };
    });
    registerSyncDirectory(entry, userData);
    require('./book-ocr.cjs').registerBookOCR(entry);
    registerEditorMenu(entry);
    registerUpdate(entry, showWindow);
    protocol.handle(scheme, serveResource);
    app.on('activate', showWindow);
    showWindow();
  });
  app.on('window-all-closed', () => {});
}
