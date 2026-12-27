const { test, expect } = require('@playwright/test');

test('search finds dated and folded text without persisting markup or duplicating code', async ({page}) => {
  await page.goto('/index.html');
  const before = await page.evaluate(() => {
    unlockEditor();
    doc.innerHTML = '<p><span data-written-on="2026-01-02">Gravi<strong>log</strong> 问题 A</span></p>' +
      '<p>其他段落</p>'.repeat(350) +
      '<div class="folded-block" tabindex="0" contenteditable="false"><div class="fold-content">' +
      '<p data-written-on="2026-02-01">GRAVILOG 问题 B</p></div></div>' +
      '<pre><code>Gravilog 问题 C</code><div class="code-highlight-layer">Gravilog 问题 C</div></pre>' +
      '<table><tr><td>Gravilog 问题 D</td></tr></table><p>非匹配</p>';
    resetUndoHistory();
    return editorSnapshotHTML();
  });
  await page.keyboard.press('Control+f');
  const input = page.getByRole('searchbox');
  await input.fill('gravilog 问题');
  const results = page.locator('.search-results button');
  await expect(results).toHaveCount(4);
  await expect(results.first()).toContainText('2026-02-01');
  await expect(results.nth(1)).toContainText('Gravilog 问题 A');
  await input.press('Enter');
  await expect(page.locator('.fold-content p')).toBeInViewport();
  expect(await page.evaluate(() => editorSnapshotHTML())).toBe(before);
  await page.getByRole('button', {name:'搜索日记'}).click();
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(page.locator('#doc > p').first()).toBeInViewport();
  expect(await page.evaluate(() => Array.from(CSS.highlights.get('diary-search'), String))).toEqual(['Gravilog','问题']);
  expect(await page.evaluate(() => editorSnapshotHTML())).toBe(before);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => CSS.highlights.has('diary-search'))).toBe(false);
  await page.keyboard.press('Meta+f');
  await input.fill('[]*.');
  await expect(page.locator('#diarySearch [role=status]')).toContainText('没有找到');
});

test('a repeated click, left arrow and reselecting inside an old range keep the page stable', async ({page}) => {
  await page.goto('/index.html');
  await page.evaluate(() => {
    unlockEditor();
    doc.innerHTML = '<p>日记文字用来测试连续选中多个字符</p>'.repeat(550);
    resetUndoHistory();
    const line = doc.children[310];
    line.id = 'thisLine';
    doc.scrollTop = line.getBoundingClientRect().top - doc.getBoundingClientRect().top - 2;
    getSelection().collapse(line.firstChild, 5);
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bounds = await page.locator('#thisLine').boundingBox();
  const y = bounds.y + 13;
  const scroll = () => page.evaluate(() => doc.scrollTop);
  const top = await scroll();
  for (let i = 0; i < 3; i++) {
    await page.mouse.click(bounds.x + 80, y);
    await page.keyboard.press('ArrowLeft');
    expect(await scroll()).toBe(top);
  }
  const drag = async (a,b) => {
    await page.mouse.move(bounds.x + a, y);
    await page.mouse.down();
    await page.mouse.move(bounds.x + b, y, {steps:8});
    await page.mouse.up();
    return page.evaluate(() => getSelection().toString());
  };
  expect(await drag(1,161)).toContain('日记文字');
  expect(await drag(128,32)).toBe('文字用来测试');
  expect(await scroll()).toBe(top);
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await page.evaluate(() => getSelection().toString())).toBe('记文字用来测试');
});

test('Windows title bar uses the packaged application icon with the Gravilog name in either theme', async ({page}) => {
  // Windows packaging extracts the 256px PNG from the shared app icon.
  const icon = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../../desktop/Gravilog.icns'));
  const start = icon.indexOf(Buffer.from('ic08'));
  const data = icon.subarray(start + 8, start + icon.readUInt32BE(start + 4));
  await page.route('**/gravilog.png', route => route.fulfill({ contentType: 'image/png', body: data }));
  await page.addInitScript(() => { window.gravilogWindows = {}; });
  await page.goto('/index.html');
  await page.addStyleTag({url:'/scripts/windows/titlebar.css'});
  await page.addScriptTag({url:'/scripts/windows/settings.js'});
  await page.evaluate(() => unlockEditor());
  for (let i = 0; i < 2; i++) {
    await expect(page.locator('.windows-brand')).toHaveText('Gravilog');
    await expect(page.locator('.windows-brand img')).toHaveAttribute('src','./gravilog.png');
    await expect(page.locator('.windows-brand img')).toHaveJSProperty('naturalWidth',256);
    await expect(page.locator('.journal-brand')).toBeHidden();
    await page.evaluate(() => toggleDark());
  }
});
