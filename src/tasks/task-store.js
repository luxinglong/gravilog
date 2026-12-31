const TASK_METADATA = 'template[data-gravilog-tasks]';
const TASK_SOURCE = 'li[data-task-id],p[data-task-id]';
const TASK_SOURCE_UI = '[data-task-ui]';
const TASK_STATES = {
  inbox: '待整理', ready: '待执行', doing: '进行中', blocked: '受阻',
  review: '待验收', done: '已完成', someday: '暂缓', cancelled: '已取消',
};
const TASK_KINDS = { delivery: '交付', asset: '资产建设', exploration: '探索', maintenance: '日常维护' };
const TASK_QUADRANTS = {
  q2: { label: '重要但不紧急', importance: 'high', urgency: 'low' },
  q1: { label: '重要且紧急', importance: 'high', urgency: 'high' },
  q4: { label: '不重要也不紧急', importance: 'low', urgency: 'low' },
  q3: { label: '紧急但不重要', importance: 'low', urgency: 'high' },
};
const TASK_WIP_LIMIT = 2;
const TASK_BOARD_MOVES = {
  ready: ['doing'],
  doing: ['ready', 'done', 'review'],
  review: ['doing', 'done'],
  done: ['ready'],
  cancelled: ['ready'],
};
let taskStore = { tasks: [], weeks: {}, deletions: Object.create(null), boardOrder: {} };

function taskVersion(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function taskDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? value : '';
}

function taskMinutes(value, max = 10080) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(max, Math.round(number))) : 0;
}

function taskMap(value, transform) {
  return Object.fromEntries(Object.entries(value || {}).filter(([day]) => taskDate(day))
    .sort(([a], [b]) => a.localeCompare(b)).map(([day, item]) => [day, transform(item)]));
}

function normalizeTaskStore(raw) {
  const items = Array.isArray(raw?.tasks) ? raw.tasks : [];
  const deletions = Object.assign(Object.create(null), Object.fromEntries(Object.entries(raw?.deletions || {})
    .filter(([id, version]) => /^[\w-]{1,80}$/.test(id) && taskVersion(version))
    .sort(([left], [right]) => left.localeCompare(right))));
  const tasks = new Map();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !/^[\w-]{1,80}$/.test(item.id)) continue;
    const deletionVersion = taskVersion(item.deletionVersion);
    if (Object.hasOwn(deletions, item.id) && deletionVersion <= deletions[item.id]) continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) continue;
    tasks.set(item.id, {
      id: item.id, title,
      ...(deletionVersion ? { deletionVersion } : {}),
      status: Object.hasOwn(TASK_STATES, item.status) ? item.status : 'inbox',
      importance: ['high', 'low'].includes(item.importance) ? item.importance : '',
      urgency: ['high', 'low'].includes(item.urgency) ? item.urgency : '',
      priority: ['0', '1', '2', '3'].includes(item.priority) ? item.priority : '',
      category: Object.hasOwn(TASK_KINDS, item.category) ? item.category : '',
      deadline: taskDate(item.deadline), plannedDate: taskDate(item.plannedDate),
      estimatedMinutes: taskMinutes(item.estimatedMinutes),
      allocations: taskMap(item.allocations, value => taskMinutes(value)),
      nextAction: typeof item.nextAction === 'string' ? item.nextAction : '',
      notes: Array.isArray(item.notes) ? item.notes.filter(note => typeof note?.text === 'string')
        .map(note => ({ text: note.text, depth: Math.max(1, taskMinutes(note.depth, 100)) })) : [],
      statusBeforeDone: item.statusBeforeDone !== 'done' && Object.hasOwn(TASK_STATES, item.statusBeforeDone) ? item.statusBeforeDone : '',
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
      completedAt: typeof item.completedAt === 'string' ? item.completedAt : '',
    });
  }
  const boardOrder = {};
  for (const lane of ['ready', 'doing', 'review', 'done']) {
    const order = raw?.boardOrder?.[lane];
    if (!Array.isArray(order?.ids)) continue;
    const ids = [...new Set(order.ids)].filter(id => tasks.has(id) && taskBoardState(tasks.get(id)) === lane);
    if (ids.length) boardOrder[lane] = { ids, updatedAt: typeof order.updatedAt === 'string' ? order.updatedAt : '' };
  }
  return {
    tasks: Array.from(tasks.values()),
    boardOrder,
    deletions,
    weeks: taskMap(raw?.weeks, item => ({
      minutes: taskMinutes(item?.minutes, 168 * 60),
      buffer: taskMinutes(item?.buffer, 100),
      updatedAt: typeof item?.updatedAt === 'string' ? item.updatedAt : '',
    })),
  };
}

