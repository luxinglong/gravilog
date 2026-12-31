const calendarPanel = document.getElementById('calendarPanel');
const calendarBody = document.getElementById('calBody');
const calendarViews = ['day', 'week', 'month', 'year'];
const calendarViewButtons = calendarPanel.querySelectorAll('[data-cal-view]');
const calendarWeekdays = ['一', '二', '三', '四', '五', '六', '日'];
const calendarDateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
const calendarLongDateFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
const calendarShortDateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
const calendarLunarFormat = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'long', day: 'numeric' });
const calendarNumberFormat = new Intl.NumberFormat('zh-CN');
const calendarDayStages = [
  [6, '休息时段'], [9, '清晨'], [12, '上午'], [14, '午间'], [18, '下午'], [20, '傍晚'], [24, '夜间'],
];
const calendarSolarFestivals = {
  '01-01': '元旦', '02-14': '情人节', '03-08': '妇女节', '05-01': '劳动节',
  '05-04': '青年节', '06-01': '儿童节', '10-01': '国庆节', '12-25': '圣诞节',
};
const calendarLunarFestivals = {
  '正月-1': '春节', '正月-15': '元宵', '五月-5': '端午', '七月-7': '七夕', '七月-15': '中元',
  '八月-15': '中秋', '九月-9': '重阳', '腊月-8': '腊八', '腊月-23': '小年',
};
let calendarDate = new Date();
let calView = 'month';

