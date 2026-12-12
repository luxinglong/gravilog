const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true });

test('keeps Android diary content read-only across a reopen and restores editing on demand', async ({ page }) => {
  const stage = mkdtempSync(path.join(tmpdir(), 'gravilog-reader-test-'));
  try {
    execFileSync(process.execPath, [path.resolve(__dirname, '../../scripts/stage-android-web.mjs'), stage]);
    const origin = 'https://appassets.androidplatform.net';
    await page.route(`${origin}/app/**`, route => {
      const file = new URL(route.request().url()).pathname.slice('/app/'.length);
      return route.fulfill({ path: path.join(stage, file) });
    });
    const html = '<p>正文</p><pre><code class="language-python" contenteditable="true">print(1)</code></pre>' +
      '<div class="todo-item"><input type="checkbox"><span class="todo-text">待办</span></div>';
    const encoded = Buffer.from(JSON.stringify({ doc: html })).toString('base64');
    await page.addInitScript(data => {
      window.GravilogDevice = { setDarkMode() {}, hideKeyboard() {} };
      window.GravilogOneDrive = {
        request(id) { queueMicrotask(() => window.gravilogOneDriveResult(id, 'null')); },
      };
      window.GravilogDiary = {
        restoreFolder: () => 'null',
        initialize: () => '',
        readFile: (_id, file) => JSON.stringify({ data: file === 'diary.json' ? data : null, revision: '1' }),
        clearDraft() {},
      };
    }, encoded);
    await page.goto(`${origin}/app/index.html`);

    const editor = page.locator('#doc');
    const code = editor.locator('pre > code').first();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await page.getByRole('button', { name: '仅阅览' }).tap();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(page.locator('#fbar')).toBeHidden();
    await code.tap();
    await expect(code).not.toBeFocused();
    await page.keyboard.insertText('不应写入');
    await expect(code).toHaveText('print(1)');
    const checkbox = editor.getByRole('checkbox');
    await checkbox.evaluate(input => input.click());
    await expect(checkbox).not.toBeChecked();

    await page.reload();
    await expect(page.locator('#mountGate')).toBeHidden();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await page.getByRole('button', { name: '继续编辑' }).tap();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(page.locator('#fbar')).toBeVisible();
    await editor.locator('p').tap();
    await page.keyboard.insertText('恢复编辑');
    await expect(editor.locator('p')).toContainText('恢复编辑');
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
});
