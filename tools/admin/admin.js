const api = window.admin;
const $ = (id) => document.getElementById(id);

const LOADER_NAMES = { vanilla: 'Vanilla', fabric: 'Fabric', forge: 'Forge' };

const state = {
  data: { packs: [] },
  savedJson: '',
  savedByKey: new Map(), // copia guardada de cada pack, para marcar cambios
  compatFor: new Map(), // versión/loader para la que se resolvieron los mods de cada pack
  sel: 0,
  git: null,
  mcVersions: [],
  saving: false
};

let nextKey = 1;
const keyOf = (pack) => {
  if (!pack._key) Object.defineProperty(pack, '_key', { value: nextKey++, enumerable: false });
  return pack._key;
};
const current = () => state.data.packs[state.sel];
const compatKey = (p) => `${p.minecraft || ''}|${p.loader?.type || 'vanilla'}`;

// ---------- utilidades ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'ic');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

const formatCount = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(n);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function applyAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  document.documentElement.style.setProperty('--accent', hex);
  document.documentElement.style.setProperty('--accent-ink', lum > 0.5 ? '#0b0d10' : '#ffffff');
}

function openModal(id) { $(id).classList.remove('hidden', 'closing'); }
function closeModal(id) {
  const m = $(id);
  if (m.classList.contains('hidden') || m.classList.contains('closing')) return;
  m.classList.add('closing');
  setTimeout(() => m.classList.add('hidden'), 150);
}

let toastTimer;
function toast(text, isError = false) {
  const t = $('toast');
  t.replaceChildren(el('span', { text }));
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), isError ? 6000 : 2800);
}

/** Modal de confirmación. Devuelve true si se pulsa el botón principal. */
function confirmBox({ title, body, ok = 'Aceptar', danger = false, cancel = 'Cancelar' }) {
  return new Promise((resolve) => {
    $('confirm-title').textContent = title;
    const b = $('confirm-body');
    b.replaceChildren(...(Array.isArray(body) ? body : [el('p', { text: body })]));
    const okBtn = $('confirm-ok');
    okBtn.textContent = ok;
    okBtn.className = danger ? 'btn danger' : 'btn light';
    $('confirm-cancel').classList.toggle('hidden', !cancel);
    $('confirm-cancel').textContent = cancel || '';
    const done = (v) => { okBtn.onclick = null; $('confirm-cancel').onclick = null; closeModal('confirm-modal'); resolve(v); };
    okBtn.onclick = () => done(true);
    $('confirm-cancel').onclick = () => done(false);
    openModal('confirm-modal');
    okBtn.focus();
  });
}

/** Asigna un valor y quita la clave si queda vacía, para no marcar cambios falsos. */
function setField(obj, key, value) {
  if (value === '' || value === null || value === undefined || value === false) delete obj[key];
  else obj[key] = value;
}

// ---------- estado de cambios ----------
function markSaved() {
  state.savedJson = JSON.stringify(state.data);
  state.savedByKey = new Map(state.data.packs.map((p) => [keyOf(p), JSON.stringify(p)]));
  for (const p of state.data.packs) if (!state.compatFor.has(keyOf(p))) state.compatFor.set(keyOf(p), compatKey(p));
  refreshDirty();
}

const isDirty = () => JSON.stringify(state.data) !== state.savedJson;

function refreshDirty() {
  const dirty = isDirty();
  api.setDirty(dirty);
  $('save-state').textContent = dirty ? 'Sin guardar' : 'Guardado';
  $('save-state').classList.toggle('pending', dirty);
  $('btn-save').disabled = !dirty || state.saving;
  for (const item of document.querySelectorAll('.pack-item')) {
    const p = state.data.packs[Number(item.dataset.index)];
    item.classList.toggle('changed', !!p && state.savedByKey.get(keyOf(p)) !== JSON.stringify(p));
  }
  renderPublishStatus();
}

function changed() {
  renderListItem(state.sel);
  renderTitle();
  refreshDirty();
}

// ---------- lista de packs ----------
const iconCache = new Map();
async function packThumb(pack, cls = 'pack-icon') {
  if (pack.icon) {
    if (!iconCache.has(pack.icon)) iconCache.set(pack.icon, api.image.preview(pack.icon).catch(() => null));
    const src = await iconCache.get(pack.icon);
    if (src) return el('img', { class: cls, src, alt: '' });
  }
  const c = window.blockScene.sceneThumb(pack.id || 'pack');
  c.className = cls;
  return c;
}

function renderList() {
  const list = $('pack-list');
  list.replaceChildren(...state.data.packs.map((_, i) => el('li', { 'data-index': String(i) })));
  state.data.packs.forEach((_, i) => renderListItem(i));
  refreshDirty();
}

