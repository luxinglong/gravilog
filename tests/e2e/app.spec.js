const { test, expect } = require('@playwright/test');
const { useDesktopMenuFixture } = require('./editor-menu-fixture.cjs');

test('loads the editor shell without console errors', async ({ page }) => {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/index.html');
  await expect(page).toHaveTitle('重力日记 | Gravity Diary');
  await expect(page.locator('#doc')).toBeVisible();
  await expect(page.locator('#mountGate')).toBeVisible();
  expect(errors).toEqual([]);
});

test('opens the profile menu from the avatar and preserves local profile and appearance', async ({ page }) => {
  const avatar = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7bkAAAAASUVORK5CYII=';
  await page.addInitScript(image => {
    if (sessionStorage.getItem('profile-test-seeded')) return;
    localStorage.setItem('gravilog_windows_username', '旧用户名');
    localStorage.setItem('gravilog_windows_avatar', 'data:image/png;base64,' + image);
    sessionStorage.setItem('profile-test-seeded', '1');
  }, avatar);
  await page.goto('/index.html');
  const trigger = page.getByRole('button', { name: '个人菜单' });
  const menu = page.getByRole('navigation', { name: '个人菜单' });
  const settingsButton = menu.getByRole('button', { name: '设置' });
  const settings = page.getByRole('dialog', { name: '设置' });
  await expect(trigger.locator('img')).toHaveAttribute('src', 'data:image/png;base64,' + avatar);
  await expect(menu).toBeHidden();
  await trigger.press('ArrowDown');
  await expect(menu.getByRole('button', { name: '日历', exact: true })).toBeFocused();
  await expect(menu.getByRole('button', { name: '任务' })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(menu.getByRole('button', { name: '图书馆' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(menu.getByRole('button', { name: '日历', exact: true })).toBeFocused();
  await expect(menu.getByText('旧用户名')).toBeVisible();
  const headerAvatar = menu.locator('.profile-identity img');
  await expect(headerAvatar).toBeVisible();
  await expect(headerAvatar).toHaveAttribute('src', 'data:image/png;base64,' + avatar);
  expect(await menu.evaluate(el => Array.from(el.querySelectorAll(
    '#profileName, :scope > button, #profileWritingMonth, .profile-writing-weekdays span, #profileWritingDetail',
  ), item => getComputedStyle(item).fontSize))).toEqual(Array(15).fill('12px'));
  await settingsButton.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole('button', { name: '切换深色' }).click();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await expect(menu.locator('#darkBtn')).toHaveAttribute('aria-pressed', 'true');
  await expect(menu.getByRole('button', { name: '切换浅色' })).toBeVisible();
  await settingsButton.click();
  await expect(settings).toBeVisible();
  await expect(menu).toBeHidden();
  await expect(settings.getByLabel('用户名')).toHaveValue('旧用户名');
  await settings.getByLabel('用户名').fill('新用户名');
  await settings.getByRole('button', { name: '保存' }).click();
  await settings.getByRole('button', { name: '移除' }).click();
  await settings.getByRole('button', { name: '关闭设置' }).click();
  await expect(trigger).toBeFocused();

  await page.reload();
  await expect(trigger.locator('img')).toBeHidden();
  await trigger.click();
  await expect(menu.getByText('新用户名')).toBeVisible();
  await expect(headerAvatar).toBeHidden();
  await expect(menu.locator('.profile-identity .profile-face > span')).toHaveText('新');
  await expect(menu.getByRole('button', { name: '切换浅色' })).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(menu).toBeHidden();
});

test('keeps the corner status compact and consolidates diary files under the avatar', async ({ page }) => {
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => {
      window.directoryPickerCalled = true;
      throw new DOMException('Picker canceled', 'AbortError');
    };
  });
  await page.goto('/index.html');
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    unlockEditor();
    el.innerHTML = '<p>测试备份</p>';
  });
  const status = page.locator('.stor');
  const before = await status.boundingBox();
  await status.hover();
  expect(await status.boundingBox()).toEqual(before);
  await expect(status.locator('button')).toHaveCount(0);
  await expect(status).toHaveRole('status');
  await expect(status).toHaveText('未保存');
  await expect(page.locator('.journal-brand img')).toBeVisible();
  for (const mark of ['.journal-brand', '.lib-brand', '#taskCenter .task-header', '.mount-brand']) {
    await expect(page.locator(mark)).not.toContainText('Gravilog');
    await expect(page.locator(mark + ' img')).toHaveAttribute('alt', 'Gravilog');
  }

  const avatar = page.getByRole('button', { name: '个人菜单' });
  const settings = page.getByRole('dialog', { name: '设置' });
  const storage = settings.getByRole('region', { name: '存储与同步' });
  const openStorage = async () => {
    await avatar.click();
    const menu = page.getByRole('navigation', { name: '个人菜单' });
    await expect(menu.getByRole('button', { name: '存储与同步', exact: true })).toHaveCount(0);
    await menu.getByRole('button', { name: '设置', exact: true }).click();
    await expect(storage).toBeVisible();
  };
  await openStorage();
  await expect(storage.getByRole('button', { name: '恢复日历日程' })).toBeDisabled();
  await storage.getByRole('button', { name: '选择目录…' }).click();
  await expect.poll(() => page.evaluate(() => window.directoryPickerCalled)).toBe(true);
  await expect(storage).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    storage.getByRole('button', { name: '导出备份' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^diary_.*\.json$/);
  await expect(storage).toBeHidden();

  await openStorage();
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    storage.getByRole('button', { name: '导入日记' }).click(),
  ]);
  await picker.setFiles({ name: 'diary.json', mimeType: 'application/json', buffer: Buffer.from('{"doc":"<p>导入恢复</p>"}') });
  await expect(editor).toContainText('导入恢复');
  await expect(storage).toBeHidden();

  await page.evaluate(() => {
    latestFileSnapshot = null;
    setPendingSync(false);
    fileHandle = {
      name: 'diary.json',
      async getFile() {
        const data = { doc: '<p>同步旧正文</p>', todos: { '2026-12-12': [{ id: 'schedule', text: '旧日程' }] } };
        return new File([JSON.stringify(data)], this.name);
      },
      async createWritable() {
        return { async write(data) { window.writtenBackup = JSON.parse(data); }, async close() {} };
      },
    };
    fileWritable = true;
    updateStorStatus(true);
  });
  await expect(status).toHaveText('已保存');
  await page.evaluate(() => updateStorStatus(false));
  await expect(status).toHaveText('需授权');
  await page.evaluate(() => updateStorStatus(true));
  await openStorage();
  await expect(storage.locator('#profileDirectoryName')).toHaveText('diary.json');
  await storage.getByRole('button', { name: '恢复日历日程' }).click();
  await expect(storage.locator('#profileDirectoryMessage')).toHaveText('已恢复日历日程。');
  await expect(editor).toContainText('导入恢复');
  await expect.poll(() => page.evaluate(() => window.writtenBackup?.calendar.todos['2026-12-12'][0].text)).toBe('旧日程');
});

