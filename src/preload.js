const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('biblioteca', {
  getStatus: () => ipcRenderer.invoke('library:getStatus'),
  listGames: (filter) => ipcRenderer.invoke('library:listGames', filter),
  checkEpicEngine: () => ipcRenderer.invoke('epic:checkEngine'),
});
