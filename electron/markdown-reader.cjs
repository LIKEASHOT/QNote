const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const path = require('node:path');

const readers = new Map();
const extensions = ['md', 'markdown', 'mdown'];
const imageTypes = new Map(Object.entries({
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif', '.bmp': 'image/bmp',
}));

async function openDocument(filename) {
  try {
    const source = await fs.readFile(filename, 'utf8');
    const directory = await fs.realpath(path.dirname(filename));
    const reader = new BrowserWindow({
      width: 1180, height: 860, minWidth: 400, minHeight: 300, show: false,
      title: path.basename(filename), backgroundColor: '#ffffff',
      webPreferences: { preload: path.join(__dirname, 'reader-preload.cjs'), sandbox: true },
    });
    const contents = reader.webContents;
    readers.set(contents.id, { window: reader, source, directory });
    const id = contents.id;
    reader.on('closed', () => readers.delete(id));
    contents.on('will-navigate', event => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    try {
      if (app.isPackaged) {
        const root = app.getAppPath();
        const entry = existsSync(path.join(root, 'reader.html')) ? 'reader.html' : 'dist/reader.html';
        await reader.loadFile(path.join(root, entry));
      } else {
        await reader.loadURL('http://localhost:5173/reader.html');
      }
      reader.setTitle(path.basename(filename));
      reader.show();
    } catch (error) {
      reader.destroy();
      throw error;
    }
  } catch (error) {
    dialog.showErrorBox('无法打开 Markdown', error.message);
  }
}

async function chooseDocument(owner) {
  const result = await dialog.showOpenDialog(owner, {
    title: '打开 Markdown', properties: ['openFile'], filters: [{ name: 'Markdown', extensions }],
  });
  if (!result.canceled && result.filePaths[0]) await openDocument(result.filePaths[0]);
}

ipcMain.handle('choose-markdown', event => chooseDocument(BrowserWindow.fromWebContents(event.sender)));
ipcMain.handle('reader-document', event => readers.get(event.sender.id)?.source);
ipcMain.handle('reader-image', async (event, reference) => {
  const doc = readers.get(event.sender.id);
  if (!doc || typeof reference !== 'string') return null;
  try {
    const relative = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
    if (!relative || path.isAbsolute(relative)) return null;
    const file = await fs.realpath(path.resolve(doc.directory, relative));
    const within = path.relative(doc.directory, file);
    if (within === '..' || within.startsWith('..' + path.sep)) return null;
    const type = imageTypes.get(path.extname(file).toLowerCase());
    if (!type || !(await fs.stat(file)).isFile()) return null;
    return 'data:' + type + ';base64,' + await fs.readFile(file, 'base64');
  } catch {
    return null;
  }
});

app.on('open-file', (event, filename) => {
  if (extensions.includes(path.extname(filename).slice(1).toLowerCase())) {
    event.preventDefault();
    void app.whenReady().then(() => openDocument(filename));
  }
});
app.on('browser-window-created', (_, window) => {
  window.webContents.on('before-input-event', (event, key) => {
    if (key.type === 'keyDown' && key.meta && !key.shift && !key.alt && key.key.toLowerCase() === 'o') {
      event.preventDefault();
      if (!key.isAutoRepeat) void chooseDocument(window);
    }
  });
});
