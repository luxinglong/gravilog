const { test, expect } = require('@playwright/test');
const { useDesktopMenuFixture } = require('./editor-menu-fixture.cjs');

test.use({ timezoneId: 'Asia/Shanghai' });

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

function workspace(page) {
  return page.locator('#taskCenter');
}

function view(page, name) {
  return workspace(page).getByRole('navigation', { name: '任务视图' }).getByRole('button', { name, exact: true });
}

function card(page, title) {
  return workspace(page).locator('.task-card').filter({
    has: page.getByRole('button', { name: title, exact: true }),
  });
}

function inspector(page) {
  return page.locator('#taskInspector');
}

async function captureListItem(page, item) {
  await item.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el.firstChild);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await page.getByRole('button', { name: '加入任务', exact: true }).click();
}

test('captures selected first-level bullets while keeping entries in the writing flow', async ({ page }) => {
  await useDesktopMenuFixture(page);
  await openEditor(page, '<ul><li>准备论纲<ul><li>留在原文的细节<ul><li>第三层备注</li></ul></li></ul></li><li>整理参考文献</li><li>普通条目</li></ul><p>保留段落</p><ol><li>保持编号</li></ol>');
  await page.evaluate(() => { window.editorMenuChoice = options => options.task ? 'task' : null; });
  const editor = page.locator('#doc');
  const items = editor.locator(':scope > ul > li');
  const capture = page.getByRole('button', { name: '加入任务', exact: true });

  for (const nonTask of ['保留段落', '保持编号', '第三层备注']) {
    await editor.getByText(nonTask, { exact: true }).click({ position: { x: 10, y: 8 }, button: 'right' });
    expect(await page.evaluate(() => window.editorMenuOptions.task)).toBe('');
    await expect(capture).toBeHidden();
  }

  await items.first().click({ position: { x: 12, y: 8 } });
  await expect(capture).toBeHidden();
  await editor.evaluate(el => {
    const [first, second] = el.firstElementChild.children;
    getSelection().setBaseAndExtent(first.firstChild, 0, second.firstChild, second.firstChild.length);
  });
  await capture.click();
  await expect(editor.locator('[data-task-id]')).toHaveCount(2);
  await expect(items.first()).toHaveCSS('list-style-type', 'disc');
  await expect(editor.getByRole('checkbox')).toHaveCount(0);
  await expect(items.first().locator('ul > li').last()).toHaveText('第三层备注');
  await expect(capture).toBeHidden();
  await expect(workspace(page)).toBeHidden();

  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(editor.locator('[data-task-id]')).toHaveCount(0);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(editor.locator('[data-task-id]')).toHaveCount(2);

  await openTasks(page);
  await expect(view(page, '看板')).toHaveAttribute('aria-pressed', 'true');
  await expect(workspace(page).locator('[data-task-view]')).toHaveText(['四象限', '看板', '日历']);
  await card(page, '准备论纲').getByRole('button', { name: '准备论纲', exact: true }).click();
  await expect(inspector(page).getByRole('heading', { name: '准备论纲' })).toBeVisible();
  await inspector(page).getByLabel('优先级').selectOption('1');
  await inspector(page).getByRole('button', { name: '保存任务' }).click();
  await card(page, '准备论纲').getByRole('button', { name: '准备论纲', exact: true }).click();
  await inspector(page).getByRole('button', { name: /定位原文/ }).click();
  await expect(workspace(page)).toBeHidden();
  await expect(editor).toBeFocused();

  await page.reload();
  await page.evaluate(() => {
    window.unlockEditor();
    window.editorMenuChoice = options => options.task === 'open' ? 'task' : null;
  });
  await expect(editor.locator('[data-task-id]')).toHaveCount(2);
  expect(await editor.evaluate(() => window.editorSnapshotHTML())).not.toContain('data-task-ui');
  await items.first().click({ button: 'right', position: { x: 10, y: 8 } });
  expect(await page.evaluate(() => window.editorMenuOptions.task)).toBe('open');
  await expect(inspector(page).getByLabel('优先级')).toHaveValue('1');
});

test('enforces the WIP limit and retains existing in-progress tasks during upgrade', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => changeTasks(() => {
    taskStore.tasks = [
      ...['现有一', '现有二', '现有三'].map(title => ({ ...createTask(title), status: 'doing' })),
      { ...createTask('受阻旧任务'), status: 'blocked' },
      { ...createTask('已取消旧任务'), status: 'cancelled' },
    ];
  }));
  await openTasks(page);
  const doing = workspace(page).getByRole('region', { name: '进行中', exact: true });
  const pending = workspace(page).getByRole('region', { name: '待办', exact: true });
  const start = pending.getByRole('button', { name: '开始，受阻旧任务' });
  await expect(doing).toContainText('WIP 3/2');
  await expect(start).toBeDisabled();
  expect(await page.evaluate(() => moveBoardTask(taskStore.tasks.find(task => task.status === 'blocked'), 'doing'))).toBe(false);
  await doing.getByRole('button', { name: '完成，现有一' }).click();
  await expect(doing).toContainText('WIP 2/2');
  await expect(start).toBeDisabled();
  await doing.getByRole('button', { name: '退回待办，现有二' }).click();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(doing).toContainText('WIP 2/2');
  await doing.getByRole('button', { name: '完成，受阻旧任务' }).click();
  const done = workspace(page).getByRole('region', { name: '已完成', exact: true });
  await done.getByRole('button', { name: '重新打开，受阻旧任务' }).click();
  await expect(pending.getByRole('button', { name: '受阻旧任务', exact: true })).toBeVisible();
  await workspace(page).getByText('已取消（1）', { exact: true }).click();
  await expect(card(page, '已取消旧任务')).toBeVisible();
});

