# CUR Studios Launcher — contexto para Claude

Launcher de Minecraft (Electron) para la comunidad de Discord de CUR Studios. El objetivo es que los jugadores instalen una sola cosa, elijan el server y pulsen Jugar, sin preguntar en Discord por mods ni compatibilidad. El dueño publica servers nuevos editando `packs/packs.json`.

## Decisiones ya tomadas (no reabrir)
- Loaders: Fabric, Forge y Vanilla. NeoForge no.
- Login: Microsoft (premium, con `msmc`) y sin premium (solo nombre, UUID OfflinePlayer v3).
- Jugar **no** se conecta directo al server: solo abre el juego. La IP se muestra con un botón Copiar, y además el launcher la deja ya agregada en Multijugador (`src/main/servers.js` escribe `servers.dat` de la instancia al jugar, para cualquier pack con `server.address`; solo la primera vez por IP, así que si el jugador la borra no vuelve, y si la IP cambia reemplaza la anterior; guarda `servers.dat.cur-backup`; nunca bloquea el juego).
- Hosting en GitHub, repo público `curstudios/cur-launcher`: la lista de packs se lee de `main/packs/packs.json` (raw) y los instaladores se publican en Releases (auto-update con electron-updater).
- Todo texto visible (interfaz, errores, README) va en **español neutro con "tú"**. Nada de voseo (jugá, podés, tocá, acá). Para botones se dice "pulsa". Las respuestas al usuario también en español neutro.
- Diseño: grafito neutro, un solo acento (`accentColor`, blanco #ffffff) solo en Jugar y la selección. Logo de CUR Studios: fuente en `build/logo-source.jpg`, ícono de la app en `build/icon.png` (512×512) y marca de la barra de título en `src/renderer/logo.png`. Cada server tiene un paisaje de bloques dibujado en código (`src/renderer/scene.js`) salvo que el pack defina `background`/`icon`. Con `logo` (PNG transparente) se muestra la imagen en vez del nombre en la cabecera. Animaciones cortas con una sola curva (`cubic-bezier(0.22, 1, 0.36, 1)`), respeta reducir movimiento.

## Comandos
- `npm install`, y si falta el binario de Electron: `node node_modules/electron/install.js`
- `npm start`: abre el launcher en modo desarrollo
- `npm run dist`: genera `dist/CUR-Studios-Launcher-Setup-<versión>.exe`
- `$env:GH_TOKEN = "..."; npm run release`: `tools/release.js` crea el Release (publicado, no borrador) y luego corre electron-builder. Así se evita la carrera de electron-builder, que sube .exe y .blockmap en paralelo y ambos intentan crear el Release ("Published releases must have a valid tag"). Re-ejecutarlo completa un Release a medias.
- `npm run admin`: panel de administración de packs (Electron aparte en `tools/admin/`, no va en el instalador)
- `npm run packs -- add <packId> <slugs de Modrinth...>` / `add-url` / `update` / `remove` / `list`: edita `packs/packs.json`

## Estructura
- `src/main/main.js`: ventana, IPC, ajustes, auto-update (busca al abrir y cada 30 min, descarga solo; el renderer muestra una tarjeta "Actualizar ahora" en la barra lateral y el estado en Ajustes; bloqueado mientras el juego está abierto; si no se pulsa, se instala al cerrar)
- `src/main/auth.js`: cuentas; el refresh token de Microsoft se guarda cifrado con `safeStorage`
- `src/main/discord.js`: Rich Presence por IPC local (pipe discord-ipc-N, sin dependencias). «Jugando a X» es el nombre de la aplicación de Discord: el launcher usa `config.discord.clientId` y al jugar cambia a `pack.discordAppId` si existe (si no, usa la del launcher con el nombre del pack en `details`). Imágenes por URL https (`config.discord.image`, `pack.icon`). Sin botones (decisión del dueño). Líneas: menú «En el menú»/«Viendo <pack>» (pack elegido = `lastPack`), preparando «Preparando <pack>», jugando «Minecraft X · Loader»/`pack.discordText` o «N mods». Ajuste `discordPresence`.
- `src/main/skins.js`: API de skins/capas de Mojang y galería local
- Botón principal: «Descargar» si el pack no está instalado en el equipo (instala Java, loader y mods con `installPack`, sin abrir el juego; marca `.cur-installed` en la instancia, y una instancia con `launcher-log.txt` cuenta como instalada); «Jugar» después. Antes de abrir el juego sale un aviso (el launcher se oculta y vuelve solo), con casilla `skipLaunchNotice`. La primera vez se crea `options.txt` con `lang:es_es` solo si no existía. 
- `src/main/game.js`, `packs.js`, `java.js`, `download.js`: Java automático (Adoptium), loaders, sincronización de mods con sha1, lanzamiento con minecraft-launcher-core
- `src/renderer/`: interfaz (con dos desplegables bajo las novedades: «Mods incluidos» y «Shaders y texturas», este último sale de `pack.files` en `shaderpacks/`/`resourcepacks/`) (`app.js`, `skin.js`, `scene.js`, `styles.css`). El visor de skins es 3D con skinview3d (incluye three.js), copiado en `src/renderer/vendor/skinview3d.bundle.js` (devDependency `skinview3d` solo para actualizar esa copia). Skin, modelo y capa se previsualizan en el modelo y se guardan juntos con "Guardar en mi cuenta"; el perfil de Mojang se guarda en memoria para reabrir el modal al instante. CSP estricta: sin estilos ni scripts inline, el contenido remoto se inserta con `textContent`.
- `tools/admin/`: panel de admin. Edita `packs/packs.json`, guarda imágenes en `packs/images/<id>-<icon|logo|background>-<hash>.<ext>` (URL raw de GitHub, el hash evita caché vieja; las que nadie usa se borran al guardar) y publica con `git commit -- packs` + `git push` a `main`.
- `tools/hud-mod/`: mod Fabric 1.21.1 (KintsugiLand HUD) que va en el cliente (pack) Y en el server. Cliente: panel abajo a la izquierda que se desliza cada 5 min o con `/kintsugi`. Server: `/evento <texto>|quitar` y `/aviso <texto>` (solo OP, nivel 2); `config/kintsugiland_hud.json` del server guarda el evento y los ajustes (title, messages, firstDelaySeconds, everySeconds, visibleSeconds, noticeSeconds, slideInMs, slideOutMs; se crea con valores por defecto al primer arranque); se envían a cada jugador al entrar, y `/hud recargar` (OP) los relee y reenvía sin reiniciar; el aviso va a los conectados al instante. Compilar: Java 21 + Gradle 8.12, `gradle build` dentro de la carpeta; .jar en `build/libs/`, se agrega al pack por URL. Menú principal (solo cliente): dos mixins (`RotatingCubeMapMixin`, `LogoDrawerMixin`) reemplazan el panorama por `assets/kintsugiland_hud/textures/gui/menu_bg.png` (copia de la imagen de fondo del pack, 1600×900) y el logo de Minecraft por `menu_logo.png` (logo del pack); los botones no se tocan. Si cambia la imagen o el logo del pack hay que copiarlos de nuevo ahí y recompilar. Vista en un cliente de prueba (menú principal); el panel HUD no se ha visto en pantalla ni se probó en un server.
- `tools/modrinth.js`: búsqueda y resolución de mods de Modrinth (y de shaders/texturas con `searchExtras`/`resolveExtra`, que van en `pack.files` bajo `shaderpacks/` o `resourcepacks/`), compartido por el panel y `packs-tool.js`
- `tools/packs-tool.js`: herramienta de línea de comandos para packs
- Datos del usuario: `%APPDATA%\CUR Studios Launcher\` (minecraft, instances, runtime, skins, account.json, settings.json)

## Estado y pendientes
- Probado de punta a punta: Fabric 1.20.1, Forge 1.20.1 (47.3.0) y Vanilla 1.21.4 con cuenta sin premium. Login Microsoft funciona.
- Pendiente de probar con cuenta real: subir skin, volver a la de defecto y cambiar capa (las llamadas se probaron contra un servidor simulado).
- Problema abierto: una vez el token de Microsoft guardado no se pudo descifrar (`safeStorage.decryptString` falló) y no se reprodujo. Ahora, si no se puede leer, el launcher pide iniciar sesión de nuevo. Si se repite, investigar.
- Faltan datos reales: IPs de los servers en `packs/packs.json` (son de ejemplo, `*.tuserver.com`), `discordUrl` en `launcher.config.json` y el logo en `build/icon.png`.
- Panel de administración hecho (`npm run admin`). Falta probar Publicar con la cuenta real de GitHub.
