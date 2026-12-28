const { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { windowsUpdater } = require('./windows-update.cjs');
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
  `frame-src ${appHost}/src/canvas/mermaid/preview.html`,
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
    // Only the sandboxed preview needs WebAssembly for the bundled D2 worker.
    const policy = pathname === '/src/canvas/mermaid/preview.html'
      ? contentSecurityPolicy.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
      : contentSecurityPolicy;
    headers.set('Content-Security-Policy', policy);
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
  const updater = windowsUpdater(app, net);
  function handle(action, callback) {
    ipcMain.handle(`gravilog-windows:${action}`, event => {
      const source = fromEditor(event);
      if (!source) throw new Error('Invalid Windows settings request');
      return callback(source);
    });
  }
  handle('version', () => ({ version: app.getVersion(), notes: release.notes }));
  handle('check-update', updater.check);
  handle('download-update', updater.download);
  handle('install-update', updater.install);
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
    ipcMain.on('gravilog-appearance:set', (event, dark, automatic) => {
      const source = fromEditor(event);
      if (!source || typeof dark !== 'boolean') return;
      nativeTheme.themeSource = automatic === true ? 'system' : dark ? 'dark' : 'light';
      source.setTitleBarOverlay(titleBar(nativeTheme.shouldUseDarkColors));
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
