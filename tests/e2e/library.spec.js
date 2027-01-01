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
  await page.locator('#libraryMenuToggle').click();
  await page.getByRole('button', { name: '添加书籍' }).click();
  const panel = page.locator('#libraryDetail');
  await panel.getByLabel('书名', { exact: true }).fill('山间手记');
  await panel.getByLabel('页数', { exact: true }).fill('318');
  await panel.getByLabel('阅读状态').selectOption('在读');
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('#libraryAccept').click();
  await page.locator('#libraryClose').click();
  await expect(page.locator('#library')).toBeHidden();
  await page.locator('#doc p').click({ button: 'right' });
  await page.locator('.lib-open').click();
  await expect(page.locator('#doc p')).toHaveAttribute('data-reading-book', /.+/);
  await page.reload();
  await page.evaluate(() => unlockEditor());
  await open();
  await page.locator('.lib-status').click();
  await expect(page.locator('#libraryTabs button[aria-pressed=true]')).toHaveText('在读1');
  await page.locator('.lib-open').click();
  await expect(panel.locator('.lib-summary')).toContainText('318 页');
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

test('offers three views, preserves selection across them and always opens on the cabinet', async ({ page }) => {
  await page.goto('/index.html');
  const seed = () =>
    page.evaluate(() => {
      unlockEditor();
      doc.replaceChildren();
      for (let i = 0; i < 12; i++) {
        const record = document.createElement('template');
        record.dataset.libraryBook = JSON.stringify({
          id: 'volume-' + i,
          title: i === 4 ? 'A Very Long Book Title That Does Not Fit On One Spine' : '第' + i + '卷',
          author: '作者' + i,
          rating: i < 5 ? '9.1' : '7.9',
          state: i === 0 ? '在读' : '想读',
          format: '纸书',
        });
        doc.append(record);
      }
      diaryLibrary.load();
      diaryLibrary.pick();
      return diaryLibrary.metadata();
    });
  const original = await seed();
  const view = (name) => page.getByRole('group', { name: '书架视图' }).getByRole('button', { name });
  const grid = page.locator('#libraryGrid');
  const book = grid.locator('.lib-open').filter({ hasText: 'A Very Long' });
  const order = () => grid.locator('.lib-caption strong').allTextContents();
  const before = await order();
  await expect(page.locator('#libraryViews button')).toHaveText(['书柜', '列表', '封面']);
  await expect(view('书柜')).toHaveAttribute('aria-pressed', 'true');
  await expect(grid.locator('.lib-divided')).toHaveCount(1);
  const bays = grid.locator('.lib-tier');
  const [first, second] = await bays.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()));
  expect(first.right).toBeLessThan(second.left);
  expect(first.top).toBe(second.top);
  await expect(grid.locator('.lib-status').first()).toHaveCSS('height', '24px');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(grid.locator('.lib-divided')).toHaveCount(0);
  expect(await order()).toEqual(before);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(grid.locator('.lib-divided')).toHaveCount(1);
  await expect(grid.locator('.lib-spine').first()).toBeVisible();
  await expect(grid.locator('.lib-open').filter({ hasText: '第0卷' }).locator('.lib-art')).toBeVisible();
  await view('列表').click();
  await expect(grid.locator('.lib-list .lib-open')).toHaveCount(12);
  expect(await order()).toEqual(before);
  await view('书柜').click();
  await book.hover();
  await expect(book.locator('.lib-caption')).toContainText('作者4');
  await expect(page.locator('#libraryFocus .lib-author')).toHaveText('作者4');
  await book.press('Enter');
  await expect(page.locator('#bookHeading')).toContainText('A Very Long');
  await page.locator('#bookClose').click();
  await page.locator('#libraryAdvanced').click();
  await page.getByLabel('书架分组').selectOption({ index: 1 });
  await expect(grid.locator('.lib-group-heading')).toHaveCount(2);
  await page.locator('#libraryQuery').fill('作者4');
  await expect(grid.locator('.lib-open')).toHaveCount(1);
  await page.locator('#libraryQuery').clear();
  await page.locator('#libraryMenuToggle').click();
  await page.getByRole('button', { name: '选择书籍', exact: true }).click();
  await book.click();
  await view('封面').click();
  await expect(grid.locator('.lib-art')).toHaveCount(12);
  await expect(book).toHaveAttribute('aria-pressed', 'true');
  await view('书柜').click();
  await expect(book).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 320, height: 800 });
  await expect.poll(() => grid.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  expect(
    await grid
      .locator('.lib-spine-title')
      .first()
      .evaluate((title) => {
        const spine = title.parentElement.getBoundingClientRect();
        const text = title.getBoundingClientRect();
        return text.top >= spine.top && text.bottom <= spine.bottom;
      }),
  ).toBe(true);
  expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
  await page.locator('#libraryBrowse').click();
  await view('列表').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#library')).toBeHidden();
  await page.evaluate(() => diaryLibrary.pick());
  await page.locator('#libraryBrowse').click();
  await expect(view('书柜')).toHaveAttribute('aria-pressed', 'true');
  await view('封面').click();
  await page.reload();
  await seed();
  await page.locator('#libraryBrowse').click();
  await expect(view('书柜')).toHaveAttribute('aria-pressed', 'true');
  await expect(grid.locator('.lib-open')).toHaveCount(12);
});

