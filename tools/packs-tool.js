#!/usr/bin/env node
// Herramienta para administrar packs/packs.json sin editar hashes a mano.
//
//   node tools/packs-tool.js add <packId> <mod-de-modrinth> [más mods...]
//   node tools/packs-tool.js add-url <packId> <url-del-jar> [nombre]
//   node tools/packs-tool.js update <packId>
//   node tools/packs-tool.js remove <packId> <mod>
//   node tools/packs-tool.js list
//
// <mod-de-modrinth> es el "slug" que aparece en la URL: modrinth.com/mod/<slug>

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'packs', 'packs.json');
const UA = { 'User-Agent': 'cur-studios-launcher-tools' };

const read = () => JSON.parse(fs.readFileSync(FILE, 'utf8'));
const write = (data) => fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');

function findPack(data, id) {
  const pack = data.packs.find((p) => p.id === id);
  if (!pack) throw new Error(`No existe el pack "${id}". Packs: ${data.packs.map((p) => p.id).join(', ')}`);
  return pack;
}

async function getJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res.json();
}

/** Busca la última versión compatible de un mod en Modrinth. */
async function resolveModrinth(slug, pack) {
  const loader = pack.loader?.type;
  if (!loader || loader === 'vanilla') throw new Error(`El pack ${pack.id} es vanilla: no lleva mods.`);
  const project = await getJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(slug)}`);
  const params = new URLSearchParams({
    loaders: JSON.stringify([loader]),
    game_versions: JSON.stringify([pack.minecraft])
  });
  const versions = await getJson(`https://api.modrinth.com/v2/project/${project.id}/version?${params}`);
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

function upsert(pack, entry) {
  pack.mods = pack.mods || [];
  const i = pack.mods.findIndex((m) => (entry.modrinth && m.modrinth === entry.modrinth) || m.file === entry.file);
  if (i >= 0) pack.mods[i] = entry; else pack.mods.push(entry);
  pack.mods.sort((a, b) => a.name.localeCompare(b.name));
}

async function add(packId, slugs) {
  const data = read();
  const pack = findPack(data, packId);
  const seen = new Set();
  const queue = [...slugs];
  while (queue.length) {
    const slug = queue.shift();
    if (seen.has(slug)) continue;
    seen.add(slug);
    const { entry, deps, projectId } = await resolveModrinth(slug, pack);
    seen.add(projectId);
    upsert(pack, entry);
    console.log(`✔ ${entry.name} ${entry.version}`);
    for (const dep of deps) if (!seen.has(dep)) { console.log('  ↳ dependencia requerida'); queue.push(dep); }
  }
  write(data);
}

async function addUrl(packId, url, name) {
  const data = read();
  const pack = findPack(data, packId);
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const file = decodeURIComponent(new URL(url).pathname.split('/').pop());
  const entry = { name: name || file.replace(/\.jar$/i, ''), file, url, sha1: crypto.createHash('sha1').update(buf).digest('hex') };
  upsert(pack, entry);
  write(data);
  console.log(`✔ ${entry.name} (${(buf.length / 1024).toFixed(0)} KB)`);
}

async function update(packId) {
  const data = read();
  const pack = findPack(data, packId);
  for (const mod of pack.mods || []) {
    if (!mod.modrinth) { console.log(`- ${mod.name}: no es de Modrinth, se deja igual`); continue; }
    const { entry } = await resolveModrinth(mod.modrinth, pack);
    console.log(entry.version === mod.version ? `= ${mod.name} ${mod.version}` : `↑ ${mod.name} ${mod.version} → ${entry.version}`);
    upsert(pack, entry);
  }
  write(data);
}

function remove(packId, name) {
  const data = read();
  const pack = findPack(data, packId);
  const before = (pack.mods || []).length;
  const q = name.toLowerCase();
  pack.mods = (pack.mods || []).filter((m) => ![m.modrinth, m.name, m.file].some((v) => v && v.toLowerCase() === q));
  write(data);
  console.log(before === pack.mods.length ? `No se encontró "${name}".` : `✔ Quitado ${name}`);
}

function list() {
  for (const p of read().packs) {
    console.log(`${p.id}  —  ${p.name}  (${p.minecraft} ${p.loader?.type || 'vanilla'}, ${(p.mods || []).length} mods)`);
  }
}

const [cmd, ...args] = process.argv.slice(2);
const commands = {
  add: () => add(args[0], args.slice(1)),
  'add-url': () => addUrl(args[0], args[1], args.slice(2).join(' ')),
  update: () => update(args[0]),
  remove: () => remove(args[0], args[1]),
  list
};

if (!commands[cmd]) {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 11).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(1);
}
Promise.resolve(commands[cmd]()).catch((e) => { console.error('✖ ' + e.message); process.exit(1); });
