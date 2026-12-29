const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id))
      elements.set(id, {
        parentElement: { insertAdjacentHTML() {} },
        querySelector: () => null,
        querySelectorAll: () => [],
        value: '',
        hidden: false,
        addEventListener(type, handle) {
          this[type] = handle;
        },
      });
    return elements.get(id);
  }
  const read = (file) => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  const context = vm.createContext({
    editorHost: () => context.doc,
    document: { getElementById: element, addEventListener() {} },
    doc: { querySelectorAll: () => [], isContentEditable: true },
    syncReady: true,
    editorReadOnly: false,
    calendarDateFormat: new Intl.DateTimeFormat('zh-CN'),
    todayStr: () => '2026-12-20',
    calendarDateKey: (date) => date.toISOString().slice(0, 10),
  });
  const escapeFunctions = read('ui/controls.js')
    .split('\n')
    .filter((line) => /^function esc(HTML|Attr)\(/.test(line))
    .join('\n');
  const run = (source) => vm.runInContext(source, context);
  run([read('tasks/task-store.js'), escapeFunctions, read('tasks/task-center.js')].join('\n'));
  run(`taskStore=normalizeTaskStore({tasks:[
    {id:'a',title:'审阅 <文档>',status:'ready',priority:'0',deadline:'2026-12-19'},
    {id:'b',title:'PPT',status:'doing'}, {id:'c',title:'核对图表',status:'doing'},
    {id:'d',title:'已归档',status:'done',completedAt:'2026-12-20T10:00:00Z'},
  ]});renderTaskView()`);
  return { run, element, view: () => element('taskViewBody').innerHTML };
}

test('renders all board columns, preserves priority and deadline, and escapes the live title', () => {
  const { view } = setup();
  expect(view().match(/class="task-landscape"/g)).toHaveLength(4);
  expect([...view().matchAll(/data-task-lane="(\w+)"/g)].map(match => match[1]))
    .toEqual(['ready', 'doing', 'review', 'done']);
  expect(view()).toContain('审阅 &lt;文档&gt;');
  expect(view()).toContain('P0');
  expect(view()).toContain('逾期 12/19');
  expect(view()).toContain('今天完成');
});

test('review remains open but cannot be started from the backlog or assigned to a quadrant', () => {
  const { run, element, view } = setup();
  expect(run("moveBoardTask(taskStore.tasks[0], 'review')")).toBe(false);
  run("taskStore.tasks[0].status='review';renderTaskView()");
  expect(run('taskIsOpen(taskStore.tasks[0])')).toBe(true);
  expect(run("moveTaskQuadrant(taskStore.tasks[0], 'q1')")).toBe(false);
  expect(run("moveBoardTask(taskStore.tasks[0], 'doing')")).toBe(false);
  expect(run("moveBoardTask(taskStore.tasks[0], 'ready')")).toBe(false);
  element('taskSearch').value = '文档';
  element('taskSearch').input();
  expect(view()).toContain('WIP 2/2');
  expect(view()).toMatch(/aria-label="退回修改，[^>]+disabled/);
  expect(view()).toContain('验收通过');
  run("taskView='priority';renderTaskView()");
  expect(view()).not.toContain('审阅');
});

test('board drops recheck capacity and editability after a drag starts', () => {
  const { run, view } = setup();
  expect(view().match(/draggable="true"/g)).toHaveLength(4);
  run("taskStore.tasks[1].status = 'review'");
  expect(run("taskBoardDropState(taskStore.tasks[0], 'doing')")).toBe('allowed');
  expect(run("taskBoardDropState(taskStore.tasks[1], 'review')")).toBe('origin');
  expect(run("taskBoardDropState(taskStore.tasks[1], 'ready')")).toBe('blocked');
  run("taskStore.tasks[1].status = 'doing'");
  expect(run("taskBoardDropState(taskStore.tasks[0], 'doing')")).toBe('full');
  expect(run("moveBoardTask(taskStore.tasks[0], 'doing')")).toBe(false);
  run('editorReadOnly = true; renderTaskView()');
  expect(view()).not.toContain('data-task-drag=');
  expect(run("moveBoardTask(taskStore.tasks[1], 'review')")).toBe(false);
  expect(run("taskWipCount()")).toBe(2);
});

test('normalizes lane orders and rejects stale, duplicate or read-only reorders', () => {
  const { run } = setup();
  run(`taskStore = normalizeTaskStore({
    ...taskStore,
    boardOrder: {
      doing: {ids:['c', 'missing', 'a', 'c', 'b'], updatedAt:'2026-12-20T11:00:00Z'},
      review: {ids:['c']},
      ready: {ids:'a'},
    },
  })`);
  expect(run('taskStore.boardOrder')).toEqual({
    doing: { ids: ['c', 'b'], updatedAt: '2026-12-20T11:00:00Z' },
  });
  expect(run("saveTaskLaneOrder('doing', ['a', 'c'])")).toBe(false);
  expect(run("saveTaskLaneOrder('doing', ['c', 'c'])")).toBe(false);
  expect(run("editorReadOnly=true;saveTaskLaneOrder('doing', ['b', 'c'])")).toBe(false);
  expect(run("taskLaneEntries(taskStore.tasks,'doing',todayStr()).map(task=>task.id)")).toEqual(['c','b']);
});

test('search leaves occupied slots counted and the underlying tasks intact', () => {
  const { element, run, view } = setup();
  const search = element('taskSearch');
  search.value = '文档';
  search.input();
  expect(view()).not.toContain('核对图表');
  expect(view()).toContain('WIP 2/2');
  expect(view()).toMatch(/data-task-move="doing"[^>]+disabled/);
  expect(run("moveBoardTask(taskStore.tasks[0],'doing')")).toBe(false);
  expect(run('taskStore.tasks.length')).toBe(4);
  search.value = 'ppt';
  search.input();
  expect(view()).toContain('PPT');
  search.keydown({ key: 'Escape', preventDefault() {} });
  expect(view()).toContain('核对图表');
});

test('quadrants only show pending cards and respect read-only mode', () => {
  const { run, view } = setup();
  run("taskView='priority';renderTaskView()");
  expect(view().match(/data-task-quadrant=/g)).toHaveLength(4);
  expect(view()).toContain('data-task-drag="a"');
  expect(view()).not.toContain('核对图表');
  run('editorReadOnly=true;renderTaskView()');
  expect(view()).not.toContain('data-task-drag=');
  run("taskView='board';renderTaskView()");
  expect(view()).not.toContain('data-task-move=');
});

test('inspector retains a separate deletion confirmation and all editable fields', () => {
  const { run, element } = setup();
  run('renderTaskInspector(taskStore.tasks[0])');
  const inspector = element('taskInspector').innerHTML;
  for (const field of ['deadline', 'priority', 'importance', 'urgency'])
    expect(inspector).toContain('name="' + field + '"');
  expect(inspector).toMatch(/class="task-delete-confirm"[^>]*hidden/);
  expect(inspector).toContain('审阅 &lt;文档&gt;');
});
