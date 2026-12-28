const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');

test.beforeEach(async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => window.unlockEditor());
  await page.locator('[data-action="open-mermaid"]').click();
  await expect(page.locator('#mmSave')).toBeEnabled();
});

test('styles flowchart nodes and reopens the saved Mermaid scene', async ({ page }) => {
  const frame = page.frameLocator('#mmPreview');
  const node = frame.locator('g.node[id*="flowchart-A-"]');
  await page.selectOption('#mmPreset', '28');
  await expect(node.locator('text')).toHaveCSS('font-size', '28px');
  await node.click({ button: 'right' });
  await page.locator('#mmNode [data-property="fill"]').fill('#aabbcc');
  await expect(node.locator('.label-container')).toHaveCSS('fill', 'rgb(170, 187, 204)');
  await page.selectOption('#mmNode select', '32px');
  await expect(node.locator('text')).toHaveCSS('font-size', '32px');
  const blue = page.getByRole('button', { name: '蓝色', exact: true });
  await blue.click();
  await expect(blue).toHaveAttribute('aria-pressed', 'true');
  await expect(node.locator('.label-container')).toHaveCSS('fill', 'rgb(219, 234, 254)');
  const source = await page.inputValue('#mmSource');
  expect(source).toContain('style A font-size:32px,fill:#dbeafe,stroke:#4285df,color:#1e4080');
  await page.click('#mmSave');
  const img = page.locator('#doc img[data-canvas-id]');
  await expect(img).toHaveAttribute('src', /^data:image\/png/);
  const id = await img.getAttribute('data-canvas-id');
  await page.evaluate(() => {
    const { blocks, assets } = snapshotToBlocksAndAssets(doc.innerHTML, Date.now());
    doc.innerHTML = blocks.map((block) => blockToHTML(block, assets)).join('');
  });
  await img.dblclick();
  await expect(page.locator('#mmSource')).toHaveValue(source);
  await expect(page.locator('#mmPreset')).toHaveValue('28');
  await node.click();
  await page.click('#mmReset');
  await page.click('#mmSave');
  await expect(page.locator('#mermaidEditor')).toBeHidden();
  await expect(img).toHaveAttribute('data-canvas-id', id);
  expect(await img.evaluate((el) => decodeCanvasScene(el.dataset.canvasScene).source)).not.toContain('style A');
});

test('rejects invalid source, exports a sequence diagram and cancels without insertion', async ({ page }) => {
  await page.fill('#mmSource', 'flowchart LR\n A[');
  await expect(page.locator('#mmStatus')).toHaveClass('error');
  await expect(page.locator('#mmSave')).toBeDisabled();
  await page.fill('#mmSource', 'sequenceDiagram\n  Alice->>Bob: Hello');
  await expect(page.locator('#mmSave')).toBeEnabled();
  for (const ext of ['Svg', 'Png']) {
    const download = page.waitForEvent('download');
    await page.click('#mm' + ext);
    const bytes = await fs.readFile(await (await download).path());
    if (ext === 'Svg') expect(bytes.toString()).toContain('Hello');
    else expect(Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20))).toBe(3840);
  }
  await page.click('#mmClose');
  await expect(page.locator('#doc img[data-canvas-id]')).toHaveCount(0);
});

const drawing = '<svg viewBox="0 0 160 80"><circle cx="80" cy="40" r="25" fill="#ea5840"/></svg>';
const format = (page, name) => page.locator('#mmFormats').getByRole('button', { name, exact: true });