function calendarDateKey(date) {
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function todayStr() {
  return calendarDateKey(new Date());
}

function shiftCalendarDay(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function calendarMonthStart(date, offset = 0) {
  const start = new Date(date);
  start.setDate(1);
  start.setMonth(start.getMonth() + offset);
  return start;
}

function shiftCalendarMonth(date, months) {
  const start = calendarMonthStart(date, months);
  const last = shiftCalendarDay(calendarMonthStart(start, 1), -1);
  return shiftCalendarDay(start, Math.min(date.getDate(), last.getDate()) - 1);
}

function calendarLunarDetails(date, key) {
  const lunarParts = day => Object.fromEntries(calendarLunarFormat.formatToParts(day).map(part => [part.type, part.value]));
  const lunar = lunarParts(date);
  const next = lunarParts(shiftCalendarDay(date, 1));
  const year = date.getFullYear();
  const qingming = Math.floor(year * .2422 + 4.81) - Math.floor((year - 1) / 4);
  const festival = calendarLunarFestivals[`${lunar.month}-${lunar.day}`] ||
    (next.month === '正月' && next.day === '1' ? '除夕' : '') ||
    (date.getMonth() === 3 && date.getDate() === qingming ? '清明' : '') ||
    calendarSolarFestivals[key.slice(5)];
  return `农历 ${calendarLunarFormat.format(date)}${festival ? ` · ${festival}` : ''}`;
}

function turnCalendarPage(direction) {
  if (calView === 'year' || calView === 'month') {
    calendarDate = shiftCalendarMonth(calendarDate, direction * (calView === 'year' ? 12 : 1));
  } else {
    calendarDate = shiftCalendarDay(calendarDate, direction * (calView === 'week' ? 7 : 1));
  }
  renderCal();
}

function goToday() {
  calendarDate = new Date();
  renderCal({ revealWriting: true });
}

function calendarCell({ key, label, name, selected, recorded, current = false }) {
  return `<button type="button" class="cal-cell" data-cal-date="${key}"
    aria-label="${name}${recorded ? '，有写作记录' : ''}" aria-pressed="${selected}"
    tabindex="${selected ? 0 : -1}"${current ? ' aria-current="date"' : ''}>
    <span>${label}</span>${recorded ? '<span class="cal-mark" aria-hidden="true"></span>' : ''}
  </button>`;
}

function calendarGrid(written, selectedKey) {
  const monthMode = calView === 'month';
  const first = monthMode ? calendarMonthStart(calendarDate) : calendarDate;
  const start = getMon(first);
  const last = monthMode ? getMon(shiftCalendarDay(calendarMonthStart(first, 1), -1)) : start;
  const today = todayStr();
  const weekdays = calendarWeekdays.map(day => `<span class="cal-weekday" aria-hidden="true">${day}</span>`);
  const cells = [];
  for (let week = start; week <= last; week = shiftCalendarDay(week, 7)) {
    for (let index = 0; index < 7; index++) {
      const date = shiftCalendarDay(week, index);
      if (monthMode && date.getMonth() !== first.getMonth()) {
        cells.push('<span aria-hidden="true"></span>');
        continue;
      }
      const key = calendarDateKey(date);
      cells.push(calendarCell({
        key,
        label: date.getDate(),
        name: calendarDateFormat.format(date),
        recorded: written.has(key),
        selected: key === selectedKey,
        current: key === today,
      }));
    }
  }
  return `<div class="cal-grid">${weekdays.join('')}${cells.join('')}</div>`;
}

function calendarYearGrid(written) {
  const recordedMonths = new Set(Array.from(written, key => key.slice(0, 7)));
  const yearStart = calendarMonthStart(calendarDate, -calendarDate.getMonth());
  const cells = Array.from({ length: 12 }, (_, month) => {
    const key = calendarDateKey(calendarMonthStart(yearStart, month));
    return calendarCell({
      key,
      label: `${month + 1}月`,
      name: `${calendarDate.getFullYear()}年${month + 1}月`,
      recorded: recordedMonths.has(key.slice(0, 7)),
      selected: month === calendarDate.getMonth(),
    });
  });
  return `<div class="cal-grid cal-year">${cells.join('')}</div>`;
}

function calendarTime(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map(value => String(value).padStart(2, '0')).join(':');
}

function calendarDayTrack(start, end, labelEvery) {
  const ticks = Array.from({ length: end - start }, (_, index) => {
    const hour = index + start;
    return `<div class="cal-tick" data-hour="${hour}"${hour % labelEvery === 0 ? ' data-major' : ''}>
      <span>${calendarTime(hour * 60)}</span></div>`;
  });
  return `<div class="cal-track" data-start="${start}" data-end="${end}" aria-hidden="true">
    <span class="cal-hour-window"></span>${ticks.join('')}<span class="cal-now-line"></span>
  </div>`;
}

function calendarDayView(entries, legacyOpen, restOpen) {
  const schedule = entries.slice().sort((a, b) => a.start - b.start).map(item =>
    `<li><span>${calendarTime(item.start)}–${calendarTime(item.start + item.duration)}</span><span>${escHTML(item.text)}</span></li>`);
  return `<div class="cal-day" tabindex="-1">
    <div class="cal-clock">
      <div class="cal-clock-current"><span class="cal-clock-label"></span> <time></time></div>
      <div class="cal-clock-hour"></div>
    </div>
    <section class="cal-timeline" aria-label="24 小时时间轴">
      <details class="cal-rest"${restOpen ? ' open' : ''}>
        <summary><span class="cal-rest-arrow" aria-hidden="true">›</span><strong>00:00–06:00</strong><span>休息时段</span></summary>
        ${calendarDayTrack(0, 6, 1)}
      </details>
      ${calendarDayTrack(6, 24, 3)}
      <div class="cal-day-end" aria-hidden="true">24:00</div>
    </section>${
    schedule.length
      ? `<details class="cal-legacy"${legacyOpen ? ' open' : ''}><summary>旧日程（${schedule.length}）</summary><ul>${schedule.join('')}</ul></details>`
      : ''
  }</div>`;
}

const journalClock = document.getElementById('journalClock');
const journalLandscape = journalClock.querySelector('canvas');
function updateCalendarClock() {
  const now = new Date();
  const hour = now.getHours();
  const minute = hour * 60 + now.getMinutes();
  const date = calendarDateKey(now);
  const stamp = date + 'T' + calendarTime(minute);
  const stampTime = journalClock.querySelector('time');
  if (stampTime.dateTime !== stamp) {
    stampTime.dateTime = stamp;
    stampTime.textContent = calendarTime(minute);
    journalClock.querySelector('.journal-stamp span').textContent = calendarDateFormat.format(now);
    journalClock.style.setProperty('--elapsed', (minute / 1440 * 100) + '%');
    journalClock.setAttribute('aria-label', '打开写作日历，' + calendarDateFormat.format(now) + ' ' + stampTime.textContent);
  }
  if (journalLandscape.clientWidth) journalGalleryArt.update(now);
  if (calendarPanel.hidden || calView !== 'day') return;
  const clock = calendarBody.querySelector('.cal-clock');
  if (!clock) return;
  const today = calendarBody.dataset.date === date;
  const clockKey = today ? String(minute) : '';
  if (clock.dataset.minute === clockKey) return;
  clock.dataset.minute = clockKey;

  const time = clock.querySelector('time');
  time.hidden = !today;
  const timeText = today ? calendarTime(minute) : '';
  time.dateTime = timeText;
  time.textContent = timeText;
  clock.querySelector('.cal-clock-label').textContent = today ? '现在' : '全天';
  const stage = calendarDayStages.find(([end]) => hour < end)[1];
  clock.querySelector('.cal-clock-hour').textContent = today
    ? `${stage} · ${calendarTime(hour * 60)}–${calendarTime((hour + 1) * 60)}`
    : '00:00–24:00';
  calendarBody.querySelector('.cal-rest').toggleAttribute('data-current', today && hour < 6);

  for (const track of calendarBody.querySelectorAll('.cal-track')) {
    const start = Number(track.dataset.start);
    const end = Number(track.dataset.end);
    const active = today && hour >= start && hour < end;
    track.toggleAttribute('data-current', active);
    track.querySelector('[data-active]')?.removeAttribute('data-active');
    if (active) {
      track.querySelector(`[data-hour="${hour}"]`).setAttribute('data-active', '');
      track.style.setProperty('--active-hour', hour - start);
      track.style.setProperty('--exact-hour', minute / 60 - start);
    }
  }
}

function calendarWrittenDays(stats = getStats(), todos = getTodos()) {
  // Older diaries can contain date-only writing records. Schedule-only dates also used this list.
  const written = new Set(getDates().filter(key => !todos[key]?.length));
  for (const [key, count] of Object.entries(stats)) {
    if (count > 0) written.add(key);
  }
  for (const run of doc.querySelectorAll(WRITTEN_TEXT)) {
    if (run.textContent.trim()) written.add(run.dataset.writtenOn);
  }
  return written;
}

let renderedWritingDays;
function renderCal({ focus = false, revealWriting = false, writingOnly = false } = {}) {
  if (calendarPanel.hidden) return;
  const active = document.activeElement;
  const restoreFocus = calendarBody.contains(active);
  const selectedKey = calendarDateKey(calendarDate);
  if (revealWriting || highlightedWritingDay) highlightWritingDay(selectedKey, revealWriting);
  const sameDate = calendarBody.dataset.date === selectedKey;
  const sameView = calendarBody.dataset.view === calView;
  const stats = getStats();
  const todos = getTodos();
  const written = calendarWrittenDays(stats, todos);
  const record = stats[selectedKey] > 0
    ? `已记录 · ${calendarNumberFormat.format(stats[selectedKey])} 字`
    : written.has(selectedKey) ? '有写作记录' : '暂无写作记录';

  // Recovery checkpoints only change writing records. Preserve focus, grid
  // and scroll position if the set of marked days has stayed identical.
  const sameMarks = writingOnly && windowsEditor && sameDate && sameView &&
    calendarBody.dataset.today === todayStr() && renderedWritingDays?.size === written.size &&
    Array.from(written).every(day => renderedWritingDays.has(day));
  if (sameMarks) {
    document.getElementById('calRecord').textContent = record;
    diaryLibrary.calendar(selectedKey);
    return;
  }
  renderedWritingDays = written;

  let title = `${calendarDate.getFullYear()}年${calendarDate.getMonth() + 1}月`;
  if (calView === 'day') {
    title = calendarLongDateFormat.format(calendarDate);
    const legacyOpen = sameDate && Boolean(calendarBody.querySelector('.cal-legacy[open]'));
    const restOpen = sameDate && Boolean(calendarBody.querySelector('.cal-rest[open]'));
    calendarBody.innerHTML = calendarDayView(todos[selectedKey] || [], legacyOpen, restOpen);
  } else if (calView === 'year') {
    title = `${calendarDate.getFullYear()}年`;
    calendarBody.innerHTML = calendarYearGrid(written);
  } else {
    if (calView === 'week') {
      const monday = getMon(calendarDate);
      title = `${calendarShortDateFormat.format(monday)} – ${calendarShortDateFormat.format(shiftCalendarDay(monday, 6))}`;
    }
    calendarBody.innerHTML = calendarGrid(written, selectedKey);
  }
  calendarBody.dataset.date = selectedKey;
  calendarBody.dataset.today = todayStr();
  calendarBody.dataset.view = calView;
  if (!sameView || (!sameDate && calView === 'day')) calendarBody.scrollTop = 0;
  updateCalendarClock();
  document.getElementById('calTitle').textContent = title;
  for (const button of calendarViewButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.calView === calView));
  }
  document.getElementById('calDate').textContent = calendarDateFormat.format(calendarDate);
  document.getElementById('calLunar').textContent = calendarLunarDetails(calendarDate, selectedKey);
  document.getElementById('calRecord').textContent = record;
  diaryLibrary.calendar(selectedKey);
  if (focus || restoreFocus) {
    const summary = active?.matches('.cal-day summary') ? active.parentElement.className : '';
    const next = (summary && calendarBody.querySelector(`.${summary} summary`)) ||
      calendarBody.querySelector('.cal-cell[aria-pressed="true"], .cal-day');
    next?.focus({ preventScroll: !(focus && calView !== 'day') });
  }
}

