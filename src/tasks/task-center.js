const taskCenter = document.getElementById('taskCenter');
const taskTrigger = document.getElementById('taskTrigger');
const taskViewTitle = document.getElementById('taskViewTitle');
const taskViewBody = document.getElementById('taskViewBody');
const taskInspector = document.getElementById('taskInspector');
const taskFeedback = document.getElementById('taskFeedback');
const taskPanelFeedback = document.getElementById('taskPanelFeedback');
const taskNav = Array.from(taskCenter.querySelectorAll('[data-task-view]'));
const taskBoardStates = ['ready', 'doing', 'blocked', 'review', 'done', 'someday', 'cancelled'];
const taskFocusLimit = 2;
let taskView = 'home';
let taskPlannerWeek = taskWeek(todayStr());
let activeTaskId = null;
let taskFeedbackTimer;

function showTaskFeedback(message) {
  clearTimeout(taskFeedbackTimer);
  const target = taskCenter.open ? taskPanelFeedback : taskFeedback;
  taskFeedback.textContent = taskPanelFeedback.textContent = '';
  target.textContent = message;
  taskFeedbackTimer = setTimeout(() => { target.textContent = ''; }, 2600);
}

function taskShiftDate(day, days) {
  return calendarDateKey(shiftCalendarDay(new Date(day + 'T12:00:00'), days));
}

function taskShortDate(day) {
  return day.replace(/^\d{4}-0?/, '').replace(/-0?/, '/');
}

function taskHours(minutes) {
  return Number(((minutes || 0) / 60).toFixed(2));
}

function taskCard(task, { showState = true, allocation } = {}) {
  const urgency = { high: '紧急', low: '不紧急' }[task.urgency];
  const details = [
    showState && TASK_STATES[task.status],
    task.deadline && '截止 ' + taskShortDate(task.deadline),
    task.plannedDate && '计划 ' + taskShortDate(task.plannedDate),
    allocation != null && '本周 ' + taskHours(allocation) + ' 小时',
  ].filter(Boolean);
  return `<button type="button" class="task-card" data-task-open="${task.id}" aria-pressed="${task.id === activeTaskId}">
    <span class="task-card-heading">
      <span class="task-card-title">${escHTML(task.title)}</span>
      ${task.priority || urgency ? `<span class="task-indicators">
        ${task.priority ? `<span class="task-priority-chip" data-priority="${task.priority}">P${task.priority}</span>` : ''}
        ${urgency ? `<span class="task-urgency-chip" data-urgency="${task.urgency}">${urgency}</span>` : ''}
      </span>` : ''}
    </span>
    ${task.nextAction ? `<span class="task-next">下一步 · ${escHTML(task.nextAction)}</span>` : ''}
    ${details.length ? `<span class="task-meta">${details.join('　·　')}</span>` : ''}
  </button>`;
}

function taskGroup(name, tasks, { hint = '', empty = '暂无任务', showState, week } = {}) {
  return `<section class="task-group">
    <h4>${name}${tasks.length ? ` <span>${tasks.length}</span>` : ''}</h4>
    ${hint ? `<p class="task-hint">${hint}</p>` : ''}
    ${tasks.length ? tasks.map(task => taskCard(task, { showState, allocation: week && task.allocations[week] })).join('') :
    `<p class="task-empty">${empty}</p>`}
  </section>`;
}

function taskHome(tasks) {
  const today = todayStr();
  const upcoming = taskShiftDate(today, 7);
  const deadlines = tasks.filter(task => taskIsOpen(task) && task.deadline && task.deadline <= upcoming)
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  const focus = tasks.filter(task => task.status === 'doing');
  const todayTasks = tasks.filter(task => taskIsOpen(task) && task.plannedDate === today && task.status !== 'doing');
  return `<div class="task-grid">
    ${taskGroup('当前焦点', focus, { hint: `同时进行 ${focus.length} / ${taskFocusLimit}`, empty: '可以从看板选择一项任务开始' })}
    ${taskGroup('今日计划', todayTasks, { empty: '今天还没有安排' })}
    ${taskGroup('已逾期', deadlines.filter(task => task.deadline < today))}
    ${taskGroup('未来七天到期', deadlines.filter(task => task.deadline >= today))}
  </div>`;
}

function taskInbox(tasks) {
  return `<form class="task-capture" id="taskCapture">
    <input name="title" aria-label="任务名称" placeholder="记下一件要做的事" required ${taskCanEdit() ? '' : 'disabled'}>
    <button class="task-primary" ${taskCanEdit() ? '' : 'disabled'}>添加</button>
  </form>
  ${taskGroup('待整理', tasks.filter(task => task.status === 'inbox'), {
    showState: false, empty: '也可以从笔记中选中无序列表的一级条目，再转为任务',
  })}`;
}