function renderListItem(i) {
  const pack = state.data.packs[i];
  const li = $('pack-list').children[i];
  if (!pack || !li) return;
  const last = state.data.packs.length - 1;
  const item = el('div', {
    class: 'pack-item' + (i === state.sel ? ' active' : ''),
    tabindex: '0',
    role: 'button',
    'data-index': String(i),
    onclick: () => select(i),
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); } }
  },
    el('span', { class: 'thumb-slot' }),
    el('div', { class: 'pack-meta' },
      el('div', { class: 'pack-title', text: pack.name || pack.id || 'Sin nombre' }),
      el('div', { class: 'pack-sub', text: `${pack.minecraft || '?'} · ${LOADER_NAMES[pack.loader?.type || 'vanilla']}` })
    ),
    el('span', { class: 'changed-dot', title: 'Cambios sin guardar' }),
    el('div', { class: 'reorder' },
      el('button', { class: 'mini-btn', title: 'Subir', 'aria-label': 'Subir', disabled: i === 0, onclick: (e) => { e.stopPropagation(); move(i, -1); } }, icon('up')),
      el('button', { class: 'mini-btn', title: 'Bajar', 'aria-label': 'Bajar', disabled: i === last, onclick: (e) => { e.stopPropagation(); move(i, 1); } }, icon('down'))
    )
  );
  li.replaceChildren(item);
  packThumb(pack).then((t) => item.querySelector('.thumb-slot')?.replaceWith(t));
  item.classList.toggle('changed', state.savedByKey.get(keyOf(pack)) !== JSON.stringify(pack));
}

function move(i, delta) {
  const packs = state.data.packs;
  const j = i + delta;
  if (j < 0 || j >= packs.length) return;
  [packs[i], packs[j]] = [packs[j], packs[i]];
  if (state.sel === i) state.sel = j; else if (state.sel === j) state.sel = i;
  renderList();
}

function select(i) {
  state.sel = Math.max(0, Math.min(i, state.data.packs.length - 1));
  for (const item of document.querySelectorAll('.pack-item')) item.classList.toggle('active', Number(item.dataset.index) === state.sel);
  renderEditor();
  $('form').scrollTop = 0;
}

function uniqueId(base) {
  const ids = new Set(state.data.packs.map((p) => (p.id || '').toLowerCase()));
  let id = base, n = 2;
  while (ids.has(id.toLowerCase())) id = `${base}-${n++}`;
  return id;
}

function addPack(pack) {
  state.data.packs.push(pack);
  state.compatFor.set(keyOf(pack), compatKey(pack));
  renderList();
  select(state.data.packs.length - 1);
  $('f-name').focus();
  $('f-name').select();
}

// ---------- editor ----------
function renderTitle() {
  const p = current();
  $('ed-title').textContent = p?.name || p?.id || 'Sin nombre';
  $('ed-sub').textContent = p ? `${p.id || 'sin-id'} · ${p.minecraft || '?'} · ${LOADER_NAMES[p.loader?.type || 'vanilla']}` : '';
}

function setSegmented(id, value) {
  for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.value === value));
}

function renderEditor() {
  const p = current();
  $('app').classList.toggle('empty-state', !p);
  if (!p) return;
  renderTitle();
  $('f-name').value = p.name || '';
  $('f-id').value = p.id || '';
  $('f-description').value = p.description || '';
  setSegmented('f-status', p.status || '');
  $('f-version').value = p.version || '';
  $('f-minecraft').value = p.minecraft || '';
  setSegmented('f-loader', p.loader?.type || 'vanilla');
  $('f-loader-version').value = p.loader?.version || '';
  $('f-memory').value = String(p.memory?.recommended || '');
  if ($('f-memory').value !== String(p.memory?.recommended || '')) {
    $('f-memory').append(el('option', { value: String(p.memory.recommended), text: `${p.memory.recommended} MB` }));
    $('f-memory').value = String(p.memory.recommended);
  }
  $('f-address').value = p.server?.address || '';
  $('f-discord').value = p.discordAppId || '';
  $('f-discord-text').value = p.discordText || '';
  renderDiscordHint();
  $('f-allow-user-mods').checked = !!p.allowUserMods;
  $('mod-search').value = '';
  $('search-results').classList.add('hidden');
  renderIdHint();
  renderLoaderVersion();
  renderImages();
  renderMods();
  $('extra-search').value = '';
  $('extra-results').classList.add('hidden');
  renderExtras();
  renderChangelog();
}

function renderIdHint() {
  const p = current();
  const saved = state.savedByKey.get(keyOf(p));
  const savedId = saved ? JSON.parse(saved).id : null;
  const hint = $('f-id-hint');
  if (savedId && p.id !== savedId) {
    hint.textContent = `Antes era "${savedId}". Al cambiarlo, los jugadores empiezan con una carpeta nueva (sin sus mundos ni configs).`;
    hint.classList.add('warn');
  } else {
    hint.textContent = 'Letras, números y guiones. Es el nombre de la carpeta del pack en cada PC.';
    hint.classList.remove('warn');
  }
}

function bindInputs() {
  const text = (id, apply) => $(id).addEventListener('input', (e) => { apply(current(), e.target.value); changed(); });
  text('f-name', (p, v) => { setField(p, 'name', v); if (!p.logo) renderLogoPreview(); });
  text('f-id', (p, v) => { setField(p, 'id', v.trim()); renderIdHint(); });
  text('f-description', (p, v) => setField(p, 'description', v));
  text('f-version', (p, v) => setField(p, 'version', v));
  text('f-minecraft', (p, v) => { setField(p, 'minecraft', v.trim()); onGameChanged(); });
  text('f-loader-version', (p, v) => {
    p.loader = p.loader || { type: 'vanilla' };
    setField(p.loader, 'version', v.trim());
  });
  text('f-discord', (p, v) => setField(p, 'discordAppId', v.replace(/\s/g, '')));
  text('f-discord-text', (p, v) => setField(p, 'discordText', v));
  text('f-address', (p, v) => {
    if (v.trim()) p.server = { ...(p.server || {}), address: v };
    else delete p.server;
  });
  $('f-memory').addEventListener('change', (e) => {
    const p = current();
    if (e.target.value) p.memory = { recommended: Number(e.target.value) }; else delete p.memory;
    changed();
  });
  $('f-allow-user-mods').addEventListener('change', (e) => { setField(current(), 'allowUserMods', e.target.checked); changed(); });

  $('f-status').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    setField(current(), 'status', b.dataset.value);
    setSegmented('f-status', b.dataset.value);
    changed();
  });

  $('f-loader').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const p = current();
    const type = b.dataset.value;
    const prev = p.loader?.type || 'vanilla';
    if (type === prev) return;
    if (type === 'vanilla' && p.mods?.length) {
      const ok = await confirmBox({
        title: 'Cambiar a Vanilla',
        body: `Vanilla no lleva mods: se quitarán los ${plural(p.mods.length, 'mod', 'mods')} de este pack.`,
        ok: 'Quitar mods', danger: true
      });
      if (!ok) return;
      p.mods = [];
    }
    // La versión del loader de Fabric no sirve para Forge y viceversa.
    p.loader = { type };
    setSegmented('f-loader', type);
    $('f-loader-version').value = '';
    onGameChanged();
    changed();
  });
}

