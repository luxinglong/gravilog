const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => unlockEditor());
});

test('history shares unchanged media, invalidates edited elements and round trips redo', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      doc.innerHTML = '<p>原文</p><p><img alt="old" src="data:image/png;base64,' + 'a'.repeat(1024 * 1024) + '"></p>';
      resetUndoHistory();
      for (let i = 0; i < 79; i++) {
        doc.firstChild.append('字');
        pushUndo();
      }
      const size = historyBytes;
      const shared = new Set(undoStack.map((snapshot) => snapshot[1])).size;
      doc.querySelector('img').alt = 'updated';
      pushUndo();
      doUndo();
      const old = doc.querySelector('img').alt;
      doRedo();
      return [
        undoStack.length,
        shared,
        size < 3 * 1024 * 1024,
        old,
        doc.querySelector('img').alt,
        doc.firstChild.textContent.length,
      ];
    }),
  ).toEqual([80, 1, true, 'old', 'updated', 81]);
});

test('large changing blocks evict old history without losing the newest undo', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      doc.innerHTML = '<p></p>';
      resetUndoHistory();
      for (let i = 0; i < 24; i++) {
        doc.firstChild.textContent = '字'.repeat(800000) + i;
        pushUndo();
      }
      const bounded = historyBytes <= UNDO_BYTES && undoStack.length < 24;
      doUndo();
      return [bounded, doc.textContent.slice(-2)];
    }),
  ).toEqual([true, '22']);
});

test('counts committed text once, ignores composition updates, deletion and replaced characters', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(doc, 'innerText', {
      get() {
        throw new Error('unexpected full document layout');
      },
    });
    doc.dispatchEvent(new CompositionEvent('compositionstart'));
    for (const data of ['n', 'ni', '你好']) {
      doc.dispatchEvent(new InputEvent('input', { data, isComposing: true, inputType: 'insertCompositionText' }));
    }
    doc.dispatchEvent(new CompositionEvent('compositionend', { data: '你好' }));
  });
  await page.keyboard.insertText('a b');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('替换字');
  await page.keyboard.press('Backspace');
  await expect.poll(() => page.evaluate(() => getStats()[todayStr()])).toBe(5);
});

test('loads the canvas runtime only on first use', async ({ page }) => {
  expect(await page.evaluate(() => !!window.GravilogExcalidraw)).toBe(false);
  await page.evaluate(() => openCanvasEditor());
  await expect(page.locator('#canvasOverlay .canvas-actions')).toBeVisible();
  await page.evaluate(() => closeCanvasEditor());
  await page.evaluate(() => openCanvasEditor());
  await expect(page.locator('script[src*="excalidraw.bundle.js"]')).toHaveCount(1);
});

test('incremental V2 conversion matches the legacy serializer for mixed editor blocks', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      doc.innerHTML =
        '<p>甲 &amp; 乙</p><h2>标题</h2><p><img src="data:image/png;base64,QQ=="></p>' +
        '<table><tbody><tr><td>表格</td></tr></tbody></table><pre><code class="language-python">pass</code></pre>' +
        canvasImageHTML('canvas_1', 'data:image/png;base64,QQ==', { elements: [] });
      doc.dispatchEvent(new InputEvent('input', { data: '甲', inputType: 'insertText' }));
      const draft = saveLocalDraft(false, { normalize: false });
      const normalize = (snapshot) => {
        const v2 = snapshotToV2(snapshot);
        for (const block of v2.blocks) delete block.id;
        return JSON.stringify(v2);
      };
      const same = normalize(draft) === normalize({ ...draft });
      draft.doc = '<p>后来修改</p>';
      return [same, migrateSnapshot(snapshotToV2(draft)).doc];
    }),
  ).toEqual([true, '<p>后来修改</p>']);
});

test('plain text input leaves formulas in sibling list items intact and still expands Markdown', async ({ page }) => {
  await page.evaluate(() => {
    doc.innerHTML = '<ul><li><span class="tex" data-tex="x"></span></li><li>内容</li></ul>';
    renderAllContent();
    window.renderedFormula = doc.querySelector('.tex').firstChild;
    getSelection().collapse(doc.querySelector('li:last-child').firstChild, 2);
  });
  await page.keyboard.insertText('普通输入');
  await page.keyboard.insertText('**加粗**');
  await expect(page.locator('#doc li b')).toHaveText('加粗');
  expect(await page.evaluate(() => doc.querySelector('.tex').firstChild === window.renderedFormula)).toBe(true);
});

test('media extraction reuses unchanged blocks and invalidates a changed image', async ({ page }) => {
  expect(await page.evaluate(() => {
    doc.innerHTML = '<p>正文</p><p><img src="data:image/png;base64,QQ=="></p>';
    const original = extractImageAsset;
    let calls = 0;
    window.extractImageAsset = (...args) => { calls++; return original(...args); };
    function capture(savedAt) {
      const blocks = pushUndo();
      const draft = { doc: snapshotHTML(blocks), savedAt };
      rememberSnapshotBlocks(draft, blocks);
      return Object.values(snapshotToV2(draft).assets)[0];
    }
    capture('first');
    doc.firstChild.append('字');
    const same = capture('second');
    doc.querySelector('img').src = 'data:image/png;base64,Qg==';
    const changed = capture('third');
    return [calls, same.createdAt, same.data, changed.data];
  })).toEqual([2, 'second', 'data:image/png;base64,QQ==', 'data:image/png;base64,Qg==']);
});
