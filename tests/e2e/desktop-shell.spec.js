const { test, expect } = require('@playwright/test');

test('keeps the editor toolbar and calendar clear of the desktop title bar on a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 480 });
  await page.addInitScript(() => {
    window.gravilogSettings = { platform: 'win32', versionInfo: async () => ({ version: '0.2.10', notes: [] }) };
  });
  await page.goto('/index.html');
  await page.addStyleTag({ url: '/desktop/settings.css' });
  await page.addScriptTag({ url: '/desktop/settings.js' });
  await page.evaluate(() => window.unlockEditor());

  const title = await page.locator('.desktop-titlebar').boundingBox();
  const toolbar = page.locator('#fbar');
  const trigger = page.getByRole('button', { name: '打开日历' });
  const formatting = await toolbar.boundingBox();
  const calendar = await trigger.boundingBox();
  expect(formatting.y).toBeGreaterThan(title.y + title.height);
  expect(calendar.y).toBeGreaterThan(title.y + title.height);
  expect(formatting.x + formatting.width).toBeLessThan(calendar.x);

  expect(await toolbar.evaluate(el => el.scrollWidth)).toBe(await toolbar.evaluate(el => el.clientWidth));
  await expect(page.getByRole('button', { name: '个人菜单' })).toHaveCount(1);
  await trigger.click();
  const panel = page.getByRole('region', { name: '写作日历' });
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox()).y).toBeGreaterThanOrEqual(formatting.y + formatting.height);
});