/** Explica cómo se verá en Discord, con los datos actuales del pack. */
function renderDiscordHint() {
  const p = current();
  const n = (p.mods || []).length;
  const fallback = n ? `${n} ${n === 1 ? 'mod' : 'mods'}` : 'nada';
  $('f-discord-text').placeholder = n ? fallback : 'Ej.: Temporada 2 · Evento de Navidad';
  $('f-discord-text-hint').textContent =
    `Se ve debajo de «Minecraft ${p.minecraft || '?'} · ${LOADER_NAMES[p.loader?.type || 'vanilla']}». Si lo dejas vacío, se muestra ${fallback === 'nada' ? 'solo esa línea' : `«${fallback}»`}.`;
}

const onGameChanged = () => {
  renderTitle();
  renderDiscordHint();
  renderLoaderVersion();
  renderMods();
};

const fetchLoaderVersions = debounce(async (type, mc) => {
  try {
    const { versions, recommended } = await api.versions.loader(type, mc);
    const p = current();
    if ((p.loader?.type || 'vanilla') !== type || p.minecraft !== mc) return;
    $('loader-versions').replaceChildren(...versions.map((v) => el('option', { value: v })));
    const rec = $('btn-loader-rec');
    rec.classList.toggle('hidden', !recommended || p.loader?.version === recommended);
    rec.textContent = `Usar la ${type === 'forge' ? 'recomendada' : 'última estable'} (${recommended})`;
    rec.dataset.value = recommended || '';
    if (type === 'forge' && !versions.length) $('loader-version-hint').textContent = `Forge no tiene versión recomendada para ${mc}.`;
  } catch { /* sin internet: el campo sigue siendo editable */ }
}, 400);

function renderLoaderVersion() {
  const p = current();
  const type = p.loader?.type || 'vanilla';
  $('loader-version-wrap').classList.toggle('invisible', type === 'vanilla');
  $('btn-loader-rec').classList.add('hidden');
  $('loader-versions').replaceChildren();
  if (type === 'vanilla') return;
  $('loader-version-label').textContent = `Versión de ${LOADER_NAMES[type]}`;
  $('f-loader-version').placeholder = type === 'forge' ? '47.3.0' : 'Última estable';
  $('loader-version-hint').textContent = type === 'forge'
    ? 'Obligatoria para Forge.'
    : 'Si la dejas vacía, cada jugador recibe la última estable al jugar. Fijarla evita sorpresas.';
  if (p.minecraft) fetchLoaderVersions(type, p.minecraft);
}

// ---------- imágenes ----------
async function renderImages() {
  const p = current();
  const key = keyOf(p);
  const iconBox = $('icon-preview');
  const bgBox = $('bg-preview');
  $('btn-icon-clear').classList.toggle('hidden', !p.icon);
  $('btn-bg-clear').classList.toggle('hidden', !p.background);
  $('btn-logo-clear').classList.toggle('hidden', !p.logo);

  iconBox.replaceChildren(await packThumb(p, 'icon-img'));

  let bg = null;
  if (p.background) {
    const src = await api.image.preview(p.background).catch(() => null);
    if (src) bg = el('img', { src, alt: '' });
  }
  if (!bg) bg = window.blockScene.sceneCanvas(p.id || 'pack');
  if (keyOf(current()) !== key) return;
  bgBox.replaceChildren(bg);
  renderLogoPreview();
}

/** Vista previa del logo sobre el fondo del pack, como se verá en el launcher. */
async function renderLogoPreview() {
  const p = current();
  const key = keyOf(p);
  const box = $('logo-preview');
  const bgSrc = $('bg-preview').firstElementChild;
  const backdrop = bgSrc?.tagName === 'CANVAS'
    ? window.blockScene.sceneCanvas(p.id || 'pack')
    : el('img', { src: bgSrc?.src || '', alt: '' });
  backdrop.classList.add('logo-backdrop');
  let front;
  if (p.logo) {
    if (!iconCache.has(p.logo)) iconCache.set(p.logo, api.image.preview(p.logo).catch(() => null));
    const src = await iconCache.get(p.logo);
    if (src) front = el('img', { class: 'logo-img', src, alt: p.name || '' });
  }
  if (!front) front = el('span', { class: 'logo-text', text: p.name || p.id || 'Nombre del pack' });
  if (keyOf(current()) !== key) return;
  box.replaceChildren(backdrop, el('div', { class: 'logo-shade' }), front);
}

