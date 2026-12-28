const { test, expect } = require('@playwright/test');

async function desktop(page, { dark = false, reduced = false } = {}) {
  await page.emulateMedia({
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  await page.addInitScript((dark) => {
    if (window !== top) return;
    localStorage.setItem('diary_dark', dark ? '0' : '1'); // Previous manual-only setting.
    window.desktopDiarySync = {
      restore: () =>
        new Promise((resolve) => {
          window.finishRestore = resolve;
        }),
      choose: () =>
        new Promise((resolve) => {
          window.finishPicker = resolve;
        }),
      readDraft: () =>
        new Promise((resolve) => {
          window.finishDraft = resolve;
        }),
      read: async () => ({ data: new TextEncoder().encode(JSON.stringify({ doc: '<p>日记正文</p>' })), revision: 1 }),
      remember: async () => {},
      clearDraft: async () => {},
    };
  }, dark);
  await page.goto('/index.html');
}

test('startup shows two drops and rebounds across restore and read without waiting for the full loop', async ({
  page,
}) => {
  await desktop(page);
  const mark = page.locator('#journalOpening .opening-mark');
  await expect(mark).toBeVisible();
  await expect(mark.locator('i')).toHaveCount(4);
  await mark.evaluate((el) => {
    window.startedAt = performance.now() - el.firstElementChild.getAnimations()[0].currentTime;
  });

  await page.evaluate(() => finishRestore({ id: 'journal', name: 'Local' }));
  await page.waitForFunction(() => !!window.finishDraft);
  await expect(mark).toHaveCount(1);

  await page.evaluate(() => finishDraft(null));
  await expect(page.locator('#doc')).toContainText('日记正文');
  await page.keyboard.press('Escape');
  await page.mouse.click(12, 12);
  await page.mouse.wheel(0, 100);
  await page.keyboard.type('test');
  expect(await page.locator('#doc').evaluate((el) => el.isContentEditable)).toBe(false);
  await expect(mark).toBeVisible();
  await expect(page.locator('#journalOpening')).toHaveCount(0, { timeout: 4200 });
  const elapsed = await page.evaluate(() => performance.now() - startedAt);
  expect(elapsed).toBeGreaterThanOrEqual(2950);
  expect(elapsed).toBeLessThan(4200);
  await expect(page.locator('#doc')).toHaveText('日记正文');
  expect(await page.locator('#doc').evaluate((el) => el.isContentEditable)).toBe(true);
  await expect(page.locator('#doc')).toBeFocused();
});

test('the system chooser stays clear, and an error immediately exposes recovery controls', async ({ page }) => {
  await desktop(page, { dark: true });
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page
    .locator('#journalOpening .opening-mark')
    .evaluate((mark) => mark.getAnimations({ subtree: true }).forEach((track) => track.finish()));
  await page.evaluate(() => finishRestore(null));
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await page.click('#mountPrimary');
  await page.waitForFunction(() => !!window.finishPicker);
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await page.evaluate(() => finishPicker({ id: 'journal', name: 'Local', existing: true }));
  await expect(page.locator('#journalOpening .opening-mark')).toBeVisible();
  await page.evaluate(() => {
    desktopDiarySync.read = async () => {
      throw Error('unavailable');
    };
    finishDraft(null);
  });
  await expect(page.locator('#mountMsg.err')).toBeVisible();
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await expect(page.locator('#mountChoose')).toBeEnabled();
});

test('reduced motion displays the still mark, and cancelling the folder picker keeps the welcome screen', async ({
  page,
}) => {
  await desktop(page, { reduced: true });
  const mark = page.locator('#journalOpening .opening-mark');
  await expect(mark.locator('i')).toHaveCount(4);
  expect(await mark.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(mark.locator('i').first()).toHaveCSS('background-color', 'rgb(24, 24, 24)');
  await page.evaluate(() => finishRestore(null));
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await page.click('#mountPrimary');
  await page.waitForFunction(() => !!window.finishPicker);
  await page.evaluate(() => finishPicker(null));
  await expect(page.locator('#mountPrimary')).toBeEnabled();
  await expect(page.locator('#journalOpening')).toHaveCount(0);
});

test('appearance changes preserve the running timeline and a slow read holds the last frame', async ({ page }) => {
  await desktop(page, { dark: true });
  const cover = page.locator('#journalOpening');
  const logo = cover.locator('.opening-mark');
  const lines = logo.locator('i');
  await expect(lines).toHaveCount(4);
  await expect(cover).toHaveAttribute('data-theme', 'dark');
  await expect(lines.first()).toHaveCSS('background-color', 'rgb(250, 250, 250)');
  await expect(page.locator('body')).toHaveClass(/dark/);
  const halfway = await logo.evaluate((mark) => {
    window.originalLines = [...mark.children];
    for (const track of mark.getAnimations({ subtree: true })) track.currentTime = 675;
    return mark.children[3].getBoundingClientRect().width / mark.clientWidth;
  });
  expect(halfway).toBeGreaterThan(0);
  expect(halfway).toBeLessThan(0.33);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(lines.first()).toHaveCSS('background-color', 'rgb(24, 24, 24)');
  await expect(page.locator('body')).not.toHaveClass(/dark/);
  await page.evaluate(() => {
    window.gravilogAppearance = { systemDark: () => true };
    window.dispatchEvent(new Event('gravilog-system-appearance'));
  });
  await expect(lines.first()).toHaveCSS('background-color', 'rgb(250, 250, 250)');
  await expect(page.locator('body')).toHaveClass(/dark/);
  const second = await logo.evaluate((mark) => {
    const tracks = mark.getAnimations({ subtree: true });
    const continuous =
      tracks.every((track) => track.currentTime >= 675) && originalLines.every((el, i) => el === mark.children[i]);
    for (const track of tracks) track.currentTime = 2025;
    return [continuous, mark.children[2].getBoundingClientRect().width / mark.clientWidth];
  });
  expect(second[0]).toBe(true);
  expect(second[1]).toBeGreaterThan(0);
  expect(second[1]).toBeLessThan(0.68);
  await expect
    .poll(() =>
      logo.evaluate((mark) => mark.getAnimations({ subtree: true }).every((track) => track.playState === 'finished')),
    )
    .toBe(true);
  const settled = await lines.evaluateAll((items) =>
    items
      .map((el) => ({
        y: el.getBoundingClientRect().y,
        tone: Number(getComputedStyle(el).opacity),
      }))
      .sort((a, b) => a.y - b.y),
  );
  expect(settled.map((item) => item.tone)).toEqual([1, 0.55, 0.22, 0.08]);
  const gap = settled[1].y - settled[0].y;
  expect(gap).toBeGreaterThan(10);
  for (let i = 2; i < 4; i++) expect(settled[i].y - settled[i - 1].y).toBeCloseTo(gap, 1);
  await expect(cover).toBeVisible();
  await page.evaluate(() => finishRestore(null));
  await expect(cover).toHaveCount(0);
});

test('system theme updates the diary and clock live, and explicit modes persist until reset', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/index.html');
  await page.evaluate(() => unlockEditor());
  const clock = page.locator('#journalClock canvas');
  const mode = page.locator('#appearanceMode');
  await expect(mode).toHaveValue('system');
  await expect(clock).toHaveAttribute('data-light', 'night');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(clock).toHaveAttribute('data-light', 'day');
  await page.evaluate(() => openProfileSettings());
  await mode.selectOption('dark');
  await expect(clock).toHaveAttribute('data-light', 'night');
  await page.reload();
  await expect(mode).toHaveValue('dark');
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.evaluate(() => openProfileSettings());
  await mode.selectOption('system');
  await expect(page.locator('body')).not.toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveClass(/dark/);
});

test('a failure to start an opening animation never blocks recovery', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.matches('.opening-mark i')) throw Error('unavailable');
      return animate.apply(this, args);
    };
  });
  await desktop(page);
  await page.evaluate(() => finishRestore(null));
  await expect(page.locator('#journalOpening')).toHaveCount(0);
  await expect(page.locator('#mountPrimary')).toBeEnabled();
});

