const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gravilogBookOCR',{read:image=>ipcRenderer.invoke('library:recognize',image),shelf:image=>ipcRenderer.invoke('library:recognize',image,'shelf')});

contextBridge.exposeInMainWorld('gravilogEditorMenu', {
  show: options => ipcRenderer.invoke('gravilog-editor:context-menu', options),
});

let systemDark = process.argv.includes('--gravilog-system-appearance=dark');
ipcRenderer.on('gravilog-appearance:system', (_, theme) => {
  systemDark = theme === 'dark';
  window.dispatchEvent(new Event('gravilog-system-appearance'));
});
let windowVisible = false;
ipcRenderer.on('gravilog-window:visible', (_, visible) => {
  windowVisible = visible;
  window.dispatchEvent(new Event('gravilog-window-visibility'));
});
contextBridge.exposeInMainWorld('gravilogAppearance', {
  windowVisible: () => windowVisible,
  systemDark: () => systemDark,
  setDark: (dark, automatic) => ipcRenderer.send('gravilog-appearance:set', dark, automatic),
});

contextBridge.exposeInMainWorld('desktopDiarySync', {
  desktopDrafts: true,
  readJournalParts: (id, refs) => ipcRenderer.invoke('diary-sync:parts', id, refs),
  maintainJournal: (id, revision) => ipcRenderer.invoke('diary-sync:maintain', id, revision),
  createJournalCopy: (id, revision) => ipcRenderer.invoke('diary-sync:journal-copy', id, revision),
  revision: id => ipcRenderer.invoke('diary-sync:revision', id),
  unchangedResources: (id, paths) => ipcRenderer.invoke('diary-sync:resources', id, paths),
  confirmCopyToEmpty: true,
  restore: () => ipcRenderer.invoke('diary-sync:restore'),
  choose: () => ipcRenderer.invoke('diary-sync:choose'),
  remember: id => ipcRenderer.invoke('diary-sync:remember', id),
  readDraft: id => ipcRenderer.invoke('diary-sync:recovery', id),
  saveDraft: (id, snapshot) => ipcRenderer.invoke('diary-sync:recovery', id, snapshot),
  clearDraft: id => ipcRenderer.invoke('diary-sync:recovery', id, null),
  read: (id, file) => ipcRenderer.invoke('diary-sync:read', id, file),
  write: (id, file, data, revision) => ipcRenderer.invoke('diary-sync:write', id, file, data, revision),
});

contextBridge.exposeInMainWorld('gravilogUpdater', {
  onCheck: callback => { ipcRenderer.on('gravilog-update:check', () => callback()); },
  prepare: () => ipcRenderer.invoke('gravilog-update:prepare'),
  install: () => ipcRenderer.invoke('gravilog-update:install'),
});

contextBridge.exposeInMainWorld('gravilogSettings', {
  platform: 'darwin',
  versionInfo: () => ipcRenderer.invoke('gravilog-settings:version'),
  onOpen: callback => { ipcRenderer.on('gravilog-settings:open', () => callback()); },
});

contextBridge.exposeInMainWorld('gravilogDouban', {
  search: (title,start) => ipcRenderer.invoke('library:douban','search',title,start),
  book: id => ipcRenderer.invoke('library:douban','book',id),
});
contextBridge.exposeInMainWorld('gravilogBookSources', { lookup: isbn => ipcRenderer.invoke('library:lookup-isbn',isbn), title: title => ipcRenderer.invoke('library:lookup-title',title), epub: bytes => ipcRenderer.invoke('library:epub-metadata',bytes) });
