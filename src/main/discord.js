// Discord Rich Presence por IPC local (el mismo canal que usa la app de escritorio de Discord).
// Sin dependencias: se conecta al pipe discord-ipc-N, hace el handshake con el Application ID
// y envía SET_ACTIVITY. El texto "Jugando a X" es el nombre de la aplicación de Discord, por eso
// cada pack puede tener su propia aplicación (pack.discordAppId) y se cambia de conexión al jugar.
const net = require('net');
const path = require('path');
const crypto = require('crypto');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const RETRY_MS = 30 * 1000; // Discord cerrado: volver a intentar cada 30 s
const BAD_ID_RETRY_MS = 10 * 60 * 1000; // Application ID inválido: no insistir seguido

function pipePath(i) {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || '/tmp';
  return path.join(base, `discord-ipc-${i}`);
}

function encode(op, data) {
  const json = Buffer.from(JSON.stringify(data));
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(json.length, 4);
  return Buffer.concat([header, json]);
}

function openPipe(i = 0) {
  return new Promise((resolve, reject) => {
    if (i > 9) return reject(new Error('Discord no está abierto.'));
    const sock = net.createConnection(pipePath(i));
    const onError = () => { sock.destroy(); openPipe(i + 1).then(resolve, reject); };
    sock.once('error', onError);
    sock.once('connect', () => { sock.removeListener('error', onError); resolve(sock); });
  });
}

class DiscordPresence {
  constructor({ log = () => {} } = {}) {
    this.log = log;
    this.enabled = true;
    this.want = { clientId: null, activity: null };
    this.sock = null;
    this.clientId = null; // con qué aplicación está conectado el socket
    this.ready = false;
    this.buf = Buffer.alloc(0);
    this.timer = null;
    this.connecting = null;
  }

  /** Estado deseado: con qué aplicación y qué actividad mostrar. */
  set(clientId, activity) {
    this.want = { clientId: clientId || null, activity: activity || null };
    this.sync();
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
    this.sync();
  }

  destroy() {
    clearTimeout(this.timer);
    this.enabled = false;
    this.disconnect();
  }

  sync() {
    clearTimeout(this.timer);
    const clientId = this.enabled ? this.want.clientId : null;
    if (!clientId) { this.disconnect(); return; }
    if (this.sock && this.clientId !== clientId) this.disconnect();
    if (!this.sock) { this.connect(clientId); return; }
    if (this.ready) this.sendActivity();
  }

  async connect(clientId) {
    if (this.connecting) return;
    this.connecting = (async () => {
      let sock;
      try {
        sock = await openPipe();
      } catch {
        this.retry(RETRY_MS);
        return;
      }
      // Mientras se conectaba pudo cambiar lo que se quiere mostrar.
      if (!this.enabled || this.want.clientId !== clientId) { sock.destroy(); this.sync(); return; }
      this.sock = sock;
      this.clientId = clientId;
      this.ready = false;
      this.buf = Buffer.alloc(0);
      sock.on('data', (chunk) => this.onData(sock, chunk));
      sock.on('close', () => this.onClose(sock));
      sock.on('error', () => {});
      sock.write(encode(OP.HANDSHAKE, { v: 1, client_id: clientId }));
    })().finally(() => { this.connecting = null; });
  }

  disconnect() {
    if (!this.sock) return;
    const sock = this.sock;
    this.sock = null;
    this.ready = false;
    this.clientId = null;
    // Al cerrar el socket, Discord quita la actividad de esa aplicación.
    sock.destroy();
  }

  retry(ms) {
    clearTimeout(this.timer);
    if (!this.enabled || !this.want.clientId) return;
    this.timer = setTimeout(() => this.sync(), ms);
  }

  onClose(sock) {
    if (this.sock !== sock) return;
    this.sock = null;
    this.ready = false;
    this.clientId = null;
    this.retry(this.badId ? BAD_ID_RETRY_MS : RETRY_MS);
    this.badId = false;
  }

  onData(sock, chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0);
      const len = this.buf.readInt32LE(4);
      if (this.buf.length < 8 + len) break;
      let data = null;
      try { data = JSON.parse(this.buf.subarray(8, 8 + len).toString()); } catch { /* frame roto */ }
      this.buf = this.buf.subarray(8 + len);
      this.onMessage(sock, op, data);
    }
  }

  onMessage(sock, op, data) {
    if (op === OP.PING) { sock.write(encode(OP.PONG, data)); return; }
    if (op === OP.CLOSE) {
      // Por ejemplo, "Invalid Client ID".
      this.log(`Discord cerró la conexión: ${data?.message || data?.code || 'sin motivo'}`);
      this.badId = true;
      sock.destroy();
      return;
    }
    if (op !== OP.FRAME || !data) return;
    if (data.cmd === 'DISPATCH' && data.evt === 'READY') {
      this.ready = true;
      this.sendActivity();
    } else if (data.evt === 'ERROR') {
      this.log(`Discord rechazó la actividad: ${data.data?.message || JSON.stringify(data.data)}`);
    }
  }

  sendActivity() {
    if (!this.sock || !this.ready) return;
    this.sock.write(encode(OP.FRAME, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid, activity: this.want.activity || undefined },
      nonce: crypto.randomUUID()
    }));
  }
}

module.exports = { DiscordPresence };
