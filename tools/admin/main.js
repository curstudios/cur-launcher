// Panel de administración de packs: `npm run admin`.
// Edita packs/packs.json de este repo, sube imágenes a packs/images y publica con git.
// No se incluye en el instalador del launcher (electron-builder solo empaqueta src/ y packs/).
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const modrinth = require('../modrinth');

const ROOT = path.join(__dirname, '..', '..');
const PACKS_FILE = path.join(ROOT, 'packs', 'packs.json');
const IMAGES_DIR = path.join(ROOT, 'packs', 'images');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
// Las imágenes se sirven desde la misma carpeta remota que packs.json.
const RAW_BASE = config.packsUrl.replace(/packs\.json(\?.*)?$/, '');
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

app.setName('CUR Studios Admin');

let win;
let dirty = false;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function createWindow() {
  nativeTheme.themeSource = 'dark';
  win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 980,
    minHeight: 600,
    backgroundColor: '#141415',
    title: 'CUR Studios Admin',
    icon: path.join(ROOT, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0f0f10', symbolColor: '#a1a1a6', height: 36 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (!dirty) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Salir sin guardar', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      title: 'Cambios sin guardar',
      message: 'Tienes cambios sin guardar.',
      detail: 'Si sales ahora, se pierden.'
    });
    if (choice !== 0) e.preventDefault();
  });
}

// ---------- git ----------
function git(args, { timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: ROOT, timeout, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || stdout || err.message).trim();
        reject(new Error(err.code === 'ENOENT' ? 'No se encontró git. Instala Git para Windows.' : msg));
      } else resolve(stdout.trim());
    });
  });
}

async function gitStatus({ fetch = false } = {}) {
  try {
    await git(['rev-parse', '--is-inside-work-tree']);
  } catch (e) {
    return { ok: false, error: `Esta carpeta no es un repositorio git (${e.message}).` };
  }
  let fetchError = null;
  if (fetch) {
    try { await git(['fetch', '--quiet'], { timeout: 20000 }); } catch (e) { fetchError = e.message; }
  }
  const porcelain = await git(['status', '--porcelain', '--untracked-files=all', '--', 'packs']);
  const files = porcelain ? porcelain.split('\n').map((l) => ({ code: l.slice(0, 2).trim(), path: l.slice(3) })) : [];
  let ahead = 0, behind = 0;
  try {
    const counts = await git(['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
    [ahead, behind] = counts.split(/\s+/).map(Number);
  } catch { /* sin rama remota */ }
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '');
  return { ok: true, files, ahead, behind, branch, fetchError };
}

async function publish(message) {
  const status = await gitStatus();
  if (!status.ok) throw new Error(status.error);
  if (status.branch !== 'main') throw new Error(`Estás en la rama "${status.branch}". El launcher lee packs.json de "main": cambia a main para publicar.`);
  if (status.files.length) {
    const name = await git(['config', 'user.name']).catch(() => '');
    const email = await git(['config', 'user.email']).catch(() => '');
    if (!name || !email) {
      throw new Error('Git todavía no sabe quién eres, así que no puede guardar el cambio. Ejecuta una vez en una terminal:\n\n' +
        'git config --global user.name "Tu nombre"\ngit config --global user.email "tu-correo@ejemplo.com"\n\nDespués pulsa Publicar de nuevo.');
    }
    await git(['add', '--all', '--', 'packs']);
    await git(['commit', '-m', message, '--', 'packs']);
  } else if (!status.ahead) {
    throw new Error('No hay cambios para publicar.');
  }
  try {
    await git(['push'], { timeout: 120000 });
  } catch (pushErr) {
    // Si alguien publicó antes, traer sus cambios y reintentar una vez.
    if (!/rejected|non-fast-forward|fetch first/i.test(pushErr.message)) throw pushErr;
    try {
      await git(['pull', '--rebase', '--autostash'], { timeout: 120000 });
    } catch (pullErr) {
      await git(['rebase', '--abort']).catch(() => {});
      throw new Error(`Hay cambios en GitHub que chocan con los tuyos. Resuélvelo con git y vuelve a publicar.\n\n${pullErr.message}`);
    }
    await git(['push'], { timeout: 120000 });
  }
  return gitStatus();
}

// ---------- packs.json ----------
const PACK_KEYS = ['id', 'name', 'description', 'status', 'version', 'minecraft', 'loader', 'server', 'memory',
  'icon', 'logo', 'background', 'discordAppId', 'discordText', 'allowUserMods', 'changelog', 'mods', 'files'];

const isEmpty = (v) => v === undefined || v === null || v === '' ||
  (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

/** Ordena las claves y quita campos vacíos para que el JSON quede limpio y los diffs sean chicos. */
function normalizePack(pack) {
  const out = {};
  const clean = { ...pack };
  if (clean.loader) {
    clean.loader = { type: clean.loader.type || 'vanilla', ...(clean.loader.version ? { version: String(clean.loader.version).trim() } : {}) };
  }
  if (clean.server) clean.server = isEmpty(clean.server.address) ? {} : { ...clean.server, address: clean.server.address.trim() };
  if (clean.memory) clean.memory = clean.memory.recommended ? { recommended: Number(clean.memory.recommended) } : {};
  if (!clean.allowUserMods) delete clean.allowUserMods;
  if (Array.isArray(clean.changelog)) {
    clean.changelog = clean.changelog
      .map((c) => ({ title: (c.title || '').trim(), date: c.date || '', notes: (c.notes || []).map((n) => n.trim()).filter(Boolean) }))
      .filter((c) => c.title || c.notes.length)
      .map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => !isEmpty(v) && !(Array.isArray(v) && !v.length))));
  }
  for (const k of ['name', 'description', 'version', 'minecraft', 'icon', 'logo', 'background', 'status', 'discordAppId', 'discordText']) {
    if (typeof clean[k] === 'string') clean[k] = clean[k].trim();
  }
  for (const k of PACK_KEYS) if (!isEmpty(clean[k]) && !(k === 'changelog' && !clean[k].length)) out[k] = clean[k];
  if (!out.mods) out.mods = [];
  for (const [k, v] of Object.entries(clean)) if (!(k in out) && !PACK_KEYS.includes(k) && !isEmpty(v)) out[k] = v;
  return out;
}

