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

test('review releases a slot, survives reload, and remains due until accepted', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => changeTasks(() => {
    taskStore.tasks = [
      { ...createTask('核对报告'), status: 'doing', priority: '1', deadline: todayStr() },
      { ...createTask('整理照片'), status: 'doing' },
      createTask('准备提纲'),
    ];
  }));
  await openTasks(page);
  const board = workspace(page);
  const doing = board.getByRole('region', { name: '进行中', exact: true });
  const review = board.getByRole('region', { name: '待验收', exact: true });
  const submit = doing.getByRole('button', { name: '提交验收，核对报告' });
  const revise = review.getByRole('button', { name: '退回修改，核对报告' });
  const accept = review.getByRole('button', { name: '验收通过，核对报告' });
  const report = () => page.evaluate(() => taskStore.tasks.find(task => task.title === '核对报告'));
  await expect(doing).toContainText('WIP 2/2');
  await submit.click();
  await expect(doing).toContainText('WIP 1/2');
  await expect(review).toContainText('P1');
  await expect(revise).toBeEnabled();
  await board.getByRole('button', { name: '开始，准备提纲' }).click();
  await expect(revise).toBeDisabled();
  await expect(accept).toBeEnabled();

  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await openTasks(page);
  expect(await report()).toMatchObject({ status: 'review', completedAt: '' });
  await expect(revise).toBeDisabled();
  await review.getByRole('button', { name: '核对报告', exact: true }).click();
  await expect(inspector(page).locator('.task-detail-state')).toHaveText('待验收');
  await inspector(page).getByRole('button', { name: '关闭任务详情' }).click();
  await view(page, '四象限').click();
  await expect(card(page, '核对报告')).toHaveCount(0);
  await view(page, '日历').click();
  await expect(card(page, '核对报告')).toContainText('待验收');
  await view(page, '看板').click();
  await doing.getByRole('button', { name: '直接完成，整理照片' }).click();
  await revise.click();
  await expect(doing).toContainText('WIP 2/2');
  await submit.click();
  await accept.click();
  await expect(doing).toContainText('WIP 1/2');
  await expect(card(page, '核对报告')).toContainText('今天完成');
  expect(await report()).toMatchObject({ status: 'done', statusBeforeDone: 'review', completedAt: expect.stringMatching(/^\d{4}-/) });
  await view(page, '日历').click();
  await expect(card(page, '核对报告')).toHaveCount(0);
});

test('drags board cards through the button workflow and counts hidden tasks against WIP', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => changeTasks(() => {
    taskStore.tasks = [
      createTask('校对文稿'),
      { ...createTask('核对图表'), status: 'doing' },
      { ...createTask('整理资料'), status: 'doing' },
      { ...createTask('复查报告'), status: 'review' },
    ];
  }));
  await openTasks(page);
  const board = workspace(page);
  const lane = name => board.locator('[data-task-lane="' + name + '"]');
  const search = board.locator('#taskSearch');
  const drag = async (title, target, expected) => {
    await card(page, title).dragTo(lane(target), { targetPosition: { x: 30, y: 30 } });
    await expect(lane(expected)).toContainText(title);
    await expect(board.locator('[data-task-drop], .task-dragging, .task-drop-target, .task-drop-blocked')).toHaveCount(0);
  };
  await search.fill('校对');
  await expect(lane('doing')).toContainText('WIP 2/2');
  await drag('校对文稿', 'doing', 'ready');
  await drag('校对文稿', 'review', 'ready');
  await search.clear();
  await drag('复查报告', 'doing', 'review');
  await drag('核对图表', 'review', 'review');
  await expect(lane('doing')).toContainText('WIP 1/2');
  await drag('校对文稿', 'doing', 'doing');
  await expect(lane('doing')).toContainText('WIP 2/2');
  await drag('校对文稿', 'done', 'done');
  await expect(card(page, '校对文稿')).toContainText('今天完成');
  await drag('校对文稿', 'ready', 'ready');
  await drag('复查报告', 'doing', 'doing');
  await drag('复查报告', 'ready', 'ready');
  await drag('核对图表', 'done', 'done');
  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await openTasks(page);
  await expect(lane('done')).toContainText('核对图表');
  await expect(lane('doing')).toContainText('WIP 1/2');
  await card(page, '复查报告').getByRole('button', { name: '开始，复查报告' }).click();
  await expect(lane('doing')).toContainText('WIP 2/2');
});