test('shows toolbar help after hovering and dismisses it when the pointer leaves', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => window.unlockEditor());
  const toolbar = page.locator('#fbar');
  const button = toolbar.getByRole('button', { name: '加粗', exact: true });
  const tooltip = page.locator('#toolbarTooltip');
  await button.hover();
  await expect(tooltip).toBeHidden();
  await expect(tooltip).toHaveText('加粗将选中文字加粗。');
  await expect(tooltip).toBeVisible();
  await expect(button).toHaveAttribute('aria-describedby', 'toolbarTooltip');
  await page.locator('#doc').hover();
  await expect(tooltip).toBeHidden();
  await toolbar.getByRole('button', { name: '撤销', exact: true }).hover();
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('撤回最近一次编辑');
});

test('hides exactly the selected paragraphs using the desktop menu and expands them after reopening', async ({ page }) => {
  await useDesktopMenuFixture(page);
  await page.goto('/index.html');
  await page.evaluate(() => {
    window.unlockEditor();
    const editor = document.getElementById('doc');
    editor.innerHTML = '<p>保留上文</p><p>隐藏<strong data-written-on="2026-12-12">第一段</strong></p><p>隐藏第二段</p><p>保留下文</p>';
    window.resetUndoHistory();
    getSelection().setBaseAndExtent(editor.children[1].firstChild, 1, editor.children[3].firstChild, 0);
    window.editorMenuChoice = options => options.fold;
  });

  const editor = page.locator('#doc');
  await editor.locator('p').nth(2).click({ button: 'right', position: { x: 10, y: 9 } });
  expect(await page.evaluate(() => window.editorMenuOptions)).toMatchObject({ selected: true, editable: true, fold: 'hide' });
  await expect(page.getByRole('menu', { name: '段落操作' })).toHaveCount(0);
  const fold = editor.locator('.folded-block');
  await expect(fold.locator('p')).toHaveText(['隐藏第一段', '隐藏第二段']);
  await expect(fold.locator('.fold-content')).toBeHidden();
  await expect(editor.locator(':scope > p')).toHaveText(['保留上文', '保留下文']);

  await page.reload();
  await page.evaluate(() => {
    window.unlockEditor();
    window.editorMenuChoice = options => options.fold;
  });
  await fold.click({ button: 'right' });
  expect(await page.evaluate(() => window.editorMenuOptions)).toMatchObject({ fold: 'expand' });
  await expect(editor.locator(':scope > p')).toHaveText(['保留上文', '隐藏第一段', '隐藏第二段', '保留下文']);
  await expect(editor.locator('strong')).toHaveAttribute('data-written-on', '2026-12-12');

  await editor.locator('p').nth(1).click();
  await expect(page.locator('#fbar').getByRole('button', { name: /隐藏|折叠/ })).toHaveCount(0);
  await page.keyboard.press('Control+Alt+f');
  await expect(fold.locator('p')).toHaveText('隐藏第一段');
  await fold.click();
  await expect(fold).toHaveCount(0);
});

