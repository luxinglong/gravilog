const taskCenter = document.getElementById('taskCenter');
const taskTrigger = document.getElementById('taskTrigger');
const taskHeading = document.getElementById('taskHeading');
const taskViewBody = document.getElementById('taskViewBody');
const taskInspector = document.getElementById('taskInspector');
const taskFeedback = document.getElementById('taskFeedback');
const taskPanelFeedback = document.getElementById('taskPanelFeedback');
const taskNav = Array.from(taskCenter.querySelectorAll('[data-task-view]'));
const taskLaneNames = { ready: '待办', doing: '进行中', review: '待验收', done: '已完成', cancelled: '已取消' };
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

const taskGlyphs = {
  board: 'M3 4h18v16H3zM7.5 4v16M12 4v16M16.5 4v16',
  priority: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 15h1m4 0h1',
  search: 'M17 17l4 4M19 10.8a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  ready: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',
  doing: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6a6 6 0 0 1 0 12Z',
  review: 'M2 12Q6 5 12 5t10 7q-4 7-10 7T2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  done: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM7.8 12l2.7 2.7 5.8-6',
  cancelled: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9l6 6m0-6-6 6',
  send: 'M4 12h16m-7-7 7 7-7 7',
  start: 'M6.5 4.5v15l12-7.5Z',
  check: 'm4 12 5 5L20 6',
  back: 'M4 10h10a6 6 0 0 1 0 12h-3M10 4l-6 6 6 6',
  close: 'M6 6l12 12M18 6 6 18',
  flag: 'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
  grip: 'M9 5v.1m6-.1v.1M9 12v.1m6-.1v.1M9 19v.1m6-.1v.1',
  source: 'M13 4h7v7m0-7L10 14m-1-9H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
};
function taskIcon(name) {
  return `<svg class="task-icon task-icon-${name}" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="${name === 'grip' ? 3.7 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${taskGlyphs[name]}"/></svg>`;
}

