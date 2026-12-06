const { test, expect } = require('@playwright/test');

test.use({ timezoneId: 'Asia/Shanghai' });

async function openDiary(page, snapshot) {
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00+08:00'));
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