test('uses one icon per color tool and keeps the selection when applying colors', async ({ page }) => {
  await page.goto('/index.html');
  const toolbar = page.getByRole('group', { name: '编辑工具栏' });
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    window.unlockEditor();
    el.innerHTML = '<p>保留选中文字</p>';
    const text = el.firstElementChild.firstChild;
    getSelection().setBaseAndExtent(text, 0, text, text.length);
  });

  const styles = await toolbar.locator('button svg:visible').evaluateAll(icons =>
    icons.map(icon => {
      const style = getComputedStyle(icon);
      return [style.width, style.height, style.strokeWidth];
    }));
  const toolButtons = toolbar.locator('button:visible');
  await expect(toolButtons).toHaveCount(16);
  for (const button of await toolButtons.all()) await expect(button.locator('svg:visible')).toHaveCount(1);
  expect(styles.every(([width, height, stroke]) => width === '18px' && height === '18px' && stroke === styles[0][2])).toBe(true);

  const bold = toolbar.getByRole('button', { name: '加粗', exact: true });
  await expect(bold).toHaveCSS('width', '30px');
  await expect(bold).toHaveCSS('height', '34px');
  await bold.click();
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await bold.click();
  await expect(bold).toHaveAttribute('aria-pressed', 'false');

  await toolbar.getByRole('button', { name: '水彩笔', exact: true }).click();
  await page.getByRole('group', { name: '高亮颜色' }).getByRole('button', { name: '绿色' }).click();
  await expect(editor.locator('.hl')).toHaveText('保留选中文字');
  await expect(toolbar.getByRole('button', { name: '水彩笔', exact: true })).toHaveAttribute('aria-expanded', 'false');

  const textColor = toolbar.getByRole('button', { name: '字体颜色', exact: true });
  await textColor.focus();
  await page.keyboard.press('Enter');
  const palette = page.locator('#textColorPicker');
  await expect(palette.getByRole('button', { name: '黑色' })).toBeFocused();
  await palette.getByRole('button', { name: '红色' }).click();
  await expect(editor.locator('font[color]')).toHaveText('保留选中文字');
  await expect(editor.locator('font[color]')).toHaveCSS('color', 'rgb(220, 38, 38)');
});

test('renders inline and display math with Tab after an opening delimiter', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => {
    window.unlockEditor();
    const editor = document.getElementById('doc');
    editor.innerHTML = '<p>Before , after</p><p><br></p><p><br></p><p><br></p>';
    getSelection().collapse(editor.firstElementChild.firstChild, 'Before '.length);
  });

  await page.keyboard.insertText('$x^2');
  await page.keyboard.press('Tab');
  await expect(page.locator('#doc .tex')).toHaveAttribute('data-tex', 'x^2');
  await expect(page.locator('#doc .tex .katex')).toBeVisible();
  await page.keyboard.insertText('!');
  await expect(page.locator('#doc > p').first()).toHaveText(/!, after$/);

  await page.locator('#doc > p').nth(1).click();
  await page.keyboard.insertText('$$\\frac{1}{2}');
  await page.keyboard.press('Tab');
  await expect(page.locator('#doc .tex-display')).toHaveAttribute('data-tex', '\\frac{1}{2}');
  await expect(page.locator('#doc .tex-display .katex-display')).toBeVisible();

  await page.locator('#doc > p').nth(2).click();
  await page.keyboard.insertText('$y^2$');
  await expect(page.locator('#doc > p').nth(2).locator('.tex')).toHaveAttribute('data-tex', 'y^2');

  await page.locator('#doc > p').nth(3).click();
  await page.keyboard.insertText('$$z^2$$');
  await expect(page.locator('#doc > p').nth(3).locator('.tex-display')).toHaveAttribute('data-tex', 'z^2');
});

