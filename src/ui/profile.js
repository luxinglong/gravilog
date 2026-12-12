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
  const settings = find('profileSettings');
  const avatarFile = find('profileAvatarFile');
  const avatarChoose = find('profileAvatarChoose');
  const avatarRemove = find('profileAvatarRemove');
  const avatarMessage = find('profileAvatarMessage');
  const usernameInput = find('profileUsername');
  const directoryChoose = find('profileDirectoryChoose');
  const directoryMessage = find('profileDirectoryMessage');
  const settingsAPI = window.gravilogSettings || window.gravilogWindows;
  let username = defaultName;

  function showMenu() {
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
    location.textContent = directoryHandle?.displayPath || handle?.name || '未连接目录';
    location.title = location.textContent;
    directoryChoose.textContent = !handle ? '选择目录…' : directoryHandle ? '更换目录…' : '更换文件…';
  }

  function openSettings() {
    closeMenu(true);
    if (settings.open) return;
    renderDirectory();
    renderUsername();
    settings.showModal();
  }

  window.closeProfileMenu = closeMenu;
  window.openProfileSettings = openSettings;

  const menuItems = () => Array.from(menu.querySelectorAll('button:not(:disabled)'));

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
  dock.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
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

  try {
    username = (localStorage.getItem(nameKey) ?? localStorage.getItem(legacyNameKey))?.trim() || defaultName;
    renderAvatar(localStorage.getItem(avatarKey) ?? localStorage.getItem(legacyAvatarKey));
  } catch {
    renderAvatar(null);
  }
  renderUsername();

  find('profileNameForm').addEventListener('submit', event => {
    event.preventDefault();
    const message = find('profileNameMessage');
    try {
      const next = usernameInput.value.trim().slice(0, 24);
      localStorage.setItem(nameKey, next);
      username = next || defaultName;
      renderUsername();
      message.textContent = '用户名已保存。';
    } catch {
      message.textContent = '用户名无法保存，请重试。';
    }
  });

  avatarChoose.addEventListener('click', () => avatarFile.click());
  avatarRemove.addEventListener('click', () => {
    try {
      localStorage.removeItem(legacyAvatarKey);
      localStorage.removeItem(avatarKey);
      renderAvatar(null);
      avatarChoose.focus();
      avatarMessage.textContent = '已移除头像。';
    } catch {
      avatarMessage.textContent = '无法移除本机头像，请重试。';
    }
  });
  avatarFile.addEventListener('change', async () => {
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
      localStorage.setItem(avatarKey, data);
      renderAvatar(data);
      avatarMessage.textContent = '头像已保存在本机。';
    } catch (error) {
      console.error('Unable to save avatar', error);
      avatarMessage.textContent = '图片无法打开或保存，请换一张重试。';
    } finally {
      avatarChoose.disabled = avatarRemove.disabled = false;
    }
  });

  directoryChoose.addEventListener('click', async () => {
    const phoneFolder = find('phoneLinkFolder');
    if (phoneFolder) {
      settings.close();
      phoneFolder.click();
      return;
    }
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
    directoryChoose.disabled = true;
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

  settingsAPI?.onOpen?.(openSettings);
  const updateCheck = find('profileUpdateCheck');
  const updateMessage = find('profileUpdateMessage');
  const updateDownload = find('profileUpdateDownload');
  if (settingsAPI?.versionInfo || window.gravilogUpdater) {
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
  updateCheck.addEventListener('click', async () => {
    if (window.gravilogUpdater) {
      settings.close();
      await checkForDesktopUpdate();
      return;
    }
    if (!settingsAPI?.checkForUpdates) return;
    updateCheck.disabled = true;
    updateDownload.hidden = true;
    updateMessage.textContent = '正在检查更新…';
    try {
      const version = await settingsAPI.checkForUpdates();
      updateMessage.textContent = version ? `发现新版本 v${version}。` : '当前已是最新版本。';
      updateDownload.hidden = !version;
    } catch (error) {
      console.error('Unable to check updates', error);
      updateMessage.textContent = '无法检查更新，请稍后重试。';
    } finally {
      updateCheck.disabled = false;
    }
  });
  updateDownload.addEventListener('click', async () => {
    updateDownload.disabled = true;
    try {
      await settingsAPI.openUpdate();
      updateMessage.textContent = '已打开浏览器中的下载页面。';
    } catch (error) {
      console.error('Unable to open update', error);
      updateMessage.textContent = '无法打开浏览器，请稍后重试。';
    } finally {
      updateDownload.disabled = false;
    }
  });
})();