test('reorders each lane independently and keeps the manual order after reload', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => changeTasks(() => {
    taskStore.tasks = [
      { ...createTask('普通待办'), priority: '3' },
      { ...createTask('优先待办'), priority: '0' },
      { ...createTask('执行甲'), status: 'doing' },
      { ...createTask('执行乙'), status: 'doing' },
      { ...createTask('验收甲'), status: 'review', priority: '0' },
      { ...createTask('验收乙'), status: 'review', priority: '3' },
      { ...createTask('旧成果'), status: 'done', completedAt: '2026-12-01T00:00:00Z' },
      { ...createTask('新成果'), status: 'done', completedAt: '2026-12-02T00:00:00Z' },
    ];
  }));
  await openTasks(page);
  const tasks = () => page.evaluate(() => taskStore.tasks);
  const initial = await tasks();
  const titles = lane => workspace(page).locator('[data-task-lane="' + lane + '"] .task-card-title');
  const orders = {
    ready: ['普通待办', '优先待办'], doing: ['执行乙', '执行甲'],
    review: ['验收乙', '验收甲'], done: ['旧成果', '新成果'],
  };
  for (const [lane, [first, second]] of Object.entries(orders)) {
    await expect(titles(lane)).toHaveText([second, first]);
    if (lane === 'doing' || lane === 'done') {
      const target = card(page, first);
      await card(page, second).dragTo(target, { targetPosition: { x: 24, y: (await target.boundingBox()).height - 10 } });
    } else {
      await card(page, first).dragTo(card(page, second), { targetPosition: { x: 24, y: 10 } });
    }
    await expect(titles(lane)).toHaveText([first, second]);
    await expect(workspace(page).locator('[data-task-insert]')).toHaveCount(0);
  }
  expect(await tasks()).toEqual(initial);
  await expect(workspace(page).locator('.task-wip')).toContainText('WIP 2/2');
  await page.reload();
  await page.evaluate(() => window.unlockEditor());
  await openTasks(page);
  for (const [lane, order] of Object.entries(orders)) await expect(titles(lane)).toHaveText(order);
  expect(await tasks()).toEqual(initial);
  await card(page, '执行甲').getByRole('button', { name: '直接完成，执行甲' }).click();
  await expect(titles('done')).toHaveText(['执行甲', '旧成果', '新成果']);
  await expect(titles('doing')).toHaveText(['执行乙']);
});

test('filtered moves preserve hidden slots, support undo and survive metadata merging', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => changeTasks(() => {
    taskStore.tasks = ['报告甲', '读书', '报告乙', '散步', '报告丙'].map(createTask);
  }));
  await openTasks(page);
  const before = await page.evaluate(() => editorSnapshotHTML());
  const search = workspace(page).locator('#taskSearch');
  const titles = workspace(page).locator('[data-task-lane=ready] .task-card-title');
  await search.fill('报告');
  await card(page, '报告丙').dragTo(card(page, '报告甲'), { targetPosition: { x: 20, y: 8 } });
  await expect(titles).toHaveText(['报告丙', '报告甲', '报告乙']);
  await search.clear();
  const expected = ['报告丙', '读书', '报告甲', '散步', '报告乙'];
  await expect(titles).toHaveText(expected);
  const merged = await page.evaluate(original => {
    const current = editorSnapshotHTML();
    const template = document.createElement('template');
    template.innerHTML = mergeDiaryTaskMetadata(current, { doc: current }, { doc: original });
    const store = readTaskMetadata(template.content.querySelector(TASK_METADATA));
    return store.boardOrder.ready.ids.map(id => store.tasks.find(item => item.id === id).title);
  }, before);
  expect(merged).toEqual(expected);
  await workspace(page).getByRole('button', { name: /返回日记/ }).click();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await openTasks(page);
  await expect(titles).toHaveText(['报告甲', '读书', '报告乙', '散步', '报告丙']);
  await workspace(page).getByRole('button', { name: /返回日记/ }).click();
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await openTasks(page);
  await expect(titles).toHaveText(expected);
});