// Each landscape has its own skyline, with a clear area at the left for the lane name.
const taskLandscapes = {
  ready: `
    <circle cx="235" cy="50" r="29" fill="#ffce76" opacity=".32"/>
    <circle cx="235" cy="50" r="21" fill="#ffb454"/>
    <path fill="#fff8e5" d="M178 45q8-4 14-3 10-13 22-1 16 0 21 4Zm78-12q8-4 13-3 9-11 18 0l18 3Z"/>
    <path opacity=".17" d="M0 88 63 72 89 78 133 63 151 69 198 53 248 66 293 49 320 50V112H0Z"/>
    <path opacity=".3" d="M0 86Q49 68 115 81T214 72Q258 53 320 72V112H0Z"/>
    <path opacity=".48" d="M0 89Q54 79 119 94T239 82Q281 66 320 65V112H0Z"/>
    <path fill="#fff4cd" d="M81 112Q86 100 178 95T202 81Q232 87 178 97T129 112Z"/>
    <path opacity=".72" d="M0 94Q65 91 105 112H0ZM171 112Q243 105 320 78V112Z"/>
    <g transform="translate(273 66)">
      <path fill="#fff6df" d="M-6 9v-9l6-5 6 5v9Z"/>
      <path d="M-9 1 0-7 4-4v-3h2v5l3 3H6L0-4-6 1ZM-2 9V4h4v5Z"/>
    </g>`,
  doing: `
    <circle cx="265" cy="36" r="18" fill="#fffae6"/>
    <path opacity=".18" d="M0 100 57 79 92 85 136 64 148 67 176 47 204 67 222 57 252 69 298 40 320 56V112H0Z"/>
    <path opacity=".44" d="M95 105 156 76 175 62 186 61 204 44 212 43 226 26 246 46 253 48 281 76 320 84V112H95Z"/>
    <path opacity=".36" d="m226 26 20 20 7 2 28 28 39 8v28h-81l-20-31 11-9-12-15 10-10Z"/>
    <path fill="#fff" opacity=".92" d="m186 61 18-17 8-1 14-17 20 20 7 2 10 10-17-8-5 2-13-13 5 14-8-4-8 11-1-8-16 10 5-9Z"/>
    <path stroke="currentColor" stroke-width="1.6" d="M226 27V10"/>
    <path fill="#e9674e" d="M227 10q6-3 15 1l-4 3 4 3q-7-3-15 0Z"/>
    <path opacity=".45" d="M0 85Q43 76 105 91L142 88 169 78 202 89 245 69 269 75 320 57V112H0Z"/>
    <path opacity=".74" d="M0 99Q46 86 113 104T233 96L320 76V112H0Z"/>`,
  review: `
    <path opacity=".45" fill="#fff" d="M237 39 182 33 162 64 237 42Z"/>
    <circle cx="277" cy="28" r="13" fill="#fff6db"/>
    <circle cx="282" cy="24" r="12" fill="var(--sky)"/>
    <path opacity=".16" d="M0 79 55 69 95 77 148 58 183 72 208 62 243 76 307 51 320 57V112H0Z"/>
    <path opacity=".32" d="M0 70Q38 70 92 82L136 74 166 77 190 72 231 83 320 67V112H0Z"/>
    <path fill="var(--sky)" d="M0 81H320V112H0Z"/>
    <path opacity=".25" d="M0 81H320V112H0Z"/>
    <path opacity=".7" fill="#fff" d="M100 86H237L163 89 213 91 129 94 182 96 83 99 141 95 84 92 152 89ZM187 100h48l-31 2Z"/>
    <path d="M232 75 236 46H246L250 75Z" fill="#fff6e9"/>
    <path opacity=".78" d="M234 62h14l1 6h-16Zm1-12h12l1 6h-14Zm-3-7h18v4h-18Zm2-7 7-7 7 7Zm2 0h10v7h-10Z"/>
    <path fill="#ffe7a0" d="M238 37h6v6h-6Z"/>
    <path opacity=".8" d="M186 86 207 81 215 75 233 71 248 72 263 79 283 77 320 69V112H235L265 99 247 94 268 88Z"/>
    <path opacity=".56" d="M0 91 54 96 106 112H0ZM180 112 252 106 320 85V112Z"/>`,
  done: `
    <circle cx="229" cy="43" r="16" fill="#fff9df"/>
    <path opacity=".18" d="M0 67 72 58 108 63 161 45 190 55 214 49 251 61 290 35 320 47V112H0Z"/>
    <path opacity=".33" d="M0 60 51 59 104 73 147 63 183 68 217 59 244 66 280 52 320 58V112H0Z"/>
    <path opacity=".49" d="M0 69Q57 62 152 80H0ZM249 78 281 65 320 54V78Z"/>
    <path fill="var(--sky)" d="M0 78H320V112H0Z"/>
    <path opacity=".28" d="M0 78H320V112H0Z"/>
    <path fill="#fff" opacity=".76" d="M86 81H257L149 84 230 87 171 90 250 92 115 98 199 93 115 90 174 87ZM155 101h72l-35 2Z"/>
    <path d="M202 85h37l-7 5h-24Z"/>
    <path stroke="currentColor" stroke-width="1.4" d="M221 84V50"/>
    <path fill="#fffdf3" d="M219 51V82H201Q215 68 219 51ZM224 58Q234 70 237 82H224Z"/>
    <path opacity=".82" d="M0 84Q73 90 127 112H0ZM210 112 290 96 320 84V112Z"/>`,
};

function taskLandscape(lane) {
  const trees = Array.from({ length: 15 }, (_, i) => {
    const x = 267 + i * 4;
    const y = (lane === 'ready' ? 99 : 105) - i * 1.3;
    const height = (i + 4) * (.55 + (i * 17 % 11) / 8);
    return `<path transform="translate(${x} ${y}) scale(${height/20})" d="M0-20 3-12H1L4-7H2L5 0H-5L-2-7H-4L-1-12H-3Z"/>`;
  }).join('');
  return `<svg viewBox="0 0 320 112" class="task-landscape" aria-hidden="true" preserveAspectRatio="none" fill="currentColor">
    ${taskLandscapes[lane]}<g opacity=".9">${trees}</g>
    <path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5" d="M186 27q4 0 6 3 2-4 7-4m4-9q3 0 5 2 2-3 5-3m-9 16q2 0 4 2 2-3 4-3"/>
  </svg>`;
}

