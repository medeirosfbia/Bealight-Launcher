const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('biblioteca', {
  // Só no Linux os jogos de Windows passam pelo Wine.
  usesWine: process.platform === 'linux',
  getStatus: (featured) => ipcRenderer.invoke('library:getStatus', featured),
  listGames: (filter) => ipcRenderer.invoke('library:listGames', filter),
  setFavorite: (gameId, favorite) => ipcRenderer.invoke('library:setFavorite', gameId, favorite),
  listLabels: () => ipcRenderer.invoke('collections:list'),
  createCollection: (name) => ipcRenderer.invoke('collections:create', name),
  renameCollection: (id, name) => ipcRenderer.invoke('collections:rename', id, name),
  deleteCollection: (id) => ipcRenderer.invoke('collections:delete', id),
  setInCollection: (id, gameId, included) =>
    ipcRenderer.invoke('collections:setGame', id, gameId, included),
  setSkipSuggestion: (gameId, skip) =>
    ipcRenderer.invoke('library:setSkipSuggestion', gameId, skip),
  setNote: (gameId, note) => ipcRenderer.invoke('library:setNote', gameId, note),
  getStorage: () => ipcRenderer.invoke('storage:get'),
  openGameFolder: (gameId) => ipcRenderer.invoke('storage:openFolder', gameId),
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  showStore: (storeId, bounds) => ipcRenderer.invoke('store:show', storeId, bounds),
  hideStore: () => ipcRenderer.invoke('store:hide'),
  navigateStore: (storeId, action) => ipcRenderer.invoke('store:navigate', storeId, action),
  onStoreState: (listener) => {
    const handler = (_event, state) => listener(state);
    ipcRenderer.on('store:state', handler);
    return () => ipcRenderer.removeListener('store:state', handler);
  },
  openExternalLink: (linkId) => ipcRenderer.invoke('app:openExternalLink', linkId),
  onLibraryChange: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('library:changed', handler);
    return () => ipcRenderer.removeListener('library:changed', handler);
  },
  getSteamStatus: () => ipcRenderer.invoke('steam:getStatus'),
  connectSteam: (account) => ipcRenderer.invoke('steam:connect', account),
  syncSteamLibrary: () => ipcRenderer.invoke('steam:syncLibrary'),
  disconnectSteam: () => ipcRenderer.invoke('steam:disconnect'),
  openSteamGame: (gameId, action) => ipcRenderer.invoke('steam:openGame', gameId, action),
  checkEpicEngine: () => ipcRenderer.invoke('epic:checkEngine'),
  getEpicStatus: () => ipcRenderer.invoke('epic:getStatus'),
  beginEpicLogin: () => ipcRenderer.invoke('epic:beginLogin'),
  cancelEpicLogin: () => ipcRenderer.invoke('epic:cancelLogin'),
  syncEpicLibrary: () => ipcRenderer.invoke('epic:syncLibrary'),
  disconnectEpic: () => ipcRenderer.invoke('epic:disconnect'),
  getEpicGameDetails: (gameId) => ipcRenderer.invoke('epic:getGameDetails', gameId),
  getEpicGameSize: (gameId) => ipcRenderer.invoke('epic:getGameSize', gameId),
  getEpicInstallOptions: (gameId) => ipcRenderer.invoke('epic:getInstallOptions', gameId),
  saveEpicGameSettings: (gameId, settings) =>
    ipcRenderer.invoke('epic:saveGameSettings', gameId, settings),
  getDiskSpace: (directory) => ipcRenderer.invoke('app:getDiskSpace', directory),
  chooseDirectory: (directory) => ipcRenderer.invoke('app:chooseDirectory', directory),
  installEpicGame: (gameId, choice) => ipcRenderer.invoke('epic:installGame', gameId, choice),
  getEpicUninstallOptions: (gameId) => ipcRenderer.invoke('epic:getUninstallOptions', gameId),
  uninstallEpicGame: (gameId, choice) => ipcRenderer.invoke('epic:uninstallGame', gameId, choice),
  getRunningEpicGames: () => ipcRenderer.invoke('epic:getRunningGames'),
  stopEpicGame: (gameId) => ipcRenderer.invoke('epic:stopGame', gameId),
  openEpicGameLog: (gameId) => ipcRenderer.invoke('epic:openGameLog', gameId),
  onEpicGameRun: (listener) => {
    const handler = (_event, run) => listener(run);
    ipcRenderer.on('epic:gameRun', handler);
    return () => ipcRenderer.removeListener('epic:gameRun', handler);
  },
  launchWithInstaller: (gameId) => ipcRenderer.invoke('launcher:launchGame', gameId),
  launchEpicGame: (gameId, options) => ipcRenderer.invoke('epic:launchGame', gameId, options),
  getEpicSaves: (gameId) => ipcRenderer.invoke('epic:getSaves', gameId),
  syncEpicSaves: (gameId, choice) => ipcRenderer.invoke('epic:syncSaves', gameId, choice),
  setEpicSavesAuto: (gameId, auto) => ipcRenderer.invoke('epic:setSavesAuto', gameId, auto),
  openEpicSaveBackups: (gameId) => ipcRenderer.invoke('epic:openSaveBackups', gameId),
  onEpicSavesChange: (listener) => {
    const handler = (_event, gameId) => listener(gameId);
    ipcRenderer.on('epic:savesChanged', handler);
    return () => ipcRenderer.removeListener('epic:savesChanged', handler);
  },
  onEpicSavesMessage: (listener) => {
    const handler = (_event, message) => listener(message);
    ipcRenderer.on('epic:savesMessage', handler);
    return () => ipcRenderer.removeListener('epic:savesMessage', handler);
  },
  cancelEpicGameOperation: () => ipcRenderer.invoke('epic:cancelGameOperation'),
  onEpicGameProgress: (listener) => {
    const handler = (_event, progress) => listener(progress);
    ipcRenderer.on('epic:gameProgress', handler);
    return () => ipcRenderer.removeListener('epic:gameProgress', handler);
  },
});
