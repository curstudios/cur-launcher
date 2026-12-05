# CUR Studios Launcher — contexto para Claude

Launcher de Minecraft (Electron) para la comunidad de Discord de CUR Studios. El objetivo es que los jugadores instalen una sola cosa, elijan el server y pulsen Jugar, sin preguntar en Discord por mods ni compatibilidad. El dueño publica servers nuevos editando `packs/packs.json`.

## Decisiones ya tomadas (no reabrir)
- Loaders: Fabric, Forge y Vanilla. NeoForge no.
- Login: Microsoft (premium, con `msmc`) y sin premium (solo nombre, UUID OfflinePlayer v3).
- Jugar **no** se conecta directo al server: solo abre el juego. La IP se muestra con un botón Copiar.
- Hosting en GitHub, repo público `curstudios/cur-launcher`: la lista de packs se lee de `main/packs/packs.json` (raw) y los instaladores se publican en Releases (auto-update con electron-updater).
- Todo texto visible (interfaz, errores, README) va en **español neutro con "tú"**. Nada de voseo (jugá, podés, tocá, acá). Para botones se dice "pulsa". Las respuestas al usuario también en español neutro.
- Diseño: grafito neutro, un solo acento (`accentColor`, verde #3ddc84) solo en Jugar y la selección. Cada server tiene un paisaje de bloques dibujado en código (`src/renderer/scene.js`) salvo que el pack defina `background`/`icon`. Animaciones cortas con una sola curva (`cubic-bezier(0.22, 1, 0.36, 1)`), respeta reducir movimiento.

## Comandos
- `npm install`, y si falta el binario de Electron: `node node_modules/electron/install.js`
- `npm start`: abre el launcher en modo desarrollo
- `npm run dist`: genera `dist/CUR-Studios-Launcher-Setup-<versión>.exe`
- `$env:GH_TOKEN = "..."; npm run release`: publica un borrador de Release en GitHub
- `npm run packs -- add <packId> <slugs de Modrinth...>` / `add-url` / `update` / `remove` / `list`: edita `packs/packs.json`

## Estructura
- `src/main/main.js`: ventana, IPC, ajustes, auto-update
- `src/main/auth.js`: cuentas; el refresh token de Microsoft se guarda cifrado con `safeStorage`
- `src/main/skins.js`: API de skins/capas de Mojang y galería local
- `src/main/game.js`, `packs.js`, `java.js`, `download.js`: Java automático (Adoptium), loaders, sincronización de mods con sha1, lanzamiento con minecraft-launcher-core
- `src/renderer/`: interfaz (`app.js`, `skin.js`, `scene.js`, `styles.css`). CSP estricta: sin estilos ni scripts inline, el contenido remoto se inserta con `textContent`.
- `tools/packs-tool.js`: herramienta de línea de comandos para packs
- Datos del usuario: `%APPDATA%\CUR Studios Launcher\` (minecraft, instances, runtime, skins, account.json, settings.json)

## Estado y pendientes
- Probado de punta a punta: Fabric 1.20.1, Forge 1.20.1 (47.3.0) y Vanilla 1.21.4 con cuenta sin premium. Login Microsoft funciona.
- Pendiente de probar con cuenta real: subir skin, volver a la de defecto y cambiar capa (las llamadas se probaron contra un servidor simulado).
- Problema abierto: una vez el token de Microsoft guardado no se pudo descifrar (`safeStorage.decryptString` falló) y no se reprodujo. Ahora, si no se puede leer, el launcher pide iniciar sesión de nuevo. Si se repite, investigar.
- Faltan datos reales: IPs de los servers en `packs/packs.json` (son de ejemplo, `*.tuserver.com`), `discordUrl` en `launcher.config.json` y el logo en `build/icon.png`.
- Idea propuesta, no hecha: un panel de administración (`npm run admin`) para editar packs con formulario, buscador de Modrinth, subida de imágenes y botón Publicar a GitHub.
