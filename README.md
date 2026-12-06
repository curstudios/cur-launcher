# CUR Studios Launcher

Launcher de Minecraft para la comunidad. Los jugadores lo instalan una vez, eligen el server y pulsan **Jugar**. El launcher se encarga del resto:

- Descarga **Java** (la versión correcta para cada versión de Minecraft).
- Instala **Minecraft** y el mod loader (**Fabric**, **Forge** o **Vanilla**).
- Deja la carpeta de mods **exactamente igual** a la del pack: descarga lo que falta, actualiza lo que cambió y borra lo que sobra (así nadie entra con mods incompatibles).
- Cada pack tiene su propia carpeta (mundos, configs y opciones separados).
- Login con **Microsoft** (premium) o **sin premium** (solo nombre).
- Se **actualiza solo** cuando publicas una versión nueva.

La lista de packs vive en un archivo `packs.json` en GitHub. **Cuando agregas o cambias un pack, todos lo ven la próxima vez que abran el launcher, sin reinstalar nada.**

---

## 1. Configuración inicial (una sola vez)

### a) Lista de packs
La lista de packs vive en este mismo repo, en [`packs/packs.json`](packs/packs.json). El launcher la lee desde:
`https://raw.githubusercontent.com/curstudios/cur-launcher/main/packs/packs.json`

Cada vez que subes un cambio de ese archivo a la rama `main`, los jugadores lo ven la próxima vez que abren el launcher. El repo tiene que ser **público** para que esto funcione.

### b) `launcher.config.json`
```json
{
  "name": "CUR Studios Launcher",
  "packsUrl": "https://raw.githubusercontent.com/curstudios/cur-launcher/main/packs/packs.json",
  "localPacksFile": "packs/packs.json",
  "discordUrl": "https://discord.gg/TU_INVITACION",
  "accentColor": "#ffffff",
  "discord": {
    "clientId": "",
    "image": "https://raw.githubusercontent.com/curstudios/cur-launcher/main/build/icon.png"
  }
}
```
`accentColor` es el color principal de la interfaz. El ícono de la app está en `build/icon.png` (512×512) y la marca pequeña de la barra de título en `src/renderer/logo.png`; ambos salen del logo original `build/logo-source.jpg`.

### c) Discord Rich Presence
Si el jugador tiene Discord de escritorio abierto, su perfil muestra:

| Momento | Jugando a… | Línea 1 | Línea 2 |
|---|---|---|---|
| En el launcher | CUR Studios Launcher | En el menú | Viendo <pack elegido> |
| Preparando el juego | CUR Studios Launcher | Preparando <pack> | Descargando y verificando archivos |
| Dentro de un pack | <nombre del pack> | Minecraft 1.21.1 · Fabric | Texto extra del pack, o «5 mods» |

Dentro del pack se ve su ícono cuadrado en grande, el logo del launcher en pequeño y el tiempo jugado. El **texto extra** se pone en el panel de admin → **Discord** (por ejemplo «Temporada 2 · Evento de Navidad»).

Discord siempre muestra «Jugando a» con el **nombre de la aplicación de Discord**, así que hace falta una aplicación por nombre:
1. En https://discord.com/developers/applications pulsa **New Application** y ponle el nombre exacto (`CUR Studios Launcher`, `KintsugiLand Rebirth`…).
2. Copia el **Application ID** (no es secreto).
3. El del launcher va en `launcher.config.json` → `discord.clientId` (requiere publicar una versión del launcher). El de cada pack va en el panel de admin → **Discord** (se publica con el pack, sin versión nueva).

Un pack sin aplicación propia muestra «Jugando a CUR Studios Launcher» con el nombre del pack debajo. Las imágenes salen de las URLs (`discord.image` y el ícono de cada pack): no hace falta subirlas a Discord. El jugador puede desactivarlo en **Ajustes**.

### d) Actualizaciones automáticas
En `package.json`, `build.publish` ya apunta a `curstudios/cur-launcher`. Los instaladores se publican en los Releases de este repo.

El launcher busca una versión nueva al abrirse y cada 30 minutos mientras está abierto, y la descarga solo. Cuando está lista:
- En la barra lateral aparece **Versión X lista** con el botón **Actualizar ahora**: se instala en unos segundos y el launcher se vuelve a abrir.
- Si el jugador no la pulsa, se instala sola la próxima vez que cierre el launcher.
- Mientras Minecraft está abierto no se puede actualizar (el botón se desactiva hasta cerrar el juego).
- En **Ajustes** se ve la versión instalada y el botón **Buscar actualizaciones**.

---

## 2. Probar y compilar

