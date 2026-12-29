const { test, expect } = require('@playwright/test');

test.use({ timezoneId: 'Asia/Shanghai' });

async function openDiary(page, snapshot, time = '2026-12-06T12:00:00+08:00') {
  if (time) await page.clock.setFixedTime(new Date(time));
  await page.goto('/index.html');
  await page.evaluate(data => {
    if (data) window.saveLocalSnapshot(data);
    window.unlockEditor();
  }, snapshot);
}

async function openWritingCalendar(page) {
  await page.getByRole('button', { name: '个人菜单' }).click();
  await page.getByRole('navigation', { name: '个人菜单' }).getByRole('button', { name: '日历', exact: true }).click();
}

test('navigates all four views using the keyboard without moving focus into the diary', async ({ page }) => {
  await openDiary(page);
  const trigger = page.getByRole('button', { name: '个人菜单' });
  const calendar = page.getByRole('region', { name: '写作日历' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const entry = page.getByRole('button', { name: '日历', exact: true });
  await expect(entry).toBeFocused();
  await entry.press('Enter');
  await expect(calendar.getByRole('button', { name: '月', exact: true })).toBeFocused();
  await expect(calendar.getByRole('heading')).toHaveText('2026年12月');

  await page.keyboard.press('ArrowRight');
  const monday = calendar.getByRole('button', { name: '12月7日周一' });
  await expect(monday).toBeFocused();
  await expect(monday).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('2');
  await expect(calendar.getByRole('button', { name: '周', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(calendar.getByRole('heading')).toHaveText('12月7日 – 12月13日');
  await page.keyboard.press('PageDown');
  await expect(calendar.getByRole('heading')).toHaveText('12月14日 – 12月20日');
  await page.keyboard.press('Enter');
  await expect(calendar.getByRole('heading')).toHaveText('2026年12月14日');

  await page.keyboard.press('4');
  await expect(calendar.getByRole('heading')).toHaveText('2026年');
  await expect(calendar.getByRole('button', { name: '2026年12月' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(calendar.getByRole('button', { name: '2027年1月' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(calendar.getByRole('heading')).toHaveText('2027年1月');
  await page.keyboard.press('1');
  await expect(calendar.getByRole('heading')).toHaveText('2027年1月1日');
  await page.keyboard.press('3');
  await expect(calendar.getByRole('heading')).toHaveText('2027年1月');

  await page.keyboard.press('Escape');
  await expect(calendar).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('shows the current hour and minute on a full-day scale with rest hours folded', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-06T14:36:05+08:00') });
  await openDiary(page, undefined, null);
  await openWritingCalendar(page);
  const calendar = page.getByRole('region', { name: '写作日历' });
  await calendar.getByRole('button', { name: '日', exact: true }).click();
  await expect(calendar.locator('time')).toHaveText('14:36');
  await expect(calendar.locator('.cal-clock-hour')).toHaveText('下午 · 14:00–15:00');
  await expect(calendar.locator('.cal-tick[data-active]')).toHaveText('14:00');
  await expect(calendar.locator('.cal-rest .cal-track')).toBeHidden();
  await expect(calendar.locator('.cal-track[data-start="6"] .cal-tick')).toHaveCount(18);
  await expect(calendar.locator('.cal-day-end')).toHaveText('24:00');
  const minuteLine = calendar.locator('.cal-track[data-current] .cal-now-line');
  const position = () => minuteLine.evaluate(line => parseFloat(getComputedStyle(line).top));
  const before = await position();
  await page.clock.fastForward(60_000);
  await expect(calendar.locator('time')).toHaveText('14:37');
  expect(await position()).toBeGreaterThan(before);

  await calendar.getByRole('button', { name: '上一页' }).click();
  await expect(calendar.locator('time')).toBeHidden();
  await expect(calendar.locator('.cal-clock-hour')).toHaveText('00:00–24:00');
  await expect(calendar.locator('.cal-track[data-current]')).toHaveCount(0);
});

test('indicates the current hour overnight and locates it when the rest strip is opened', async ({ page }) => {
  await openDiary(page, undefined, '2026-12-06T02:18:00+08:00');
  await openWritingCalendar(page);
  const calendar = page.getByRole('region', { name: '写作日历' });
  await calendar.getByRole('button', { name: '日', exact: true }).click();
  await expect(calendar.locator('time')).toHaveText('02:18');
  await expect(calendar.locator('.cal-clock-hour')).toHaveText('休息时段 · 02:00–03:00');
  const rest = calendar.locator('.cal-rest');
  await expect(rest).toHaveAttribute('data-current', '');
  await expect(rest.locator('.cal-now-line')).toBeHidden();
  await rest.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(rest.locator('.cal-now-line')).toBeVisible();
  await expect(rest.locator('.cal-tick')).toHaveCount(6);
  await expect(rest.locator('.cal-tick[data-active]')).toHaveText('02:00');
  await expect(calendar.locator('.cal-track[data-start="6"] .cal-now-line')).toBeHidden();
});

test('opens and pins in the same right-side position without shifting or defocusing the editor', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 820 });
  await openDiary(page);
  const editor = page.locator('#doc');
  await editor.evaluate(doc => {
    for (let index = 0; index < 100; index++) doc.append(Object.assign(document.createElement('p'), { textContent: `日记 ${index}` }));
    doc.focus();
    getSelection().collapse(doc.children[20].firstChild, 2);
    doc.scrollTop = 400;
  });
  const measure = () => editor.evaluate(doc => {
    const { x, width } = doc.getBoundingClientRect();
    return { x, width, scroll: doc.scrollTop, caret: getSelection().anchorOffset };
  });
  const before = await measure();
  const calendar = page.getByRole('region', { name: '写作日历' });
  await openWritingCalendar(page);
  const floating = await calendar.boundingBox();
  expect(floating.x).toBeGreaterThan(before.x + before.width);
  expect(floating.x + floating.width).toBe(1682);
  expect(await measure()).toEqual(before);
  await expect(editor).toBeFocused();

  await calendar.getByRole('button', { name: '固定在右侧' }).click();
  const pinned = await calendar.boundingBox();
  expect([pinned.x, pinned.y, pinned.width]).toEqual([floating.x, floating.y, floating.width]);
  expect(await measure()).toEqual(before);
  await expect(editor).toBeFocused();
  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await expect(calendar.getByRole('button', { name: '取消固定' })).toHaveAttribute('aria-pressed', 'true');
  const restored = await calendar.boundingBox();
  expect([restored.x, restored.y, restored.width]).toEqual([floating.x, floating.y, floating.width]);
});

test('separates writing marks and lunar details, and preserves legacy schedules', async ({ page }) => {
  const schedule = { id: 'legacy', start: 540, duration: 30, category: 'work', text: '旧安排 <示例>' };
  await openDiary(page, {
    doc: '',
    dates: ['2026-12-04', '2026-12-05', '2026-12-06'],
    stats: { '2026-12-06': 1234 },
    todos: { '2026-12-05': [schedule] },
  });
  await openWritingCalendar(page);
  const calendar = page.getByRole('region', { name: '写作日历' });
  const today = calendar.getByRole('button', { name: '12月6日周日，有写作记录' });
  await expect(today).toHaveText('6');
  await expect(today.locator('.cal-mark')).toBeVisible();
  await expect(today).toHaveAttribute('aria-current', 'date');
  await expect(calendar.locator('.cal-details')).toContainText('农历');
  await expect(calendar.locator('.cal-details')).toContainText('1,234 字');
  await calendar.getByRole('button', { name: '12月25日周五' }).click();
  await expect(calendar.locator('.cal-details')).toContainText('圣诞节');

  await expect(calendar.getByRole('button', { name: '12月4日周五，有写作记录' })).toBeVisible();
  const saturday = calendar.getByRole('button', { name: '12月5日周六', exact: true });
  await expect(saturday.locator('.cal-mark')).toHaveCount(0);
  await saturday.click();
  await expect(calendar.locator('.cal-details')).toContainText('暂无写作记录');
  await calendar.getByRole('button', { name: '日', exact: true }).click();
  await calendar.getByText('旧日程（1）').click();
  await expect(calendar.getByText('旧安排 <示例>')).toBeVisible();
  expect(await page.evaluate(() => window.getTodos()['2026-12-05'][0])).toMatchObject(schedule);
});

test('records new writing automatically while a pinned calendar remains open', async ({ page }) => {
  await openDiary(page);
  await openWritingCalendar(page);
  const calendar = page.getByRole('region', { name: '写作日历' });
  await calendar.getByRole('button', { name: '固定在右侧' }).click();
  await expect(calendar.getByRole('button', { name: '取消固定' })).toHaveAttribute('aria-pressed', 'true');

  const editor = page.locator('#doc');
  await editor.focus();
  await page.keyboard.insertText('自动记录');
  await expect(calendar.locator('.cal-details')).toContainText('4 字');
  await expect(calendar.getByRole('button', { name: '12月6日周日，有写作记录' })).toBeVisible();
  await expect(editor).toBeFocused();

  await calendar.getByRole('button', { name: '取消固定' }).click();
  await expect(calendar).toBeVisible();
  await calendar.getByRole('button', { name: '关闭日历' }).click();
  await expect(calendar).toBeHidden();
});

test('shows saved and new writing for the current month in the avatar heatmap', async ({ page }) => {
  await openDiary(page, {
    dates: ['2026-12-04'],
    stats: { '2026-11-29': { chars: 60 }, '2026-12-05': 380, '2026-12-06': 1100, '2026-12-07': 200 },
  });
  const avatar = page.getByRole('button', { name: '个人菜单' });
  const heatmap = page.getByRole('region', { name: '写作热力图' });
  const detail = heatmap.locator('footer p');
  const day = date => heatmap.locator(`[data-date="${date}"]`);
  const cells = heatmap.locator('#profileWritingGrid > *');
  const largestCellSkew = () => cells.evaluateAll(items => Math.max(...items.map(cell => {
    const { width, height } = cell.getBoundingClientRect();
    return Math.abs(width - height);
  })));
  await avatar.click();
  expect(await largestCellSkew()).toBeLessThan(0.05);
  await expect(heatmap.getByText('写作热力图', { exact: true })).toHaveCount(0);
  await expect(heatmap.getByText('2026年12月')).toBeVisible();
  const size = await day('2026-12-06').evaluate(el => ({
    square: parseFloat(getComputedStyle(el, '::before').width),
    target: el.getBoundingClientRect().width,
  }));
  expect(size.square).toBe(14);
  expect(size.target - size.square).toBe(4);
  const originalHeight = (await heatmap.boundingBox()).height;
  expect((await detail.boundingBox()).y).toBe((await heatmap.locator('#profileWritingMonth').boundingBox()).y);
  await expect(detail).toHaveText('6日 · 1,100 字');
  await expect(day('2026-12-06')).toHaveAccessibleName('2026-12-06 · 1,100 字');
  await expect(day('2026-12-06')).toHaveAttribute('data-level', '4');
  await expect(day('2026-12-01')).toBeVisible();
  await expect(day('2026-11-29')).toHaveCount(0);
  await expect(day('2026-12-07')).toHaveCount(0);
  await day('2026-12-05').hover();
  await expect(detail).toHaveText('5日 · 380 字');
  await day('2026-12-04').click();
  await expect(detail).toHaveText('4日 · 字数未记录');
  expect((await heatmap.boundingBox()).height).toBe(originalHeight);
  await day('2026-12-04').press('ArrowLeft');
  await expect(detail).toHaveText('3日 · 0 字');
  await day('2026-12-06').click();
  await day('2026-12-06').press('ArrowUp');
  await expect(day('2026-12-06')).toBeFocused();
  await day('2026-12-06').press('ArrowLeft');
  await expect(day('2026-12-05')).toBeFocused();
  await expect(detail).toHaveText('5日 · 380 字');
  await day('2026-12-05').press('Escape');
  await expect(heatmap).toBeHidden();
  await expect(avatar).toBeFocused();

  await page.locator('#doc').focus();
  await page.keyboard.insertText('新增四字');
  await avatar.click();
  await expect(detail).toHaveText('6日 · 1,104 字');
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await largestCellSkew()).toBeLessThan(0.05);
  const lastDay = await day('2026-12-06').boundingBox();
  expect(lastDay.x + lastDay.width).toBeLessThanOrEqual(320);

  await avatar.click();
  await page.clock.setFixedTime(new Date('2027-01-01T12:00:00+08:00'));
  await avatar.click();
  await expect(heatmap.getByText('2027年1月')).toBeVisible();
  await expect(day('2026-12-06')).toHaveCount(0);
  await expect(day('2027-01-01')).toBeVisible();
});

test('shows and highlights writing dates independently inside the same paragraph', async ({ page }) => {
  await openDiary(page);
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    el.innerHTML = '<p>旧笔记。</p><p><br></p>';
    getSelection().collapse(el.lastElementChild, 0);
  });
  await page.keyboard.insertText('第一天。');
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00+08:00'));
  await page.keyboard.insertText('第二天。');

  const firstDay = editor.locator('[data-written-on="2026-12-06"]');
  const secondDay = editor.locator('[data-written-on="2026-12-07"]');
  const tooltip = page.getByRole('tooltip');
  await firstDay.hover({ position: { x: 6, y: 7 } });
  await expect(tooltip).toHaveText('2026-12-06');
  await secondDay.hover();
  await expect(tooltip).toHaveText('2026-12-07');
  await editor.locator('p').first().hover({ position: { x: 6, y: 7 } });
  await expect(tooltip).toHaveText('写作日期未知');

  await openWritingCalendar(page);
  const calendar = page.getByRole('region', { name: '写作日历' });
  const highlightText = () => page.evaluate(() => Array.from(CSS.highlights.get('diary-writing-day') ?? [], range => range.toString()).join(''));
  const hasHighlight = () => page.evaluate(() => CSS.highlights.has('diary-writing-day'));
  await expect.poll(hasHighlight).toBe(false);
  await calendar.locator('[data-cal-date="2026-12-06"]').click();
  await expect.poll(highlightText).toBe('第一天。');
  await page.keyboard.press('ArrowRight');
  await expect.poll(highlightText).toBe('第二天。');
  await page.keyboard.press('ArrowRight');
  await expect.poll(highlightText).toBe('');

  const firstDate = calendar.locator('[data-cal-date="2026-12-06"]');
  await firstDate.click();
  await calendar.getByRole('button', { name: '关闭日历' }).click();
  await expect(calendar).toBeHidden();
  await expect.poll(hasHighlight).toBe(false);
  await openWritingCalendar(page);
  await expect.poll(hasHighlight).toBe(false);
  await firstDate.click();
  await expect.poll(highlightText).toBe('第一天。');
  await page.keyboard.press('Escape');
  await expect(calendar).toBeHidden();
  await expect.poll(hasHighlight).toBe(false);

  await openWritingCalendar(page);
  await firstDate.click();
  await expect.poll(highlightText).toBe('第一天。');
  await editor.locator('p').first().click();
  await expect(calendar).toBeHidden();
  await expect.poll(hasHighlight).toBe(false);

  await openWritingCalendar(page);
  await firstDate.click();
  await expect.poll(highlightText).toBe('第一天。');
  await page.getByRole('button', { name: '个人菜单' }).click();
  const entry = page.getByRole('button', { name: '日历', exact: true });
  await expect(entry).toHaveAttribute('aria-expanded', 'true');
  await entry.click();
  await expect(calendar).toBeHidden();
  await expect.poll(hasHighlight).toBe(false);

  await page.evaluate(() => window.save());
  await page.reload();
  await expect(editor.locator('p').last()).toHaveText('第一天。第二天。');
  await expect(firstDay).toHaveCount(1);
  await expect(secondDay).toHaveCount(1);
  await expect(editor.locator('p').first().locator('[data-written-on]')).toHaveCount(0);
});

test('dates a multiline paste and committed IME text while keeping the surrounding text undated', async ({ page }) => {
  await openDiary(page);
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    el.innerHTML = '<p>前文。后文。</p>';
    getSelection().collapse(el.firstElementChild.firstChild, 3);
    const data = new DataTransfer();
    data.setData('text/plain', '甲\n乙\n');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const dated = editor.locator('[data-written-on="2026-12-06"]');
  await expect(dated).toHaveText(['甲', '乙']);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  await expect(dated).toHaveText(['甲', '乙']);
  await cdp.send('Input.insertText', { text: '你' });
  await expect(dated).toHaveText(['甲', '乙', '你']);
  await expect(editor.locator('p').last()).toHaveText('你后文。');
});

test('keeps the margin clock outside the diary and returns keyboard focus after closing the calendar', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 760 });
  await page.clock.install({ time: new Date('2026-12-06T23:59:20+08:00') });
  await openDiary(page, null, null);
  const clock = page.locator('#journalClock');
  const editor = page.locator('#doc');
  await editor.fill('明天见');
  await page.clock.fastForward(1000); // Let autosave assign the paragraph ID before comparing markup.
  const content = await editor.innerHTML();
  const note = await editor.boundingBox();
  await expect(clock.locator('canvas')).toHaveAttribute('data-light', 'day');
  expect((await clock.boundingBox()).x).toBeGreaterThan(note.x + note.width);
  await expect(clock.locator('time')).toHaveText('23:59');
  await page.clock.fastForward(60000);
  await expect(clock.locator('time')).toHaveAttribute('datetime', '2026-12-07T00:00');
  expect(await clock.evaluate(el => el.style.getPropertyValue('--elapsed'))).toBe('0%');
  await clock.click();
  await expect(editor).toBeFocused();
  await expect(clock).toBeHidden();
  await page.locator('#calendarPanel [data-action="close-calendar"]').click();
  await expect(clock).toBeFocused();
  await clock.press('Enter');
  await expect(page.locator('#calendarPanel [data-cal-view="month"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(clock).toBeFocused();
  await page.setViewportSize({ width: 980, height: 760 });
  await expect(clock).toBeVisible();
  await expect(clock.locator('canvas')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 760 });
  await expect(clock).toBeHidden();
  expect(await editor.innerHTML()).toBe(content);
});

test('rotates clock illustrations by local date and keeps lighting independent of the pinned print', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-06T23:59:30+08:00') });
  await openDiary(page, null, null);
  const art = page.locator('#journalClock canvas');
  const gallery = page.locator('#journalGallery');
  const trigger = page.locator('#galleryOpen');
  const light = gallery.getByLabel('画面光线');
  await expect(art).toHaveAttribute('data-scene', 'lake');
  await page.clock.fastForward(60000);
  await expect(art).toHaveAttribute('data-scene', 'coast');
  await expect(art).toHaveAttribute('data-light', 'day');
  await page.locator('#journalClock').hover();
  await trigger.click();
  await expect(gallery.locator('canvas')).toHaveCount(6);
  await light.selectOption('clock');
  await expect(art).toHaveAttribute('data-light', 'night');
  await gallery.getByText('烟雨江帆').click();
  await expect(gallery.getByLabel('每日一画')).not.toBeChecked();
  await expect(art).toHaveAttribute('data-scene', 'river');
  await page.clock.fastForward(6 * 3600000);
  await expect(art).toHaveAttribute('data-light', 'dawn');
  await page.clock.fastForward(4 * 3600000);
  await expect(art).toHaveAttribute('data-light', 'day');
  await light.selectOption('twilight');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.clock.fastForward(24 * 3600000);
  await openDiary(page, null, null);
  await expect(art).toHaveAttribute('data-scene', 'river');
  await expect(art).toHaveAttribute('data-light', 'twilight');
  await trigger.press('Enter');
  await gallery.getByLabel('每日一画').check();
  await light.selectOption('clock');
  await page.clock.fastForward(24 * 3600000);
  await expect(art).toHaveAttribute('data-scene', 'orbit');
  await expect(art).toHaveAttribute('data-light', 'day');
  await gallery.getByLabel('关闭画廊').click();
  await page.setViewportSize({ width: 980, height: 760 });
  await expect(trigger).toBeHidden();
});

test('keeps a local SVG outside the diary, survives reload and rejects invalid replacements', async ({ page }) => {
  await openDiary(page);
  const input = page.locator('#journalGallery input[type=file]');
  const image = page.locator('#journalCustomArt');
  const upload = text => input.setInputFiles({ name: 'clock.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(text) });
  await page.locator('#galleryOpen').press('Enter');
  await expect(page.locator('#galleryImport')).toBeEnabled();
  await upload('<svg viewBox="0 0 80 40"><circle r="12" cy="20"><animate attributeName="cx" values="0;80;0" dur="2s" repeatCount="indefinite"/></circle></svg>');
  await expect(image).toBeVisible();
  await expect(page.locator('#galleryLight')).toBeDisabled();
  await expect(page.locator('#doc img')).toHaveCount(0);
  await openDiary(page);
  await expect(image).toBeVisible();
  await page.locator('#galleryOpen').press('Enter');
  const saved = await image.getAttribute('src');
  await upload('<svg><script>throw Error()</script></svg>');
  await expect(page.locator('#journalGallery [role=status]')).toContainText('SVG');
  await expect(image).toHaveAttribute('src', saved);
  await page.locator('#galleryRemove').click();
  await expect(image).toBeHidden();
  await expect(page.locator('#galleryDaily')).toBeChecked();
  await openDiary(page);
  await page.locator('#galleryOpen').press('Enter');
  await expect(page.locator('#galleryImport')).toBeEnabled();
  await expect(page.locator('#journalGallery .gallery-grid button')).toHaveCount(6);
});
