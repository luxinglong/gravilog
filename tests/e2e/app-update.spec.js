const { test, expect } = require('@playwright/test');

async function open(page, platform) {
  await page.addInitScript(platform => {
    window.calls = [];
    const version = '0.2.18';
    const size = 8 * 1024 * 1024;
    if (platform === 'android') {
      window.GravilogUpdates = {
        version: () => '0.2.17',
        check: () => window.gravilogUpdateEvent('available', size, version),
        download: () => window.gravilogUpdateEvent('permission'),
        install: () => window.calls.push('install'),
      };
    } else {
      window.gravilogWindows = {
        versionInfo: async () => ({ version: '0.2.17', notes: [] }),
        checkForUpdates: async () => ({ version, size }),
        onUpdate: fn => { window.report = fn; },
        downloadUpdate: () => new Promise((resolve, reject) => {
          window.finish = resolve;
          window.fail = reject;
          window.report({ phase: 'downloading', bytes: size / 4 });
        }),
        installUpdate: async () => { window.calls.push('install'); },
      };
    }
  }, platform);
  await page.goto('/index.html');
  await page.evaluate(() => { unlockEditor(); openProfileSettings(); });
  await expect(page.locator('#profileVersion')).toContainText('0.2.17');
  await expect(page.locator('#profileUpdateMessage')).toContainText('0.2.18');
  await page.locator('#profileUpdateDownload').click();
}

test('Windows shows byte progress and waits for writes before installing', async ({ page }) => {
  await open(page, 'windows');
  await expect(page.locator('#profileUpdateProgress')).toHaveJSProperty('value', 25);
  await expect(page.locator('#profileUpdateDetail')).toContainText('2.0 / 8.0 MB');
  await page.evaluate(() => {
    fileWritePromise = new Promise(resolve => { window.saved = resolve; });
    window.finish();
  });
  await expect(page.locator('#profileUpdateMessage')).toContainText('保存日记');
  await page.keyboard.press('Escape');
  await expect(page.locator('#profileSettings')).toBeVisible();
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await page.evaluate(() => window.saved());
  await expect(page.locator('#profileUpdateMessage')).toContainText('正在安装');
  expect(await page.evaluate(() => window.calls)).toEqual(['install']);
});

test('download failure, deferred install and dirty diary can all be retried', async ({ page }) => {
  await open(page, 'windows');
  await page.evaluate(() => window.fail());
  const action = page.locator('#profileUpdateDownload');
  await expect(action).toHaveText('重新下载');
  await action.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#profileSettings')).not.toBeVisible();
  await page.evaluate(() => { window.finish(); setPendingSync(true); });
  await page.evaluate(() => openProfileSettings());
  await expect(action).toHaveText('继续安装');
  await action.click();
  await expect(page.locator('#profileUpdateDetail')).toContainText('等待日记保存');
  await page.evaluate(() => { setPendingSync(false); mountConflict = {}; });
  await action.click();
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  expect(await page.evaluate(() => document.body.inert)).toBe(false);
  await page.evaluate(() => { mountConflict = null; });
  await action.click();
  expect(await page.evaluate(() => window.calls)).toEqual(['install']);
});

test('Android permission, download, system session progress and cancellation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, 'android');
  const event = (name, value) => page.evaluate(([name, value]) => window.gravilogUpdateEvent(name, value), [name, value]);
  await expect(page.locator('#profileUpdateMessage')).toHaveText('等待安装授权');
  await event('denied');
  await page.getByRole('button', { name: '前往授权' }).click();
  await event('downloading', 4 * 1024 * 1024);
  await expect(page.locator('#profileUpdatePercent')).toHaveText('50%');
  await event('verifying');
  await expect(page.locator('#profileUpdateProgress')).not.toHaveAttribute('value');
  await event('ready');
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual(['install']);
  await event('installing', 73);
  await expect(page.locator('#profileUpdatePercent')).toHaveText('73%');
  await event('confirm');
  await expect(page.locator('#profileUpdateMessage')).toHaveText('等待系统确认');
  await event('cancelled');
  await expect(page.locator('#profileUpdateDetail')).toContainText('已取消');
  expect(await page.evaluate(() => document.body.inert)).toBe(false);
  expect(await page.locator('#profileSettings').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#profileSettings')).not.toBeVisible();
});
