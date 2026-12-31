const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gravilogEditorMenu', {
  show: options => ipcRenderer.invoke('gravilog-editor:context-menu', options),
});

let windowVisible = false;
ipcRenderer.on('gravilog-window:visible', (_, visible) => {
  windowVisible = visible;
  window.dispatchEvent(new Event('gravilog-window-visibility'));
});
contextBridge.exposeInMainWorld('gravilogAppearance', {
  windowVisible: () => windowVisible,
  setDark: (dark, automatic) => ipcRenderer.send('gravilog-appearance:set', dark, automatic),
});

contextBridge.exposeInMainWorld('desktopDiarySync', {
  desktopDrafts: true,
  readJournalParts: (id, refs) => ipcRenderer.invoke('diary-sync:parts', id, refs),
  maintainJournal: (id, revision) => ipcRenderer.invoke('diary-sync:maintain', id, revision),
  createJournalCopy: (id, revision) => ipcRenderer.invoke('diary-sync:journal-copy', id, revision),
  revision: id => ipcRenderer.invoke('diary-sync:revision', id),
  unchangedResources: (id, paths) => ipcRenderer.invoke('diary-sync:resources', id, paths),
  legacyFallback: true,
  confirmCopyToEmpty: true,
  restore: () => ipcRenderer.invoke('diary-sync:restore'),
  choose: () => ipcRenderer.invoke('diary-sync:choose'),
  remember: id => ipcRenderer.invoke('diary-sync:remember', id),
  readDraft: id => ipcRenderer.invoke('diary-sync:recovery', id),
  saveDraft: (id, snapshot) => ipcRenderer.invoke('diary-sync:recovery', id, snapshot),
  saveDraftBlocks: (id, change) => ipcRenderer.invoke('diary-sync:recovery-blocks', id, change),
  clearDraft: id => ipcRenderer.invoke('diary-sync:recovery', id, null),
  read: (id, file) => ipcRenderer.invoke('diary-sync:read', id, file),
  write: (id, file, data, revision) => ipcRenderer.invoke('diary-sync:write', id, file, data, revision),
});

contextBridge.exposeInMainWorld('gravilogWindows', {
  versionInfo: () => ipcRenderer.invoke('gravilog-windows:version'),
  checkForUpdates: () => ipcRenderer.invoke('gravilog-windows:check-update'),
  downloadUpdate: () => ipcRenderer.invoke('gravilog-windows:download-update'),
  installUpdate: () => ipcRenderer.invoke('gravilog-windows:install-update'),
  onUpdate: callback => ipcRenderer.on('gravilog-windows:progress', (_, state) => callback(state)),
});

contextBridge.exposeInMainWorld('gravilogDouban', {
  search: (title,start) => ipcRenderer.invoke('library:douban','search',title,start),
  book: id => ipcRenderer.invoke('library:douban','book',id),
});
contextBridge.exposeInMainWorld('gravilogBookSources', {
  lookup: isbn => ipcRenderer.invoke('library:lookup-isbn',isbn),
  title: title => ipcRenderer.invoke('library:lookup-title',title),
});
