// Ventana de skin: vista previa 3D (skinview3d), modelo, galería local y capas (solo cuentas premium).
// Los cambios (skin, modelo y capa) se ven al instante en el modelo y se guardan juntos con
// "Guardar en mi cuenta".
const skinUi = {
  profile: null,        // última respuesta de Mojang: { skin, variant, capes }
  current: null,        // skin activa en la cuenta (data URL)
  currentVariant: 'classic',
  draft: null,          // skin elegida y todavía no guardada
  draftName: '',
  variant: 'classic',
  capes: [],
  capeDraft: undefined, // undefined = sin cambios; null = sin capa; id = capa elegida
  library: [],
  busy: false,
  loading: false
};

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let viewer = null;
let shownSkinKey = '';
let shownCapeKey = '';

// ---------- visor 3D ----------
function ensureViewer() {
  if (viewer) return viewer;
  const canvas = $('skin-3d');
  viewer = new skinview3d.SkinViewer({
    canvas,
    width: canvas.clientWidth || 320,
    height: canvas.clientHeight || 320,
    pixelRatio: 'match-device',
    zoom: 0.72,
    fov: 45
  });
  viewer.controls.enablePan = false;
  viewer.controls.enableZoom = true;
  viewer.controls.minDistance = 30;
  viewer.controls.maxDistance = 90;
  viewer.globalLight.intensity = 3;
  viewer.cameraLight.intensity = 0.6;
  viewer.playerObject.rotation.y = -0.45;
  if (!reduceMotion.matches) viewer.animation = new skinview3d.IdleAnimation();
  // El modal puede cambiar de tamaño (y Electron con la ventana); se ajusta el lienzo.
  new ResizeObserver(() => {
    if (canvas.clientWidth && canvas.clientHeight) viewer.setSize(canvas.clientWidth, canvas.clientHeight);
  }).observe(canvas);
  return viewer;
}

/** Gira el modelo con una transición corta (para mostrar la capa de espaldas, por ejemplo). */
let turnFrame = 0;
function turnTo(target) {
  const obj = viewer.playerObject;
  cancelAnimationFrame(turnFrame);
  if (reduceMotion.matches) { obj.rotation.y = target; return; }
  const from = obj.rotation.y;
  // Camino más corto alrededor del círculo.
  const delta = ((target - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / 380);
    const eased = 1 - Math.pow(1 - t, 3);
    obj.rotation.y = from + delta * eased;
    if (t < 1) turnFrame = requestAnimationFrame(step);
  };
  turnFrame = requestAnimationFrame(step);
}

const activeCape = () => skinUi.capes.find((c) => c.active) || null;
function shownCape() {
  if (skinUi.capeDraft === undefined) return activeCape();
  return skinUi.capes.find((c) => c.id === skinUi.capeDraft) || null;
}

const skinDirty = () => !!skinUi.draft || skinUi.variant !== skinUi.currentVariant;
const capeDirty = () => skinUi.capeDraft !== undefined && skinUi.capeDraft !== (activeCape()?.id || null);

async function renderSkinPreview(animate) {
  const src = skinUi.draft || skinUi.current;
  const v = ensureViewer();
  v.renderPaused = $('skin-modal').classList.contains('hidden');

  const skinKey = `${src || ''}|${skinUi.variant}`;
  if (skinKey !== shownSkinKey) {
    shownSkinKey = skinKey;
    if (src) await v.loadSkin(src, { model: skinUi.variant === 'slim' ? 'slim' : 'default' });
    else v.loadSkin(null);
  }
  const cape = shownCape();
  const capeKey = cape?.image || '';
  if (capeKey !== shownCapeKey) {
    shownCapeKey = capeKey;
    if (cape?.image) await v.loadCape(cape.image); else v.loadCape(null);
  }

  if (animate) {
    const canvas = $('skin-3d');
    canvas.classList.remove('changed');
    void canvas.offsetWidth;
    canvas.classList.add('changed');
  }
  for (const b of document.querySelectorAll('#skin-variant button')) {
    b.setAttribute('aria-checked', String(b.dataset.variant === skinUi.variant));
  }
  $('skin-apply').disabled = skinUi.busy || skinUi.loading || !(skinDirty() || capeDirty()) || !src;
  $('skin-reset').disabled = skinUi.busy || skinUi.loading;
  $('skin-keep').disabled = !src;
  for (const t of document.querySelectorAll('.skin-thumb')) t.classList.toggle('selected', t.dataset.src === src);
}

function skinStatus(text, isError) {
  const s = $('skin-status');
  s.textContent = text || '';
  s.classList.toggle('error', !!isError);
}

/** Capa sobre el visor mientras se descarga la skin de Mojang (o si falla). */
function stageLoading(text, { error = false } = {}) {
  const box = $('skin-loading');
  box.classList.toggle('hidden', !text);
  box.classList.toggle('error', error);
  $('skin-loading-text').textContent = text || '';
  $('skin-retry').classList.toggle('hidden', !error);
}