test('a minimized desktop window pauses all four strokes until restored', async ({ page }) => {
  await desktop(page);
  const logo = page.locator('#journalOpening .opening-mark');
  await expect(logo).toBeVisible();
  await page.evaluate(() => {
    window.gravilogAppearance = { windowVisible: () => false };
    window.dispatchEvent(new Event('gravilog-window-visibility'));
  });
  await expect
    .poll(() =>
      logo.evaluate(
        (mark) => mark.getAnimations({ subtree: true }).filter((a) => a.playState === 'paused' && !a.pending).length,
      ),
    )
    .toBe(4);
  const paused = await logo.evaluate((mark) => mark.firstElementChild.getAnimations()[0].currentTime);
  await page.evaluate(() => finishRestore(null));
  await page.keyboard.press('Escape');
  expect(await logo.evaluate((mark) => mark.firstElementChild.getAnimations()[0].currentTime)).toBe(paused);
  await page.evaluate(() => {
    window.gravilogAppearance.windowVisible = () => true;
    window.dispatchEvent(new Event('gravilog-window-visibility'));
  });
  await expect
    .poll(() => logo.evaluate((mark) => mark.firstElementChild.getAnimations()[0].currentTime))
    .toBeGreaterThan(paused);
  await logo.evaluate((mark) => mark.getAnimations({ subtree: true }).forEach((track) => track.finish()));
  await expect(page.locator('#journalOpening')).toHaveCount(0);
});
