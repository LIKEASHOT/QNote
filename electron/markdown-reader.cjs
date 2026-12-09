const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const openFiles = new Map();
let pending = [];
let ready = false;
const extensions = ['md', 'markdown', 'mdown'];
const imageTypes = new Map(Object.entries({
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif', '.bmp': 'image/bmp',
}));

async function openDocument(filename, owner) {
  try {
    const realFile = await fs.realpath(filename);
    const id = 'markdown:' + realFile;
    const source = await fs.readFile(realFile, 'utf8');
    if (owner.isDestroyed()) return;
    openFiles.set(id, realFile);
    const doc = { id, title: path.basename(filename), source };
    if (ready) owner.webContents.send('markdown-opened', doc);
    else pending.push(doc);
    if (owner.isMinimized()) owner.restore();
    owner.show();
  } catch (error) {
    dialog.showErrorBox('无法打开 Markdown', error.message);
  }
}

async function chooseDocument(owner) {
  const result = await dialog.showOpenDialog(owner, {
    title: '打开 Markdown', properties: ['openFile'], filters: [{ name: 'Markdown', extensions }],
  });
  if (!result.canceled && result.filePaths[0]) await openDocument(result.filePaths[0], owner);
}

ipcMain.handle('choose-markdown', event => chooseDocument(BrowserWindow.fromWebContents(event.sender)));
ipcMain.on('markdown-ready', event => {
  if (event.senderFrame !== event.sender.mainFrame) return;
  ready = true;
  for (const doc of pending) event.sender.send('markdown-opened', doc);
  pending = [];
});
ipcMain.on('markdown-closed', (_, id) => openFiles.delete(id));
ipcMain.handle('refresh-markdown', async (event, id) => {
  const filename = openFiles.get(id);
  if (event.senderFrame !== event.sender.mainFrame || !filename) throw new Error('文档已关闭');
  return fs.readFile(filename, 'utf8');
});
ipcMain.handle('reader-image', async (_, id, reference) => {
  const filename = openFiles.get(id);
  if (!filename || typeof reference !== 'string') return null;
  try {
    const directory = path.dirname(filename);
    const relative = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
    if (!relative || path.isAbsolute(relative)) return null;
    const file = await fs.realpath(path.resolve(directory, relative));
    const within = path.relative(directory, file);
    if (within === '..' || within.startsWith('..' + path.sep)) return null;
    const type = imageTypes.get(path.extname(file).toLowerCase());
    if (!type || !(await fs.stat(file)).isFile()) return null;
    return 'data:' + type + ';base64,' + await fs.readFile(file, 'base64');
  } catch {
    return null;
  }
});

module.exports = function registerFileOpen(getWindow) {
  app.on('open-file', (event, filename) => {
    if (extensions.includes(path.extname(filename).slice(1).toLowerCase())) {
      event.preventDefault();
      void app.whenReady().then(() => openDocument(filename, getWindow()));
    }
  });
};
app.on('browser-window-created', (_, window) => {
  window.on('closed', () => {
    ready = false;
    pending = [];
    openFiles.clear();
  });
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) ready = false;
  });
  window.webContents.on('before-input-event', (event, key) => {
    if (key.type === 'keyDown' && key.meta && !key.shift && !key.alt && key.key.toLowerCase() === 'o') {
      event.preventDefault();
      if (!key.isAutoRepeat) void chooseDocument(window);
    }
  });
});
