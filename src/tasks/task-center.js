const taskCenter = document.getElementById('taskCenter');
const taskTrigger = document.getElementById('taskTrigger');
const taskHeading = document.getElementById('taskHeading');
const taskViewBody = document.getElementById('taskViewBody');
const taskInspector = document.getElementById('taskInspector');
const taskFeedback = document.getElementById('taskFeedback');
const taskPanelFeedback = document.getElementById('taskPanelFeedback');
const taskNav = Array.from(taskCenter.querySelectorAll('[data-task-view]'));
const taskLaneNames = { ready: '待办', doing: '进行中', done: '已完成', cancelled: '已取消' };
const taskPriorities = [['', '未设置'], ['0', 'P0'], ['1', 'P1'], ['2', 'P2'], ['3', 'P3']];
let taskView = 'board';
let taskCalendarDay = new Date();
let activeTaskId = null;
let draggedTaskId = null;
let taskTouchDrag = null;
let taskFeedbackTimer;

function showTaskFeedback(message) {
  clearTimeout(taskFeedbackTimer);
  const target = taskCenter.open ? taskPanelFeedback : taskFeedback;
  taskFeedback.textContent = taskPanelFeedback.textContent = '';
  target.textContent = message;
  taskFeedbackTimer = setTimeout(() => { target.textContent = ''; }, 2600);
}

function taskShortDate(day) {
  return day.replace(/^\d{4}-0?/, '').replace(/-0?/, '/');
}

function taskDeadline(task, today) {
  if (!task.deadline) return { label: '无截止日期', tone: '' };
  const day = taskShortDate(task.deadline);
  if (task.deadline < today) return { label: '逾期 ' + day, tone: 'task-overdue' };
  if (task.deadline === today) return { label: '今天截止 ' + day, tone: 'task-due-today' };
  return { label: '截止 ' + day, tone: '' };
}

function sortTasksForAction(tasks, today) {
  const deadlineGroup = task => !task.deadline || task.deadline > today ? 2 : Number(task.deadline === today);
  return tasks.slice().sort((a, b) =>
    deadlineGroup(a) - deadlineGroup(b) ||
    (a.priority || '4').localeCompare(b.priority || '4') ||
    (a.deadline || '9999').localeCompare(b.deadline || '9999'));
}

function taskMoveButton(task, status, label, { primary = false, disabled = false } = {}) {
  return `<button type="button" class="${primary ? 'task-primary' : 'task-quiet'}" data-task-move="${status}"
    data-task-id="${task.id}" aria-label="${label}，${escAttr(task.title)}"${disabled ? ' disabled' : ''}>${label}</button>`;
}

function taskBoardActions(task, lane, full) {
  if (lane === 'ready') return taskMoveButton(task, 'doing', '开始', { disabled: full });
  if (lane === 'doing') {
    return taskMoveButton(task, 'ready', '退回待办') + taskMoveButton(task, 'done', '完成', { primary: true });
  }
  return taskMoveButton(task, 'ready', '重新打开');
}

function taskCard(task, today, { lane, full = false, calendar = false, quadrantMode = false } = {}) {
  const { label: deadline, tone } = taskDeadline(task, today);
  const priority = task.priority ? 'P' + task.priority : '';
  const priorityChip = priority ? 'task-chip task-priority-chip task-priority-' + task.priority : '';
  const editable = taskCanEdit();
  const actions = lane && editable ? taskBoardActions(task, lane, full) : '';
  const status = taskBoardState(task);
  const muted = status === 'done' || status === 'cancelled';
  const fieldAction = editable ? '设置' : '查看';
  const edit = (field, label, text, classes) => `<button type="button" class="task-field-control ${classes}"
    data-task-open="${task.id}" data-task-field="${field}" aria-label="${label}，${escAttr(task.title)}">${text}</button>`;
  const attributes = quadrantMode ? [
    edit('deadline', fieldAction + '截止日期', deadline, tone),
    edit('priority', fieldAction + '优先级', priority ? '优先级 ' + priority : '未设优先级', priorityChip),
  ] : [
    calendar && `<span>${taskLaneNames[status]}</span>`,
    task.deadline && `<span class="${tone}">${deadline}</span>`,
    priority && `<span class="${priorityChip}">${priority}</span>`,
    task.urgency === 'high' && '<span class="task-chip task-urgent">紧急</span>',
    task.importance === 'high' && '<span class="task-chip task-important">重要</span>',
  ];
  const meta = !muted && attributes.filter(Boolean).join('');
  return `<article class="task-card${muted ? ' task-card-muted' : ''}"${quadrantMode && editable
    ? ` draggable="true" data-task-drag="${task.id}"` : ''}>
    <div class="task-card-heading">
      ${quadrantMode && editable ? '<span class="task-drag-grip" aria-hidden="true">⠿</span>' : ''}
      <button type="button" class="task-card-title" data-task-open="${task.id}">${escHTML(task.title)}</button>
    </div>
    ${meta ? `<div class="task-meta">${meta}</div>` : ''}
    ${actions ? `<div class="task-card-actions">${actions}</div>` : ''}
  </article>`;
}

