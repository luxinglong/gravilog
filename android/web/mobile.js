(() => {
  const wide = matchMedia('(min-width: 600px)');
  const calendar = document.getElementById('calendarPanel');
  const readingButton = document.getElementById('phoneReadingMode');
  const settings = document.getElementById('profileSettings');
  const appStatus = document.getElementById('phoneSave');
  const cloudStatus = document.getElementById('cloudStatus');
  const toolbar = document.getElementById('fbar');
  const content = document.querySelector('.main');
  const header = document.querySelector('.phone-header');
  const updateDialog = document.getElementById('phoneUpdate');
  header.append(document.getElementById('profileDock'));
  readingButton.before(document.getElementById('diarySearchButton'));
  const search = document.getElementById('diarySearch');
  const readingModeKey = 'diary_phone_reading';
  const foldable = window.GravilogDevice.isFoldable?.() ?? true;
  let expanded;
  let readingPreference = localStorage.getItem(readingModeKey) === '1';
  const reloadButton = document.getElementById('phoneReloadFolder');
  const connectButton = document.getElementById('phoneLinkOneDrive');
  const disconnectButton = document.getElementById('phoneDisconnectOneDrive');
  const syncActions = document.getElementById('profileAndroidSync');
  const browsePages = document.createElement('button');
  browsePages.type = 'button';
  browsePages.className = 'profile-storage-actions';
  browsePages.textContent = '按需浏览云端日记';
  browsePages.id = 'phoneBrowsePages';
  browsePages.hidden = true;
  syncActions.hidden = false;
  syncActions.after(browsePages);
  const syncDetail = document.createElement('p');
  syncDetail.setAttribute('role', 'status');
  syncActions.after(syncDetail);
  let folderBusy = false;
  let checkInFlight = null;
  let syncPhase = null;
  const pullThreshold = 64;
  let pullDistance = 0;
  let syncNotice = '';
  let noticeTimer;
  let folderError = '';
  let composing = false;
  doc.addEventListener('compositionstart', () => { composing = true; });
  doc.addEventListener('compositionend', () => { composing = false; });
  const cloudLinked = () => directoryHandle?.id.startsWith('onedrive-') === true;
  const linked = () => cloudLinked() || directoryHandle?.id.startsWith('folder-') === true;
  function updateReadingMode() {
    editorReadOnly = (foldable && !expanded) || readingPreference;
    if (editorReadOnly) {
      if (doc.contains(document.activeElement)) document.activeElement.blur();
      hideCtxBars();
      closeToolbarPicker();
      hideTableDlg();
      finishTexEdit();
      flushEditorDraft();
      window.GravilogDevice.hideKeyboard?.();
    }
    updateEditorEditability();
    doc.setAttribute('aria-readonly', String(editorReadOnly));
    document.body.classList.toggle('phone-reading', editorReadOnly);
    readingButton.disabled = foldable && !expanded;
    readingButton.setAttribute('aria-pressed', String(editorReadOnly));
    notifyTaskChange();
  }

  readingButton.addEventListener('click', event => {
    event.stopPropagation();
    if (foldable && !expanded) return;
    readingPreference = !editorReadOnly;
    try { localStorage.setItem(readingModeKey, readingPreference ? '1' : '0'); }
    catch { /* Keep this session usable even if WebView storage is full. */ }
    updateReadingMode();
  });

  // Copy and scrolling still work. Stop custom mutation handlers for the read-only document.
  for (const type of ['beforeinput', 'paste', 'cut', 'dragstart', 'drop']) {
    document.addEventListener(type, event => {
      if (!editorReadOnly || !doc.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }
  doc.addEventListener('keydown', event => {
    if (editorReadOnly) event.stopImmediatePropagation();
  }, true);
  doc.addEventListener('focusin', event => {
    if (!editorReadOnly || !event.target.matches('select,input,button,textarea')) return;
    event.target.blur();
    event.stopImmediatePropagation();
  }, true);

  // The native window size stays stable with the keyboard open. A rotated
  // cover can be wide, and WebView's screen metrics may lag behind a fold.
  function adaptLayout() {
    const nativeSide = window.GravilogDevice.windowShortSideDp?.();
    const shortSide = nativeSide || Math.min(screen.width, screen.height);
    const next = wide.matches && (shortSide >= 600 || innerHeight >= 600);
    if (next === expanded) return;
    expanded = next;
    const cover = foldable && !expanded;
    document.body.classList.toggle('phone-cover', cover);
    document.body.classList.toggle('phone-compact', !expanded && !cover);
    // Start each layout with the diary alone. Resizing within it keeps manual choices.
    if (!calendar.hidden) closeCalendar(false);
    if (cover) {
      closeProfileMenu();
      if (taskCenter.open) closeTaskCenter();
      for (const dialog of document.querySelectorAll('dialog[open]')) {
        if (dialog === search || dialog === updateDialog || dialog.id === 'journalOpening' || dialog.id === 'oneDrivePicker' || dialog.id === 'cloudPages') continue;
        if (!dialog.hasAttribute('data-installing')) dialog.close();
      }
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    updateReadingMode();
  }
  window.addEventListener('resize', adaptLayout);
  wide.addEventListener('change', adaptLayout);
  window.addEventListener('gravilog-window-changed', adaptLayout);
  window.addEventListener('focus', adaptLayout);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) adaptLayout(); });
  // Keep both columns stable when tapping the editor or its formatting tools.
  for (const area of [content, toolbar, header, updateDialog]) {
    area.addEventListener('click', event => {
      if (expanded) event.stopPropagation();
    });
  }

  function showStatus(label, detail, state) {
    // Frequent sync events can report the same state. Avoid repeating live announcements.
    if (appStatus.textContent === label && appStatus.title === detail && appStatus.dataset.state === state) return;
    appStatus.dataset.state = state;
    appStatus.title = detail;
    appStatus.setAttribute('aria-label', detail);
    appStatus.textContent = label;
  }

  function updateStatus() {
    reloadButton.hidden = !linked();
    disconnectButton.hidden = !cloudLinked();
    browsePages.hidden = !cloudLinked() || !directoryHandle?.journal || !syncReady;
    connectButton.textContent = cloudLinked() ? '重新连接 OneDrive' : '连接 OneDrive';
    reloadButton.textContent = cloudLinked() ? '立即同步' : '读取目录更新';
    const cloud = cloudLinked();
    const problem = cloud ? oneDriveSync.failure : linked() && folderError;
    const pending = hasPendingSync();
    const failed = unsavedRecovery || (pending && cacheWriteFailed);
    const warning = failed ? '本机保存失败，请导出备份。' : problem;
    syncDetail.hidden = !warning;
    syncDetail.textContent = warning || '';

    // Keep the same four animation tracks alive as the operation changes phase.
    const syncing = !mountConflict && (!!syncPhase || (fileWritePending && linked()));
    appStatus.parentElement.toggleAttribute('data-syncing', syncing);
    if (syncing || localSaveTimer || !syncReady) syncNotice = '';
    if (failed) return showStatus('未保存', warning, 'warning');
    if (syncing) {
      if (fileWritePending) return cloud ? showStatus('同步中', '正在同步到 OneDrive', 'busy')
        : showStatus('保存中', '正在写入同步目录', 'busy');
      return showStatus(syncPhase.label, syncPhase.detail, 'busy');
    }
    if (!syncReady) {
      if (mountConflict || pending || document.getElementById('mountMsg').classList.contains('err')) return showStatus('已暂停', '同步已暂停，请检查日记状态', 'warning');
      return showStatus('打开中', '正在打开日记', 'busy');
    }
    if (pullDistance >= pullThreshold) return showStatus('松开同步', '松开手指立即同步', 'pull');
    if (pullDistance >= 12) return showStatus('下拉同步', '继续下拉以同步日记', 'pull');
    if (syncNotice && !pending && !problem) return showStatus(syncNotice, syncNotice, 'saved');
    if (!cloud) {
      if (problem) return showStatus('读取失败', problem, 'warning');
      if (pending || fileWritePending) return showStatus('保存中', '正在保存日记', 'busy');
      return showStatus('已保存', linked() ? '已保存到手机同步目录' : '已保存在此设备', 'saved');
    }
    if (localSaveTimer) return showStatus('保存中', '正在保存到本机', 'busy');
    if (pending) return showStatus('待同步', '已存本机，等待同步到 OneDrive', problem ? 'warning' : 'pending');
    if (problem) return showStatus('仅本机', '当前使用本机副本，' + problem, 'warning');
    if (oneDriveSync.checking) return showStatus('仅本机', '已载入本机副本，等待检查 OneDrive', 'pending');
    showStatus('已同步', '已同步到 OneDrive', 'saved');
  }
  new MutationObserver(updateStatus).observe(cloudStatus, { childList: true });

  function openSelection(selection) {
    return withJournalOpening(async () => {
      const candidate = nativeSyncDirectory(selection);
      const snapshot = await readSnapshotFromDirectoryHandle(candidate, { requireDiary: true, opening: true });
      if (hasPendingSync() || fileWritePending || composing || mountConflict) {
        alert('检测到新的本机修改，请保存后再连接。');
        return;
      }
      folderError = '';
      await readNativeLocation(selection, { remember: true, protectLocal: directoryHandle?.id !== selection.id,
        candidate, snapshot });
    });
  }

  async function chooseFolder() {
    if (folderBusy) return;
    folderBusy = true;
    try {
      flushEditorDraft();
      await fileWritePromise;
      if (mountConflict || ((syncReady || cloudLinked()) && hasPendingSync())) {
        alert('请先保存日记或处理当前冲突，再更换同步目录。');
        return;
      }
      const selection = await desktopDirectoryAPI.choose();
      if (!selection) return;
      await openSelection(selection);
    } catch (error) {
      console.error('无法链接 Android 同步目录', error);
      alert('这个目录中的日记暂不可读。请在 FolderSync 完成首次下载后，选择包含 diary.json 的手机目录。');
    } finally {
      folderBusy = false;
      updateStatus();
    }
  }

  async function connectOneDrive() {
    if (folderBusy) return;
    try {
      if (mountConflict) {
        alert('请先处理当前日记冲突。');
        return;
      }
      let clientId;
      if (!desktopDirectoryAPI.oneDriveConfigured()) {
        clientId = prompt('此安装包未预设微软应用。请输入你注册的公开应用程序（客户端）ID。请勿填写密码、客户端密钥或他人提供的 ID。')?.trim();
        if (!clientId) return;
      }
      await desktopDirectoryAPI.authorizeOneDrive(clientId);
    } catch (error) {
      alert(error.message);
    }
  }

  window.gravilogOneDriveSignIn = async (_result, error) => {
    if (error) {
      alert(error.message);
      return;
    }
    if (mountConflict) return;
    const checkInProgress = folderBusy;
    if (checkInProgress) {
      alert('正在检查同步目录，请稍后重新连接 OneDrive。');
      return;
    }
    folderBusy = true;
    try {
      flushEditorDraft();
      await fileWritePromise;
      if (mountConflict) return;
      if (cloudLinked() && (!syncReady || hasPendingSync())) {
        if (!syncReady) await mountNativeLocation(directoryHandle);
        else if (latestFileSnapshot) queueFileWrite();
        return;
      }
      if (hasPendingSync()) {
        alert('请先保存日记或处理当前冲突，再更换同步目录。');
        return;
      }
      const selection = await pickOneDriveFolder();
      if (selection) {
        showStatus('读取中', '正在读取 OneDrive 日记和附件', 'busy');
        await openSelection(selection);
      }
    } catch (error) {
      if (error.name !== 'AbortError') alert(error.message);
    } finally {
      folderBusy = false;
      updateStatus();
    }
  };

  disconnectButton.addEventListener('click', async () => {
    if (folderBusy) return;
    settings.close();
    folderBusy = true;
    try {
      flushEditorDraft();
      await fileWritePromise;
      if (mountConflict || hasPendingSync()) {
        alert('请先保存日记或处理当前冲突，再断开 OneDrive。');
        return;
      }
      if (!confirm('断开 OneDrive 并打开原来的手机日记？')) return;
      const id = directoryHandle.id;
      await desktopDirectoryAPI.disconnectOneDrive();
      await oneDriveSync.forgetBase(id).catch(error => console.warn('无法清除离线副本', error));
      await mountNativeLocation(await desktopDirectoryAPI.restore());
    } catch (error) {
      if (error.name !== 'AbortError') alert(error.message);
    } finally {
      folderBusy = false;
      updateStatus();
    }
  });

  window.gravilogFolderBusy = () => folderBusy || composing;
  function setSyncPhase(label, detail) {
    syncPhase = label ? { label, detail } : null;
    updateStatus();
  }

  const clean = () => syncReady && !fileWritePending && !composing && !saveTimer &&
    !localSaveTimer && !latestFileSnapshot && !hasPendingSync();

  async function checkFolder(manual) {
    const hadChanges = fileWritePending || hasPendingSync() || !!latestFileSnapshot;
    folderError = '';
    setSyncPhase('检查中', cloudLinked() ? '正在检查 OneDrive' : '正在检查同步目录');
    if (!syncReady) return await mountStartupFile() ? '同步完成' : '';
    if (manual) {
      flushEditorDraft();
      await fileWritePromise;
      // A successful automatic merge leaves the combined draft queued for
      // retry. Finish that write now, without retrying network failures in a loop.
      if (cloudLinked() && fileRetryTimer && latestFileSnapshot && !oneDriveSync.failure &&
          !saveTimer && !localSaveTimer && !composing && syncReady) {
        queueFileWrite();
        await fileWritePromise;
      }
    }
    if (!clean()) return;
    const current = directoryHandle;
    const version = editVersion;
    const unchanged = () => clean() && current === directoryHandle && editVersion === version;
    if (!await current.hasExternalChange()) {
      if (!unchanged()) return;
      if (cloudLinked()) oneDriveSync.succeeded();
      return hadChanges ? '同步完成' : '已是最新';
    }
    if (!unchanged()) return;
    setSyncPhase(cloudLinked() ? '下载中' : '读取中', cloudLinked() ? '正在下载 OneDrive 更新' : '正在读取目录更新');
    const candidate = nativeSyncDirectory(current);
    const snapshot = await readSnapshotFromDirectoryHandle(candidate, { requireDiary: true });
    if (!unchanged()) return;
    setSyncPhase('更新中', '正在更新日记');
    // Keep the diary visible until the refresh finishes or needs conflict review.
    document.body.classList.add('phone-refreshing');
    try {
      const mounted = await readNativeLocation(current, { candidate, snapshot });
      if (mounted) return '日记已更新';
    } finally {
      document.body.classList.remove('phone-refreshing');
    }
  }

  let pollTimer;
  const idlePoll = 12000;
  let pollDelay = idlePoll;
  let failedChecks = 0;
  let routeVersion = 0;
  let cooldownUntil = 0;
  function schedulePoll(delay) {
    clearTimeout(pollTimer);
    if (document.hidden) return;
    pollTimer = setTimeout(() => {
      pollDelay = cloudLinked() ? Math.min(delay * 2, idlePoll) : 20000;
      if (!window.gravilogCheckFolder(false, true)) schedulePoll(pollDelay);
    }, delay);
  }

  window.gravilogCheckFolder = (manual = false, periodic = false) => {
    if (settings.hasAttribute('data-installing') || updateDialog.hasAttribute('data-installing')) return;
    if (checkInFlight) return checkInFlight;
    if (cloudLinked() && performance.now() < cooldownUntil) {
      schedulePoll(Math.ceil(cooldownUntil - performance.now()));
      return Promise.resolve();
    }
    if (folderBusy || !linked() || document.hidden || mountConflict || composing || (!syncReady && committingSelection) ||
        (!manual && !clean())) return;
    folderBusy = true;
    clearTimeout(pollTimer);
    const startedOn = routeVersion;
    checkInFlight = checkFolder(manual).then(result => {
      // A second device may still be uploading when this one comes into focus.
      // Check again promptly, then back off to the normal idle cadence.
      if (cloudLinked() && (!periodic || failedChecks)) pollDelay = manual ? 2500 : 1000;
      failedChecks = 0;
      return result;
    }).catch(error => {
      if (cloudLinked()) {
        // After the short read retries, recover promptly from a longer drop.
        // Back off on persistent failures and always respect server throttling.
        const transient = error.retryable && navigator.onLine;
        const delay = transient ? Math.min(30000, 1000 * 2 ** Math.min(5, failedChecks++)) : 20000;
        const changedRoute = transient && startedOn !== routeVersion;
        pollDelay = Math.max(error.retryAfterMs || 0, changedRoute ? 100 : delay);
        if (error.retryAfterMs) cooldownUntil = performance.now() + error.retryAfterMs;
        oneDriveSync.failed(error);
      } else folderError = error.message || '暂时无法读取目录更新，请检查手机同步目录。';
    }).finally(() => {
      schedulePoll(cloudLinked() ? pollDelay : 20000);
      checkInFlight = null;
      folderBusy = false;
      setSyncPhase();
    });
    return checkInFlight;
  };

  async function syncNow() {
    const result = await gravilogCheckFolder(true);
    if (!result || !clean()) return;
    syncNotice = result;
    updateStatus();
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { syncNotice = ''; updateStatus(); }, 2200);
  }

  // Only a deliberate single-finger pull from the top of the diary can sync.
  // Never consume scrolling, text selection, table gestures or pinch zoom.
  let pullStart = null;
  function finishPull() {
    pullStart = null;
    const hinted = pullDistance >= 12;
    pullDistance = 0;
    if (hinted) updateStatus();
  }
  docWrap.addEventListener('touchstart', event => {
    if (pullStart) finishPull();
    if (event.touches.length !== 1 || doc.scrollTop > 0 || !linked() || !syncReady ||
        folderBusy || composing || getDocSelectionRange() ||
        event.target.closest('button,a,input,select,textarea,pre,table,img,.tex-editing,.todo-hit')) return;
    pullStart = event.touches[0];
  }, { passive: true });
  docWrap.addEventListener('touchmove', event => {
    if (!pullStart) return;
    if (event.touches.length !== 1 || doc.scrollTop > 0 || getDocSelectionRange()) return finishPull();
    const touch = event.touches[0];
    const dy = touch.clientY - pullStart.clientY;
    const dx = Math.abs(touch.clientX - pullStart.clientX);
    if (dy < -6 || (dx > 10 && dx > dy)) return finishPull();
    const change = (dy >= pullThreshold) !== (pullDistance >= pullThreshold) ||
      (dy >= 12) !== (pullDistance >= 12);
    pullDistance = dy;
    if (change) updateStatus();
  }, { passive: true });
  docWrap.addEventListener('touchcancel', finishPull, { passive: true });
  docWrap.addEventListener('touchend', event => {
    if (!pullStart) return;
    const ready = !event.touches.length && pullDistance >= pullThreshold && doc.scrollTop <= 0 && !getDocSelectionRange();
    finishPull();
    if (ready) syncNow();
  }, { passive: true });
  document.getElementById('profileDirectoryChoose').addEventListener('click', () => {
    settings.close();
    chooseFolder();
  });
  document.getElementById('phoneRelinkFolder').addEventListener('click', chooseFolder);
  connectButton.addEventListener('click', () => {
    settings.close();
    connectOneDrive();
  });
  document.getElementById('phoneRelinkOneDrive').addEventListener('click', connectOneDrive);
  browsePages.addEventListener('click', async () => {
    if (folderBusy || !cloudLinked() || !syncReady || mountConflict) return;
    const candidate = nativeSyncDirectory(directoryHandle);
    folderBusy = true;
    settings.close();
    try {
      setSyncPhase('读取中', '正在读取云端日记索引');
      const file = await candidate.getFileHandle('diary.json');
      const root = JSON.parse(await (await file.getFile()).text());
      const source = await journalStore.reader(candidate, root);
      await openJournalPages(source);
    } catch (error) {
      if (error.name !== 'AbortError') alert(error.message);
    } finally {
      folderBusy = false;
      setSyncPhase();
    }
  });
  reloadButton.addEventListener('click', () => {
    settings.close();
    syncNow();
  });
  window.gravilogNetworkChanged = () => {
    routeVersion++;
    if (!cloudLinked() || !syncReady || composing || document.hidden || mountConflict) return;
    if (fileRetryTimer && !saveTimer) queueFileWrite();
    else gravilogCheckFolder();
  };
  window.addEventListener('online', window.gravilogNetworkChanged);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(pollTimer);
    else if (!window.gravilogCheckFolder()) schedulePoll(20000);
  });
  schedulePoll(20000);
  // Finger scrolling uses the platform's native momentum.
  docWrap.removeEventListener('wheel', handleEditorWheel);
  toolbar.addEventListener('pointerdown', event => {
    if (event.target.closest('button') && event.pointerType === 'mouse') event.preventDefault();
  });

  document.getElementById('importPicker').addEventListener('click', event => {
    if (snapshotHasContent({ doc: editorSnapshotHTML(), dates: getDates(), stats: getStats(), todos: getTodos() }) &&
        !confirm('导入会替换这台设备上的日记。请先导出备份，再继续导入。确定继续吗？')) event.preventDefault();
  });
  exportFile = async () => {
    flushEditorDraft();
    const draft = cloudLinked() && !syncReady
      ? await desktopDirectoryAPI.readDraft(directoryHandle.id).catch(() => null)
      : null;
    const snapshot = snapshotToV2(draft || (!syncReady && cloudLinked() ? getLocalSnapshot() : {
      doc: editorSnapshotHTML(), dates: getDates(), stats: getStats(), todos: getTodos(), profile: diaryProfile.current(), savedAt: new Date().toISOString(),
    }));
    window.GravilogDevice.exportBackup('diary_' + todayStr() + '.json', JSON.stringify(snapshot, null, 2));
  };
  window.gravilogBack = () => {
    const pages = document.getElementById('cloudPages');
    if (pages?.open) { pages.close(); return true; }
    if (updateDialog.open) {
      if (!updateDialog.hasAttribute('data-installing')) updateDialog.close();
      return true;
    }
    if (document.getElementById('journalOpening')?.open) return false;
    if (search.open) { search.close(); return true; }
    if (document.getElementById('imgModal').classList.contains('show')) { closeImagePreview(); return true; }
    const picker = document.getElementById('oneDrivePicker');
    if (picker?.open) { picker.close(); return true; }
    if (tableDialog.open) { hideTableDlg(); return true; }
    for (const id of ['libraryConfirm', 'libraryDetail', 'library']) {
      const dialog = document.getElementById(id);
      if (dialog.open) { dialog.close(); return true; }
    }
    if (taskInspector.open) { taskInspector.close(); return true; }
    if (taskCenter.open) { closeTaskCenter(); return true; }
    if (settings.open) { if (!settings.hasAttribute('data-installing')) settings.close(); return true; }
    if (!document.getElementById('profileMenu').hidden) { closeProfileMenu(true); return true; }
    if (!calendar.hidden) { closeCalendar(false); return true; }
    return false;
  };
  adaptLayout();
})();