async function pickImage(kind) {
  const p = current();
  try {
    const res = await api.image.pick(p.id, kind);
    if (!res) return;
    iconCache.set(res.url, Promise.resolve(res.preview));
    p[kind] = res.url;
    changed();
    renderImages();
    toast(`${{ icon: 'Ícono', logo: 'Logo', background: 'Fondo' }[kind]} listo. Se sube al publicar.`);
  } catch (e) {
    toast(e.message, true);
  }
}

// ---------- mods ----------
function renderMods() {
  const p = current();
  const vanilla = (p.loader?.type || 'vanilla') === 'vanilla';
  const mods = p.mods || [];
  $('vanilla-note').classList.toggle('hidden', !vanilla);
  $('mods-body').classList.toggle('hidden', vanilla);
  $('btn-mod-url').disabled = vanilla;
  $('btn-mods-update').disabled = vanilla || !mods.some((m) => m.modrinth);
  $('mod-count').textContent = vanilla ? '' : String(mods.length);
  renderDiscordHint();

  const warn = $('compat-warn');
  const was = state.compatFor.get(keyOf(p));
  const incompatible = !vanilla && mods.length && was && was !== compatKey(p);
  warn.classList.toggle('hidden', !incompatible);
  if (incompatible) {
    const [mc, loader] = was.split('|');
    warn.replaceChildren(
      el('span', { text: `Los mods son para ${LOADER_NAMES[loader] || loader} ${mc}. Pulsa Actualizar todos para buscar sus versiones para ${LOADER_NAMES[p.loader.type]} ${p.minecraft}.` }),
      el('button', { class: 'btn ghost small', text: 'Actualizar todos', onclick: updateAllMods })
    );
  }

  renderExtras();

  const list = $('mod-list');
  if (!mods.length) {
    list.replaceChildren(el('li', { class: 'empty-row', text: 'Todavía no hay mods. Búscalos arriba.' }));
    return;
  }
  list.replaceChildren(...mods.map((m) => el('li', {},
    el('div', { class: 'mod-main' },
      el('span', { class: 'mod-name', text: m.name || m.file }),
      el('span', { class: 'mod-src', text: m.modrinth ? 'Modrinth' : 'URL' })
    ),
    el('span', { class: 'mod-ver', text: m.version || m.file || '', title: m.file || '' }),
    m.modrinth ? el('button', {
      class: 'mini-btn', title: 'Ver en Modrinth', 'aria-label': `Ver ${m.name} en Modrinth`,
      onclick: () => api.openExternal(`https://modrinth.com/mod/${encodeURIComponent(m.modrinth)}`)
    }, icon('link')) : el('span', { class: 'mini-spacer' }),
    el('button', {
      class: 'mini-btn', title: 'Quitar', 'aria-label': `Quitar ${m.name}`,
      onclick: () => { p.mods = p.mods.filter((x) => x !== m); renderMods(); refreshResultsState(); changed(); }
    }, icon('x'))
  )));
}

// ---------- shaders y texturas ----------
const EXTRA_DIRS = { shader: 'shaderpacks/', resourcepack: 'resourcepacks/' };
const EXTRA_TEXT = {
  shader: { nombre: 'shaders', vacio: 'Todavía no hay shaders.', hint: 'Se copian a la carpeta shaderpacks una sola vez. Los jugadores los activan en Ajustes de vídeo → Shader Packs (necesitan Iris en Fabric).' },
  resourcepack: { nombre: 'texturas', vacio: 'Todavía no hay paquetes de texturas.', hint: 'Se copian a la carpeta resourcepacks una sola vez. Los jugadores los activan en Opciones → Paquetes de recursos.' }
};
let extraKindNow = 'shader';

const extraFiles = (p, kind) => (p.files || []).filter((f) => typeof f.path === 'string' && f.path.startsWith(EXTRA_DIRS[kind]));
const allExtraFiles = (p) => [...extraFiles(p, 'shader'), ...extraFiles(p, 'resourcepack')];

function renderExtras() {
  const p = current();
  const kind = extraKindNow;
  const items = extraFiles(p, kind);
  setSegmented('extra-kind', kind);
  $('extra-count').textContent = String(allExtraFiles(p).length || '');
  $('extra-hint').textContent = EXTRA_TEXT[kind].hint;
  $('extra-search').placeholder = kind === 'shader' ? 'Busca shaders en Modrinth: complementary, bsl, photon…' : 'Busca texturas en Modrinth: faithful, bare bones, fresh animations…';

  // Los shaders necesitan Iris (Fabric). Se avisa si el pack tiene shaders y no lo lleva.
  const warn = $('extra-warn');
  const needsIris = p.loader?.type === 'fabric' && extraFiles(p, 'shader').length && !(p.mods || []).some((m) => m.modrinth === 'iris');
  warn.classList.toggle('hidden', !needsIris);
  if (needsIris) {
    warn.replaceChildren(
      el('span', { text: 'Este pack tiene shaders pero no lleva Iris, que es el mod que los carga.' }),
      el('button', { class: 'btn ghost small', text: 'Agregar Iris', onclick: addIris })
    );
  }

  const list = $('extra-list');
  if (!items.length) {
    list.replaceChildren(el('li', { class: 'empty-row', text: EXTRA_TEXT[kind].vacio + ' Búscalos arriba.' }));
    return;
  }
  list.replaceChildren(...items.map((f) => el('li', {},
    el('div', { class: 'mod-main' },
      el('span', { class: 'mod-name', text: f.name || f.path.slice(EXTRA_DIRS[kind].length) }),
      el('span', { class: 'mod-src', text: f.modrinth ? 'Modrinth' : 'Manual' })
    ),
    el('span', { class: 'mod-ver', text: f.version || f.path.slice(EXTRA_DIRS[kind].length), title: f.path }),
    f.modrinth ? el('button', {
      class: 'mini-btn', title: 'Ver en Modrinth', 'aria-label': `Ver ${f.name} en Modrinth`,
      onclick: () => api.openExternal(`https://modrinth.com/${kind}/${encodeURIComponent(f.modrinth)}`)
    }, icon('link')) : el('span', { class: 'mini-spacer' }),
    el('button', {
      class: 'mini-btn', title: 'Quitar', 'aria-label': `Quitar ${f.name || f.path}`,
      onclick: () => { p.files = p.files.filter((x) => x !== f); renderExtras(); refreshExtraResults(); changed(); }
    }, icon('x'))
  )));
}