test('pairs dollar signs and renders on exit, then reopens at the correct edge', async ({ page }) => {
  await page.goto('/index.html');
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    window.unlockEditor();
    el.innerHTML = '<p>前文，后文</p><p><br></p>';
    getSelection().collapse(el.firstElementChild.firstChild, 2);
    window.resetUndoHistory();
  });
  const formula = editor.locator('.tex');
  await page.keyboard.insertText('$');
  await expect(formula).toHaveClass(/tex-editing/);
  expect(await formula.evaluate(el => [
    getComputedStyle(el, '::before').content,
    getComputedStyle(el, '::after').content,
    el.contains(getSelection().anchorNode),
  ])).toEqual(['"$"', '"$"', true]);

  await page.keyboard.insertText('x^2');
  await expect(formula).toHaveText(/x\^2/);
  const saved = await page.evaluate(() => window.migrateSnapshot(window.snapshotToV2(window.saveLocalDraft(false))).doc);
  expect(saved).toContain('data-tex="x^2"');
  expect(saved).toContain('data-written-on=');
  expect(saved).not.toContain('tex-editing');
  await page.keyboard.press('ArrowRight');
  await expect(formula.locator('.katex')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(formula).toHaveClass(/tex-editing/);
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('3');
  await page.keyboard.press('Tab');
  await expect(formula).toHaveAttribute('data-tex', 'x^3');
  await page.keyboard.insertText('!');
  await expect(editor.locator('p').first()).toHaveText(/!，后文$/);

  await editor.locator('p').last().click();
  await page.keyboard.insertText('$');
  await page.keyboard.insertText('$');
  const display = editor.locator('.tex-display');
  await expect(display).toHaveClass(/tex-editing/);
  expect(await display.evaluate(el => getComputedStyle(el, '::after').content)).toBe('"$$"');
  await page.keyboard.insertText('\\frac{1}{2}');
  await page.keyboard.insertText('$');
  await expect(display).toHaveClass(/tex-editing/);
  await page.keyboard.insertText('$');
  await expect(display.locator('.katex-display')).toBeVisible();
  await expect(display).toHaveAttribute('data-tex', '\\frac{1}{2}');

  await formula.locator('.katex-html .mord').first().click();
  await formula.evaluate(el => getSelection().selectAllChildren(el));
  await page.keyboard.press('Backspace');
  await expect(formula).toHaveClass(/tex-editing/);
  await page.keyboard.insertText('z');
  await page.keyboard.press('Backspace');
  await expect(formula).toHaveClass(/tex-editing/);
  await page.keyboard.insertText('w');
  await display.click();
  await expect(formula).toHaveAttribute('data-tex', 'w');
  await expect(formula.locator('.katex')).toBeVisible();
});

test('edits saved formulas within the note and preserves intentional deletion', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => {
    window.unlockEditor();
    const editor = document.getElementById('doc');
    editor.innerHTML = '<p><span class="tex" contenteditable="false" data-tex="x+1"></span>\u200b</p>' +
      '<p><span class="tex-display" contenteditable="false" data-tex="y+1"></span>\u200b</p>';
    window.renderAllContent();
    window.resetUndoHistory();
  });

  const inline = page.locator('#doc .tex');
  const display = page.locator('#doc .tex-display');
  await inline.locator('.katex-html .mord').first().click();
  await expect(inline).toHaveClass(/tex-editing/);
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('2');
  await page.keyboard.press('Escape');
  await expect(inline).toHaveAttribute('data-tex', 'x+1');

  await display.evaluate((formula) => {
    const after = formula.nextSibling;
    getSelection().collapse(after, after.length);
  });
  await page.keyboard.press('Backspace');
  await expect(display).toHaveClass(/tex-editing/);
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('2');
  await page.keyboard.press('Enter');
  await expect(display).toHaveAttribute('data-tex', 'y+2');
  await expect(display.locator('.katex-display')).toBeVisible();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(display).toHaveAttribute('data-tex', 'y+1');

  await inline.evaluate((formula) => {
    document.getElementById('doc').focus();
    getSelection().collapse(formula.parentNode, 0);
  });
  await page.keyboard.press('ArrowRight');
  await expect(inline).toHaveClass(/tex-editing/);
  await page.keyboard.insertText('2');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(inline).toHaveAttribute('data-tex', '2x+1');

  await inline.evaluate((formula) => {
    const range = document.createRange();
    range.selectNode(formula);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await page.keyboard.press('Backspace');
  await expect(inline).toHaveCount(0);
});

