// Descarga automática de Java (Eclipse Temurin / Adoptium) según la versión de Minecraft.
const fsp = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { download, exists, fetchJson } = require('./download');

const execFileAsync = promisify(execFile);

const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

/** Lee de Mojang qué versión de Java pide cada versión de Minecraft. */
async function requiredJavaMajor(mcVersion) {
  const manifest = await fetchJson(VERSION_MANIFEST);
  const entry = manifest.versions.find((v) => v.id === mcVersion);
  if (!entry) throw new Error(`Minecraft ${mcVersion} no existe en el manifiesto de Mojang.`);
  const versionJson = await fetchJson(entry.url);
  const major = versionJson.javaVersion?.majorVersion ?? 8;
  return major === 16 ? 17 : major; // Java 16 ya no se distribuye; 17 funciona para 1.17.
}

function platform() {
  const os = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform];
  const arch = { x64: 'x64', arm64: 'aarch64' }[process.arch] ?? 'x64';
  return { os, arch };
}

function javaBinary(home) {
  if (process.platform === 'win32') return path.join(home, 'bin', 'javaw.exe');
  if (process.platform === 'darwin') return path.join(home, 'Contents', 'Home', 'bin', 'java');
  return path.join(home, 'bin', 'java');
}

async function extract(archive, destDir) {
  await fsp.mkdir(destDir, { recursive: true });
  // tar viene con Windows 10+, macOS y Linux, y en Windows también abre .zip.
  const tar = process.platform === 'win32'
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
  await execFileAsync(tar, ['-xf', archive, '-C', destDir]);
}

/**
 * Devuelve la ruta al ejecutable de Java adecuado, descargándolo si hace falta.
 * @param {string} runtimeDir carpeta donde se guardan los Java descargados
 */
async function ensureJava(mcVersion, runtimeDir, onProgress = () => {}) {
  const major = await requiredJavaMajor(mcVersion);
  const home = path.join(runtimeDir, `java-${major}`);
  const marker = path.join(home, '.ready');

  if (await exists(marker)) {
    const bin = await fsp.readFile(marker, 'utf8');
    if (await exists(bin)) return bin;
  }

  onProgress({ stage: `Descargando Java ${major}…` });
  const { os, arch } = platform();
  const api = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=${arch}&image_type=jre&os=${os}&vendor=eclipse`;
  let assets = await fetchJson(api);
  if (!assets.length) {
    // Algunas versiones no tienen JRE para cierta plataforma: usar JDK.
    assets = await fetchJson(api.replace('image_type=jre', 'image_type=jdk'));
  }
  if (!assets.length) throw new Error(`No se encontró Java ${major} para ${os}/${arch}.`);

  const pkg = assets[0].binary.package;
  const archive = path.join(runtimeDir, pkg.name);
  await download(pkg.link, archive, { sha256: pkg.checksum });

  onProgress({ stage: `Instalando Java ${major}…` });
  await fsp.rm(home, { recursive: true, force: true });
  const tmpDir = `${home}-tmp`;
  await fsp.rm(tmpDir, { recursive: true, force: true });
  await extract(archive, tmpDir);
  const [inner] = await fsp.readdir(tmpDir);
  await fsp.rename(path.join(tmpDir, inner), home);
  await fsp.rm(tmpDir, { recursive: true, force: true });
  await fsp.rm(archive, { force: true });

  const bin = javaBinary(home);
  if (!(await exists(bin))) throw new Error('Java se descargó pero no se encontró el ejecutable.');
  await fsp.writeFile(marker, bin);
  return bin;
}

module.exports = { ensureJava, requiredJavaMajor };