async function addIris() {
  const p = current();
  try {
    const results = await api.mods.resolve(['iris'], packQuery(p));
    for (const { entry } of results) upsertMod(p, entry);
    toast('Agregado Iris Shaders');
    renderMods(); renderExtras(); changed();
  } catch (e) { toast(e.message, true); }
}

let extraSeq = 0;
const runExtraSearch = debounce(async () => {
  const p = current();
  const kind = extraKindNow;
  const q = $('extra-search').value.trim();
  const box = $('extra-results');
  const seq = ++extraSeq;
  if (!q) { box.classList.add('hidden'); return; }
  if (!p.minecraft) { box.replaceChildren(el('p', { class: 'empty', text: 'Pon la versión de Minecraft antes de buscar.' })); box.classList.remove('hidden'); return; }
  box.classList.remove('hidden');
  box.replaceChildren(el('p', { class: 'empty', text: 'Buscando…' }));
  try {
    const hits = await api.extras.search(q, { minecraft: p.minecraft }, kind);
    if (seq !== extraSeq) return;
    if (!hits.length) { box.replaceChildren(el('p', { class: 'empty', text: `Nada para "${q}" en Minecraft ${p.minecraft}.` })); return; }
    box.replaceChildren(...hits.map((h) => extraRow(h)));
    refreshExtraResults();
  } catch (e) {
    if (seq === extraSeq) box.replaceChildren(el('p', { class: 'error-text', text: `No se pudo buscar: ${e.message}` }));
  }
}, 350);

function extraRow(h) {
  const btn = el('button', { class: 'btn ghost small add-extra', 'data-slug': h.slug }, icon('plus'), el('span', { text: 'Agregar' }));
  btn.addEventListener('click', () => addExtra(h, btn));
  return el('div', { class: 'result' },
    h.icon ? el('img', { class: 'result-icon', src: h.icon, alt: '' }) : el('div', { class: 'result-icon' }),
    el('div', { class: 'result-meta' },
      el('div', { class: 'result-title' },
        el('span', { text: h.title }),
        el('span', { class: 'result-by', text: `de ${h.author} · ${formatCount(h.downloads)} descargas` })
      ),
      el('div', { class: 'result-desc', text: h.description })
    ),
    btn
  );
}

function refreshExtraResults() {
  const have = new Set(extraFiles(current(), extraKindNow).map((f) => f.modrinth));
  for (const btn of document.querySelectorAll('.add-extra')) {
    if (btn.classList.contains('working')) continue;
    const added = have.has(btn.dataset.slug);
    btn.disabled = added;
    btn.replaceChildren(icon(added ? 'check' : 'plus'), el('span', { text: added ? 'Agregado' : 'Agregar' }));
  }
}

async function addExtra(hit, btn) {
  const p = current();
  const kind = extraKindNow;
  btn.disabled = true;
  btn.classList.add('working');
  btn.replaceChildren(el('span', { text: 'Agregando…' }));
  try {
    const entry = await api.extras.resolve(hit.slug, { minecraft: p.minecraft }, kind);
    p.files = p.files || [];
    const i = p.files.findIndex((f) => f.path === entry.path || (f.modrinth === entry.modrinth && f.kind === entry.kind));
    if (i >= 0) p.files[i] = entry; else p.files.push(entry);
    toast(`Agregado ${hit.title}`);
    renderExtras();
    changed();
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.classList.remove('working');
    refreshExtraResults();
  }
}

function upsertMod(pack, entry) {
  pack.mods = pack.mods || [];
  const i = pack.mods.findIndex((m) => (entry.modrinth && m.modrinth === entry.modrinth) || m.file === entry.file);
  if (i >= 0) pack.mods[i] = entry; else pack.mods.push(entry);
  pack.mods.sort((a, b) => a.name.localeCompare(b.name));
}

const packQuery = (p) => ({ id: p.id, minecraft: p.minecraft, loader: { type: p.loader?.type || 'vanilla' }, mods: p.mods || [] });