test('keeps diary blocks when cutting a section and pasting at the start', async ({ page }) => {
  await page.goto('/index.html');
  const result = await page.evaluate(() => {
    const editor = document.getElementById('doc');
    window.unlockEditor();
    editor.innerHTML = '<p>Opening</p><h2>Section</h2><p>Some <strong>bold</strong> text</p>' +
      '<ul><li>First<ul><li>Nested</li></ul></li><li>Last</li></ul>';
    editor.focus();
    const selection = getSelection();
    selection.setBaseAndExtent(editor.querySelector('h2').firstChild, 0, editor.querySelector('ul').lastElementChild.firstChild, 4);
    const clipboard = new DataTransfer();
    editor.dispatchEvent(new ClipboardEvent('cut', { clipboardData: clipboard, bubbles: true, cancelable: true }));
    const afterCut = Array.from(editor.children, (el) => el.textContent);
    const start = editor.querySelector('p').firstChild;
    selection.setBaseAndExtent(start, 0, start, 0);
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
    const restored = Array.from(editor.children, (el) => [el.tagName, el.textContent]);
    const bold = editor.querySelector('p strong')?.textContent;
    const nested = editor.querySelector('ul ul li')?.textContent;
    window.doUndo();
    return { afterCut, restored, bold, nested, openingAfterUndo: editor.firstElementChild.textContent };
  });

  expect(result.afterCut).toEqual(['Opening']);
  expect(result.restored).toEqual([
    ['H2', 'Section'], ['P', 'Some bold text'], ['UL', 'FirstNestedLast'], ['P', 'Opening'],
  ]);
  expect(result.bold).toBe('bold');
  expect(result.nested).toBe('Nested');
  expect(result.openingAfterUndo).toBe('Opening');
});

test('renders complete python syntax highlighting from plain code text', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => window.hljs && window.hljs.getLanguage('python') && window.rehighlightCode);

  const sample = [
    'import math',
    '',
    'class Greeter:',
    '    def greet(self, name: str):',
    '        message = f"""Hello, {name}',
    'from Python"""',
    '        return message',
  ].join('\n');

  const result = await page.evaluate((codeText) => {
    const editor = document.getElementById('doc');
    editor.innerHTML = '<pre><code class="language-python" contenteditable="true"></code></pre>';
    const code = editor.querySelector('code');
    code.textContent = codeText;
    window.ensureCodeBlock(editor.querySelector('pre'));
    window.rehighlightCode(code, false);
    return {
      text: code.textContent,
      html: code.innerHTML,
      className: code.className,
      keywordCount: code.querySelectorAll('.hljs-keyword').length,
      stringCount: code.querySelectorAll('.hljs-string').length,
    };
  }, sample);

  expect(result.text).toBe(sample);
  expect(result.className).toContain('language-python');
  expect(result.className).toContain('hljs');
  expect(result.keywordCount).toBeGreaterThanOrEqual(4);
  expect(result.stringCount).toBeGreaterThanOrEqual(1);
  expect(result.html).toContain('<span class="hljs-keyword">return</span>');
});

test('keeps python highlighting stable after code block enter', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(
    () => window.hljs && window.hljs.getLanguage('python') && window.rehighlightCode && window.handleCodeEnter,
  );

  const result = await page.evaluate(() => {
    const editor = document.getElementById('doc');
    editor.innerHTML = '<pre><code class="language-python" contenteditable="true"></code></pre>';
    const pre = editor.querySelector('pre');
    const code = editor.querySelector('code');
    const text = 'class Greeter:\n    def greet(self):\n        return "ok"';
    code.textContent = text;
    window.ensureCodeBlock(pre);
    window.rehighlightCode(code, false);
    window.placeCursorInCode(code, 'class Greeter:'.length);
    window.handleCodeEnter({ preventDefault() {} });
    const editingClassName = code.className;
    const editingKeywordCount = code.querySelectorAll('.hljs-keyword').length;
    const editingLayerHTML = pre.querySelector('.code-highlight-layer').innerHTML;
    code.blur();
    window.rehighlightCode(code, false);
    return {
      text: code.textContent,
      className: code.className,
      editingClassName,
      editingKeywordCount,
      editingLayerHTML,
      keywordCount: code.querySelectorAll('.hljs-keyword').length,
      stringCount: code.querySelectorAll('.hljs-string').length,
    };
  });

  expect(result.text).toContain('class Greeter:\n\n    def greet');
  expect(result.editingClassName).toContain('language-python');
  expect(result.editingClassName).not.toContain('hljs');
  expect(result.editingKeywordCount).toBe(0);
  expect(result.editingLayerHTML).toContain('<span class="hljs-keyword">def</span>');
  expect(result.editingLayerHTML).toContain('<span class="hljs-keyword">return</span>');
  expect(result.className).toContain('language-python');
  expect(result.className).toContain('hljs');
  expect(result.keywordCount).toBeGreaterThanOrEqual(3);
  expect(result.stringCount).toBeGreaterThanOrEqual(1);
});