```powershell
npm install
```
```powershell
npm start
```
Para generar el instalador `.exe` (queda en `dist/`):
```powershell
npm run dist
```

### Publicar una versión (con auto-update)
1. Sube el número en `package.json` → `"version": "1.0.1"`.
2. Crea un token de GitHub (Settings → Developer settings → Personal access tokens → Tokens (classic)) con permiso `public_repo` y ejecuta:
```powershell
$env:GH_TOKEN = "tu_token"; npm run release
```
3. La versión queda publicada en GitHub → Releases. Los launchers instalados se actualizan solos.

`npm run release` (`tools/release.js`) exige que tu commit ya esté en GitHub, crea el Release y después sube el instalador y `latest.yml`. Si algo falla a mitad, vuelve a ejecutarlo: completa lo que falte.

El enlace que compartes en Discord es el instalador del último release:
`https://github.com/curstudios/cur-launcher/releases/latest`

> Windows SmartScreen puede mostrar "Windows protegió su PC" porque el instalador no está firmado. Los jugadores pulsan **Más información → Ejecutar de todas formas**. Para quitarlo hace falta un certificado de firma de código (pago).

---

## 3. Administrar packs

### Panel de administración (lo más fácil)
```powershell
npm run admin
```
Abre una ventana para editar los packs sin tocar el JSON:

- **Packs**: crea, duplica, elimina y reordena (el orden es el mismo que ven los jugadores).
- **Datos**: nombre, descripción, estado (Nuevo / Mantenimiento), versión de Minecraft, loader, RAM recomendada y dirección del server. Las versiones de Minecraft, Fabric y Forge se sugieren solas.
- **Imágenes**: elige un ícono, un logo (PNG transparente que reemplaza el nombre en grande) y un fondo desde tu PC. Se guardan en `packs/images/` y se publican junto con el pack.
- **Mods**: búscalos en Modrinth y pulsa **Agregar**: elige la versión compatible y suma las dependencias obligatorias. **Actualizar todos** los pasa a su última versión (o a la nueva versión de Minecraft si la cambiaste). Los que no están en Modrinth se agregan **por URL**.
- **Novedades**: las entradas que aparecen en el launcher bajo "Novedades".
- **Guardar** (Ctrl+S) escribe `packs/packs.json`. **Publicar** hace commit y push de la carpeta `packs/` a `main`: los jugadores lo ven la próxima vez que abran el launcher.

Necesita Git instalado y una sesión con permiso para subir a `curstudios/cur-launcher` (la primera vez, Git para Windows abre el navegador para iniciar sesión en GitHub). Si alguien publicó desde otra PC, el panel avisa y ofrece **Traer cambios**.

### Formato de un pack
```json
{
  "id": "survival-t2",
  "name": "Survival Temporada 2",
  "description": "Texto corto que se ve arriba.",
  "status": "new",
  "version": "1.0.0",
  "minecraft": "1.20.1",
  "loader": { "type": "fabric" },
  "server": { "address": "play.tuserver.com" },
  "memory": { "recommended": 4096 },
  "icon": "https://.../icono.png",
  "logo": "https://.../logo.png",
  "background": "https://.../fondo.jpg",
  "changelog": [
    { "title": "Abre la Temporada 2", "date": "2026-12-04", "notes": ["Mapa nuevo", "Se agregó Create"] }
  ],
  "mods": [],
  "files": []
}
```

| Campo | Qué hace |
|---|---|
| `id` | Identificador único, sin espacios. **No lo cambies** una vez publicado (es el nombre de la carpeta del pack). |
| `status` | `"new"` muestra el cartel **NUEVO**; `"maintenance"` bloquea el botón JUGAR; sin valor = normal. |
| `loader` | `{ "type": "vanilla" }`, `{ "type": "fabric" }` (usa el último estable, o fíjalo con `"version"`) o `{ "type": "forge", "version": "47.3.0" }` (obligatorio). |
| `server.address` | Se muestra con un botón **Copiar** y el launcher la agrega sola a la lista de Multijugador de la instancia, la primera vez para cada IP (si el jugador la borra no vuelve; si cambias la IP, reemplaza la anterior). |
| `memory.recommended` | RAM en MB que se usa si el jugador deja la RAM en "Automático". |
| `icon`, `background` | Imágenes (URLs `https://`). |
| `logo` | PNG con fondo transparente que reemplaza el nombre en grande sobre el fondo. Si no carga, se muestra el nombre. |
| `files` | Archivos extra, como configs: `{ "path": "config/x.json", "url": "...", "sha1": "..." }`. Se instalan una sola vez. Con `"overwrite": true` se reemplazan siempre. |

