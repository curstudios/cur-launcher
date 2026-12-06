const api = window.launcher;
const $ = (id) => document.getElementById(id);

const state = {
  info: null,
  packs: [],
  selected: null,
  account: null,
  settings: null,
  gameState: 'idle',
  installed: {},
  activePack: null
};

const LOADER_NAMES = { vanilla: 'Vanilla', fabric: 'Fabric', forge: 'Forge' };

// ---------- utilidades ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

const isHttpUrl = (u) => typeof u === 'string' && /^https:\/\//.test(u);

function openModal(id) {
  const m = $(id);
  m.classList.remove('hidden', 'closing');
}

function closeModal(id) {
  const m = $(id);
  if (m.classList.contains('hidden') || m.classList.contains('closing')) return;
  m.classList.add('closing');
  setTimeout(() => m.classList.add('hidden'), 150);
}

function showError(message) {
  $('error-text').textContent = message;
  openModal('error-modal');
}

let toastTimer;
function toast(text, action) {
  const t = $('toast');
  t.replaceChildren(el('span', { text }));
  if (action) t.append(el('button', { class: 'btn light small', text: action.label, onclick: action.run }));
  t.classList.add('show');
  clearTimeout(toastTimer);
  if (!action || action.timeout) toastTimer = setTimeout(() => t.classList.remove('show'), action?.timeout || 2800);
}

function applyAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  document.documentElement.style.setProperty('--accent', hex);
  document.documentElement.style.setProperty('--accent-ink', lum > 0.5 ? '#0b0d10' : '#ffffff');
}

// ---------- cuenta ----------
function renderAccount() {
  const acc = state.account;
  $('login').classList.toggle('hidden', !!acc);
  $('app').classList.toggle('hidden', !acc);
  if (!acc) { renderLoginArt(); return; }
  $('acc-name').textContent = acc.name;
  $('acc-type').textContent = acc.type === 'microsoft' ? 'Cuenta Microsoft' : 'Sin premium';
  const head = acc.type === 'microsoft' ? acc.uuid.replace(/-/g, '') : 'MHF_Steve';
  $('acc-avatar').src = `https://mc-heads.net/avatar/${encodeURIComponent(head)}/64`;
  if (acc.type === 'microsoft') loadSkinHead(acc.uuid);
}

/** Recorta la cara (y la capa del sombrero) de la skin real del jugador. */
async function loadSkinHead(uuid) {
  try {
    const dataUrl = await window.launcher.account.skin();
    if (dataUrl && state.account?.uuid === uuid) await setAvatarFromSkin(dataUrl);
  } catch { /* queda el avatar de mc-heads */ }
}

async function setAvatarFromSkin(dataUrl) {
  const skin = await loadImage(dataUrl);
  const img = $('acc-avatar');
  img.style.opacity = '0';
  img.src = headCanvas(skin, 64).toDataURL();
  requestAnimationFrame(() => { img.style.opacity = ''; });
}

function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

/** Cara de la skin (8×8 + capa del sombrero) en un canvas del tamaño pedido. */
function headCanvas(skin, size = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(skin, 8, 8, 8, 8, 0, 0, size, size);
  ctx.drawImage(skin, 40, 8, 8, 8, 0, 0, size, size);
  return canvas;
}

async function withButtonBusy(btn, fn) {
  btn.disabled = true;
  $('login-error').textContent = '';
  try { await fn(); } catch (e) { $('login-error').textContent = cleanIpcError(e); }
  finally { btn.disabled = false; }
}

// Electron antepone "Error invoking remote method ...: Error:" a los mensajes.
const cleanIpcError = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

$('btn-ms').addEventListener('click', (e) => withButtonBusy(e.currentTarget, async () => {
  state.account = await api.account.microsoft();
  renderAccount();
}));

$('offline-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const btn = e.currentTarget.querySelector('button');
  withButtonBusy(btn, async () => {
    state.account = await api.account.offline($('offline-name').value);
    renderAccount();
  });
});

$('btn-logout').addEventListener('click', async () => {
  if (state.gameState !== 'idle') return;
  await api.account.logout();
  state.account = null;
  renderAccount();
});

function renderLoginArt() {
  const art = $('login-art');
  if (!art.firstChild) art.append(window.blockScene.sceneCanvas(state.info?.name || 'login', 1));
}

