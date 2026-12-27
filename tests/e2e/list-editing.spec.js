const { test, expect } = require('@playwright/test');

async function edit(page, html, selector, offset = 0) {
  await page.goto('/index.html');
  await page.evaluate(
    ({ html, selector, offset }) => {
      unlockEditor();
      loadDiaryDocument(html);
      renderAllContent();
      resetUndoHistory();
      doc.focus();
      setCursorInText(doc.querySelector(selector), offset);
    },
    { html, selector, offset },
  );
  return page.locator('#doc');
}

test('leaves every list level on an empty Enter and keeps later paragraphs at the left edge', async ({ page }) => {
  const editor = await edit(
    page,
    '<h2>流程梳理</h2><ul><li>业务<ul><li>技术支持</li><li>算法</li></ul></li></ul>',
    'li li:last-child',
    2,
  );
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('研究院');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('高性能计算部');
  await expect(editor.locator(':scope > p')).toHaveText(['研究院', '高性能计算部']);
  await expect(editor.locator('li li')).toHaveText(['技术支持', '算法']);
  expect(
    await editor.evaluate((el) =>
      [...el.querySelectorAll('p')].every(
        (p) => Math.abs(p.getBoundingClientRect().left - el.querySelector('h2').getBoundingClientRect().left) < 1,
      ),
    ),
  ).toBe(true);
});

test('repairs an empty parent bullet with trapped paragraphs on load and after saving', async ({ page }) => {
  const editor = await edit(
    page,
    '<h2>流程梳理</h2><ul><li><ul><li>技术支持</li><li>销售</li><li>行业</li><li>产品</li><li>算法</li></ul>' +
      '<p><br></p><p><strong>项目负责人</strong> 研究院</p></li></ul><p>后续</p>',
    'h2',
  );
  for (let i = 0; i < 2; i++) {
    await expect(editor.locator(':scope > ul > li')).toHaveText(['技术支持', '销售', '行业', '产品', '算法']);
    await expect(editor.locator(':scope > p')).toHaveText(['', '项目负责人 研究院', '后续']);
    await expect(editor.locator(':scope > p > strong')).toHaveText('项目负责人');
    await page.evaluate(() => {
      save();
      loadDiaryDocument(localStorage.getItem('diary_doc'));
      renderAllContent();
    });
  }
});

test('Backspace at the start lifts a nested item then removes its bullet without joining or reordering text', async ({
  page,
}) => {
  const editor = await edit(
    page,
    '<ul data-block-id="original"><li>父项<ul><li>前项</li><li><p><strong data-written-on="2026-12-17">当前项</strong></p></li><li>子项</li></ul></li><li>尾项</li></ul>',
    'strong',
  );
  await page.keyboard.press('Backspace');
  await expect(editor.locator(':scope > ul > li')).toHaveText(['父项前项', '当前项子项', '尾项']);
  await page.keyboard.press('Backspace');
  await expect(editor.locator(':scope > p > strong')).toHaveAttribute('data-written-on', '2026-12-17');
  await expect(editor.locator('[data-block-id="original"]')).toHaveCount(1);
  await expect(editor).toHaveText('父项前项当前项子项尾项');
  await expect(editor.locator('p :is(ul,ol)')).toHaveCount(0);
  await page.keyboard.insertText('新');
  await expect(editor.locator(':scope > p')).toHaveText('新当前项');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(editor.locator(':scope > ul > li')).toHaveText(['父项前项', '当前项子项', '尾项']);
});

test('exiting an empty item in the middle keeps both sides in reading order and distinct block IDs', async ({
  page,
}) => {
  const editor = await edit(
    page,
    '<ul data-block-id="first"><li>父项<ul><li>甲</li><li><p><br></p></li><li>乙</li></ul></li><li>丙</li></ul>',
    'p',
  );
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('正文');
  await expect(editor.locator(':scope > p')).toHaveText('正文');
  await expect(editor).toHaveText('父项甲正文乙丙');
  await expect(editor.locator('[data-block-id="first"]')).toHaveCount(1);
  await expect(editor.locator('ul > p, li > p')).toHaveCount(0);
});

test('soft keyboard Backspace and Enter work with dated empty rows and leave a real parent intact', async ({
  page,
}) => {
  const editor = await edit(
    page,
    '<ul><li>父项<ul><li>孩子</li><li><span data-written-on="2026-12-17">\u200b</span></li></ul></li></ul>',
    'span',
  );
  const beforeInput = (type) =>
    editor.evaluate(
      (el, inputType) =>
        el.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })),
      type,
    );
  expect(await beforeInput('deleteContentBackward')).toBe(false);
  await expect(editor.locator(':scope > ul > li')).toHaveCount(2);
  expect(await beforeInput('insertParagraph')).toBe(false);
  await expect(editor.locator('li li')).toHaveText('孩子');
  await expect(editor.locator(':scope > p > br')).toHaveCount(1);
});

test('removing the last parent character then its bullet promotes the children', async ({ page }) => {
  const editor = await edit(page, '<ul><li>父<ul><li>一</li><li>二</li></ul></li><li>三</li></ul>', 'li', 1);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(editor.locator(':scope > ul > li')).toHaveText(['一', '二', '三']);
  await page.keyboard.insertText('第');
  await expect(editor.locator('li').first()).toHaveText('第一');
});

test('retains parent images, rich text and intentional nested notes until the writer exits them', async ({ page }) => {
  const editor = await edit(
    page,
    '<ul><li><img alt="图"><ul><li>图注</li></ul></li><li>主题<ul><li>说明</li></ul><p><em>附注</em></p></li><li>尾</li></ul>',
    'em',
  );
  await expect(editor.locator('li > img')).toHaveCount(1);
  await expect(editor.locator('li > ul')).toHaveCount(2);
  await expect(editor.locator('li > p')).toHaveText('附注');
  await page.keyboard.press('Backspace');
  await expect(editor.locator(':scope > p > em')).toHaveText('附注');
  await expect(editor).toHaveText('图注主题说明附注尾');
  await expect(editor.locator('li > img')).toHaveCount(1);
});

test('deleting a selection and editing inside an item never changes its level', async ({ page }) => {
  const editor = await edit(page, '<ul><li>主题<ul><li><b>技术支持</b></li></ul></li></ul>', 'b', 4);
  await page.keyboard.press('Backspace');
  await expect(editor.locator('li li b')).toHaveText('技术支');
  await editor.locator('b').evaluate((el) => getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, 2));
  await page.keyboard.press('Backspace');
  await expect(editor.locator('li li b')).toHaveText('支');
  await page.keyboard.press('Delete');
  await expect(editor.locator('li li')).toHaveText('');
  await page.keyboard.press('Delete');
  await expect(editor.locator(':scope > p')).toHaveCount(1);
  await expect(editor.locator('li')).toHaveText('主题');
});

test('a Markdown bullet followed by Tab, typing and two Enters returns to normal text', async ({ page }) => {
  const editor = await edit(page, '<p><br></p>', 'p');
  await page.keyboard.type('- ');
  await expect(editor.locator('ul > li')).toHaveCount(1);
  await page.keyboard.insertText('父级');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('子级');
  await expect(editor.locator('li li')).toHaveText('子级');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('下一段');
  await expect(editor.locator(':scope > p')).toHaveText('下一段');
  await expect(editor.locator('li li')).toHaveText('子级');
});
