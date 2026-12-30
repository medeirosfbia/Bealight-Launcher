const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  shell,
} = require('electron');
const startedByInstaller = require('electron-squirrel-startup');
const { randomUUID } = require('node:crypto');
const { stat } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  getLibraryStatus,
  listGames,
  openDatabase,
  setFavorite,
  setNote,
  setSkipSuggestion,
} = require('./database');
const { updateCatalog } = require('./catalog');
const {
  createCollection,
  deleteCollection,
  listLabels,
  renameCollection,
  setInCollection,
} = require('./collections');
const { getExternalLinkUrl } = require('./external-links');
const { getEpicGameDetails, getEpicGameSize } = require('./epic/details');
const {
  assertDirectoryPath,
  getDiskSpace,
  getInstallDirectory,
  getInstallOptions,
  getLaunchCommand,
  saveGameSettings,
  saveInstallDirectory,
} = require('./epic/install-options');
const {
  launchWithEpicLauncher,
  refreshEpicLauncherInstalls,
} = require('./epic/epic-launcher');
const { ensureFakeLauncher } = require('./epic/fake-launcher');
const { getGameFixes } = require('./epic/game-fixes');
const { GameMonitor } = require('./epic/game-monitor');
const { launchEpicGame } = require('./epic/launch');
const { getUninstallOptions, isGameOpen, uninstallEpicGame } = require('./epic/uninstall');
const { CloudSaves } = require('./epic/cloud-saves');
const { ensureLegendary } = require('./epic/legendary');
const { LegendarySession } = require('./epic/session');
const { fillPortraitCovers, syncEpicLibrary } = require('./epic/library');
const {
  AUTH_HELPER_URL,
  isEpicAuthorizationRedirect,
  parseEpicAuthorizationResponse,
} = require('./epic/authorization');
const {
  launchHeroicGame,
  refreshHeroicInstalls,
  refreshHeroicPlaytime,
  refreshHeroicSideloads,
} = require('./heroic');
const { SteamAccount, validateAccount } = require('./steam/account');
const { openSteamInBackground } = require('./steam/client');
const {
  getSteamActionUrl,
  refreshSteamInstalls,
  refreshSteamPlaytime,
  syncSteamLibrary,
} = require('./steam/library');
const { findLocalAccount } = require('./steam/local');
const {
  COVER_SCHEME,
  getCoverPaths,
  getShortcutUrl,
  refreshSteamShortcuts,
} = require('./steam/shortcuts');
const { keepExistingProfile } = require('./profile');
const { findOwnership } = require('./store-ownership');
const { getStorage } = require('./storage');
const { StoreViews } = require('./stores');

let database;
let epicSession;
let cloudSaves;
let gameMonitor;
let steamAccount;
const launchHistoryIds = new Map();
let mainWindow;
let storeViews;
let closingEpicSession = false;
let refreshingInstalls = false;
let updatingCatalog = false;
let catalogRetryAt = 0;

const CATALOG_RETRY_MS = 10 * 60 * 1000;