// ---------- packs ----------
function packIcon(pack) {
  if (isHttpUrl(pack.icon)) return el('img', { class: 'pack-icon', src: pack.icon, alt: '' });
  const c = window.blockScene.sceneThumb(pack.id);
  c.className = 'pack-icon';
  return c;
}

function loaderLabel(pack) {
  const type = pack.loader?.type || 'vanilla';
  return LOADER_NAMES[type] || type;
}

function renderPackList() {
  const list = $('pack-list');
  list.replaceChildren();
  for (const pack of state.packs) {
    const item = el('li', {
      class: 'pack-item' + (pack.id === state.selected?.id ? ' active' : ''),
      tabindex: '0',
      role: 'button',
      onclick: () => selectPack(pack.id),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPack(pack.id); } }
    },
      packIcon(pack),
      el('div', { class: 'pack-meta' },
        el('div', { class: 'pack-title', text: pack.name || pack.id }),
        el('div', { class: 'pack-sub', text: `${pack.minecraft} · ${loaderLabel(pack)}` })
      ),
      pack.status === 'new' ? el('span', { class: 'dot-new', title: 'Nuevo', 'aria-label': 'Nuevo' }) : null
    );
    list.append(item);
  }
}

function selectPack(id) {
  const pack = state.packs.find((p) => p.id === id) || state.packs[0];
  state.selected = pack;
  if (pack) api.settings.set({ lastPack: pack.id });
  renderPackList();
  renderPack();
}

function renderPack() {
  const pack = state.selected;
  if (!pack) {
    $('pack-name').classList.remove('has-logo');
    $('pack-name').textContent = 'No hay packs disponibles';
    $('pack-desc').textContent = 'Todavía no se publicó ningún pack.';
    $('btn-play').disabled = true;
    return;
  }

  const changed = renderHeroArt(pack);

  const badges = $('pack-badges');
  badges.replaceChildren();
  if (pack.status === 'new') badges.append(el('span', { class: 'tag new', text: 'Nuevo' }));
  if (pack.status === 'maintenance') badges.append(el('span', { class: 'tag maintenance', text: 'En mantenimiento' }));

  renderPackName(pack);
  $('pack-desc').textContent = pack.description || '';

  const mods = pack.mods || [];
  $('pack-chips').textContent = [
    `Minecraft ${pack.minecraft}`,
    pack.loader?.version ? `${loaderLabel(pack)} ${pack.loader.version}` : loaderLabel(pack),
    mods.length ? `${mods.length} ${mods.length === 1 ? 'mod' : 'mods'}` : null,
    pack.version ? `pack v${pack.version}` : null
  ].filter(Boolean).join('  ·  ');

  const address = pack.server?.address;
  $('server-box').classList.toggle('hidden', !address);
  $('server-ip').textContent = address || '';

  // Novedades
  const changelog = $('changelog');
  changelog.replaceChildren(el('div', { class: 'section-title', text: 'Novedades' }));
  const entries = Array.isArray(pack.changelog) ? pack.changelog : [];
  if (!entries.length) changelog.append(el('p', { class: 'empty', text: 'Sin novedades por ahora.' }));
  for (const entry of entries) {
    changelog.append(el('div', { class: 'changelog-entry' },
      el('div', { class: 'date', text: entry.date || '' }),
      el('div', {},
        el('h4', { text: entry.title || entry.version || '' }),
        el('ul', {}, ...(entry.notes || []).map((n) => el('li', { text: n })))
      )
    ));
  }

  // Mods
  $('modlist-wrap').classList.toggle('hidden', !mods.length);
  if (changed) $('modlist-wrap').open = false;

  // Shaders y texturas que trae el pack (archivos extra en shaderpacks/ y resourcepacks/)
  const extras = (pack.files || [])
    .map((f) => {
      const path = String(f.path || '').replace(/\\/g, '/');
      const kind = path.startsWith('shaderpacks/') ? 'Shader' : path.startsWith('resourcepacks/') ? 'Texturas' : null;
      return kind ? { kind, name: f.name || path.split('/').pop().replace(/\.zip$/i, ''), version: f.version || '' } : null;
    })
    .filter(Boolean);
  $('extras-wrap').classList.toggle('hidden', !extras.length);
  $('extras-count').textContent = String(extras.length);
  $('extralist').replaceChildren(...extras.map((x) => el('li', {},
    el('span', { class: 'mod-name', text: x.name }),
    el('span', { class: 'mod-kind', text: x.kind }),
    x.version ? el('span', { class: 'mod-ver', text: x.version, title: x.version }) : null
  )));
  if (changed) $('extras-wrap').open = false;
  $('mod-count').textContent = String(mods.length);
  $('modlist').replaceChildren(...mods.map((m) => el('li', {},
    el('span', { class: 'mod-name', text: m.name || m.file || 'Mod' }),
    m.version ? el('span', { class: 'mod-ver', text: m.version, title: m.version }) : null
  )));

  if (changed) playEntrance();
  updatePlayButton();
  if (state.installed[pack.id] === undefined) refreshInstalled(pack);
}