test('keeps python highlighting stable after pasting a code block', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => window.ensureCodeBlock && window.insertTextInCode);

  const sample = [
    'class Solution:',
    '    def mergeTwoLists(self, l1: ListNode, l2: ListNode) -> ListNode:',
    '        # base case',
    '        if not l1:',
    '            return l2',
    '        if not l2:',
    '            return l1',
    '',
    '        if l1.val <= l2.val:',
    '            l1.next = self.mergeTwoLists(l1.next, l2)',
    '            return l1',
    '        else:',
    '            l2.next = self.mergeTwoLists(l1, l2.next)',
    '            return l2',
  ].join('\r\n');

  const result = await page.evaluate((text) => {
    const editor = document.getElementById('doc');
    editor.innerHTML = '<pre><code class="language-python" contenteditable="true"></code></pre>';
    const pre = editor.querySelector('pre');
    const code = editor.querySelector('code');
    window.ensureCodeBlock(pre);
    window.placeCursorInCode(code, 0);
    window.insertTextInCode(code, text);
    const layer = pre.querySelector('.code-highlight-layer');
    return {
      text: code.textContent,
      codeKeywordCount: code.querySelectorAll('.hljs-keyword').length,
      layerKeywordCount: layer.querySelectorAll('.hljs-keyword').length,
      layerCommentCount: layer.querySelectorAll('.hljs-comment').length,
      layerHTML: layer.innerHTML,
    };
  }, sample);

  expect(result.text).not.toContain('\r');
  expect(result.text).toContain('class Solution:\n    def mergeTwoLists');
  expect(result.codeKeywordCount).toBe(0);
  expect(result.layerKeywordCount).toBeGreaterThanOrEqual(10);
  expect(result.layerCommentCount).toBeGreaterThanOrEqual(1);
  expect(result.layerHTML).toContain('<span class="hljs-keyword">return</span> l2');
});

test('restores markdown fence when an emptied code block is deleted', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => window.handleMdEnter && window.handleEmptyCodeBlockExit);

  const result = await page.evaluate(() => {
    const editor = document.getElementById('doc');
    editor.innerHTML = '<p>```python</p>';
    const node = editor.querySelector('p').firstChild;
    const range = document.createRange();
    range.setStart(node, node.length);
    range.collapse(true);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    window.handleMdEnter({ preventDefault() {} });
    const code = editor.querySelector('pre code:not(.code-highlight-layer)');
    window.placeCursorInCode(code, 0);
    window.insertTextInCode(code, 'x = 1');
    window.setCodeTextPlain(code, '', 0, 0, false);
    window.handleEmptyCodeBlockExit({ preventDefault() {} });
    return {
      preCount: editor.querySelectorAll('pre').length,
      text: editor.textContent,
      offset: getSelection().anchorOffset,
    };
  });

  expect(result.preCount).toBe(0);
  expect(result.text).toBe('```python');
  expect(result.offset).toBe('```python'.length);
});

test('removes code delete button and lets heading hashes adjust level', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => window.ensureCodeBlock && window.handleHeadingMarkerKey);

  const result = await page.evaluate(() => {
    const editor = document.getElementById('doc');
    editor.innerHTML =
      '<h2>Title</h2><pre><code class="language-python" contenteditable="true">x = 1</code><button class="code-delete">x</button></pre>';
    window.ensureCodeBlock(editor.querySelector('pre'));

    const h2 = editor.querySelector('h2');
    window.setCursorInText(h2, 0);
    window.handleHeadingMarkerKey({ key: '#', preventDefault() {} });
    const h3 = editor.querySelector('h3');

    window.setCursorInText(h3, 0);
    window.handleHeadingMarkerKey({ key: 'Backspace', preventDefault() {} });
    const h2Again = editor.querySelector('h2');

    window.setCursorInText(h2Again, 0);
    window.handleHeadingMarkerKey({ key: 'Backspace', preventDefault() {} });
    const h1 = editor.querySelector('h1');
    h1.textContent = '';
    window.setCursorInText(h1, 0);
    window.handleHeadingMarkerKey({ key: 'Backspace', preventDefault() {} });

    return {
      codeDeleteCount: editor.querySelectorAll('.code-delete').length,
      reachedH3: !!h3,
      returnedToH2: !!h2Again,
      markdownText: editor.querySelector('p').textContent,
      offset: getSelection().anchorOffset,
    };
  });

  expect(result.codeDeleteCount).toBe(0);
  expect(result.reachedH3).toBe(true);
  expect(result.returnedToH2).toBe(true);
  expect(result.markdownText).toBe('# ');
  expect(result.offset).toBe(2);
});