function requestEpicAuthorizationCode(signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('O login Epic foi cancelado.'));
      return;
    }

    const loginWindow = new BrowserWindow({
      width: 520,
      height: 720,
      minWidth: 420,
      minHeight: 560,
      title: 'Entrar na Epic Games',
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      modal: false,
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        partition: `epic-login-${randomUUID()}`,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    let settled = false;
    let readingResponse = false;

    const finish = (error, authorizationCode) => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener('abort', onAbort);
      if (!loginWindow.isDestroyed()) {
        loginWindow.close();
      }
      if (error) {
        reject(error);
      } else {
        resolve(authorizationCode);
      }
    };
    const onAbort = () => finish(new Error('O login Epic foi cancelado.'));
    const interceptRedirect = (event, targetUrl) => {
      if (settled || !isEpicAuthorizationRedirect(targetUrl) || readingResponse) {
        return;
      }
      event.preventDefault();
      readingResponse = true;
      let currentUrl;
      let redirectUrl;
      try {
        currentUrl = new URL(loginWindow.webContents.getURL());
        redirectUrl = new URL(targetUrl);
      } catch {
        finish(new Error('Não foi possível validar o retorno seguro da Epic.'));
        return;
      }
      if (currentUrl.origin !== redirectUrl.origin) {
        finish(new Error('Não foi possível validar o retorno seguro da Epic.'));
        return;
      }

      const request = `fetch(${JSON.stringify(targetUrl)}, { credentials: 'include' }).then(async (response) => ({ ok: response.ok, body: await response.text() }))`;
      void loginWindow.webContents
        .executeJavaScript(request)
        .then((response) => {
          if (!response.ok) {
            throw new Error('A Epic não concluiu a autenticação.');
          }
          finish(null, parseEpicAuthorizationResponse(response.body));
        })
        .catch((error) => {
          finish(
            error instanceof Error
              ? error
              : new Error('A Epic não concluiu a autenticação.'),
          );
        });
    };

    signal.addEventListener('abort', onAbort, { once: true });
    // Não trocar o user agent: o Google recusa o login de quem se apresenta como Chrome
    // sem ser, e a loja da Epic pede verificação de segurança.
    loginWindow.webContents.on('will-redirect', interceptRedirect);
    loginWindow.webContents.on('will-navigate', interceptRedirect);
    loginWindow.webContents.on('did-fail-load', (_event, errorCode, _description, _url, isMainFrame) => {
      if (isMainFrame && errorCode !== -3) {
        finish(new Error('Não foi possível carregar o login da Epic.'));
      }
    });
    loginWindow.webContents.setWindowOpenHandler(({ url }) => {
      let target;
      try {
        target = new URL(url);
      } catch {
        return { action: 'deny' };
      }
      if (
        target.protocol === 'https:' &&
        (target.hostname === 'legendary.gl' ||
          target.hostname === 'epicgames.com' ||
          target.hostname.endsWith('.epicgames.com'))
      ) {
        void loginWindow.loadURL(url).catch((error) => finish(error));
      }
      return { action: 'deny' };
    });
    loginWindow.once('ready-to-show', () => {
      if (!settled) {
        loginWindow.show();
      }
    });
    loginWindow.once('closed', () => {
      if (!settled) {
        finish(new Error('A janela de login Epic foi fechada.'));
      }
    });
    void loginWindow.loadURL(AUTH_HELPER_URL).catch((error) => finish(error));
  });
}

