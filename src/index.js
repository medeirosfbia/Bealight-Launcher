const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron');
const path = require('node:path');
const { listGames, openDatabase } = require('./database');
const { ensureLegendary } = require('./epic/legendary');
const { LegendarySession } = require('./epic/session');
const { syncEpicLibrary } = require('./epic/library');

let database;
let epicSession;
let closingEpicSession = false;

function registerIpcHandlers(userDataPath) {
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
  ipcMain.handle('epic:checkEngine', () => ensureLegendary(userDataPath));
  ipcMain.handle('epic:getStatus', () => epicSession.getStatus());
  ipcMain.handle('epic:beginLogin', () =>
    epicSession.beginLogin((url) => shell.openExternal(url)),
  );
  ipcMain.handle('epic:completeLogin', (_event, input) => {
    if (typeof input !== 'object' || input === null || typeof input.code !== 'string') {
      throw new TypeError('Código de autorização inválido.');
    }
    return epicSession.completeLogin(input.code);
  });
  ipcMain.handle('epic:cancelLogin', () => epicSession.cancelLogin());
  ipcMain.handle('epic:syncLibrary', () => syncEpicLibrary(database, epicSession));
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

if (app.requestSingleInstanceLock()) {
  app.whenReady().then(() => {
    const userDataPath = app.getPath('userData');
    database = openDatabase(path.join(userDataPath, 'biblioteca.db'));
    epicSession = new LegendarySession({
      userDataPath,
      safeStorage,
      getBinaryPath: async () => (await ensureLegendary(userDataPath)).path,
    });
    registerIpcHandlers(userDataPath);
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('before-quit', (event) => {
    if (epicSession && !closingEpicSession) {
      event.preventDefault();
      closingEpicSession = true;
      void epicSession
        .close()
        .catch((error) => console.error('Não foi possível encerrar a sessão Epic.', error))
        .finally(() => app.quit());
      return;
    }
    if (database) {
      database.close();
      database = undefined;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
} else {
  app.quit();
}