async function openFullShelf(page) {
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/index.html');
  return page.evaluate(() => {
    unlockEditor();
    doc.replaceChildren();
    for (let i = 0; i < 184; i++) {
      const record = document.createElement('template');
      record.dataset.libraryBook = JSON.stringify({
        id: 'shelf-' + i,
        title: '书卷' + i,
        author: '作家' + i,
        state: i === 143 ? '在读' : i % 3 ? '想读' : '已读',
        format: '纸书',
        published: i % 2 ? '2024-03-05T00:00:00Z' : i < 3 ? '' : '2023-09',
        edition: i === 2 ? '测试出版社 · 2023-4' : '',
      });
      doc.append(record);
    }
    diaryLibrary.load();
    diaryLibrary.pick();
    return diaryLibrary.metadata();
  });
}

async function expectSharedSculpture(bay) {
  const image = bay.getByAltText('米开朗基罗《大卫》大理石胸像');
  await expect(image).toBeVisible();
  const ratio = await image.evaluate(async (img) => {
    await img.decode();
    return img.naturalHeight / img.naturalWidth;
  });
  expect(ratio).toBe(1.5);
  const bounds = await bay.boundingBox();
  const statue = await image.boundingBox();
  expect(statue.width).toBeLessThan(bounds.width * 0.46);
  expect(statue.height).toBeGreaterThan(bounds.height * 0.75);
  expect(statue.height).toBeLessThan(bounds.height * 0.86);
  expect(statue.y + statue.height).toBeCloseTo(bounds.y + bounds.height, 0);
  const cards = await bay.locator('.lib-card').evaluateAll((nodes) =>
    nodes.map((card) => {
      const { left, right } = card.getBoundingClientRect();
      return { left, right };
    }),
  );
  expect(cards.some((card) => card.right < statue.x)).toBe(true);
  expect(cards.some((card) => card.left > statue.x + statue.width)).toBe(true);
  expect(cards.every((card) => card.right < statue.x || card.left > statue.x + statue.width)).toBe(true);
}

