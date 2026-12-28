// Native code owns release selection, staging and installation. The renderer only
// sends commands and can defer installation until the diary has been saved.
function setupAppUpdates(settings, windows, android) {
  const find = id => document.getElementById(id);
  const panel = find('profileUpdatePanel');
  const check = find('profileUpdateCheck');
  const button = find('profileUpdateDownload');
  const progress = find('profileUpdateProgress');
  const message = find('profileUpdateMessage');
  const percent = find('profileUpdatePercent');
  const detail = find('profileUpdateDetail');
  const trigger = find('profileTrigger');
  const prompt = android && find('phoneUpdate');
  const later = find('phoneUpdateLater');
  const panelHome = panel.parentElement;
  const recheckInterval = 4 * 60 * 60 * 1000;
  const updateOpen = () => settings.open || prompt?.open;
  let startupFinished = false, automatic = false, lastCheck = 0;
  let version, size, next, autoInstall = false, locked = false;
  const mb = bytes => (bytes / 1048576).toFixed(1);
  const failures = {
    checkFailed: '无法检查更新，请检查网络后重试。',
    denied: '需要允许 Gravilog 安装应用。授权后即可继续。',
    invalid: '安装包校验失败，已停止安装。请重新下载。',
    downloadFailed: '下载或校验失败，请检查网络和可用空间后重试。',
    cancelled: '已取消安装，当前版本可以继续使用。',
    installFailed: '安装未完成，请检查安装权限和可用空间后重试。',
  };

  function show(title, hint = '', value, action, label) {
    panel.hidden = false;
    if (message.textContent !== title) message.textContent = title;
    detail.textContent = hint;
    progress.hidden = value === undefined;
    percent.textContent = Number.isFinite(value) ? value + '%' : '';
    if (Number.isFinite(value)) progress.value = value;
    else progress.removeAttribute('value');
    next = action;
    button.hidden = !action;
    if (action) button.textContent = label;
    if (settings.open && (locked || action)) panel.scrollIntoView({ block: 'nearest' });
    check.disabled = !action && !progress.hidden;
    if (prompt?.open) later.textContent = '关闭';
  }

  function lock(active) {
    locked = active;
    settings.toggleAttribute('data-installing', active);
    if (prompt) {
      prompt.toggleAttribute('data-installing', active);
      later.hidden = active;
    }
    for (const section of settings.querySelectorAll('header,section:not(#profileVersionSection)')) {
      section.inert = active;
    }
    if (!active) document.body.inert = false;
  }

  function ready(hint = '日记保存后即可继续安装。') {
    show('已下载 v' + version, hint, undefined, install, '继续安装');
  }

  function canInstall() {
    return updateOpen() && !document.hidden && syncReady && !mountConflict && !committingSelection &&
      !composingStats && !document.body.classList.contains('canvas-open') && !window.gravilogFolderBusy?.();
  }

  async function install() {
    if (locked || !updateOpen()) return;
    lock(true);
    show('正在保存日记', '等待本地保存和同步写入完成…', null);
    try {
      if (!canInstall() || !await prepareDiaryClose() || !canInstall() || hasPendingSync()) {
        lock(false);
        ready('请先关闭画布，等待日记保存或处理同步冲突，再继续安装。');
        return;
      }
    } catch {
      lock(false);
      ready('保存失败，已暂停更新。请检查日记和同步目录。');
      return;
    }
    try {
      receive('installing');
      if (android) android.install();
      else await windows.installUpdate();
    } catch { receive('installFailed'); }
  }

  async function download() {
    autoInstall = true;
    receive('downloading', 0);
    try {
      if (android) android.download();
      else {
        await windows.downloadUpdate();
        receive('ready');
      }
    } catch { receive('downloadFailed'); }
  }

  function offerUpdate() {
    if (!prompt || !automatic || !startupFinished || next !== download || document.hidden) return;
    automatic = false;
    // Never interrupt a conflict, an active edit or a dialog the user already opened.
    if (!syncReady || mountConflict || composingStats || document.activeElement?.isContentEditable ||
        document.querySelector('dialog[open], .canvas-overlay.show, .presenter.show, #profileMenu:not([hidden])')) return;
    later.before(panel);
    later.textContent = '稍后提醒';
    prompt.showModal();
  }

  async function lookup(background = false) {
    automatic = background;
    lastCheck = Date.now();
    show('正在检查更新…', '', null);
    trigger.classList.remove('has-update');
    trigger.removeAttribute('title');
    try {
      if (android) android.check();
      else {
        const update = await windows.checkForUpdates();
        receive(update ? 'available' : 'latest', update?.size, update?.version);
      }
    } catch { receive('checkFailed'); }
  }

  function receive(phase, value, target) {
    switch (phase) {
      case 'available':
        version = target;
        size = value;
        trigger.classList.add('has-update');
        trigger.title = '有新版本，请打开设置更新';
        show('发现新版本 v' + version, mb(size) + ' MB · ' + (android
          ? '安装时可能需要系统确认，更新后请重新打开应用。'
          : '安装前将保存日记，完成后自动重启应用。'), undefined, download, '下载并安装');
        offerUpdate();
        break;
      case 'latest':
        show('已是最新版本');
        break;
      case 'permission':
        show('等待安装授权', '请允许 Gravilog 安装应用，然后返回。', null);
        break;
      case 'downloading':
        show('正在下载 v' + version, mb(value) + ' / ' + mb(size) + ' MB', Math.floor(100 * value / size));
        break;
      case 'verifying':
        show('正在校验安装包', '核对更新文件的完整性…', null);
        break;
      case 'ready':
        if (autoInstall && updateOpen() && !document.hidden) void install();
        else ready();
        break;
      case 'installing':
        show('正在安装 v' + version, android ? '系统正在处理更新，请稍候。' : '即将关闭应用，安装窗口将继续显示进度。', value ?? null);
        break;
      case 'confirm':
        show('等待系统确认', '请在系统安装窗口中确认更新。', null);
        break;
      case 'installed':
        lock(false);
        trigger.classList.remove('has-update');
        show('安装完成', '请重新打开 Gravilog。', 100);
        break;
      default:
        if (!failures[phase]) return;
        if (locked) lock(false);
        if (phase === 'checkFailed') show(failures[phase]);
        else show('更新已暂停', failures[phase], undefined, download, phase === 'denied' ? '前往授权' : '重新下载');
    }
  }

  if (android) {
    find('profileVersion').textContent = 'Gravilog v' + android.version();
    window.gravilogUpdateEvent = receive;
    if (prompt) {
      window.addEventListener('gravilog-started', () => {
        startupFinished = true;
        offerUpdate();
      }, { once: true });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || !startupFinished || updateOpen() || locked) return;
        if (automatic && next === download) offerUpdate();
        else if (!check.disabled && (!next || next === download) && Date.now() - lastCheck >= recheckInterval) {
          void lookup(true);
        }
      });
      later.addEventListener('click', () => prompt.close());
      prompt.addEventListener('cancel', event => { if (locked) event.preventDefault(); });
      prompt.addEventListener('close', () => {
        autoInstall = false;
        panelHome.append(panel);
      });
    }
  } else windows.onUpdate(({ phase, bytes }) => receive(phase, bytes));
  settings.addEventListener('cancel', event => { if (locked) event.preventDefault(); });
  settings.addEventListener('close', () => { autoInstall = false; });
  button.addEventListener('click', () => { void next?.(); });
  check.addEventListener('click', () => lookup());
  void lookup(true);
}