test('inserts a paragraph above a first-line heading when Enter is pressed at its start', async ({ page }) => {
  await page.goto('/index.html');
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    window.unlockEditor();
    el.innerHTML = '<h3><strong><span data-written-on="2026-12-11">\u200b首行标题</span></strong></h3><p>原正文</p>';
    window.resetUndoHistory();
    getSelection().collapse(el.querySelector('h3 span').firstChild, 1);
  });

  await page.keyboard.press('Enter');
  await expect(editor.locator(':scope > :first-child')).toHaveJSProperty('tagName', 'P');
  await expect(editor.locator('h3 strong [data-written-on="2026-12-11"]')).toHaveText(/首行标题$/);
  await page.keyboard.insertText('新段落');
  await expect(editor.locator(':scope > p')).toHaveText(['新段落', '原正文']);
  await expect(editor.locator('h3')).toHaveText(/首行标题$/);
});

test('persists checked editor todo state through saved html', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => window.syncTodoCheckboxState && window.saveLocalDraft && window.renderAllContent);

  const result = await page.evaluate(() => {
    const editor = document.getElementById('doc');
    editor.innerHTML = '<div class="todo-item"><input type="checkbox"><span class="todo-text">Done</span></div>';
    const checkbox = editor.querySelector('input[type="checkbox"]');
    checkbox.checked = true;
    checkbox.setAttribute('checked', '');
    checkbox.closest('.todo-item').classList.add('checked');

    const snapshot = window.saveLocalDraft(false, { normalize: false });
    editor.innerHTML = snapshot.doc;
    window.renderAllContent();

    const restored = editor.querySelector('input[type="checkbox"]');
    return {
      savedDoc: snapshot.doc,
      checked: restored.checked,
      attr: restored.hasAttribute('checked'),
      className: restored.closest('.todo-item').className,
    };
  });

  expect(result.savedDoc).toContain('checked');
  expect(result.checked).toBe(true);
  expect(result.attr).toBe(true);
  expect(result.className).toContain('checked');
});

test('moves the caret outside the last active table and adjusts unordered list levels', async ({ page }) => {
  await page.goto('/index.html');
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    window.unlockEditor();
    el.innerHTML = '<table><tbody><tr><td>表格</td></tr></tbody></table>' +
      '<p>第一行</p><p>第二行</p><ul><li>第一项</li><li><p><span data-written-on="2026-12-12">第二项</span></p></li><li>第三项</li></ul>';
    window.resetUndoHistory();
    window.placeCursorInTableCell(el.querySelector('td'));
    getSelection().collapse(el.querySelector('p').firstChild, 1);
  });
  const selection = () => editor.evaluate(() => {
    const { anchorNode, anchorOffset } = getSelection();
    return [anchorNode.textContent, anchorOffset];
  });
  await page.keyboard.press('ArrowRight');
  expect(await selection()).toEqual(['第一行', 2]);
  await page.keyboard.press('ArrowLeft');
  expect(await selection()).toEqual(['第一行', 1]);
  await page.keyboard.press('ArrowDown');
  expect(await selection()).toEqual(['第二行', 1]);
  await page.keyboard.press('ArrowUp');
  expect(await selection()).toEqual(['第一行', 1]);

  const dated = editor.locator('[data-written-on]');
  await dated.evaluate(el => getSelection().collapse(el.firstChild, 1));
  await page.keyboard.press('Tab');
  await expect(editor.locator(':scope > ul > li:first-child > ul > li')).toContainText('第二项');
  expect(await selection()).toEqual(['第二项', 1]);
  await page.keyboard.press('Shift+Tab');
  await expect(editor.locator(':scope > ul > li')).toHaveText(['第一项', '第二项', '第三项']);
  await expect(dated).toHaveAttribute('data-written-on', '2026-12-12');
  expect(await selection()).toEqual(['第二项', 1]);
  await page.keyboard.press('Shift+Tab');
  await expect(editor.locator(':scope > ul > li')).toHaveText(['第一项', '第二项', '第三项']);
  await page.keyboard.press('Control+z');
  await expect(editor.locator(':scope > ul > li:first-child > ul > li')).toContainText('第二项');
});

