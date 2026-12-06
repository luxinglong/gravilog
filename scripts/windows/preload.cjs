const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gravilogAppearance', {
  setDark: dark => ipcRenderer.send('gravilog-appearance:set', dark),
});

contextBridge.exposeInMainWorld('gravilogWindows', {
  versionInfo: () => ipcRenderer.invoke('gravilog-windows:version'),
  checkForUpdates: () => ipcRenderer.invoke('gravilog-windows:check-update'),
  openUpdate: () => ipcRenderer.invoke('gravilog-windows:open-update'),
});
