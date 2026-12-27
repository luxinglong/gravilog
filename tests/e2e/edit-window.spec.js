const { test, expect } = require('@playwright/test');

async function openLongDiary(page, index = 300) {
  await page.goto('/index.html');
  await page.evaluate(i => {
    unlockEditor();
    loadDiaryDocument(Array.from({ length: 600 }, (_, n) =>
      '<p data-block-id="p' + n + '">日记' + n + '</p>').join(''));
    resetUndoHistory();
    doc.focus();
    const target = doc.children[i];
    target.scrollIntoView({ block: 'center' });
    window.originalHeight = doc.scrollHeight;
    window.originalTop = doc.scrollTop;
    getSelection().collapse(target.firstChild, target.textContent.length);
  }, index);
  await page.waitForFunction(() => editWindow && document.activeElement === editWindow);
}

test('one continuous page saves flat blocks during Chinese input, including the last paragraph', async ({ page }) => {
  await openLongDiary(page, 599);
  expect(await page.evaluate(() => [doc.scrollHeight === originalHeight, doc.scrollTop === originalTop,
    editWindow.childElementCount, doc.querySelectorAll('p').length])).toEqual([true, true, 49, 600]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'zhong', selectionStart: 5, selectionEnd: 5 });
  await page.waitForTimeout(510);
  expect(await page.evaluate(() => composingStats && !!editWindow)).toBe(true);
  await page.keyboard.insertText('中');
  await page.keyboard.insertText('文');
  await page.waitForTimeout(540);
  expect(await page.evaluate(() => {
    const draft = latestFileSnapshot;
    const saved = snapshotToV2(draft);
    return [draft.doc.includes('diary-edit-window'), saved.blocks.length, saved.blocks.at(-1).html.includes('中文'),
      doc.querySelector('[data-block-id=p599]').textContent, editorSnapshotHTML() === draft.doc];
  })).toEqual([false, 600, true, '日记599中文', true]);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-block-id=p599]')).toHaveText('日记599');
  await page.keyboard.press('Control+y');
  await expect(page.locator('[data-block-id=p599]')).toHaveText('日记599中文');
});

test('native select all, replacement and undo span the full diary', async ({ page }) => {
  await openLongDiary(page);
  await page.keyboard.press('Control+a');
  const selected = await page.evaluate(() => getSelection().toString());
  expect(selected).toContain('日记0');
  expect(selected).toContain('日记599');
  await page.keyboard.insertText('替换');
  await expect(page.locator('#doc')).toHaveText('替换');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#doc p')).toHaveCount(600);
});

test('clicking distant text and crossing the editing boundary preserve the caret', async ({ page }) => {
  await openLongDiary(page);
  await page.locator('[data-block-id=p540]').click();
  expect(await page.evaluate(() => !editWindow && doc.querySelector('[data-block-id=p540]').contains(getSelection().focusNode))).toBe(true);
  await page.keyboard.insertText('新');
  await page.waitForFunction(() => editWindow?.contains(doc.querySelector('[data-block-id=p540]')));
  await expect(page.locator('[data-block-id=p540]')).toContainText('新');
  await page.evaluate(() => getSelection().collapse(editWindow.firstChild.firstChild, 0));
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.insertText('前');
  await expect(page.locator('[data-block-id=p491]')).toHaveText('日记491前');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('另起一行');
  await expect(page.locator('#doc')).toContainText('另起一行');
});

test('sync lock and external reload remove the editing host without losing blocks', async ({ page }) => {
  await openLongDiary(page);
  await page.keyboard.insertText('改');
  expect(await page.evaluate(() => {
    const html = editorSnapshotHTML();
    lockEditorForSync();
    const locked = !editWindow && !doc.isContentEditable && !doc.querySelector('[contenteditable=true]');
    loadDiaryDocument(html);
    return [locked, doc.childElementCount, doc.children[300].textContent, doc.querySelectorAll('section').length];
  })).toEqual([true, 600, '日记300改', 0]);
});

