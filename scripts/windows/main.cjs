const { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { fetchUpdate } = require('./release-info.cjs');
const { registerSyncDirectory, guardDiaryClose } = require('./sync-directory.cjs');
const { registerEditorMenu } = require('./editor-menu.cjs');
const release = require('./release.json');

const appHost = 'gravilog://app';
const entry = `${appHost}/index.html`;
const webRoot = path.join(__dirname, 'web');
const appIcon = path.join(__dirname, 'gravilog.ico');
const titleBarHeight = 36;
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data: blob:",
  "connect-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
].join('; ');

protocol.registerSchemesAsPrivileged([
  { scheme: 'gravilog', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

async function serveApp(request) {
  const url = new URL(request.url);
  if (url.host !== 'app') return new Response(null, { status: 404 });

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response(null, { status: 400 });
  }

  const file = path.resolve(webRoot, `.${pathname === '/' ? '/index.html' : pathname}`);
  const relative = path.relative(webRoot, file);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(':')) {
    return new Response(null, { status: 404 });
  }

  try {
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', contentSecurityPolicy);
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function openExternalLink(url) {
  if (url.startsWith('https://') || url.startsWith('http://')) {
    void shell.openExternal(url).catch(console.error);
  }
}

function titleBar(dark) {
  return dark ? { color: '#181818', symbolColor: '#f1efec', height: titleBarHeight }
    : { color: '#f6f5f3', symbolColor: '#262524', height: titleBarHeight };
}

function fromEditor(event) {
  const frame = event.senderFrame;
  if (!frame || frame.parent || frame.url !== entry) return null;
  return BrowserWindow.fromWebContents(event.sender);
}

function registerSettings() {
  let update;
  let lookup;
  function handle(action, callback) {
    ipcMain.handle(`gravilog-windows:${action}`, event => {
      if (!fromEditor(event)) throw new Error('Invalid Windows settings request');
      return callback();
    });
  }
  handle('version', () => ({ version: app.getVersion(), notes: release.notes }));
  handle('check-update', async () => {
    if (!lookup) {
      update = null;
      lookup = fetchUpdate(net, app.getVersion(), 'win32').finally(() => { lookup = null; });
    }
    update = await lookup;
    return update?.version ?? null;
  });
  handle('open-update', async () => {
    if (!update) throw new Error('No Windows update is available');
    await shell.openExternal(update.url);
  });
}

function createWindow() {
  const controls = titleBar(nativeTheme.shouldUseDarkColors);
  const window = new BrowserWindow({
    title: 'Gravilog',
    show: false,
    width: 1200,
    height: 850,
    minWidth: 640,
    minHeight: 480,
    icon: appIcon,
    backgroundColor: controls.color,
    titleBarStyle: 'hidden',
    titleBarOverlay: controls,
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  guardDiaryClose(window, entry);
  window.once('ready-to-show', () => window.show());
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(`${appHost}/`)) return;
    event.preventDefault();
    openExternalLink(url);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalLink(url);
    return { action: 'deny' };
  });
  void window.loadURL(entry).catch(error => {
    console.error(error);
    dialog.showErrorBox('Gravilog', '无法加载日记界面。');
    window.close();
  });
  return window;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('Gravilog.Desktop');
  let window;
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(() => {
    protocol.handle('gravilog', serveApp);
    Menu.setApplicationMenu(null);
    ipcMain.on('gravilog-appearance:set', (event, dark) => {
      const source = fromEditor(event);
      if (!source || typeof dark !== 'boolean') return;
      nativeTheme.themeSource = dark ? 'dark' : 'light';
      source.setTitleBarOverlay(titleBar(dark));
    });
    registerSettings();
    registerEditorMenu(entry);
    require('./douban.cjs').registerDouban(entry);
    require('./library-sources.cjs').registerLibrarySources(entry);
    registerSyncDirectory(entry, app.getPath('userData'), { windows: true });
    window = createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