function taskBoard(tasks, today) {
  const doing = tasks.filter(task => task.status === 'doing');
  const full = doing.length >= TASK_WIP_LIMIT;
  const toRelease = doing.length - TASK_WIP_LIMIT + 1;
  const wipMessage = toRelease > 1
    ? `已满。再完成或退回 ${toRelease} 项后可开始新任务。`
    : '已满。完成或退回一项后可开始新任务。';
  const wip = `<span class="task-wip" title="进行中上限 ${TASK_WIP_LIMIT} 项">
    <span class="task-wip-slots" aria-hidden="true">${Array.from({ length: TASK_WIP_LIMIT }, (_, i) =>
      `<i${i < doing.length ? ' data-filled' : ''}></i>`).join('')}</span>
    WIP ${doing.length}/${TASK_WIP_LIMIT}</span>`;
  const groups = [
    ['ready', sortTasksForAction(tasks.filter(task => taskBoardState(task) === 'ready'), today), '选中日记里的无序列表文字，即可加入待办'],
    ['doing', doing, '可以从待办开始一项任务'],
    ['done', tasks.filter(task => task.status === 'done').sort((a, b) => b.completedAt.localeCompare(a.completedAt)), '还没有完成的任务'],
  ];
  const cancelled = tasks.filter(task => task.status === 'cancelled');
  const archivedOpen = taskViewBody.querySelector('.task-archived')?.open;
  return `<div class="task-board">${groups.map(([lane, entries, empty]) => `<section class="task-lane" data-task-lane="${lane}"
    aria-label="${taskLaneNames[lane]}">
    <header class="task-group-heading"><h3>${taskLaneNames[lane]}</h3>
      ${lane === 'doing' ? wip : `<span class="task-count">${entries.length}</span>`}</header>
    <div class="task-cards">${entries.length ? entries.map(task => taskCard(task, today, { lane, full })).join('')
      : `<p class="task-empty">${empty}</p>`}</div>
    ${lane === 'doing' && full ? `<p class="task-wip-message">${wipMessage}</p>` : ''}
  </section>`).join('')}</div>${cancelled.length ? `<details class="task-archived"${archivedOpen ? ' open' : ''}>
    <summary>已取消（${cancelled.length}）</summary><div class="task-cards">
    ${cancelled.map(task => taskCard(task, today, { lane: 'cancelled' })).join('')}</div>
  </details>` : ''}`;
}

function taskPriority(tasks, today) {
  const pending = sortTasksForAction(tasks.filter(task => taskBoardState(task) === 'ready'), today);
  const unassessed = pending.filter(task => !taskQuadrant(task));
  const cards = entries => entries.map(task => taskCard(task, today, { quadrantMode: true })).join('');
  const cells = Object.entries(TASK_QUADRANTS).map(([key, { label }]) => {
    const entries = pending.filter(task => taskQuadrant(task) === key);
    return `<section class="task-quadrant" data-task-quadrant="${key}" aria-label="${label}">
      <header class="task-group-heading"><h3>${label}</h3><span class="task-count">${entries.length}</span></header>
      <div class="task-cards">${entries.length ? cards(entries) : '<p class="task-empty">暂无待办</p>'}</div>
    </section>`;
  });
  return `<section class="task-quadrants" aria-label="四象限，越往右越紧急，越往上越重要">
    <span class="task-axis task-axis-x" aria-hidden="true"></span><span class="task-axis task-axis-y" aria-hidden="true"></span>
    <span class="task-axis-label task-axis-top" aria-hidden="true">重要程度</span>
    <span class="task-axis-label task-axis-bottom" aria-hidden="true">不重要</span>
    <span class="task-axis-label task-axis-left" aria-hidden="true">不紧急</span>
    <span class="task-axis-label task-axis-right" aria-hidden="true">紧急程度</span>
    ${cells.join('')}
  </section>${unassessed.length ? `<section class="task-unassessed" aria-label="待评估">
    <header class="task-group-heading"><h3>待评估</h3><span class="task-count">${unassessed.length}</span></header>
    <div class="task-cards">${cards(unassessed)}</div></section>` : ''}`;
}

