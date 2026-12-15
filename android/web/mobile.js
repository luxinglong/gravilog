(() => {
  const wide = matchMedia('(min-width: 600px)');
  const calendar = document.getElementById('calendarPanel');
  const readingButton = document.getElementById('phoneReadingMode');
  const settings = document.getElementById('profileSettings');
  const appStatus = document.getElementById('phoneSave');
  const cloudStatus = document.getElementById('cloudStatus');
  const toolbar = document.getElementById('fbar');
  const content = document.querySelector('.main');
  const previousVisibility = { narrow: false, wide: true };
  const reloadButton = document.getElementById('phoneReloadFolder');
  const connectButton = document.getElementById('phoneLinkOneDrive');
  const disconnectButton = document.getElementById('phoneDisconnectOneDrive');
  document.getElementById('profileAndroidSync').hidden = false;
  let folderBusy = false;
  let composing = false;
  doc.addEventListener('compositionstart', () => { composing = true; });
  doc.addEventListener('compositionend', () => { composing = false; });
  const cloudLinked = () => directoryHandle?.id.startsWith('onedrive-') === true;
  const linked = () => cloudLinked() || directoryHandle?.id.startsWith('folder-') === true;
  const key = () => wide.matches ? 'wide' : 'narrow';
  const readingModeKey = 'diary_phone_reading';

  function updateReadingMode() {
    updateEditorEditability();
    document.body.classList.toggle('phone-reading', editorReadOnly);
    readingButton.textContent = editorReadOnly ? '继续编辑' : '仅阅览';
    notifyTaskChange();
  }

  editorReadOnly = localStorage.getItem(readingModeKey) === '1';
  updateReadingMode();
  readingButton.addEventListener('click', event => {
    event.stopPropagation();
    editorReadOnly = !editorReadOnly;
    localStorage.setItem(readingModeKey, editorReadOnly ? '1' : '0');
    if (editorReadOnly && doc.contains(document.activeElement)) document.activeElement.blur();
    updateReadingMode();
    if (!editorReadOnly) return;
    hideCtxBars();
    closeColorPickers();
    hideTableDlg();
    finishTexEdit();
    flushEditorDraft();
    window.GravilogDevice.hideKeyboard?.();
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

  function adaptCalendar() {
    if (previousVisibility[key()]) openCalendar(false);
    else if (!calendar.hidden) closeCalendar(false);
  }

  new MutationObserver(() => {
    previousVisibility[key()] = !calendar.hidden;
  }).observe(calendar, { attributes: true, attributeFilter: ['hidden'] });
  wide.addEventListener('change', adaptCalendar);
  // A wide pane stays available while the user writes, without changing the desktop pin preference.
  content.addEventListener('click', event => {
    if (wide.matches) event.stopPropagation();
  });
  function updateStatus() {
    reloadButton.hidden = !linked();
    disconnectButton.hidden = !cloudLinked();
    connectButton.textContent = cloudLinked() ? '重新连接 OneDrive' : '连接 OneDrive';
    appStatus.textContent = !syncReady ? (hasPendingSync() ? '同步已暂停' : '正在打开日记') :
      hasPendingSync() ? '保存中' : cloudLinked() ? '已保存到 OneDrive' :
        linked() ? '已保存到手机同步目录' : '已保存在此设备';
  }
  new MutationObserver(updateStatus).observe(cloudStatus, { childList: true });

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
      await readSnapshotFromDirectoryHandle(nativeSyncDirectory(selection), { requireDiary: true });
      await mountNativeLocation(selection, { remember: true, protectLocal: directoryHandle?.id !== selection.id });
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
    if (!desktopDirectoryAPI.oneDriveConfigured()) {
      alert('此安装包尚未配置 Gravilog 的微软应用，暂时无法登录 OneDrive。');
      return;
    }
    try {
      if (mountConflict) {
        alert('请先处理当前日记冲突。');
        return;
      }
      await desktopDirectoryAPI.authorizeOneDrive();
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
      const recovering = cloudLinked() && !syncReady;
      if (recovering) {
        await mountNativeLocation(directoryHandle);
        return;
      }
      if (hasPendingSync()) {
        alert('请先保存日记或处理当前冲突，再更换同步目录。');
        return;
      }
      const path = prompt('输入包含 diary.json 的 OneDrive 文件夹路径，例如 Gravilog 或 Documents/Gravilog。OneDrive 根目录请填写 /。', 'Gravilog');
      if (!path?.trim()) return;
      const selection = await desktopDirectoryAPI.selectOneDrive(path.trim());
      await readSnapshotFromDirectoryHandle(nativeSyncDirectory(selection), { requireDiary: true });
      await mountNativeLocation(selection, { remember: true, protectLocal: directoryHandle?.id !== selection.id });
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
      await desktopDirectoryAPI.disconnectOneDrive();
      await mountNativeLocation(await desktopDirectoryAPI.restore(), { protectLocal: true });
    } catch (error) {
      alert(error.message);
    } finally {
      folderBusy = false;
      updateStatus();
    }
  });

  window.gravilogFolderBusy = () => folderBusy || composing;
  window.gravilogCheckFolder = async (manual = false) => {
    if (settings.hasAttribute('data-installing')) return;
    if (folderBusy || !linked() || !syncReady || document.hidden) return;
    folderBusy = true;
    const clean = () => syncReady && !composing && !saveTimer && !localSaveTimer && !latestFileSnapshot && !hasPendingSync();
    try {
      if (manual) {
        flushEditorDraft();
        await fileWritePromise;
      }
      if (!clean()) return;
      const current = directoryHandle;
      if (await current.hasExternalChange()) {
        await readSnapshotFromDirectoryHandle(nativeSyncDirectory(current), { requireDiary: true });
        if (clean() && current === directoryHandle) await mountNativeLocation(current);
      }
    } catch (error) {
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
      doc: editorSnapshotHTML(), dates: getDates(), stats: getStats(), todos: getTodos(), savedAt: new Date().toISOString(),
    }));
    window.GravilogDevice.exportBackup('diary_' + todayStr() + '.json', JSON.stringify(snapshot, null, 2));
  };
  window.gravilogBack = () => {
    if (taskInspector.open) { taskInspector.close(); return true; }
    if (taskCenter.open) { closeTaskCenter(); return true; }
    if (settings.open) { if (!settings.hasAttribute('data-installing')) settings.close(); return true; }
    if (!document.getElementById('profileMenu').hidden) { closeProfileMenu(true); return true; }
    if (!calendar.hidden) { closeCalendar(false); return true; }
    return false;
  };
  adaptCalendar();
})();
