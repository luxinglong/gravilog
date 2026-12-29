const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 840, height: 900 }, isMobile: true, hasTouch: true });
const origin = 'https://appassets.androidplatform.net/app/';
let stage;

test.beforeAll(() => {
  stage = mkdtempSync(path.join(tmpdir(), 'gravilog-update-test-'));
  execFileSync(process.execPath, [path.resolve(__dirname, '../../scripts/stage-android-web.mjs'), stage]);
});
test.afterAll(() => rmSync(stage, { recursive: true, force: true }));

async function launch(page, response = 'available') {
  await page.route(origin + '**', route => route.fulfill({
    path: path.join(stage, route.request().url().slice(origin.length).split('?')[0]),
  }));
  await page.addInitScript(response => {
    window.calls = [];
    window.GravilogDevice = { isFoldable: () => true, setDarkMode() {}, hideKeyboard() {} };
    window.GravilogOneDrive = {
      request(id) { queueMicrotask(() => window.gravilogOneDriveResult(id, 'null')); },
    };
    window.GravilogDiary = {
      restoreFolder: () => 'null',
      initialize: () => '',
      readFile: (_, name) => JSON.stringify({
        data: name === 'diary.json' ? btoa(JSON.stringify({ doc: '<p>hello</p>' })) : null, revision: '1',
      }),
      writeFile: () => '{}',
      clearDraft() {},
    };
    window.GravilogUpdates = {
      version: () => '1.0.6',
      check() {
        calls.push('check');
        if (response) window.gravilogUpdateEvent(response, 1024 * 1024, '1.0.7');
      },
      download() { calls.push('download'); window.gravilogUpdateEvent('permission'); },
      install() { calls.push('install'); window.gravilogUpdateEvent('confirm'); },
    };
  }, response);
  await page.goto(origin + 'index.html');
}

test('offers the update after opening and runs the verified installer from the prompt', async ({ page }) => {
  await launch(page);
  const dialog = page.locator('#phoneUpdate');
  await expect(page.locator('#journalOpening')).toBeVisible();
  await expect(dialog).not.toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('1.0.7');
  await expect(page.locator('#profileSettings')).not.toBeVisible();
  expect(await page.evaluate(() => calls)).toEqual(['check']);
  await page.setViewportSize({ width: 350, height: 740 });
  await dialog.getByRole('button', { name: '下载并安装' }).tap();
  await expect(dialog).toContainText('等待安装授权');
  await page.evaluate(() => {
    gravilogUpdateEvent('downloading', 524288);
    gravilogUpdateEvent('verifying');
    gravilogUpdateEvent('ready');
  });
  await expect(dialog).toContainText('等待系统确认');
  expect(await page.evaluate(() => calls)).toEqual(['check', 'download', 'install']);
  await page.evaluate(() => gravilogBack());
  await expect(dialog).toBeVisible();
  await page.evaluate(() => gravilogUpdateEvent('cancelled'));
  await expect(dialog).toContainText('已取消');
  await page.evaluate(() => gravilogBack());
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'false');
});

test('wide startup ignores legacy pinning and keeps a manually opened calendar across update deferral', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('diary_calendar_pinned', '1'));
  await launch(page, null);
  const calendar = page.locator('#calendarPanel');
  await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'true');
  await expect(calendar).toBeHidden();
  await page.locator('#profileTrigger').tap();
  await page.locator('#profileMenu').getByRole('button', { name: '日历' }).tap();
  await expect(calendar).toBeVisible();
  await page.evaluate(() => gravilogUpdateEvent('available', 1048576, '1.0.7'));
  await page.locator('#phoneUpdateLater').tap();
  await expect(calendar).toBeVisible();
  await page.reload();
  await expect(calendar).toBeHidden();
});

test('deferral keeps the calendar closed and manual update available, without repeated prompts', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await launch(page);
  await page.locator('#phoneUpdateLater').tap();
  await expect(page.locator('#calendarPanel')).toBeHidden();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#phoneUpdate')).toBeHidden();
  expect(await page.evaluate(() => calls)).toEqual(['check']);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.locator('#profileTrigger').tap();
  await page.locator('#profileMenu [data-action="open-profile-settings"]').tap();
  const settings = page.locator('#profileSettings');
  await expect(settings).toContainText('1.0.7');
  await settings.locator('#profileUpdateCheck').tap();
  await expect(page.locator('#phoneUpdate')).toBeHidden();
  await settings.locator('#profileUpdateDownload').tap();
  expect(await page.evaluate(() => calls)).toEqual(['check', 'check', 'download']);
});

test('the transparent Gravilog mark follows the theme on both screens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await launch(page, 'latest');
  const logo = page.locator('.phone-header').getByRole('img', { name: 'Gravilog' });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveJSProperty('naturalWidth', 64);
  await expect(logo).toHaveCSS('filter', 'none');
  await expect(logo).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const svg = await logo.evaluate(async image => (await fetch(image.src)).text());
  expect(svg).not.toContain('<rect');
  expect(svg.match(/<path /g)).toHaveLength(4);
  const save = page.locator('#phoneSave');
  await expect(save).toHaveText('已保存');
  await expect(save).toHaveAccessibleName('已保存在此设备');
  expect(await save.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none');
  for (const width of [840, 360, 320]) {
    await page.setViewportSize({ width, height: 760 });
    const mark = await logo.boundingBox();
    const status = await page.locator('#phoneSave').boundingBox();
    const search = await page.locator('#diarySearchButton').boundingBox();
    expect(mark.x + mark.width).toBeLessThan(status.x);
    expect(mark.y + mark.height / 2).toBeCloseTo(status.y + status.height / 2, 0);
    expect(search.x - (status.x + status.width)).toBeGreaterThan(40);
    expect(await save.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(logo).toHaveCSS('filter', 'invert(1)');
});

test('a late result cannot interrupt typing and the dark page covers the bottom edge', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await launch(page, null);
  await page.locator('#doc p').tap();
  await page.evaluate(() => gravilogUpdateEvent('available', 1048576, '1.0.7'));
  await expect(page.locator('#phoneUpdate')).toBeHidden();
  await expect(page.locator('#profileTrigger')).toHaveClass(/has-update/);
  for (const id of ['html', 'body', '#fbar']) {
    await expect(page.locator(id)).toHaveCSS('background-color', 'rgb(25, 25, 24)');
  }
  const bar = await page.locator('#fbar').boundingBox();
  expect(bar.y + bar.height).toBeCloseTo(900, 0);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(253, 252, 248)');
});

for (const phase of ['latest', 'checkFailed']) {
  test('no disruptive startup dialog for ' + phase, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await launch(page, phase);
    await expect(page.locator('#doc')).toHaveAttribute('contenteditable', 'true');
    await expect(page.locator('#phoneUpdate')).toBeHidden();
    expect(await page.evaluate(() => calls)).toEqual(['check']);
  });
}
