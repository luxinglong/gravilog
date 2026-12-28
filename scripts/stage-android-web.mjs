import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const destination = path.resolve(process.argv[2]);
await mkdir(destination, { recursive: true });
await cp(path.join(root, 'src'), path.join(destination, 'src'), {
  recursive: true, filter: file => path.basename(file) !== '.DS_Store',
});
await cp(path.join(root, 'android', 'web'), destination, { recursive: true });

const libraries = [
  ['https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/', 'katex', 'katex', 'dist'],
  ['https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.9.0/build/', 'highlight', '@highlightjs/cdn-assets', '.'],
];
let html = await readFile(path.join(root, 'index.html'), 'utf8');
const urls = Array.from(html.matchAll(/(?:src|href)="(https:[^"]+)"/g), match => match[1]);
for (const [cdn, name, packageName, assetRoot] of libraries) {
  const library = path.join(root, 'node_modules', packageName);
  const output = path.join(destination, 'vendor', name);
  for (const url of urls.filter(url => url.startsWith(cdn))) {
    const file = url.slice(cdn.length);
    const target = path.join(output, file);
    await mkdir(path.dirname(target), { recursive: true });
    await cp(path.join(library, assetRoot, file), target);
  }
  await cp(path.join(library, 'LICENSE'), path.join(output, 'LICENSE'));
  html = html.replaceAll(cdn, './vendor/' + name + '/');
}
await cp(path.join(root, 'node_modules/katex/dist/fonts'), path.join(destination, 'vendor/katex/fonts'), { recursive: true });
await cp(path.join(root, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'),
  path.join(destination, 'vendor/excalidraw/fonts'), { recursive: true });
await cp(path.join(root, 'android/EXCALIDRAW-LICENSE'), path.join(destination, 'vendor/excalidraw/LICENSE'));

const phoneLogo = '<img class="phone-logo" src="./src/assets/symbol-light.svg" alt="Gravilog" draggable="false">';
const header = `<header class="phone-header">
  <div class="phone-heading">${phoneLogo}<span class="phone-save" id="phoneSave" role="status">正在打开日记</span></div>
  <span class="phone-feed">只读</span>
  <button type="button" id="phoneCalendar" data-action="toggle-calendar" aria-label="日历" aria-controls="calendarPanel" aria-expanded="false"><svg aria-hidden="true"><use href="#i-calendar"></use></svg></button>
  <button type="button" id="phoneReadingMode" aria-controls="doc" aria-label="仅阅览">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path/></svg>
    <span>仅阅览</span>
  </button>
</header>
<dialog id="phoneUpdate" aria-labelledby="profileUpdateMessage" aria-describedby="profileUpdateDetail">
  ${phoneLogo}
  <button type="button" id="phoneUpdateLater" autofocus>稍后提醒</button>
</dialog>`;
html = html
  .replace('</head>', '<link rel="stylesheet" href="./mobile.css"><script src="./device.js"></script></head>')
  .replace('<body>', '<body class="android-app">\n' + header)
  .replace('打开日记</h1>', '打开本机日记</h1>')
  .replace('选择日记所在的文件夹，或用空文件夹新建日记。<br>正文保存在 diary.json，画布保存在 resources/。',
    '可以重新连接 OneDrive、选择已下载的手机目录，或导出当前日记备份。')
  .replace('<div class="mount-conflict"', '<div class="mount-actions android-recovery"><button type="button" id="phoneRelinkOneDrive">重新连接 OneDrive</button><button type="button" id="phoneRelinkFolder">重新选择目录</button><button type="button" data-action="export-file">导出当前备份</button></div>\n    <div class="mount-conflict"')
  .replace('<script src="./src/core/boot.js', '<script src="./onedrive-picker.js"></script>\n<script src="./onedrive-sync.js"></script>\n<script src="./mobile.js"></script>\n<script src="./src/core/boot.js');
await writeFile(path.join(destination, 'index.html'), html);
