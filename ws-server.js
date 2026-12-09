'use strict';

const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 96 * 1024;

function encodeFrame(opcode, payload) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.allocUnsafe(2);
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.allocUnsafe(4);
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

class WSConnection extends EventEmitter {
  constructor(socket, request) {
    super();
    this.socket = socket;
    this.request = request;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = 0;
    this.alive = true;
    this.closed = false;
    this.uid = null;
    this.remote = request.socket.remoteAddress || '';
    socket.setNoDelay(true);
    socket.setTimeout(0);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('error', () => this._finish());
    socket.on('close', () => this._finish());
    socket.on('end', () => this._finish());
  }

  _onData(chunk) {
    if (this.closed) return;
    this.alive = true;
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    if (this.buffer.length > MAX_MESSAGE * 2) {
      this.close(1009, 'too big');
      return;
    }
    let frame;
    while ((frame = this._readFrame())) {
      this._handleFrame(frame);
      if (this.closed) return;
    }
  }

  _readFrame() {
    const buf = this.buffer;
    if (buf.length < 2) return null;
    const fin = (buf[0] & 0x80) !== 0;
    const rsv = buf[0] & 0x70;
    const opcode = buf[0] & 0x0f;
    const masked = (buf[1] & 0x80) !== 0;
    let length = buf[1] & 0x7f;
    let offset = 2;

    if (rsv !== 0) {
      this.close(1002, 'rsv');
      return null;
    }
    if (length === 126) {
      if (buf.length < 4) return null;
      length = buf.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (buf.length < 10) return null;
      const big = buf.readBigUInt64BE(2);
      if (big > BigInt(MAX_MESSAGE)) {
        this.close(1009, 'too big');
        return null;
      }
      length = Number(big);
      offset = 10;
    }
    if (length > MAX_MESSAGE) {
      this.close(1009, 'too big');
      return null;
    }
    if (!masked) {
      this.close(1002, 'unmasked');
      return null;
    }
    if (buf.length < offset + 4 + length) return null;

    const mask = buf.subarray(offset, offset + 4);
    const start = offset + 4;
    const payload = Buffer.allocUnsafe(length);
    for (let i = 0; i < length; i += 1) {
      payload[i] = buf[start + i] ^ mask[i & 3];
    }
    this.buffer = buf.subarray(start + length);
    return { fin, opcode, payload };
  }

  _handleFrame(frame) {
    const { fin, opcode, payload } = frame;
    if (opcode === 0x8) {
      this.close(1000, '');
      return;
    }
    if (opcode === 0x9) {
      this._write(encodeFrame(0xa, payload));
      return;
    }
    if (opcode === 0xa) {
      this.alive = true;
      return;
    }
    if (opcode === 0x1 || opcode === 0x2) {
      if (this.fragments.length) {
        this.close(1002, 'fragment');
        return;
      }
      if (fin) {
        this._deliver(opcode, payload);
      } else {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      }
      return;
    }
    if (opcode === 0x0) {
      if (!this.fragments.length) {
        this.close(1002, 'continuation');
        return;
      }
      this.fragments.push(payload);
      const total = this.fragments.reduce((sum, part) => sum + part.length, 0);
      if (total > MAX_MESSAGE) {
        this.close(1009, 'too big');
        return;
      }
      if (fin) {
        const data = Buffer.concat(this.fragments);
        const op = this.fragmentOpcode;
        this.fragments = [];
        this.fragmentOpcode = 0;
        this._deliver(op, data);
      }
      return;
    }
    this.close(1002, 'opcode');
  }

  _deliver(opcode, payload) {
    if (opcode !== 0x1) return;
    let text;
    try {
      text = payload.toString('utf8');
    } catch (err) {
      return;
    }
    this.emit('message', text);
  }

  _write(buffer) {
    if (this.closed) return;
    try {
      this.socket.write(buffer);
    } catch (err) {
      this._finish();
    }
  }

  send(text) {
    this._write(encodeFrame(0x1, Buffer.from(String(text), 'utf8')));
  }

  ping() {
    this._write(encodeFrame(0x9, Buffer.alloc(0)));
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    const reasonBuf = Buffer.from(String(reason));
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    this._write(encodeFrame(0x8, payload));
    this._finish();
  }

  _finish() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.destroy();
    } catch (err) {
      /* ignore */
    }
    this.emit('close');
  }
}

class WebSocketServer extends EventEmitter {
  constructor() {
    super();
    this.clients = new Set();
    this.heartbeat = setInterval(() => {
      for (const client of this.clients) {
        if (!client.alive) {
          client._finish();
          continue;
        }
        client.alive = false;
        client.ping();
      }
    }, 25000);
    if (this.heartbeat.unref) this.heartbeat.unref();
    this.on('connection', (conn) => {
      this.clients.add(conn);
      conn.on('close', () => this.clients.delete(conn));
    });
  }

  handleUpgrade(request, socket, head) {
    const key = request.headers['sec-websocket-key'];
    const upgrade = String(request.headers.upgrade || '').toLowerCase();
    if (upgrade !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const conn = new WSConnection(socket, request);
    this.emit('connection', conn);
    if (head && head.length) conn._onData(head);
  }

  get size() {
    return this.clients.size;
  }
}

module.exports = { WebSocketServer, WSConnection };