let searchSeq = 0;
const runSearch = debounce(async () => {
  const p = current();
  const q = $('mod-search').value.trim();
  const box = $('search-results');
  const seq = ++searchSeq;
  if (!q) { box.classList.add('hidden'); return; }
  if (!p.minecraft) { box.replaceChildren(el('p', { class: 'empty', text: 'Pon la versión de Minecraft antes de buscar mods.' })); box.classList.remove('hidden'); return; }
  box.classList.remove('hidden');
  box.replaceChildren(el('p', { class: 'empty', text: 'Buscando…' }));
  try {
    const hits = await api.mods.search(q, packQuery(p));
    if (seq !== searchSeq) return;
    if (!hits.length) {
      box.replaceChildren(el('p', { class: 'empty', text: `Nada para "${q}" en ${LOADER_NAMES[p.loader.type]} ${p.minecraft}.` }));
      return;
    }
    box.replaceChildren(...hits.map((h) => resultRow(h)));
    refreshResultsState();
  } catch (e) {
    if (seq === searchSeq) box.replaceChildren(el('p', { class: 'error-text', text: `No se pudo buscar: ${e.message}` }));
  }
}, 350);

function resultRow(h) {
  const btn = el('button', { class: 'btn ghost small add-btn', 'data-slug': h.slug }, icon('plus'), el('span', { text: 'Agregar' }));
  btn.addEventListener('click', () => addFromModrinth(h, btn));
  return el('div', { class: 'result' },
    h.icon ? el('img', { class: 'result-icon', src: h.icon, alt: '' }) : el('div', { class: 'result-icon' }),
    el('div', { class: 'result-meta' },
      el('div', { class: 'result-title' },
        el('span', { text: h.title }),
        el('span', { class: 'result-by', text: `de ${h.author} · ${formatCount(h.downloads)} descargas` })
      ),
      el('div', { class: 'result-desc', text: h.description })
    ),
    btn
  );
}

function refreshResultsState() {
  const have = new Set((current().mods || []).map((m) => m.modrinth));
  for (const btn of document.querySelectorAll('.add-btn')) {
    if (btn.classList.contains('working')) continue;
    const added = have.has(btn.dataset.slug);
    btn.disabled = added;
    btn.replaceChildren(icon(added ? 'check' : 'plus'), el('span', { text: added ? 'Agregado' : 'Agregar' }));
  }
}

async function addFromModrinth(hit, btn) {
  const p = current();
  btn.disabled = true;
  btn.classList.add('working');
  btn.replaceChildren(el('span', { text: 'Agregando…' }));
  try {
    const results = await api.mods.resolve([hit.slug], packQuery(p));
    for (const { entry } of results) upsertMod(p, entry);
    const deps = results.filter((r) => r.dependency).map((r) => r.entry.name);
    toast(deps.length ? `Agregado ${hit.title} y su dependencia ${deps.join(', ')}` : `Agregado ${hit.title}`);
    renderMods();
    changed();
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.classList.remove('working');
    refreshResultsState();
  }
}

async function updateAllMods() {
  const p = current();
  const btn = $('btn-mods-update');
  btn.disabled = true;
  btn.replaceChildren(icon('refresh'), el('span', { text: 'Buscando versiones…' }));
  try {
    const { mods, changes, failed } = await api.mods.update(packQuery(p));
    p.mods = mods;
    if (!failed.length) state.compatFor.set(keyOf(p), compatKey(p));
    renderMods();
    changed();
    const body = [];
    if (changes.length) {
      body.push(el('p', { text: `${plural(changes.length, 'mod actualizado', 'mods actualizados')}:` }));
      body.push(el('ul', { class: 'plain-list' }, ...changes.map((c) => el('li', {},
        el('span', { text: c.name }), el('span', { class: 'mono dim', text: `${c.from || '?'} → ${c.to}` })))));
    } else if (!failed.length) {
      body.push(el('p', { text: 'Todos los mods ya están en su última versión.' }));
    }
    if (failed.length) {
      body.push(el('p', { class: 'warn-text', text: `${plural(failed.length, 'mod no tiene', 'mods no tienen')} versión para ${LOADER_NAMES[p.loader.type]} ${p.minecraft}. Quítalos o busca un reemplazo:` }));
      body.push(el('ul', { class: 'plain-list' }, ...failed.map((f) => el('li', { text: f.name }))));
    }
    await confirmBox({ title: 'Actualizar mods', body, ok: 'Listo', cancel: null });
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.replaceChildren(icon('refresh'), el('span', { text: 'Actualizar todos' }));
    renderMods();
  }
}

async function addFromUrl() {
  const url = $('url-input').value.trim();
  const name = $('url-name').value.trim();
  const btn = $('btn-url-confirm');
  $('url-error').textContent = '';
  btn.disabled = true;
  btn.textContent = 'Descargando…';
  try {
    const entry = await api.mods.fromUrl(url, name);
    upsertMod(current(), entry);
    renderMods();
    changed();
    closeModal('url-modal');
    toast(`Agregado ${entry.name}`);
  } catch (e) {
    $('url-error').textContent = e.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Agregar';
  }
}

// ---------- novedades ----------
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function renderChangelog() {
  const p = current();
  const list = $('changelog-list');
  const entries = p.changelog || [];
  if (!entries.length) {
    list.replaceChildren(el('p', { class: 'empty', text: 'Sin novedades. Lo que agregues aquí aparece en el launcher bajo "Novedades".' }));
    return;
  }
  list.replaceChildren(...entries.map((entry, i) => {
    const update = () => { changed(); };
    const title = el('input', { type: 'text', value: entry.title || '', placeholder: 'Título (ej. Abre la Temporada 2)' });
    title.addEventListener('input', () => { setField(entry, 'title', title.value); update(); });
    const date = el('input', { type: 'date', value: entry.date || '' });
    date.addEventListener('input', () => { setField(entry, 'date', date.value); update(); });
    const notes = el('textarea', { rows: '3', placeholder: 'Una novedad por línea' });
    notes.value = (entry.notes || []).join('\n');
    notes.addEventListener('input', () => {
      const lines = notes.value.split('\n');
      if (lines.some((l) => l.trim())) entry.notes = lines; else delete entry.notes;
      update();
    });
    return el('div', { class: 'cl-entry' },
      el('div', { class: 'cl-row' },
        title, date,
        el('button', {
          class: 'mini-btn', title: 'Quitar', 'aria-label': 'Quitar novedad',
          onclick: () => { p.changelog.splice(i, 1); if (!p.changelog.length) delete p.changelog; renderChangelog(); changed(); }
        }, icon('x'))
      ),
      notes
    );
  }));
}

