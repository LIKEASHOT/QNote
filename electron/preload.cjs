const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  openMarkdown: () => ipcRenderer.invoke('choose-markdown'),
  onMarkdownOpened: callback => {
    const listener = (_, doc) => callback(doc);
    ipcRenderer.on('markdown-opened', listener);
    ipcRenderer.send('markdown-ready');
    return () => ipcRenderer.removeListener('markdown-opened', listener);
  },
  refreshMarkdown: id => ipcRenderer.invoke('refresh-markdown', id),
  closeMarkdown: id => ipcRenderer.send('markdown-closed', id),
  markdownImage: (id, reference) => ipcRenderer.invoke('reader-image', id, reference),
  platform: process.platform,
  toggleMaximize: () => ipcRenderer.send('window-maximize-toggle'),
  exportMarkdown: (payload) => ipcRenderer.invoke('export-markdown', payload),
  exportPdf: (payload) => ipcRenderer.invoke('export-pdf', payload),
});
