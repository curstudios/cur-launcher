// Lista de packs (remota), instalación del mod loader y sincronización de mods/archivos.
const fsp = require('fs/promises');
const path = require('path');
const { download, isValid, runLimited, fetchJson, exists } = require('./download');

/**
 * Carga packs.json desde la URL configurada. Si no hay internet usa la última copia guardada,
 * y como último recurso el archivo local incluido en el launcher.
 */
async function loadPacks({ packsUrl, cacheFile, localFile }) {
  try {
    const data = await fetchJson(`${packsUrl}${packsUrl.includes('?') ? '&' : '?'}t=${Date.now()}`);
    validatePacks(data);
    await fsp.mkdir(path.dirname(cacheFile), { recursive: true });
    await fsp.writeFile(cacheFile, JSON.stringify(data));
    return { ...data, source: 'remote' };
  } catch (remoteErr) {
    for (const [file, source] of [[cacheFile, 'cache'], [localFile, 'local']]) {
      try {
        const data = JSON.parse(await fsp.readFile(file, 'utf8'));
        validatePacks(data);
        return { ...data, source, warning: `No se pudo actualizar la lista de packs (${remoteErr.message}).` };
      } catch { /* probar el siguiente */ }
    }
    throw new Error(`No se pudo cargar la lista de packs: ${remoteErr.message}`);
  }
}

function validatePacks(data) {
  if (!data || !Array.isArray(data.packs)) throw new Error('packs.json no tiene una lista "packs".');
  for (const p of data.packs) {
    if (!p.id || !/^[a-z0-9._-]+$/i.test(p.id)) throw new Error(`Pack con id inválido: ${p.id}`);
    if (!p.minecraft) throw new Error(`El pack ${p.id} no indica la versión de Minecraft.`);
  }
}

/** Evita que un packs.json mal armado escriba fuera de la carpeta de la instancia. */
function safeJoin(base, rel) {
  base = path.resolve(base);
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error(`Ruta no permitida: ${rel}`);
  return full;
}

/**
 * Prepara el mod loader y devuelve las opciones de versión para minecraft-launcher-core.
 * @param {string} root carpeta compartida (versions, libraries, assets)
 */
async function prepareLoader(pack, root, onProgress) {
  const mc = pack.minecraft;
  const loader = pack.loader || { type: 'vanilla' };

  if (loader.type === 'vanilla') {
    return { version: { number: mc, type: 'release' } };
  }

  if (loader.type === 'fabric') {
    onProgress({ stage: 'Instalando Fabric…' });
    let loaderVersion = loader.version;
    if (!loaderVersion) {
      const list = await fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${mc}`);
      loaderVersion = list.find((l) => l.loader.stable)?.loader.version || list[0].loader.version;
    }
    const id = `fabric-loader-${loaderVersion}-${mc}`;
    const jsonPath = path.join(root, 'versions', id, `${id}.json`);
    if (!(await exists(jsonPath))) {
      await download(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${loaderVersion}/profile/json`, jsonPath);
    }
    return { version: { number: mc, type: 'release', custom: id } };
  }

  if (loader.type === 'forge') {
    if (!loader.version) throw new Error('Para Forge hay que indicar "loader.version" (ej. 47.3.0).');
    onProgress({ stage: 'Preparando Forge…' });
    const full = `${mc}-${loader.version}`;
    const installer = path.join(root, 'loaders', `forge-${full}-installer.jar`);
    if (!(await exists(installer))) {
      await download(
        `https://maven.minecraftforge.net/net/minecraftforge/forge/${full}/forge-${full}-installer.jar`,
        installer
      );
    }
    return { version: { number: mc, type: 'release' }, forge: installer };
  }

  throw new Error(`Loader "${loader.type}" no soportado (usa vanilla, fabric o forge).`);
}

/**
 * Deja la carpeta de la instancia igual a lo que define el pack:
 * descarga mods que faltan o cambiaron y quita los que no pertenecen al pack.
 */
async function syncInstance(pack, gameDir, onProgress) {
  gameDir = path.resolve(gameDir);
  const mods = pack.mods || [];
  const files = pack.files || [];
  const modsDir = path.join(gameDir, 'mods');
  await fsp.mkdir(modsDir, { recursive: true });

  const tasks = [];
  const allowed = new Set();
  for (const mod of mods) {
    const file = mod.file || decodeURIComponent(new URL(mod.url).pathname.split('/').pop());
    const dest = safeJoin(modsDir, file);
    allowed.add(path.relative(modsDir, dest).toLowerCase());
    tasks.push({ label: mod.name || file, url: mod.url, dest, sha1: mod.sha1, sha256: mod.sha256, always: true });
  }
  for (const f of files) {
    // Los archivos de config se instalan una vez; con "overwrite": true se fuerzan siempre.
    const dest = safeJoin(gameDir, f.path);
    if (path.dirname(dest) === modsDir) allowed.add(path.basename(dest).toLowerCase());
    tasks.push({ label: f.path, url: f.url, dest, sha1: f.sha1, sha256: f.sha256, always: !!f.overwrite });
  }

  const pending = [];
  for (const t of tasks) {
    const ok = t.always ? await isValid(t.dest, t) : await exists(t.dest);
    if (!ok) pending.push(t);
  }

  let done = 0;
  onProgress({ stage: 'Sincronizando mods…', current: 0, total: pending.length });
  await runLimited(pending, 6, async (t) => {
    await download(t.url, t.dest, t);
    done++;
    onProgress({ stage: `Descargando ${t.label}`, current: done, total: pending.length });
  });

  // Quitar mods que no son del pack (evita incompatibilidades), salvo que el pack lo permita.
  if (!pack.allowUserMods) {
    for (const entry of await fsp.readdir(modsDir, { withFileTypes: true })) {
      if (entry.isFile() && /\.(jar|zip)$/i.test(entry.name) && !allowed.has(entry.name.toLowerCase())) {
        await fsp.rm(path.join(modsDir, entry.name), { force: true });
      }
    }
  }
}

module.exports = { loadPacks, prepareLoader, syncInstance };