// ---------- guardar y publicar ----------
async function save({ quiet = false } = {}) {
  if (state.saving) return false;
  state.saving = true;
  $('btn-save').disabled = true;
  try {
    // Al guardar se limpian las notas vacías.
    const res = await api.save(JSON.parse(JSON.stringify(state.data)));
    if (!res.ok) { showErrors(res.errors); return false; }
    showErrors([]);
    const sel = state.sel;
    const oldKeys = state.data.packs.map(keyOf);
    state.data = res.data;
    state.data.packs.forEach((p, i) => Object.defineProperty(p, '_key', { value: oldKeys[i], enumerable: false }));
    markSaved();
    renderList();
    select(sel);
    await refreshGit();
    if (!quiet) toast('Guardado. Pulsa Publicar para que lo vean los jugadores.');
    return true;
  } catch (e) {
    toast(e.message, true);
    return false;
  } finally {
    state.saving = false;
    refreshDirty();
  }
}

function showErrors(errors) {
  const box = $('errors');
  box.classList.toggle('hidden', !errors.length);
  if (!errors.length) return;
  box.replaceChildren(
    el('div', { class: 'errors-title', text: `No se guardó: ${plural(errors.length, 'problema', 'problemas')} por resolver` }),
    el('ul', {}, ...errors.map((err) => el('li', {},
      el('button', { class: 'link-btn', text: err.message, onclick: () => { select(err.pack); focusField(err.field); } })
    )))
  );
}

function focusField(field) {
  const map = { discordAppId: 'f-discord', discordText: 'f-discord-text', id: 'f-id', name: 'f-name', minecraft: 'f-minecraft', loaderVersion: 'f-loader-version', memory: 'f-memory', mods: 'mod-search' };
  const node = $(map[field]);
  if (node) { node.scrollIntoView({ block: 'center' }); node.focus(); }
}

async function refreshGit() {
  try { state.git = await api.git.status(); } catch (e) { state.git = { ok: false, error: e.message }; }
  renderPublishStatus();
}

function renderPublishStatus() {
  const g = state.git;
  const dot = $('publish-dot');
  const text = $('publish-text');
  const btn = $('btn-publish');
  const banner = $('sync-banner');
  banner.classList.add('hidden');
  if (!g) return;
  if (!g.ok) {
    dot.className = 'publish-dot error';
    text.textContent = g.error;
    btn.disabled = true;
    return;
  }
  const pending = g.files.length + (isDirty() ? 1 : 0);
  if (isDirty()) { dot.className = 'publish-dot pending'; text.textContent = 'Cambios sin guardar'; }
  else if (g.files.length) { dot.className = 'publish-dot pending'; text.textContent = `${plural(g.files.length, 'archivo', 'archivos')} sin publicar`; }
  else if (g.ahead) { dot.className = 'publish-dot pending'; text.textContent = 'Guardado en tu PC, falta subirlo'; }
  else { dot.className = 'publish-dot'; text.textContent = 'Todo publicado'; }
  btn.disabled = !pending && !g.ahead;

  if (g.behind) {
    banner.classList.remove('hidden');
    $('sync-text').textContent = `Hay ${plural(g.behind, 'cambio nuevo', 'cambios nuevos')} en GitHub.`;
  } else if (g.fetchError) {
    banner.classList.remove('hidden');
    $('sync-text').textContent = 'No se pudo revisar GitHub.';
    $('btn-pull').classList.add('hidden');
    return;
  }
  $('btn-pull').classList.remove('hidden');
}

async function startPublish() {
  if (isDirty() && !(await save({ quiet: true }))) return;
  await refreshGit();
  const g = state.git;
  if (!g?.ok) return;
  if (!g.files.length && !g.ahead) { toast('No hay cambios para publicar.'); return; }
  const names = { M: 'modificado', A: 'nuevo', '??': 'nuevo', D: 'borrado', R: 'renombrado' };
  $('publish-files').replaceChildren(...(g.files.length ? g.files.map((f) => el('li', {},
    el('span', { class: 'mono', text: f.path }),
    el('span', { class: 'dim', text: names[f.code] || f.code })
  )) : [el('li', {}, el('span', { text: 'Cambios ya guardados en tu PC, falta subirlos.' }))]));
  $('publish-message').value = defaultMessage();
  $('publish-message').disabled = !g.files.length;
  $('publish-error').textContent = '';
  openModal('publish-modal');
  $('publish-message').focus();
  $('publish-message').select();
}

function defaultMessage() {
  return 'Actualiza la lista de packs';
}