function taskWrittenSource(day) {
  return Array.from(doc.querySelectorAll(`[data-written-on="${day}"]`))
    .find(run => run.textContent.trim() && (run.getClientRects().length || run.closest('.folded-block')));
}

function taskCalendar(tasks, today) {
  const selected = calendarDateKey(taskCalendarDay);
  const start = calendarMonthStart(taskCalendarDay);
  const nextMonth = calendarMonthStart(start, 1);
  const written = calendarWrittenDays();
  const deadlines = new Map();
  for (const task of tasks) {
    if (!taskIsOpen(task) || !task.deadline) continue;
    if (!deadlines.has(task.deadline)) deadlines.set(task.deadline, []);
    deadlines.get(task.deadline).push(task);
  }
  const cells = Array.from({ length: (start.getDay() + 6) % 7 }, () => '<span aria-hidden="true"></span>');
  for (let date = start; date < nextMonth; date = shiftCalendarDay(date, 1)) {
    const key = calendarDateKey(date);
    const count = deadlines.get(key)?.length || 0;
    const hasWriting = written.has(key);
    const name = calendarDateFormat.format(date) + (hasWriting ? '，有写作记录' : '') + (count ? `，${count} 项截止` : '');
    cells.push(`<button type="button" class="task-day" data-task-date="${key}" aria-label="${name}"
      aria-pressed="${key === selected}" tabindex="${key === selected ? 0 : -1}"${key === today ? ' aria-current="date"' : ''}>
      <span>${date.getDate()}</span><span class="task-day-marks" aria-hidden="true">
        ${hasWriting ? '<i class="task-writing-dot"></i>' : ''}${count ? `<span class="task-day-count">${count}</span>` : ''}
      </span></button>`);
  }
  const due = sortTasksForAction(deadlines.get(selected) || [], today);
  return `<section class="task-calendar" aria-label="任务日历">
    <header class="task-calendar-header"><h3>${start.getFullYear()} 年 ${start.getMonth() + 1} 月</h3>
      <div class="task-month-nav">
        <button type="button" data-task-month="-1" aria-label="上个月">‹</button>
        <button type="button" data-task-month="0">今天</button>
        <button type="button" data-task-month="1" aria-label="下个月">›</button>
      </div></header>
    <div class="task-days">${calendarWeekdays.map(day => `<span class="task-weekday">${day}</span>`).join('')}${cells.join('')}</div>
    <div class="task-calendar-legend"><span><i class="task-writing-dot" aria-hidden="true"></i>有写作</span>
      <span><i class="task-day-count" aria-hidden="true">1</i> 未完成的截止任务数</span></div>
    <section class="task-day-list" aria-label="所选日期的截止任务">
      <header class="task-calendar-header"><h4>${calendarShortDateFormat.format(taskCalendarDay)} · ${due.length} 项截止</h4>
        ${taskWrittenSource(selected) ? '<button type="button" class="task-quiet" data-task-command="writing">看当天原文 ↗</button>' : ''}</header>
      <div class="task-cards">${due.length ? due.map(task => taskCard(task, today, { calendar: true })).join('')
        : '<p class="task-empty">当天没有未完成的任务截止</p>'}</div>
    </section>
  </section>`;
}