/** Muestra el logo del pack en lugar del nombre; si la imagen no carga, vuelve al texto. */
function renderPackName(pack) {
  const title = $('pack-name');
  const name = pack.name || pack.id;
  title.classList.toggle('has-logo', isHttpUrl(pack.logo));
  if (!isHttpUrl(pack.logo)) { title.textContent = name; return; }
  const img = el('img', { class: 'pack-logo', src: pack.logo, alt: name });
  img.addEventListener('error', () => {
    if (!img.isConnected) return;
    title.classList.remove('has-logo');
    title.textContent = name;
  });
  title.replaceChildren(img);
}

/** Cruza el fondo de la cabecera al del server elegido. Devuelve true si cambió. */
function renderHeroArt(pack) {
  const art = $('hero-art');
  const key = `${pack.id}|${pack.background || ''}`;
  if (art.dataset.key === key) return false;
  art.dataset.key = key;

  const fallback = () => {
    const c = window.blockScene.sceneCanvas(pack.id);
    c.className = 'hero-layer';
    return c;
  };
  let layer;
  if (isHttpUrl(pack.background)) {
    layer = el('img', { class: 'hero-layer', src: pack.background, alt: '' });
    layer.addEventListener('error', () => { if (layer.isConnected) layer.replaceWith(fallback()); });
  } else {
    layer = fallback();
  }
  const old = [...art.children];
  art.append(layer);
  setTimeout(() => old.forEach((n) => n.remove()), 650);
  return true;
}

function playEntrance() {
  const groups = [$('hero-body'), $('details')];
  let i = 0;
  for (const g of groups) {
    for (const r of g.querySelectorAll('.reveal')) r.style.setProperty('--i', String(Math.min(i++, 5)));
    g.classList.remove('entering');
  }
  void document.body.offsetWidth;
  for (const g of groups) g.classList.add('entering');
}

function updatePlayButton() {
  const btn = $('btn-play');
  const pack = state.selected;
  const busy = state.gameState !== 'idle';
  if (state.gameState === 'preparing') btn.textContent = 'Preparando…';
  else if (state.gameState === 'running') btn.textContent = 'Jugando';
  else if (state.gameState === 'installing') btn.textContent = 'Descargando…';
  else if (pack?.status === 'maintenance') btn.textContent = 'En mantenimiento';
  else if (pack && state.installed[pack.id] === false) btn.textContent = 'Descargar';
  else btn.textContent = 'Jugar';
  btn.disabled = busy || !pack || pack.status === 'maintenance';
  for (const item of document.querySelectorAll('.pack-item')) item.classList.toggle('busy', busy);
}

async function loadPacks() {
  try {
    const data = await api.loadPacks();
    state.packs = data.packs;
    if (data.warning) toast('Sin conexión: mostrando la última lista guardada.');
  } catch (e) {
    showError(cleanIpcError(e));
  }
  selectPack(state.settings.lastPack);
}

// ---------- juego ----------
async function refreshInstalled(pack) {
  if (!pack) return;
  try { state.installed[pack.id] = await api.isInstalled(pack.id); } catch { state.installed[pack.id] = true; }
  if (state.selected === pack) updatePlayButton();
}

function startLaunch() {
  setProgress({ stage: 'Preparando…' });
  api.launch(state.selected.id).catch((e) => showError(cleanIpcError(e)));
}

