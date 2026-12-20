const { test, expect } = require('@playwright/test');
const { useDesktopMenuFixture } = require('./editor-menu-fixture.cjs');

test('links a dated paragraph to its book and keeps the shelf across reloads', async ({ page }) => {
  await useDesktopMenuFixture(page);
  await page.goto('/index.html');
  await page.evaluate(() => {
    unlockEditor();
    doc.innerHTML = '<p><span data-written-on="2024-03-02">从山脊看河流。</span></p>';
    window.editorMenuChoice = (options) => (options.book ? 'book' : null);
  });
  const open = async () => {
    await page.locator('#profileTrigger').click();
    await page.locator('#libraryTrigger').click();
  };
  await open();
  await page.getByRole('button', { name: '添加书籍' }).click();
  const panel = page.locator('#libraryDetail');
  await panel.getByLabel('书名', { exact: true }).fill('山间手记');
  await panel.getByLabel('阅读状态').selectOption('在读');
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('#libraryAccept').click();
  await page.locator('#libraryBack').click();
  await page.locator('#doc p').click({ button: 'right' });
  await page.locator('.lib-open').click();
  await expect(page.locator('#doc p')).toHaveAttribute('data-reading-book', /.+/);
  await page.reload();
  await page.evaluate(() => unlockEditor());
  await open();
  await page.locator('.lib-status').click();
  await expect(page.locator('#libraryTabs button[aria-pressed=true]')).toHaveText('在读1');
  await page.locator('.lib-open').click();
  await panel.getByRole('button', { name: /从山脊看河流/ }).click();
  await expect(page.locator('#doc')).toBeFocused();
  await page.evaluate(() => diaryLibrary.calendar('2024-03-02'));
  await expect(page.locator('#calendarBooks button')).toHaveAttribute('aria-label', '山间手记');
  await page.evaluate(() => diaryLibrary.calendar(todayStr()));
  await expect(page.locator('#calendarBooks button')).toHaveCount(0);
});

test('the reading slot, confirmations and notes share the actual journal metadata', async ({ page }) => {
  await useDesktopMenuFixture(page);
  await page.goto('/index.html');
  await page.evaluate(() => {
    unlockEditor();
    doc.replaceChildren();
    for (const [id, title, state] of [
      ['a', '悉达多', '在读'],
      ['b', '先写再说', '想读'],
    ]) {
      const row = document.createElement('template');
      row.dataset.libraryBook = JSON.stringify({ id, title, state, format: '纸书' });
      doc.append(row);
    }
    diaryLibrary.load();
    diaryLibrary.pick();
    window.editorMenuChoice = () => '在读';
  });
  const focus = page.locator('#libraryFocus');
  const detail = page.locator('#libraryDetail');
  const other = page.locator('.lib-open').filter({ hasText: '先写再说' });
  await expect(focus).toContainText('悉达多');
  await expect(focus.locator('.lib-art svg')).toBeVisible();
  await expect(other.locator('.lib-art')).toHaveCSS('padding', '0px');
  await expect(other.locator('.lib-art')).toHaveCSS('border-top-width', '0px');
  await expect(other.locator('.lib-art')).not.toHaveCSS('box-shadow', 'none');
  await other.click({ button: 'right' });
  await expect.poll(() => page.evaluate(() => window.editorMenuOptions.allowedReadingStates)).toEqual(['想读', '已读']);
  await expect(focus).toContainText('悉达多');
  await other.click();
  await expect(detail).toContainText('读完后才能');
  await expect(detail.getByText('开始阅读')).toHaveCount(0);
  await detail.getByText('编辑书目与阅读状态').click();
  await expect(detail.getByLabel('阅读状态').locator('option').nth(1)).toHaveJSProperty('disabled', true);
  await page.locator('#bookClose').click();
  await focus.getByText('写笔记').click();
  await detail.getByLabel('读书笔记').fill('水在流动。');
  await detail.getByText('保存笔记').click();
  await expect(page.locator('#doc [data-reading-book="a"] [data-written-on]')).toHaveText('水在流动。');
  await expect(focus).toContainText('1 条笔记');
  await focus.getByText('标为读完').click();
  await page.locator('#libraryCancel').click();
  await expect(focus).toContainText('悉达多');
  await focus.getByText('标为读完').click();
  await page.locator('#libraryAccept').click();
  await expect(focus).toContainText('下一本，读什么');
  await focus.getByText('从想读中选一本').click();
  await other.click();
  await detail.getByText('开始阅读').click();
  await page.locator('#libraryAccept').click();
  await expect(focus).toContainText('先写再说');
  await expect(page.locator('.lib-status[data-state="在读"]')).toHaveCount(1);
  for (const width of [1280, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 810 });
    expect(
      await page.locator('#library main').evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});
