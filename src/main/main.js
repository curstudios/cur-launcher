const { app, BrowserWindow, ipcMain, shell, nativeTheme } = require('electron');
const fsp = require('fs/promises');
const path = require('path');
const { autoUpdater } = require('electron-updater');
const { AccountStore } = require('./auth');
const { SkinService } = require('./skins');
const { loadPacks } = require('./packs');
const { launchPack } = require('./game');
const { DiscordPresence } = require('./discord');

const APP_ROOT = path.join(__dirname, '..', '..');
const config = require(path.join(APP_ROOT, 'launcher.config.json'));

app.setName(config.name);
const DATA = app.getPath('userData');
const paths = {
  root: path.join(DATA, 'minecraft'),
  instances: path.join(DATA, 'instances'),
  runtime: path.join(DATA, 'runtime')
};
const accounts = new AccountStore(DATA);
const skins = new SkinService(accounts, DATA);
const SETTINGS_FILE = path.join(DATA, 'settings.json');
const DEFAULT_SETTINGS = { memoryMb: null, hideOnLaunch: true, lastPack: null, discordPresence: true };

let win;
let packsCache = { packs: [] };
let running = null; // id del pack en juego

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
});

function createWindow() {
  nativeTheme.themeSource = 'dark';
  win = new BrowserWindow({
    width: 1100,
    height: 680,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#141415',
    title: config.name,
    icon: path.join(APP_ROOT, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0f0f10', symbolColor: '#a1a1a6', height: 36 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Cualquier link externo se abre en el navegador, nunca dentro del launcher.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const send = (channel, payload) => win && !win.isDestroyed() && win.webContents.send(channel, payload);

async function readSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(await fsp.readFile(SETTINGS_FILE, 'utf8')) }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}

async function writeSettings(patch) {
  const next = { ...(await readSettings()), ...patch };
  await fsp.mkdir(DATA, { recursive: true });
  await fsp.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}

// ---------- Discord Rich Presence ----------
// En el launcher: "Jugando a CUR Studios Launcher". En un pack con su propia aplicación de Discord
// (pack.discordAppId): "Jugando a <nombre de esa aplicación>" con el ícono del pack.
// Si el pack no tiene aplicación, se usa la del launcher con el nombre del pack debajo.
const presence = new DiscordPresence({ log: (m) => console.log('[discord]', m) });
const LAUNCHER_STARTED = Date.now();
const httpsUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : undefined);
const isDiscordId = (id) => /^\d{17,20}$/.test(String(id || ''));

function showLauncherPresence() {
  const d = config.discord || {};
  presence.set(isDiscordId(d.clientId) ? d.clientId : null, {
    assets: { large_image: httpsUrl(d.image), large_text: config.name },
    timestamps: { start: LAUNCHER_STARTED },
    instance: false
  });
}

function showPackPresence(pack, startedAt) {
  const d = config.discord || {};
  const assets = { large_image: httpsUrl(pack.icon) || httpsUrl(d.image), large_text: pack.name || pack.id };
  const timestamps = { start: startedAt };
  if (isDiscordId(pack.discordAppId)) {
    presence.set(pack.discordAppId, { assets, timestamps, instance: false });
  } else {
    presence.set(isDiscordId(d.clientId) ? d.clientId : null, { details: pack.name || pack.id, assets, timestamps, instance: false });
  }
}

// ---------- IPC ----------
ipcMain.handle('app:info', () => ({
  name: config.name,
  version: app.getVersion(),
  discordUrl: config.discordUrl,
  accentColor: config.accentColor,
  totalMemMb: Math.floor(require('os').totalmem() / 1024 / 1024)
}));

ipcMain.handle('packs:load', async () => {
  packsCache = await loadPacks({
    packsUrl: config.packsUrl,
    cacheFile: path.join(DATA, 'packs-cache.json'),
    localFile: path.join(APP_ROOT, config.localPacksFile)
  });
  return packsCache;
});

ipcMain.handle('account:get', () => accounts.current());
ipcMain.handle('account:microsoft', () => accounts.loginMicrosoft());
ipcMain.handle('account:offline', (_e, name) => accounts.loginOffline(String(name).trim()));
ipcMain.handle('account:logout', () => accounts.clear());
// Skin real del jugador premium, leída directo de Mojang (los servicios de avatares a veces devuelven a Steve).
ipcMain.handle('account:skin', async () => {
  const acc = await accounts.current();
  if (!acc || acc.type !== 'microsoft' || !/^[0-9a-f]{32}$/i.test(acc.uuid.replace(/-/g, ''))) return null;
  const headers = { 'User-Agent': 'CUR-Studios-Launcher' };
  const res = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${acc.uuid.replace(/-/g, '')}`, { headers, cache: 'no-store' });
  if (!res.ok) return null;
  const prop = (await res.json()).properties?.find((p) => p.name === 'textures');
  const url = prop && JSON.parse(Buffer.from(prop.value, 'base64').toString()).textures?.SKIN?.url;
  if (!url) return null;
  const skinUrl = new URL(url);
  if (skinUrl.hostname !== 'textures.minecraft.net') return null;
  skinUrl.protocol = 'https:';
  const img = await fetch(skinUrl, { headers });
  if (!img.ok) return null;
  return `data:image/png;base64,${Buffer.from(await img.arrayBuffer()).toString('base64')}`;
});

ipcMain.handle('skin:profile', () => skins.profile());
ipcMain.handle('skin:upload', (_e, dataUrl, variant) => skins.upload(dataUrl, variant));
ipcMain.handle('skin:reset', () => skins.reset());
ipcMain.handle('skin:cape', (_e, capeId) => skins.setCape(capeId));
ipcMain.handle('skin:library', () => skins.library());
ipcMain.handle('skin:save', (_e, dataUrl, name, variant) => skins.save(dataUrl, name, variant));
ipcMain.handle('skin:remove', (_e, id) => skins.remove(id));

ipcMain.handle('settings:get', readSettings);
ipcMain.handle('settings:set', (_e, patch) => {
  const allowed = {};
  if ('memoryMb' in patch) allowed.memoryMb = patch.memoryMb === null ? null : Math.max(1024, Number(patch.memoryMb) | 0);
  if ('hideOnLaunch' in patch) allowed.hideOnLaunch = !!patch.hideOnLaunch;
  if ('lastPack' in patch) allowed.lastPack = String(patch.lastPack);
  if ('discordPresence' in patch) {
    allowed.discordPresence = !!patch.discordPresence;
    presence.setEnabled(allowed.discordPresence);
  }
  return writeSettings(allowed);
});

ipcMain.handle('shell:open', (_e, url) => {
  if (/^https?:\/\//.test(url)) shell.openExternal(url);
});

ipcMain.handle('instance:open', async (_e, packId) => {
  const pack = packsCache.packs.find((p) => p.id === packId);
  if (!pack) return;
  const dir = path.join(paths.instances, pack.id);
  await fsp.mkdir(dir, { recursive: true });
  shell.openPath(dir);
});

ipcMain.handle('game:launch', async (_e, packId) => {
  if (running) throw new Error('Ya hay un juego abierto.');
  const pack = packsCache.packs.find((p) => p.id === packId);
  if (!pack) throw new Error('Pack no encontrado.');
  if (pack.status === 'maintenance') throw new Error('Este pack está en mantenimiento.');

  running = packId;
  const settings = await readSettings();
  const memoryMb = settings.memoryMb || pack.memory?.recommended || 4096;
  send('game:state', { state: 'preparing', packId });

  try {
    const authorization = await accounts.launchAuth();
    await launchPack({
      pack,
      paths,
      authorization,
      memoryMb,
      onProgress: (p) => send('game:progress', p),
      onStarted: () => {
        showPackPresence(pack, Date.now());
        send('game:state', { state: 'running', packId });
        if (settings.hideOnLaunch) win.hide();
      },
      onExit: (code, tail, logFile) => {
        running = null;
        showLauncherPresence();
        if (win.isDestroyed()) return;
        win.show();
        send('game:state', {
          state: 'idle',
          packId,
          error: code !== 0 ? `Minecraft se cerró con un error (código ${code}).\nLog completo: ${logFile}\n\n${tail}` : null
        });
      }
    });
  } catch (err) {
    running = null;
    send('game:state', { state: 'idle', packId, error: err.message });
  }
});

// ---------- Actualizaciones del launcher ----------
// Se buscan al abrir y cada 30 minutos. La versión nueva se descarga sola; el jugador elige
// cuándo reiniciar con "Actualizar", y si no lo hace se instala sola al cerrar el launcher.
const UPDATE_EVERY_MS = 30 * 60 * 1000;
let update = { state: app.isPackaged ? 'idle' : 'dev', version: null, percent: 0, error: null };

function setUpdate(patch) {
  update = { ...update, ...patch };
  send('update:state', update);
}

const busyUpdating = () => ['downloading', 'ready'].includes(update.state);

async function checkForUpdates() {
  if (!app.isPackaged || busyUpdating()) return update;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    setUpdate({ state: 'error', error: updateError(err) });
  }
  return update;
}

function updateError(err) {
  const msg = String(err?.message || err).split('\n')[0];
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::/i.test(msg)) return 'Sin conexión: no se pudo buscar actualizaciones.';
  return `No se pudo actualizar (${msg}).`;
}

function setupUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => { if (!busyUpdating()) setUpdate({ state: 'checking', error: null }); });
  autoUpdater.on('update-not-available', () => setUpdate({ state: 'none', error: null }));
  autoUpdater.on('update-available', (info) => setUpdate({ state: 'downloading', version: info.version, percent: 0, error: null }));
  autoUpdater.on('download-progress', (p) => setUpdate({ state: 'downloading', percent: Math.floor(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => setUpdate({ state: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', (err) => {
    // Si ya estaba descargada, un error posterior (por ejemplo al volver a buscar) no la invalida.
    if (update.state !== 'ready') setUpdate({ state: 'error', error: updateError(err) });
  });
  checkForUpdates();
  setInterval(checkForUpdates, UPDATE_EVERY_MS);
}

ipcMain.handle('update:get', () => update);
ipcMain.handle('update:check', () => checkForUpdates());
ipcMain.handle('update:install', () => {
  if (update.state !== 'ready') return { ok: false, error: 'La actualización todavía no está descargada.' };
  if (running) return { ok: false, error: 'Cierra Minecraft antes de actualizar el launcher.' };
  // Instalación silenciosa y vuelve a abrir el launcher al terminar.
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return { ok: true };
});

// ---------- Ciclo de vida ----------
app.whenReady().then(async () => {
  createWindow();
  setupUpdater();
  presence.setEnabled((await readSettings()).discordPresence !== false);
  showLauncherPresence();
});

app.on('before-quit', () => presence.destroy());

app.on('window-all-closed', () => {
  // Si el juego está abierto con la ventana oculta, no cerrar el proceso.
  if (!running) app.quit();
});
