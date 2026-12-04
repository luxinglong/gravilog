const { app, BrowserWindow, Menu, net, protocol, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const appHost = 'gravilog://app';
const webRoot = path.join(__dirname, 'web');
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

function createWindow() {
  const window = new BrowserWindow({
    title: 'Gravilog',
    width: 1200,
    height: 850,
    minWidth: 640,
    minHeight: 480,
    icon: path.join(__dirname, 'gravilog.ico'),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(`${appHost}/`)) return;
    event.preventDefault();
    openExternalLink(url);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalLink(url);
    return { action: 'deny' };
  });
  void window.loadURL(`${appHost}/index.html`).catch(console.error);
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
    window = createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