test('shares quadrant, deadline, and priority changes with the board and calendar after reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00+08:00'));
  await openEditor(page, '<p><span data-written-on="2027-01-18">当日原文</span></p><ul><li>跑通任务安排</li></ul>');
  await captureListItem(page, page.locator('#doc li'));
  await openTasks(page);
  await expect(workspace(page).getByRole('button', { name: '新建任务' })).toHaveCount(0);
  await card(page, '跑通任务安排').getByRole('button', { name: '跑通任务安排', exact: true }).click();
  await inspector(page).getByLabel('优先级').selectOption('1');
  await inspector(page).getByLabel('截止日期').fill('2027-01-18');
  await inspector(page).getByRole('button', { name: '保存任务' }).click();
  await view(page, '四象限').click();
  const unassessed = workspace(page).getByRole('region', { name: '待评估' });
  const q2 = workspace(page).getByRole('region', { name: '重要但不紧急' });
  const q1 = workspace(page).getByRole('region', { name: '重要且紧急' });
  await expect(workspace(page).getByRole('combobox')).toHaveCount(0);
  await unassessed.locator('.task-drag-grip').dragTo(q2, { targetPosition: { x: 20, y: 12 } });
  await q2.locator('.task-drag-grip').dragTo(q1, { targetPosition: { x: 20, y: 12 } });
  await expect(q1).toContainText('跑通任务安排');
  await expect(q1).toContainText('截止 1/18');
  await expect(q1).toContainText('优先级 P1');
  await q1.getByRole('button', { name: '设置优先级，跑通任务安排' }).click();
  await expect(inspector(page).getByLabel('优先级')).toBeFocused();
  await expect(inspector(page).getByLabel('紧急程度')).toHaveValue('high');
  await expect(inspector(page).getByLabel('重要程度')).toHaveValue('high');
  await inspector(page).getByLabel('优先级').selectOption('0');
  await inspector(page).getByRole('button', { name: '保存任务' }).click();
  await expect(q1).toContainText('优先级 P0');

  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await openTasks(page);
  await expect(view(page, '看板')).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page, '跑通任务安排')).toContainText('P0');
  await view(page, '日历').click();
  await workspace(page).getByRole('button', { name: '下个月' }).click();
  const selected = workspace(page).locator('[data-task-date="2027-01-18"]');
  await selected.click();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await expect(selected).toHaveAccessibleName(/有写作记录，1 项截止/);
  await expect(card(page, '跑通任务安排')).toBeVisible();
  await selected.press('ArrowRight');
  await expect(workspace(page).locator('[data-task-date="2027-01-19"]')).toBeFocused();
  await selected.click();
  await workspace(page).getByRole('button', { name: /看当天原文/ }).click();
  await expect(workspace(page)).toBeHidden();
  await openTasks(page);
  await expect(view(page, '看板')).toHaveAttribute('aria-pressed', 'true');
  await card(page, '跑通任务安排').getByRole('button', { name: '开始，跑通任务安排' }).click();
  await view(page, '四象限').click();
  await expect(card(page, '跑通任务安排')).toHaveCount(0);
  await view(page, '看板').click();
  await card(page, '跑通任务安排').getByRole('button', { name: '完成，跑通任务安排' }).click();
  await view(page, '日历').click();
  await workspace(page).getByRole('button', { name: '下个月' }).click();
  await selected.click();
  await expect(selected).toHaveAccessibleName(/有写作记录$/);
  await expect(card(page, '跑通任务安排')).toHaveCount(0);
});

test('copies a task as note text and preserves its link when a complete task is cut and pasted', async ({ page }) => {
  await openEditor(page, '<ul><li>移动任务<ul><li>备注保留</li></ul></li><li>普通条目</li></ul><p>粘贴位置</p>');
  const editor = page.locator('#doc');
  await captureListItem(page, editor.locator(':scope > ul > li').first());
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
  await expect(original).toHaveCSS('list-style-type', 'disc');
  await expect(editor.locator(':scope > ul > li').first()).toHaveText('普通条目');
  await expect(editor.getByText('备注保留', { exact: true })).toHaveCount(2);
});