calendarPanel.addEventListener('mousedown', event => {
  // Blurring the editor during a press would save and rebuild the clicked date before click runs.
  if (event.button === 0 && document.activeElement === editorHost() && event.target.closest('[data-cal-date]')) {
    event.preventDefault();
  }
});

calendarPanel.addEventListener('click', event => {
  const button = event.target.closest('[data-cal-view], [data-cal-date]');
  if (!button) return;
  if (button.dataset.calView) {
    calView = button.dataset.calView;
    renderCal();
    return;
  }

  if (document.activeElement === editorHost()) editorHost().blur();
  const [year, month, day] = button.dataset.calDate.split('-').map(Number);
  const date = new Date(calendarDate);
  date.setFullYear(year, month - 1, day);
  calendarDate = date;
  const dateClicked = calView !== 'year';
  if (calView === 'year') calView = 'month';
  renderCal({ focus: true, revealWriting: dateClicked });
});

new ResizeObserver(updateCalendarClock).observe(journalLandscape);
setInterval(updateCalendarClock, 15000);
document.addEventListener('visibilitychange', updateCalendarClock);

calendarPanel.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const view = calendarViews[Number(event.key) - 1];
  const offsets = calView === 'year'
    ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }
    : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const offset = offsets[event.key];
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeCalendar();
    return;
  }
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault();
    turnCalendarPage(event.key === 'PageUp' ? -1 : 1);
    return;
  }
  if (view) {
    calView = view;
  } else if (offset !== undefined) {
    calendarDate = calView === 'year' ? shiftCalendarMonth(calendarDate, offset) : shiftCalendarDay(calendarDate, offset);
  } else if (event.key === 'Enter' && event.target.matches('.cal-cell') && calView !== 'year') {
    calView = 'day';
  } else {
    return;
  }
  event.preventDefault();
  renderCal({ focus: true });
});