const taskSearch = document.getElementById('taskSearch');
taskSearch.parentElement.insertAdjacentHTML('afterbegin', taskIcon('search'));
for (const tab of taskNav) tab.insertAdjacentHTML('afterbegin', taskIcon(tab.dataset.taskView));
taskSearch.addEventListener('input', renderTaskView);
taskSearch.addEventListener('keydown', event => {
  if (event.key === 'Escape' && taskSearch.value) {
    event.preventDefault();
    taskSearch.value = '';
    renderTaskView();
  }
});

function taskMoveButton(task, status, label, glyph, { primary = false, disabled = false } = {}) {
  const hint = disabled ? '进行中已满，请先提交验收、完成或退回待办' : '';
  return `<button type="button" class="${primary ? 'task-primary' : 'task-quiet'}" data-task-move="${status}"
    data-task-id="${task.id}" aria-label="${label}，${escAttr(task.title)}"${disabled ? ' disabled' : ''}${hint ? ' title="'+hint+'"' : ''}>
    ${taskIcon(glyph)}${label}</button>`;
}

function taskBoardActions(task, lane, full) {
  if (lane === 'ready') return taskMoveButton(task, 'doing', '开始', 'start', { disabled: full });
  if (lane === 'doing') {
    return taskMoveButton(task, 'ready', '退回待办', 'back')
      + taskMoveButton(task, 'done', '直接完成', 'check')
      + taskMoveButton(task, 'review', '提交验收', 'send', { primary: true });
  }
  if (lane === 'review') {
    return taskMoveButton(task, 'doing', '退回修改', 'back', { disabled: full })
      + taskMoveButton(task, 'done', '验收通过', 'check', { primary: true });
  }
  return taskMoveButton(task, 'ready', '重新打开', 'back');
}

function taskCard(task, today, { lane, full = false, calendar = false, quadrantMode = false } = {}) {
  const {label: deadline, tone} = taskDeadline(task,today);
  const priority = task.priority ? 'P' + task.priority : '';
  const priorityChip = priority ? 'task-chip task-priority-chip task-priority-' + task.priority : '';
  const editable = taskCanEdit();
  const draggable = editable && (quadrantMode || (lane && lane !== 'cancelled'));
  const actions = lane && editable ? taskBoardActions(task,lane,full) : '';
  const status = taskBoardState(task);
  const muted = status === 'done' || status === 'cancelled';
  const fieldAction = editable ? '设置' : '查看';
  const edit = (field,label,text,classes) => `<button type="button" class="task-field-control ${classes}"
    data-task-open="${task.id}" data-task-field="${field}" aria-label="${label}，${escAttr(task.title)}">${text}</button>`;
  const tags = [
    calendar && `<span class="task-inline-state" data-state="${status}">${taskIcon(status)}${taskLaneNames[status]}</span>`,
    priority && `<span class="${priorityChip}">${taskIcon('flag')}${priority}</span>`,
    task.urgency === 'high' && '<span class="task-chip task-urgent">紧急</span>',
    task.importance === 'high' && '<span class="task-chip task-important">重要</span>',
  ].filter(Boolean).join('');
  let date = '';
  if (status === 'done' && task.completedAt) {
    const when = new Date(task.completedAt);
    if (Number.isFinite(+when)) {
      const key = calendarDateKey(when);
      date = `<span class="task-date task-completed">${taskIcon('done')}${key === today ? '今天' : taskShortDate(key)}完成</span>`;
    }
  } else if (!muted && task.deadline) {
    date = `<span class="task-date ${tone}">${taskIcon('calendar')}${deadline}</span>`;
  }
  const separateActions = lane === 'doing' || lane === 'review';
  const inlineTags = lane === 'ready' && !date && tags && actions;
  const meta = (muted || inlineTags ? '' : tags) + (separateActions ? date : '');
  const footerInfo = inlineTags ? `<div class="task-meta">${tags}</div>` : separateActions ? '' : date;
  const fields = quadrantMode ? [
    edit('deadline', fieldAction+'截止日期', taskIcon('calendar')+deadline, tone),
    edit('priority', fieldAction+'优先级', taskIcon('flag')+(priority ? '优先级 '+priority : '未设优先级'),priorityChip)
  ].join('') : '';
  return `<article class="task-card${muted ? ' task-card-muted' : ''}"${draggable
    ? ` draggable="true" data-task-drag="${task.id}"` : ''}>
    <div class="task-card-heading">
      ${draggable ? '<span class="task-drag-grip" aria-hidden="true" title="'+(lane ? '上下拖动排序，或拖到其他状态列' : '拖动到其他象限')+'">'+taskIcon('grip')+'</span>' : ''}
      <button type="button" class="task-card-title" data-task-open="${task.id}">${escHTML(task.title)}</button>
    </div>
    ${fields || meta ? `<div class="task-meta">${fields || meta}</div>` : ''}
    ${!quadrantMode && (footerInfo || actions) ? `<div class="task-card-foot">${footerInfo}${actions ? '<div class="task-card-actions">'+actions+'</div>' : ''}</div>` : ''}
  </article>`;
}

