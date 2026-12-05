// Ventana de skin: vista previa, modelo, galería local y capas (solo cuentas premium).
const skinUi = {
  current: null,        // skin activa en la cuenta (data URL)
  currentVariant: 'classic',
  draft: null,          // skin elegida y todavía no guardada
  draftName: '',
  variant: 'classic',
  capes: [],
  library: [],
  busy: false
};

/** Dibuja al jugador de frente (o de espalda) en 16×32 píxeles, con la capa exterior. */
function drawFigure(ctx, img, ox, oy, slim, back) {
  const legacy = img.height === 32;
  const aw = slim ? 3 : 4;
  const part = (sx, sy, w, h, dx, dy, mirror) => {
    if (mirror) {
      ctx.save();
      ctx.translate(ox + dx + w, oy + dy);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, w, h, 0, 0, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(img, sx, sy, w, h, ox + dx, oy + dy, w, h);
    }
  };
  if (!back) {
    part(8, 8, 8, 8, 4, 0);
    part(20, 20, 8, 12, 4, 8);
    part(44, 20, aw, 12, 4 - aw, 8);
    if (legacy) part(44, 20, aw, 12, 12, 8, true); else part(36, 52, aw, 12, 12, 8);
    part(4, 20, 4, 12, 4, 20);
    if (legacy) part(4, 20, 4, 12, 8, 20, true); else part(20, 52, 4, 12, 8, 20);
    part(40, 8, 8, 8, 4, 0);
    if (!legacy) {
      part(20, 36, 8, 12, 4, 8);
      part(44, 36, aw, 12, 4 - aw, 8);
      part(52, 52, aw, 12, 12, 8);
      part(4, 36, 4, 12, 4, 20);
      part(4, 52, 4, 12, 8, 20);
    }
  } else {
    const rArmBack = 44 + aw + 4;
    const lArmBack = 36 + aw + 4;
    part(24, 8, 8, 8, 4, 0);
    part(32, 20, 8, 12, 4, 8);
    if (legacy) part(rArmBack, 20, aw, 12, 4 - aw, 8, true); else part(lArmBack, 52, aw, 12, 4 - aw, 8);
    part(rArmBack, 20, aw, 12, 12, 8);
    if (legacy) part(12, 20, 4, 12, 4, 20, true); else part(28, 52, 4, 12, 4, 20);
    part(12, 20, 4, 12, 8, 20);
    part(56, 8, 8, 8, 4, 0);
    if (!legacy) {
      part(32, 36, 8, 12, 4, 8);
      part(lArmBack + 16, 52, aw, 12, 4 - aw, 8);
      part(rArmBack, 36, aw, 12, 12, 8);
      part(12, 52, 4, 12, 4, 20);
      part(12, 36, 4, 12, 8, 20);
    }
  }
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

async function renderSkinPreview(animate) {
  const canvas = $('skin-preview');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const src = skinUi.draft || skinUi.current;
  if (src) {
    const img = await loadImage(src);
    ctx.imageSmoothingEnabled = false;
    drawFigure(ctx, img, 1, 1, skinUi.variant === 'slim', false);
    drawFigure(ctx, img, 23, 1, skinUi.variant === 'slim', true);
  }
  if (animate) {
    canvas.classList.remove('changed');
    void canvas.offsetWidth;
    canvas.classList.add('changed');
  }
  for (const b of document.querySelectorAll('#skin-variant button')) {
    b.setAttribute('aria-checked', String(b.dataset.variant === skinUi.variant));
  }
  const dirty = !!skinUi.draft || skinUi.variant !== skinUi.currentVariant;
  $('skin-apply').disabled = skinUi.busy || !dirty || !src;
  $('skin-reset').disabled = skinUi.busy;
  $('skin-keep').disabled = !src;
  for (const t of document.querySelectorAll('.skin-thumb')) t.classList.toggle('selected', t.dataset.src === src);
}

function skinStatus(text, isError) {
  const s = $('skin-status');
  s.textContent = text || '';
  s.classList.toggle('error', !!isError);
}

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

async function capeThumb(dataUrl) {
  const c = document.createElement('canvas');
  c.width = 10;
  c.height = 16;
  if (dataUrl) {
    const img = await loadImage(dataUrl);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 1, 1, 10, 16, 0, 0, 10, 16);
  }
  return c;
}

async function renderCapes() {
  $('cape-wrap').classList.toggle('hidden', !skinUi.capes.length);
  if (!skinUi.capes.length) return;
  const anyActive = skinUi.capes.some((c) => c.active);
  const buttons = [el('button', {
    class: 'cape none' + (anyActive ? '' : ' active'), type: 'button', text: 'Sin capa',
    onclick: () => changeCape(null)
  })];
  for (const cape of skinUi.capes) {
    buttons.push(el('button', {
      class: 'cape' + (cape.active ? ' active' : ''), type: 'button', title: cape.name,
      onclick: () => changeCape(cape.id)
    }, await capeThumb(cape.image), el('span', { text: cape.name })));
  }
  $('cape-list').replaceChildren(...buttons);
}

function applyProfile(p) {
  skinUi.current = p.skin;
  skinUi.currentVariant = p.variant;
  skinUi.variant = p.variant;
  skinUi.capes = p.capes || [];
  skinUi.draft = null;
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
  renderSkinPreview(true);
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

async function changeCape(id) {
  await skinAction('Cambiando la capa…', async () => {
    skinUi.capes = (await api.skins.cape(id)).capes || [];
    await renderCapes();
    skinStatus('Capa actualizada');
  });
}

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
  skinUi.draft = null;
  renderSkinPreview(false);
  skinUi.library = await api.skins.library().catch(() => []);
  renderLibrary();
  await skinAction('Cargando tu skin…', async () => {
    applyProfile(await api.skins.profile());
    await renderCapes();
    skinStatus('');
  });
  renderSkinPreview(true);
});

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
  const src = skinUi.draft || skinUi.current;
  const p = await api.skins.upload(src, skinUi.variant);
  applyProfile(p);
  if (p.skin) await setAvatarFromSkin(p.skin);
  skinStatus('Listo. En el juego se ve la próxima vez que entres a un mundo o server');
  renderSkinPreview(true);
}));

$('skin-reset').addEventListener('click', () => skinAction('Volviendo a la skin por defecto…', async () => {
  const p = await api.skins.reset();
  applyProfile(p);
  if (p.skin) await setAvatarFromSkin(p.skin);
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
