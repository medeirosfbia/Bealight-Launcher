const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { listGames, openDatabase } = require('./database');
const { ensureLegendary } = require('./epic/legendary');

let database;

function registerIpcHandlers() {
  ipcMain.handle('library:getStatus', () => {
    const total = database.prepare('SELECT COUNT(*) AS count FROM games').get();
    const installed = database
      .prepare('SELECT COUNT(*) AS count FROM games WHERE installed = 1')
      .get();
    const platforms = database
      .prepare(
        `SELECT platform, COUNT(*) AS count
         FROM games
         GROUP BY platform
         ORDER BY platform`,
      )
      .all();
    const lastSync = database
      .prepare(
        `SELECT started_at, status
         FROM sync_runs
         ORDER BY id DESC
         LIMIT 1`,
      )
      .get();

    return {
      total: total.count,
      installed: installed.count,
      platforms,
      lastSync: lastSync ?? null,
    };
  });

  ipcMain.handle('library:listGames', (_event, input) => listGames(database, input));
  ipcMain.handle('epic:checkEngine', () => ensureLegendary(app.getPath('userData')));
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#111827',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  database = openDatabase(path.join(app.getPath('userData'), 'biblioteca.db'));
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (database) {
      database.close();
    }
    app.quit();
  }
});
