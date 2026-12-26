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