async function confirmPublish() {
  const btn = $('btn-publish-confirm');
  const message = $('publish-message').value.trim() || defaultMessage();
  btn.disabled = true;
  btn.textContent = 'Publicando…';
  $('publish-error').textContent = '';
  try {
    state.git = await api.git.publish(message);
    closeModal('publish-modal');
    renderPublishStatus();
    toast('Publicado. Los jugadores lo verán al abrir el launcher.');
  } catch (e) {
    $('publish-error').textContent = e.message;
    await refreshGit();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Publicar';
  }
}

async function pull() {
  if (isDirty()) { toast('Guarda o descarta tus cambios antes de traer los de GitHub.', true); return; }
  const btn = $('btn-pull');
  btn.disabled = true;
  try {
    const res = await api.git.pull();
    const selId = current()?.id;
    state.data = res.data;
    state.compatFor.clear();
    markSaved();
    state.git = res.git;
    renderList();
    select(Math.max(0, state.data.packs.findIndex((p) => p.id === selId)));
    toast('Listo, tienes los últimos cambios.');
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.disabled = false;
  }
}

// ---------- arranque ----------
function bindActions() {
  $('btn-new-empty').addEventListener('click', () => $('btn-new').click());
  $('btn-new').addEventListener('click', () => addPack({
    id: uniqueId('nuevo-pack'),
    name: 'Nuevo pack',
    status: 'new',
    version: '1.0.0',
    minecraft: state.mcVersions[0] || '1.21.4',
    loader: { type: 'fabric' },
    mods: []
  }));
  $('btn-duplicate').addEventListener('click', () => {
    const p = JSON.parse(JSON.stringify(current()));
    p.id = uniqueId(`${p.id || 'pack'}-copia`);
    p.name = `${p.name || p.id} (copia)`;
    addPack(p);
  });
  $('btn-delete').addEventListener('click', async () => {
    const p = current();
    const ok = await confirmBox({
      title: `Eliminar ${p.name || p.id}`,
      body: 'Desaparece del launcher cuando publiques. Las carpetas que ya tienen los jugadores no se borran.',
      ok: 'Eliminar', danger: true
    });
    if (!ok) return;
    state.data.packs.splice(state.sel, 1);
    renderList();
    select(Math.min(state.sel, state.data.packs.length - 1));
  });
  $('btn-save').addEventListener('click', () => save());
  $('btn-publish').addEventListener('click', startPublish);
  $('btn-publish-confirm').addEventListener('click', confirmPublish);
  $('publish-message').addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmPublish(); });
  $('btn-pull').addEventListener('click', pull);

  $('btn-loader-rec').addEventListener('click', (e) => {
    e.preventDefault();
    const v = e.currentTarget.dataset.value;
    current().loader.version = v;
    $('f-loader-version').value = v;
    e.currentTarget.classList.add('hidden');
    changed();
  });

  $('btn-discord-dev').addEventListener('click', () => api.openExternal('https://discord.com/developers/applications'));
  $('btn-icon').addEventListener('click', () => pickImage('icon'));
  $('btn-bg').addEventListener('click', () => pickImage('background'));
  $('btn-icon-clear').addEventListener('click', () => { delete current().icon; changed(); renderImages(); });
  $('btn-bg-clear').addEventListener('click', () => { delete current().background; changed(); renderImages(); });
  $('btn-logo').addEventListener('click', () => pickImage('logo'));
  $('btn-logo-clear').addEventListener('click', () => { delete current().logo; changed(); renderImages(); });

  $('extra-search').addEventListener('input', runExtraSearch);
  $('extra-search').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; runExtraSearch(); } });
  $('extra-kind').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    extraKindNow = b.dataset.value;
    $('extra-search').value = '';
    $('extra-results').classList.add('hidden');
    renderExtras();
  });
  $('mod-search').addEventListener('input', runSearch);
  $('mod-search').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; runSearch(); } });
  $('btn-mods-update').addEventListener('click', updateAllMods);
  $('btn-mod-url').addEventListener('click', () => {
    $('url-input').value = '';
    $('url-name').value = '';
    $('url-error').textContent = '';
    openModal('url-modal');
    $('url-input').focus();
  });
  $('btn-url-confirm').addEventListener('click', addFromUrl);
  $('url-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFromUrl(); });

  $('btn-changelog-add').addEventListener('click', () => {
    const p = current();
    p.changelog = [{ title: '', date: today() }, ...(p.changelog || [])];
    renderChangelog();
    changed();
    $('changelog-list').querySelector('input')?.focus();
  });

  for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => closeModal(b.dataset.close));
  for (const m of document.querySelectorAll('.modal')) {
    m.addEventListener('mousedown', (e) => { if (e.target === m && m.id !== 'confirm-modal') closeModal(m.id); });
  }
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (isDirty()) save(); }
    if (e.key === 'Escape') {
      const open = document.querySelector('.modal:not(.hidden):not(.closing)');
      if (open && open.id === 'confirm-modal') $('confirm-cancel').click();
      else if (open) closeModal(open.id);
    }
  });
}

async function init() {
  bindInputs();
  bindActions();
  try {
    const { data, config, git } = await api.load();
    applyAccent(config.accentColor);
    state.data = data;
    state.git = git;
    markSaved();
    renderList();
    select(0);
    $('app').classList.remove('hidden');
    $('loading').classList.add('done');
  } catch (e) {
    $('loading-error').textContent = `No se pudo abrir packs/packs.json: ${e.message}`;
    return;
  }
  try {
    state.mcVersions = await api.versions.minecraft();
    $('mc-versions').replaceChildren(...state.mcVersions.map((v) => el('option', { value: v })));
  } catch { /* sin internet: se escribe a mano */ }
}

init();