test('browsing a full cabinet pulls books forward and follows the filtered keyboard order without editing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1260, height: 860 });
  const original = await openFullShelf(page);
  const grid = page.locator('#libraryGrid');
  const title = page.locator('#libraryFocus .lib-book-title');
  await expect(page.locator('#libraryLens, #libraryZoom')).toHaveCount(0);
  await expect(grid.locator('.lib-cabinet')).toHaveAttribute('data-columns', '5');
  await expect(grid.locator('.lib-tier')).toHaveCount(30);
  await expect(page.locator('.lib-pages')).toBeHidden();
  await expect(grid.locator('.lib-open')).toHaveCount(184);
  const sculpture = grid.locator('.lib-david');
  await expect(sculpture).toHaveCount(1);
  const shared = grid.locator('.lib-tier').nth(7);
  await expectSharedSculpture(shared);
  const neighbors = shared.locator('.lib-open');
  await neighbors.first().hover();
  await expect(neighbors.first()).toHaveClass(/lib-pulled/);
  await grid.locator('.lib-tier').nth(6).locator('.lib-open').last().press('ArrowRight');
  await expect(neighbors.first()).toBeFocused();
  await neighbors.last().press('ArrowRight');
  await expect(grid.locator('.lib-tier').nth(8).locator('.lib-open').first()).toBeFocused();
  await page.locator('#libraryTabs [data-state=""]').click();
  await expect(title).toHaveText('书卷143');
  await expect(page.locator('#libraryFocus .lib-edition')).toHaveText('2024-03-05');
  await grid.locator('.lib-open').nth(91).hover();
  await expect(title).toHaveText('书卷92');
  await expect(grid.locator('.lib-pulled')).toHaveCount(1);
  await grid.locator('.lib-open').nth(101).hover();
  await expect(title).toHaveText('书卷82');
  await page.keyboard.press('ArrowRight');
  await expect(title).toHaveText('书卷81');
  await expect(grid.locator('[aria-current=true]')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(title).toHaveText('书卷183');
  await page.locator('#libraryFocus').getByRole('button', { name: '上一本' }).click();
  await expect(title).toHaveText('书卷0');
  expect(await page.evaluate(() => localStorage.getItem('gravilog.library.recentVisits'))).toBeNull();
  await page.keyboard.press('/');
  const query = page.locator('#libraryQuery');
  await expect(query).toBeFocused();
  await query.fill('《书卷 143》');
  await expect(grid.locator('.lib-tier')).toHaveCount(1);
  await expect(sculpture).toHaveCount(0);
  await expect(grid.locator('.lib-open')).toHaveCount(1);
  await expect(title).toHaveText('书卷143');
  await query.fill('不存在的书名');
  await expect(grid.locator('.lib-cabinet')).toHaveCount(0);
  await expect(page.locator('#libraryFocus')).toBeHidden();
  await query.press('Escape');
  await expect(grid.locator('.lib-open')).toHaveCount(184);
  await page.locator('#libraryTabs [data-state="已读"]').click();
  await page.locator('#libraryViews [data-view="list"]').click();
  await expect(sculpture).toHaveCount(0);
  await expect(grid.locator('.lib-list .lib-open')).toHaveCount(62);
  await page.locator('#libraryFocus').getByRole('button', { name: '下一本' }).click();
  await expect(title).toHaveText('书卷180');
  expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
});