$('btn-play').addEventListener('click', () => {
  const pack = state.selected;
  if (!pack || state.gameState !== 'idle') return;
  if (state.installed[pack.id] === false) {
    setProgress({ stage: 'Descargando…' });
    api.install(pack.id).catch((e) => showError(cleanIpcError(e)));
    return;
  }
  if (state.settings.hideOnLaunch && !state.settings.skipLaunchNotice) {
    $('notice-skip').checked = false;
    openModal('notice-modal');
    return;
  }
  startLaunch();
});
$('notice-cancel').addEventListener('click', () => closeModal('notice-modal'));
$('notice-ok').addEventListener('click', async () => {
  closeModal('notice-modal');
  if ($('notice-skip').checked) state.settings = await api.settings.set({ skipLaunchNotice: true });
  startLaunch();
});

function setProgress({ stage, current, total }) {
  $('status').textContent = total ? `${stage} (${current}/${total})` : stage;
  if (total) setBar(Math.min(1, current / total));
  else setBar(null);
}

/** Barra de progreso: fracción de 0 a 1, o null para "trabajando". */
function setBar(fraction) {
  const bar = $('progress-bar');
  if (fraction === null) {
    bar.style.transform = '';
    bar.classList.add('indeterminate');
  } else {
    bar.classList.remove('indeterminate');
    bar.style.transform = `scaleX(${fraction})`;
  }
}

api.onProgress(setProgress);

api.onState(({ state: s, error, installed, packId }) => {
  state.gameState = s;
  if (installed) state.installed[packId] = true;
  if (s === 'running') {
    $('status').textContent = 'Minecraft está abierto';
    setBar(1);
  } else if (s === 'idle') {
    setBar(0);
    $('status').textContent = error ? 'No se pudo completar' : installed ? 'Instalado. Pulsa Jugar' : 'Listo para jugar';
    if (error) showError(error);
  }
  updatePlayButton();
  renderUpdate();
});

let copyTimer;
$('btn-copy').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  await navigator.clipboard.writeText($('server-ip').textContent);
  btn.classList.add('done');
  $('copy-label').textContent = 'Copiada';
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { btn.classList.remove('done'); $('copy-label').textContent = 'Copiar'; }, 1600);
  toast('Pégala en Minecraft: Multijugador → Añadir servidor');
});

$('btn-folder').addEventListener('click', () => state.selected && api.openInstance(state.selected.id));
$('btn-discord').addEventListener('click', () => api.openExternal(state.info.discordUrl));

// ---------- ajustes ----------
function renderRam() {
  const auto = $('ram-auto').checked;
  const ram = $('ram');
  ram.disabled = auto;
  $('ram-value').textContent = auto ? 'Automático' : `${(ram.value / 1024).toFixed(1)} GB`;
}

$('btn-settings').addEventListener('click', () => {
  const s = state.settings;
  const maxMb = Math.max(2048, Math.min(16384, Math.floor((state.info.totalMemMb - 2048) / 512) * 512));
  $('ram').max = maxMb;
  $('ram').value = s.memoryMb || Math.min(4096, maxMb);
  $('ram-auto').checked = !s.memoryMb;
  $('hide-launch').checked = s.hideOnLaunch;
  $('discord-presence').checked = s.discordPresence !== false;
  $('app-version').textContent = state.info.version;
  $('version-info').textContent = `RAM del equipo: ${(state.info.totalMemMb / 1024).toFixed(1)} GB`;
  renderUpdate();
  renderRam();
  openModal('settings');
});
$('ram').addEventListener('input', renderRam);
$('ram-auto').addEventListener('change', renderRam);
$('settings-close').addEventListener('click', async () => {
  state.settings = await api.settings.set({
    memoryMb: $('ram-auto').checked ? null : Number($('ram').value),
    hideOnLaunch: $('hide-launch').checked,
    discordPresence: $('discord-presence').checked
  });
  closeModal('settings');
});

$('error-close').addEventListener('click', () => closeModal('error-modal'));
$('error-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('error-text').textContent);
  toast('Error copiado. Pégalo en el Discord para pedir ayuda');
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') for (const m of document.querySelectorAll('.modal')) closeModal(m.id);
});