/** Las skins slim dejan transparente la última columna del brazo. */
function guessVariant(img) {
  if (img.height !== 64) return 'classic';
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(54, 20, 1, 1).data[3] === 0 ? 'slim' : 'classic';
}

// ---------- galería ----------
async function renderLibrary() {
  const grid = $('skin-library');
  if (!skinUi.library.length) {
    grid.replaceChildren(el('p', { class: 'empty hint', text: 'Las skins que guardes aparecen aquí' }));
    return;
  }
  const items = await Promise.all(skinUi.library.map(async (item) => {
    const img = await loadImage(item.image);
    const head = headCanvas(img, 8);
    const btn = el('div', {
      class: 'skin-thumb', role: 'button', tabindex: '0', title: item.name,
      onclick: () => useSkin(item.image, item.name, item.variant),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); useSkin(item.image, item.name, item.variant); } }
    }, head);
    btn.dataset.src = item.image;
    const remove = el('button', {
      class: 'remove', title: 'Quitar de la galería', 'aria-label': `Quitar ${item.name} de la galería`,
      onclick: async (e) => {
        e.stopPropagation();
        skinUi.library = await api.skins.remove(item.id);
        await renderLibrary();
        renderSkinPreview(false);
      }
    });
    remove.innerHTML = '<svg class="ic"><use href="#i-x"/></svg>';
    btn.append(remove);
    return btn;
  }));
  grid.replaceChildren(...items);
}

// ---------- capas ----------
async function capeThumb(dataUrl) {
  const c = document.createElement('canvas');
  c.width = 10;
  c.height = 16;
  if (dataUrl) {
    const img = await loadImage(dataUrl);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    // La textura de capa mide 64×32 (o múltiplos): la parte de atrás está en (1,1) 10×16.
    const s = img.width / 64;
    ctx.drawImage(img, s, s, 10 * s, 16 * s, 0, 0, 10, 16);
  }
  return c;
}

async function renderCapes() {
  const list = $('cape-list');
  if (skinUi.loading && !skinUi.profile) {
    list.replaceChildren(el('p', { class: 'empty hint', text: 'Cargando capas…' }));
    return;
  }
  if (!skinUi.capes.length) {
    list.replaceChildren(el('p', { class: 'empty hint', text: 'Tu cuenta no tiene capas.' }));
    return;
  }
  const shown = shownCape()?.id || null;
  const saved = activeCape()?.id || null;
  const button = (id, label, thumb, title) => el('button', {
    class: 'cape' + (id === null ? ' none' : '') + (shown === id ? ' active' : '') + (shown === id && id !== saved ? ' pending' : ''),
    type: 'button',
    title: title || label,
    'aria-pressed': String(shown === id),
    onclick: () => previewCape(id)
  }, thumb, el('span', { text: label }));
  const buttons = [button(null, 'Sin capa', null)];
  for (const cape of skinUi.capes) buttons.push(button(cape.id, cape.name, await capeThumb(cape.image)));
  list.replaceChildren(...buttons);
}

async function previewCape(id) {
  if (skinUi.busy) return;
  skinUi.capeDraft = id;
  await renderCapes();
  await renderSkinPreview(false);
  // Mostrar la espalda para que se vea la capa elegida.
  if (viewer) turnTo(id ? Math.PI - 0.45 : -0.45);
  skinStatus(capeDirty() ? 'Vista previa de la capa. Pulsa "Guardar en mi cuenta" para usarla' : '');
}

// ---------- perfil ----------
function applyProfile(p) {
  skinUi.profile = p;
  skinUi.current = p.skin;
  skinUi.currentVariant = p.variant;
  skinUi.variant = p.variant;
  skinUi.capes = p.capes || [];
  skinUi.draft = null;
  skinUi.capeDraft = undefined;
}

async function loadProfile() {
  skinUi.loading = true;
  // Si ya se cargó antes en esta sesión, se muestra al instante y se actualiza por detrás.
  if (skinUi.profile) {
    skinStatus('Actualizando desde Mojang…');
  } else {
    stageLoading('Descargando tu skin desde Mojang…');
    skinStatus('');
  }
  await renderCapes();
  renderSkinPreview(false);
  try {
    const p = await api.skins.profile();
    const keepDraft = skinUi.draft;
    const keepVariant = skinUi.variant;
    applyProfile(p);
    if (keepDraft) { skinUi.draft = keepDraft; skinUi.variant = keepVariant; }
    stageLoading('');
    skinStatus('');
  } catch (e) {
    const msg = cleanIpcError(e);
    if (skinUi.profile) skinStatus(`No se pudo actualizar desde Mojang: ${msg}`, true);
    else stageLoading(`No se pudo descargar tu skin desde Mojang. ${msg}`, { error: true });
  } finally {
    skinUi.loading = false;
    await renderCapes();
    renderSkinPreview(true);
  }
}

