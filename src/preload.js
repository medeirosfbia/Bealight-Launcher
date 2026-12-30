const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('biblioteca', {
  getStatus: () => ipcRenderer.invoke('library:getStatus'),
  listGames: (filter) => ipcRenderer.invoke('library:listGames', filter),
  openExternalLink: (linkId) => ipcRenderer.invoke('app:openExternalLink', linkId),
  checkEpicEngine: () => ipcRenderer.invoke('epic:checkEngine'),
  getEpicStatus: () => ipcRenderer.invoke('epic:getStatus'),
  beginEpicLogin: () => ipcRenderer.invoke('epic:beginLogin'),
  cancelEpicLogin: () => ipcRenderer.invoke('epic:cancelLogin'),
  syncEpicLibrary: () => ipcRenderer.invoke('epic:syncLibrary'),
  disconnectEpic: () => ipcRenderer.invoke('epic:disconnect'),
  installEpicGame: (gameId) => ipcRenderer.invoke('epic:installGame', gameId),
  launchEpicGame: (gameId) => ipcRenderer.invoke('epic:launchGame', gameId),
  cancelEpicGameOperation: () => ipcRenderer.invoke('epic:cancelGameOperation'),
  onEpicGameProgress: (listener) => {
    const handler = (_event, progress) => listener(progress);
    ipcRenderer.on('epic:gameProgress', handler);
    return () => ipcRenderer.removeListener('epic:gameProgress', handler);
  },
});
