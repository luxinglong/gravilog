const { test, expect } = require('@playwright/test');

async function openNote(page, html) {
  await page.goto('/index.html');
  const editor = page.locator('#doc');
  await editor.evaluate((el, content) => {
    unlockEditor();
    el.innerHTML = content;
    renderAllContent();
    resetUndoHistory();
    getSelection().collapse(el.firstChild, 0);
    rememberEditorSelection();
  }, html);
  return editor;
}

test('applies paragraph styles to the selected text by keyboard and supports undo', async ({ page }) => {
  const editor = await openNote(page, '<p>第一段</p><p>阅读笔记</p>');
  await editor.evaluate((el) => getSelection().selectAllChildren(el.lastElementChild));
  const trigger = page.getByRole('button', { name: '段落样式' });
  await trigger.press('Enter');
  await expect(page.locator('#blockPicker [data-format=p]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(editor.locator('h1')).toHaveText('阅读笔记');
  await expect(editor.locator('p')).toHaveText('第一段');
  expect(await page.evaluate(() => getSelection().toString())).toBe('阅读笔记');
  await trigger.click();
  await expect(page.locator('#blockPicker [data-format=h1]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.locator('#undoBtn').click();
  await expect(editor.locator('p')).toHaveText(['第一段', '阅读笔记']);
});

test('dismisses the table dialog, validates the size and inserts at the saved caret', async ({ page }) => {
  const editor = await openNote(page, '<p>开头</p><p><br></p><p>结尾</p>');
  await editor.evaluate((el) => getSelection().collapse(el.children[1], 0));
  const insert = page.getByRole('button', { name: '表格', exact: true });
  const dialog = page.getByRole('dialog', { name: '插入表格' });
  await insert.click();
  await expect(dialog.getByLabel('行数')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(editor.locator('table')).toHaveCount(0);
  await insert.click();
  await dialog.getByLabel('行数').fill('2');
  await dialog.getByLabel('列数').fill('11');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('列数').fill('4');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(editor.locator('table tr')).toHaveCount(2);
  await expect(editor.locator('table th')).toHaveCount(4);
  await expect(editor.locator(':scope > :first-child')).toHaveText('开头');
  await expect(editor.locator(':scope > :last-child')).toHaveText('结尾');
});

test('keeps table headings unfilled and row dividers faint across themes and presentation', async ({ page }) => {
  const editor = await openNote(page,
    '<p>笔记</p><table><thead><tr><th>名称</th><th>数量</th></tr></thead>' +
    '<tbody><tr><td>纸</td><td>2</td></tr><tr><td>笔</td><td>3</td></tr></tbody></table>',
  );
  async function checkTable(container, size) {
    const head = container.locator('th').first();
    await expect(head).toHaveCSS('font-size', size);
    await expect(head).toHaveCSS('font-weight', '700');
    await expect(head).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(head).toHaveCSS('padding-left', '0px');
    await expect(container.locator('td').last()).toHaveCSS('border-bottom-width', '0px');
    const [heading, row] = await container.locator('table').evaluate((table) => {
      const ctx = document.createElement('canvas').getContext('2d');
      return ['th', 'td'].map((tag) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = getComputedStyle(table.querySelector(tag)).borderBottomColor;
        ctx.fillRect(0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data[3] / 255;
      });
    });
    expect(row).toBeGreaterThan(0);
    expect(row).toBeLessThan(heading / 2);
  }
  await editor.locator('th').first().hover();
  await expect(editor.locator('thead tr')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await checkTable(editor, '14px');
  await page.evaluate(() => toggleDark());
  await checkTable(editor, '14px');
  await editor.evaluate((el) => {
    getSelection().selectAllChildren(el);
    updatePresentBtn();
  });
  await page.locator('#presentBtn').click();
  await checkTable(page.locator('#presenterContent'), '19.25px');
});

test('keeps wide blocks scrollable inside a narrow note and clear of the toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const editor = await openNote(
    page,
    '<h1>出行安排</h1><p>出发前的准备</p><table><tbody><tr>' +
      '<td>计划</td>'.repeat(10) +
      '</tr></tbody></table><pre><code>' +
      'abcdef'.repeat(30) +
      '</code></pre>' +
      '<div class="tex-display" data-tex="\\sum_{i=1}^n x_i"></div>',
  );
  const toolbar = await page.locator('#fbar').boundingBox();
  expect((await editor.boundingBox()).y).toBeGreaterThan(toolbar.y + toolbar.height);
  expect(await editor.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  for (const selector of ['table', 'pre']) {
    expect(await editor.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  }
  await editor.locator('td').first().click();
  await page.getByRole('button', { name: '表格', exact: true }).click();
  await page.getByRole('menuitem', { name: '列', exact: true }).hover();
  const submenu = await page.getByRole('menuitem', { name: '向右移动一列' }).boundingBox();
  expect(submenu.x).toBeGreaterThanOrEqual(0);
  expect(submenu.x + submenu.width).toBeLessThanOrEqual(360);
});

test('reserves room for the calendar alongside a note on laptop screens', async ({ page }) => {
  const editor = await openNote(page, '<h1>日记</h1><blockquote>引文</blockquote>');
  await page.evaluate(() => openCalendar(false));
  for (const width of [820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const note = await editor.boundingBox();
    const calendar = await page.locator('#calendarPanel').boundingBox();
    expect(note.x + note.width).toBeLessThan(calendar.x);
  }
});

test('keeps dark palette text readable and shows code only once in the presenter', async ({ page }) => {
  const editor = await openNote(
    page,
    '<p><font color="#111111">日记</font></p><pre><code class="language-python">print(123)</code></pre>',
  );
  await editor.evaluate((el) => {
    toggleDark();
    getSelection().selectAllChildren(el);
    updatePresentBtn();
  });
  await expect(editor.locator('font')).not.toHaveCSS('color', 'rgb(17, 17, 17)');
  await page.locator('#presentBtn').click();
  const presenter = page.locator('#presenterContent');
  await expect(presenter.locator('pre')).toHaveText('print(123)');
  await expect(presenter.locator('pre')).toHaveCSS('background-color', 'rgb(247, 246, 249)');
  await expect(presenter.locator('.code-highlight-layer, select')).toHaveCount(0);
});

test('keeps a single body typeface through typing, formatted paste and reload', async ({ page }) => {
  const editor = await openNote(
    page,
    '<h2 style="color:teal">标题</h2>' +
      '<p><span style="font:italic 700 32px/50px Georgia;color:teal">保留强调</span>' +
      '<font face="Arial" size="7">旧文</font><small>小字</small></p>' +
      '<blockquote>引用</blockquote><ul><li>列表</li></ul><table><tbody><tr><td>单元格</td></tr></tbody></table>' +
      '<pre><code class="language-python">print(1)</code></pre>',
  );
  await editor.evaluate((el) => getSelection().collapse(el.firstChild.firstChild, 2));
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('新段落');
  await editor.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/html', '<span style="font-size:36px;font-family:Georgia">粘贴文本</span>');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(editor.locator('p').first()).toHaveText('新段落粘贴文本');
  await editor.evaluate(() => {
    const html = editorSnapshotHTML();
    loadDiaryDocument(html);
    renderAllContent();
  });
  const bodyFont = await editor.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(bodyFont).toContain('PingFang SC');
  await expect(editor).toHaveCSS('font-size', '16px');
  await expect(editor).toHaveCSS('line-height', '28.8px');
  for (const item of await editor.locator('p, p span, font, small, blockquote, li').all()) {
    await expect(item).toHaveCSS('font-family', bodyFont);
    await expect(item).toHaveCSS('font-size', '16px');
  }
  await expect(editor.locator('td')).toHaveCSS('font-family', bodyFont);
  await expect(editor.locator('td')).toHaveCSS('font-size', '14px');
  const emphasis = editor.getByText('保留强调', { exact: true });
  await expect(emphasis).toHaveCSS('font-weight', '700');
  await expect(emphasis).toHaveCSS('font-style', 'italic');
  await expect(editor.locator('h2')).not.toHaveCSS('font-size', '16px');
  await expect(editor.locator('pre code')).not.toHaveCSS('font-family', bodyFont);
});
