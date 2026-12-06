(() => {
  const api = window.gravilogWindows;
  if (!api) return;

  const avatarKey = 'gravilog_windows_avatar';
  document.body.classList.add('windows-client');
  const header = document.createElement('header');
  header.className = 'windows-titlebar';
  header.innerHTML = `<div class="windows-titlebar-content">
    <div class="windows-brand"><img src="./gravilog.png" alt="" draggable="false">Gravilog</div>
    <button class="windows-settings-button" type="button" aria-haspopup="dialog" aria-controls="windowsSettings">
      <img alt="" hidden><span class="windows-settings-symbol" aria-hidden="true">⚙</span>设置
    </button>
  </div>`;
  document.body.prepend(header);

  const settings = document.createElement('dialog');
  settings.id = 'windowsSettings';
  settings.className = 'windows-settings';
  settings.setAttribute('aria-labelledby', 'windowsSettingsTitle');
  settings.innerHTML = `
    <div class="windows-settings-header">
      <h1 id="windowsSettingsTitle">设置</h1>
      <button class="windows-settings-close" type="button" aria-label="关闭设置" autofocus>×</button>
    </div>
    <section aria-labelledby="windowsProfileTitle">
      <h2 id="windowsProfileTitle">头像</h2>
      <div class="windows-setting-row">
        <div class="windows-avatar" aria-hidden="true"><img alt="" hidden><span>G</span></div>
        <div class="windows-setting-copy">本机头像</div>
        <div class="windows-setting-actions">
          <button id="windowsAvatarChoose" type="button">选择图片</button>
          <button id="windowsAvatarRemove" type="button" hidden>移除</button>
          <input id="windowsAvatarFile" type="file" accept="image/png,image/jpeg,image/webp" hidden>
        </div>
      </div>
      <p id="windowsAvatarMessage" role="status"></p>
    </section>
    <section aria-labelledby="windowsDirectoryTitle">
      <h2 id="windowsDirectoryTitle">同步目录</h2>
      <div class="windows-setting-row">
        <div id="windowsDirectoryName" class="windows-setting-copy">未连接目录</div>
        <button id="windowsDirectoryChoose" type="button">选择目录…</button>
      </div>
      <p id="windowsDirectoryMessage" role="status"></p>
    </section>
    <section aria-labelledby="windowsVersionTitle">
      <h2 id="windowsVersionTitle">应用版本</h2>
      <div class="windows-setting-row">
        <div id="windowsVersion" class="windows-setting-copy">Gravilog · Windows x64</div>
        <button id="windowsUpdateCheck" type="button">检查更新</button>
      </div>
      <p id="windowsUpdateMessage" role="status"></p>
      <button id="windowsUpdateDownload" type="button" hidden>下载 Windows 安装包</button>
      <details id="windowsVersionNotes" hidden>
        <summary>本次更新</summary>
        <ul></ul>
      </details>
    </section>`;
  document.body.append(settings);

  const find = id => settings.querySelector('#' + id);
  const settingsButton = header.querySelector('button');
  const avatarFile = find('windowsAvatarFile');
  const avatarChoose = find('windowsAvatarChoose');
  const avatarRemove = find('windowsAvatarRemove');
  const avatarMessage = find('windowsAvatarMessage');
  const directoryChoose = find('windowsDirectoryChoose');
  const directoryMessage = find('windowsDirectoryMessage');
  const updateCheck = find('windowsUpdateCheck');
  const updateDownload = find('windowsUpdateDownload');
  const updateMessage = find('windowsUpdateMessage');

  function renderAvatar(data) {
    const valid = /^data:image\/png;base64,[\w+/]+=*$/.test(data || '');
    for (const image of [header.querySelector('button img'), settings.querySelector('.windows-avatar img')]) {
      if (valid) image.src = data;
      else image.removeAttribute('src');
      image.hidden = !valid;
      image.nextElementSibling.hidden = valid;
    }
    avatarRemove.hidden = !valid;
  }

  function renderDirectory() {
    const handle = directoryHandle || fileHandle;
    find('windowsDirectoryName').textContent = handle?.name || '未连接目录';
    directoryChoose.textContent = directoryHandle ? '更换目录…' : '选择目录…';
  }

  settingsButton.addEventListener('click', () => {
    renderDirectory();
    settings.showModal();
  });
  settings.querySelector('.windows-settings-close').addEventListener('click', () => settings.close());
  settings.addEventListener('click', event => event.stopPropagation());

  try { renderAvatar(localStorage.getItem(avatarKey)); }
  catch { renderAvatar(null); }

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
      const directory = await window.showDirectoryPicker({ mode: 'readwrite' });
      if (await directory.queryPermission({ mode: 'readwrite' }) !== 'granted') {
        directoryMessage.textContent = '请选择允许读写的同步目录。';
        return;
      }
      const diary = await directory.getFileHandle('diary.json').catch(error => {
        if (error.name !== 'NotFoundError') throw error;
        return null;
      });
      if (diary && (await diary.getFile()).size) {
        await readSnapshotFromDirectoryHandle(directory, { requireDiary: true });
      }
      if (settings.open) settings.close();
      lockEditorForSync();
      await chooseAndMountFile(directory);
    } catch (error) {
      if (error.name !== 'AbortError') {
        console.error('Unable to configure the sync directory', error);
        directoryMessage.textContent = '所选目录暂不可用。请检查目录权限及其中的日记文件。';
      }
    } finally {
      directoryChoose.disabled = false;
      renderDirectory();
    }
  });

  api.versionInfo().then(({version, notes}) => {
    find('windowsVersion').textContent = `Gravilog v${version} · Windows x64`;
    const details = find('windowsVersionNotes');
    for (const note of notes) {
      const item = document.createElement('li');
      item.textContent = note;
      details.querySelector('ul').append(item);
    }
    details.hidden = false;
  }).catch(console.error);

  updateCheck.addEventListener('click', async () => {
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
