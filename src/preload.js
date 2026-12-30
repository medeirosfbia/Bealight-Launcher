const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('biblioteca', {
  getStatus: () => ipcRenderer.invoke('library:getStatus'),
  listGames: (filter) => ipcRenderer.invoke('library:listGames', filter),
  checkEpicEngine: () => ipcRenderer.invoke('epic:checkEngine'),
  getEpicStatus: () => ipcRenderer.invoke('epic:getStatus'),
  beginEpicLogin: () => ipcRenderer.invoke('epic:beginLogin'),
  completeEpicLogin: (code) => ipcRenderer.invoke('epic:completeLogin', { code }),
  cancelEpicLogin: () => ipcRenderer.invoke('epic:cancelLogin'),
  syncEpicLibrary: () => ipcRenderer.invoke('epic:syncLibrary'),
});
