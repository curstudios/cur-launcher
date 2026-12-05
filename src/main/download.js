// Descargas con verificación de hash, reintentos y concurrencia limitada.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

async function fileHash(file, algo = 'sha1') {
  const hash = crypto.createHash(algo);
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

async function exists(file) {
  try { await fsp.access(file); return true; } catch { return false; }
}

/** ¿El archivo ya está y coincide con el hash (si se dio)? */
async function isValid(file, { sha1, sha256 } = {}) {
  if (!(await exists(file))) return false;
  if (sha1) return (await fileHash(file, 'sha1')) === sha1.toLowerCase();
  if (sha256) return (await fileHash(file, 'sha256')) === sha256.toLowerCase();
  return true;
}

async function download(url, dest, { sha1, sha256, retries = 3 } = {}) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'CUR-Studios-Launcher' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} al descargar ${url}`);
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
      if (!(await isValid(tmp, { sha1, sha256 }))) throw new Error(`Hash inválido: ${path.basename(dest)}`);
      await fsp.rm(dest, { force: true });
      await fsp.rename(tmp, dest);
      return;
    } catch (e) {
      lastErr = e;
      await fsp.rm(tmp, { force: true });
    }
  }
  throw lastErr;
}

/** Ejecuta tareas async con un límite de concurrencia. */
async function runLimited(items, limit, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'CUR-Studios-Launcher' }, cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res.json();
}

module.exports = { download, isValid, exists, runLimited, fetchJson, fileHash };
