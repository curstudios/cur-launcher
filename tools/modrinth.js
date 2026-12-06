// Funciones compartidas por packs-tool y el panel de administración:
// buscar mods en Modrinth, elegir la versión compatible con el pack y calcular hashes.
const crypto = require('crypto');

const UA = { 'User-Agent': 'cur-studios-launcher-tools' };
const API = 'https://api.modrinth.com/v2';

async function getJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res.json();
}

function loaderOf(pack) {
  const loader = pack.loader?.type || 'vanilla';
  if (loader === 'vanilla') throw new Error(`El pack ${pack.id || 'elegido'} es Vanilla: no lleva mods.`);
  return loader;
}

/** Busca la última versión compatible de un mod (slug o id de proyecto) para el pack. */
async function resolveModrinth(slug, pack) {
  const loader = loaderOf(pack);
  const project = await getJson(`${API}/project/${encodeURIComponent(slug)}`);
  const params = new URLSearchParams({
    loaders: JSON.stringify([loader]),
    game_versions: JSON.stringify([pack.minecraft])
  });
  const versions = await getJson(`${API}/project/${project.id}/version?${params}`);
  const version = versions.find((v) => v.version_type === 'release') || versions[0];
  if (!version) throw new Error(`"${project.title}" no tiene versión para ${loader} ${pack.minecraft}.`);
  const file = version.files.find((f) => f.primary) || version.files[0];
  return {
    entry: {
      name: project.title,
      modrinth: project.slug,
      version: version.version_number,
      file: file.filename,
      url: file.url,
      sha1: file.hashes.sha1
    },
    deps: version.dependencies.filter((d) => d.dependency_type === 'required' && d.project_id).map((d) => d.project_id),
    projectId: project.id
  };
}

/**
 * Resuelve varios mods y sus dependencias requeridas.
 * Las dependencias que el pack ya tiene (mismo slug de Modrinth) no se vuelven a resolver.
 */
async function resolveWithDeps(slugs, pack, onItem = () => {}) {
  const have = new Set((pack.mods || []).map((m) => m.modrinth).filter(Boolean));
  const seen = new Set();
  const queue = slugs.map((slug) => ({ slug, dep: false }));
  const entries = [];
  while (queue.length) {
    const { slug, dep } = queue.shift();
    if (seen.has(slug)) continue;
    seen.add(slug);
    const { entry, deps, projectId } = await resolveModrinth(slug, pack);
    seen.add(projectId);
    if (dep && have.has(entry.modrinth)) continue;
    seen.add(entry.modrinth);
    entries.push({ ...entry, dependency: dep });
    onItem(entry, dep);
    for (const d of deps) if (!seen.has(d)) queue.push({ slug: d, dep: true });
  }
  return entries.map(({ dependency, ...entry }) => ({ entry, dependency }));
}

/** Búsqueda de mods compatibles con la versión y el loader del pack. */
async function search(query, pack, limit = 20) {
  const loader = loaderOf(pack);
  const facets = [['project_type:mod'], [`categories:${loader}`], [`versions:${pack.minecraft}`]];
  const params = new URLSearchParams({ query, facets: JSON.stringify(facets), limit: String(limit), index: 'relevance' });
  const data = await getJson(`${API}/search?${params}`);
  return data.hits.map((h) => ({
    slug: h.slug,
    projectId: h.project_id,
    title: h.title,
    description: h.description,
    author: h.author,
    downloads: h.downloads,
    icon: h.icon_url || null
  }));
}

/** Descarga un .jar desde una URL directa y arma su entrada con sha1. */
async function entryFromUrl(url, name) {
  if (!/^https:\/\//.test(url)) throw new Error('La URL tiene que empezar con https://');
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const file = decodeURIComponent(new URL(url).pathname.split('/').pop());
  if (!/\.(jar|zip)$/i.test(file)) throw new Error(`"${file}" no parece un mod (.jar).`);
  return {
    entry: { name: name || file.replace(/\.jar$/i, ''), file, url, sha1: crypto.createHash('sha1').update(buf).digest('hex') },
    size: buf.length
  };
}

/** Agrega o reemplaza un mod en la lista del pack, ordenada por nombre. */
function upsert(pack, entry) {
  pack.mods = pack.mods || [];
  const i = pack.mods.findIndex((m) => (entry.modrinth && m.modrinth === entry.modrinth) || m.file === entry.file);
  if (i >= 0) pack.mods[i] = entry; else pack.mods.push(entry);
  pack.mods.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- shaders y texturas (van en packs/<id>/files, no en mods) ----------
const EXTRA_KINDS = {
  shader: { dir: 'shaderpacks', label: 'shader' },
  resourcepack: { dir: 'resourcepacks', label: 'texturas' }
};

function extraKind(kind) {
  if (!EXTRA_KINDS[kind]) throw new Error(`Tipo desconocido: ${kind}`);
  return EXTRA_KINDS[kind];
}

/** Busca shaders o texturas en Modrinth para la versión de Minecraft del pack. */
async function searchExtras(query, pack, kind, limit = 20) {
  extraKind(kind);
  const facets = [[`project_type:${kind}`], [`versions:${pack.minecraft}`]];
  const params = new URLSearchParams({ query, facets: JSON.stringify(facets), limit: String(limit), index: 'relevance' });
  const data = await getJson(`${API}/search?${params}`);
  return data.hits.map((h) => ({
    slug: h.slug, title: h.title, description: h.description, author: h.author,
    downloads: h.downloads, icon: h.icon_url || null
  }));
}

/** Arma la entrada de `files` para un shader o paquete de texturas de Modrinth. */
async function resolveExtra(slug, pack, kind) {
  const { dir } = extraKind(kind);
  const project = await getJson(`${API}/project/${encodeURIComponent(slug)}`);
  if (project.project_type !== kind) throw new Error(`"${project.title}" no es un paquete de ${EXTRA_KINDS[kind].label}.`);
  const params = new URLSearchParams({ game_versions: JSON.stringify([pack.minecraft]) });
  let versions = await getJson(`${API}/project/${project.id}/version?${params}`);
  // Los shaders casi nunca dependen de la versión de Minecraft: si no hay una marcada, se usa la última.
  if (!versions.length && kind === 'shader') versions = await getJson(`${API}/project/${project.id}/version`);
  const version = versions.find((v) => v.version_type === 'release') || versions[0];
  if (!version) throw new Error(`"${project.title}" no tiene versión para Minecraft ${pack.minecraft}.`);
  const file = version.files.find((f) => f.primary) || version.files[0];
  if (!/\.zip$/i.test(file.filename)) throw new Error(`"${file.filename}" no es un .zip.`);
  return {
    path: `${dir}/${file.filename}`,
    url: file.url,
    sha1: file.hashes.sha1,
    name: project.title,
    modrinth: project.slug,
    version: version.version_number,
    kind
  };
}

/** Agrega o reemplaza un shader/textura en `files` (misma carpeta y mismo proyecto de Modrinth). */
function upsertFile(pack, entry) {
  pack.files = pack.files || [];
  const i = pack.files.findIndex((f) => f.path === entry.path || (entry.modrinth && f.modrinth === entry.modrinth && f.kind === entry.kind));
  if (i >= 0) pack.files[i] = entry; else pack.files.push(entry);
}

module.exports = { getJson, resolveModrinth, resolveWithDeps, search, entryFromUrl, upsert, searchExtras, resolveExtra, upsertFile, UA };
