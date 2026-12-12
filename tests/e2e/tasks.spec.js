const { test, expect } = require('@playwright/test');
const { useDesktopMenuFixture } = require('./editor-menu-fixture.cjs');

async function openEditor(page, html = '') {
  await page.goto('/index.html');
  await page.locator('#doc').evaluate((editor, content) => {
    window.unlockEditor();
    editor.innerHTML = content;
    window.resetUndoHistory();
  }, html);
}

async function openTasks(page) {
  await page.locator('#profileTrigger').click();
  await page.locator('#taskTrigger').click();
}

function taskWorkspace(page) {
  return page.getByRole('dialog', { name: '任务工作台' });
}

function taskCard(panel, title) {
  return panel.locator('.task-card').filter({ hasText: title });
}

function taskView(panel, name) {
  return panel.getByRole('navigation', { name: '任务视图' }).getByRole('button', { name });
}

test('converts only first-level unordered items and saves nested remarks and checklist state', async ({ page }) => {
  await useDesktopMenuFixture(page);
  await openEditor(page, '<ul><li>准备论纲<ul><li>留在原文的细节<ul><li>第三层备注</li></ul></li></ul></li><li>整理参考文献</li><li>保留普通列表项</li></ul><p>保留段落</p><ol><li>保持编号</li></ol>');
  await page.evaluate(() => { window.editorMenuChoice = options => options.task ? 'task' : null; });
  const editor = page.locator('#doc');
  const items = editor.locator(':scope > ul > li');
  const convert = page.getByRole('button', { name: '转为任务', exact: true });
  for (const nonTask of ['保留段落', '保持编号', '第三层备注']) {
    await editor.getByText(nonTask, { exact: true }).click({ position: { x: 10, y: 8 }, button: 'right' });
    expect(await page.evaluate(() => window.editorMenuOptions.task)).toBe('');
    await editor.getByText(nonTask, { exact: true }).click({ position: { x: 10, y: 8 } });
    await convert.click();
    await expect(editor.locator('[data-task-id]')).toHaveCount(0);
  }

  await editor.evaluate(el => {
    const [first, second] = el.firstElementChild.children;
    getSelection().setBaseAndExtent(first.firstChild, 0, second.firstChild, second.firstChild.length);
  });
  await items.nth(1).click({ button: 'right', position: { x: 16, y: 8 } });
  expect(await page.evaluate(() => window.editorMenuOptions)).toMatchObject({ selected: true, task: 'capture' });
  await expect(editor.locator('[data-task-id]')).toHaveCount(2);
  await expect(items.first()).toHaveCSS('list-style-type', 'none');
  await expect(items.last()).toHaveCSS('list-style-type', 'disc');
  await expect(items.first().locator('ul > li').last()).toHaveText('第三层备注');

  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(editor.locator('[data-task-id]')).toHaveCount(0);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(editor.locator('[data-task-id]')).toHaveCount(2);

  await openTasks(page);
  const workspace = taskWorkspace(page);
  await taskView(workspace, '收集箱').click();
  await expect(workspace.locator('.task-card-title')).toHaveText(['准备论纲', '整理参考文献']);
  await taskCard(workspace, '准备论纲').click();
  const inspector = workspace.getByRole('complementary', { name: '任务详情' });
  await expect(inspector.getByLabel('任务名称', { exact: true })).toHaveAttribute('readonly', '');
  await expect(inspector.locator('.task-inspector-notes li')).toHaveText(['留在原文的细节', '第三层备注']);
  await inspector.getByLabel('优先级').selectOption('1');
  await inspector.getByLabel('状态').selectOption('doing');
  await inspector.getByRole('button', { name: '保存任务' }).click();
  await inspector.getByRole('button', { name: '定位原文' }).click();
  await expect(workspace).toBeHidden();
  const first = items.first();
  await expect(first.locator('.task-source-meta')).toHaveAttribute('data-label', 'P1 · 进行中');
  await first.getByRole('checkbox', { name: /完成任务/ }).click();
  await expect(first.getByRole('checkbox')).toBeChecked();
  await expect(first.locator('.task-source-title')).toHaveCSS('text-decoration-line', 'line-through');
  await expect(first.locator('ul li').first()).toHaveCSS('text-decoration-line', 'none');

  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await expect(first.getByRole('checkbox')).toBeChecked();
  await expect(first.locator('.task-source-meta')).toHaveAttribute('data-label', 'P1 · 已完成');
  await first.getByRole('checkbox').click();
  await expect(first.getByRole('checkbox')).not.toBeChecked();
  await expect(first.locator('.task-source-meta')).toHaveAttribute('data-label', 'P1 · 进行中');
  expect(await editor.evaluate(() => window.editorSnapshotHTML())).not.toContain('data-task-ui');

  await page.evaluate(() => { window.editorMenuChoice = options => options.task === 'open' ? 'task' : null; });
  await first.locator('.task-source-title').click({ button: 'right' });
  expect(await page.evaluate(() => window.editorMenuOptions.task)).toBe('open');
  await expect(workspace.getByLabel('任务名称', { exact: true })).toHaveValue('准备论纲');
});