function readTaskMetadata(element) {
  try { return normalizeTaskStore(JSON.parse(element.dataset.gravilogTasks)); }
  catch (error) { return normalizeTaskStore(null); }
}

function appendTaskMetadata(html, store) {
  if (!store.tasks.length && !Object.keys(store.weeks).length && !Object.keys(store.deletions).length) return html;
  // A metadata block travels through the existing V1 and V2 note serializers.
  const element = document.createElement('template');
  element.dataset.blockId = 'gravilog_task_store';
  element.dataset.gravilogTasks = JSON.stringify(normalizeTaskStore(store));
  return html + element.outerHTML;
}

function loadDiaryDocument(html, { fromHistory = false } = {}) {
  const previous = taskStore;
  taskSnapshot = null;
  expandEditor(false);
  mountDiaryHTML(html || '');
  diaryLibrary.load();
  const metadata = Array.from(doc.querySelectorAll(TASK_METADATA));
  taskStore = metadata.length ? readTaskMetadata(metadata[0]) : normalizeTaskStore(null);
  if (fromHistory) restoreTaskDeletionHistory(previous);
  metadata.forEach(element => element.remove());
  groupEditorBlocks();
  refreshTaskSources();
  notifyTaskChange();
}

function restoreTaskDeletionHistory(previous) {
  // A deliberate restore must supersede the deletion recorded on other devices.
  for (const [id, version] of Object.entries(previous.deletions)) {
    const task = taskStore.tasks.find(item => item.id === id);
    const former = previous.tasks.find(item => item.id === id);
    const formerVersion = former?.deletionVersion || 0;
    taskStore.deletions[id] = Math.max(version, taskStore.deletions[id] || 0,
      !task && former ? formerVersion + 1 : 0);
    if (task) task.deletionVersion = Math.max(task.deletionVersion || 0, former ? formerVersion : version + 1);
  }
}

function taskSourceBlocks() {
  const sources = new Map();
  for (const block of doc.querySelectorAll(TASK_SOURCE)) {
    const previous = sources.get(block.dataset.taskId);
    if (!previous || !taskBlockTitle(previous)) sources.set(block.dataset.taskId, block);
  }
  return sources;
}

function taskBlockTextRange(block) {
  const range = document.createRange();
  range.selectNodeContents(block);
  const children = block.querySelector(':scope > ul, :scope > ol');
  if (children) range.setEndBefore(children);
  return range;
}

function taskBlockTitle(block) {
  const range = taskBlockTextRange(block);
  const content = range.cloneContents();
  content.querySelectorAll(TASK_SOURCE_UI).forEach(element => element.remove());
  for (const formula of content.querySelectorAll(EDITOR_TEX_SELECTOR)) {
    const delimiter = texDelimiter(formula);
    const source = formula.matches(TEX_EDITING) ? formula.textContent : formula.dataset.tex;
    formula.replaceWith(delimiter + source + delimiter);
  }
  return content.textContent.replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
}

function taskBlockNotes(block) {
  const notes = [];
  function addNotes(parent, depth) {
    for (const item of parent.querySelectorAll(':scope > :is(ul,ol) > li')) {
      const text = taskBlockTitle(item);
      if (text) notes.push({ text, depth });
      addNotes(item, depth + 1);
    }
  }
  addNotes(block, 1);
  return notes;
}

function stripLegacyTaskSourceUI(block) {
  block.querySelectorAll(':scope > [data-task-ui]').forEach(element => element.remove());
  const title = block.querySelector(':scope > .task-source-title');
  if (title?.attributes.length === 1 && title.className === 'task-source-title') title.replaceWith(...title.childNodes);
  else title?.classList.remove('task-source-title');
}