El panel de admin tiene la sección **Shaders y texturas**: busca en Modrinth, agrega o quita paquetes y los guarda en `files` como `shaderpacks/<archivo>.zip` o `resourcepacks/<archivo>.zip` (con `name`, `modrinth`, `version` y `kind` solo para mostrarlos en el panel). Los shaders necesitan Iris en Fabric; el panel avisa si falta y lo agrega con un botón. Los jugadores los activan ellos en el juego.
| `discordAppId` | Application ID de Discord para mostrar «Jugando a <nombre del pack>» (ver 1.c). |
| `discordText` | Segunda línea en Discord mientras se juega el pack (2 a 128 caracteres). Sin ella se muestra la cantidad de mods. |
| `allowUserMods` | `true` permite que el jugador agregue sus propios mods (por defecto se borran). |

### Agregar mods desde la línea de comandos
Si prefieres la terminal en vez del panel, usa el nombre que aparece en la URL del mod (`modrinth.com/mod/`**`sodium`**). La herramienta busca la versión compatible con el Minecraft y el loader del pack, calcula el hash y agrega también las dependencias obligatorias:
```powershell
npm run packs -- add survival-t1 sodium lithium iris
```
Otros comandos:
```powershell
npm run packs -- list
```
```powershell
npm run packs -- update survival-t1
```
```powershell
npm run packs -- remove survival-t1 iris
```
Para un mod que no está en Modrinth (por ejemplo uno de CurseForge o propio), sube el `.jar` a un Release de este repo y agrégalo por URL:
```powershell
npm run packs -- add-url survival-t1 https://github.com/curstudios/cur-launcher/releases/download/mods/mimod-1.0.jar "Mi Mod"
```

Después **sube el `packs.json` actualizado a GitHub** (rama `main`). Así los jugadores lo reciben al abrir el launcher.

### Flujo típico: "ya está disponible el nuevo server"
1. `npm run admin` y pulsa **+** para crear el pack (sale con estado **Nuevo**).
2. Completa los datos, busca y agrega los mods, elige ícono y fondo.
3. Pulsa **Publicar**.
4. En Discord: *"Abran el launcher, ya está el server nuevo"*.

---

## 4. Login con Microsoft

El login premium usa la librería `msmc` con su configuración por defecto. Si más adelante quieres usar tu propia app de Azure, regístrala en Azure Portal y pide acceso a la API de Minecraft con el formulario de Mojang. Mientras tanto, el modo **sin premium** solo funciona en servers con `online-mode=false`.

### Skins
Con cuenta de Microsoft, el botón **Skin** de la barra lateral permite:
- Ver la skin en 3D (arrastra para girarla, rueda del ratón para acercar), con su capa.
- Elegir o arrastrar un `.png` de 64×64 y probarlo en el modelo (clásico o slim) antes de guardarlo.
- Cambiar la capa entre las que tiene la cuenta: se ve al instante en el modelo y se guarda con **Guardar en mi cuenta**, junto con la skin.
- Volver a la skin por defecto de Minecraft.
- Guardar skins en una galería local para cambiar entre ellas con un clic.

Al abrirlo, la skin y las capas se descargan de Mojang (lo indica la vista previa); la siguiente vez en la misma sesión aparecen al instante.

El cambio se hace en la cuenta de Mojang, así que se ve en cualquier server premium. Las cuentas sin premium no tienen skin en Mojang: para ellas conviene instalar **SkinsRestorer** en el server (`/skin <nombre>`).

---

## 5. Dónde guarda las cosas

`%APPDATA%\CUR Studios Launcher\`
- `minecraft\`: versiones, librerías y recursos compartidos.
- `instances\<id-del-pack>\`: mundos, mods, configs y `launcher-log.txt` de cada pack.
- `runtime\`: Java descargado.
- `skins\`: la galería de skins guardadas.

Si un jugador tiene un error, el launcher le muestra un botón **Copiar error** para pegarlo en el Discord. El log completo está en `instances\<pack>\launcher-log.txt`.

---

## Estructura del proyecto
```
launcher.config.json   URL de packs, Discord, color
packs/packs.json       Lista de packs (la copia que se sube a GitHub)
packs/images/          Íconos y fondos de los packs (los sube el panel)
tools/admin/           Panel de administración (npm run admin)
tools/hud-mod/         Mod de cliente con el panel de evento y avisos (se compila con Gradle)
tools/packs-tool.js    Herramienta de línea de comandos para mods
tools/modrinth.js      Búsqueda y resolución de mods (compartido)
src/main/              Proceso principal: Java, loaders, mods, login, lanzamiento
src/renderer/          Interfaz
src/preload.js         Puente seguro entre interfaz y proceso principal
build/icon.png         Ícono
```
