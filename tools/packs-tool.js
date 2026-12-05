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
const { resolveWithDeps, resolveModrinth, entryFromUrl, upsert } = require('./modrinth');

const FILE = path.join(__dirname, '..', 'packs', 'packs.json');

const read = () => JSON.parse(fs.readFileSync(FILE, 'utf8'));
const write = (data) => fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');

function findPack(data, id) {
  const pack = data.packs.find((p) => p.id === id);
  if (!pack) throw new Error(`No existe el pack "${id}". Packs: ${data.packs.map((p) => p.id).join(', ')}`);
  return pack;
}

async function add(packId, slugs) {
  const data = read();
  const pack = findPack(data, packId);
  const results = await resolveWithDeps(slugs, pack, (entry, dep) => {
    console.log(`${dep ? '  ↳ dependencia requerida: ' : '✔ '}${entry.name} ${entry.version}`);
  });
  for (const { entry } of results) upsert(pack, entry);
  write(data);
}

async function addUrl(packId, url, name) {
  const data = read();
  const pack = findPack(data, packId);
  const { entry, size } = await entryFromUrl(url, name);
  upsert(pack, entry);
  write(data);
  console.log(`✔ ${entry.name} (${(size / 1024).toFixed(0)} KB)`);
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