test('adjusts levels in older lists while preserving the order of later notes', async ({ page }) => {
  await page.goto('/index.html');
  const editor = page.locator('#doc');
  await editor.evaluate(el => {
    window.unlockEditor();
    el.innerHTML = '<ul><li>上级</li><ul><li>先写的备注</li><li data-move><strong>调整这条</strong></li><li>后写的备注</li></ul><li>最后一项</li></ul>';
    window.resetUndoHistory();
    getSelection().collapse(el.querySelector('strong').firstChild, 2);
  });
  await page.keyboard.press('Shift+Tab');
  const moved = editor.locator('[data-move]');
  await expect(editor.locator(':scope > ul > [data-move]')).toBeVisible();
  await expect(editor.locator(':scope > ul > ul > li')).toHaveText('先写的备注');
  await expect(moved.locator('ul > li')).toHaveText('后写的备注');
  await page.keyboard.press('Tab');
  await expect(editor.locator(':scope > ul > li:first-child > ul > li')).toHaveText(['先写的备注', '调整这条后写的备注']);
  await expect(moved.locator('strong')).toHaveText('调整这条');
});

test('edits within a cell and uses Tab in row order without cycling', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => {
    unlockEditor();
    doc.innerHTML = '<p>前文</p><table><thead><tr><th>第一列</th><th>第二列</th></tr></thead>' +
      '<tbody><tr><td>正文内容</td><td><br></td></tr></tbody></table><p>后文</p>';
    placeCursorInTableCell(doc.querySelector('td'));
  });
  const position = () => page.evaluate(() => {
    const sel = getSelection();
    const block = rangeElement(sel.focusNode).closest('td,th,p');
    return [block.textContent, sel.focusOffset, sel.toString()];
  });
  await page.keyboard.press('ArrowRight');
  expect(await position()).toEqual(['正文内容', 1, '']);
  await page.keyboard.press('Shift+ArrowRight');
  expect(await position()).toEqual(['正文内容', 2, '文']);
  await page.keyboard.insertText('字');
  await expect(page.locator('td').first()).toHaveText('正字内容');
  await page.keyboard.press('Tab');
  expect((await position())[0]).toBe('');
  await page.keyboard.press('Tab');
  expect((await position())[0]).toBe('后文');
  await page.evaluate(() => placeCursorInTableCell(doc.querySelector('td')));
  for (const label of ['第二列', '第一列', '前文']) {
    await page.keyboard.press('Shift+Tab');
    expect((await position())[0]).toBe(label);
  }
  await page.evaluate(() => {
    doc.innerHTML = '<table><tr><td>首格</td><td>末格</td></tr></table>';
    placeCursorInTableCell(doc.querySelector('td'));
  });
  await page.keyboard.press('Shift+Tab');
  expect((await position())[0]).toBe('首格');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect((await position())[0]).toBe('末格');
  await expect(page.locator('#doc')).toBeFocused();
});

test('offers table tools in the desktop menu and from the browser toolbar', async ({ page }) => {
  await useDesktopMenuFixture(page);
  await page.goto('/index.html');
  await page.evaluate(() => {
    window.unlockEditor();
    document.getElementById('doc').innerHTML =
      '<table><tbody><tr><td>A1</td><td>A2</td></tr><tr><td>B1</td><td>B2</td></tr></tbody></table>';
    window.editorMenuChoice = () => 'table-add-row:before';
  });

  const editor = page.locator('#doc');
  await editor.locator('td').filter({ hasText: 'B2' }).click({ button: 'right' });
  expect(await page.evaluate(() => window.editorMenuOptions)).toMatchObject({ table: true, editable: true });
  await expect(editor.locator('tr')).toHaveCount(3);
  await page.evaluate(() => { window.gravilogEditorMenu = null; });
  const cell = editor.locator('td').filter({ hasText: 'A2' });
  expect(await cell.evaluate(element => element.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true,
  })))).toBe(true);
  await cell.click();
  await page.getByRole('button', { name: '表格', exact: true }).click();
  const menu = page.getByRole('menu', { name: '表格操作' });
  await menu.getByRole('menuitem', { name: '列', exact: true }).hover();
  await menu.getByRole('menuitem', { name: '向左移动一列' }).click();
  await expect(editor.locator('tr').first().locator('td')).toHaveText(['A2', 'A1']);
});