// ---------- actualizaciones del launcher ----------
let updateInfo = { state: 'idle' };
let updateToastShown = false;
let installing = false;

async function installUpdate() {
  installing = true;
  renderUpdate();
  const res = await api.update.install();
  if (!res.ok) {
    installing = false;
    renderUpdate();
    toast(res.error);
  }
}

function renderUpdate() {
  const u = updateInfo;
  const gameBusy = state.gameState !== 'idle';

  // Tarjeta en la barra lateral: solo cuando hay una versión nueva.
  const card = $('update-card');
  const visible = u.state === 'downloading' || u.state === 'ready';
  card.classList.toggle('hidden', !visible);
  card.classList.toggle('ready', u.state === 'ready');
  if (visible) {
    $('update-card-title').textContent = u.state === 'ready' ? `Versión ${u.version} lista` : `Descargando versión ${u.version}`;
    $('update-card-sub').textContent = u.state === 'ready'
      ? (gameBusy ? 'Cierra Minecraft para actualizar.' : 'Tarda unos segundos y se vuelve a abrir.')
      : `${u.percent || 0}%`;
    $('update-card-bar').style.transform = `scaleX(${(u.percent || 0) / 100})`;
    const btn = $('btn-update-card');
    btn.classList.toggle('hidden', u.state !== 'ready');
    btn.disabled = gameBusy || installing;
    btn.textContent = installing ? 'Actualizando…' : 'Actualizar ahora';
  }

  // Sección en Ajustes.
  const texts = {
    dev: 'Las actualizaciones solo funcionan en la versión instalada.',
    idle: 'Buscando actualizaciones…',
    checking: 'Buscando actualizaciones…',
    none: 'Tienes la última versión.',
    downloading: `Descargando la versión ${u.version}… ${u.percent || 0}%`,
    ready: `La versión ${u.version} está lista para instalar.`,
    error: u.error || 'No se pudo buscar actualizaciones.'
  };
  $('update-status').textContent = texts[u.state] || '';
  $('update-status').classList.toggle('error-text', u.state === 'error');
  const check = $('btn-update-check');
  check.className = u.state === 'ready' ? 'btn light small' : 'btn ghost small';
  check.textContent = u.state === 'ready' ? (installing ? 'Actualizando…' : 'Actualizar ahora')
    : u.state === 'checking' ? 'Buscando…'
    : u.state === 'downloading' ? 'Descargando…'
    : 'Buscar actualizaciones';
  check.disabled = ['dev', 'checking', 'downloading'].includes(u.state) || installing || (u.state === 'ready' && gameBusy);
}

function onUpdateState(u) {
  updateInfo = u;
  renderUpdate();
  if (u.state === 'ready' && !updateToastShown) {
    updateToastShown = true;
    toast(`Hay una versión nueva del launcher (${u.version})`, {
      label: 'Actualizar',
      timeout: 10000, // la tarjeta de la barra lateral queda fija
      run: () => { $('toast').classList.remove('show'); installUpdate(); }
    });
  }
}

api.update.onState(onUpdateState);
$('btn-update-card').addEventListener('click', installUpdate);
$('btn-update-check').addEventListener('click', async () => {
  if (updateInfo.state === 'ready') return installUpdate();
  onUpdateState({ ...updateInfo, state: 'checking' });
  onUpdateState(await api.update.check());
});

// ---------- listas desplegables (mods, shaders y texturas) ----------
const dropdowns = () => [...document.querySelectorAll('details.mods')];
for (const d of dropdowns()) {
  // Solo una abierta a la vez.
  d.addEventListener('toggle', () => { if (d.open) for (const o of dropdowns()) if (o !== d) o.open = false; });
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('details.mods')) for (const d of dropdowns()) d.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') for (const d of dropdowns()) d.open = false;
});

// ---------- inicio ----------
(async function init() {
  state.info = await api.info();
  applyAccent(state.info.accentColor);
  $('app-name').textContent = state.info.name;
  document.title = state.info.name;
  [state.account, state.settings] = await Promise.all([api.account.get(), api.settings.get()]);
  renderAccount();
  onUpdateState(await api.update.get());
  await loadPacks();
  $('loading').classList.add('done');
  setTimeout(() => $('loading').classList.add('hidden'), 320);
})();