test.describe('touch shelf', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('one plus button, swipe preview and tap to open on a compact shelf', async ({ page }) => {
    const original = await openFullShelf(page);
    const shared = page.locator('#libraryGrid .lib-tier').nth(3);
    await expectSharedSculpture(shared);
    await expect(page.locator('#libraryLens,#libraryZoom')).toHaveCount(0);
    const plus = page.locator('#libraryMenuToggle');
    const preview = await page.locator('#libraryFocus').boundingBox();
    const trigger = await plus.boundingBox();
    expect(trigger.x).toBeGreaterThanOrEqual(preview.x + preview.width);
    expect(trigger.y + trigger.height / 2).toBeCloseTo(preview.y + preview.height / 2);
    expect(trigger.width).toBeGreaterThanOrEqual(44);
    expect(trigger.height).toBeGreaterThanOrEqual(44);
    await plus.tap();
    await expect(page.locator('#libraryAdd')).toBeVisible();
    const menu = await page.locator('#libraryMenu').boundingBox();
    expect(menu.y + menu.height).toBeLessThan(preview.y);
    expect(menu.x + menu.width).toBeLessThan(390);
    await plus.tap();
    await expect(page.locator('#libraryMenu')).toBeHidden();
    const target = page.locator('#libraryGrid .lib-open').first();
    const client = await page.context().newCDPSession(page);
    const beforeSwipe = await page.locator('.lib-book-title').textContent();
    const start = { x: 210, y: preview.y + preview.height / 2 };
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...start, x: 110 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.lib-book-title')).not.toHaveText(beforeSwipe);
    await expect(page.locator('#libraryDetail')).toBeHidden();
    await target.tap();
    await expect(page.locator('#bookHeading')).toHaveText('书卷183');
    await page.locator('#bookClose').tap();
    await page.setViewportSize({ width: 320, height: 760 });
    await expect(page.locator('#libraryGrid .lib-cabinet')).toHaveAttribute('data-columns', '2');
    await expectSharedSculpture(shared);
    await page.locator('#libraryBrowse').tap();
    await page.getByLabel('出版年份筛选').selectOption('2024');
    await page.locator('#libraryBrowse').tap();
    await page.locator('#libraryTabs [data-state="在读"]').tap();
    await expect(page.locator('#libraryBrowse')).toHaveText('在读 · 2024');
    await expect(page.locator('#libraryTools')).toBeHidden();
    await expect(page.locator('.lib-card:not(.lib-dim)')).toHaveCount(1);
    await expect(page.locator('#libraryMenuToggle svg')).toBeVisible();
    expect(
      await page.locator('#library main').evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
  });

  test('keeps the action menu usable during selection, search and rotation', async ({ page }) => {
    const original = await openFullShelf(page);
    const plus = page.locator('#libraryMenuToggle');
    const menu = page.locator('#libraryMenu');
    const before = await plus.boundingBox();
    await plus.tap();
    await menu.getByText('选择书籍').tap();
    await expect(page.locator('#libraryFocus')).toBeHidden();
    expect(await plus.boundingBox()).toEqual(before);
    await plus.tap();
    await menu.getByText('取消选择').tap();
    for (const view of ['封面', '列表']) {
      await page.locator('#libraryBrowse').tap();
      await page.locator('#libraryViews').getByText(view).tap();
      await page.locator('#library main').evaluate((node) => (node.scrollTop = node.scrollHeight));
      // The final scroll offset is rounded to a whole CSS pixel.
      const afterScroll = await plus.boundingBox();
      expect(afterScroll.x).toBe(before.x);
      expect(Math.abs(afterScroll.y - before.y)).toBeLessThan(1);
    }
    await page.locator('#libraryBrowse').tap();
    await page.locator('#libraryQuery').fill('no such title');
    await page.locator('#libraryBrowse').tap();
    const blank = await page.locator('.lib-empty').boundingBox();
    const emptyPlus = await plus.boundingBox();
    expect(emptyPlus.x + emptyPlus.width / 2).toBeCloseTo(195);
    expect(emptyPlus.y).toBeGreaterThan(blank.y + blank.height);
    await plus.tap();
    await expect(page.locator('#libraryAdd')).toBeInViewport();
    await page.setViewportSize({ width: 700, height: 350 });
    await expect(page.locator('#libraryImportEpub')).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(menu).toBeHidden();
    await expect(page.locator('.lib-compact-title #libraryMenuToggle')).toBeVisible();
    await plus.tap();
    await expect(page.locator('#libraryImportEpub')).toBeInViewport();
    await page.setViewportSize({ width: 1260, height: 860 });
    await expect(menu).toBeHidden();
    await expect(page.locator('.lib-heading #libraryMenuToggle')).toBeVisible();
    await expect(plus).toHaveCount(1);
    expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
  });

  test('keeps the header to one row and the shelf in place when browsing options open', async ({ page }) => {
    await openFullShelf(page);
    const toggle = page.locator('#libraryBrowse');
    const tools = page.locator('#libraryTools');
    const cabinet = page.locator('.lib-cabinet');
    for (const width of [320, 390, 713, 750, 844, 940]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(toggle).toBeVisible();
      await expect(tools).toBeHidden();
      await expect(page.locator('#library .lib-header button:visible')).toHaveCount(width <= 844 ? 1 : 2);
      await expect(page.locator('#libraryMenuToggle')).toBeInViewport();
      await expect(page.locator('#library .lib-header')).toHaveCSS('height', '54px');
      await expect(toggle).toHaveText('图书馆');
      const titleLeft = await toggle.evaluate(
        (button) => button.getBoundingClientRect().left + parseFloat(getComputedStyle(button).paddingLeft),
      );
      expect(titleLeft).toBeCloseTo((await page.locator('.lib-wrap').boundingBox()).x, 0);
      await expect.poll(async () => (await cabinet.boundingBox()).y).toBeLessThan(95);
      const before = await cabinet.boundingBox();
      await toggle.tap();
      await expect(tools).toBeVisible();
      await expect(page.locator('#libraryQuery')).not.toBeFocused();
      await expect(page.locator('#libraryViews button:visible')).toHaveCount(3);
      expect(await cabinet.boundingBox()).toEqual(before);
      await page.touchscreen.tap(width / 2, 400);
      await expect(tools).toBeHidden();
      await expect(page.locator('#libraryDetail')).toBeHidden();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#libraryFocus .lib-actions')).toBeHidden();
    await expect(page.locator('#libraryFocus .lib-paging span')).toBeHidden();
    const bar = await page.locator('#libraryFocus').boundingBox();
    expect(bar.height).toBeLessThan(80);
    expect(bar.y + bar.height).toBe(844);
    await page.locator('#libraryFocus .lib-book-title').tap();
    await expect(page.locator('#libraryDetail').getByText('写笔记')).toBeVisible();
    await page.locator('#bookClose').tap();
    await page.keyboard.press('/');
    await expect(page.locator('#libraryQuery')).toBeFocused();
    await page.locator('#libraryQuery').fill('书卷143');
    await page.keyboard.press('Enter');
    await expect(tools).toBeHidden();
    await expect(page.locator('#libraryGrid .lib-open')).toHaveCount(1);
    await toggle.tap();
    await page.locator('#libraryQuery').clear();
    await page.keyboard.press('Escape');
    await expect(tools).toBeHidden();
    await expect(page.locator('#library')).toBeVisible();
    await toggle.tap();
    await page.setViewportSize({ width: 1260, height: 860 });
    await expect(toggle).toBeHidden();
    await expect(tools).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(tools).toBeHidden();
    await toggle.tap();
    await tools.getByRole('button', { name: '关闭图书馆' }).tap();
    await expect(page.locator('#library')).toBeHidden();
  });
});

test('the plus disclosure contains all commands and handles the keyboard and batch selection', async ({ page }) => {
  const original = await openFullShelf(page);
  const toggle = page.locator('#libraryMenuToggle');
  const menu = page.locator('#libraryMenu');
  await expect(page.getByRole('dialog', { name: '图书馆' })).toBeVisible();
  await expect(page.locator('#library img[alt="Gravilog"], #libraryBack, #libraryMacBack')).toHaveCount(0);
  await expect(page.locator('#library')).not.toContainText('返回日记');
  await expect(page.locator('.lib-controls button:visible')).toHaveCount(1);
  const title = await page.locator('#libraryTitle').boundingBox();
  expect(title.y).toBeLessThan(48);
  expect(title.x).toBeCloseTo((await page.locator('#libraryQuery').boundingBox()).x, 0);
  const filter = await page.locator('#libraryAdvanced').boundingBox();
  const plus = await toggle.boundingBox();
  expect(plus.x).toBeGreaterThan(title.x + title.width);
  expect(plus.x + plus.width / 2).toBeCloseTo(filter.x + filter.width / 2);
  expect(plus.y + plus.height / 2).toBeCloseTo(title.y + title.height / 2, 0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.press('ArrowDown');
  await expect(page.locator('#libraryAdd')).toBeFocused();
  const dropdown = await menu.boundingBox();
  expect(dropdown.y).toBeGreaterThan(plus.y + plus.height);
  expect(dropdown.x + dropdown.width).toBeLessThan((await page.locator('#libraryGrid').boundingBox()).x);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#libraryImportEpub')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(page.locator('#library')).toBeVisible();
  await toggle.click();
  await menu.getByRole('button', { name: '选择书籍' }).click();
  await expect(menu).toBeHidden();
  await page.locator('#libraryTabs [data-state="已读"]').click();
  await toggle.click();
  await menu.getByText('全选当前结果').click();
  await expect(page.locator('[data-select-book][aria-pressed=true]')).toHaveCount(62);
  await expect(page.locator('.lib-controls button:visible')).toHaveCount(1);
  await toggle.click();
  await expect(menu.getByText('删除（62）')).toBeEnabled();
  await menu.getByText('取消选择').click();
  await expect(page.locator('[data-select-book]')).toHaveCount(0);
  expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
});

test('status and publication year light up the same physical books without rearranging the cabinet', async ({
  page,
}) => {
  const original = await openFullShelf(page);
  const grid = page.locator('#libraryGrid');
  const lit = grid.locator('.lib-card:not(.lib-dim)');
  const year = (label) => page.locator('#libraryYears').getByRole('button', { name: label, exact: true });
  const state = (label) => page.locator('#libraryTabs [data-state="' + label + '"]');
  const title = page.locator('#libraryFocus .lib-book-title');
  const positions = () =>
    grid.locator('.lib-open').evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
  const before = await positions();
  const cabinet = await grid.locator('.lib-cabinet').elementHandle();
  await state('在读').click();
  await expect(lit).toHaveCount(1);
  await expect(title).toHaveText('书卷143');
  await state('想读').click();
  await expect(lit).toHaveCount(121);
  await state('已读').click();
  await expect(lit).toHaveCount(62);
  await year('2024').click();
  await expect(lit).toHaveCount(31);
  await expect(title).toHaveText('书卷183');
  await expect(grid.locator('.lib-dim').first()).toHaveCSS('opacity', '0.6');
  await page.keyboard.press('ArrowRight');
  await expect(title).toHaveText('书卷177');
  await expect(grid.locator('.lib-pulled')).toBeFocused();
  await page.keyboard.press('End');
  await expect(title).toHaveText('书卷3');
  await page.locator('#libraryFocus').getByRole('button', { name: '下一本' }).click();
  await expect(title).toHaveText('书卷183');
  expect(await cabinet.evaluate((node) => node.isConnected)).toBe(true);
  expect(await positions()).toEqual(before);
  await page.locator('[data-view="list"]').click();
  await expect(grid.locator('.lib-list .lib-card')).toHaveCount(31);
  await page.locator('[data-view="covers"]').click();
  await expect(grid.locator('.lib-stack .lib-card')).toHaveCount(31);
  await page.locator('[data-view="mixed"]').click();
  await expect(grid.locator('.lib-card')).toHaveCount(184);
  await year('2023').click();
  await page.locator('#libraryQuery').fill('不存在的书名');
  await page.locator('#libraryQuery').clear();
  await expect(year('2023')).toHaveAttribute('aria-pressed', 'true');
  await expect(lit).toHaveCount(30);
  await state('在读').click();
  await expect(lit).toHaveCount(0);
  await expect(page.locator('#libraryFocus')).toContainText('没有符合条件的书');
  await state('').click();
  await expect(lit).toHaveCount(91);
  await year('年份未知').click();
  await expect(lit).toHaveCount(1);
  await expect(title).toHaveText('书卷0');
  await year('全部年份').click();
  await expect(lit).toHaveCount(184);
  expect(await page.evaluate(() => diaryLibrary.metadata())).toBe(original);
});

test('an extracted cover has depth and does not alter the hit area or trap adjacent books', async ({ page }) => {
  await openFullShelf(page);
  const grid = page.locator('#libraryGrid');
  for (const selector of ['.lib-tier:not(.lib-horizontal) [data-facing=spine]', '.lib-horizontal .lib-card']) {
    const books = grid.locator(selector + ' .lib-open');
    const first = books.first();
    const rect = await first.boundingBox();
    await first.hover();
    const jacket = first.locator('.lib-jacket');
    await expect(jacket.locator('.lib-art')).toBeVisible();
    await expect
      .poll(async () => {
        const b = await jacket.boundingBox();
        return Math.min(b.height, b.width);
      })
      .toBeGreaterThan(10);
    expect(await first.boundingBox()).toEqual(rect);
    await books.nth(1).hover();
    await expect(books.nth(1)).toHaveClass(/lib-pulled/);
    await expect(first).not.toHaveClass(/lib-pulled/);
  }
  await page.mouse.move(10, 10);
  await expect(grid.locator('.lib-jacket .lib-art')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await grid.locator('.lib-open').first().hover();
  await expect(page.locator('#libraryFocus .lib-book-title')).toHaveText('书卷183');
  await expect(grid.locator('.lib-pulled')).toHaveCount(0);
});

test('live cabinet resize reuses the books, preview and filter, even across a column change', async ({ page }) => {
  await page.setViewportSize({width:1260,height:860});
  const original = await openFullShelf(page);
  await page.locator('#libraryTabs [data-state="已读"]').click();
  const grid = page.locator('#libraryGrid');
  const current = grid.locator('[aria-current=true]');
  await current.focus();
  const result = await grid.evaluate(async node => {
    const cabinet = node.querySelector('.lib-cabinet');
    const preview = document.querySelector('#libraryFocus .lib-book-title');
    const active = document.activeElement;
    const cards = [...node.querySelectorAll('.lib-card')];
    const dimmed = cards.map(card=>card.classList.contains('lib-dim'));
    const start = cabinet.dataset.columns;
    let repacks = 0;
    const observer = new MutationObserver(() => repacks++);
    observer.observe(cabinet,{childList:true});
    const frame = () => new Promise(resolve=>requestAnimationFrame(resolve));
    let resized = 0;
    const sizes = new ResizeObserver(entries=>resized+=entries.length);
    cards.forEach(card=>sizes.observe(card));
    await frame();
    await frame();
    resized = 0;
    const width = node.clientWidth;
    for (let i=1; i<=12; i++) {
      node.style.width = Math.round(width - (width-360)*i/12)+'px';
      await frame();
    }
    await frame();
    const during = repacks;
    const surface = node.querySelector('.lib-surface');
    const moving = getComputedStyle(surface).transform !== 'none' && surface.clientWidth === width;
    sizes.disconnect();
    const deadline = performance.now()+2500;
    while (node.classList.contains('lib-sizing') && performance.now()<deadline) await frame();
    observer.disconnect();
    const sameOrder = [...node.querySelectorAll('.lib-card')].every((card,i)=>
      card === cards[i] && card.classList.contains('lib-dim') === dimmed[i]);
    return {
      during,repacks,resized,moving,sameOrder,changed:cabinet.dataset.columns!==start,
      settled:surface.clientWidth===node.clientWidth && getComputedStyle(surface).transform==='none',
      focused:document.activeElement===active && active.isConnected,
      preview:preview===document.querySelector('#libraryFocus .lib-book-title'),
      fits:node.scrollWidth<=node.clientWidth+1,
    };
  });
  expect(result).toEqual({during:0,repacks:1,resized:0,moving:true,settled:true,sameOrder:true,changed:true,focused:true,preview:true,fits:true});
  await expect(grid.locator('.lib-card')).toHaveCount(144);
  await expect(page.locator('.lib-pages span')).toHaveText('1 / 2 页');
  expect(await page.evaluate(()=>diaryLibrary.metadata())).toBe(original);
  await grid.evaluate(node=>node.style.width='');
  await page.locator('#libraryViews [data-view="list"]').click();
  await expect(grid.locator('.lib-list')).toHaveCount(1);
  await page.locator('#libraryClose').click();
  await expect(grid.locator('.lib-card')).toHaveCount(0);
});
