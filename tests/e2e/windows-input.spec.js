const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.gravilogWindows = { versionInfo: async () => ({ version: 'test', notes: [] }) };
    window.disk = { doc: Array.from({ length: 1600 }, (_, i) => '<p>第' + i + '段</p>').join('') };
    window.drafts = [];
    window.writes = [];
    window.desktopDiarySync = {
      desktopDrafts: true,
      restore: async () => ({ id: 'test', name: 'test' }),
      readDraft: async () => null,
      saveDraft: async (_, draft) => drafts.push(draft.doc),
      clearDraft: async () => {},
      read: async () => ({ data: new TextEncoder().encode(JSON.stringify(disk)), revision: 1 }),
      write: async (_, file, bytes) => {
        window.disk = JSON.parse(new TextDecoder().decode(bytes));
        writes.push(disk);
        return { revision: writes.length + 1 };
      },
    };
  });
  await page.goto('/index.html');
  await page.waitForFunction(() => syncReady);
  await page.evaluate(() => doc.focus());
});

test('Windows typing and IME survive Enter, recovery, undo and a directory write', async ({ page }) => {
  const index = await page.evaluate(() => {
    const block = doc.querySelectorAll('.editor-group')[10].lastElementChild;
    block.scrollIntoView({ block: 'center' });
    getSelection().collapse(block.firstChild, block.textContent.length);
    return Array.from(doc.querySelectorAll('p')).indexOf(block);
  });
  await page.keyboard.type('abc');
  await page.keyboard.press('Enter');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  expect(
    await page.evaluate(() => {
      captureLocalDraft();
      return drafts.some((html) => html.includes('ni'));
    }),
  ).toBe(false);
  await cdp.send('Input.insertText', { text: '你' });
  await page.keyboard.insertText('好');
  await expect.poll(() => page.evaluate(() => drafts.at(-1))).toContain('你好');
  const lines = () =>
    page.evaluate(
      (index) =>
        Array.from(doc.querySelectorAll('p'))
          .slice(index, index + 3)
          .map((p) => p.textContent),
      index,
    );
  const expected = ['第' + index + '段abc', '你好', '第' + (index + 1) + '段'];
  expect(await lines()).toEqual(expected);
  expect(
    await page.evaluate(() => drafts.at(-1) === editorSnapshotHTML() && !drafts.at(-1).includes('editor-group')),
  ).toBe(true);
  await page.evaluate(() => doUndo());
  expect((await lines())[0]).toBe('第' + index + '段');
  await page.evaluate(() => doRedo());
  expect(await lines()).toEqual(expected);
  expect(await page.evaluate(() => prepareDiaryClose())).toBe(true);
  expect(
    await page.evaluate(() => [
      disk.blocks.length,
      JSON.stringify(disk).includes('editor-group'),
      disk.blocks.some((b) => b.html.includes('你好')),
    ]),
  ).toEqual([1601, false, true]);
});

for (const key of ['Backspace', 'Delete']) {
  test(key + ' at an offscreen group boundary joins exactly two paragraphs', async ({ page }) => {
    // Jump and edit before the next visibility update. Chromium may otherwise
    // delete the entire skipped section as a single object.
    const index = await page.evaluate(async (key) => {
      const group = doc.querySelectorAll('.editor-group')[12];
      const next = group.firstElementChild;
      const previous = group.previousElementSibling.lastElementChild;
      const paragraphs = Array.from(doc.querySelectorAll('p'));
      const index = paragraphs.indexOf(previous);
      const target = key === 'Backspace' ? next : previous;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      doc.addEventListener(
        'keydown',
        () => {
          target.scrollIntoView({ block: 'center' });
          getSelection().collapse(target.firstChild, key === 'Backspace' ? 0 : target.textContent.length);
        },
        { capture: true, once: true },
      );
      return index;
    }, key);
    await page.keyboard.press(key);
    const [count, merged, valid] = await page.evaluate((index) => {
      const rows = doc.querySelectorAll('p');
      return [rows.length, rows[index].textContent, snapshotHTML(pushUndo()) === editorSnapshotHTML()];
    }, index);
    expect(count).toBe(1599);
    expect(merged).toBe('第' + index + '段第' + (index + 1) + '段');
    expect(valid).toBe(true);
  });
}

