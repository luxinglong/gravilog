const { test, expect } = require('@playwright/test');

test('keeps the editor toolbar and calendar clear of the desktop title bar on a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 480 });
  await page.addInitScript(() => {
    window.gravilogWindows = { versionInfo: async () => ({ version: '0.2.15', notes: [] }) };
  });
  await page.goto('/index.html');
  await page.addStyleTag({ url: '/scripts/windows/titlebar.css' });
  await page.addScriptTag({ url: '/scripts/windows/settings.js' });
  await page.evaluate(() => window.unlockEditor());

  const title = await page.locator('.windows-titlebar').boundingBox();
  const toolbar = page.locator('#fbar');
  const formatting = await toolbar.boundingBox();
  expect(formatting.y).toBeGreaterThan(title.y + title.height);

  expect(await toolbar.evaluate(el => el.scrollWidth)).toBe(await toolbar.evaluate(el => el.clientWidth));
  await page.getByRole('button', { name: '个人菜单' }).click();
  await page.getByRole('button', { name: '日历', exact: true }).click();
  const panel = page.getByRole('region', { name: '写作日历' });
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox()).y).toBeGreaterThanOrEqual(title.y + title.height);
});

test('macOS has no title bar or writing margin logo', async ({ page }) => {
  await page.addInitScript(() => { window.gravilogSettings = { platform: 'darwin' }; });
  await page.goto('/index.html');
  await page.addStyleTag({ url: '/desktop/settings.css' });
  await page.addScriptTag({ url: '/desktop/settings.js' });
  await page.evaluate(() => unlockEditor());
  await expect(page.locator('.desktop-titlebar')).toBeVisible();
  await expect(page.locator('.desktop-titlebar img')).toHaveCount(0);
  await expect(page.locator('.journal-brand')).toBeHidden();
});