test('keeps the four board headers and their actions within the lanes at responsive widths', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => changeTasks(() => {
    taskStore.tasks = ['ready', 'doing', 'review', 'done'].map(status => ({
      ...createTask('任务' + status), status, deadline: todayStr(),
    }));
  }));
  await openTasks(page);
  for (const [width, columns] of [[1280, 4], [1000, 4], [900, 2], [561, 2], [340, 1]]) {
    await page.setViewportSize({ width, height: 800 });
    const layout = await workspace(page).locator('.task-lane').evaluateAll(lanes => ({
      columns: new Set(lanes.map(lane => lane.offsetLeft)).size,
      fits: lanes.every(lane => lane.scrollWidth <= lane.clientWidth + 1 &&
        Math.abs(lane.querySelector('header').offsetWidth - lane.clientWidth) <= 1),
      actions: lanes.every(lane => new Set([...lane.querySelectorAll('[data-task-move]')].map(b => b.offsetTop)).size === 1),
    }));
    expect(layout, 'viewport ' + width).toEqual({ columns, fits: true, actions: true });
  }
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
  await expect(workspace(page).locator('[data-task-drag], .task-drag-grip')).toHaveCount(0);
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

test.describe('touch task controls', () => {
  test.use({ viewport: { width: 380, height: 740 }, isMobile: true, hasTouch: true });

  test('moves a card up within its own lane on touch and shows the insertion point', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => changeTasks(() => {
      taskStore.tasks = ['阅读', '写作', '校对'].map(createTask);
    }));
    await openTasks(page);
    const source = await card(page, '校对').locator('.task-drag-grip').boundingBox();
    const target = await card(page, '写作').boundingBox();
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: source.x + 15, y: source.y + 15 }],
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: target.x + 42, y: target.y + 14 }],
    });
    await expect(card(page, '写作')).toHaveAttribute('data-task-insert', 'before');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(workspace(page).locator('.task-card-title')).toHaveText(['阅读', '校对', '写作']);
    await expect(workspace(page).locator('[data-task-insert], .task-drag-preview')).toHaveCount(0);
  });

  test('scrolls while dragging a board grip and respects full WIP on touch', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => changeTasks(() => {
      taskStore.tasks = [
        ...Array.from({ length: 7 }, (_, i) => createTask('待办' + i)),
        { ...createTask('执行甲'), status: 'doing' },
        { ...createTask('执行乙'), status: 'doing' },
      ];
    }));
    await openTasks(page);
    const touch = await page.context().newCDPSession(page);
    const send = (type, x, y) => touch.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
    const board = workspace(page);
    const doing = board.locator('[data-task-lane="doing"]');
    const start = async title => {
      const grip = card(page, title).locator('.task-drag-grip');
      const from = await grip.boundingBox();
      await send('touchStart', from.x + from.width / 2, from.y + from.height / 2);
    };
    await start('待办0');
    await send('touchMove', 190, 730);
    await expect(doing).toHaveAttribute('data-task-drop', 'full');
    await expect(doing.locator('header')).toBeInViewport({ ratio: 1 });
    await send('touchMove', 190, 670);
    await expect(doing).toHaveClass(/task-drop-blocked/);
    await send('touchEnd');
    await expect(board.locator('[data-task-lane="ready"]')).toContainText('待办0');
    await expect(board.locator('.task-drag-preview')).toHaveCount(0);
    await doing.getByRole('button', { name: '提交验收，执行甲' }).click();
    await card(page, '待办6').scrollIntoViewIfNeeded();
    await start('待办6');
    const to = await doing.boundingBox();
    await send('touchMove', to.x + 40, to.y + 28);
    await expect(doing).toHaveClass(/task-drop-target/);
    await send('touchEnd');
    await expect(doing).toContainText('待办6');
    await expect(doing).toContainText('WIP 2/2');
  });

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