function registerIpcHandlers(userDataPath) {
  ipcMain.handle('library:getStatus', (_event, featured) =>
    getLibraryStatus(database, featured),
  );
  ipcMain.handle('library:listGames', (_event, input) => listGames(database, input));
  ipcMain.handle('library:setFavorite', (_event, gameId, favorite) =>
    setFavorite(database, gameId, favorite),
  );
  ipcMain.handle('library:setSkipSuggestion', (_event, gameId, skip) =>
    setSkipSuggestion(database, gameId, skip),
  );
  ipcMain.handle('library:setNote', (_event, gameId, note) => setNote(database, gameId, note));
  ipcMain.handle('collections:list', () => ({
    ...listLabels(database),
    updating: updatingCatalog,
  }));
  ipcMain.handle('collections:create', (_event, name) => createCollection(database, name));
  ipcMain.handle('collections:rename', (_event, id, name) => renameCollection(database, id, name));
  ipcMain.handle('collections:delete', (_event, id) => deleteCollection(database, id));
  ipcMain.handle('collections:setGame', (_event, id, gameId, included) =>
    setInCollection(database, id, gameId, included),
  );
  ipcMain.handle('store:show', (_event, storeId, bounds) => storeViews.show(storeId, bounds));
  ipcMain.handle('store:hide', () => storeViews.hide());
  ipcMain.handle('store:navigate', (_event, storeId, action) =>
    storeViews.navigate(storeId, action),
  );
  ipcMain.handle('storage:get', () => getStorage(database, app.getPath('home')));
  // Jogos de fora das lojas não têm desinstalador; a pessoa cuida dos arquivos.
  ipcMain.handle('storage:openFolder', async (_event, gameId) => {
    const game =
      Number.isSafeInteger(gameId) &&
      database
        .prepare(
          `SELECT install_path FROM games
           WHERE id = ? AND platform = 'external' AND installed = 1`,
        )
        .get(gameId);
    const folder = game && game.install_path;
    const isFolder = folder && (await stat(folder).catch(() => null))?.isDirectory();
    if (!isFolder || (await shell.openPath(folder))) {
      throw new Error('Não foi possível abrir a pasta do jogo.');
    }
  });
  ipcMain.handle('app:getVersion', () => app.getVersion());
  ipcMain.handle('app:openExternalLink', (_event, linkId) =>
    shell.openExternal(getExternalLinkUrl(linkId)),
  );
  ipcMain.handle('epic:checkEngine', () => ensureLegendary(userDataPath));
  ipcMain.handle('epic:getStatus', async () => {
    const epicStatus = await epicSession.getStatus();
    const lastSync = database
      .prepare(
        `SELECT started_at, status
         FROM sync_runs
         WHERE source = 'epic'
         ORDER BY id DESC
         LIMIT 1`,
      )
      .get();
    return { ...epicStatus, lastSync: lastSync ?? null };
  });
  ipcMain.handle('epic:beginLogin', () =>
    epicSession.beginLogin(requestEpicAuthorizationCode),
  );
  ipcMain.handle('epic:cancelLogin', () => epicSession.cancelLogin());
  ipcMain.handle('epic:syncLibrary', synchronizeEpic);
  ipcMain.handle('epic:disconnect', async () => {
    await epicSession.disconnect();
    cloudSaves.forgetAccount();
  });
  ipcMain.handle('epic:cancelGameOperation', () => epicSession.cancelGameOperation());
  ipcMain.handle('epic:getGameDetails', async (_event, gameId) => {
    const details = await getEpicGameDetails(
      database,
      epicSession.cacheDirectory,
      getEpicGame(gameId),
    );
    const disk = await getDiskSpace(getInstallDirectory(database, app.getPath('home')));
    return { ...details, freeSpace: disk.free };
  });
  ipcMain.handle('epic:getGameSize', (_event, gameId) =>
    getEpicGameSize(database, epicSession, getEpicGame(gameId)),
  );
  ipcMain.handle('epic:getInstallOptions', (_event, gameId) =>
    getInstallOptions(database, app.getPath('home'), getEpicGame(gameId)),
  );
  ipcMain.handle('epic:saveGameSettings', async (_event, gameId, settings) => {
    await saveGameSettings(database, app.getPath('home'), getEpicGame(gameId), settings);
    cloudSaves.forgetFolder(gameId);
  });
  ipcMain.handle('epic:getSaves', (_event, gameId) => cloudSaves.getStatus(getEpicGame(gameId)));
  ipcMain.handle('epic:syncSaves', (_event, gameId, choice) =>
    cloudSaves.sync(getEpicGame(gameId), { choice }),
  );
  ipcMain.handle('epic:setSavesAuto', (_event, gameId, auto) =>
    cloudSaves.setAuto(getEpicGame(gameId).id, auto),
  );
  ipcMain.handle('epic:openSaveBackups', async (_event, gameId) => {
    if (await shell.openPath(cloudSaves.getBackupPath(getEpicGame(gameId)))) {
      throw new Error('Não foi possível abrir a pasta das cópias.');
    }
  });
  ipcMain.handle('app:getDiskSpace', (_event, directory) =>
    getDiskSpace(assertDirectoryPath(directory)),
  );
  ipcMain.handle('app:chooseDirectory', async (_event, currentDirectory) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      defaultPath: assertDirectoryPath(currentDirectory),
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle('epic:installGame', async (event, gameId, choice) => {
    const game = getEpicGame(gameId);
    if (game.installed_by) {
      throw new Error('Este jogo já está instalado por outro programa.');
    }
    const installDirectory = assertDirectoryPath(choice?.installDirectory);
    await saveGameSettings(database, app.getPath('home'), game, choice);
    saveInstallDirectory(database, installDirectory);
    const result = await epicSession.runGameCommand(
      [
        'install',
        game.external_id,
        '--yes',
        '--skip-sdl',
        '--skip-dlcs',
        '--base-path',
        installDirectory,
      ],
      (progress) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('epic:gameProgress', { gameId, ...progress });
        }
      },
    );
    if (!result.cancelled) {
      try {
        await synchronizeEpic();
      } catch (error) {
        console.error('O jogo foi instalado, mas a biblioteca Epic não pôde ser atualizada.', error);
        database
          .prepare('UPDATE games SET installed = 1, updated_at = ? WHERE id = ?')
          .run(new Date().toISOString(), game.id);
        result.warning = 'Instalado, mas não foi possível atualizar os detalhes da biblioteca.';
      }
    }
    return result;
  });
  ipcMain.handle('epic:getUninstallOptions', async (_event, gameId) => {
    const game = getEpicGame(gameId);
    const saves = await cloudSaves.getStatus(game);
    return {
      ...(await getUninstallOptions(database, app.getPath('home'), game)),
      // Vale para jogos com nuvem cujo progresso mais novo ainda só existe aqui.
      savesOnlyHere: saves.supported && (saves.pending || saves.syncedAt === null),
    };
  });
  ipcMain.handle('epic:uninstallGame', (_event, gameId, choice) =>
    uninstallEpicGame(
      database,
      epicSession,
      app.getPath('home'),
      getEpicGame(gameId),
      choice,
      gameMonitor.getLogPath(gameId),
    ),
  );
  ipcMain.handle('epic:getRunningGames', () => gameMonitor.list());
  ipcMain.handle('epic:stopGame', (_event, gameId) => gameMonitor.stop(gameId));
  ipcMain.handle('epic:openGameLog', async (_event, gameId) => {
    const failure = await shell.openPath(gameMonitor.getLogPath(getEpicGame(gameId).id));
    if (failure) {
      throw new Error('Não foi possível abrir o log do jogo.');
    }
  });
  // Jogos que outro programa instalou abrem por ele.
  ipcMain.handle('launcher:launchGame', async (_event, gameId) => {
    const game =
      Number.isSafeInteger(gameId) &&
      database
        .prepare(
          `SELECT id, platform, external_id, installed_by FROM games
           WHERE id = ? AND installed = 1 AND installed_by IN ('heroic', 'epic')`,
        )
        .get(gameId);
    if (!game) {
      throw new Error('Este jogo não está mais instalado por outro programa.');
    }
    const openLink = (link) => shell.openExternal(link);
    await (game.installed_by === 'epic'
      ? launchWithEpicLauncher(game, { openLink })
      : launchHeroicGame(game, app.getPath('home'), { openLink }));
    recordLaunch(game.id);
  });
  ipcMain.handle('epic:launchGame', async (_event, gameId, options) => {
    const game = getEpicGame(gameId);
    if (!game.installed || game.installed_by) {
      throw new Error('Instale o jogo antes de iniciá-lo.');
    }
    if (options?.skipSaves !== true) {
      const conflict = await syncSavesBeforeLaunch(game);
      if (conflict) {
        return { cancelled: true, conflict };
      }
    }
    await launchEpicGame(epicSession, gameMonitor, game, async () => {
      const command = await getLaunchCommand(database, app.getPath('home'), game);
      if (process.platform !== 'linux') {
        return command;
      }
      const fixes = await getGameFixes(userDataPath, game.external_id);
      return {
        ...command,
        fixes: {
          ...fixes,
          getFakeLauncher: fixes.fakeLauncher ? () => ensureFakeLauncher(userDataPath) : null,
        },
      };
    });
    launchHistoryIds.set(game.id, recordLaunch(game.id));
    return { cancelled: false };
  });
}

