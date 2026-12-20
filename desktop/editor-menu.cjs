const { BrowserWindow, ipcMain, Menu } = require('electron');

const tableCommands = {
  行: [
    ['table-add-row:before', '上方新增行'], ['table-add-row:after', '下方新增行'],
    ['table-move-row:up', '向上移动一行'], ['table-move-row:down', '向下移动一行'],
    ['table-delete-row', '删除行'],
  ],
  列: [
    ['table-add-col:before', '左侧新增列'], ['table-add-col:after', '右侧新增列'],
    ['table-move-col:left', '向左移动一列'], ['table-move-col:right', '向右移动一列'],
    ['table-delete-col', '删除列'],
  ],
};

function registerEditorMenu(entry) {
  ipcMain.handle('gravilog-editor:context-menu', (event, options) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || frame.url !== entry || !options || typeof options !== 'object') return null;
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || window.isDestroyed()) return null;

    const editable = options.editable === true;
    const selected = options.selected === true;
    return new Promise(resolve => {
      const command = (id, label) => ({ label, click: () => resolve(id) });
      const items = [
        { role: 'cut', label: '剪切', enabled: editable && selected },
        { role: 'copy', label: '复制', enabled: selected },
        { role: 'paste', label: '粘贴', enabled: editable },
        { role: 'selectAll', label: '全选' },
      ];
      const actions = [];
      if (editable && options.book) actions.push(command('book', '关联书籍'));
      if (editable && options.fold === 'hide') actions.push(command('hide', '隐藏段落'));
      if (editable && options.fold === 'expand') actions.push(command('expand', '展开隐藏内容'));
      if (editable && options.task === 'capture') actions.push(command('task', '加入任务'));
      if (options.task === 'open') actions.push(command('task', '打开任务'));
      if (editable && options.table === true) {
        for (const [label, commands] of Object.entries(tableCommands)) {
          actions.push({ label, submenu: commands.map(([id, title]) => command(id, title)) });
        }
        actions.push(command('table-delete', '删除表格'));
      }
      if (actions.length) items.push({ type: 'separator' }, ...actions);

      const { width, height } = window.getContentBounds();
      const x = Number.isFinite(options.x) ? Math.max(0, Math.min(width - 1, Math.round(options.x))) : -1;
      const y = Number.isFinite(options.y) ? Math.max(0, Math.min(height - 1, Math.round(options.y))) : -1;
      const template = options.editable && options.readingStateMenu
        ? ['想读', '在读', '已读'].map(state => ({
          ...command(state, state), type: 'checkbox', checked: options.readingState === state,
          enabled: !Array.isArray(options.allowedReadingStates) || options.allowedReadingStates.includes(state),
        }))
        : items;
      Menu.buildFromTemplate(template).popup({
        window, frame, x, y,
        callback: () => setImmediate(resolve, null),
      });
    });
  });
}

module.exports = { registerEditorMenu };
