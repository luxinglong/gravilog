const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Shanghai' });

test('keeps Android diary content read-only across a reopen and restores editing on demand', async ({ page }) => {
  const stage = mkdtempSync(path.join(tmpdir(), 'gravilog-reader-test-'));
  try {
    execFileSync(process.execPath, [path.resolve(__dirname, '../../scripts/stage-android-web.mjs'), stage]);
    const origin = 'https://appassets.androidplatform.net';
    await page.route(`${origin}/app/**`, route => {
      const file = new URL(route.request().url()).pathname.slice('/app/'.length);
      return route.fulfill({ path: path.join(stage, file) });
    });
    const html = '<p><span data-written-on="2026-12-12">正文</span></p><pre><code class="language-python" contenteditable="true">print(1)</code></pre>' +
      '<div class="todo-item"><input type="checkbox"><span class="todo-text">待办</span></div>';
    const encoded = Buffer.from(JSON.stringify({ doc: html })).toString('base64');
    await page.addInitScript(data => {
      window.GravilogDevice = {
        setDarkMode() {},
        hideKeyboard() {},
        selectFolder() { window.folderPickerCalled = true; window.gravilogFolderSelected('null'); },
      };
      window.GravilogOneDrive = {
        request(id) { queueMicrotask(() => window.gravilogOneDriveResult(id, 'null')); },
      };
      window.GravilogDiary = {
        restoreFolder: () => 'null',
        initialize: () => '',
        readFile: (_id, file) => JSON.stringify({ data: file === 'diary.json' ? data : null, revision: '1' }),
        clearDraft() {},
      };
    }, encoded);
    await page.clock.setFixedTime(new Date('2026-12-12T12:00:00+08:00'));
    await page.goto(`${origin}/app/index.html`);

    const editor = page.locator('#doc');
    const code = editor.locator('pre > code').first();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(editor.locator('p')).toHaveCSS('font-size', '16px');
    await expect(editor.locator('p')).toHaveCSS('line-height', '28.8px');
    await page.getByRole('button', { name: '仅阅览' }).tap();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(page.locator('#fbar')).toBeHidden();
    const profile = page.getByRole('button', { name: '个人菜单' });
    await profile.tap();
    const heatmapDay = await page.locator('#profileWritingGrid button').first().boundingBox();
    expect(heatmapDay.width).toBe(heatmapDay.height);
    const settings = page.getByRole('navigation', { name: '个人菜单' }).getByRole('button', { name: '设置' });
    await settings.tap();
    await expect(page.getByRole('dialog', { name: '设置' })).toBeVisible();
    await page.getByRole('button', { name: '关闭设置' }).tap();
    await profile.tap();
    await settings.tap();
    const storage = page.getByRole('dialog', { name: '设置' }).getByRole('region', { name: '存储与同步' });
    await expect(storage.getByRole('button', { name: '连接 OneDrive' })).toBeVisible();
    await expect(storage.getByRole('button', { name: '导出备份' })).toBeVisible();
    await storage.getByRole('button', { name: '选择手机文件夹…' }).tap();
    await expect.poll(() => page.evaluate(() => window.folderPickerCalled)).toBe(true);
    await expect(storage).toBeHidden();
    await profile.tap();
    await page.getByRole('button', { name: '日历', exact: true }).tap();
    const calendar = page.getByRole('region', { name: '写作日历' });
    await calendar.locator('[data-cal-date="2026-12-12"]').tap();
    const highlight = () => page.evaluate(() => CSS.highlights.has('diary-writing-day'));
    await expect.poll(highlight).toBe(true);
    expect(await page.evaluate(() => window.gravilogBack())).toBe(true);
    await expect(calendar).toBeHidden();
    await expect.poll(highlight).toBe(false);
    await profile.tap();
    await page.getByRole('button', { name: '任务', exact: true }).tap();
    const tasks = page.getByRole('dialog', { name: '任务', exact: true });
    await expect(tasks.getByRole('button', { name: '看板', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(tasks.getByRole('button', { name: '新建任务' })).toBeHidden();
    expect(await page.evaluate(() => window.gravilogBack())).toBe(true);
    await expect(tasks).toBeHidden();
    await code.tap();
    await expect(code).not.toBeFocused();
    await page.keyboard.insertText('不应写入');
    await expect(code).toHaveText('print(1)');
    const checkbox = editor.getByRole('checkbox');
    await checkbox.evaluate(input => input.click());
    await expect(checkbox).not.toBeChecked();

    await page.reload();
    await expect(page.locator('#mountGate')).toBeHidden();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await page.getByRole('button', { name: '继续编辑' }).tap();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(page.locator('#fbar')).toBeVisible();
    await profile.tap();
    await expect(settings).toBeVisible();
    const menuBox = await settings.boundingBox();
    const profileBox = await profile.boundingBox();
    const toolbarBox = await page.locator('#fbar').boundingBox();
    expect(menuBox.y + menuBox.height).toBeLessThan(profileBox.y);
    expect(profileBox.y + profileBox.height).toBeLessThan(toolbarBox.y);
    await profile.tap();
    await editor.locator('p').tap();
    await page.keyboard.insertText('恢复编辑');
    await expect(editor.locator('p')).toContainText('恢复编辑');

    const marker = page.getByRole('button', { name: '水彩笔', exact: true });
    await marker.tap();
    const palette = page.getByRole('group', { name: '高亮颜色' });
    await expect(palette).toBeVisible();
    const paletteBox = await palette.boundingBox();
    const markerBox = await marker.boundingBox();
    expect(markerBox.width).toBe(44);
    expect(markerBox.height).toBe(44);
    expect(paletteBox.y + paletteBox.height).toBeLessThan(markerBox.y);
    expect(paletteBox.x).toBeGreaterThanOrEqual(0);
    expect(paletteBox.x + paletteBox.width).toBeLessThanOrEqual(360);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
});