test('cross-group selections copy, fold, unfold and replace only selected content', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      const group = doc.querySelectorAll('.editor-group')[3];
      const left = group.lastElementChild;
      const right = group.nextElementSibling.firstElementChild;
      const selection = getSelection();
      selection.setBaseAndExtent(left.firstChild, 0, right.firstChild, right.textContent.length);
      const copy = clipboardSelectionContents(selection.getRangeAt(0));
      toggleFoldSelection();
      const box = doc.querySelector('.folded-block');
      const folded = box.querySelectorAll('p').length;
      setBlocksFolded([box], false);
      return [
        copy.querySelectorAll('p').length,
        !!copy.querySelector('.editor-group'),
        folded,
        doc.querySelectorAll('p').length,
        snapshotHTML(pushUndo()) === editorSnapshotHTML(),
      ];
    }),
  ).toEqual([2, false, 2, 1600, true]);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('replacement');
  expect(await page.evaluate(() => doc.textContent)).toBe('replacement');
});

test('unrelated typing reuses task metadata, edits to nested notes and the board invalidate it', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      const task = createTask('任务');
      loadDiaryDocument(
        appendTaskMetadata(
          '<ul><li data-task-id="' + task.id + '">任务<ul><li>步骤</li></ul></li></ul>' + '<p>正文</p>'.repeat(300),
          { tasks: [task], weeks: {}, boardOrder: {}, deletions: {} },
        ),
      );
      resetUndoHistory();
      const initial = taskSnapshot;
      doc.querySelector('p').append('！');
      pushUndo();
      const reused = taskSnapshot === initial;
      doc.querySelector('ul ul li').textContent = '修改过的步骤';
      const notes = snapshotHTML(pushUndo()).includes('修改过的步骤');
      const nested = taskStore.tasks[0].notes[0].text;
      changeTasks(() => setTaskStatus(taskStore.tasks[0], 'done'));
      const board = snapshotHTML(pushUndo());
      doc.querySelector('ul').remove();
      pushUndo();
      return [reused, notes, nested, board.includes('done'), snapshotHTML(pushUndo()) === editorSnapshotHTML()];
    }),
  ).toEqual([true, true, '修改过的步骤', true, true]);
});

test('document navigation ends in the first and last paragraphs', async ({ page }) => {
  expect(
    await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const selection = getSelection();
      selection.collapse(doc.querySelector('p').firstChild, 1);
      selection.modify('move', 'forward', 'documentboundary');
      const end = [getCursorBlock()?.textContent, selection.focusOffset];
      selection.modify('move', 'backward', 'documentboundary');
      return [end, getCursorBlock()?.textContent, selection.focusOffset];
    }),
  ).toEqual([['第1599段', 6], '第0段', 0]);
});

test('large code is readable while typing and its mirror catches up after composition', async ({ page }) => {
  await page.evaluate(() => {
    const pre = createCodeBlock('python');
    doc.replaceChildren(pre);
    const code = pre.querySelector('code');
    const text = '    print("start")\n'.repeat(300) + '    pass';
    renderCodePlainText(code, text, text.length);
  });
  await page.keyboard.press('Enter');
  await page.keyboard.type('return');
  const code = page.locator('#doc pre > code');
  const layer = page.locator('#doc .code-highlight-layer');
  await expect(code).toContainText('    return');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  await expect(layer).toBeEmpty();
  await expect(code).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  await cdp.send('Input.insertText', { text: ' 你好' });
  await expect(layer).toContainText('return 你好');
  await expect(layer.locator('.hljs-keyword').last()).toHaveText('return');
  expect(await layer.textContent()).toBe(await code.textContent());
});

test('list Enter preserves sibling formulas and checklist Enter batches the directory write', async ({ page }) => {
  await page.evaluate(() => {
    loadDiaryDocument('<ul><li><span class="tex" data-tex="x"></span></li><li>内容</li></ul>');
    renderAllContent();
    window.formulaNode = doc.querySelector('.tex').firstChild;
    getSelection().collapse(doc.querySelector('li:last-child').firstChild, 2);
  });
  await page.keyboard.press('Enter');
  await expect(page.locator('#doc li')).toHaveCount(3);
  expect(await page.evaluate(() => doc.querySelector('.tex').firstChild === formulaNode)).toBe(true);
  await page.evaluate(() => {
    loadDiaryDocument(
      '<div class="doc-checklist"><div class="cl-head" contenteditable="false"><progress></progress><span></span></div>' +
        checklistRow('内容').outerHTML +
        '</div>',
    );
    renderAllContent();
    resetUndoHistory();
    getSelection().collapse(doc.querySelector('.todo-text').firstChild, 2);
  });
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('新条目');
  expect(await page.evaluate(() => [fileWritePending, !!saveTimer, writes.length])).toEqual([false, true, 0]);
  expect(await page.evaluate(() => prepareDiaryClose())).toBe(true);
  expect(await page.evaluate(() => [writes.length, disk.blocks[0].html.includes('新条目')])).toEqual([1, true]);
});