function renderTaskView() {
  for (const button of taskNav) {
    button.setAttribute('aria-pressed', String(button.dataset.taskView === taskView));
  }
  clearTaskDrag();
  const sources = taskSourceBlocks();
  const tasks = taskStore.tasks.map(task => ({ ...task, title: liveTaskTitle(task, sources) }));
  const views = { board: taskBoard, priority: taskPriority, calendar: taskCalendar };
  taskViewBody.innerHTML = views[taskView](tasks, todayStr());
}

function taskSelect(name, label, options, value) {
  return `<label>${label}<select name="${name}">
    ${options.map(([key, text]) => `<option value="${key}"${key === value ? ' selected' : ''}>${text}</option>`).join('')}
  </select></label>`;
}

function renderTaskInspector(task) {
  const sources = taskSourceBlocks();
  const source = sources.get(task.id);
  const title = liveTaskTitle(task, sources);
  const editable = taskCanEdit();
  taskInspector.innerHTML = `<header class="task-detail-header">
    <h2 id="taskDetailsHeading" tabindex="-1">${escHTML(title)}</h2>
    <button type="button" class="task-close" data-task-command="dismiss" aria-label="关闭任务详情">×</button>
  </header>
  <form id="taskDetails">
    <fieldset${editable ? '' : ' disabled'}>
      <div class="task-fields">
        ${taskSelect('urgency', '紧急程度', [['', '未设置'], ['high', '紧急'], ['low', '不紧急']], task.urgency)}
        ${taskSelect('importance', '重要程度', [['', '未设置'], ['high', '重要'], ['low', '不重要']], task.importance)}
        ${taskSelect('priority', '优先级', taskPriorities, task.priority)}
        <label>截止日期<input type="date" name="deadline" value="${task.deadline}"></label>
      </div>
    </fieldset>
    <footer class="task-detail-actions">
      <div class="task-action-row">
        ${source ? '<button type="button" class="task-quiet" data-task-command="source">定位原文 ↗</button>' : ''}
        ${editable ? '<button type="button" class="task-quiet" data-task-command="request-delete">删除任务</button>' : ''}
        ${editable ? '<button type="submit" class="task-primary">保存任务</button>' : ''}
      </div>
      ${editable ? `<div class="task-delete-confirm" role="group" aria-label="确认删除任务" hidden>
        <p>删除此任务？${source ? '笔记原文会保留。' : ''}</p>
        <div><button type="button" data-task-command="cancel-delete">取消</button>
          <button type="button" class="task-primary" data-task-command="confirm-delete">确认删除</button></div>
      </div>` : ''}
    </footer>
  </form>`;
}

function openTaskInspector(id, field) {
  const task = taskStore.tasks.find(item => item.id === id);
  if (!task) return;
  activeTaskId = id;
  renderTaskInspector(task);
  if (!taskInspector.open) taskInspector.showModal();
  const control = taskInspector.querySelector('form').elements.namedItem(field || 'urgency');
  (control && !control.matches(':disabled') ? control : document.getElementById('taskDetailsHeading')).focus({ preventScroll: true });
}

function openTaskCenter(id = null) {
  if (!syncReady) return;
  if (!taskCenter.open) {
    taskView = 'board';
    taskCalendarDay = new Date();
    taskFeedback.textContent = taskPanelFeedback.textContent = '';
    taskSelectionAction.hidden = true;
    renderTaskView();
    taskCenter.showModal();
    taskViewBody.parentElement.scrollTop = 0;
    taskHeading.focus();
  }
  if (id) openTaskInspector(id);
}

function closeTaskCenter() {
  if (taskInspector.open) taskInspector.close();
  taskCenter.close();
  taskPanelFeedback.textContent = '';
}

function focusTaskCard(id) {
  (taskViewBody.querySelector(`.task-card-title[data-task-open="${id}"]`) || taskNav.find(button => button.dataset.taskView === taskView))
    ?.focus({ preventScroll: true });
}

function revealTaskSource(source, placeCaret = false) {
  if (!source) return;
  closeTaskCenter();
  const folded = source.closest('.folded-block');
  if (folded && taskCanEdit()) setBlocksFolded([folded], false);
  const target = source.getClientRects().length ? source : folded;
  target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  target?.animate([{ outline: '2px solid gray', outlineOffset: '3px' },
    { outline: '2px solid transparent', outlineOffset: '3px' }], { duration: 1000 });
  if (placeCaret && target === source && editorHost().isContentEditable) {
    doc.focus({ preventScroll: true });
    placeCursorInBlock(source);
    rememberEditorSelection();
  }
}

