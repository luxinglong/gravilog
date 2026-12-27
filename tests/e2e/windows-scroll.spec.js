const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.gravilogWindows = { versionInfo: async () => ({ version: '1.0.1', notes: [] }) };
  });
  await page.goto('/index.html');
  await page.evaluate(() => {
    unlockEditor();
    loadDiaryDocument(
      '<table><tbody><tr>' + '<td>可横向滚动</td>'.repeat(18) + '</tr></tbody></table>' +
        '<p>正文滚动测试</p>'.repeat(1200),
    );
    resetUndoHistory();
    doc.blur();
    getSelection().removeAllRanges();
    window.blockedGestures = 0;
    window.addEventListener('wheel', (e) => { if (e.defaultPrevented) window.blockedGestures++; }, { passive: true });
  });
});

test('Windows preserves fine deltas, wheel travel and immediate reversal without adding inertia', async ({ page }) => {
  const editor = page.locator('#doc');
  const position = () => editor.evaluate((node) => node.scrollTop);
  await editor.evaluate((node) => { node.scrollTop = 4000; });
  await editor.hover();
  const start = await position();
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 1);
  await expect.poll(position).toBe(start + 10);
  for (const amount of [120, 120, -120, -120]) await page.mouse.wheel(0, amount);
  await page.mouse.wheel(0, -80);
  await expect.poll(position).toBe(start - 70);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await position()).toBe(start - 70);
  expect(await page.evaluate(() => window.blockedGestures)).toBe(0);
});

test('Windows forwards margin input once and leaves wide tables and modified gestures alone', async ({ page }) => {
  const table = page.locator('#doc table');
  await table.hover();
  await page.mouse.wheel(90, 0);
  await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBe(90);
  const editor = page.locator('#doc');
  const box = await editor.boundingBox();
  await page.mouse.move(box.x - 20, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => editor.evaluate((node) => node.scrollTop)).toBe(120);
  expect(await page.evaluate(() => {
    for (const options of [{ ctrlKey: true }, { shiftKey: true }, { metaKey: true }, { deltaX: 100 }]) {
      docWrap.dispatchEvent(new WheelEvent('wheel', { ...options, deltaY: 50, cancelable: true, bubbles: true }));
    }
    return [doc.scrollTop, window.blockedGestures];
  })).toEqual([120, 0]);
});
