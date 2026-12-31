const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, dialog } = require('electron');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
let engine;

async function loadEngine() {
  engine = await import('./renamer.mjs');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
    title: 'CrossRename Starter (workspace)',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const distHtml = path.join(__dirname, '..', 'renderer', 'dist', 'index.html');
  if (fs.existsSync(distHtml)) {
    win.loadFile(distHtml);
  } else {
    win.loadURL('data:text/html,<p>Run npm run build:workspace first.</p>');
  }
}

app.whenReady().then(async () => {
  await loadEngine();
  ipcMain.handle('rename:getPlatform', () => ({ platform: process.platform, shortcuts: engine.getShortcuts(process.platform) }));
  ipcMain.handle('rename:listFixtures', () => {
    const base = path.join(REPO_ROOT, 'fixtures', 'rename_cases');
    if (!fs.existsSync(base)) return [];
    return fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ name: d.name, path: path.join(base, d.name) }));
  });
  ipcMain.handle('rename:scan', (_evt, dir) => engine.scanDirectory(dir));
  ipcMain.handle('rename:preview', (_evt, params) => engine.previewBatch(params));
  ipcMain.handle('rename:execute', (_evt, params) => engine.executeBatch(params));
  ipcMain.handle('rename:rollback', (_evt, params) => engine.rollbackBatch(params));
  ipcMain.handle('rename:pickDir', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0];
  });
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
