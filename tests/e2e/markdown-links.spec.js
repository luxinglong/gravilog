const { test, expect } = require('@playwright/test');

async function edit(page, html = '<p><br></p>', selector = 'p', offset = 0) {
  await page.goto('/index.html');
  await page.evaluate(
    ({ html, selector, offset }) => {
      unlockEditor();
      doc.innerHTML = html;
      doc.focus();
      resetUndoHistory();
      setCursorInText(doc.querySelector(selector), offset);
    },
    { html, selector, offset },
  );
  return page.locator('#doc');
}

async function paste(editor, text) {
  await editor.evaluate((el, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  }, text);
}

test('recognizes the closing delimiter before the next keystroke and keeps typing outside the link', async ({
  page,
}) => {
  const editor = await edit(page);
  await page.keyboard.type('[Gravilog](example.com)');
  await page.keyboard.insertText('后续正文');
  expect(await editor.locator('a').allTextContents()).toEqual(['Gravilog']);
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com');
  expect((await editor.textContent()).replaceAll('\u200b', '')).toBe('Gravilog后续正文');
});

test('assembles split formatted text and a pasted URL with parentheses and a query', async ({ page }) => {
  const editor = await edit(
    page,
    '<p>查阅<span data-written-on="2026-01-02">[<b>文档</b></span><span>](</span></p>',
    'span:last-child',
    2,
  );
  await paste(editor, 'https://example.org/a_(b(c))?a=1&b=2#目录');
  await page.keyboard.type(')');
  expect(await editor.locator('a b').allTextContents()).toEqual(['文档']);
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.org/a_(b(c))?a=1&b=2#目录');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('正文');
  await expect(editor.locator('p').last()).toHaveText('正文');
  expect(await editor.locator('a').count()).toBe(1);
});

test('pasting a whole link inside a sentence preserves both sides and supports undo', async ({ page }) => {
  const editor = await edit(page, '<p>前后</p>', 'p', 1);
  await paste(editor, '[下载](https://example.org)');
  expect(await editor.locator('a').allTextContents()).toEqual(['下载']);
  await page.keyboard.press('Control+z');
  await expect(editor).toHaveText('前[下载](https://example.org)后');
  await page.keyboard.press('Control+Shift+z');
  await expect(editor.locator('a')).toHaveText('下载');
});

test('Space on a split link inserts a space immediately after the link rather than at the end', async ({ page }) => {
  const editor = await edit(page, '<p>前[示例<span>](example.com)后</span></p>', 'span', 14);
  await page.keyboard.press('Space');
  await page.keyboard.insertText('中');
  expect((await editor.textContent()).replaceAll('\u200b', '').replaceAll('\u00a0', ' ')).toBe('前示例 中后');
  expect(await editor.locator('a').allTextContents()).toEqual(['示例']);
});

test('accepts Chinese parentheses only after the IME commits and round trips through storage', async ({ page }) => {
  const editor = await edit(page);
  await editor.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    document.execCommand('insertText', false, '[中文]（https://example.com/文档）');
  });
  expect(await editor.locator('a').count()).toBe(0);
  await editor.evaluate((el) =>
    el.dispatchEvent(
      new CompositionEvent('compositionend', { bubbles: true, data: '[中文]（https://example.com/文档）' }),
    ),
  );
  expect(await editor.locator('a').allTextContents()).toEqual(['中文']);
  await page.evaluate(() => {
    save();
    loadDiaryDocument(localStorage.getItem('diary_doc'));
    renderAllContent();
  });
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/文档');
});

test('pasting into pretyped parentheses completes the link in a list', async ({ page }) => {
  const editor = await edit(page, '<ul><li>[网站]()</li></ul>', 'li', 5);
  await paste(editor, 'https://example.com');
  expect(await editor.locator('a').allTextContents()).toEqual(['网站']);
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('另一个');
  await expect(editor.locator('li').last()).toHaveText('另一个');
});

test('skips images, unsafe schemes, unbalanced URLs, code and cross-line or cross-cell syntax', async ({ page }) => {
  const editor = await edit(
    page,
    '<p><code>[样例](example.org)</code></p><p>[跨行<br>](example.org)</p><table><tr><td>[单元</td><td>](example.org)</td></tr></table><p><br></p>',
    'code',
    17,
  );
  await page.keyboard.press('Space');
  for (const selector of ['p:nth-child(2)', 'td:last-child']) {
    await editor.locator(selector).evaluate((el) => setCursorInText(el, el.textContent.length));
    await page.keyboard.press('Space');
  }
  await editor
    .locator('p')
    .last()
    .evaluate((el) => getSelection().collapse(el, 0));
  for (const text of [
    '![图](example.com)',
    '[错](javascript:alert(1))',
    '[错](data:text/plain,x)',
    '[错](example.org/a_(b)',
    '[空]()',
  ]) {
    await page.keyboard.insertText(text);
    await page.keyboard.press('Space');
  }
  expect(await editor.locator('a').count()).toBe(0);
});

test('supports the typed backslash form and full-width input without swallowing adjacent punctuation', async ({
  page,
}) => {
  const editor = await edit(page);
  await page.keyboard.insertText('见[官网]\\(example.org)');
  await page.keyboard.insertText('，以及【介绍】（example.net）');
  await page.keyboard.insertText('。');
  expect(await editor.locator('a').allTextContents()).toEqual(['官网', '介绍']);
  expect((await editor.textContent()).replaceAll('\u200b', '')).toBe('见官网，以及介绍。');
});

test('preserves formatting on a label completely surrounded by separate brackets', async ({ page }) => {
  const editor = await edit(page, '<p>[<b>资料</b>]<span>(example.org)</span></p>', 'span', 13);
  await page.keyboard.press('Enter');
  expect(await editor.locator('a b').allTextContents()).toEqual(['资料']);
  await expect(editor.locator('p')).toHaveCount(2);
});

test('pastes URLs ending in parentheses inside an existing link template', async ({ page }) => {
  const editor = await edit(page, '<p>[网站]()</p>', 'p', 5);
  await paste(editor, 'https://example.org/a_(b)');
  expect(await editor.locator('a').allTextContents()).toEqual(['网站']);
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.org/a_(b)');
});
