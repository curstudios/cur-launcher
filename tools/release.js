#!/usr/bin/env node
// Publica la versión de package.json en GitHub Releases: `npm run release`.
//
// electron-builder sube el instalador y el .blockmap en paralelo, y si el Release no existe
// los dos intentan crearlo a la vez: uno falla con "Published releases must have a valid tag"
// y la subida queda a medias (sin el .exe ni latest.yml). Por eso este script crea el Release
// primero y después deja que electron-builder suba los archivos.
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const { owner, repo } = pkg.build.publish;
const version = pkg.version;
const tag = `v${version}`;
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const API = `https://api.github.com/repos/${owner}/${repo}`;
const NEEDED = [`CUR-Studios-Launcher-Setup-${version}.exe`, 'latest.yml'];

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

async function gh(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'cur-studios-launcher-release',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 404) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) fail('GitHub rechazó el token (401). Revisa que esté bien copiado y que no haya vencido.');
    if (res.status === 403) fail('El token no tiene permiso para publicar (403). Necesita el permiso public_repo.');
    fail(`GitHub respondió ${res.status}: ${data.message || ''} ${JSON.stringify(data.errors || '')}`);
  }
  return data;
}

async function main() {
  if (!token) {
    fail('Falta el token de GitHub. Ejecuta:\n\n  $env:GH_TOKEN = "ghp_tu_token"; npm run release');
  }

  // Lo publicado tiene que coincidir con lo que hay en GitHub.
  if (git('status', '--porcelain', '--untracked-files=no')) fail('Hay cambios sin commit. Haz commit antes de publicar.');
  const head = git('rev-parse', 'HEAD');
  try { git('fetch', '--quiet'); } catch { /* sin red: lo detecta la API más abajo */ }
  let upstream = '';
  try { upstream = git('rev-parse', '@{u}'); } catch { fail('La rama no tiene una rama remota. Haz push primero.'); }
  if (head !== upstream) fail('Tu commit no está en GitHub (o GitHub tiene cambios que no tienes). Haz push o pull antes de publicar.');

  let release = await gh('GET', `${API}/releases/tags/${tag}`);
  if (release) {
    const have = new Set(release.assets.map((a) => a.name));
    if (NEEDED.every((n) => have.has(n))) {
      console.log(`✔ La versión ${version} ya está publicada y completa. Para publicar otra, sube "version" en package.json.`);
      return;
    }
    const ageHours = (Date.now() - new Date(release.published_at || release.created_at)) / 3600000;
    if (!release.draft && ageHours > 2) {
      // electron-builder no sube archivos a un Release publicado hace más de 2 horas.
      fail(`El Release ${tag} está incompleto y se publicó hace más de 2 horas. Bórralo en GitHub (y la etiqueta ${tag}) y vuelve a ejecutar npm run release.`);
    }
    console.log(`• El Release ${tag} ya existe pero le faltan archivos: se completan ahora.`);
  } else {
    console.log(`• Creando el Release ${tag}…`);
    release = await gh('POST', `${API}/releases`, { tag_name: tag, target_commitish: head, name: version, draft: false });
  }

  const cli = path.join(ROOT, 'node_modules', 'electron-builder', 'cli.js');
  const run = spawnSync(process.execPath, [cli, '--win', '--publish', 'always'], { cwd: ROOT, stdio: 'inherit' });
  if (run.status !== 0) fail('electron-builder falló (mira el error de arriba). Puedes volver a ejecutar npm run release: completa lo que falte.');

  const final = await gh('GET', `${API}/releases/tags/${tag}`);
  const have = new Set((final?.assets || []).map((a) => a.name));
  const missing = NEEDED.filter((n) => !have.has(n));
  if (missing.length) fail(`El Release quedó sin: ${missing.join(', ')}. Vuelve a ejecutar npm run release.`);
  console.log(`\n✔ Versión ${version} publicada: ${final.html_url}\n  Los launchers instalados la descargan solos.`);
}

main().catch((e) => fail(e.message));
