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

const header = `<header class="phone-header">
  <div class="phone-heading">重力日记<span class="phone-save" id="phoneSave" role="status">正在打开日记</span></div>
  <button type="button" id="phoneReadingMode" aria-controls="doc">仅阅览</button>
  <button type="button" id="phoneCalendar" aria-controls="calendarPanel" aria-expanded="false">日历</button>
  <details class="phone-files" id="phoneFiles">
    <summary>文件</summary>
    <div>
      <button type="button" id="phoneLinkOneDrive">连接 OneDrive</button>
      <button type="button" id="phoneLinkFolder">链接手机文件夹</button>
      <button type="button" id="phoneReloadFolder" hidden>读取目录更新</button>
      <button type="button" id="phoneDisconnectOneDrive" hidden>断开 OneDrive</button>
      <button type="button" data-action="import-file">导入日记</button>
      <button type="button" data-action="export-file">导出备份</button>
      <button type="button" data-action="toggle-dark">切换日夜模式</button>
    </div>
  </details>
</header>`;
html = html
  .replace('</head>', '<link rel="stylesheet" href="./mobile.css"><script src="./device.js"></script></head>')
  .replace('<body>', '<body class="android-app">\n' + header)
  .replace('挂载同步文件</div>', '打开本机日记</div>')
  .replace('重力日记会先连接同步目录中的 diary.json，同步完成后再进入编辑模式，画布资源会保存到 resources/。',
    '可以重新连接 OneDrive、选择已下载的手机目录，或导出当前日记备份。')
  .replace('<div class="mount-conflict"', '<div class="mount-actions android-recovery"><button type="button" id="phoneRelinkOneDrive">重新连接 OneDrive</button><button type="button" id="phoneRelinkFolder">重新选择目录</button><button type="button" data-action="export-file">导出当前备份</button></div>\n    <div class="mount-conflict"')
  .replace('<script src="./src/core/boot.js', '<script src="./mobile.js"></script>\n<script src="./src/core/boot.js');
await writeFile(path.join(destination, 'index.html'), html);
