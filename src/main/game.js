// Arma todo lo necesario y lanza Minecraft con minecraft-launcher-core.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { Client } = require('minecraft-launcher-core');
const { ensureJava } = require('./java');
const { prepareLoader, syncInstance } = require('./packs');
const { ensureServerEntry } = require('./servers');

const MCLC_STAGES = {
  assets: 'Descargando recursos del juego…',
  'assets-copy': 'Copiando recursos…',
  natives: 'Descargando librerías nativas…',
  classes: 'Descargando librerías…',
  'classes-custom': 'Descargando librerías del mod loader…',
  'classes-maven-custom': 'Descargando librerías del mod loader…',
  'version-jar': 'Descargando Minecraft…',
  'forge-installer': 'Instalando Forge…'
};

/**
 * @param {object} opts
 * @param {object} opts.pack           pack de packs.json
 * @param {object} opts.paths          { root, instances, runtime }
 * @param {object} opts.authorization  objeto de cuenta para MCLC
 * @param {number} opts.memoryMb       RAM máxima
 * @param {(p:object)=>void} opts.onProgress
 * @param {(code:number, log:string)=>void} opts.onExit
 */
async function launchPack({ pack, paths, authorization, memoryMb, onProgress, onStarted, onExit }) {
  const gameDir = path.join(paths.instances, pack.id);
  await fsp.mkdir(gameDir, { recursive: true });

  const javaPath = await ensureJava(pack.minecraft, paths.runtime, onProgress);
  const loaderOpts = await prepareLoader(pack, paths.root, onProgress);
  await syncInstance(pack, gameDir, onProgress);
  await ensureServerEntry(gameDir, pack);

  onProgress({ stage: 'Preparando Minecraft…' });

  const logFile = path.join(gameDir, 'launcher-log.txt');
  const logStream = fs.createWriteStream(logFile, { flags: 'w' });
  const recent = [];
  const log = (line) => {
    logStream.write(line + '\n');
    recent.push(line);
    if (recent.length > 80) recent.shift();
  };

  const minMb = Math.min(1024, memoryMb);
  const client = new Client();
  client.on('debug', (l) => log(String(l)));
  let announcedBoot = false;
  client.on('data', (l) => {
    const text = String(l);
    log(text.trimEnd());
    if (started) return;
    // Cuando el juego empieza a escribir su propio log, ya arrancó.
    if (/\[(main|Render thread)\/INFO\]|Setting user:/i.test(text)) return markStarted();
    if (!announcedBoot) {
      announcedBoot = true;
      onProgress({
        stage: pack.loader?.type === 'forge'
          ? 'Instalando Forge (la primera vez puede tardar unos minutos)…'
          : 'Iniciando Minecraft…'
      });
    }
  });
  client.on('progress', (e) => {
    onProgress({ stage: MCLC_STAGES[e.type] || 'Descargando archivos del juego…', current: e.task, total: e.total });
  });

  let started = false;
  const markStarted = () => {
    if (started) return;
    started = true;
    onStarted();
  };

  const proc = await client.launch({
    root: paths.root,
    javaPath,
    authorization,
    memory: { max: `${memoryMb}M`, min: `${minMb}M` },
    ...loaderOpts,
    overrides: { gameDirectory: gameDir, detached: false, maxSockets: 8 }
  });

  if (!proc) {
    logStream.end();
    throw new Error(`Minecraft no pudo iniciar. Revisa el log: ${logFile}\n\n${recent.slice(-6).join('\n')}`);
  }

  proc.on('close', (code) => {
    logStream.end();
    onExit(code ?? 0, code ? recent.slice(-15).join('\n') : '', logFile);
  });
  // Por si el juego no imprime nada reconocible, considerarlo iniciado igual tras un rato.
  const fallback = setTimeout(markStarted, 180000);
  proc.on('close', () => clearTimeout(fallback));
  return proc;
}

module.exports = { launchPack };