function validate(data) {
  const errors = [];
  const ids = new Set();
  for (const [i, p] of data.packs.entries()) {
    const label = p.name || p.id || `Pack ${i + 1}`;
    if (!p.id) errors.push({ pack: i, field: 'id', message: `${label}: falta el ID.` });
    else if (!/^[a-z0-9._-]+$/i.test(p.id)) errors.push({ pack: i, field: 'id', message: `${label}: el ID solo puede tener letras, números, puntos, guiones y guiones bajos.` });
    else if (ids.has(p.id.toLowerCase())) errors.push({ pack: i, field: 'id', message: `${label}: hay otro pack con el ID "${p.id}".` });
    ids.add((p.id || '').toLowerCase());
    if (!p.name) errors.push({ pack: i, field: 'name', message: `${label}: falta el nombre.` });
    if (!p.minecraft) errors.push({ pack: i, field: 'minecraft', message: `${label}: falta la versión de Minecraft.` });
    const type = p.loader?.type || 'vanilla';
    if (!['vanilla', 'fabric', 'forge'].includes(type)) errors.push({ pack: i, field: 'loader', message: `${label}: loader "${type}" no soportado.` });
    if (type === 'forge' && !p.loader?.version) errors.push({ pack: i, field: 'loaderVersion', message: `${label}: Forge necesita la versión del loader (ej. 47.3.0).` });
    if (type === 'vanilla' && p.mods?.length) errors.push({ pack: i, field: 'mods', message: `${label}: un pack Vanilla no puede llevar mods.` });
    if (p.memory?.recommended && !(p.memory.recommended >= 1024 && p.memory.recommended <= 32768)) {
      errors.push({ pack: i, field: 'memory', message: `${label}: la memoria recomendada debe estar entre 1024 y 32768 MB.` });
    }
    for (const k of ['icon', 'logo', 'background']) {
      if (p[k] && !/^https:\/\//.test(p[k])) errors.push({ pack: i, field: k, message: `${label}: la imagen tiene que ser una URL https.` });
    }
    if (p.discordAppId && !/^\d{17,20}$/.test(p.discordAppId)) {
      errors.push({ pack: i, field: 'discordAppId', message: `${label}: el ID de la aplicación de Discord tiene que ser solo números (17 a 20 cifras).` });
    }
    if (p.discordText && (p.discordText.length < 2 || p.discordText.length > 128)) {
      errors.push({ pack: i, field: 'discordText', message: `${label}: el texto de Discord debe tener entre 2 y 128 caracteres.` });
    }
    for (const m of p.mods || []) {
      if (!m.url || !(m.sha1 || m.sha256)) errors.push({ pack: i, field: 'mods', message: `${label}: el mod "${m.name || m.file}" no tiene URL o hash.` });
    }
  }
  return errors;
}

async function readPacks() {
  return JSON.parse(await fsp.readFile(PACKS_FILE, 'utf8'));
}

async function savePacks(data) {
  const next = { ...data, packs: data.packs.map(normalizePack) };
  const errors = validate(next);
  if (errors.length) return { ok: false, errors };
  await fsp.writeFile(PACKS_FILE, JSON.stringify(next, null, 2) + '\n');
  await cleanImages(next);
  return { ok: true, data: next };
}

// ---------- imágenes ----------
const localImage = (url) => {
  if (typeof url !== 'string' || !url.startsWith(RAW_BASE + 'images/')) return null;
  const file = path.join(IMAGES_DIR, path.basename(decodeURIComponent(url.slice(RAW_BASE.length + 'images/'.length))));
  return file;
};

/** Borra de packs/images las imágenes que ya no usa ningún pack. */
async function cleanImages(data) {
  const used = new Set(data.packs.flatMap((p) => [p.icon, p.logo, p.background]).map(localImage).filter(Boolean).map((f) => path.basename(f)));
  let entries = [];
  try { entries = await fsp.readdir(IMAGES_DIR); } catch { return; }
  for (const name of entries) {
    if (IMAGE_TYPES[path.extname(name).toLowerCase()] && !used.has(name)) await fsp.rm(path.join(IMAGES_DIR, name), { force: true });
  }
}

async function previewImage(url) {
  const file = localImage(url);
  if (file) {
    try {
      const buf = await fsp.readFile(file);
      return `data:${IMAGE_TYPES[path.extname(file).toLowerCase()]};base64,${buf.toString('base64')}`;
    } catch { /* no está en local: se usa la URL */ }
  }
  return typeof url === 'string' && /^https:\/\//.test(url) ? url : null;
}

async function pickImage(packId, kind) {
  if (!/^[a-z0-9._-]+$/i.test(packId || '')) throw new Error('Ponle un ID válido al pack antes de subir imágenes.');
  if (!['icon', 'logo', 'background'].includes(kind)) throw new Error(`Tipo de imagen desconocido: ${kind}`);
  const titles = { icon: 'Elige el ícono del pack', logo: 'Elige el logo del pack (PNG)', background: 'Elige el fondo del pack' };
  const res = await dialog.showOpenDialog(win, {
    title: titles[kind],
    properties: ['openFile'],
    // El logo va encima del fondo: tiene que ser PNG para conservar la transparencia.
    filters: [kind === 'logo'
      ? { name: 'PNG', extensions: ['png'] }
      : { name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const src = res.filePaths[0];
  const ext = path.extname(src).toLowerCase();
  if (kind === 'logo' && ext !== '.png') throw new Error('El logo tiene que ser PNG (con fondo transparente).');
  if (!IMAGE_TYPES[ext]) throw new Error('Formato no soportado. Usa PNG, JPG, WebP o GIF.');
  const buf = await fsp.readFile(src);
  if (buf.length > MAX_IMAGE_BYTES) throw new Error(`La imagen pesa ${(buf.length / 1048576).toFixed(1)} MB. El máximo es 3 MB: redúcela para que cargue rápido.`);
  // El hash en el nombre hace que, al cambiar la imagen, los launchers no muestren la vieja de caché.
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
  const name = `${packId}-${kind}-${hash}${ext === '.jpeg' ? '.jpg' : ext}`;
  await fsp.mkdir(IMAGES_DIR, { recursive: true });
  await fsp.writeFile(path.join(IMAGES_DIR, name), buf);
  return {
    url: RAW_BASE + 'images/' + encodeURIComponent(name),
    preview: `data:${IMAGE_TYPES[ext]};base64,${buf.toString('base64')}`,
    size: buf.length
  };
}

// ---------- versiones ----------
const cache = new Map();
async function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}

const minecraftVersions = () => cached('mc', async () => {
  const data = await modrinth.getJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  return data.versions.filter((v) => v.type === 'release').map((v) => v.id);
});

async function loaderVersions(type, mc) {
  if (type === 'fabric') {
    return cached(`fabric:${mc}`, async () => {
      const list = await modrinth.getJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}`);
      return { versions: list.map((l) => l.loader.version), recommended: list.find((l) => l.loader.stable)?.loader.version || null };
    });
  }
  if (type === 'forge') {
    return cached(`forge:${mc}`, async () => {
      const promos = (await modrinth.getJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos;
      const recommended = promos[`${mc}-recommended`] || null;
      const latest = promos[`${mc}-latest`] || null;
      return { versions: [...new Set([recommended, latest].filter(Boolean))], recommended: recommended || latest };
    });
  }
  return { versions: [], recommended: null };
}

// ---------- IPC ----------
const handle = (channel, fn) => ipcMain.handle(channel, async (_e, ...args) => {
  try { return { ok: true, value: await fn(...args) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

handle('admin:load', async () => ({
  data: await readPacks(),
  config: { name: config.name, accentColor: config.accentColor, packsUrl: config.packsUrl, repo: RAW_BASE },
  git: await gitStatus({ fetch: true })
}));
handle('admin:save', (data) => savePacks(data));
handle('admin:dirty', (value) => { dirty = !!value; });
handle('git:status', () => gitStatus());
handle('git:publish', (message) => publish(message));
handle('git:pull', async () => {
  await git(['pull', '--ff-only'], { timeout: 120000 });
  return { data: await readPacks(), git: await gitStatus() };
});
handle('image:pick', (packId, kind) => pickImage(packId, kind));
handle('image:preview', (url) => previewImage(url));
handle('versions:minecraft', () => minecraftVersions());
handle('versions:loader', (type, mc) => loaderVersions(type, mc));
handle('mods:search', (query, pack) => modrinth.search(query, pack));
handle('mods:resolve', (slugs, pack) => modrinth.resolveWithDeps(slugs, pack));
handle('extras:search', (query, pack, kind) => modrinth.searchExtras(query, pack, kind));
handle('extras:resolve', (slug, pack, kind) => modrinth.resolveExtra(slug, pack, kind));
handle('mods:url', (url, name) => modrinth.entryFromUrl(url, name).then((r) => r.entry));
handle('mods:update', async (pack) => {
  const mods = [];
  const changes = [];
  const failed = [];
  for (const mod of pack.mods || []) {
    if (!mod.modrinth) { mods.push(mod); continue; }
    try {
      const { entry } = await modrinth.resolveModrinth(mod.modrinth, pack);
      if (entry.version !== mod.version) changes.push({ name: entry.name, from: mod.version, to: entry.version });
      mods.push(entry);
    } catch (e) {
      failed.push({ name: mod.name, error: e.message });
      mods.push(mod);
    }
  }
  return { mods, changes, failed };
});
handle('shell:open', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
handle('shell:folder', () => shell.openPath(path.join(ROOT, 'packs')));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