test('keeps legacy metadata and original text through save, delete, undo, and sync merges', async ({ page }) => {
  await openEditor(page);
  const editor = page.locator('#doc');
  await page.evaluate(() => {
    const title = '删除关联任务';
    const task = { ...createTask(title), id: 'task_legacy', status: 'review', estimatedMinutes: 120,
      plannedDate: '2026-12-12', category: 'asset', allocations: { '2026-12-07': 60 } };
    loadDiaryDocument(appendTaskMetadata(
      '<ul><li data-task-id="task_legacy"><span class="task-source-title"><strong data-written-on="2026-12-12">删除关联任务</strong></span><button data-task-ui>完成</button><ul><li>笔记中的备注</li></ul></li></ul>',
      { tasks: [task], deletions: {}, weeks: { '2026-12-07': { minutes: 120, buffer: 25 } } },
    ));
    resetUndoHistory();
  });
  await expect(editor.locator('[data-task-id]')).toHaveCount(1);
  await expect(editor.locator('[data-task-ui], .task-source-title')).toHaveCount(0);
  await openTasks(page);
  await card(page, '删除关联任务').getByRole('button', { name: '删除关联任务', exact: true }).click();
  await inspector(page).getByLabel('优先级').selectOption('0');
  await inspector(page).getByRole('button', { name: '保存任务' }).click();
  const legacy = await page.evaluate(() => ({ task: taskStore.tasks[0], weeks: taskStore.weeks }));
  expect(legacy.task).toMatchObject({ estimatedMinutes: 120, status: 'review', category: 'asset', allocations: { '2026-12-07': 60 } });
  expect(legacy.weeks['2026-12-07']).toMatchObject({ minutes: 120, buffer: 25 });
  const initial = await page.evaluate(() => window.editorSnapshotHTML());
  await card(page, '删除关联任务').getByRole('button', { name: '删除关联任务', exact: true }).click();
  const confirmation = inspector(page).getByRole('group', { name: '确认删除任务' });
  await inspector(page).getByRole('button', { name: '删除任务', exact: true }).click();
  await expect(confirmation.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await inspector(page).getByRole('button', { name: '删除任务', exact: true }).click();
  await confirmation.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(workspace(page).getByRole('status')).toHaveText('已删除任务');
  await expect(card(page, '删除关联任务')).toHaveCount(0);
  await workspace(page).getByRole('button', { name: /返回日记/ }).click();
  await expect(editor.locator('strong')).toHaveAttribute('data-written-on', '2026-12-12');
  await expect(editor.getByText('笔记中的备注', { exact: true })).toBeVisible();
  await expect(editor.locator('[data-task-id]')).toHaveCount(0);
  const deleted = await page.evaluate(() => window.editorSnapshotHTML());

  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(editor.locator('[data-task-id]')).toHaveCount(1);
  const restored = await page.evaluate(() => window.editorSnapshotHTML());
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(editor.locator('[data-task-id]')).toHaveCount(0);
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
});

test('renders a neutral, readable task workspace at narrow widths in read-only mode', async ({ page }) => {
  await openEditor(page, '<ul><li>短屏任务</li></ul>');
  await captureListItem(page, page.locator('#doc li'));
  await page.setViewportSize({ width: 340, height: 740 });
  await page.evaluate(() => {
    editorReadOnly = true;
    window.updateEditorEditability();
    document.body.classList.add('dark');
    document.dispatchEvent(new Event('gravilog:tasks'));
  });
  await expect(page.locator('#doc').getByRole('checkbox')).toHaveCount(0);
  await openTasks(page);
  await expect(workspace(page).getByRole('button', { name: '新建任务' })).toBeHidden();
  await expect(card(page, '短屏任务').getByRole('button', { name: /开始/ })).toHaveCount(0);
  await view(page, '四象限').click();
  await expect(workspace(page).locator('.task-axis-x')).toBeVisible();
  await expect(workspace(page).locator('.task-axis-y')).toBeVisible();
  await expect(card(page, '短屏任务').locator('select')).toHaveCount(0);
  expect(await workspace(page).evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(340);
  await card(page, '短屏任务').getByRole('button', { name: '短屏任务', exact: true }).click();
  await expect(inspector(page).getByLabel('截止日期')).toBeDisabled();
  await expect(inspector(page).getByRole('button', { name: /定位原文/ })).toBeVisible();
});

test.describe('touch quadrant controls', () => {
  test.use({ viewport: { width: 380, height: 740 }, isMobile: true, hasTouch: true });

  test('moves a task by dragging its grip on a touch screen', async ({ page }) => {
    await openEditor(page, '<ul><li>触屏待办</li></ul>');
    await captureListItem(page, page.locator('#doc li'));
    await openTasks(page);
    await view(page, '四象限').click();
    const grip = card(page, '触屏待办').locator('.task-drag-grip');
    const target = workspace(page).getByRole('region', { name: '重要且紧急', exact: true });
    const from = await grip.boundingBox();
    const to = await target.boundingBox();
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: from.x + from.width / 2, y: from.y + from.height / 2 }],
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: to.x + 24, y: to.y + 30 }],
    });
    await expect(target).toHaveClass(/task-drop-target/);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(target.getByRole('button', { name: '触屏待办', exact: true })).toBeVisible();
  });
});