function taskLaneEntries(tasks, lane, today) {
  const entries = tasks.filter(task => taskBoardState(task) === lane);
  const order = taskStore.boardOrder[lane];
  const remaining = new Map(entries.map(task => [task.id, task]));
  const ordered = (order?.ids || []).map(id => remaining.get(id)).filter(Boolean);
  for (const task of ordered) remaining.delete(task.id);
  // New completions stay at the top. Other incoming cards follow the manual order.
  const incoming = Array.from(remaining.values());
  if (lane === 'done') return incoming.sort((a, b) => b.completedAt.localeCompare(a.completedAt)).concat(ordered);
  return ordered.concat(lane === 'doing' ? incoming : sortTasksForAction(incoming, today));
}

function taskBoard(tasks, today, allTasks = tasks) {
  // A search hides cards, but never changes the number of occupied slots.
  const busy = taskWipCount(allTasks);
  const full = busy >= TASK_WIP_LIMIT;
  const toRelease = busy - TASK_WIP_LIMIT + 1;
  const wipMessage = toRelease > 1
    ? `已超出上限，需先移出 ${toRelease} 项才能开始新任务。`
    : '进行中已满，提交验收或完成可释放名额。';
  const wip = `<span class="task-wip" title="最多同时进行 ${TASK_WIP_LIMIT} 项，待验收不占名额">
    <span class="task-wip-slots" aria-hidden="true">${Array.from({ length: TASK_WIP_LIMIT }, (_, i) =>
      `<i${i < busy ? ' data-filled' : ''}></i>`).join('')}</span>
    WIP ${busy}/${TASK_WIP_LIMIT}</span>`;
  const groups = [
    ['ready', '在日记中选中无序列表文字，点「加入任务」'],
    ['doing', '拖入待办任务，或点击「开始」'],
    ['review', '提交验收后，任务会出现在这里'],
    ['done', '已完成的任务会出现在这里'],
  ].map(([lane, empty]) => [lane, taskLaneEntries(tasks, lane, today), empty]);
  const cancelled = tasks.filter(task => task.status === 'cancelled');
  const archivedOpen = taskViewBody.querySelector('.task-archived')?.open;
  const filtering = !!taskSearch.value.trim();
  const editable = taskCanEdit();
  return `<div class="task-board">${groups.map(([lane, entries, empty]) => `<section class="task-lane" data-task-lane="${lane}"
    aria-label="${taskLaneNames[lane]}">
    <header class="task-group-heading">${taskLandscape(lane)}
      <h3>${taskIcon(lane)}${taskLaneNames[lane]}${lane === 'doing' && !filtering ? '' : `<span class="task-count">${entries.length}</span>`}</h3>
      ${lane === 'doing' ? wip : ''}</header>
    <div class="task-cards">${entries.length ? entries.map(task => taskCard(task, today, { lane, full })).join('')
      : `<p class="task-empty">${filtering ? '没有匹配的任务' : !editable ? '暂无任务' : empty}</p>`}</div>
    ${full && editable && lane === 'doing' ? `<p class="task-wip-message">${wipMessage}</p>` : ''}
    ${full && editable && lane === 'review' && entries.length ? '<p class="task-wip-message">进行中已满，暂时无法退回修改。</p>' : ''}
  </section>`).join('')}</div>${cancelled.length ? `<details class="task-archived"${archivedOpen || filtering ? ' open' : ''}>
    <summary>已取消（${cancelled.length}）</summary><div class="task-cards">
    ${cancelled.map(task => taskCard(task, today, { lane: 'cancelled' })).join('')}</div>
  </details>` : ''}`;
}

