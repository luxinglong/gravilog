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

test('navigates all four views using the keyboard without moving focus into the diary', async ({ page }) => {
  await openDiary(page);
  const trigger = page.getByRole('button', { name: '打开日历' });
  const calendar = page.getByRole('region', { name: '写作日历' });
  await trigger.focus();
  await page.keyboard.press('Enter');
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
  await page.getByRole('button', { name: '打开日历' }).click();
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
  await page.getByRole('button', { name: '打开日历' }).click();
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
  await page.getByRole('button', { name: '打开日历' }).click();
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
  await page.getByRole('button', { name: '打开日历' }).click();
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
  await page.getByRole('button', { name: '打开日历' }).click();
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

  await page.getByRole('button', { name: '打开日历' }).click();
  const calendar = page.getByRole('region', { name: '写作日历' });
  const highlightText = () => page.evaluate(() => Array.from(CSS.highlights.get('diary-writing-day'), range => range.toString()).join(''));
  await calendar.locator('[data-cal-date="2026-12-06"]').click();
  await expect.poll(highlightText).toBe('第一天。');
  await page.keyboard.press('ArrowRight');
  await expect.poll(highlightText).toBe('第二天。');
  await page.keyboard.press('ArrowRight');
  await expect.poll(highlightText).toBe('');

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
