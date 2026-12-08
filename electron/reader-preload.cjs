const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('markdownReader', {
  document: () => ipcRenderer.invoke('reader-document'),
  image: reference => ipcRenderer.invoke('reader-image', reference),
});