function sendSavesMessage(game, type, text) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('epic:savesMessage', { type, text: `${game.title}: ${text}` });
  }
}

// Baixa o progresso de outro computador antes de abrir. Sem conexão, o jogo abre assim mesmo;
// só um conflito impede, porque jogar por cima dele pioraria a situação.
async function syncSavesBeforeLaunch(game) {
  const { supported, auto } = await cloudSaves.getStatus(game);
  if (!supported || !auto || gameMonitor.isRunning(game.id)) {
    return null;
  }
  try {
    const result = await cloudSaves.sync(game);
    if (result.state === 'downloaded') {
      sendSavesMessage(game, 'success', 'saves da nuvem baixados.');
    }
    return result.state === 'conflict' ? result : null;
  } catch (error) {
    console.error('Não foi possível sincronizar os saves antes do jogo.', error);
    sendSavesMessage(game, 'error', `aberto sem sincronizar os saves. ${error.message}`);
    return null;
  }
}

async function syncSavesAfterGame(gameId) {
  const game = getEpicGame(gameId);
  const { supported, auto, pending, syncedAt } = await cloudSaves.getStatus(game);
  if (!supported || !auto || (syncedAt !== null && !pending)) {
    return;
  }
  try {
    const { state } = await cloudSaves.sync(game, { waitClosed: true });
    if (state === 'uploaded') {
      sendSavesMessage(game, 'success', 'saves enviados para a nuvem.');
    } else if (state === 'conflict') {
      sendSavesMessage(
        game,
        'error',
        'os saves daqui e os da nuvem são diferentes. Escolha quais manter na página do jogo.',
      );
    }
  } catch (error) {
    console.error('Não foi possível enviar os saves depois do jogo.', error);
    sendSavesMessage(game, 'error', `os saves não foram enviados para a nuvem. ${error.message}`);
  }
}