test('one toolbar entry switches formats, keeps drafts and saves the current format only', async ({ page }) => {
  await expect(page.locator('#fbar [data-action="open-mermaid"]')).toHaveCount(1);
  await page.fill('#mmSource', 'flowchart LR\n A-->B');
  await page.selectOption('#mmPreset', '28');
  await format(page, 'SVG').click();
  await expect(page.locator('#mmPreset')).toBeHidden();
  await expect(page.locator('#mmImport')).toBeVisible();
  await page.fill('#mmSource', drawing);
  await expect(page.locator('#mmSave')).toBeDisabled();
  await expect(page.locator('#mmStatus')).toContainText('160 × 80');
  await expect(page.frameLocator('#mmPreview').locator('main img')).toBeVisible();
  await format(page, 'Mermaid').click();
  await expect(page.locator('#mmSource')).toHaveValue('flowchart LR\n A-->B');
  await expect(page.locator('#mmPreset')).toHaveValue('28');
  await expect(page.locator('#mmImport')).toBeHidden();
  await format(page, 'SVG').click();
  await expect(page.locator('#mmSource')).toHaveValue(drawing);
  await page.click('#mmSave');
  const img = page.locator('#doc img[data-canvas-id]');
  await expect(img).toHaveAttribute('alt', 'SVG 图形');
  await expect(img).toHaveAttribute('src', /^data:image\/png/);
  const id = await img.getAttribute('data-canvas-id');
  await page.evaluate(() => {
    const { blocks, assets } = snapshotToBlocksAndAssets(doc.innerHTML, Date.now());
    doc.innerHTML = blocks.map((block) => blockToHTML(block, assets)).join('');
  });
  await img.dblclick();
  await expect(format(page, 'SVG')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mmSource')).toHaveValue(drawing);
  await expect(page.locator('#mmSave')).toHaveText('保存修改');
  await page.fill('#mmSource', drawing.replace('#ea5840', '#111111'));
  await page.click('#mmSave');
  await expect(page.locator('#mermaidEditor')).toBeHidden();
  await expect(img).toHaveAttribute('data-canvas-id', id);
  expect(await img.evaluate((el) => decodeCanvasScene(el.dataset.canvasScene))).toEqual({
    type: 'svg',
    source: drawing.replace('#ea5840', '#111111'),
  });
  await img.dblclick();
  await format(page, 'Mermaid').click();
  await page.click('#mmSave');
  await expect(page.locator('#mermaidEditor')).toBeHidden();
  await expect(img).toHaveAttribute('data-canvas-id', id);
  await expect(img).toHaveAttribute('alt', 'Mermaid 图表');
});

test('imports a local SVG and exports a vector drawing and a transparent PNG', async ({ page }) => {
  await format(page, 'SVG').click();
  const content =
    '<svg xmlns="http://www.w3.org/2000/svg" width="144px" height="72"><defs><linearGradient id="sky"><stop stop-color="#123456"/></linearGradient></defs><rect x="30" y="20" width="84" height="32" fill="url(#sky)"/></svg>';
  const chooser = page.waitForEvent('filechooser');
  await page.click('#mmImport');
  await (await chooser).setFiles({ name: 'test.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(content) });
  await expect(page.locator('#mmStatus')).toContainText('144 × 72');
  await expect(page.locator('#mmSource')).toHaveValue(content);
  const svg = page.waitForEvent('download');
  await page.click('#mmSvg');
  expect(await fs.readFile(await (await svg).path(), 'utf8')).toContain('url(#sky)');
  const png = page.waitForEvent('download');
  await page.click('#mmPng');
  const bytes = await fs.readFile(await (await png).path());
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([3840, 1920]);
  await page.click('#mmSave');
  const pixels = await page.locator('#doc img[data-canvas-id]').evaluate(async (img) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [ctx.getImageData(0, 0, 1, 1).data[3], ...ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
  });
  expect(pixels).toEqual([0, 18, 52, 86, 255]);
});

test('invalid or active SVG cannot be inserted or exported and a correction recovers the preview', async ({ page }) => {
  await format(page, 'SVG').click();
  for (const source of [
    '<svg><g></svg>',
    '<html/>',
    '<svg viewBox="0 0 0 12"/>',
    '<svg onload="void 0"/>',
    '<svg><script/></svg>',
    '<svg><foreignObject/></svg>',
    '<svg><use href="https://example.invalid/file.svg#id"/></svg>',
    '<svg><style>@import "bad.css";</style></svg>',
  ]) {
    await page.fill('#mmSource', source);
    await expect(page.locator('#mmStatus')).toHaveClass('error');
    for (const id of ['Save', 'Svg', 'Png']) await expect(page.locator('#mm' + id)).toBeDisabled();
    await expect(page.frameLocator('#mmPreview').locator('main > *')).toHaveCount(0);
  }
  await page.fill('#mmSource', drawing);
  await expect(page.locator('#mmSave')).toBeEnabled();
  await page.click('#mmClose');
  await expect(page.locator('#doc img[data-canvas-id]')).toHaveCount(0);
});

test('narrow and unfolded layouts keep the selector, source and preview accessible', async ({ page }) => {
  await page.evaluate(() => document.body.classList.add('android-app'));
  await format(page, 'SVG').click();
  await expect(page.locator('#mmSave')).toBeEnabled();
  for (const width of [390, 760, 860]) {
    await page.setViewportSize({ width, height: 780 });
    const metrics = await page.locator('#mermaidEditor').evaluate((dialog) => {
      const box = (id) => dialog.querySelector(id).getBoundingClientRect();
      return [
        dialog.scrollWidth <= dialog.clientWidth + 1,
        box('#mmSource').height > 100,
        box('#mmPreview').height > 100,
        box('#mmSave').right <= dialog.getBoundingClientRect().right,
        box('#mmFormats').right <= dialog.getBoundingClientRect().right,
      ];
    });
    expect(metrics).toEqual([true, true, true, true, true]);
  }
});

for (const [type, name, label] of [
  ['markmap', 'Markmap', '质检系统交付'],
  ['d2', 'D2', '缺陷识别服务'],
  ['vega-lite', 'Vega-Lite', '质检系统交付工期对比'],
]) {
  test(name + ' renders offline, exports and reopens the original source', async ({ page }) => {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
    await format(page, name).click();
    await expect(page.locator('#mmSave')).toBeEnabled({ timeout: 10000 });
    const source = await page.inputValue('#mmSource');
    expect(source).toContain(label);
    const svg = page.waitForEvent('download');
    await page.click('#mmSvg');
    const output = await fs.readFile(await (await svg).path(), 'utf8');
    expect(output).toContain(label);
    expect(output).not.toMatch(/<script|<foreignObject/i);
    const png = page.waitForEvent('download');
    await page.click('#mmPng');
    const bytes = await fs.readFile(await (await png).path());
    expect(Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20))).toBe(3840);
    await page.click('#mmSave');
    const img = page.locator('#doc img[data-canvas-id]');
    await expect(img).toHaveAttribute('src', /^data:image\/png/);
    await page.evaluate(() => {
      const { blocks, assets } = snapshotToBlocksAndAssets(doc.innerHTML, Date.now());
      doc.innerHTML = blocks.map((block) => blockToHTML(block, assets)).join('');
    });
    await img.dblclick();
    await expect(format(page, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#mmSource')).toHaveValue(source);
    await page.fill('#mmSource', source.replaceAll(label, '测试项目'));
    await format(page, 'Mermaid').click();
    await format(page, name).click();
    await page.click('#mmSave');
    await expect(page.locator('#mermaidEditor')).toBeHidden();
    expect(await img.evaluate((el) => decodeCanvasScene(el.dataset.canvasScene))).toMatchObject({
      type,
      source: source.replaceAll(label, '测试项目'),
    });
  });
}

test('Markdown outlines have collapsible branches and are rendered as plain text', async ({ page }) => {
  await format(page, 'Markmap').click();
  const frame = page.frameLocator('#mmPreview');
  const branch = frame.getByRole('button', { name: '销售' });
  const item = frame.getByText('确认产线范围');
  await expect(item).toBeVisible();
  await branch.locator('circle').click();
  await expect(item).toHaveCount(0);
  await expect(frame.getByText('验证漏检率')).toBeVisible();
  await branch.press('Enter');
  await expect(item).toBeVisible();
  await page.locator('#mmFile').setInputFiles({
    name: 'test.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# 项目\n- **交付**\n- <script>alert(1)</script>'),
  });
  await expect(frame.getByText('交付', { exact: true })).toBeVisible();
  await expect(frame.locator('main script')).toHaveCount(0);
});

test('invalid D2 and external Vega-Lite data cannot be saved and corrected drafts recover', async ({ page }) => {
  for (const [name, input] of [
    ['D2', '项目: {'],
    ['Vega-Lite', '{"mark":"bar","data":{"url":"https://invalid.example/data.json"}}'],
  ]) {
    await format(page, name).click();
    const source = await page.inputValue('#mmSource');
    await page.fill('#mmSource', input);
    await expect(page.locator('#mmStatus')).toHaveClass('error');
    await expect(page.locator('#mmSave')).toBeDisabled();
    await expect(page.locator('#mmSvg')).toBeDisabled();
    await page.fill('#mmSource', source);
    await expect(page.locator('#mmSave')).toBeEnabled();
  }
});

test('D2 runs under the additional desktop and WebView preview policy', async ({ page }) => {
  await page.click('#mmClose');
  // Serve the entire sandbox from intercepted app assets. Mixing intercepted
  // HTML with direct loopback scripts triggers Chromium local network checks.
  await page.route('**/src/canvas/mermaid/**', async (route) => {
    if (!route.request().url().endsWith('/preview.html')) {
      return route.fulfill({ response: await route.fetch() });
    }
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'content-security-policy':
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'",
      },
    });
  });
  await page.click('[data-action="open-mermaid"]');
  await format(page, 'D2').click();
  await expect(page.locator('#mmSave')).toBeEnabled({ timeout: 10000 });
  await expect(page.locator('#mmStatus')).toContainText('D2 架构图');
  await expect(page.frameLocator('#mmPreview').locator('main img')).toBeVisible();
});