function taskPriority(tasks, today) {
  const pending = sortTasksForAction(tasks.filter(task => taskBoardState(task) === 'ready'), today);
  const empty = taskSearch.value.trim() ? '没有匹配的待办' : '暂无待办';
  const unassessed = pending.filter(task => !taskQuadrant(task));
  const cards = entries => entries.map(task => taskCard(task, today, { quadrantMode: true })).join('');
  const cells = Object.entries(TASK_QUADRANTS).map(([key, { label }]) => {
    const entries = pending.filter(task => taskQuadrant(task) === key);
    return `<section class="task-quadrant" data-task-quadrant="${key}" aria-label="${label}">
      <header class="task-group-heading"><h3><span class="task-quadrant-key" aria-hidden="true">${key.toUpperCase()}</span>${label}</h3><span class="task-count">${entries.length}</span></header>
      <div class="task-cards">${entries.length ? cards(entries) : '<p class="task-empty">'+empty+'</p>'}</div>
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
    <div class="task-month-grid"><header class="task-calendar-header"><h3>${start.getFullYear()} 年 ${start.getMonth() + 1} 月</h3>
      <div class="task-month-nav">
        <button type="button" data-task-month="-1" aria-label="上个月">${taskIcon('left')}</button>
        <button type="button" data-task-month="0">今天</button>
        <button type="button" data-task-month="1" aria-label="下个月">${taskIcon('right')}</button>
      </div></header>
    <div class="task-days">${calendarWeekdays.map(day => `<span class="task-weekday">${day}</span>`).join('')}${cells.join('')}</div>
    <div class="task-calendar-legend"><span><i class="task-writing-dot" aria-hidden="true"></i>有写作</span>
      <span><i class="task-day-count" aria-hidden="true">1</i> 当天到期的未完成任务</span></div></div>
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
  const calendar = taskView === 'calendar';
  taskSearch.parentElement.hidden = calendar;
  document.getElementById('taskToday').textContent = calendarDateFormat.format(new Date());
  const query = calendar ? '' : taskSearch.value.trim().toLocaleLowerCase();
  const visible = query ? tasks.filter(task => task.title.toLocaleLowerCase().includes(query)) : tasks;
  taskViewBody.innerHTML = views[taskView](visible, todayStr(), tasks);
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
    <div class="task-detail-title"><span class="task-detail-state" data-state="${taskBoardState(task)}">${taskIcon(taskBoardState(task))}${taskLaneNames[taskBoardState(task)]}</span>
    <h2 id="taskDetailsHeading" tabindex="-1">${escHTML(title)}</h2></div>
    <button type="button" class="task-close" data-task-command="dismiss" aria-label="关闭任务详情">${taskIcon('close')}</button>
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
        ${source ? `<button type="button" class="task-quiet" data-task-command="source">定位原文${taskIcon("source")}</button>` : ''}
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
    taskSearch.value = '';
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

function focusTaskCard(id, preventScroll = true) {
  (taskViewBody.querySelector(`.task-card-title[data-task-open="${id}"]`) || taskNav.find(button => button.dataset.taskView === taskView))
    ?.focus({ preventScroll });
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
  if (placeCaret && target === source && (typeof editorHost === 'function' ? editorHost() : doc).isContentEditable) {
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
    taskSearch.value = '';
    renderTaskView();
    taskViewBody.parentElement.scrollTop = 0;
  } else if (taskOpen) {
    openTaskInspector(taskOpen, taskField);
  } else if (taskMove) {
    // Keep keyboard focus visible when a move lands in another row of the board.
    assignTaskLane(taskId, taskMove, event.detail !== 0);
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

function assignTaskLane(id, lane, preventScroll = true) {
  const task = taskStore.tasks.find(item => item.id === id);
  if (!moveBoardTask(task, lane)) return;
  focusTaskCard(id, preventScroll);
  showTaskFeedback(taskLaneNames[lane] + ' · ' + task.title);
}

function assignTaskQuadrant(id, quadrant) {
  const task = taskStore.tasks.find(item => item.id === id);
  if (!moveTaskQuadrant(task, quadrant)) return;
  focusTaskCard(id);
  showTaskFeedback(task.title + '已移到「' + TASK_QUADRANTS[quadrant].label + '」');
}

const taskDropSelector = '[data-task-lane], [data-task-quadrant]';

function beginTaskDrag(card) {
  draggedTaskId = card.dataset.taskDrag;
  card.classList.add('task-dragging');
  if (taskView !== 'board') return;
  const task = taskStore.tasks.find(item => item.id === draggedTaskId);
  for (const lane of taskViewBody.querySelectorAll('[data-task-lane]')) {
    lane.dataset.taskDrop = taskBoardDropState(task, lane.dataset.taskLane);
  }
}

function clearTaskDrag() {
  if (taskTouchDrag) {
    cancelAnimationFrame(taskTouchDrag.frame);
    taskTouchDrag.preview?.remove();
    taskTouchDrag = null;
  }
  if (!draggedTaskId) return;
  draggedTaskId = null;
  taskViewBody.querySelector('.task-dragging')?.classList.remove('task-dragging');
  highlightTaskDropTarget(null);
  for (const lane of taskViewBody.querySelectorAll('[data-task-drop]')) delete lane.dataset.taskDrop;
}

// Use card midpoints so the marker and the final drop agree even after scrolling.
function taskInsertionAt(cell, y) {
  if (cell?.dataset.taskDrop !== 'origin') return null;
  const cards = Array.from(cell.querySelectorAll('[data-task-drag]'));
  const from = cards.findIndex(card => card.dataset.taskDrag === draggedTaskId);
  if (from < 0) return null;
  let low = 0, high = cards.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const rect = cards[mid].getBoundingClientRect();
    // A drop directly on another card's center takes its slot in either direction.
    if (y < rect.top + rect.height / 2 + (mid < from ? 2 : -2)) high = mid;
    else low = mid + 1;
  }
  if (low < from) return { card: cards[low], side: 'before' };
  if (low > from + 1) return { card: cards[low - 1], side: 'after' };
  return null;
}

function reorderTaskLane(cell, id, insertion) {
  const lane = cell.dataset.taskLane;
  const visible = Array.from(cell.querySelectorAll('[data-task-drag]'), card => card.dataset.taskDrag);
  const from = visible.indexOf(id);
  const to = visible.indexOf(insertion.card.dataset.taskDrag);
  if (from < 0 || to < 0 || from === to) return;
  visible.splice(from, 1);
  visible.splice(to, 0, id);
  // Only replace visible slots, leaving filtered-out tasks at their original positions.
  const slots = new Set(visible);
  let next = 0;
  const ids = taskLaneEntries(taskStore.tasks, lane, todayStr())
    .map(task => slots.has(task.id) ? visible[next++] : task.id);
  if (saveTaskLaneOrder(lane, ids)) {
    focusTaskCard(id);
    showTaskFeedback('已调整「' + taskLaneNames[lane] + '」顺序');
  }
}

function highlightTaskDropTarget(cell, y) {
  const insertion = taskInsertionAt(cell, y);
  const marker = taskViewBody.querySelector('[data-task-insert]');
  if (marker && marker !== insertion?.card) delete marker.dataset.taskInsert;
  if (insertion) insertion.card.dataset.taskInsert = insertion.side;
  const prior = taskViewBody.querySelector('.task-drop-target, .task-drop-blocked');
  const allowed = cell && (!cell.dataset.taskLane || cell.dataset.taskDrop === 'allowed');
  if (prior !== cell) {
    prior?.classList.remove('task-drop-target', 'task-drop-blocked');
    if (cell && cell.dataset.taskDrop !== 'origin') {
      cell.classList.add(allowed ? 'task-drop-target' : 'task-drop-blocked');
    }
  }
  return allowed || !!insertion;
}

function finishTaskDrop(cell, y) {
  const id = draggedTaskId;
  const insertion = taskInsertionAt(cell, y);
  clearTaskDrag();
  if (!id || !cell) return;
  if (insertion) return reorderTaskLane(cell, id, insertion);
  // Use the same validation and save path as the buttons, even if capacity changed mid-drag.
  if (cell.dataset.taskLane) assignTaskLane(id, cell.dataset.taskLane);
  else assignTaskQuadrant(id, cell.dataset.taskQuadrant);
}

taskViewBody.addEventListener('dragstart', event => {
  const card = event.target.closest('[data-task-drag]');
  if (!card) return;
  if (taskTouchDrag || !taskCanEdit()) {
    event.preventDefault();
    return;
  }
  beginTaskDrag(card);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-gravilog-task', draggedTaskId);
});
taskViewBody.addEventListener('dragover', event => {
  if (!draggedTaskId) return;
  event.preventDefault();
  const cell = event.target.closest(taskDropSelector);
  event.dataTransfer.dropEffect = highlightTaskDropTarget(cell, event.clientY) ? 'move' : 'none';
});
taskViewBody.addEventListener('dragleave', event => {
  const cell = event.target.closest(taskDropSelector);
  if (cell && !cell.contains(event.relatedTarget)) {
    cell.classList.remove('task-drop-target', 'task-drop-blocked');
    cell.querySelector('[data-task-insert]')?.removeAttribute('data-task-insert');
  }
});
taskViewBody.addEventListener('drop', event => {
  if (!draggedTaskId) return;
  event.preventDefault();
  finishTaskDrop(event.target.closest(taskDropSelector), event.clientY);
});
taskViewBody.addEventListener('dragend', clearTaskDrag);

function taskDropAtPointer(x, y) {
  return document.elementFromPoint(x, y)?.closest(taskDropSelector);
}

// Touch drags capture the grip, so scroll the task pane explicitly near its edges.
function updateTaskTouchDrag() {
  const drag = taskTouchDrag;
  if (!drag || !draggedTaskId) return;
  const { x, y, preview } = drag;
  const pane = taskViewBody.parentElement;
  const { top, bottom } = pane.getBoundingClientRect();
  const edge = 52;
  const distance = y < top + edge ? y - top - edge : Math.max(0, y - bottom + edge);
  const before = pane.scrollTop;
  if (distance) pane.scrollTop += Math.sign(distance) * Math.min(14, Math.ceil(Math.abs(distance) / 4));
  if (pane.scrollTop !== before) drag.frame = requestAnimationFrame(updateTaskTouchDrag);
  highlightTaskDropTarget(taskDropAtPointer(x, y), y);
  const left = Math.max(8, Math.min(x - preview.offsetWidth / 2, innerWidth - preview.offsetWidth - 8));
  preview.style.transform = `translate(${left}px, ${Math.max(4, y - 60)}px)`;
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
  if (!draggedTaskId) {
    if (Math.hypot(event.clientX - x, event.clientY - y) < 8) return;
    beginTaskDrag(card);
    const preview = document.createElement('div');
    preview.className = 'task-drag-preview';
    preview.setAttribute('aria-hidden', 'true');
    preview.textContent = card.querySelector('.task-card-title').textContent;
    taskCenter.append(preview);
    taskTouchDrag.preview = preview;
  }
  taskTouchDrag.x = event.clientX;
  taskTouchDrag.y = event.clientY;
  cancelAnimationFrame(taskTouchDrag.frame);
  taskTouchDrag.frame = requestAnimationFrame(updateTaskTouchDrag);
});

taskViewBody.addEventListener('pointerup', event => {
  if (event.pointerId !== taskTouchDrag?.pointerId) return;
  finishTaskDrop(taskDropAtPointer(event.clientX, event.clientY), event.clientY);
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