function saveTaskDetails(form) {
  if (!taskCanEdit()) return;
  const task = taskStore.tasks.find(item => item.id === activeTaskId);
  if (!task) return;
  const data = new FormData(form);
  taskInspector.close();
  if (changeTasks(() => Object.assign(task, {
    priority: data.get('priority'), importance: data.get('importance'), urgency: data.get('urgency'),
    deadline: taskDate(data.get('deadline')), updatedAt: new Date().toISOString(),
  }))) {
    focusTaskCard(task.id);
    showTaskFeedback('任务属性已保存');
  }
}

function showTaskDeleteConfirmation(show) {
  const confirm = taskInspector.querySelector('.task-delete-confirm');
  if (!confirm) return;
  taskInspector.querySelector('.task-action-row').hidden = show;
  confirm.hidden = !show;
  const command = show ? 'cancel-delete' : 'request-delete';
  taskInspector.querySelector(`[data-task-command="${command}"]`).focus();
}

taskCenter.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { taskView: nextView, taskOpen, taskField, taskMove, taskId, taskMonth, taskDate: date, taskCommand } = button.dataset;
  if (nextView) {
    taskView = nextView;
    renderTaskView();
    taskViewBody.parentElement.scrollTop = 0;
  } else if (taskOpen) {
    openTaskInspector(taskOpen, taskField);
  } else if (taskMove) {
    const task = taskStore.tasks.find(item => item.id === taskId);
    if (moveBoardTask(task, taskMove)) {
      focusTaskCard(taskId);
      showTaskFeedback(taskLaneNames[taskMove] + ' · ' + task.title);
    }
  } else if (taskMonth !== undefined) {
    const offset = Number(taskMonth);
    taskCalendarDay = offset ? shiftCalendarMonth(taskCalendarDay, offset) : new Date();
    renderTaskView();
    taskViewBody.querySelector(`[data-task-month="${taskMonth}"]`)?.focus({ preventScroll: true });
  } else if (date) {
    taskCalendarDay = new Date(date + 'T12:00:00');
    renderTaskView();
    taskViewBody.querySelector(`[data-task-date="${date}"]`)?.focus({ preventScroll: true });
  } else if (taskCommand === 'close') {
    closeTaskCenter();
  } else if (taskCommand === 'writing') {
    revealTaskSource(taskWrittenSource(calendarDateKey(taskCalendarDay)));
  }
});

taskViewBody.addEventListener('keydown', event => {
  if (!event.target.matches('[data-task-date]')) return;
  const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const shift = offsets[event.key];
  if (!shift) return;
  event.preventDefault();
  taskCalendarDay = shiftCalendarDay(taskCalendarDay, shift);
  renderTaskView();
  taskViewBody.querySelector('[data-task-date][aria-pressed="true"]')?.focus({ preventScroll: true });
});

function assignTaskQuadrant(id, quadrant) {
  const task = taskStore.tasks.find(item => item.id === id);
  if (!moveTaskQuadrant(task, quadrant)) return;
  focusTaskCard(id);
  showTaskFeedback(task.title + '已移到「' + TASK_QUADRANTS[quadrant].label + '」');
}

function clearTaskDrag() {
  draggedTaskId = null;
  taskTouchDrag = null;
  taskViewBody.querySelector('.task-dragging')?.classList.remove('task-dragging');
  taskViewBody.querySelector('.task-drop-target')?.classList.remove('task-drop-target');
}

function highlightTaskDropTarget(cell) {
  const prior = taskViewBody.querySelector('.task-drop-target');
  if (prior === cell) return;
  prior?.classList.remove('task-drop-target');
  cell?.classList.add('task-drop-target');
}