function taskPriority(tasks) {
  const open = tasks.filter(taskIsOpen);
  return `<div class="task-grid">
    ${Object.entries(TASK_QUADRANTS).map(([key, [name, hint]]) => taskGroup(name, open.filter(task => taskQuadrant(task) === key), { hint })).join('')}
  </div>
  ${taskGroup('未评估', open.filter(task => !taskQuadrant(task)), { empty: '所有待处理任务均已评估' })}`;
}

function taskBoard(tasks) {
  const doing = tasks.filter(task => task.status === 'doing').length;
  return `<p class="task-hint task-wip">同时进行 ${doing} / ${taskFocusLimit}${doing > taskFocusLimit ? ' · 超过建议数量' : ''}</p>
    <div class="task-board">${taskBoardStates.map(status => taskGroup(TASK_STATES[status],
      tasks.filter(task => task.status === status), { showState: false })).join('')}</div>`;
}

function taskPlanner(tasks) {
  const week = taskPlannerWeek;
  const cap = taskStore.weeks[week] || TASK_CAPACITY;
  const budget = Math.round(cap.minutes * (100 - cap.buffer) / 100);
  const allocated = tasks.filter(task => task.status !== 'cancelled' && task.allocations[week]);
  const used = allocated.reduce((sum, task) => sum + task.allocations[week], 0);
  const remaining = budget - used;
  return `<div class="task-week-nav">
    <button type="button" data-task-week="-7" aria-label="上一周">‹</button>
    <strong>${week} 至 ${taskShiftDate(week, 6)}</strong>
    <button type="button" data-task-week="7" aria-label="下一周">›</button>
    <button type="button" data-task-week="0">本周</button>
  </div>
  <section class="task-budget">
    <form id="taskCapacity">
      <fieldset ${taskCanEdit() ? '' : 'disabled'}>
        <label>周容量（小时）<input type="number" name="hours" min="0" max="168" step="any" value="${taskHours(cap.minutes)}" required></label>
        <label>预留缓冲（%）<input type="number" name="buffer" min="0" max="100" value="${cap.buffer}" required></label>
        <button>保存容量</button>
      </fieldset>
    </form>
    <dl>
      <div><dt>可安排</dt><dd>${taskHours(budget)} 小时</dd></div>
      <div><dt>已分配</dt><dd>${taskHours(used)} 小时</dd></div>
      <div><dt>${remaining < 0 ? '已超出' : '剩余'}</dt><dd class="${remaining < 0 ? 'task-over' : ''}">${taskHours(Math.abs(remaining))} 小时</dd></div>
    </dl>
  </section>
  ${taskGroup('已分配', allocated, { week, empty: '在任务详情中为这一周分配时间' })}
  ${taskGroup('可安排', tasks.filter(task => taskIsOpen(task) && !task.allocations[week] &&
    !['inbox', 'someday'].includes(task.status)))}
  `;
}

const taskViews = { home: taskHome, inbox: taskInbox, priority: taskPriority, planner: taskPlanner, board: taskBoard };

