// Skins y capas de cuentas premium, con la API oficial de Minecraft. Y una galería local de skins.
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const API = 'https://api.minecraftservices.com/minecraft/profile';
const UA = { 'User-Agent': 'CUR-Studios-Launcher' };
const MAX_BYTES = 256 * 1024;

/** Revisa que sea un PNG de skin válido (64×64, o 64×32 del formato viejo). */
function checkSkinPng(buf) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!Buffer.isBuffer(buf) || buf.length < 24 || !buf.subarray(0, 8).equals(sig)) {
    throw new Error('El archivo no es una imagen PNG.');
  }
  if (buf.length > MAX_BYTES) throw new Error('La imagen es demasiado pesada para ser una skin.');
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== 64 || (h !== 64 && h !== 32)) {
    throw new Error(`La skin tiene que medir 64×64 píxeles (esta mide ${w}×${h}).`);
  }
}

function fromDataUrl(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('El archivo no es una imagen PNG.');
  const buf = Buffer.from(m[1], 'base64');
  checkSkinPng(buf);
  return buf;
}

const toDataUrl = (buf) => `data:image/png;base64,${buf.toString('base64')}`;
const cleanVariant = (v) => (v === 'slim' ? 'slim' : 'classic');

async function texture(url) {
  const u = new URL(url);
  if (u.hostname !== 'textures.minecraft.net') throw new Error('Textura con origen desconocido.');
  u.protocol = 'https:';
  const res = await fetch(u, { headers: UA });
  if (!res.ok) throw new Error(`No se pudo bajar la textura (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

class SkinService {
  constructor(accounts, dataDir) {
    this.accounts = accounts;
    this.dir = path.join(dataDir, 'skins');
    this.indexFile = path.join(this.dir, 'index.json');
  }

  async api(method, sub = '', body) {
    const token = await this.accounts.minecraftToken();
    const init = { method, headers: { ...UA, Authorization: `Bearer ${token}` } };
    if (body instanceof FormData) init.body = body;
    else if (body) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
    const res = await fetch(API + sub, init);
    if (res.status === 401) {
      this.accounts.forgetToken();
      throw new Error('La sesión de Microsoft expiró. Cierra sesión y vuelve a entrar.');
    }
    if (res.status === 429) throw new Error('Mojang recibió demasiados cambios seguidos. Espera un minuto e inténtalo de nuevo.');
    if (!res.ok) {
      let detail = '';
      try { const j = await res.json(); detail = j.errorMessage || j.error || ''; } catch { /* sin cuerpo */ }
      throw new Error(`Mojang rechazó el cambio (${res.status})${detail ? `: ${detail}` : ''}.`);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  /** Skin activa, modelo y capas de la cuenta. */
  async profile() {
    return this.describe(await this.api('GET'));
  }

  async describe(p) {
    const skin = (p?.skins || []).find((s) => s.state === 'ACTIVE');
    const capes = await Promise.all((p?.capes || []).map(async (c) => ({
      id: c.id,
      name: c.alias || 'Capa',
      active: c.state === 'ACTIVE',
      image: await texture(c.url).then(toDataUrl).catch(() => null)
    })));
    return {
      skin: skin ? toDataUrl(await texture(skin.url)) : null,
      variant: skin?.variant === 'SLIM' ? 'slim' : 'classic',
      capes
    };
  }

  async upload(dataUrl, variant) {
    const buf = fromDataUrl(dataUrl);
    const form = new FormData();
    form.append('variant', cleanVariant(variant));
    form.append('file', new Blob([buf], { type: 'image/png' }), 'skin.png');
    return this.describe(await this.api('POST', '/skins', form));
  }

  async reset() {
    return this.describe(await this.api('DELETE', '/skins/active'));
  }

  async setCape(capeId) {
    const p = capeId
      ? await this.api('PUT', '/capes/active', { capeId: String(capeId) })
      : await this.api('DELETE', '/capes/active');
    return this.describe(p);
  }

  // ---------- galería local ----------
  async readIndex() {
    try { return JSON.parse(await fsp.readFile(this.indexFile, 'utf8')); } catch { return []; }
  }

  async library() {
    const list = [];
    for (const item of await this.readIndex()) {
      try {
        list.push({ ...item, image: toDataUrl(await fsp.readFile(path.join(this.dir, `${item.id}.png`))) });
      } catch { /* archivo borrado a mano */ }
    }
    return list;
  }

  async save(dataUrl, name, variant) {
    const buf = fromDataUrl(dataUrl);
    const id = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
    await fsp.mkdir(this.dir, { recursive: true });
    await fsp.writeFile(path.join(this.dir, `${id}.png`), buf);
    const index = (await this.readIndex()).filter((i) => i.id !== id);
    index.unshift({ id, name: String(name || 'Skin').slice(0, 40), variant: cleanVariant(variant) });
    await fsp.writeFile(this.indexFile, JSON.stringify(index));
    return this.library();
  }

  async remove(id) {
    if (!/^[0-9a-f]{16}$/.test(String(id))) return this.library();
    await fsp.rm(path.join(this.dir, `${id}.png`), { force: true });
    await fsp.writeFile(this.indexFile, JSON.stringify((await this.readIndex()).filter((i) => i.id !== id)));
    return this.library();
  }
}

module.exports = { SkinService, checkSkinPng };
