const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Shanghai' });

test('keeps the cover display read-only and restores the inner screen layout and reading preference', async ({ page }) => {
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
        isFoldable: () => !sessionStorage.ordinaryPhone,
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
        readFile: (_id, file) => JSON.stringify({
          data: sessionStorage[file] ?? (file === 'diary.json' ? data : null), revision: '1',
        }),
        writeFile(_id, file, bytes) {
          sessionStorage[file] = bytes;
          return JSON.stringify({ revision: '1' });
        },
        clearDraft() { sessionStorage.removeItem('draft.json'); },
      };
    }, encoded);
    await page.clock.setFixedTime(new Date('2026-12-12T12:00:00+08:00'));
    await page.goto(`${origin}/app/index.html`);

    const editor = page.locator('#doc');
    const code = editor.locator('pre > code').first();
    const profile = page.getByRole('button', { name: '个人菜单' });
    const calendar = page.getByRole('region', { name: '写作日历' });
    const mode = page.getByRole('button', { name: '仅阅览' });
    const calendarButton = page.locator('#profileMenu').getByRole('button', { name: '日历' });
    const toggleCalendar = async () => {
      await profile.tap();
      await calendarButton.tap();
      await expect(page.locator('#profileMenu')).toBeHidden();
    };
    const checkCover = async () => {
      await expect(editor).toHaveAttribute('contenteditable', 'false');
      await expect(mode).toBeVisible();
      await expect(mode).toBeDisabled();
      await expect(mode).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#fbar')).toBeHidden();
      await expect(page.locator('.phone-header > [data-action="toggle-calendar"]')).toHaveCount(0);
      await expect(page.locator('#calendarPanel')).toBeHidden();
      await expect(profile).toBeEnabled();
      await expect(page.locator('.phone-header')).not.toContainText(/只读|仅阅览|继续编辑/);
      const rect = await editor.boundingBox();
      expect(rect.x).toBeGreaterThanOrEqual(20);
      expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize().width - 20);
    };
    await expect(page.locator('#mountGate')).toBeHidden();
    await expect(page.locator('#journalOpening .opening-mark i')).toHaveCount(4);
    await expect(page.locator('#journalOpening')).toHaveCount(0);
    await checkCover();
    await profile.tap();
    await expect(page.locator('#profileMenu')).toBeVisible();
    await expect(calendarButton).toBeHidden();
    await expect(page.locator('#taskTrigger')).toBeHidden();
    await expect(page.locator('#libraryTrigger')).toBeHidden();
    await page.locator('#profileMenu [data-action="open-profile-settings"]').tap();
    await expect(page.locator('#profileSettings')).toBeVisible();
    await expect(page.locator('#profileStorage')).toBeHidden();
    await page.getByRole('button', { name: '关闭设置' }).tap();
    await checkCover();
    await editor.locator('p').tap();
    await page.keyboard.insertText('不能编辑');
    await expect(editor.locator('p')).toHaveText('正文');
    await page.locator('#diarySearchButton').tap();
    await page.locator('#diarySearch input').fill('正文');
    await page.locator('.search-results button').first().tap();
    await checkCover();
    await page.setViewportSize({ width: 760, height: 360 });
    await checkCover();
    await page.setViewportSize({ width: 840, height: 900 });
    await expect(mode).toBeEnabled();
    await expect(mode).toHaveAttribute('aria-pressed', 'false');
    await expect(calendarButton).toBeHidden();
    await expect(calendar).toBeHidden();
    const fullWidth = (await editor.boundingBox()).width;
    await toggleCalendar();
    await expect(calendar).toBeVisible();
    const rect = await editor.boundingBox();
    expect(rect.width).toBeLessThan(fullWidth);
    expect(rect.x).toBeGreaterThanOrEqual(28);
    expect(rect.x + rect.width + 28).toBeLessThanOrEqual((await calendar.boundingBox()).x);
    for (const id of ['#phoneSave', '#profileTrigger', '#phoneReadingMode']) {
      const header = await page.locator(id).boundingBox();
      expect(header.y + header.height).toBeLessThanOrEqual(rect.y);
    }
    await page.setViewportSize({ width: 360, height: 760 });
    await checkCover();
    await page.setViewportSize({ width: 840, height: 900 });
    await expect(mode).toBeEnabled();
    await expect(calendar).toBeHidden();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(editor.locator('p')).toHaveCSS('font-size', '16px');
    await expect(editor.locator('p')).toHaveCSS('line-height', '28.8px');
    await mode.tap();
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
    await expect(mode).toHaveText('');
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(page.locator('#fbar')).toBeHidden();
    await profile.tap();
    const heatmapDay = await page.locator('#profileWritingGrid button').first().boundingBox();
    expect(heatmapDay.width).toBe(heatmapDay.height);
    const square = await page.locator('#profileWritingGrid button').first().evaluate(el =>
      parseFloat(getComputedStyle(el, '::before').width));
    expect(square).toBe(16);
    expect(heatmapDay.width - square).toBe(6);
    expect((await page.locator('#taskTrigger').boundingBox()).y).toBe((await page.locator('#libraryTrigger').boundingBox()).y);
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
    if (!await calendar.isVisible()) await toggleCalendar();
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
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
    await mode.tap();
    await expect(mode).toHaveAttribute('aria-pressed', 'false');
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(page.locator('#fbar')).toBeVisible();
    await profile.tap();
    await expect(settings).toBeVisible();
    const menuBox = await settings.boundingBox();
    const profileBox = await profile.boundingBox();
    const toolbarBox = await page.locator('#fbar').boundingBox();
    expect(menuBox.y).toBeGreaterThan(profileBox.y + profileBox.height);
    expect(profileBox.y + profileBox.height).toBeLessThan(toolbarBox.y);
    await profile.tap();
    await editor.locator('p').tap();
    await page.keyboard.insertText('恢复编辑');
    await expect(editor.locator('p')).toContainText('恢复编辑');
    await profile.tap();
    await expect(settings).toBeVisible();
    await profile.tap();
    await expect(settings).toBeHidden();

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
    expect(paletteBox.x + paletteBox.width).toBeLessThanOrEqual(840);

    await page.setViewportSize({ width: 360, height: 760 });
    await checkCover();
    await page.waitForFunction(() => sessionStorage['diary.json'] && !fileWritePending);
    await page.reload();
    await checkCover();
    await expect(editor.locator('p')).toContainText('恢复编辑');
    await page.evaluate(() => { sessionStorage.ordinaryPhone = 'yes'; });
    await page.reload();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(profile).toBeEnabled();
    await toggleCalendar();
    await expect(calendar).toBeVisible();
    await expect(editor).toBeHidden();
    await toggleCalendar();
    await expect(editor).toBeVisible();
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
});
