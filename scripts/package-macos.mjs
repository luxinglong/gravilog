import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packager } from '@electron/packager';
import macIcon from '../desktop/mac-icon.cjs';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const output = path.join(root, 'dist');
const appName = 'Gravilog';
const stage = await mkdtemp(path.join(tmpdir(), 'gravilog-desktop-'));
const katex = path.join(root, 'node_modules', 'katex');
const highlight = path.join(root, 'node_modules', '@highlightjs', 'cdn-assets');

try {
  const appSource = path.join(stage, 'app');
  const web = path.join(appSource, 'web');
  await mkdir(web, { recursive: true });

  const entry = path.join(web, 'index.html');
  await cp(path.join(root, 'src'), path.join(web, 'src'), {
    recursive: true,
    filter: (source) => path.basename(source) !== '.DS_Store',
  });
  for (const name of ['shelf-david.webp', 'shelf-damo.webp']) {
    const file = path.join('src', 'assets', name);
    if (!(await readFile(path.join(web, file))).equals(await readFile(path.join(root, file)))) {
      throw new Error('Incorrect shelf asset: ' + name);
    }
  }
  let html = await readFile(path.join(root, 'index.html'), 'utf8');
  const resources = Array.from(html.matchAll(/(?:src|href)="(https:[^"]+)"/g), ([, url]) => url);
  for (const { cdn, directory, name, license } of [
    {
      cdn: 'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/', directory: path.join(katex, 'dist'),
      name: 'katex', license: path.join(katex, 'LICENSE'),
    },
    {
      cdn: 'https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.9.0/build/', directory: highlight,
      name: 'highlight', license: path.join(highlight, 'LICENSE'),
    },
  ]) {
    const local = path.join(web, 'vendor', name);
    await mkdir(local, { recursive: true });
    await copyFile(license, path.join(local, 'LICENSE'));
    for (const url of resources.filter((resource) => resource.startsWith(cdn))) {
      const asset = url.slice(cdn.length);
      const destination = path.join(local, asset);
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(path.join(directory, asset), destination);
    }
    html = html.replaceAll(cdn, `./vendor/${name}/`);
  }
  await cp(path.join(katex, 'dist', 'fonts'), path.join(web, 'vendor', 'katex', 'fonts'), { recursive: true });
  html = html.replace('</head>', '<link rel="stylesheet" href="./settings.css"></head>')
    .replace('</body>', '<script src="./settings.js"></script></body>');
  await writeFile(entry, html);
  await Promise.all(['settings.css', 'settings.js'].map(file =>
    copyFile(path.join(root, 'desktop', file), path.join(web, file))));
  await writeFile(path.join(web, 'gravilog.png'), macIcon.getMacIcon(await readFile(path.join(root, 'desktop/Gravilog.icns'))));

  for (const file of ['main.cjs', 'sync-directory.cjs', 'journal-db.cjs', 'sync-preload.cjs', 'editor-menu.cjs', 'book-ocr.cjs', 'book-ocr.py', 'shelf-ocr.py', 'douban.cjs', 'library-sources.cjs', 'epub-metadata.py', 'update.cjs', 'download.cjs', 'release-info.cjs', 'release-notes.json']) {
    await copyFile(path.join(root, 'desktop', file), path.join(appSource, file));
  }
  await writeFile(path.join(appSource, 'package.json'), JSON.stringify({
    name: 'gravilog', productName: appName, version, main: 'main.cjs',
  }));

  const [appOutput] = await packager({
    dir: appSource,
    out: output,
    overwrite: true,
    platform: 'darwin',
    arch: 'arm64',
    electronVersion: '45.6.0',
    electronZipDir: process.env.GRAVILOG_ELECTRON_ZIP_DIR || undefined,
    icon: path.join(root, 'desktop', 'Gravilog.icns'),
    appBundleId: 'com.luxinglong.gravilog.preview',
    appCategoryType: 'public.app-category.productivity',
    asar: true,
  });

  const appBundle = path.join(appOutput, `${appName}.app`);
  const helper = path.join(appBundle, 'Contents', 'Resources', 'gravilog-install-update');
  execFileSync('swiftc', ['-O', '-parse-as-library', '-target', 'arm64-apple-macos12.0',
    path.join(root, 'desktop', 'install-update.swift'), '-o', helper], { stdio: 'inherit' });
  execFileSync('codesign', ['--force', '--sign', '-', helper]);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appBundle], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appBundle]);

  const imageContents = path.join(stage, 'image');
  await mkdir(imageContents);
  execFileSync('ditto', [appBundle, path.join(imageContents, `${appName}.app`)]);
  await symlink('/Applications', path.join(imageContents, 'Applications'));
  const diskImage = path.join(output, `Gravilog-${version}-mac-arm64.dmg`);
  execFileSync('hdiutil', [
    'create', '-ov', '-format', 'UDZO', '-volname', appName, '-srcfolder', imageContents, diskImage,
  ], { stdio: 'inherit' });
  console.log(diskImage);
} finally {
  await rm(stage, { recursive: true, force: true });
}