function clearTaskSource(block) {
  block.removeAttribute('data-task-id');
  stripLegacyTaskSourceUI(block);
}

// The history observer drains synchronously before each checkpoint, including
// edits followed by immediate undo. Plain typing outside a task can reuse the
// last serialized board without cloning every linked list and its notes.
let taskSnapshot = null;
function invalidateTaskSnapshot(record) {
  if (!taskSnapshot) return;
  const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
  if (record.attributeName === 'data-task-id' || target?.closest(TASK_SOURCE)) {
    taskSnapshot = null;
    return;
  }
  if (record.type !== 'childList') return;
  for (const nodes of [record.addedNodes, record.removedNodes]) {
    for (const node of nodes) {
      if (node.matches?.(TASK_SOURCE) || node.querySelector?.(TASK_SOURCE)) {
        taskSnapshot = null;
        return;
      }
    }
  }
}

function taskSnapshotHTML() {
  if (taskSnapshot?.tasks !== taskStore.tasks) {
    refreshTaskSources();
    taskSnapshot = { tasks: taskStore.tasks, html: appendTaskMetadata('', taskStore) };
  }
  return taskSnapshot.html;
}

function refreshTaskSources() {
  const blocks = doc.querySelectorAll(TASK_SOURCE);
  if (!blocks.length) return;
  blocks.forEach(stripLegacyTaskSourceUI);
  const tasks = new Set(taskStore.tasks.map(task => task.id));
  const sources = taskSourceBlocks();
  for (const block of blocks) {
    const id = block.dataset.taskId;
    if (sources.get(id) !== block || (taskStore.deletions[id] && !tasks.has(id))) {
      clearTaskSource(block);
      if (!tasks.has(id)) sources.delete(id);
    }
  }
  for (const task of taskStore.tasks) {
    const source = sources.get(task.id);
    if (!source) continue;
    task.title = liveTaskTitle(task, sources);
    task.notes = taskBlockNotes(source);
  }
}

function liveTaskTitle(task, sources) {
  const block = sources.get(task.id);
  return (block && taskBlockTitle(block)) || task.title;
}

function diaryHTMLWithTasks(html) {
  html += diaryLibrary.metadata();
  if (!taskStore.tasks.length) return appendTaskMetadata(html, taskStore);
  const sources = taskSourceBlocks();
  return appendTaskMetadata(html, {
    boardOrder: taskStore.boardOrder,
    tasks: taskStore.tasks.map(task => ({
      ...task, title: liveTaskTitle(task, sources),
      notes: sources.has(task.id) ? taskBlockNotes(sources.get(task.id)) : task.notes,
    })),
    weeks: taskStore.weeks,
    deletions: taskStore.deletions,
  });
}

function mergeDiaryTaskMetadata(html, ...snapshots) {
  if (!snapshots.some(snapshot => snapshot.doc?.includes('data-gravilog-tasks='))) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll(TASK_METADATA).forEach(el => el.remove());
  const tasks = new Map();
  const weeks = new Map();
  const deletions = new Map();
  const boardOrder = {};
  for (const snapshot of snapshots) {
    const source = document.createElement('template');
    source.innerHTML = snapshot.doc;
    const element = source.content.querySelector(TASK_METADATA);
    if (!element) continue;
    const store = readTaskMetadata(element);
    // An ordering edit shouldn't supersede a concurrent change to task details.
    for (const [lane, order] of Object.entries(store.boardOrder)) {
      if (!boardOrder[lane] || order.updatedAt >= boardOrder[lane].updatedAt) boardOrder[lane] = order;
    }
    for (const task of store.tasks) {
      const existing = tasks.get(task.id);
      const version = task.deletionVersion || 0;
      const existingVersion = existing?.deletionVersion || 0;
      if (!existing || version > existingVersion || (version === existingVersion && task.updatedAt >= existing.updatedAt)) {
        tasks.set(task.id, task);
      }
    }
    for (const [id, version] of Object.entries(store.deletions)) {
      deletions.set(id, Math.max(version, deletions.get(id) || 0));
    }
    for (const [day, capacity] of Object.entries(store.weeks)) {
      if (!weeks.has(day) || capacity.updatedAt >= weeks.get(day).updatedAt) weeks.set(day, capacity);
    }
  }
  const merged = normalizeTaskStore({
    boardOrder,
    tasks: Array.from(tasks.values()), weeks: Object.fromEntries(weeks), deletions: Object.fromEntries(deletions),
  });
  const retained = new Set(merged.tasks.map(task => task.id));
  for (const block of template.content.querySelectorAll(TASK_SOURCE)) {
    if (deletions.has(block.dataset.taskId) && !retained.has(block.dataset.taskId)) clearTaskSource(block);
  }
  return appendTaskMetadata(template.innerHTML, merged);
}

