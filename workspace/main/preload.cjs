const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('renameBridge', {
  getPlatform: () => ipcRenderer.invoke('rename:getPlatform'),
  listFixtures: () => ipcRenderer.invoke('rename:listFixtures'),
  scan: (dir) => ipcRenderer.invoke('rename:scan', dir),
  preview: (params) => ipcRenderer.invoke('rename:preview', params),
  execute: (params) => ipcRenderer.invoke('rename:execute', params),
  rollback: (params) => ipcRenderer.invoke('rename:rollback', params),
  pickDir: () => ipcRenderer.invoke('rename:pickDir'),
});