test('shares task state across views and persists capacity and allocations through diary.json', async ({ page }) => {
  await openEditor(page);
  const workspace = taskWorkspace(page);
  await openTasks(page);
  await workspace.getByRole('button', { name: '新建任务' }).click();
  await workspace.getByRole('textbox', { name: '任务名称', exact: true }).fill('跑通任务安排');
  await workspace.getByRole('button', { name: '添加', exact: true }).click();
  await taskView(workspace, '优先级').click();
  await expect(workspace.locator('.task-group').filter({ has: page.getByRole('heading', { name: '未评估' }) }))
    .toContainText('跑通任务安排');
  await taskCard(workspace, '跑通任务安排').click();
  const inspector = workspace.getByRole('complementary', { name: '任务详情' });
  await inspector.getByLabel('状态').selectOption('doing');
  await inspector.getByLabel('任务类别').selectOption('asset');
  await inspector.getByLabel('重要性与紧急度').selectOption('q2');
  await inspector.getByLabel('优先级').selectOption('1');
  await inspector.getByLabel('截止日期').fill('2099-02-18');
  await inspector.getByLabel('计划执行日期').fill(await page.evaluate(() => window.todayStr()));
  await inspector.getByLabel('预计总耗时（小时）').fill('12');
  await inspector.getByLabel('当周分配（小时）').fill('6');
  await inspector.getByLabel('下一步行动').fill('先整理已有笔记');
  await inspector.getByRole('button', { name: '保存任务' }).click();
  await expect(workspace.locator('.task-group').filter({ has: page.getByRole('heading', { name: /^重要不紧急/ }) }))
    .toContainText('跑通任务安排');

  await taskView(workspace, '执行看板').click();
  await expect(taskCard(workspace, '跑通任务安排')).toContainText('先整理已有笔记');
  await expect(workspace.getByText('同时进行 1 / 2')).toBeVisible();
  await taskView(workspace, '总览').click();
  await expect(workspace.locator('.task-group').filter({ has: page.getByRole('heading', { name: '当前焦点' }) }))
    .toContainText('跑通任务安排');
  await taskView(workspace, '周计划').click();
  await workspace.getByLabel('周容量（小时）').fill('10');
  await workspace.getByLabel('预留缓冲（%）').fill('30');
  await workspace.getByRole('button', { name: '保存容量' }).click();
  await expect(workspace.locator('.task-budget dd')).toHaveText(['7 小时', '6 小时', '1 小时']);
  await workspace.getByRole('button', { name: '下一周' }).click();
  await expect(inspector.getByLabel('当周分配（小时）')).toHaveValue('');
  await workspace.getByRole('button', { name: '本周', exact: true }).click();
  await expect(inspector.getByLabel('当周分配（小时）')).toHaveValue('6');

  const file = await page.evaluate(() => JSON.stringify(window.snapshotToV2(window.saveLocalDraft(false))));
  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await openTasks(page);
  await taskView(workspace, '周计划').click();
  await expect(workspace.locator('.task-budget dd')).toHaveText(['7 小时', '6 小时', '1 小时']);
  await workspace.getByRole('button', { name: '关闭任务工作台' }).click();

  await page.locator('#importPicker').setInputFiles({
    name: 'diary.json', mimeType: 'application/json', buffer: Buffer.from(file),
  });
  await openTasks(page);
  await taskView(workspace, '周计划').click();
  await expect(taskCard(workspace, '跑通任务安排')).toContainText('本周 6 小时');
  await taskCard(workspace, '跑通任务安排').click();
  await expect(inspector.getByLabel('截止日期')).toHaveValue('2099-02-18');
  await expect(inspector.getByLabel('计划执行日期')).toHaveValue(await page.evaluate(() => window.todayStr()));
  await expect(inspector.getByLabel('预计总耗时（小时）')).toHaveValue('12');
});

