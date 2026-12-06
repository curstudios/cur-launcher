// Deja el server del pack ya agregado en la lista de Multijugador de la instancia (servers.dat).
// servers.dat es NBT sin comprimir. Se conserva todo lo que el jugador ya tenga en la lista.
const fsp = require('fs/promises');
const path = require('path');

const TAG = { END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6, BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12 };
const FIXED = { [TAG.BYTE]: 1, [TAG.SHORT]: 2, [TAG.INT]: 4, [TAG.LONG]: 8, [TAG.FLOAT]: 4, [TAG.DOUBLE]: 8 };

// ---------- lector / escritor NBT mínimo (los números se guardan tal cual, sin interpretarlos) ----------
function readPayload(buf, pos, type) {
  if (FIXED[type]) return { v: buf.subarray(pos.i, (pos.i += FIXED[type])) };
  switch (type) {
    case TAG.STRING: {
      const len = buf.readUInt16BE(pos.i); pos.i += 2;
      return { v: buf.toString('utf8', pos.i, (pos.i += len)) };
    }
    case TAG.BYTE_ARRAY: case TAG.INT_ARRAY: case TAG.LONG_ARRAY: {
      const n = buf.readInt32BE(pos.i); pos.i += 4;
      const size = n * (type === TAG.BYTE_ARRAY ? 1 : type === TAG.INT_ARRAY ? 4 : 8);
      return { v: buf.subarray(pos.i, (pos.i += size)), n };
    }
    case TAG.LIST: {
      const et = buf.readUInt8(pos.i); pos.i += 1;
      const n = buf.readInt32BE(pos.i); pos.i += 4;
      const items = [];
      for (let k = 0; k < n; k++) items.push(readPayload(buf, pos, et));
      return { v: items, et };
    }
    case TAG.COMPOUND: {
      const entries = [];
      for (;;) {
        const t = buf.readUInt8(pos.i); pos.i += 1;
        if (t === TAG.END) break;
        const len = buf.readUInt16BE(pos.i); pos.i += 2;
        const name = buf.toString('utf8', pos.i, (pos.i += len));
        entries.push({ name, type: t, ...readPayload(buf, pos, t) });
      }
      return { v: entries };
    }
    default: throw new Error(`Tag NBT desconocido: ${type}`);
  }
}

function writePayload(out, node, type) {
  if (FIXED[type]) { out.push(node.v); return; }
  switch (type) {
    case TAG.STRING: { const b = Buffer.from(node.v, 'utf8'); const h = Buffer.alloc(2); h.writeUInt16BE(b.length); out.push(h, b); return; }
    case TAG.BYTE_ARRAY: case TAG.INT_ARRAY: case TAG.LONG_ARRAY: { const h = Buffer.alloc(4); h.writeInt32BE(node.n); out.push(h, node.v); return; }
    case TAG.LIST: {
      const h = Buffer.alloc(5); h.writeUInt8(node.et, 0); h.writeInt32BE(node.v.length, 1); out.push(h);
      for (const item of node.v) writePayload(out, item, node.et);
      return;
    }
    case TAG.COMPOUND: {
      for (const e of node.v) {
        const nb = Buffer.from(e.name, 'utf8'); const h = Buffer.alloc(3); h.writeUInt8(e.type, 0); h.writeUInt16BE(nb.length, 1);
        out.push(h, nb); writePayload(out, e, e.type);
      }
      out.push(Buffer.from([TAG.END]));
      return;
    }
    default: throw new Error(`Tag NBT desconocido: ${type}`);
  }
}

function parse(buf) {
  const pos = { i: 0 };
  if (buf.readUInt8(pos.i++) !== TAG.COMPOUND) throw new Error('servers.dat no empieza con un compuesto.');
  const len = buf.readUInt16BE(pos.i); pos.i += 2 + len;
  return readPayload(buf, pos, TAG.COMPOUND);
}

function serialize(root) {
  const out = [Buffer.from([TAG.COMPOUND, 0, 0])];
  writePayload(out, root, TAG.COMPOUND);
  return Buffer.concat(out);
}

const str = (name, v) => ({ name, type: TAG.STRING, v });
const sameIp = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Agrega `{name, ip}` a la lista; si cambió la IP desde la última vez, reemplaza la entrada anterior. */
function updateList(root, { name, ip }, previousIp) {
  let list = root.v.find((e) => e.name === 'servers' && e.type === TAG.LIST);
  if (!list) { list = { name: 'servers', type: TAG.LIST, et: TAG.COMPOUND, v: [] }; root.v.push(list); }
  if (list.et === TAG.END) list.et = TAG.COMPOUND; // lista vacía recién creada por el juego
  if (list.et !== TAG.COMPOUND) return false;
  const ipOf = (entry) => entry.v.find((e) => e.name === 'ip' && e.type === TAG.STRING)?.v;

  if (previousIp && !sameIp(previousIp, ip)) list.v = list.v.filter((entry) => !sameIp(ipOf(entry), previousIp));
  if (list.v.some((entry) => sameIp(ipOf(entry), ip))) return true;
  list.v.unshift({ v: [str('ip', ip), str('name', name)] });
  return true;
}

/**
 * Se llama antes de abrir el juego. Solo agrega el server la primera vez para cada IP:
 * si el jugador lo borra a propósito, no vuelve a aparecer (salvo que la IP del pack cambie).
 * Nunca debe impedir jugar: cualquier error se ignora.
 */
async function ensureServerEntry(gameDir, pack) {
  const ip = pack.server?.address && String(pack.server.address).trim();
  if (!ip) return;
  const file = path.join(gameDir, 'servers.dat');
  const marker = path.join(gameDir, '.cur-server.json');
  try {
    let previousIp = null;
    try { previousIp = JSON.parse(await fsp.readFile(marker, 'utf8')).ip; } catch { /* primera vez */ }
    if (previousIp && sameIp(previousIp, ip)) return;

    let root;
    try {
      const data = await fsp.readFile(file);
      await fsp.copyFile(file, file + '.cur-backup').catch(() => {});
      root = parse(data);
    } catch (e) {
      if (e.code !== 'ENOENT') return; // archivo ilegible: mejor no tocarlo
      root = { v: [] };
    }
    if (!updateList(root, { name: pack.name || pack.id, ip }, previousIp)) return;
    await fsp.writeFile(file, serialize(root));
    await fsp.writeFile(marker, JSON.stringify({ ip }));
  } catch { /* no bloquear el juego */ }
}

module.exports = { ensureServerEntry, parse, serialize };
