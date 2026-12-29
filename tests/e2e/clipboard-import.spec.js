const { test, expect } = require('@playwright/test');

async function editor(page, markup = '<p><br></p>') {
  await page.goto('/index.html');
  await page.evaluate((html) => {
    unlockEditor();
    doc.innerHTML = html;
    resetUndoHistory();
    doc.focus();
    getSelection().collapse(doc.firstChild, 0);
  }, markup);
  return page.locator('#doc');
}

async function paste(page, html, text = '', beforeInput = false) {
  await page.evaluate(
    ({ html, text, beforeInput }) => {
      const data = new DataTransfer();
      if (html) data.setData('text/html', html);
      if (text) data.setData('text/plain', text);
      const options = { bubbles: true, cancelable: true };
      doc.dispatchEvent(
        beforeInput
          ? new InputEvent('beforeinput', { ...options, inputType: 'insertFromPaste', dataTransfer: data })
          : new ClipboardEvent('paste', { ...options, clipboardData: data }),
      );
    },
    { html, text, beforeInput },
  );
}

async function copyOutside(page, markup, partial = false) {
  await page.evaluate(
    ({ markup, partial }) => {
      const outside = document.createElement('div');
      outside.contentEditable = 'true';
      outside.innerHTML = markup;
      document.body.append(outside);
      outside.focus();
      const range = new Range();
      if (partial) {
        const items = outside.querySelectorAll('li');
        range.setStart(items[1].firstChild, 1);
        range.setEnd(items[2].firstChild, 2);
      } else range.selectNodeContents(outside);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    },
    { markup, partial },
  );
  await page.keyboard.press('ControlOrMeta+c');
}

test('real external copy preserves mixed blocks, formatting and editable cells through undo and reload', async ({
  page,
}) => {
  const doc = await editor(page);
  await copyOutside(
    page,
    '<h1>标题</h1><h3>记录</h3><p>有<strong>重点</strong>和<a href="https://example.org/">链接</a></p>' +
      '<ol start="5"><li>出发<ul><li>早班</li><li>晚班</li></ul></li><li>到达</li></ol>' +
      '<table><tr><th>项目</th><th>值</th></tr><tr><td>甲</td><td><em>乙</em></td></tr></table><h4>结论</h4>',
  );
  await doc.evaluate((el) => {
    el.focus();
    getSelection().collapse(el.firstChild, 0);
  });
  await page.keyboard.press('ControlOrMeta+v');
  const check = async () => {
    expect(await doc.evaluate((el) => Array.from(el.children, (n) => n.nodeName))).toEqual([
      'H1',
      'H3',
      'P',
      'OL',
      'TABLE',
      'H4',
    ]);
    await expect(doc.locator('strong')).toHaveText('重点');
    await expect(doc.locator('a')).toHaveAttribute('href', 'https://example.org/');
    await expect(doc.locator('ol')).toHaveAttribute('start', '5');
    await expect(doc.locator('ol > li > ul > li')).toHaveText(['早班', '晚班']);
    await expect(doc.locator('thead th')).toHaveText(['项目', '值']);
    await expect(doc.locator('td em')).toHaveText('乙');
    await expect(doc.locator('h3 [data-written-on]')).toHaveText('记录');
  };
  await check();
  await page.evaluate(() => doUndo());
  await expect(doc.locator('table,h1,ol')).toHaveCount(0);
  await page.evaluate(() => doRedo());
  await check();
  await page.evaluate(() => {
    loadDiaryDocument(editorSnapshotHTML());
    renderAllContent();
  });
  await check();
});

test('a partial unordered list joins existing siblings and keeps the caret during Tab and Shift+Tab', async ({
  page,
}) => {
  const doc = await editor(page, '<ul><li>原有</li><li><br></li><li>后文</li></ul>');
  await copyOutside(page, '<ul><li>前文</li><li>甲一项</li><li>二项乙</li><li>末项</li></ul>', true);
  await doc.evaluate((el) => {
    el.focus();
    getSelection().collapse(el.querySelectorAll('li')[1], 0);
  });
  await page.keyboard.press('ControlOrMeta+v');
  const rows = doc.locator(':scope > ul > li');
  await expect(rows).toHaveText(['原有', '一项', '二项', '后文']);
  const caret = () => page.evaluate(() => [getSelection().anchorNode.textContent, getSelection().anchorOffset]);
  expect(await caret()).toEqual(['二项', 2]);
  await page.keyboard.press('Tab');
  await expect(doc.locator('li > ul > li')).toHaveText('二项');
  expect(await caret()).toEqual(['二项', 2]);
  await page.keyboard.insertText('补');
  await page.keyboard.press('Shift+Tab');
  await expect(rows).toHaveText(['原有', '一项', '二项补', '后文']);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(doc.locator('li > ul > li')).toHaveText('二项补');
  await expect(doc.locator('ul > :not(li)')).toHaveCount(0);
});

test('pastes orphan items into a nested list and moves the selected rows as one group', async ({ page }) => {
  const doc = await editor(page, '<ul><li>主项<ul><li>子项</li></ul></li><li>结尾</li></ul>');
  await doc.evaluate((el) => getSelection().collapse(el.querySelector('li li').firstChild, 2));
  await paste(page, '<li><p>甲</p></li>\n<li>乙</li>');
  const inner = doc.locator('ul > li > ul').first();
  await expect(inner.locator(':scope > li')).toHaveText(['子项', '甲', '乙']);
  await inner.evaluate((list) => getSelection().setBaseAndExtent(list, 3, list, 1));
  await page.keyboard.press('Tab');
  await expect(inner.locator(':scope > li > ul > li')).toHaveText(['甲', '乙']);
  await page.keyboard.press('Shift+Tab');
  await expect(inner.locator(':scope > li')).toHaveText(['子项', '甲', '乙']);
  await inner.evaluate((list) => getSelection().collapse(list, 2));
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('字');
  await expect(inner.locator('li > ul > li')).toHaveText('甲字');
});