// Envia o que ficou para trás se o app foi fechado antes do jogo.
async function syncPendingSaves() {
  const { connected } = await epicSession.getStatus();
  const games = database
    .prepare(
      `SELECT g.id FROM games g JOIN epic_saves s ON s.game_id = g.id
       WHERE g.platform = 'epic' AND g.is_dlc = 0 AND g.installed = 1
         AND g.installed_by IS NULL AND s.synced_at IS NOT NULL`,
    )
    .all();
  for (const { id } of connected ? games : []) {
    const game = getEpicGame(id);
    const prefix = await getSavesPrefix(game);
    // Um jogo aberto antes de o app fechar pode ainda estar gravando.
    if (!(await isGameOpen(game, prefix))) {
      await syncSavesAfterGame(id);
    }
  }
}

async function getSavesPrefix(game) {
  const options = await getInstallOptions(database, app.getPath('home'), game);
  return options.usesWine ? options.winePrefix : null;
}

function registerSteamHandlers() {
  const home = app.getPath('home');
  let syncing = false;
  const synchronize = async (account) => {
    if (syncing) {
      throw new Error('A Steam já está sendo sincronizada.');
    }
    syncing = true;
    try {
      return await syncSteamLibrary(database, account, home);
    } finally {
      syncing = false;
      void refreshCatalog();
    }
  };

  ipcMain.handle('steam:getStatus', async () => ({
    connected: (await steamAccount.read()) !== null,
    localAccount: await findLocalAccount(home),
  }));
  // A chave só é guardada depois que a Steam a aceita.
  ipcMain.handle('steam:connect', async (_event, input) => {
    const account = validateAccount(input);
    await steamAccount.assertAvailable();
    const result = await synchronize(account);
    await steamAccount.save(account);
    return result;
  });
  ipcMain.handle('steam:syncLibrary', async () => {
    const account = await steamAccount.read();
    if (!account) {
      throw new Error('Conecte a conta Steam antes de sincronizar.');
    }
    return synchronize(account);
  });
  ipcMain.handle('steam:disconnect', () => steamAccount.remove());
  ipcMain.handle('steam:openGame', async (_event, gameId, action) => {
    const game =
      Number.isSafeInteger(gameId) &&
      database
        .prepare(
          `SELECT id, platform, external_id FROM games
           WHERE id = ? AND (platform = 'steam' OR (platform = 'external' AND installed_by = 'steam'))`,
        )
        .get(gameId);
    if (!game) {
      throw new Error('Este jogo não está na biblioteca Steam.');
    }
    if (game.platform === 'external' && action !== 'play') {
      throw new Error('Este jogo foi adicionado manualmente. Gerencie-o pela Steam.');
    }
    const url =
      game.platform === 'external'
        ? getShortcutUrl(game.external_id)
        : getSteamActionUrl(action, game.external_id);
    try {
      // Instalar e desinstalar continuam na janela da Steam; jogar não precisa dela.
      if (action !== 'play' || !(await openSteamInBackground(url))) {
        await shell.openExternal(url);
      }
    } catch (error) {
      console.error('Não foi possível abrir a Steam.', error);
      throw new Error('Não foi possível abrir a Steam. Confira se ela está instalada.');
    }
    if (action === 'play') {
      recordLaunch(game.id);
    }
  });
}

