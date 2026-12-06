(() => {
  const api = window.gravilogSettings;
  if (!api) return;

  const avatarKey = 'gravilog_desktop_avatar';
  const nameKey = 'gravilog_desktop_username';
  const defaultName = '本机用户';
  let username = defaultName;
  document.body.classList.add('desktop-client', api.platform === 'darwin' ? 'macos-client' : 'windows-client');
  const header = document.createElement('header');
  header.className = 'desktop-titlebar';
  header.innerHTML = `<div class="desktop-titlebar-content">
    <div class="desktop-brand"><img src="./gravilog.png" alt="" draggable="false">Gravilog</div>
    <button class="desktop-profile-button" type="button" aria-label="个人菜单" aria-haspopup="menu" popovertarget="desktopProfileMenu">
      <img alt="" hidden><span aria-hidden="true">G</span>
    </button>
  </div>`;
  document.body.prepend(header);

  const profile = document.createElement('div');
  profile.id = 'desktopProfileMenu';
  profile.className = 'desktop-profile-menu';
  profile.setAttribute('popover', '');
  profile.setAttribute('role', 'menu');
  profile.setAttribute('aria-label', '个人菜单');
  profile.innerHTML = `
    <div class="desktop-profile-heading" role="presentation">
      <div class="desktop-avatar" aria-hidden="true"><img alt="" hidden><span>G</span></div>
      <span class="desktop-profile-name"></span>
    </div>
    <button type="button" role="menuitem">设置</button>
    <button type="button" role="menuitem">检查更新</button>`;
  document.body.append(profile);

  const settings = document.createElement('dialog');
  settings.id = 'desktopSettings';
  settings.className = 'desktop-settings';
  settings.setAttribute('aria-labelledby', 'desktopSettingsTitle');
  settings.innerHTML = `
    <div class="desktop-settings-header">
      <h1 id="desktopSettingsTitle">设置</h1>
      <button class="desktop-settings-close" type="button" aria-label="关闭设置" autofocus>×</button>
    </div>
    <section aria-labelledby="desktopProfileTitle">
      <h2 id="desktopProfileTitle">头像</h2>
      <div class="desktop-setting-row">
        <div class="desktop-avatar" aria-hidden="true"><img alt="" hidden><span>G</span></div>
        <div class="desktop-setting-copy">本机头像</div>
        <div class="desktop-setting-actions">
          <button id="desktopAvatarChoose" type="button">选择图片</button>
          <button id="desktopAvatarRemove" type="button" hidden>移除</button>
          <input id="desktopAvatarFile" type="file" accept="image/png,image/jpeg,image/webp" hidden>
        </div>
      </div>
      <p id="desktopAvatarMessage" role="status"></p>
      <form class="desktop-name-form">
        <label for="desktopUserName">用户名</label>
        <div class="desktop-setting-row">
          <input id="desktopUserName" type="text" autocomplete="off" maxlength="24" placeholder="本机用户">
          <button type="submit">保存</button>
        </div>
        <p id="desktopNameMessage" role="status"></p>
      </form>
    </section>
    <section aria-labelledby="desktopDirectoryTitle">
      <h2 id="desktopDirectoryTitle">同步目录</h2>
      <div class="desktop-setting-row">
        <div class="desktop-setting-copy">
          <span class="desktop-directory-label" id="desktopDirectoryLabel">当前链接目录</span>
          <div id="desktopDirectoryName">未连接目录</div>
        </div>
        <button id="desktopDirectoryChoose" type="button">选择目录…</button>
      </div>
      <p id="desktopDirectoryMessage" role="status"></p>
    </section>
    <section aria-labelledby="desktopVersionTitle">
      <h2 id="desktopVersionTitle">应用版本</h2>
      <div class="desktop-setting-row">
        <div id="desktopVersion" class="desktop-setting-copy">Gravilog</div>
        <button id="desktopUpdateCheck" type="button">检查更新</button>
      </div>
      <p id="desktopUpdateMessage" role="status"></p>
      <button id="desktopUpdateDownload" type="button" hidden>下载 Windows 安装包</button>
      <details id="desktopVersionNotes" hidden>
        <summary>本次更新</summary>
        <ul></ul>
      </details>
    </section>`;
  document.body.append(settings);

  const find = id => settings.querySelector('#' + id);
  const profileButton = header.querySelector('button');
  const [openSettings, quickUpdate] = profile.querySelectorAll('button');
  const nameInput = find('desktopUserName');
  const avatarFile = find('desktopAvatarFile');
  const avatarChoose = find('desktopAvatarChoose');
  const avatarRemove = find('desktopAvatarRemove');
  const avatarMessage = find('desktopAvatarMessage');
  const directoryChoose = find('desktopDirectoryChoose');
  const directoryMessage = find('desktopDirectoryMessage');
  const updateCheck = find('desktopUpdateCheck');
  const updateDownload = find('desktopUpdateDownload');
  const updateMessage = find('desktopUpdateMessage');

  function renderAvatar(data) {
    const valid = /^data:image\/png;base64,[\w+/]+=*$/.test(data || '');
    for (const image of [profileButton.querySelector('img'), profile.querySelector('img'), settings.querySelector('.desktop-avatar img')]) {
      if (valid) image.src = data;
      else image.removeAttribute('src');
      image.hidden = !valid;
      image.nextElementSibling.hidden = valid;
    }
    avatarRemove.hidden = !valid;
  }

  function renderUsername() {
    profile.querySelector('.desktop-profile-name').textContent = username;
    nameInput.value = username === defaultName ? '' : username;
    const initial = username === defaultName ? 'G' : Array.from(username)[0].toUpperCase();
    for (const placeholder of [profileButton.querySelector('span'), profile.querySelector('.desktop-avatar span'),
      settings.querySelector('.desktop-avatar span')]) placeholder.textContent = initial;
  }

  function renderDirectory() {
    const handle = directoryHandle || fileHandle;
    find('desktopDirectoryLabel').textContent = fileHandle && !directoryHandle ? '当前链接文件' : '当前链接目录';
    const location = find('desktopDirectoryName');
    const fullPath = directoryHandle?.displayPath;
    location.textContent = fullPath || (handle ? '旧版连接未提供完整路径' : '未连接目录');
    directoryChoose.textContent = fullPath ? '更换目录…' : handle ? '重新选择原目录…' : '选择目录…';
    return !fullPath && handle ? '重新选择一次原同步目录，即可显示并记住完整路径。' : '';
  }

  function showSettings() {
    profile.hidePopover();
    if (settings.open) return;
    directoryMessage.textContent = renderDirectory();
    renderUsername();
    settings.showModal();
  }
  openSettings.addEventListener('click', showSettings);
  api.onOpen?.(showSettings);
  quickUpdate.addEventListener('click', () => {
    showSettings();
    updateCheck.focus();
    updateCheck.click();
  });
  profile.addEventListener('toggle', event => {
    if (event.newState === 'open') openSettings.focus();
  });
  profile.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const first = event.key === 'Home' || (event.key !== 'End' && document.activeElement === quickUpdate);
    (first ? openSettings : quickUpdate).focus();
  });
  settings.querySelector('.desktop-settings-close').addEventListener('click', () => settings.close());
  settings.addEventListener('close', () => profileButton.focus());
  settings.addEventListener('click', event => event.stopPropagation());

  try {
    if (api.platform === 'win32') {
      for (const [key, legacy] of [[nameKey, 'gravilog_windows_username'], [avatarKey, 'gravilog_windows_avatar']]) {
        const value = localStorage.getItem(legacy);
        if (value !== null) {
          if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
          localStorage.removeItem(legacy);
        }
      }
    }
    username = localStorage.getItem(nameKey)?.trim() || defaultName;
    renderAvatar(localStorage.getItem(avatarKey));
  }
  catch { renderAvatar(null); }
  renderUsername();
  settings.querySelector('.desktop-name-form').addEventListener('submit', event => {
    event.preventDefault();
    const message = find('desktopNameMessage');
    try {
      const next = nameInput.value.trim().slice(0, 24);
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
    avatarChoose.disabled = true;
    avatarRemove.disabled = true;
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
        avatarMessage.textContent = '请选择 12 MB 以内的 PNG、JPEG 或 WebP 图片。';
        return;
      }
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
      avatarChoose.disabled = false;
      avatarRemove.disabled = false;
    }
  });

  directoryChoose.addEventListener('click', async () => {
    if (document.getElementById('mountGate').classList.contains('checking')) {
      directoryMessage.textContent = '正在检查上次连接的目录，请稍后再试。';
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
      const previous = directoryHandle;
      const mounted = await chooseAndMountFile();
      if (settings.open && (mounted || previous !== directoryHandle)) settings.close();
    } catch (error) {
      if (error.name !== 'AbortError') {
        console.error('Unable to configure the sync directory', error);
        directoryMessage.textContent = '所选目录暂不可用。请检查目录权限及其中的日记文件。';
      }
    } finally {
      directoryChoose.disabled = false;
      const hint = renderDirectory();
      if (!directoryMessage.textContent) directoryMessage.textContent = hint;
    }
  });

  api.versionInfo().then(({version, notes}) => {
    find('desktopVersion').textContent = `Gravilog v${version} · ${api.platform === 'darwin' ? 'macOS · Apple 芯片' : 'Windows x64'}`;
    const details = find('desktopVersionNotes');
    for (const note of notes) {
      const item = document.createElement('li');
      item.textContent = note;
      details.querySelector('ul').append(item);
    }
    details.hidden = false;
  }).catch(console.error);

  updateCheck.addEventListener('click', async () => {
    if (api.platform === 'darwin') {
      settings.close();
      await checkForDesktopUpdate();
      return;
    }
    updateCheck.disabled = true;
    updateDownload.hidden = true;
    updateMessage.textContent = '正在检查更新…';
    try {
      const version = await api.checkForUpdates();
      updateMessage.textContent = version ? `发现 Windows 新版本 v${version}。` : '当前已是最新的 Windows 版本。';
      updateDownload.hidden = !version;
    } catch (error) {
      console.error('Unable to check Windows updates', error);
      updateMessage.textContent = '无法检查更新，请检查与 GitHub 的网络连接。';
    } finally {
      updateCheck.disabled = false;
    }
  });
  updateDownload.addEventListener('click', async () => {
    updateDownload.disabled = true;
    try {
      await api.openUpdate();
      updateMessage.textContent = '已在浏览器中打开下载。安装前请保存日记并关闭 Gravilog。';
    } catch (error) {
      console.error('Unable to open Windows update', error);
      updateMessage.textContent = '无法打开浏览器，请稍后重试。';
    } finally {
      updateDownload.disabled = false;
    }
  });
})();