async function useSkin(dataUrl, name, variant) {
  const img = await loadImage(dataUrl);
  if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
    skinStatus(`La skin tiene que medir 64×64 píxeles (esta mide ${img.width}×${img.height})`, true);
    return;
  }
  skinUi.draft = dataUrl;
  skinUi.draftName = name || 'Skin';
  skinUi.variant = variant || guessVariant(img);
  skinStatus('Vista previa. Pulsa "Guardar en mi cuenta" para usarla');
  await renderSkinPreview(true);
  if (viewer) turnTo(-0.45);
}

function readPng(file) {
  if (!file) return;
  if (file.type && file.type !== 'image/png') {
    skinStatus('El archivo tiene que ser una imagen .png', true);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => useSkin(String(reader.result), file.name.replace(/\.png$/i, '')).catch(() => {
    skinStatus('No se pudo leer la imagen', true);
  });
  reader.readAsDataURL(file);
}

async function skinAction(label, fn) {
  if (skinUi.busy) return;
  skinUi.busy = true;
  skinStatus(label);
  renderSkinPreview(false);
  try {
    await fn();
  } catch (e) {
    skinStatus(cleanIpcError(e), true);
  } finally {
    skinUi.busy = false;
    renderSkinPreview(false);
  }
}

// ---------- eventos ----------
$('btn-skin').addEventListener('click', async () => {
  const premium = state.account?.type === 'microsoft';
  $('skin-premium').classList.toggle('hidden', !premium);
  $('skin-offline').classList.toggle('hidden', premium);
  $('skin-apply').classList.toggle('hidden', !premium);
  $('skin-reset').classList.toggle('hidden', !premium);
  skinStatus('');
  openModal('skin-modal');
  if (!premium) return;

  const art = $('skin-stage-art');
  if (!art.firstChild) art.append(window.blockScene.sceneCanvas(`${state.account.uuid}-skin`, 2));
  // Al abrir se descartan los cambios sin guardar de la vez anterior.
  if (skinUi.profile) applyProfile(skinUi.profile);
  skinUi.draft = null;
  ensureViewer().renderPaused = false;
  turnTo(-0.45);
  api.skins.library().then((lib) => { skinUi.library = lib; renderLibrary(); }).catch(() => {});
  loadProfile();
});

// Sin renderizar mientras el modal está cerrado (ahorra GPU).
new MutationObserver(() => {
  if (viewer) viewer.renderPaused = $('skin-modal').classList.contains('hidden');
}).observe($('skin-modal'), { attributes: true, attributeFilter: ['class'] });

$('skin-retry').addEventListener('click', () => loadProfile());

for (const b of document.querySelectorAll('#skin-variant button')) {
  b.addEventListener('click', () => {
    skinUi.variant = b.dataset.variant;
    renderSkinPreview(false);
  });
}

$('skin-pick').addEventListener('click', () => $('skin-file').click());
$('skin-file').addEventListener('change', (e) => {
  readPng(e.target.files[0]);
  e.target.value = '';
});

const stage = $('skin-stage');
stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drag'); });
stage.addEventListener('dragleave', () => stage.classList.remove('drag'));
stage.addEventListener('drop', (e) => {
  e.preventDefault();
  stage.classList.remove('drag');
  readPng(e.dataTransfer.files[0]);
});
// Que soltar un archivo fuera de la vista previa no haga nada.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

$('skin-apply').addEventListener('click', () => skinAction('Guardando en tu cuenta…', async () => {
  const changeSkin = skinDirty();
  const changeCape = capeDirty();
  const capeId = skinUi.capeDraft;
  if (changeSkin) {
    const p = await api.skins.upload(skinUi.draft || skinUi.current, skinUi.variant);
    applyProfile(p);
    if (p.skin) await setAvatarFromSkin(p.skin);
  }
  if (changeCape) {
    if (changeSkin) skinStatus('Cambiando la capa…');
    const p = await api.skins.cape(capeId);
    applyProfile(p);
  }
  await renderCapes();
  skinStatus('Listo. En el juego se ve la próxima vez que entres a un mundo o server');
  renderSkinPreview(true);
}));

$('skin-reset').addEventListener('click', () => skinAction('Volviendo a la skin por defecto…', async () => {
  const p = await api.skins.reset();
  applyProfile(p);
  if (p.skin) await setAvatarFromSkin(p.skin);
  await renderCapes();
  skinStatus('Volviste a la skin por defecto');
  renderSkinPreview(true);
}));

$('skin-keep').addEventListener('click', async () => {
  const src = skinUi.draft || skinUi.current;
  if (!src) return;
  try {
    const name = skinUi.draft ? skinUi.draftName : `${state.account.name} (actual)`;
    skinUi.library = await api.skins.save(src, name, skinUi.variant);
    await renderLibrary();
    renderSkinPreview(false);
    skinStatus('Guardada en la galería');
  } catch (e) {
    skinStatus(cleanIpcError(e), true);
  }
});

$('skin-close').addEventListener('click', () => closeModal('skin-modal'));