function recordLaunch(gameId) {
  return database
    .prepare('INSERT INTO launch_history (game_id, launched_at, success) VALUES (?, ?, 1)')
    .run(gameId, new Date().toISOString()).lastInsertRowid;
}

// As capas que a pessoa escolheu na Steam são arquivos locais, que a página não pode abrir.
function serveSteamCovers() {
  protocol.handle(COVER_SCHEME, async (request) => {
    for (const file of getCoverPaths(app.getPath('home'), request.url)) {
      try {
        return await net.fetch(pathToFileURL(file).href);
      } catch {
        // A capa pode estar em outra instalação da Steam.
      }
    }
    return new Response(null, { status: 404 });
  });
}

// Um jogo que está nos dois programas fica com o Heroic. Uma falha nele não impede o outro.
async function refreshEpicInstalls(home) {
  try {
    const changed = await refreshHeroicInstalls(database, home);
    return (await refreshEpicLauncherInstalls(database)) || changed;
  } catch (error) {
    await refreshEpicLauncherInstalls(database);
    throw error;
  }
}

async function synchronizeEpic() {
  const result = await syncEpicLibrary(database, epicSession);
  try {
    await refreshEpicInstalls(app.getPath('home'));
  } catch (error) {
    console.error('Não foi possível conferir os jogos instalados por outro programa.', error);
  }
  void refreshCatalog();
  return result;
}

function notifyLibraryChange() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('library:changed');
  }
}

// Classifica os jogos que ainda não têm categoria. Sem conexão, tenta de novo mais tarde.
async function refreshCatalog() {
  if (!database || updatingCatalog || Date.now() < catalogRetryAt) {
    return;
  }
  updatingCatalog = true;
  let changed = true;
  try {
    changed = await updateCatalog(database, {
      isClosed: () => !database,
      onStart: notifyLibraryChange,
    });
  } catch (error) {
    catalogRetryAt = Date.now() + CATALOG_RETRY_MS;
    console.error('Não foi possível classificar todos os jogos.', error);
  } finally {
    updatingCatalog = false;
  }
  if (changed) {
    notifyLibraryChange();
  }
}

// Confere o que outros programas instalaram ou removeram enquanto a janela estava inativa.
async function refreshInstalls() {
  if (!database || refreshingInstalls) {
    return;
  }
  refreshingInstalls = true;
  const home = app.getPath('home');
  try {
    const results = await Promise.allSettled([
      (async () => {
        const changed = await refreshSteamInstalls(database, home);
        const account = await steamAccount.read().catch(() => null);
        return (await refreshSteamPlaytime(database, home, account?.steamId)) || changed;
      })(),
      refreshEpicInstalls(home),
      (async () => {
        // O tempo de jogo vale também para os jogos que acabaram de entrar.
        const changed = await refreshHeroicSideloads(database, home);
        return (await refreshHeroicPlaytime(database, home)) || changed;
      })(),
      refreshSteamShortcuts(database, home),
    ]);
    for (const { reason } of results.filter((result) => result.status === 'rejected')) {
      console.error('Não foi possível conferir os jogos instalados por outro programa.', reason);
    }
    if (results.some((result) => result.value)) {
      notifyLibraryChange();
    }
  } finally {
    refreshingInstalls = false;
  }
  void refreshCatalog();
}

