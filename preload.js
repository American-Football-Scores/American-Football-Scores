// preload.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  // HTTP via Main
  fetchJSON: (url) => ipcRenderer.invoke('api:fetchJSON', url),

  // Settings
  readSettings: () => ipcRenderer.invoke('storage:read'),
  writeSettings: (s) => ipcRenderer.invoke('storage:write', s),

  // Debug: Summary-Pings aus dem Main (siehe main.js -> webContents.send('debug:summary', ...))
  // Rückgabe: Unsubscribe-Funktion
  onSummary: (fn) => {
    const listener = (_e, data) => { try { fn?.(data); } catch (err) { console.error('[onSummary cb]', err); } };
    ipcRenderer.on('debug:summary', listener);
    return () => ipcRenderer.removeListener('debug:summary', listener);
  },

  // Pfade & Files
  getPaths: () => ipcRenderer.invoke('fs:paths'),
  pathExists: (p) => ipcRenderer.invoke('fs:exists', p),

  // App-Medienpfad (Root/Resources → media/touchdowns)
  getAppMediaDir: () => ipcRenderer.invoke('fs:mediaTouchdownDir'),

  // Fenster/OS
  toggleFull: () => ipcRenderer.invoke('window:toggleFull'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  // Fake-TD Injection (One-Shot) – Debug
  injectFakeTD: (opts) => ipcRenderer.invoke('debug:injectTD', opts),
});

contextBridge.exposeInMainWorld('win', {
  minimize:   () => ipcRenderer.invoke('window:minimize'),
  maximize:   () => ipcRenderer.invoke('window:maximize'),
  unmaximize: () => ipcRenderer.invoke('window:unmaximize'),
  isMaximized:() => ipcRenderer.invoke('window:isMaximized'),
  close:      () => ipcRenderer.invoke('window:close'),
});

// Optional: Fehler sichtbar machen
try {
  process.on?.('uncaughtException', (err) => console.error('[preload] uncaughtException:', err));
  process.on?.('unhandledRejection', (reason) => console.error('[preload] unhandledRejection:', reason));
} catch {}