test('dragging beyond a window and copying a selection retain native text and flat HTML', async ({ page }) => {
  await openLongDiary(page);
  const start = page.locator('[data-block-id=p300]');
  const bounds = await start.boundingBox();
  await page.mouse.move(bounds.x + 1, bounds.y + 8);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 20, bounds.y + 30, { steps: 4 });
  await page.locator('[data-block-id=p375]').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.mouse.move(bounds.x + 120, bounds.y + 8, { steps: 5 });
  await page.mouse.up();
  const copied = await page.evaluate(() => {
    const dt = new DataTransfer();
    doc.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: dt }));
    return [getSelection().toString(), dt.getData('text/plain'), dt.getData('text/html')];
  });
  expect(copied[0]).toContain('日记301');
  expect(copied[0]).toContain('日记374');
  expect(copied[1]).toContain('日记374');
  expect(copied[2]).not.toContain('diary-edit-window');
});

test('rebalances after repeated paragraph insertion without nesting or storing the host', async ({ page }) => {
  await openLongDiary(page);
  for (let i = 0; i < 62; i++) {
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('第' + i + '行');
  }
  await page.waitForFunction(() => editWindow && editWindow.childElementCount < 150);
  const result = await page.evaluate(() => {
    const blocks = snapshotToV2(saveLocalDraft(true, { normalize: false })).blocks;
    return [blocks.length, doc.querySelectorAll('.diary-edit-window').length,
      blocks.some(b => b.html.includes('diary-edit-window')), activeEditorBlockRoot().textContent,
      doc.querySelector('[data-block-id=p301]').textContent];
  });
  expect(result).toEqual([662, 1, false, '第61行', '日记301']);
});

test('cut and paste more paragraphs than the active window without losing neighbours', async ({ page }) => {
  await openLongDiary(page);
  const result = await page.evaluate(() => {
    expandEditor();
    const range = document.createRange();
    range.setStartBefore(doc.children[180]);
    range.setEndAfter(doc.children[360]);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const dt = new DataTransfer();
    for (const type of ['cut', 'paste']) {
      doc.dispatchEvent(new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData: dt }));
    }
    return [doc.children.length, doc.children[179].textContent, doc.children[180].textContent,
      doc.children[360].textContent, doc.children[361].textContent, editorSnapshotHTML().includes('diary-edit-window')];
  });
  expect(result).toEqual([600, '日记179', '日记180', '日记360', '日记361', false]);
});

test('a native Select All reaches both ends and leaves the original page intact', async ({ page }) => {
  await openLongDiary(page);
  await page.evaluate(() => document.execCommand('selectAll'));
  await page.waitForFunction(() => getSelection().toString().includes('日记599'));
  expect(await page.evaluate(() => getSelection().toString().includes('日记0'))).toBe(true);
});

test('mixed content and metadata survive typing, full export and V2 conversion', async ({ page }) => {
  await openLongDiary(page);
  const result = await page.evaluate(() => {
    const p = editWindow.querySelector('[data-block-id=p320]');
    p.insertAdjacentHTML('afterend', '<table><tbody><tr><td>单元格</td></tr></tbody></table>' +
      '<pre><code>foo()</code></pre><p><span class="tex" data-tex="x">x</span></p>' +
      '<div class="folded-block" contenteditable="false"><div class="fold-content"><p>隐藏</p></div></div>');
    const oldHTML = editorSnapshotHTML();
    const oldV2 = snapshotToV2({doc:oldHTML});
    expandEditor();
    return [oldHTML === editorSnapshotHTML(), oldV2.blocks.length,
      oldHTML.includes('隐藏'), oldHTML.includes('单元格'), oldHTML.includes('foo()'), oldHTML.includes('data-tex="x"')];
  });
  expect(result).toEqual([true, 604, true, true, true, true]);
});