function deleteTask(id) {
  const task = taskStore.tasks.find(item => item.id === id);
  if (!task) return false;
  return changeTasks(() => {
    removeFromTaskOrder(task);
    taskStore.deletions[id] = (task.deletionVersion || 0) + 1;
    taskStore.tasks = taskStore.tasks.filter(item => item.id !== id);
  });
}

function notifyTaskChange() {
  document.dispatchEvent(new Event('gravilog:tasks'));
}

function taskCanEdit() {
  return syncReady && !editorReadOnly && editorHost().isContentEditable;
}

function createTask(title) {
  const timestamp = new Date().toISOString();
  const id = 'task_' + Array.from(crypto.getRandomValues(new Uint32Array(3)), number => number.toString(36)).join('_');
  return normalizeTaskStore({ tasks: [{ id, title, status: 'ready', createdAt: timestamp, updatedAt: timestamp }] }).tasks[0];
}

function taskIsOpen(task) {
  return task.status !== 'done' && task.status !== 'cancelled';
}

function setTaskStatus(task, status) {
  const now = new Date().toISOString();
  removeFromTaskOrder(task);
  if (status === 'done' && task.status !== 'done') task.statusBeforeDone = task.status;
  task.completedAt = status === 'done' ? task.completedAt || now : '';
  task.status = status;
  task.updatedAt = now;
}

function taskBoardState(task) {
  return Object.hasOwn(TASK_BOARD_MOVES, task.status) ? task.status : 'ready';
}

function removeFromTaskOrder(task) {
  const order = taskStore.boardOrder[taskBoardState(task)];
  if (order) order.ids = order.ids.filter(id => id !== task.id);
}

function saveTaskLaneOrder(lane, ids) {
  const tasks = taskStore.tasks.filter(task => taskBoardState(task) === lane);
  const requested = new Set(ids);
  if (lane === 'cancelled' || ids.length < 2 || ids.length !== tasks.length ||
      requested.size !== ids.length || !tasks.every(task => requested.has(task.id))) return false;
  return changeTasks(() => {
    taskStore.boardOrder[lane] = { ids, updatedAt: new Date().toISOString() };
  });
}

function taskWipCount(tasks = taskStore.tasks) {
  return tasks.filter(task => task.status === 'doing').length;
}

function taskBoardDropState(task, status) {
  if (!task || !taskCanEdit()) return 'blocked';
  const current = taskBoardState(task);
  if (current === status) return 'origin';
  if (!TASK_BOARD_MOVES[current].includes(status)) return 'blocked';
  if (status === 'doing' && taskWipCount() >= TASK_WIP_LIMIT) return 'full';
  return 'allowed';
}

function moveBoardTask(task, status) {
  if (taskBoardDropState(task, status) !== 'allowed') return false;
  return changeTasks(() => setTaskStatus(task, status));
}

function taskQuadrant(task) {
  return Object.keys(TASK_QUADRANTS).find(key =>
    TASK_QUADRANTS[key].importance === task.importance && TASK_QUADRANTS[key].urgency === task.urgency) || '';
}

function moveTaskQuadrant(task, key) {
  if (!task || taskBoardState(task) !== 'ready' || !Object.hasOwn(TASK_QUADRANTS, key) || taskQuadrant(task) === key) return false;
  const { importance, urgency } = TASK_QUADRANTS[key];
  return changeTasks(() => Object.assign(task, { importance, urgency, updatedAt: new Date().toISOString() }));
}

function changeTasks(mutate) {
  if (!taskCanEdit()) return false;
  pushUndo();
  taskSnapshot = null;
  mutate();
  pushUndo();
  save();
  notifyTaskChange();
  return true;
}