test('imports Office lists, removes active content and keeps table spans', async ({ page }) => {
  const doc = await editor(page);
  await paste(
    page,
    '<div><p class="MsoHeading2">标题</p>' +
      '<p class="MsoListParagraph" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">3. </span>计划</p>' +
      '<p class="MsoListParagraph" style="mso-list:l0 level2 lfo1"><span style="mso-list:Ignore">· </span>备注</p>' +
      '<p class="MsoListParagraph" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">4. </span>完成</p>' +
      '<table><tr><th colspan="2">表头</th></tr><tr><td rowspan="2">列</td><td>1</td></tr><tr><td>2</td></tr></table>' +
      '<p data-task-id="foreign" onclick="bad()"><a href="javascript:bad()">文本</a><script>bad()</script><img src="https://example.org/image" onerror="bad()"></p></div>',
  );
  await expect(doc.locator('h2')).toHaveText('标题');
  await expect(doc.locator('ol')).toHaveAttribute('start', '3');
  await expect(doc.locator('ol > li')).toHaveText(['计划备注', '完成']);
  await expect(doc.locator('ol ul > li')).toHaveText('备注');
  await expect(doc.locator('th')).toHaveAttribute('colspan', '2');
  await expect(doc.locator('td').first()).toHaveAttribute('rowspan', '2');
  await expect(doc.locator('script,img,[onclick],[onerror],a[href],[data-task-id]')).toHaveCount(0);
});

test('plain-only mobile beforeinput recognizes markdown headings, mixed lists and tables', async ({ page }) => {
  const doc = await editor(page);
  await paste(
    page,
    '',
    '## 安排\n\n6. 甲\n   - 条目\n7. 乙\n\n|项目|值|\n|---|---:|\n|原料|2|\n\n• 结束\n• 清点',
    true,
  );
  await expect(doc.locator('h2')).toHaveText('安排');
  await expect(doc.locator('ol')).toHaveAttribute('start', '6');
  await expect(doc.locator('ol ul li')).toHaveText('条目');
  await expect(doc.locator('thead th')).toHaveText(['项目', '值']);
  await expect(doc.locator('tbody td')).toHaveText(['原料', '2']);
  await expect(doc.locator(':scope > ul > li')).toHaveText(['结束', '清点']);
  await page.keyboard.press('Tab');
  await expect(doc.locator(':scope > ul > li > ul > li')).toHaveText('清点');
});

test('fragmented bullet lists stay together and keep existing child notes on their parent', async ({ page }) => {
  const doc = await editor(page, '<ul><li>父项<ul><li>原备注</li></ul></li><li>后文</li></ul>');
  await doc.evaluate((el) => getSelection().collapse(el.querySelector('li').firstChild, 2));
  await paste(page, '<ul><li>新一</li></ul> <ul><li>新二</li></ul><br class="Apple-interchange-newline">');
  await expect(doc.locator(':scope > ul > li')).toHaveText(['父项原备注', '新一', '新二', '后文']);
  await expect(doc.locator('li:first-child > ul > li')).toHaveText('原备注');
  await page.keyboard.press('Tab');
  await expect(doc.locator(':scope > ul > li:nth-child(2) > ul > li')).toHaveText('新二');
  await page.keyboard.press('Shift+Tab');
  await paste(page, '<ol start="8"><li>新编号</li></ol>');
  await expect(doc.locator(':scope > ul:last-child > li')).toHaveText(['后文']);
  await expect(doc.locator(':scope > ol')).toHaveAttribute('start', '8');
});

test('a partial internal list can be pasted before a paragraph then indented without moving into the paragraph', async ({
  page,
}) => {
  const doc = await editor(page, '<ul><li>原有</li><li>第二</li><li>第三</li><li>末尾</li></ul><p>后文</p>');
  await doc.evaluate((el) => {
    const rows = el.querySelectorAll('li');
    getSelection().setBaseAndExtent(rows[1].firstChild, 0, rows[2].firstChild, 2);
  });
  await page.keyboard.press('ControlOrMeta+c');
  await doc.evaluate((el) => getSelection().collapse(el.querySelector('p').firstChild, 0));
  await page.keyboard.press('ControlOrMeta+v');
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('字');
  await expect(doc.locator(':scope > ul > li')).toHaveText(['原有', '第二', '第三', '末尾', '第二第三字']);
  await expect(doc.locator('ul ul li')).toHaveText('第三字');
  await expect(doc.locator('p')).toHaveText('后文');
});

test('tab-separated spreadsheet text stays editable and treats cell contents as text', async ({ page }) => {
  const doc = await editor(page);
  await paste(page, '', '甲\t乙\r\n<示例>\t2\r\n');
  await expect(doc.locator('td')).toHaveText(['甲', '乙', '<示例>', '2']);
  await doc.locator('td').last().click();
  await page.keyboard.insertText('3');
  await expect(doc.locator('td').last()).toContainText('3');
});