taskViewBody.addEventListener('dragstart', event => {
  const card = event.target.closest('[data-task-drag]');
  if (!card || !taskCanEdit()) return;
  if (taskTouchDrag) {
    event.preventDefault();
    return;
  }
  draggedTaskId = card.dataset.taskDrag;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', draggedTaskId);
  card.classList.add('task-dragging');
});
taskViewBody.addEventListener('dragover', event => {
  const cell = event.target.closest('[data-task-quadrant]');
  if (!cell || !draggedTaskId) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  highlightTaskDropTarget(cell);
});
taskViewBody.addEventListener('dragleave', event => {
  const cell = event.target.closest('[data-task-quadrant]');
  if (cell && !cell.contains(event.relatedTarget)) cell.classList.remove('task-drop-target');
});
taskViewBody.addEventListener('drop', event => {
  const cell = event.target.closest('[data-task-quadrant]');
  if (!cell || !draggedTaskId) return;
  event.preventDefault();
  const id = draggedTaskId;
  clearTaskDrag();
  assignTaskQuadrant(id, cell.dataset.taskQuadrant);
});
taskViewBody.addEventListener('dragend', clearTaskDrag);

function taskQuadrantAtPointer(event) {
  return document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-task-quadrant]');
}

taskViewBody.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch' || !event.isPrimary || !taskCanEdit()) return;
  const grip = event.target.closest('.task-drag-grip');
  const card = grip?.closest('[data-task-drag]');
  if (!card) return;
  event.preventDefault();
  grip.setPointerCapture(event.pointerId);
  taskTouchDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, card };
});

taskViewBody.addEventListener('pointermove', event => {
  if (event.pointerId !== taskTouchDrag?.pointerId) return;
  const { x, y, card } = taskTouchDrag;
  if (!draggedTaskId && Math.hypot(event.clientX - x, event.clientY - y) < 8) return;
  draggedTaskId = card.dataset.taskDrag;
  card.classList.add('task-dragging');
  highlightTaskDropTarget(taskQuadrantAtPointer(event));
});

taskViewBody.addEventListener('pointerup', event => {
  if (event.pointerId !== taskTouchDrag?.pointerId) return;
  const cell = taskQuadrantAtPointer(event);
  const id = draggedTaskId;
  clearTaskDrag();
  if (id && cell) assignTaskQuadrant(id, cell.dataset.taskQuadrant);
});

taskViewBody.addEventListener('lostpointercapture', event => {
  if (event.pointerId === taskTouchDrag?.pointerId) clearTaskDrag();
});

taskInspector.addEventListener('click', event => {
  const command = event.target.closest('button')?.dataset.taskCommand;
  switch (command) {
    case 'dismiss': taskInspector.close(); break;
    case 'source': revealTaskSource(taskSourceBlocks().get(activeTaskId), true); break;
    case 'request-delete': showTaskDeleteConfirmation(true); break;
    case 'cancel-delete': showTaskDeleteConfirmation(false); break;
    case 'confirm-delete':
      if (!deleteTask(activeTaskId)) return;
      taskInspector.close();
      taskHeading.focus();
      showTaskFeedback('已删除任务');
      break;
  }
});
taskInspector.addEventListener('cancel', event => {
  if (!taskInspector.querySelector('.task-delete-confirm:not([hidden])')) return;
  event.preventDefault();
  showTaskDeleteConfirmation(false);
});
taskInspector.addEventListener('input', event => {
  if (event.target.form) event.target.form.dataset.dirty = '';
});
taskInspector.addEventListener('submit', event => {
  event.preventDefault();
  saveTaskDetails(event.target);
});
taskCenter.addEventListener('cancel', event => {
  event.preventDefault();
  closeTaskCenter();
});
taskCenter.addEventListener('close', clearTaskDrag);

function updateTaskCenter() {
  taskTrigger.disabled = !syncReady;
  if (syncReady) taskTrigger.removeAttribute('title');
  else taskTrigger.title = '连接日记后可打开任务';
  if (!taskCenter.open) return;
  if (!syncReady) {
    closeTaskCenter();
    return;
  }
  renderTaskView();
  if (!taskInspector.open) return;
  const task = taskStore.tasks.find(item => item.id === activeTaskId);
  if (!task) taskInspector.close();
  else if (!taskCanEdit() || !taskInspector.querySelector('form[data-dirty]')) renderTaskInspector(task);
}

document.addEventListener('gravilog:tasks', updateTaskCenter);