function renderTaskView() {
  for (const button of taskNav) {
    if (button.dataset.taskView === taskView) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  const tasks = taskStore.tasks;
  const sources = taskSourceBlocks();
  taskViewTitle.textContent = taskNav.find(button => button.dataset.taskView === taskView).firstChild.textContent.trim();
  const inbox = tasks.filter(task => task.status === 'inbox').length;
  document.getElementById('taskInboxCount').textContent = inbox || '';
  taskCenter.querySelector('[data-task-command="capture"]').hidden = !taskCanEdit();
  taskViewBody.innerHTML = taskViews[taskView](tasks.map(task => ({ ...task, title: liveTaskTitle(task, sources) })));
}

function taskSelect(name, label, values, value) {
  return `<label>${label}<select name="${name}">
    ${Object.entries(values).map(([key, title]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${title}</option>`).join('')}
  </select></label>`;
}

function renderTaskInspector({ focus = false } = {}) {
  const task = taskStore.tasks.find(item => item.id === activeTaskId);
  taskInspector.hidden = !task;
  taskCenter.classList.toggle('has-inspector', Boolean(task));
  if (!task) {
    taskInspector.replaceChildren();
    return;
  }
  const sources = taskSourceBlocks();
  const linked = sources.has(task.id);
  const notes = linked ? taskBlockNotes(sources.get(task.id)) : task.notes;
  const editable = taskCanEdit();
  const week = taskView === 'planner' ? taskPlannerWeek : taskWeek(todayStr());
  const quadrants = Object.fromEntries(Object.entries(TASK_QUADRANTS).map(([key, [name]]) => [key, name]));
  taskInspector.innerHTML = `<header>
    <h3 tabindex="-1">任务详情</h3>
    <button type="button" class="task-close" data-task-command="dismiss" aria-label="关闭任务详情">×</button>
  </header>
  ${linked ? '<button type="button" class="task-source-link" data-task-command="source">定位原文 ↗</button>' : ''}
  <form id="taskDetails">
    <fieldset ${editable ? '' : 'disabled'}>
      <label>任务名称<input name="title" value="${escAttr(liveTaskTitle(task, sources))}" ${linked ? 'readonly' : 'required'}></label>
      <div class="task-fields">
        ${taskSelect('status', '状态', TASK_STATES, task.status)}
        ${taskSelect('category', '任务类别', { '': '未分类', ...TASK_KINDS }, task.category)}
        ${taskSelect('quadrant', '重要性与紧急度', { '': '未评估', ...quadrants }, taskQuadrant(task))}
        ${taskSelect('priority', '优先级', { '': '未设置', 0: 'P0', 1: 'P1', 2: 'P2', 3: 'P3' }, task.priority)}
        <label>截止日期<input type="date" name="deadline" value="${task.deadline}"></label>
        <label>计划执行日期<input type="date" name="plannedDate" value="${task.plannedDate}"></label>
        <label>预计总耗时（小时）<input type="number" name="estimate" min="0" max="168" step="any" value="${taskHours(task.estimatedMinutes) || ''}"></label>
        <label>当周分配（小时）<input type="number" name="allocation" min="0" max="168" step="any" value="${taskHours(task.allocations[week]) || ''}" aria-describedby="taskAllocationWeek"></label>
      </div>
      <p class="task-hint task-allocation-week" id="taskAllocationWeek">分配至 ${week} 这一周</p>
      <label>下一步行动<textarea name="nextAction" rows="2">${escHTML(task.nextAction)}</textarea></label>
    </fieldset>
  </form>
  ${notes.length ? `<section class="task-inspector-notes">
    <h4>开展备注</h4>
    <ul>${notes.map(note => `<li style="--note-indent:${Math.min(note.depth - 1, 5)}">${escHTML(note.text)}</li>`).join('')}</ul>
  </section>` : ''}
  ${editable ? `<footer class="task-inspector-actions">
    <div class="task-action-row">
      <button type="button" class="task-danger" data-task-command="request-delete">删除任务</button>
      <button type="submit" class="task-primary" form="taskDetails">保存任务</button>
    </div>
    <div class="task-delete-confirm" role="group" aria-label="确认删除任务" hidden>
      <p>删除此任务？${linked ? '笔记原文会保留。' : ''}</p>
      <div>
        <button type="button" data-task-command="cancel-delete">取消</button>
        <button type="button" class="task-danger" data-task-command="confirm-delete">确认删除</button>
      </div>
    </div>
  </footer>` : ''}`;
  taskInspector.querySelector('form').dataset.week = week;
  if (focus) taskInspector.querySelector('h3').focus({ preventScroll: true });
}

function openTaskCenter(id = null) {
  activeTaskId = id;
  if (!taskCenter.open) {
    taskView = 'home';
    taskPlannerWeek = taskWeek(todayStr());
    renderTaskView();
    renderTaskInspector();
    taskCenter.showModal();
    if (id) taskInspector.querySelector('h3')?.focus();
    else taskViewTitle.focus();
  } else {
    renderTaskView();
    renderTaskInspector({ focus: Boolean(id) });
  }
}

function switchTaskView(view) {
  taskView = view;
  if (matchMedia('(max-width: 680px)').matches) activeTaskId = null;
  renderTaskView();
  if (!activeTaskId || !taskInspector.querySelector('form[data-dirty]')) renderTaskInspector();
}

function jumpToTaskSource() {
  const source = taskSourceBlocks().get(activeTaskId);
  if (!source) return;
  taskCenter.close();
  const folded = source.closest('.folded-block');
  if (folded && taskCanEdit()) setBlocksFolded([folded], false);
  const target = source.getClientRects().length ? source : folded;
  target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  target?.animate([{ outline: '2px solid #aaa18d', outlineOffset: '3px' },
    { outline: '2px solid transparent', outlineOffset: '3px' }], { duration: 1000 });
  if (target === source && doc.isContentEditable) {
    doc.focus({ preventScroll: true });
    const selection = window.getSelection();
    const range = taskBlockTextRange(source);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

function saveTaskDetails(form, data) {
  const task = taskStore.tasks.find(item => item.id === activeTaskId);
  const title = data.get('title')?.trim() || (form.elements.title.readOnly ? task?.title : '');
  if (!task || !title) return;
  const week = form.dataset.week;
  const minutes = taskMinutes(Number(data.get('allocation')) * 60);
  const quadrant = TASK_QUADRANTS[data.get('quadrant')] || [];
  const status = data.get('status');
  delete form.dataset.dirty;
  changeTasks(() => {
    if (minutes) task.allocations[week] = minutes;
    else delete task.allocations[week];
    Object.assign(task, {
      title, category: data.get('category'), priority: data.get('priority'),
      importance: quadrant[2] || '', urgency: quadrant[3] || '',
      deadline: taskDate(data.get('deadline')), plannedDate: taskDate(data.get('plannedDate')),
      estimatedMinutes: taskMinutes(Number(data.get('estimate')) * 60),
      nextAction: data.get('nextAction').trim(),
    });
    setTaskStatus(task, status);
  });
  taskInspector.querySelector('h3')?.focus({ preventScroll: true });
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
  if (button.dataset.taskView) switchTaskView(button.dataset.taskView);
  if (button.dataset.taskOpen) openTaskCenter(button.dataset.taskOpen);
  if (button.dataset.taskWeek) {
    const offset = Number(button.dataset.taskWeek);
    taskPlannerWeek = offset ? taskShiftDate(taskPlannerWeek, offset) : taskWeek(todayStr());
    renderTaskView();
    taskViewBody.querySelector(`[data-task-week="${offset}"]`).focus();
    if (!taskInspector.querySelector('form[data-dirty]')) renderTaskInspector();
  }
  switch (button.dataset.taskCommand) {
    case 'close': taskCenter.close(); break;
    case 'capture':
      activeTaskId = null;
      renderTaskInspector();
      switchTaskView('inbox');
      taskViewBody.querySelector('input[name="title"]').focus();
      break;
    case 'dismiss': {
      const card = taskViewBody.querySelector(`[data-task-open="${activeTaskId}"]`);
      activeTaskId = null;
      renderTaskInspector();
      card?.setAttribute('aria-pressed', 'false');
      (card || taskViewTitle).focus();
      break;
    }
    case 'source': jumpToTaskSource(); break;
    case 'request-delete': showTaskDeleteConfirmation(true); break;
    case 'cancel-delete': showTaskDeleteConfirmation(false); break;
    case 'confirm-delete': {
      if (!deleteTask(activeTaskId)) break;
      activeTaskId = null;
      renderTaskInspector();
      taskViewTitle.focus();
      showTaskFeedback('已删除任务');
      break;
    }
  }
});

taskCenter.addEventListener('cancel', event => {
  if (!taskInspector.querySelector('.task-delete-confirm:not([hidden])')) return;
  event.preventDefault();
  showTaskDeleteConfirmation(false);
});
taskCenter.addEventListener('close', () => { taskPanelFeedback.textContent = ''; });

taskCenter.addEventListener('input', event => {
  if (event.target.form?.id === 'taskDetails') event.target.form.dataset.dirty = '';
});

taskCenter.addEventListener('submit', event => {
  event.preventDefault();
  if (!taskCanEdit()) return;
  const form = event.target;
  const data = new FormData(form);
  if (form.id === 'taskCapture') {
    const title = data.get('title').trim();
    if (!title) return;
    changeTasks(() => { taskStore.tasks.unshift(createTask(title)); });
    taskViewBody.querySelector('input[name="title"]').focus();
  }
  if (form.id === 'taskCapacity') {
    changeTasks(() => {
      taskStore.weeks[taskPlannerWeek] = {
        minutes: taskMinutes(Number(data.get('hours')) * 60),
        buffer: taskMinutes(data.get('buffer'), 100),
        updatedAt: new Date().toISOString(),
      };
    });
    taskViewBody.querySelector('#taskCapacity button').focus();
  }
  if (form.id === 'taskDetails') saveTaskDetails(form, data);
});

function updateTaskCenter() {
  taskTrigger.disabled = !syncReady;
  if (syncReady) taskTrigger.removeAttribute('title');
  else taskTrigger.title = '连接日记后可打开任务';
  if (!taskCenter.open) return;
  if (!syncReady) {
    taskCenter.close();
    return;
  }
  renderTaskView();
  if (!taskCanEdit() || !taskInspector.querySelector('form[data-dirty]')) renderTaskInspector();
}
document.addEventListener('gravilog:tasks', updateTaskCenter);
