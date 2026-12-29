// Build a portable preview from the same signed upstream runtime and renderer
// sources as the Windows installer. Run on macOS with a verified Electron zip.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import icon from '../../desktop/mac-icon.cjs';

const root = resolve(import.meta.dirname, '../..');
const archive = resolve(process.argv[2]);
const version = JSON.parse(await readFile(join(root, 'scripts/windows/release.json'))).version;
const output = join(root, 'dist', 'Gravilog-' + version + '-windows-x64.zip');
const checksum = createHash('sha256').update(await readFile(archive)).digest('hex');
if (checksum !== 'db3d574a51ccedc5b113002b364a9f5d89def2764dc42f9c3bbcf4fb49759ce9') {
  throw new Error('Expected Electron v45.6.0 win32-x64');
}
const stage = await mkdtemp(join(tmpdir(), 'gravilog-portable-'));
try {
  const folder = join(stage, 'Gravilog');
  const app = join(folder, 'resources/app');
  const web = join(app, 'web');
  await mkdir(web, {recursive:true});
  execFileSync('ditto', ['-x','-k',archive,folder]);
  await rename(join(folder,'electron.exe'), join(folder,'Gravilog.exe'));
  const copy = (from,to) => cp(join(root,from),to,{recursive:true,filter:file=>!file.endsWith('.DS_Store')});
  for (const file of ['main.cjs','preload.cjs','release.json']) await copy('scripts/windows/'+file,join(app,file));
  for (const file of ['release-info.cjs','download.cjs','windows-update.cjs','sync-directory.cjs', 'journal-db.cjs','editor-menu.cjs','douban.cjs','library-sources.cjs']) {
    await copy('desktop/'+file, join(app,file));
  }
  for (const file of ['titlebar.css','settings.js']) await copy('scripts/windows/'+file,join(web,file));
  await writeFile(join(app,'package.json'),JSON.stringify({name:'gravilog',productName:'Gravilog',main:'main.cjs',version}));
  await copy('src',join(web,'src'));
  const png = icon.getMacIcon(await readFile(join(root,'desktop/Gravilog.icns')));
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1,2);
  header.writeUInt16LE(1,4);
  header.writeUInt16LE(1,10);
  header.writeUInt16LE(32,12);
  header.writeUInt32LE(png.length,14);
  header.writeUInt32LE(22,18);
  await writeFile(join(app,'gravilog.ico'),Buffer.concat([header,png]));
  await writeFile(join(web,'gravilog.png'),png);
  let html = await readFile(join(root,'index.html'),'utf8');
  for (const [cdn,name,source] of [
    ['https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/','katex','node_modules/katex/dist'],
    ['https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.9.0/build/','highlight','node_modules/@highlightjs/cdn-assets'],
  ]) {
    const dest = join(web,'vendor',name);
    for (const [,url] of html.matchAll(/(?:src|href)="(https:[^"]+)"/g)) {
      if (url.startsWith(cdn)) await copy(join(source,url.slice(cdn.length)), join(dest,url.slice(cdn.length)));
    }
    await copy(join(source,name==='katex'?'../LICENSE':'LICENSE'),join(dest,'LICENSE'));
    html = html.replaceAll(cdn,'./vendor/'+name+'/');
  }
  await copy('node_modules/katex/dist/fonts',join(web,'vendor/katex/fonts'));
  await copy('node_modules/@excalidraw/excalidraw/dist/prod/fonts',join(web,'vendor/excalidraw/fonts'));
  await copy('android/EXCALIDRAW-LICENSE',join(web,'vendor/excalidraw/LICENSE'));
  html = html.replace('</head>','<link rel="stylesheet" href="./titlebar.css"><script>window.EXCALIDRAW_ASSET_PATH = new URL("./vendor/excalidraw/", location.href).href;</script></head>')
    .replace('</body>','<script src="./settings.js"></script></body>');
  await writeFile(join(web,'index.html'),html);
  execFileSync('ditto',['-c','-k','--norsrc','--keepParent',folder,output]);
  console.log(output);
} finally {
  await rm(stage,{recursive:true,force:true});
}
