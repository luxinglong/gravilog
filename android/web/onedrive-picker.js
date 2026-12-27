// Folder names are for display only. A selection is bound to a drive and a
// driveItem, then rechecked by the native bridge before anything is mounted.
function pickOneDriveFolder() {
  const dialog = document.createElement('dialog');
  dialog.id = 'oneDrivePicker';
  dialog.setAttribute('aria-labelledby', 'oneDrivePickerTitle');
  dialog.innerHTML = `
    <header><h2 id="oneDrivePickerTitle">选择日记文件夹</h2><button data-cancel>取消</button></header>
    <nav aria-label="OneDrive 位置">
      <button data-root>根目录</button><button data-documents>文档</button>
      <button data-back>上一级</button><button data-refresh>刷新</button>
    </nav>
    <p data-path></p>
    <div data-folders></div>
    <p role="status"></p>
    <footer><button data-manual>手动输入路径</button><button data-connect disabled>连接此文件夹</button></footer>`;
  const get = attr => dialog.querySelector('[data-' + attr + ']');
  const status = dialog.querySelector('[role=status]');
  const list = get('folders');
  const path = get('path');
  const connect = get('connect');
  let trail = [];
  let current = null;
  let selection = null;
  let lastRequest = [{}, []];

  function busy(value) {
    dialog.querySelectorAll('button:not([data-cancel])').forEach(button => { button.disabled = value; });
    get('back').disabled = value || !trail.length;
    connect.disabled = value || !current?.hasDiary;
  }

  async function browse(location, parents) {
    busy(true);
    current = null;
    lastRequest = [location, parents];
    list.replaceChildren();
    status.textContent = '正在读取 OneDrive 文件夹…';
    path.textContent = '';
    try {
      const result = await desktopDirectoryAPI.browseOneDrive(location);
      if (!dialog.open) return;
      trail = location.documents || location.id ? [...parents, { name: result.name, id: result.id }] : [];
      current = result;
      path.textContent = ['OneDrive', ...trail.map(item => item.name)].join(' / ');
      for (const folder of result.folders.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }))) {
        const button = document.createElement('button');
        button.textContent = folder.name;
        button.setAttribute("aria-label", folder.name);
        button.onclick = () => browse({ id: folder.id }, trail);
        list.append(button);
      }
      list.scrollTop = 0;
      status.textContent = result.hasDiary ? '已找到 diary.json，可以连接。' :
        !trail.length ? '请选择包含 diary.json 的文件夹。可点「文档」打开账号的文档目录。' :
          '这里没有 diary.json。请进入子文件夹，或检查电脑和手机是否使用同一账号、文件是否已经上传。';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy(false);
    }
  }

  async function choose(args) {
    busy(true);
    status.textContent = '正在检查 diary.json…';
    try {
      const result = await desktopDirectoryAPI.selectOneDrive(args);
      if (!dialog.open) return;
      selection = result;
      dialog.close();
    } catch (error) {
      status.textContent = error.message;
      busy(false);
    }
  }

  get('root').onclick = () => browse({}, []);
  get('documents').onclick = () => browse({ documents: true }, []);
  get('back').onclick = () => browse(trail.length > 1 ? { id: trail.at(-2).id } : {}, trail.slice(0, -2));
  get('refresh').onclick = () => browse(...lastRequest);
  get('cancel').onclick = () => dialog.close();
  get('manual').onclick = () => {
    const input = prompt('输入相对于 OneDrive 根目录的路径，例如 Documents/Gravilog。', trail.map(item => item.name).join('/'));
    if (input?.trim()) choose({ path: input.trim().replace(/^\/+|\/+$/g, '') || '/' });
  };
  connect.onclick = () => choose({
    id: current.id, drive: current.drive, path: trail.map(item => item.name).join('/') || '/',
  });
  const result = new Promise(resolve => {
    dialog.onclose = () => { dialog.remove(); resolve(selection); };
  });
  document.body.append(dialog);
  dialog.showModal();
  browse({}, []);
  return result;
}
