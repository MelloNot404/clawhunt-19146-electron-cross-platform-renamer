const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, dialog } = require('electron');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
let engine;

function parseArg(prefix) {
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

const INITIAL_DIR = parseArg('--initial-dir=');
const INITIAL_PLATFORM = parseArg('--initial-platform=');
const USER_DATA_DIR = parseArg('--user-data-dir=');
if (USER_DATA_DIR) {
  app.setPath('userData', path.resolve(USER_DATA_DIR));
}

async function loadEngine() {
  engine = await import('./renameEngine.mjs');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 520,
    minHeight: 520,
    title: 'CrossRename Studio — Cross-Platform Batch Renamer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setMenuBarVisibility(false);

  const distHtml = path.join(__dirname, '..', 'renderer', 'dist', 'index.html');
  if (fs.existsSync(distHtml)) {
    win.loadFile(distHtml);
  } else {
    win.loadURL('data:text/html,<p>Run npm run build:reference first.</p>');
  }
}

app.whenReady().then(async () => {
  await loadEngine();

  ipcMain.handle('rename:getPlatform', () => {
    const plat = INITIAL_PLATFORM || process.platform;
    return {
      hostPlatform: process.platform,
      targetPlatform: plat,
      initialDir: INITIAL_DIR || null,
      shortcuts: engine.getShortcuts(plat),
    };
  });

  ipcMain.handle('rename:getShortcuts', (_evt, platform) => engine.getShortcuts(platform));

  ipcMain.handle('rename:listFixtures', () => {
    const base = path.join(REPO_ROOT, 'fixtures', 'rename_cases');
    if (!fs.existsSync(base)) return [];
    return fs
      .readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => ({ name: d.name, path: path.join(base, d.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  ipcMain.handle('rename:scan', (_evt, dir) => engine.scanDirectory(dir));
  ipcMain.handle('rename:preview', (_evt, params) => engine.previewBatch(params));
  ipcMain.handle('rename:execute', (_evt, params) => engine.executeBatch(params));
  ipcMain.handle('rename:rollback', (_evt, params) => engine.rollbackBatch(params));
  ipcMain.handle('rename:getHistory', (_evt, dir) => engine.getHistory(dir));
  ipcMain.handle('rename:pickDir', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0];
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