test('copies a task as note text and preserves its link when a complete task is cut and pasted', async ({ page }) => {
  await openEditor(page, '<ul><li>移动任务<ul><li>备注保留</li></ul></li><li>普通条目</li></ul><p>粘贴位置</p>');
  const editor = page.locator('#doc');
  await editor.locator(':scope > ul > li').first().click({ position: { x: 10, y: 8 } });
  await page.getByRole('button', { name: '转为任务', exact: true }).click();
  const original = editor.locator('li[data-task-id]');
  const id = await original.getAttribute('data-task-id');

  const result = await editor.evaluate(el => {
    function transfer(type) {
      const task = el.querySelector('li[data-task-id]');
      const range = document.createRange();
      range.selectNodeContents(task);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      const clipboardData = new DataTransfer();
      el.dispatchEvent(new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData }));
      getSelection().collapse(el.querySelector('p').firstChild, 0);
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
      return clipboardData.getData('text/html');
    }
    return { copy: transfer('copy'), cut: transfer('cut') };
  });
  expect(result.copy).not.toContain('data-task-id');
  expect(result.cut).toContain(id);
  expect(result.cut).not.toContain('data-task-ui');
  await expect(original).toHaveCount(1);
  await expect(original).toHaveAttribute('data-task-id', id);
  await expect(original.getByRole('checkbox')).toBeVisible();
  await expect(editor.locator(':scope > ul > li').first()).toHaveText('普通条目');
  await expect(editor.getByText('备注保留', { exact: true })).toHaveCount(2);
});

