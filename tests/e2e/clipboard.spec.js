const { test, expect } = require('@playwright/test');

async function setWriting(page, html) {
  await page.goto('/index.html');
  await page.evaluate((markup) => {
    unlockEditor();
    doc.innerHTML = markup;
    doc.focus();
  }, html);
}

test('copies headings and mixed lists into a separate rich text editor and a plain text field', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setWriting(
    page,
    '<h1>报告</h1><h2><span data-written-on="2026-12-01">本周</span></h2><h3>现场</h3>' +
      '<ol start="4"><li><strong>走访</strong><ul><li>街区</li><li>车站<ol><li>早班</li></ol></li></ul></li>' +
      '<li>复盘</li></ol><p>参考 <a href="https://example.org/">原文</a></p>',
  );
  await page.evaluate(() => {
    const range = new Range();
    range.selectNodeContents(doc);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await page.keyboard.press('ControlOrMeta+c');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="rich" contenteditable="true"></div><textarea id="plain"></textarea>',
    );
  });
  await page.locator('#rich').focus();
  await page.keyboard.press('ControlOrMeta+v');
  const rich = page.locator('#rich');
  await expect(rich.locator('h1,h2,h3')).toHaveText(['报告', '本周', '现场']);
  await expect(rich.locator(':scope > ol')).toHaveAttribute('start', '4');
  await expect(rich.locator('ol > li > strong')).toHaveText('走访');
  await expect(rich.locator('ol > li > ul > li > ol > li')).toHaveText('早班');
  await expect(rich.locator('a')).toHaveAttribute('href', 'https://example.org/');
  await expect(rich.locator('[data-written-on]')).toHaveCount(0);
  await page.locator('#plain').focus();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(page.locator('#plain')).toHaveValue(
    '# 报告\n## 本周\n### 现场\n4. 走访\n   - 街区\n   - 车站\n     1. 早班\n5. 复盘\n参考 原文',
  );
});

test('partial selections preserve only the selected heading text, list wrappers and actual numbering', async ({
  page,
}) => {
  await setWriting(
    page,
    '<h4>前缀<em>重点</em>尾注</h4>' +
      '<ol start="7"><li>首行</li><li value="11">第二</li><li>第三<ul><li>小项</li></ul></li><li>第四</li></ol>' +
      '<ol reversed><li>甲</li><li>乙</li><li>丙</li></ol><h5>下一节</h5>',
  );
  const copies = await page.evaluate(() => {
    function copy(from, start, to, end) {
      const range = new Range();
      range.setStart(from, start);
      range.setEnd(to, end);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      const clipboardData = new DataTransfer();
      doc.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }));
      return [clipboardData.getData('text/html'), clipboardData.getData('text/plain')];
    }
    const [first, last] = doc.querySelectorAll('ol');
    const third = first.children[2];
    const title = doc.querySelector('em').firstChild;
    return [
      copy(title, 0, title, 2),
      copy(third.firstChild, 0, third.firstChild, 2),
      copy(third, 0, first.lastChild.firstChild, 2),
      copy(third.querySelector('li'), 0, third.querySelector('li'), 1),
      copy(last, 1, last, 3),
      copy(last.children[1].firstChild, 0, doc.querySelector('h5').firstChild, 0),
    ];
  });
  expect(copies[0]).toEqual(['<h4><em>重点</em></h4>', '#### 重点']);
  expect(copies[1]).toEqual(['<ol start="12"><li>第三</li></ol>', '12. 第三']);
  expect(copies[2]).toEqual([
    '<ol start="12"><li>第三<ul><li>小项</li></ul></li><li>第四</li></ol>',
    '12. 第三\n    - 小项\n13. 第四',
  ]);
  expect(copies[3]).toEqual(['<ul><li>小项</li></ul>', '- 小项']);
  expect(copies[4]).toEqual(['<ol reversed="" start="2"><li>乙</li><li>丙</li></ol>', '2. 乙\n1. 丙']);
  expect(copies[5]).toEqual(copies[4]);
});

test('read-only copy keeps structure, omits editor controls and leaves the source intact', async ({ page }) => {
  await setWriting(
    page,
    '<h6>记录</h6><ul><li data-task-id="private">检查</li></ul>' +
      '<pre><code>foo\nbar</code><div class="code-highlight-layer">foo bar</div><select class="code-lang"><option>JavaScript</option></select><span class="code-dots">...</span></pre>' +
      '<blockquote>引用<br>下一行</blockquote><table><tbody><tr><td>甲</td><td>乙</td></tr></tbody></table>',
  );
  const result = await page.evaluate(() => {
    editorReadOnly = true;
    updateEditorEditability();
    const original = doc.innerHTML;
    const range = new Range();
    range.selectNodeContents(doc);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const clipboardData = new DataTransfer();
    doc.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
    doc.dispatchEvent(
      new ClipboardEvent('cut', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }),
    );
    return {
      html: clipboardData.getData('text/html'),
      text: clipboardData.getData('text/plain'),
      intact: original === doc.innerHTML,
    };
  });
  expect(result.intact).toBe(true);
  expect(result.html).toContain('<h6>记录</h6><ul><li>检查</li></ul><pre><code>foo\nbar</code></pre>');
  expect(result.text).toBe('###### 记录\n- 检查\nfoo\nbar\n> 引用\n> 下一行\n甲\t乙');
});

test('copying a few words inside the editor keeps inline formatting without splitting a sentence', async ({ page }) => {
  await setWriting(page, '<h2>标题<strong>摘录</strong></h2><ul><li>这是<em>重点</em></li></ul><p>原文</p>');
  for (const selector of ['strong', 'em']) {
    await page.evaluate((tag) => {
      const text = doc.querySelector(tag).firstChild;
      getSelection().setBaseAndExtent(text, 0, text, text.length);
    }, selector);
    await page.keyboard.press('ControlOrMeta+c');
    await page.evaluate(() => getSelection().collapse(doc.querySelector('p').lastChild, 1));
    await page.keyboard.press('ControlOrMeta+v');
  }
  await expect(page.locator('#doc > p')).toHaveText('原摘录文重点');
  await expect(page.locator('#doc > p strong, #doc > p b')).toHaveText('摘录');
  await expect(page.locator('#doc > p em, #doc > p i')).toHaveText('重点');
});

test('export normalizes legacy sibling lists and preserves blank lines', async ({ page }) => {
  await setWriting(page, '<ul><li>上级</li><ol><li>备注</li></ol><li>末项</li></ul><p><br></p><p>下文</p>');
  const result = await page.evaluate(() => {
    const range = new Range();
    range.selectNodeContents(doc);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const clipboardData = new DataTransfer();
    doc.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
    return [clipboardData.getData('text/html'), clipboardData.getData('text/plain')];
  });
  expect(result[0]).toContain('<ul><li>上级<ol><li>备注</li></ol></li><li>末项</li></ul>');
  expect(result[1]).toBe('- 上级\n  1. 备注\n- 末项\n\n下文');
});
