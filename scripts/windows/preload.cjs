const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gravilogEditorMenu', {
  show: options => ipcRenderer.invoke('gravilog-editor:context-menu', options),
});

contextBridge.exposeInMainWorld('gravilogAppearance', {
  setDark: dark => ipcRenderer.send('gravilog-appearance:set', dark),
});

contextBridge.exposeInMainWorld('desktopDiarySync', {
  legacyFallback: true,
  confirmCopyToEmpty: true,
  retrySave: true,
  restore: () => ipcRenderer.invoke('diary-sync:restore'),
  choose: () => ipcRenderer.invoke('diary-sync:choose'),
  remember: id => ipcRenderer.invoke('diary-sync:remember', id),
  readDraft: id => ipcRenderer.invoke('diary-sync:recovery', id),
  saveDraft: (id, snapshot) => ipcRenderer.invoke('diary-sync:recovery', id, snapshot),
  clearDraft: id => ipcRenderer.invoke('diary-sync:recovery', id, null),
  read: (id, file) => ipcRenderer.invoke('diary-sync:read', id, file),
  write: (id, file, data, revision) => ipcRenderer.invoke('diary-sync:write', id, file, data, revision),
});

contextBridge.exposeInMainWorld('gravilogSettings', {
  platform: 'win32',
  versionInfo: () => ipcRenderer.invoke('gravilog-windows:version'),
  checkForUpdates: () => ipcRenderer.invoke('gravilog-windows:check-update'),
  openUpdate: () => ipcRenderer.invoke('gravilog-windows:open-update'),
});
