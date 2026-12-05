// Cuentas: Microsoft (premium) vía msmc, u offline (solo nombre).
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { safeStorage } = require('electron');
const { Auth } = require('msmc');
const { Authenticator } = require('minecraft-launcher-core');

class AccountStore {
  constructor(dir) {
    this.file = path.join(dir, 'account.json');
  }

  async read() {
    try { return JSON.parse(await fsp.readFile(this.file, 'utf8')); } catch { return null; }
  }

  async write(data) {
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    await fsp.writeFile(this.file, JSON.stringify(data));
  }

  async clear() {
    this.tokenCache = null;
    await fsp.rm(this.file, { force: true });
  }

  /** Lo que ve la interfaz (nunca tokens). */
  publicInfo(acc) {
    return acc ? { type: acc.type, name: acc.name, uuid: acc.uuid } : null;
  }

  async current() {
    const acc = await this.read();
    // Si el token guardado ya no se puede descifrar, no sirve: pedir login de nuevo en vez de fallar al jugar.
    if (acc?.type === 'microsoft') {
      try { decrypt(acc.refresh); } catch (err) {
        console.error('[auth] stored session unreadable:', err.message);
        await this.clear();
        return null;
      }
    }
    return this.publicInfo(acc);
  }

  async loginMicrosoft() {
    const xbox = await new Auth('select_account').launch('electron', {
      width: 520, height: 680, resizable: false, title: 'Iniciar sesión con Microsoft'
    });
    const mc = await xbox.getMinecraft();
    if (mc.isDemo()) throw new Error('Esta cuenta de Microsoft no tiene Minecraft Java comprado.');
    const acc = {
      type: 'microsoft',
      name: mc.profile.name,
      uuid: mc.profile.id,
      refresh: encrypt(xbox.save())
    };
    await this.write(acc);
    return this.publicInfo(acc);
  }

  async loginOffline(name) {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name || '')) {
      throw new Error('El nombre debe tener entre 3 y 16 caracteres (letras, números o _).');
    }
    const acc = { type: 'offline', name, uuid: offlineUuid(name) };
    await this.write(acc);
    return this.publicInfo(acc);
  }

  /** Devuelve el objeto de autorización que necesita minecraft-launcher-core. */
  async launchAuth() {
    const acc = await this.read();
    if (!acc) throw new Error('No hay ninguna cuenta iniciada.');
    if (acc.type === 'offline') {
      const auth = await Authenticator.getAuth(acc.name);
      return { ...auth, uuid: acc.uuid };
    }
    return this.refreshMicrosoft(acc);
  }

  /** Token de Minecraft de la cuenta premium (para la API de skins). Se reutiliza un rato. */
  async minecraftToken() {
    const acc = await this.read();
    if (!acc || acc.type !== 'microsoft') throw new Error('Cambiar la skin solo funciona con cuentas de Microsoft.');
    if (this.tokenCache && this.tokenCache.uuid === acc.uuid && this.tokenCache.expires > Date.now()) {
      return this.tokenCache.token;
    }
    const auth = await this.refreshMicrosoft(acc);
    return auth.access_token;
  }

  forgetToken() {
    this.tokenCache = null;
  }

  async refreshMicrosoft(acc) {
    try {
      const xbox = await new Auth('select_account').refresh(decrypt(acc.refresh));
      const mc = await xbox.getMinecraft();
      await this.write({ ...acc, name: mc.profile.name, refresh: encrypt(xbox.save()) });
      const auth = mc.mclc();
      this.tokenCache = { uuid: acc.uuid, token: auth.access_token, expires: Date.now() + 30 * 60 * 1000 };
      return auth;
    } catch (err) {
      console.error('[auth] refresh failed:', err.message);
      throw new Error('La sesión de Microsoft expiró. Cierra sesión y vuelve a entrar.');
    }
  }
}

function encrypt(text) {
  return safeStorage.isEncryptionAvailable()
    ? 'enc:' + safeStorage.encryptString(text).toString('base64')
    : text;
}

function decrypt(text) {
  return text.startsWith('enc:')
    ? safeStorage.decryptString(Buffer.from(text.slice(4), 'base64'))
    : text;
}

/** El mismo UUID que genera un servidor offline-mode: "OfflinePlayer:<nombre>" (UUID v3). */
function offlineUuid(name) {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

module.exports = { AccountStore };
