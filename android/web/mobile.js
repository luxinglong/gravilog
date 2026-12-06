(() => {
  const wide = matchMedia('(min-width: 600px)');
  const calendar = document.getElementById('calendarPanel');
  const calendarButton = document.getElementById('phoneCalendar');
  const files = document.getElementById('phoneFiles');
  const appStatus = document.getElementById('phoneSave');
  const cloudStatus = document.getElementById('cloudStatus');
  const toolbar = document.getElementById('fbar');
  const content = document.querySelector('.main');
  const previousVisibility = { narrow: false, wide: true };
  const key = () => wide.matches ? 'wide' : 'narrow';

  function adaptCalendar() {
    if (previousVisibility[key()]) openCalendar(false);
    else if (!calendar.hidden) closeCalendar(false);
    calendarButton.setAttribute('aria-expanded', String(!calendar.hidden));
  }

  new MutationObserver(() => {
    previousVisibility[key()] = !calendar.hidden;
    calendarButton.setAttribute('aria-expanded', String(!calendar.hidden));
  }).observe(calendar, { attributes: true, attributeFilter: ['hidden'] });
  wide.addEventListener('change', adaptCalendar);
  calendarButton.addEventListener('click', event => {
    event.stopPropagation();
    if (calendar.hidden) openCalendar(false);
    else closeCalendar(false);
  });
  // A wide pane stays available while the user writes, without changing the desktop pin preference.
  content.addEventListener('click', event => {
    if (wide.matches) event.stopPropagation();
  });
  files.addEventListener('click', event => {
    if (event.target.closest('button')) files.open = false;
  });
  new MutationObserver(() => {
    appStatus.textContent = !syncReady ? '正在打开日记' :
      hasPendingSync() ? '保存中' : '已保存在此设备';
  }).observe(cloudStatus, { childList: true });
  // Finger scrolling uses the platform's native momentum.
  docWrap.removeEventListener('wheel', handleEditorWheel);
  toolbar.addEventListener('pointerdown', event => {
    if (event.target.closest('button') && event.pointerType === 'mouse') event.preventDefault();
  });

  document.getElementById('importPicker').addEventListener('click', event => {
    if (snapshotHasContent({ doc: doc.innerHTML, dates: getDates(), stats: getStats(), todos: getTodos() }) &&
        !confirm('导入会替换这台设备上的日记。请先导出备份，再继续导入。确定继续吗？')) event.preventDefault();
  });
  exportFile = () => {
    flushEditorDraft();
    const snapshot = snapshotToV2({
      doc: doc.innerHTML, dates: getDates(), stats: getStats(), todos: getTodos(), savedAt: new Date().toISOString(),
    });
    window.GravilogDevice.exportBackup('diary_' + todayStr() + '.json', JSON.stringify(snapshot, null, 2));
  };
  window.gravilogBack = () => {
    if (files.open) { files.open = false; return true; }
    if (!calendar.hidden && !wide.matches) { closeCalendar(false); return true; }
    return false;
  };
  adaptCalendar();
})();