const tracks = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
<style>@keyframes slide {from {transform:translateX(0px)}to {transform:translateX(80px)}}.css {animation:slide 4s linear infinite}</style>
<rect class="css" y="50" width="20" height="20" fill="blue"/>
<rect width="20" height="20" fill="red"><animateTransform attributeName="transform" type="translate" from="0 0" to="80 0" dur="4s" repeatCount="indefinite"/></rect>
</svg>`;

test('SVG seeks both clocks, exports the chosen frame and preserves replay after a storage round trip', async ({
  page,
}) => {
  await format(page, 'SVG').click();
  await page.fill('#mmSource', tracks);
  const seek = page.locator('#mmSeek');
  await expect(seek).toHaveAttribute('max', '4');
  await expect(page.locator('#mmPlay')).toHaveAttribute('aria-label', '暂停');
  await page.click('#mmPlay');
  await expect(page.locator('#mmPlay')).toHaveAttribute('aria-label', '播放');
  await seek.fill('2');
  await expect(page.locator('#mmTime')).toHaveText('0:02.0');
  const frame = page.frameLocator('#mmPreview');
  const positions = () =>
    frame.locator('main rect').evaluateAll((rects) => rects.map((r) => Math.round(r.getCTM().e / r.getCTM().a)));
  await expect.poll(positions).toEqual([40, 40]);
  const vector = page.waitForEvent('download');
  await page.click('#mmSvg');
  const text = await fs.readFile(await (await vector).path(), 'utf8');
  expect(text).toContain('animateTransform');
  expect(text).toContain('@keyframes slide');
  const png = page.waitForEvent('download');
  await page.click('#mmPng');
  const bytes = await fs.readFile(await (await png).path());
  expect(bytes.readUInt32BE(16)).toBe(3840);
  const colors = async (src) =>
    page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 100;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, 100, 100);
      return [10, 60].map((y) => [...ctx.getImageData(50, y, 1, 1).data]);
    }, src);
  const expected = [
    [255, 0, 0, 255],
    [0, 0, 255, 255],
  ];
  expect(await colors('data:image/png;base64,' + bytes.toString('base64'))).toEqual(expected);
  await page.click('#mmSave');
  const img = page.locator('#doc img[data-canvas-id]');
  await expect(img).toHaveAttribute('alt', 'SVG 动画');
  await page.evaluate(() => {
    const { blocks, assets } = snapshotToBlocksAndAssets(doc.innerHTML, Date.now());
    doc.innerHTML = blocks.map((block) => blockToHTML(block, assets)).join('');
  });
  expect(await colors(await img.getAttribute('src'))).toEqual(expected);
  await img.click();
  await expect(page.locator('#mmPlayer')).toBeVisible();
  await expect(page.locator('#mmSource')).toBeHidden();
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(0);
  await page.click('#mmEdit');
  await expect(page.locator('#mmSource')).toBeVisible();
  await page.click('#mmClose');
  await img.dblclick();
  await expect(page.locator('#mmSource')).toBeVisible();
  await expect(page.locator('#mmSource')).toHaveValue(tracks);
  await expect(page.locator('#mmSave')).toBeEnabled();
});

test('SVG preview switches between static and animated examples, handles motion paths and stops at the end', async ({
  page,
}) => {
  await format(page, 'SVG').click();
  const player = page.locator('#mmPlayer');
  await expect(player).toBeVisible();
  await expect(page.locator('#mmSeek')).toHaveAttribute('max', '8');
  await page.click('#mmExample');
  await expect(player).toBeHidden();
  await expect(page.locator('#mmSave')).toBeEnabled();
  await page.click('#mmExample');
  await expect(player).toBeVisible();
  await page.fill(
    '#mmSource',
    '<svg viewBox="0 0 100 100"><path id="road" d="M10 50H90"/><circle r="5"><animateMotion dur="1s" fill="freeze"><mpath href="#road"/></animateMotion></circle></svg>',
  );
  await expect(page.locator('#mmSeek')).toHaveAttribute('max', '1');
  await expect(page.locator('#mmLoop')).toHaveAttribute('aria-pressed', 'false');
  await page.selectOption('#mmRate', '2');
  await expect(page.locator('#mmSeek')).toHaveValue('1');
  const circle = page.frameLocator('#mmPreview').locator('main circle');
  await expect.poll(() => circle.evaluate((c) => Math.round(c.getCTM().e / c.getCTM().a))).toBe(90);
  await page.click('#mmLoop');
  await expect(page.locator('#mmLoop')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#mmRestart');
  await expect(page.locator('#mmPlay')).toHaveAttribute('aria-label', '暂停');
  await format(page, 'Mermaid').click();
  await expect(player).toBeHidden();
  await expect(page.locator('#mmSave')).toBeEnabled();
});

test('SVG refuses active attributes and remote styles while allowing CSS and SMIL playback', async ({ page }) => {
  await format(page, 'SVG').click();
  for (const item of [
    '<animate attributeName="href" to="https://example.invalid" dur="1s"/>',
    '<animate attributeName="fill" to="url(https://example.invalid)" dur="1s"/>',
    '<animateTransform attributeName="transform" type="rotate" onbegin="alert(1)" dur="1s"/>',
    '<style>@keyframes a{to{opacity:1}} @import "bad.css";</style>',
    '<animate attributeName="opacity" dur="0s"/>',
  ]) {
    await page.fill('#mmSource', '<svg><g>' + item + '</g></svg>');
    await expect(page.locator('#mmStatus')).toHaveClass('error');
    await expect(page.locator('#mmSave')).toBeDisabled();
    await expect(page.locator('#mmPlayer')).toBeHidden();
  }
  await page.fill('#mmSource', tracks);
  await expect(page.locator('#mmSave')).toBeEnabled();
});

test('animated images play directly in the journal without touching its contents or the PNG sync resource', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await format(page, 'SVG').click();
  await expect(page.locator('#mmPlayer')).toBeVisible();
  await page.click('#mmSave');
  const img = page.locator('#doc img[data-canvas-id]');
  const active = () => img.evaluate((el) => getComputedStyle(el).content.startsWith('url("data:image/svg+xml'));
  await expect.poll(active).toBe(true);
  await expect(img).toHaveAttribute('src', /^data:image\/png/);
  await page.evaluate(() => {
    window.motionMutations = 0;
    new MutationObserver((changes) => {
      window.motionMutations += changes.length;
    }).observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  // Playwright otherwise changes the editor caret style twice per screenshot.
  const first = await img.screenshot({ caret: 'initial' });
  await expect.poll(async () => first.equals(await img.screenshot({ caret: 'initial' }))).toBe(false);
  expect(await page.evaluate(() => window.motionMutations)).toBe(0);
  const saved = await page.evaluate(() => {
    const { blocks, assets } = snapshotToBlocksAndAssets(doc.innerHTML, Date.now());
    const asset = Object.values(assets).find((a) => a.scene?.animated);
    doc.innerHTML = blocks.map((block) => blockToHTML(block, assets)).join('');
    return [
      asset.mime,
      asset.scene.animated,
      asset.scene.source.includes('animateTransform'),
      JSON.stringify(blocks).includes('data:image/svg'),
    ];
  });
  expect(saved).toEqual(['image/png', true, true, false]);
  await expect.poll(active).toBe(true);
  await page.emulateMedia({ media: 'print' });
  await expect.poll(active).toBe(false);
  await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
  await expect.poll(active).toBe(false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(active).toBe(true);
  await img.dblclick();
  await expect(page.locator('#mmSource')).toBeVisible();
  await page.fill('#mmSource', drawing);
  await page.click('#mmSave');
  await expect(img).toHaveAttribute('alt', 'SVG 图形');
  await expect.poll(active).toBe(false);
});
