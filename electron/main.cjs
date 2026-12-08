delete process.env.ELECTRON_RUN_AS_NODE;
const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { writeMarkdownExport } = require('./markdown-export.cjs');

const registerFileOpen = require('./markdown-reader.cjs');

let mainWindow = null;

registerFileOpen(createWindow);

function createWindow() {
  if (mainWindow) return mainWindow;
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 880,
    minHeight: 600,
    title: 'QNote',
    backgroundColor: '#FAF7F2',
    // macOS Native Traffic Lights integrated directly into TitleBar
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
      spellcheck: false,
    },
  });

  // Check if running in dev mode or production
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Open external links in default browser instead of the app window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  return mainWindow;
}

// Window Maximize/Zoom toggle on double-click
ipcMain.on('window-maximize-toggle', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});

// Export Markdown (.md) via native macOS Save Dialog
ipcMain.handle('export-markdown', async (event, { title, content, images = [] }) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return { success: false, canceled: true };
  const safeName = (title || 'QNote-笔记').replace(/[\\/:*?"<>|]/g, '_').trim() || 'QNote-笔记';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '导出为 Markdown',
    defaultPath: `${safeName}.md`,
    filters: [{ name: 'Markdown 文件', extensions: ['md'] }],
  });
  if (canceled || !filePath) {
    return { success: false, canceled: true };
  }
  try {
    const { skippedImages } = await writeMarkdownExport(filePath, content, images);
    return { success: true, filePath, skippedImages };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Export PDF (.pdf) via Electron printToPDF & native macOS Save Dialog
ipcMain.handle('export-pdf', async (_event, { title }) => {
  if (!mainWindow) return { success: false, canceled: true };
  const safeName = (title || 'QNote-笔记').replace(/[\\/:*?"<>|]/g, '_').trim() || 'QNote-笔记';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '导出为 PDF',
    defaultPath: `${safeName}.pdf`,
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) {
    return { success: false, canceled: true };
  }
  try {
    const pdfBuffer = await mainWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: {
        top: 0.4,
        bottom: 0.4,
        left: 0.4,
        right: 0.4,
      },
    });
    await fs.promises.writeFile(filePath, pdfBuffer);
    return { success: true, filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    const iconCandidates = [
      path.join(process.resourcesPath, 'icon.png'),
      path.join(__dirname, 'icon.png'),
      path.join(__dirname, '../assets/icon_clean.png'),
      path.join(__dirname, '../assets/icon.png'),
    ];
    for (const p of iconCandidates) {
      if (require('fs').existsSync(p)) {
        try {
          app.dock.setIcon(p);
          break;
        } catch (e) {
          console.error('Failed to set dock icon:', e);
        }
      }
    }
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
