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
  const reloadButton = document.getElementById('phoneReloadFolder');
  const connectButton = document.getElementById('phoneLinkOneDrive');
  const disconnectButton = document.getElementById('phoneDisconnectOneDrive');
  const syncActions = document.getElementById('profileAndroidSync');
  syncActions.hidden = false;
  const syncDetail = document.createElement('p');
  syncDetail.setAttribute('role', 'status');
  syncActions.after(syncDetail);
  let folderBusy = false;
  let composing = false;
  doc.addEventListener('compositionstart', () => { composing = true; });
  doc.addEventListener('compositionend', () => { composing = false; });
  const cloudLinked = () => directoryHandle?.id.startsWith('onedrive-') === true;
  const linked = () => cloudLinked() || directoryHandle?.id.startsWith('folder-') === true;
  function updateReadingMode() {
    editorReadOnly = (foldable && !expanded) || localStorage.getItem(readingModeKey) === '1';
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
    localStorage.setItem(readingModeKey, editorReadOnly ? '0' : '1');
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

  // A landscape cover screen can be wide. The physical screen's short side
  // remains stable when the keyboard shrinks the WebView on the inner display.
  function adaptLayout() {
    const next = wide.matches && Math.min(screen.width, screen.height) >= 600;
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
        if (dialog === search || dialog === updateDialog || dialog.id === 'journalOpening' || dialog.id === 'oneDrivePicker') continue;
        if (!dialog.hasAttribute('data-installing')) dialog.close();
      }
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    updateReadingMode();
  }
  window.addEventListener('resize', adaptLayout);
  wide.addEventListener('change', adaptLayout);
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
    connectButton.textContent = cloudLinked() ? '重新连接 OneDrive' : '连接 OneDrive';
    reloadButton.textContent = cloudLinked() ? '立即同步' : '读取目录更新';
    const cloud = cloudLinked();
    const problem = cloud && oneDriveSync.failure;
    const pending = hasPendingSync();
    const failed = unsavedRecovery || (pending && cacheWriteFailed);
    const warning = failed ? '本机保存失败，请导出备份。' : problem;
    syncDetail.hidden = !warning;
    syncDetail.textContent = warning || '';

    if (failed) return showStatus('未保存', warning, 'warning');
    if (!syncReady) {
      if (mountConflict || pending) return showStatus('已暂停', '同步已暂停，请检查日记状态', 'warning');
      return showStatus('打开中', '正在打开日记', 'busy');
    }
    if (!cloud) {
      if (pending || fileWritePending) return showStatus('保存中', '正在保存日记', 'busy');
      return showStatus('已保存', linked() ? '已保存到手机同步目录' : '已保存在此设备', 'saved');
    }
    if (localSaveTimer) return showStatus('保存中', '正在保存到本机', 'busy');
    if (fileWritePending) return showStatus('同步中', '正在同步到 OneDrive', 'busy');
    if (pending) return showStatus('待同步', '已存本机，等待同步到 OneDrive', problem ? 'warning' : 'pending');
    if (problem) return showStatus('仅本机', '当前使用本机副本，请检查同步设置', 'warning');
    if (oneDriveSync.checking) return showStatus('检查中', '正在检查 OneDrive', 'busy');
    showStatus('已同步', '已同步到 OneDrive', 'saved');
  }
  new MutationObserver(updateStatus).observe(cloudStatus, { childList: true });

  function openSelection(selection) {
    return withJournalOpening(async () => {
      const candidate = nativeSyncDirectory(selection);
      const snapshot = await readSnapshotFromDirectoryHandle(candidate, { requireDiary: true });
      if (hasPendingSync() || fileWritePending || composing || mountConflict) {
        alert('检测到新的本机修改，请保存后再连接。');
        return;
      }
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
      alert(error.message);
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
      alert(error.message);
    } finally {
      folderBusy = false;
      updateStatus();
    }
  });

  window.gravilogFolderBusy = () => folderBusy || composing;
  window.gravilogCheckFolder = async (manual = false) => {
    if (settings.hasAttribute('data-installing') || updateDialog.hasAttribute('data-installing')) return;
    if (folderBusy || !linked() || !syncReady || document.hidden) return;
    folderBusy = true;
    const clean = () => syncReady && !fileWritePending && !composing && !saveTimer && !localSaveTimer && !latestFileSnapshot && !hasPendingSync();
    try {
      if (manual && !composing) {
        flushEditorDraft();
        await fileWritePromise;
        if (cloudLinked() && hasPendingSync() && oneDriveSync.failure) alert(oneDriveSync.failure);
      }
      if (!clean()) return;
      const current = directoryHandle;
      const version = editVersion;
      const unchanged = () => clean() && current === directoryHandle && editVersion === version;
      if (await current.hasExternalChange()) {
        if (!unchanged()) return;
        const candidate = nativeSyncDirectory(current);
        const snapshot = await readSnapshotFromDirectoryHandle(candidate, { requireDiary: true });
        // Refreshing the open diary on resume or polling should not replay the opening.
        if (unchanged()) await readNativeLocation(current, { candidate, snapshot });
      } else if (unchanged() && cloudLinked()) oneDriveSync.succeeded();
    } catch (error) {
      if (cloudLinked()) oneDriveSync.failed(error);
      if (manual) alert(cloudLinked() ? error.message : '暂时无法读取目录更新。请先查看 FolderSync 的同步状态，再重试。');
    } finally {
      folderBusy = false;
      updateStatus();
    }
  };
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
  reloadButton.addEventListener('click', () => {
    settings.close();
    gravilogCheckFolder(true);
  });
  window.addEventListener('online', () => {
    if (!cloudLinked() || !syncReady || composing) return;
    if (fileRetryTimer && !saveTimer) queueFileWrite();
    else gravilogCheckFolder();
  });
  setInterval(() => gravilogCheckFolder(false), 20000);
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
    if (taskInspector.open) { taskInspector.close(); return true; }
    if (taskCenter.open) { closeTaskCenter(); return true; }
    if (settings.open) { if (!settings.hasAttribute('data-installing')) settings.close(); return true; }
    if (!document.getElementById('profileMenu').hidden) { closeProfileMenu(true); return true; }
    if (!calendar.hidden) { closeCalendar(false); return true; }
    return false;
  };
  adaptLayout();
})();