test('deletes a task without deleting its source, updates the weekly budget and preserves undo across merges', async ({ page }) => {
  await openEditor(page, '<ul><li><strong data-written-on="2026-12-12">删除关联任务</strong><ul><li>笔记中的开展备注</li></ul></li></ul>');
  const editor = page.locator('#doc');
  await editor.locator('strong').click();
  await page.getByRole('button', { name: '转为任务', exact: true }).click();
  await openTasks(page);
  const workspace = taskWorkspace(page);
  const inspector = workspace.getByRole('complementary', { name: '任务详情' });
  await taskView(workspace, '收集箱').click();
  await taskCard(workspace, '删除关联任务').click();
  await inspector.getByLabel('状态').selectOption('ready');
  await inspector.getByLabel('当周分配（小时）').fill('3');
  await inspector.getByRole('button', { name: '保存任务' }).click();
  const initial = await page.evaluate(() => window.editorSnapshotHTML());

  await taskView(workspace, '周计划').click();
  await expect(workspace.locator('.task-budget dd').nth(1)).toHaveText('3 小时');
  await inspector.getByRole('button', { name: '删除任务' }).click();
  const confirmation = inspector.getByRole('group', { name: '确认删除任务' });
  await expect(confirmation).toContainText('笔记原文会保留');
  await expect(confirmation.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(taskCard(workspace, '删除关联任务')).toBeVisible();

  await inspector.getByRole('button', { name: '删除任务' }).click();
  await confirmation.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(workspace.getByRole('status')).toHaveText('已删除任务');
  await expect(inspector).toBeHidden();
  await expect(taskCard(workspace, '删除关联任务')).toHaveCount(0);
  await expect(workspace.locator('.task-budget dd').nth(1)).toHaveText('0 小时');
  await workspace.getByRole('button', { name: '关闭任务工作台' }).click();
  await expect(editor.locator('strong')).toHaveAttribute('data-written-on', '2026-12-12');
  await expect(editor.getByText('笔记中的开展备注', { exact: true })).toBeVisible();
  await expect(editor.locator('li').first()).toHaveCSS('list-style-type', 'disc');
  await expect(editor.locator('[data-task-id], [role="checkbox"]')).toHaveCount(0);
  const deleted = await page.evaluate(() => window.editorSnapshotHTML());

  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(editor.getByRole('checkbox')).toBeVisible();
  const restored = await page.evaluate(() => window.editorSnapshotHTML());
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(editor.getByRole('checkbox')).toHaveCount(0);
  const deletedAgain = await page.evaluate(() => window.editorSnapshotHTML());
  const mergeResults = await page.evaluate(({ initial, deleted, restored, deletedAgain }) => {
    function countAfterMerge(left, right) {
      const merged = mergeDiaryTaskMetadata(initial, { doc: left }, { doc: right });
      const template = document.createElement('template');
      template.innerHTML = merged;
      return [readTaskMetadata(template.content.querySelector('template')).tasks.length,
        template.content.querySelectorAll('[data-task-id]').length];
    }
    return [countAfterMerge(initial, deleted), countAfterMerge(deleted, restored), countAfterMerge(deletedAgain, restored)];
  }, { initial, deleted, restored, deletedAgain });
  expect(mergeResults).toEqual([[0, 0], [1, 1], [0, 0]]);

  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await expect(editor.locator('[data-task-id]')).toHaveCount(0);
  await openTasks(page);
  await taskView(workspace, '周计划').click();
  await expect(taskCard(workspace, '删除关联任务')).toHaveCount(0);
});

test('keeps priority and urgency distinct in both themes', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => changeTasks(() => {
    taskStore.tasks = ['0', '1', '2', '3'].map((priority, index) => ({
      ...createTask('级别 ' + priority), priority, urgency: index % 2 ? 'low' : 'high',
    }));
  }));
  await openTasks(page);
  const workspace = taskWorkspace(page);
  await taskView(workspace, '收集箱').click();
  await expect(workspace.locator('.task-priority-chip')).toHaveText(['P0', 'P1', 'P2', 'P3']);
  await expect(workspace.locator('.task-urgency-chip')).toHaveText(['紧急', '不紧急', '紧急', '不紧急']);
  const colors = () => workspace.evaluate(dialog => ({
    priority: Array.from(dialog.querySelectorAll('.task-priority-chip'), chip => getComputedStyle(chip).color),
    urgency: Array.from(dialog.querySelectorAll('.task-urgency-chip'), chip => getComputedStyle(chip).color),
  }));
  const light = await colors();
  expect(new Set(light.priority).size).toBe(4);
  expect(new Set(light.urgency).size).toBe(2);
  await page.evaluate(() => document.body.classList.add('dark'));
  const dark = await colors();
  expect(new Set(dark.priority).size).toBe(4);
  expect(new Set(dark.urgency).size).toBe(2);
  expect(dark).not.toEqual(light);
});

test('supports toolbar capture, darker theme and a narrow read-only workspace', async ({ page }) => {
  await openEditor(page, '<ul><li>短屏任务</li></ul>');
  await page.locator('#doc li').click({ position: { x: 16, y: 6 } });
  await page.getByRole('button', { name: '转为任务', exact: true }).click();
  await expect(page.locator('#doc li')).toHaveAttribute('data-task-id', /^task_/);
  await page.locator('#profileTrigger').click();
  await page.locator('#darkBtn').click();
  await page.locator('#profileTrigger').click();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.setViewportSize({ width: 390, height: 740 });
  await page.evaluate(() => {
    editorReadOnly = true;
    window.updateEditorEditability();
    document.dispatchEvent(new Event('gravilog:tasks'));
  });
  await expect(page.locator('#doc').getByRole('checkbox')).toBeDisabled();
  await openTasks(page);
  const workspace = taskWorkspace(page);
  await expect(workspace.getByRole('button', { name: '新建任务' })).toBeHidden();
  await taskView(workspace, '收集箱').click();
  await taskCard(workspace, '短屏任务').click();
  await expect(workspace.getByLabel('状态')).toBeDisabled();
  await expect(workspace.getByRole('button', { name: '定位原文' })).toBeVisible();
  await taskView(workspace, '周计划').click();
  await expect(workspace.getByLabel('周容量（小时）')).toBeVisible();
  await expect(workspace.getByLabel('周容量（小时）')).toBeDisabled();
  await expect.poll(() => workspace.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(390);
});
