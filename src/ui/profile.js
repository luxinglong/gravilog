(() => {
  const avatarKey = 'gravilog_desktop_avatar';
  const nameKey = 'gravilog_desktop_username';
  const legacyAvatarKey = 'gravilog_windows_avatar';
  const legacyNameKey = 'gravilog_windows_username';
  const defaultName = '本机用户';
  const find = id => document.getElementById(id);
  const dock = find('profileDock');
  const trigger = find('profileTrigger');
  const menu = find('profileMenu');
  const writingGrid = find('profileWritingGrid');
  const writingDetail = find('profileWritingDetail');
  const settings = find('profileSettings');
  const android = document.body.classList.contains('android-app');
  const avatarFile = find('profileAvatarFile');
  const avatarChoose = find('profileAvatarChoose');
  const avatarRemove = find('profileAvatarRemove');
  const avatarMessage = find('profileAvatarMessage');
  const usernameInput = find('profileUsername');
  const directoryChoose = find('profileDirectoryChoose');
  const directoryMessage = find('profileDirectoryMessage');
  const migrate = find('journalMigrate');
  const format = find('journalFormat');
  const calendarRestore = find('profileCalendarRestore');
  const settingsAPI = window.gravilogSettings || window.gravilogWindows;
  let username = defaultName;

  function showMenu() {
    renderWritingHeatmap();
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  }

  function closeMenu(restoreFocus = false) {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function renderUsername() {
    find('profileName').textContent = username;
    usernameInput.value = username === defaultName ? '' : username;
    const initial = username === defaultName ? 'G' : Array.from(username)[0].toUpperCase();
    document.querySelectorAll('.profile-face > span').forEach(face => { face.textContent = initial; });
  }

  function renderAvatar(data) {
    const valid = /^data:image\/png;base64,[\w+/]+=*$/.test(data || '');
    document.querySelectorAll('.profile-face > img').forEach(image => {
      if (valid) image.src = data;
      else image.removeAttribute('src');
      image.hidden = !valid;
      image.nextElementSibling.hidden = valid;
    });
    avatarRemove.hidden = !valid;
  }

  function renderDirectory() {
    const handle = directoryHandle || fileHandle;
    const location = find('profileDirectoryName');
    location.textContent = directoryHandle?.displayPath || handle?.name || (android ? '手机本地日记' : '未连接目录');
    location.title = location.textContent;
    migrate.hidden = android || !desktopDirectoryAPI?.createJournalCopy || !directoryHandle?.nativeSync ||
      !syncReady || !fileWritable || !!directoryHandle.journal;
    format.hidden = !directoryHandle?.journal;
    if (!format.hidden) format.textContent = '2.0 分片同步 · 单文件备份请用「导出备份」';
    if (android) {
      directoryChoose.textContent = directoryHandle?.id?.startsWith('folder-') ? '更换手机文件夹…' : '选择手机文件夹…';
    } else {
      directoryChoose.textContent = !handle ? '选择目录…' : directoryHandle ? '更换目录…' : '更换文件…';
      calendarRestore.disabled = directoryChoose.disabled || !syncReady || !handle;
    }
  }

  function openSettings() {
    closeMenu(true);
    if (settings.open) return;
    directoryMessage.textContent = '';
    renderDirectory();
    renderUsername();
    settings.showModal();
  }

  window.closeProfileMenu = closeMenu;
  window.openProfileSettings = openSettings;

  function showWritingDetail(cell) {
    const day = Number(cell.dataset.date.slice(-2));
    writingDetail.textContent = `${day}日 · ${cell.dataset.amount}`;
  }

  function renderWritingHeatmap() {
    const now = new Date();
    const today = calendarDateKey(now);
    const first = calendarMonthStart(now);
    first.setHours(0, 0, 0, 0);
    const nextMonth = calendarMonthStart(first, 1);
    find('profileWritingMonth').textContent = `${now.getFullYear()}年${now.getMonth() + 1}月`;
    const stats = getStats();
    const todos = getTodos();
    const written = new Set(getDates().filter(date => !todos[date]?.length));
    const cells = document.createDocumentFragment();
    for (let day = getMon(first); day < nextMonth; day = shiftCalendarDay(day, 1)) {
      if (day < first || day > now) {
        const blank = document.createElement('span');
        blank.setAttribute('aria-hidden', 'true');
        if (day > now) blank.className = 'profile-writing-future';
        cells.append(blank);
        continue;
      }
      const date = calendarDateKey(day);
      const total = (stats[date] || 0) + (pendingWritingChars.get(date) || 0);
      const chars = Number.isFinite(total) ? total : 0;
      const dateOnly = !chars && written.has(date);
      const selected = date === today;
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.tabIndex = selected ? 0 : -1;
      cell.dataset.date = date;
      cell.dataset.level = chars >= 1000 ? '4' : chars >= 500 ? '3' : chars >= 100 ? '2' : chars > 0 ? '1' : '0';
      if (dateOnly) cell.dataset.dateOnly = '';
      const amount = dateOnly ? '字数未记录' : `${calendarNumberFormat.format(chars)} 字`;
      cell.dataset.amount = amount;
      cell.setAttribute('aria-label', `${date} · ${amount}`);
      if (selected) {
        cell.setAttribute('aria-current', 'date');
        showWritingDetail(cell);
      }
      cells.append(cell);
    }
    writingGrid.replaceChildren(cells);
  }

  writingGrid.addEventListener('pointerover', event => {
    if (event.target.matches('button')) showWritingDetail(event.target);
  });
  writingGrid.addEventListener('pointerleave', () => showWritingDetail(writingGrid.querySelector('[tabindex="0"]')));
  writingGrid.addEventListener('focusin', event => {
    writingGrid.querySelector('[tabindex="0"]').tabIndex = -1;
    event.target.tabIndex = 0;
    showWritingDetail(event.target);
  });
  writingGrid.addEventListener('click', event => {
    if (event.target.matches('button')) {
      event.target.focus({ preventScroll: true });
      showWritingDetail(event.target);
    }
  });
  writingGrid.addEventListener('keydown', event => {
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const index = Array.from(writingGrid.children).indexOf(event.target);
    const day = index % 7;
    if ((day === 0 && offset === -1) || (day === 6 && offset === 1)) return;
    const next = writingGrid.children[index + offset];
    if (next?.matches('button')) next.focus({ preventScroll: true });
  });

  const menuItems = () => Array.from(menu.querySelectorAll(':scope > button:not(:disabled)'))
    .filter(button => button.getClientRects().length);

  trigger.addEventListener('mousedown', event => {
    if (event.button === 0 && document.activeElement === editorHost()) event.preventDefault();
  });
  trigger.addEventListener('click', event => {
    if (!menu.hidden) closeMenu();
    else {
      showMenu();
      if (event.detail === 0) menuItems()[0].focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !dock.contains(event.target)) closeMenu();
  });
  dock.addEventListener('focusout', event => {
    if (event.relatedTarget && !dock.contains(event.relatedTarget)) closeMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    const inDock = dock.contains(event.target);
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(inDock);
      return;
    }
    if (!inDock || writingGrid.contains(event.target)) return;
    if (event.target.matches('.profile-shortcut') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const shortcuts = menuItems().filter(item => item.matches('.profile-shortcut'));
      const step = event.key === 'ArrowRight' ? 1 : -1;
      shortcuts[(shortcuts.indexOf(event.target) + step + shortcuts.length) % shortcuts.length].focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (menu.hidden) {
      if (event.target !== trigger || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      showMenu();
    }
    event.preventDefault();
    const items = menuItems();
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Home') items[0].focus();
    else if (event.key === 'End') items.at(-1).focus();
    else if (event.key === 'ArrowDown') items[(index + 1) % items.length].focus();
    else items[index <= 0 ? items.length - 1 : index - 1].focus();
  });
  settings.querySelector('.profile-settings-close').addEventListener('click', () => settings.close());

  function legacyProfile() {
    return normalizeProfile({
      username: localStorage.getItem(nameKey) ?? localStorage.getItem(legacyNameKey),
      avatar: localStorage.getItem(avatarKey) ?? localStorage.getItem(legacyAvatarKey),
    });
  }

  let profile;
  function applyProfile(value) {
    profile = normalizeProfile(value);
    username = profile?.username || defaultName;
    renderUsername();
    renderAvatar(profile?.avatar);
    avatarMessage.textContent = '';
    find('profileNameMessage').textContent = '';
  }
  let fallback;
  try { fallback = legacyProfile(); } catch { /* Local settings may be unavailable. */ }
  applyProfile(getLocalSnapshot().profile || fallback);
  window.diaryProfile = {
    current: () => profile,
    apply: value => applyProfile(value ?? fallback),
  };

  // Only adopt a new native revision here if *all* diary data except the
  // profile is unchanged. Never grant a stale editor permission to overwrite it.
  let refreshing = false;
  async function refreshProfile() {
    const handle = directoryHandle;
    const version = editVersion;
    const revision = handle?.revision;
    const clean = () => !migrating && !document.hidden && !saveTimer && !localSaveTimer && !latestFileSnapshot &&
      handle === directoryHandle && revision === handle?.revision && version === editVersion && syncReady &&
      !activeTex && !document.querySelector('dialog[open]') &&
      !composingStats && !fileWritePending && !hasPendingSync() && !settings.open && !mountConflict;
    if (refreshing || android || !handle?.nativeSync || !clean()) return;
    refreshing = true;
    try {
      const candidate = nativeSyncDirectory(handle);
      if (handle.journal) {
        if (!await handle.hasExternalChange() || !clean()) return;
        const snapshot = await readSnapshotFromDirectoryHandle(candidate, { requireDiary: true });
        if (!clean() || candidate.journal?.journal !== handle.journal.journal) return;
        // Only switch after the complete revision has been received. A partial
        // cloud update leaves the visible document and its write token untouched.
        directoryHandle = candidate;
        if (journalStore.diverged(handle.journal, candidate.journal) && snapshotsDiffer(handle.journalBase, snapshot)) {
          showMountConflict(handle.journalBase, snapshot);
          await persistDesktopDraft(handle.journalBase);
        } else applyJournalUpdate(snapshot, handle.journalBase);
        return;
      }
      const file = await candidate.getFileHandle('diary.json');
      if (candidate.revision === handle.revision || !clean()) return;
      const raw = JSON.parse(await (await file.getFile()).text());
      if (!normalizeProfile(raw?.profile) ||
          !(raw.version === SNAPSHOT_VERSION_V2 ? Array.isArray(raw.blocks) : typeof raw.doc === 'string')) return;
      const hydrated = await hydrateDirectorySnapshotAssets(raw, candidate, true);
      const remote = migrateSnapshot(hydrated, { sanitizeHTML: normalizeEditorHTML });
      if (!clean()) return;
      const local = getLocalSnapshot();
      if (snapshotsDiffer(local, { ...remote, profile: local.profile })) return;
      directoryHandle = candidate;
      trySaveLocalSnapshot(remote);
      rememberSyncedSnapshot(remote);
      applyProfile(remote.profile);
    } catch (error) {
      console.warn('暂时无法刷新个人资料', error);
    } finally {
      refreshing = false;
    }
  }
  if (desktopDirectoryAPI && !android) {
    window.addEventListener('focus', refreshProfile);
    setInterval(() => { if (directoryHandle?.journal) refreshProfile(); }, 4000);
  }

  function updateProfile(field, value) {
    const stamp = field + 'At';
    const next = normalizeProfile({ ...profile, [field]: value,
      [stamp]: Math.max(Date.now(), (profile?.[stamp] || 0) + 1) });
    if (!syncReady) {
      if (mountConflict || directoryHandle || fileHandle) throw new Error('日记尚未就绪');
      // The settings dialog is also available before the first diary is connected.
      localStorage.setItem(field === 'avatar' ? avatarKey : nameKey, value);
      fallback = next;
    } else {
      // Preserve the exact saved body, writing dates and counters on profile-only edits.
      flushEditorDraft();
      const snapshot = { ...getLocalSnapshot(), profile: next, savedAt: new Date().toISOString() };
      editVersion++;
      trySaveLocalSnapshot(snapshot);
      setPendingSync(true);
      queueFileWrite(snapshot);
    }
    profile = next;
    username = next.username || defaultName;
    if (field === 'avatar') renderAvatar(next.avatar);
    else renderUsername();
  }

  find('profileNameForm').addEventListener('submit', event => {
    event.preventDefault();
    const message = find('profileNameMessage');
    try {
      const next = usernameInput.value.trim().slice(0, 24);
      updateProfile('username', next);
      message.textContent = syncReady ? '用户名已更新。' : '用户名已保存在本机。';
    } catch {
      message.textContent = '用户名无法保存，请重试。';
    }
  });

  avatarChoose.addEventListener('click', () => avatarFile.click());
  avatarRemove.addEventListener('click', () => {
    try {
      updateProfile('avatar', '');
      avatarChoose.focus();
      avatarMessage.textContent = '已移除头像。';
    } catch {
      avatarMessage.textContent = '无法移除头像，请重试。';
    }
  });
  avatarFile.addEventListener('change', async () => {
    const link = directoryHandle || fileHandle;
    const file = avatarFile.files[0];
    avatarFile.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
      avatarMessage.textContent = '请选择 12 MB 以内的 PNG、JPEG 或 WebP 图片。';
      return;
    }
    avatarChoose.disabled = avatarRemove.disabled = true;
    try {
      const image = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      try {
        const edge = Math.min(image.width, image.height);
        canvas.getContext('2d').drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2,
          edge, edge, 0, 0, 128, 128);
      } finally {
        image.close();
      }
      const data = canvas.toDataURL('image/png');
      if (link !== (directoryHandle || fileHandle)) throw new Error('日记已切换');
      updateProfile('avatar', data);
      avatarMessage.textContent = syncReady ? '头像已更新。' : '头像已保存在本机。';
    } catch (error) {
      console.error('Unable to save avatar', error);
      avatarMessage.textContent = '图片无法打开或保存，请换一张重试。';
    } finally {
      avatarChoose.disabled = avatarRemove.disabled = false;
    }
  });

  // The old diary stays in place. Only remember the new folder once both
  // the source revision and a full round trip through the new reader agree.
  let migrating = false;
  settings.addEventListener('cancel', event => { if (migrating) event.preventDefault(); });
  migrate.addEventListener('click', async () => {
    if (migrating || !directoryHandle?.nativeSync || directoryHandle.journal || !syncReady) return;
    if (!confirm('请先确认其他设备已完成同步并停止编辑。将在当前目录下创建 Gravilog 2 子目录，核对通过后切换。原日记和附件保持原样。其他设备需使用 2.0 打开新目录。继续吗？')) return;
    const source = directoryHandle;
    migrating = true;
    const controls = [...settings.querySelectorAll('button,input')].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    try {
      flushEditorDraft();
      await fileWritePromise;
      await draftTail;
      const version = editVersion;
      const unchanged = () => source === directoryHandle && syncReady && !fileWritePending && !mountConflict &&
        !hasPendingSync() && !unsavedRecovery && !latestFileSnapshot && !composingStats && editVersion === version;
      if (!unchanged()) throw new Error('请先保存日记或处理冲突。');
      directoryMessage.textContent = '正在核对原日记和附件…';
      const original = nativeSyncDirectory(source);
      const snapshot = await readSnapshotFromDirectoryHandle(original, { requireDiary: true, migrating: true });
      const local = getLocalSnapshot();
      // A previous save may have externalized images and re-ordered HTML
      // attributes. Compare the canonical backup representation as well.
      if (!unchanged() || source.revision !== original.revision || (snapshotsDiffer(snapshot, local) &&
          snapshotsDiffer(snapshot, migrateSnapshot(snapshotToV2(local), {sanitizeHTML: normalizeEditorHTML})))) {
        throw new Error('当前内容和原文件不一致，请重新打开日记后再试。');
      }
      const link = await desktopDirectoryAPI.createJournalCopy(source.id, source.revision);
      directoryMessage.textContent = '正在创建并逐个校验分片…';
      const target = nativeSyncDirectory(link, null);
      await journalStore.publish(target, snapshot, { migrate: true });
      const verified = nativeSyncDirectory(link);
      const copy = await readSnapshotFromDirectoryHandle(verified, { requireDiary: true, migrating: true });
      if (!verified.journal || verified.revision !== target.revision || snapshotsDiffer(snapshot, copy) ||
          await source.hasExternalChange() || !unchanged()) throw new Error('数据有变化，未切换目录。');
      await desktopDirectoryAPI.remember(link.id);
      directoryHandle = verified;
      rememberSyncedSnapshot(copy);
      directoryMessage.textContent = '已核对并切换。请等待云盘上传完成，再在其他设备连接「' + link.name + '」。原日记已保留。';
    } catch (error) {
      console.warn('Journal migration stopped', error);
      directoryMessage.textContent = '未切换目录，原日记已保留。' +
        (error.name === 'DiarySyncUnavailable' || error.message.startsWith('当前内容') ? error.message :
          '请确认没有待同步的修改，检查磁盘空间和同步状态后重试。');
    } finally {
      migrating = false;
      controls.forEach(control => { control.disabled = false; });
      renderDirectory();
    }
  });

  directoryChoose.addEventListener('click', async () => {
    if (android) return;
    if (find('mountGate').classList.contains('checking')) {
      directoryMessage.textContent = '正在检查上次连接的目录，请稍后再试。';
      return;
    }
    if (!hasFSAP) {
      directoryMessage.textContent = '当前浏览器无法访问同步目录，请使用 Chrome 或 Edge。';
      return;
    }
    flushEditorDraft();
    if (mountConflict || fileWritePending || (syncReady && hasPendingSync())) {
      directoryMessage.textContent = '请先保存日记或处理同步冲突，再切换目录。';
      return;
    }
    directoryChoose.disabled = calendarRestore.disabled = true;
    directoryMessage.textContent = '';
    try {
      const previous = directoryHandle || fileHandle;
      const mounted = await chooseAndMountFile();
      const mountError = find('mountMsg').matches('.err');
      if (settings.open && (mounted || previous !== (directoryHandle || fileHandle))) settings.close();
      else if (mountError) directoryMessage.textContent = find('mountMsg').textContent;
    } catch (error) {
      if (error.name !== 'AbortError') {
        console.error('Unable to configure the sync directory', error);
        directoryMessage.textContent = '所选目录暂不可用，请检查目录权限。';
      }
    } finally {
      directoryChoose.disabled = false;
      renderDirectory();
    }
  });

  calendarRestore.hidden = android;
  calendarRestore.addEventListener('click', async () => {
    flushEditorDraft();
    if (mountConflict || fileWritePending || hasPendingSync()) {
      directoryMessage.textContent = '请等待日记同步完成，再恢复日历日程。';
      return;
    }
    calendarRestore.disabled = directoryChoose.disabled = true;
    try {
      await restoreCalendarFromCloud(message => { directoryMessage.textContent = message; });
    } finally {
      directoryChoose.disabled = false;
      renderDirectory();
    }
  });

  settingsAPI?.onOpen?.(openSettings);
  if (window.gravilogUpdater || settingsAPI?.versionInfo || window.GravilogUpdates) {
    find('profileVersionSection').hidden = false;
    if (settingsAPI?.versionInfo) {
      settingsAPI.versionInfo().then(({ version, notes }) => {
        find('profileVersion').textContent = `Gravilog v${version}`;
        const details = find('profileVersionNotes');
        for (const note of notes || []) {
          const item = document.createElement('li');
          item.textContent = note;
          details.querySelector('ul').append(item);
        }
        details.hidden = !notes?.length;
      }).catch(console.error);
    }
  }
  if (window.gravilogUpdater) {
    find('profileUpdateCheck').addEventListener('click', () => {
      settings.close();
      void checkForDesktopUpdate();
    });
  } else if (window.GravilogUpdates || settingsAPI?.downloadUpdate) {
    setupAppUpdates(settings, settingsAPI, window.GravilogUpdates);
  }
})();
