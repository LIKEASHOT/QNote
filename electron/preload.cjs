const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  openMarkdown: () => ipcRenderer.invoke('choose-markdown'),
  platform: process.platform,
  toggleMaximize: () => ipcRenderer.send('window-maximize-toggle'),
  exportMarkdown: (payload) => ipcRenderer.invoke('export-markdown', payload),
  exportPdf: (payload) => ipcRenderer.invoke('export-pdf', payload),
});
