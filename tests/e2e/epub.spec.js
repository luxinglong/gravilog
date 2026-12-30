const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const zip = require('../../src/library/vendor/zip-native.min.js');

async function sample(version, withCover = true) {
  const writer = new zip.ZipWriter(new zip.Uint8ArrayWriter(), { useWebWorkers: false });
  const add = (name, text) => writer.add(name, new zip.TextReader(text));
  await writer.add('mimetype', new zip.TextReader('application/epub+zip'), { level: 0 });
  await add(
    'META-INF/container.xml',
    `<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
    <rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  await add(
    'OPS/book.opf',
    `<package xmlns="http://www.idpf.org/2007/opf" version="${version}.0" unique-identifier="isbn">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title>样书 ${version}</dc:title><dc:creator>作者甲</dc:creator><dc:creator>作者乙</dc:creator>
      <dc:publisher>示例出版社</dc:publisher><dc:date>2025-03</dc:date>
      <dc:identifier id="isbn">urn:isbn:9781234567897</dc:identifier>
      ${version === 2 ? '<meta name="cover" content="art"/>' : ''}
    </metadata><manifest>
      <item id="art" href="../images/%E5%B0%81%E9%9D%A2%201.png" media-type="image/png" ${version === 3 ? 'properties="cover-image"' : ''}/>
      <item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>
    </manifest><spine><itemref idref="text"/></spine></package>`,
  );
  await add('OPS/text.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body>未导入的样书正文</body></html>');
  if (withCover) {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    await writer.add('images/封面 1.png', new zip.Uint8ArrayReader(png));
  }
  return {
    name: '样书' + version + '.EPUB',
    mimeType: 'application/epub+zip',
    buffer: Buffer.from(await writer.close()),
  };
}

async function openShelf(page) {
  await page.locator('#profileTrigger').click();
  await page.locator('#libraryTrigger').click();
}
async function checkBook(panel, version) {
  await expect(panel.getByRole('status')).toContainText('已读取书目和封面');
  await expect(panel.getByLabel('书名', { exact: true })).toHaveValue('样书 ' + version);
  await expect(panel.getByLabel('作者 / 译者')).toHaveValue('作者甲 / 作者乙');
  await expect(panel.getByLabel('版本 / 出版社')).toHaveValue('示例出版社');
  await expect(panel.getByLabel('出版时间')).toHaveValue('2025-03');
  await expect(panel.getByLabel('ISBN', { exact: true })).toHaveValue('9781234567897');
  await expect(panel.getByLabel('藏书形式')).toHaveValue('电子书');
  await expect(panel.locator('.lib-cover-preview img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
}

test('Windows shelf imports multiple EPUBs offline, saves book records and keeps the original files out of the journal', async ({
  page,
}) => {
  await page.route('https://**/*', (route) => route.abort());
  await page.addInitScript(() => {
    window.gravilogWindows = {};
  });
  await page.goto('/index.html');
  await page.evaluate(() => {
    document.body.classList.add('windows-client');
    unlockEditor();
  });
  await openShelf(page);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#libraryMenuToggle').click();
  await page.locator('#libraryImportEpub').click();
  await (
    await chooser
  ).setFiles([
    { name: '损坏.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('broken') },
    await sample(2),
    await sample(3),
  ]);
  const panel = page.locator('#libraryDetail');
  await expect(panel.getByRole('status')).toContainText('无法读取 EPUB');
  await panel.getByRole('button', { name: '跳过这本' }).click();
  await checkBook(panel, 2);
  await panel.getByRole('button', { name: '保存并核对下一本' }).click();
  await checkBook(panel, 3);
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await expect(panel).toBeHidden();
  expect(await page.evaluate(() => editorSnapshotHTML())).not.toContain('未导入的样书正文');
  await page.reload();
  await page.evaluate(() => {
    unlockEditor();
    diaryLibrary.pick();
  });
  await expect(page.locator('#libraryGrid .lib-open')).toHaveCount(2);
  await page.locator('#libraryGrid .lib-open').filter({ hasText: '样书 3' }).click();
  await expect(panel).toContainText('书目来源 · EPUB');
  await expect(panel.locator('.lib-summary img')).toBeVisible();
});

test('rejects malformed files, allows a retry and handles an EPUB without a cover dropped onto the shelf', async ({
  page,
}) => {
  await page.goto('/index.html');
  await page.evaluate(() => {
    unlockEditor();
    diaryLibrary.pick();
  });
  await page.locator('#libraryMenuToggle').click();
  await page.locator('#libraryAdd').click();
  const panel = page.locator('#libraryDetail');
  const input = panel.locator('input[accept*="epub"]');
  await input.setInputFiles({ name: '坏文件.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('invalid') });
  await expect(panel.getByRole('status')).toContainText('无法读取 EPUB');
  await expect(panel.getByRole('button', { name: '保存', exact: true })).toBeEnabled();
  await input.setInputFiles(await sample(2));
  await checkBook(panel, 2);
  await page.locator('#bookClose').click();
  const file = await sample(3, false);
  await page.locator('#library').evaluate(
    (shelf, bytes) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], '书.epub', { type: 'application/octet-stream' }));
      shelf.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    },
    [...file.buffer],
  );
  await expect(panel.getByRole('status')).toContainText('未找到可用封面');
  await expect(panel.getByLabel('书名', { exact: true })).toHaveValue('样书 3');
  await expect(panel.locator('.lib-cover-preview svg')).toBeVisible();
});

test.describe('Android WebView', () => {
  test.use({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true });
  test('packaged assets can import a book on a phone with no network or desktop bridge', async ({ page }) => {
    const stage = mkdtempSync(path.join(tmpdir(), 'gravilog-epub-'));
    try {
      execFileSync(process.execPath, [path.resolve(__dirname, '../../scripts/stage-android-web.mjs'), stage]);
      const origin = 'https://appassets.androidplatform.net';
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin || !url.pathname.startsWith('/app/')) return route.abort();
        return route.fulfill({
          path: path.join(stage, url.pathname.slice(5)),
          headers: {
            'Content-Security-Policy':
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:",
          },
        });
      });
      await page.addInitScript(() => {
        window.GravilogDevice = { isFoldable: () => false, setDarkMode() {}, hideKeyboard() {} };
        window.GravilogOneDrive = {
          request(id) {
            queueMicrotask(() => window.gravilogOneDriveResult(id, 'null'));
          },
        };
        window.GravilogDiary = {
          restoreFolder: () => 'null',
          initialize: () => '',
          readFile: (_id, file) =>
            JSON.stringify({
              data:
                sessionStorage[file] ?? (file === 'diary.json' ? btoa(JSON.stringify({ doc: '<p>Test</p>' })) : null),
              revision: '1',
            }),
          writeFile(_id, file, bytes) {
            sessionStorage[file] = bytes;
            return JSON.stringify({ revision: '1' });
          },
          clearDraft() {
            sessionStorage.removeItem('draft.json');
          },
        };
      });
      await page.goto(origin + '/app/index.html');
      await expect(page.locator('#mountGate')).toBeHidden();
      await openShelf(page);
      await page.locator('#libraryMenuToggle').tap();
      await page.locator('#libraryAdd').tap();
      const panel = page.locator('#libraryDetail');
      const chooser = page.waitForEvent('filechooser');
      await panel.getByRole('button', { name: '导入 EPUB' }).tap();
      await (await chooser).setFiles(await sample(3));
      await checkBook(panel, 3);
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await panel.getByRole('button', { name: '保存', exact: true }).tap();
      await expect(page.locator('#libraryGrid')).toContainText('样书 3');
      await page.waitForFunction(() => sessionStorage['diary.json'] && !fileWritePending);
      await page.reload();
      await expect(page.locator('#mountGate')).toBeHidden();
      await openShelf(page);
      await expect(page.locator('#libraryGrid')).toContainText('样书 3');
      await page.locator('#libraryBrowse').tap();
      await expect(page.locator('#libraryTools')).toBeVisible();
      expect(await page.evaluate(() => window.gravilogBack())).toBe(true);
      await expect(page.locator('#libraryTools')).toBeHidden();
      await page.locator('#libraryGrid .lib-open').tap();
      expect(await page.evaluate(() => window.gravilogBack())).toBe(true);
      await expect(panel).toBeHidden();
      await expect(page.locator('#library')).toBeVisible();
      expect(await page.evaluate(() => window.gravilogBack())).toBe(true);
      await expect(page.locator('#library')).toBeHidden();
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  });
});
