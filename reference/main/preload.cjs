const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('renameBridge', {
  getPlatform: () => ipcRenderer.invoke('rename:getPlatform'),
  getShortcuts: (platform) => ipcRenderer.invoke('rename:getShortcuts', platform),
  listFixtures: () => ipcRenderer.invoke('rename:listFixtures'),
  scan: (dir) => ipcRenderer.invoke('rename:scan', dir),
  preview: (params) => ipcRenderer.invoke('rename:preview', params),
  execute: (params) => ipcRenderer.invoke('rename:execute', params),
  rollback: (params) => ipcRenderer.invoke('rename:rollback', params),
  getHistory: (dir) => ipcRenderer.invoke('rename:getHistory', dir),
  pickDir: () => ipcRenderer.invoke('rename:pickDir'),
});