function getEpicGame(id) {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new TypeError('Jogo inválido.');
  }
  const game = database
    .prepare(
      `SELECT id, external_id, title, installed, installed_by, install_path, is_dlc
       FROM games
       WHERE id = ? AND platform = 'epic'`,
    )
    .get(id);
  if (!game || game.is_dlc) {
    throw new Error('Este jogo não está disponível na biblioteca Epic.');
  }
  if (
    typeof game.external_id !== 'string' ||
    game.external_id.length > 200 ||
    game.external_id.startsWith('-') ||
    /[\0\r\n]/.test(game.external_id)
  ) {
    throw new Error('O identificador deste jogo Epic é inválido.');
  }
  return game;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'Bealight',
    icon: path.join(__dirname, 'assets/icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#0c1118',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('focus', () => void refreshInstalls());
  mainWindow.webContents.once('did-finish-load', () => void refreshInstalls());

  storeViews = new StoreViews(mainWindow, (...page) =>
    database ? findOwnership(database, ...page) : null,
  );

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

keepExistingProfile(app);
protocol.registerSchemesAsPrivileged([
  { scheme: COVER_SCHEME, privileges: { standard: true, secure: true } },
]);

// O instalador do Windows abre o app só para criar ou remover os atalhos.
if (!startedByInstaller && app.requestSingleInstanceLock()) {
  app.whenReady().then(async () => {
    const userDataPath = app.getPath('userData');
    database = openDatabase(path.join(userDataPath, 'biblioteca.db'));
    epicSession = new LegendarySession({
      userDataPath,
      safeStorage,
      getBinaryPath: async () => (await ensureLegendary(userDataPath)).path,
    });
    cloudSaves = new CloudSaves({
      database,
      session: epicSession,
      userDataPath,
      home: app.getPath('home'),
      getPrefix: getSavesPrefix,
      isGameOpen,
      onChange: (gameId) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('epic:savesChanged', gameId);
        }
      },
    });
    await epicSession.clearLeftovers().catch((error) =>
      console.error('Não foi possível limpar a sessão Epic anterior.', error),
    );
    gameMonitor = new GameMonitor(userDataPath);
    gameMonitor.on('change', (run) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('epic:gameRun', run);
      }
      if (run.state === 'failed' && database && launchHistoryIds.has(run.gameId)) {
        database
          .prepare('UPDATE launch_history SET success = 0, error_message = ? WHERE id = ?')
          .run(run.message, launchHistoryIds.get(run.gameId));
      }
      // Só os jogos que chegaram a abrir têm uma entrada aqui.
      const finished = run.state === 'failed' || run.state === 'ended';
      if (finished && database && launchHistoryIds.delete(run.gameId)) {
        void syncSavesAfterGame(run.gameId).catch((error) =>
          console.error('Não foi possível conferir os saves depois do jogo.', error),
        );
      }
    });
    steamAccount = new SteamAccount({ userDataPath, safeStorage });
    registerIpcHandlers(userDataPath);
    registerSteamHandlers();
    serveSteamCovers();
    try {
      await fillPortraitCovers(database, epicSession.cacheDirectory);
    } catch (error) {
      console.error('Não foi possível carregar as capas verticais.', error);
    }
    createWindow();
    mainWindow.webContents.once('did-finish-load', () => {
      void syncPendingSaves().catch((error) =>
        console.error('Não foi possível conferir os saves pendentes.', error),
      );
    });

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
      void cloudSaves
        .close()
        .then(() => epicSession.close())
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
} else if (!startedByInstaller) {
  app.quit();
}
