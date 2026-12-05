// Paisaje de bloques dibujado en código. Cada server tiene el suyo, siempre igual para el mismo id.
(function () {
  const COLS = 168;
  const ROWS = 72;

  const PALETTES = [
    { // noche
      sky: ['#090d18', '#0c1220', '#101829', '#141f33', '#19273f'],
      stars: true, sun: '#dfe3ea', sunY: 0.16, cloud: 'rgba(200,212,235,0.05)',
      far: '#131a26', farTop: '#1a2331',
      grass: '#2c5529', grassTop: '#386a32', dirt: '#382819', dirtDark: '#2f2115', stone: '#2a2c31', stoneDark: '#232529',
      leaf: '#1d3b1b', leafLight: '#264c22', trunk: '#33241a'
    },
    { // atardecer
      sky: ['#15131c', '#231a25', '#38222b', '#5e3330', '#934f34', '#c2773e'],
      sun: '#ffcb78', sunY: 0.5, cloud: 'rgba(255,190,140,0.08)',
      far: '#271d24', farTop: '#33252b',
      grass: '#3a5427', grassTop: '#4b6a2f', dirt: '#3f2b1d', dirtDark: '#352418', stone: '#2e2b2c', stoneDark: '#262324',
      leaf: '#283f1f', leafLight: '#324e25', trunk: '#3a2819'
    },
    { // día nublado
      sky: ['#26405e', '#2e4b6c', '#38577a', '#436488', '#527396'],
      sun: '#efe8c8', sunY: 0.2, cloud: 'rgba(235,240,248,0.16)',
      far: '#34506a', farTop: '#3e5b74',
      grass: '#457233', grassTop: '#55873d', dirt: '#4a3422', dirtDark: '#3f2c1c', stone: '#3a3d42', stoneDark: '#313338',
      leaf: '#2f5626', leafLight: '#3a682d', trunk: '#443020'
    },
    { // amanecer
      sky: ['#161d29', '#1f2b3c', '#2e4053', '#4d5f68', '#7d7c74', '#a8927a'],
      sun: '#f4d6a2', sunY: 0.46, cloud: 'rgba(240,220,200,0.08)',
      far: '#202b37', farTop: '#2a3643',
      grass: '#36592c', grassTop: '#446d35', dirt: '#3d2b1e', dirtDark: '#342418', stone: '#2d3034', stoneDark: '#25282c',
      leaf: '#24421f', leafLight: '#2d5126', trunk: '#382718'
    }
  ];

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function noise(rand, step, amp) {
    const pts = [];
    for (let i = 0; i <= Math.ceil(COLS / step) + 1; i++) pts.push(rand());
    return (x) => {
      const i = Math.floor(x / step);
      const t = (x % step) / step;
      const s = (1 - Math.cos(t * Math.PI)) / 2;
      return (pts[i] * (1 - s) + pts[i + 1] * s) * amp;
    };
  }

  const cache = new Map();

  /** Devuelve { canvas, surface } con el paisaje del id dado. */
  function scene(id, paletteIndex) {
    const key = `${id}|${paletteIndex ?? ''}`;
    if (cache.has(key)) return cache.get(key);

    const seed = hash(String(id));
    const rand = rng(seed);
    const p = PALETTES[paletteIndex ?? seed % PALETTES.length];
    const canvas = document.createElement('canvas');
    canvas.width = COLS;
    canvas.height = ROWS;
    const ctx = canvas.getContext('2d');
    const px = (x, y, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1); };

    // Cielo en franjas, como el degradé escalonado del juego.
    const skyEnd = Math.round(ROWS * 0.8);
    const band = skyEnd / p.sky.length;
    p.sky.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, Math.floor(i * band), COLS, Math.ceil(band) + 1);
    });
    ctx.fillStyle = p.sky[p.sky.length - 1];
    ctx.fillRect(0, skyEnd, COLS, ROWS - skyEnd);

    if (p.stars) {
      for (let i = 0; i < 46; i++) {
        ctx.globalAlpha = 0.25 + rand() * 0.6;
        px(Math.floor(rand() * COLS), Math.floor(rand() * ROWS * 0.45), '#e8ecf4');
      }
      ctx.globalAlpha = 1;
    }

    // Sol o luna: un cuadrado, del lado derecho para dejar lugar al texto.
    const sunX = Math.floor(COLS * (0.58 + rand() * 0.26));
    const sunY = Math.floor(ROWS * p.sunY);
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = p.sun;
    ctx.fillRect(sunX - 2, sunY - 2, 10, 10);
    ctx.globalAlpha = 1;
    ctx.fillRect(sunX, sunY, 6, 6);

    // Nubes de bloques.
    ctx.fillStyle = p.cloud;
    for (let i = 0, n = 3 + Math.floor(rand() * 3); i < n; i++) {
      const w = 10 + Math.floor(rand() * 14);
      const x = Math.floor(rand() * COLS);
      const y = 4 + Math.floor(rand() * ROWS * 0.3);
      ctx.fillRect(x, y, w, 2);
      ctx.fillRect(x + 3, y - 1, Math.max(4, w - 8), 1);
    }

    // Montañas lejanas.
    const farA = noise(rand, 22, ROWS * 0.24);
    const farB = noise(rand, 7, 3);
    for (let x = 0; x < COLS; x++) {
      const top = Math.round(ROWS * 0.62 - farA(x) - farB(x));
      ctx.fillStyle = p.far;
      ctx.fillRect(x, top, 1, ROWS - top);
      px(x, top, p.farTop);
    }

    // Terreno cercano: pasto, tierra y piedra.
    const nearA = noise(rand, 14, ROWS * 0.13);
    const nearB = noise(rand, 5, 2.5);
    const surface = [];
    for (let x = 0; x < COLS; x++) {
      const top = Math.round(ROWS * 0.84 - nearA(x) - nearB(x));
      surface.push(top);
      for (let y = top; y < ROWS; y++) {
        const d = y - top;
        let c;
        if (d === 0) c = p.grassTop;
        else if (d === 1) c = rand() < 0.5 ? p.grass : p.dirt;
        else if (d < 5) c = rand() < 0.18 ? p.dirtDark : p.dirt;
        else c = rand() < 0.22 ? p.stoneDark : p.stone;
        px(x, y, c);
      }
    }

    // Árboles en las zonas más planas.
    let lastTree = -10;
    for (let x = 3; x < COLS - 3; x++) {
      const flat = Math.abs(surface[x - 1] - surface[x + 1]) <= 1;
      if (!flat || x - lastTree < 7 || rand() > 0.09) continue;
      lastTree = x;
      const base = surface[x];
      const h = 3 + Math.floor(rand() * 3);
      ctx.fillStyle = p.trunk;
      ctx.fillRect(x, base - h, 1, h);
      const top = base - h;
      for (let ly = -3; ly <= 0; ly++) {
        const half = ly === -3 ? 1 : 2;
        for (let lx = -half; lx <= half; lx++) {
          if (Math.abs(lx) === 2 && ly === 0 && rand() < 0.5) continue;
          px(x + lx, top + ly, rand() < 0.35 ? p.leafLight : p.leaf);
        }
      }
    }

    const result = { canvas, surface };
    cache.set(key, result);
    return result;
  }

  /** Copia el paisaje completo en un canvas nuevo (para mostrarlo en la página). */
  function sceneCanvas(id, paletteIndex) {
    const { canvas } = scene(id, paletteIndex);
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    out.getContext('2d').drawImage(canvas, 0, 0);
    return out;
  }

  /** Recorte cuadrado alrededor del horizonte, para el ícono del server. */
  function sceneThumb(id, size = 18) {
    const { canvas, surface } = scene(id);
    const cx = Math.floor(COLS * 0.3) + (hash(String(id)) % Math.floor(COLS * 0.4));
    const x = Math.max(0, Math.min(COLS - size, cx - size / 2));
    const ground = surface[Math.min(COLS - 1, x + size / 2)];
    const y = Math.max(0, Math.min(ROWS - size, ground - Math.round(size * 0.6)));
    const out = document.createElement('canvas');
    out.width = out.height = size;
    out.getContext('2d').drawImage(canvas, x, y, size, size, 0, 0, size, size);
    return out;
  }

  window.blockScene = { sceneCanvas, sceneThumb };
})();
