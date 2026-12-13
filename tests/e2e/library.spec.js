const { test, expect } = require('@playwright/test');
const { useDesktopMenuFixture } = require('./editor-menu-fixture.cjs');

test('links a dated paragraph to its book and keeps the shelf across reloads', async ({ page }) => {
  await useDesktopMenuFixture(page);
  await page.goto('/index.html');
  await page.evaluate(() => {
    unlockEditor();
    doc.innerHTML = '<p><span data-written-on="2024-03-02">从山脊看河流。</span></p>';
    window.editorMenuChoice = options => options.book ? 'book' : null;
  });
  const open = async () => {
    await page.locator('#profileTrigger').click();
    await page.locator('#libraryTrigger').click();
  };
  await open();
  await page.getByRole('button', { name: '添加书籍' }).click();
  const panel = page.locator('#libraryDetail');
  await panel.getByLabel('书名', {exact:true}).fill('山间手记');
  await panel.getByLabel('阅读状态').selectOption('在读');
  await panel.getByRole('button', {name:'保存',exact:true}).click();
  await page.locator('#libraryBack').click();
  await page.locator('#doc p').click({button:'right'});
  await page.locator('.lib-open').click();
  await expect(page.locator('#doc p')).toHaveAttribute('data-reading-book',/.+/);
  await page.reload();
  await page.evaluate(() => unlockEditor());
  await open();
  await page.locator('.lib-status').click();
  await expect(page.locator('#libraryFilter')).toHaveText('在读 ×');
  await page.locator('.lib-open').click();
  await panel.getByRole('button',{name:/从山脊看河流/}).click();
  await expect(page.locator('#doc')).toBeFocused();
  await page.evaluate(() => diaryLibrary.calendar('2024-03-02'));
  await expect(page.locator('#calendarBooks button')).toHaveAttribute('aria-label','山间手记');
  await page.evaluate(() => diaryLibrary.calendar(todayStr()));
  await expect(page.locator('#calendarBooks button')).toHaveCount(0);
});
