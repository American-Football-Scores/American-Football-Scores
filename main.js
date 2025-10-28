const { app, BrowserWindow, ipcMain, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const fetch = require('node-fetch');

let mainWindow;

const settingsPath = path.join(app.getPath('userData'), 'settings.json');
const mediaRoot   = path.join(app.getPath('userData'), 'media');
const tdDir       = path.join(mediaRoot, 'touchdowns');

// Root-/Resources-Medienordner (für Build via extraResources)
const isDev = !app.isPackaged;
function resolveTouchdownDir() {
  // Dev: <projekt>/media/touchdowns
  // Build: <Installationsordner>/resources/media/touchdowns (via extraResources)
  return isDev
      ? path.join(__dirname, 'media', 'touchdowns')
      : path.join(process.resourcesPath, 'media', 'touchdowns');
}

global.__fakeTD = { pending: false, team: 'KC', after: 1 };

function ensureDirs() {
  try {
    if (!fs.existsSync(mediaRoot)) fs.mkdirSync(mediaRoot, { recursive: true });
    if (!fs.existsSync(tdDir))     fs.mkdirSync(tdDir,     { recursive: true });
    if (!fs.existsSync(settingsPath)) {
      fs.writeFileSync(settingsPath, JSON.stringify({ favoriteTeam: null, lastTab: 'games' }, null, 2));
    }
  } catch (e) { console.error('ensureDirs error', e); }
}

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath, 'utf-8')); }
  catch { return { favoriteTeam: null, lastTab: 'games' }; }
}
function writeSettings(obj) {
  try { fs.writeFileSync(settingsPath, JSON.stringify(obj, null, 2)); }
  catch (e) { console.error('writeSettings error', e); }
}

function createWindow () {
  ensureDirs();

  const iconPath = path.join(__dirname, 'renderer', 'assets', 'icons', 'app-icon-512.png');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;

  mainWindow = new BrowserWindow({
    width: 1300,
    height: 900,
    frame: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 12, y: 12 },
    icon: icon || iconPath,
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    title: 'NFL Live Room'
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', function () { mainWindow = null; });
}

// Bessere Autoplay-Kompatibilität für das TD-Video
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// (Optional – saubere ID für Windows-Taskleiste/Benachrichtigungen)
if (process.platform === 'win32') {
  app.setAppUserModelId('com.felixschmitt.nflroom');
}

app.whenReady().then(createWindow);
app.on('window-all-closed', function () { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', function () { if (mainWindow === null) createWindow(); });

// -------------------- IPC --------------------
ipcMain.handle('api:fetchJSON', async (event, url) => {
  try {
    const res = await fetch(url, { headers:{ /* … */ }, timeout: 15000 });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();

    // --- DEBUG: Summary-Ping (hast du vermutlich schon drin) ---
    try {
      if (url.includes('/summary?event=')) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('debug:summary', { t: Date.now(), url, ok: true });
        }
      }
    } catch {}

    // --- NEU: Fake-TD INJEKTION ---
    try {
      if (url.includes('/summary?event=') && global.__fakeTD?.pending) {
        // Countdown, nach X Polls injizieren
        global.__fakeTD.after -= 1;
        if (global.__fakeTD.after <= 0) {
          const comp = json?.header?.competitions?.[0];
          const fallback =
              comp?.competitors?.find(c => c.homeAway === 'home')?.team?.abbreviation ||
              comp?.competitors?.find(c => c.homeAway === 'away')?.team?.abbreviation ||
              'KC';

          const teamAbbr = global.__fakeTD.team || fallback;

          const fake = {
            id: 'fake-' + Date.now(),
            scoringPlay: true,
            scoreValue: 6,
            scoringType: { name: 'Touchdown', abbreviation: 'TD' },
            team: { abbreviation: teamAbbr },
            text: 'FAKE TD (debug inject)',
            clock: { displayValue: '10:00' },
            period: { number: (comp?.status?.period || 1) }
          };

          json.scoringPlays = (json.scoringPlays || []).concat([fake]);
          global.__fakeTD.pending = false; // one-shot

          // optional: markieren, dass injiziert wurde
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('debug:summary', { t: Date.now(), url, ok: true, injected: true, team: teamAbbr });
          }
        }
      }
    } catch (e) {
      console.warn('[debug injectTD] error:', e);
    }

    return { ok: true, data: json };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

// Storage
ipcMain.handle('storage:read', async () => readSettings());
ipcMain.handle('storage:write', async (event, obj) => { writeSettings(obj); return { ok: true }; });

// FS / Pfade
ipcMain.handle('fs:paths', async () => ({
  userData: app.getPath('userData'),
  touchdownDir: tdDir,
  appMediaDir: resolveTouchdownDir()     // <— neu mit drin (optional)
}));

// Root-/Resources-Medienpfad separat abrufen (für bridge.getAppMediaDir())
ipcMain.handle('fs:mediaTouchdownDir', () => resolveTouchdownDir());

// Existenzcheck für Dateien
ipcMain.handle('fs:exists', async (event, absolutePath) => {
  try { return fs.existsSync(absolutePath); } catch { return false; }
});

// Window helpers
ipcMain.handle('window:toggleFull', () => {
  const isFull = mainWindow.isFullScreen();
  mainWindow.setFullScreen(!isFull);
  return !isFull;
});
ipcMain.handle('shell:openExternal', (e, url) => shell.openExternal(url));

ipcMain.handle('window:minimize',   () => { if (mainWindow) mainWindow.minimize(); });
ipcMain.handle('window:maximize',   () => { if (mainWindow) mainWindow.maximize(); });
ipcMain.handle('window:unmaximize', () => { if (mainWindow) mainWindow.unmaximize(); });
ipcMain.handle('window:isMaximized', () => mainWindow ? mainWindow.isMaximized() : false);
ipcMain.handle('window:close', () => { if (mainWindow) mainWindow.close(); });

ipcMain.handle('debug:injectTD', (e, { team = 'KC', after = 1 } = {}) => {
  global.__fakeTD = { pending: true, team: String(team).toUpperCase(), after: Math.max(1, Number(after)||1) };
  return { ok: true, ...global.__fakeTD };
});