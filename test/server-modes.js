'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PORT = 8096;
const DATA_FILE = path.join(__dirname, '..', 'tmp-modes-data', 'durak-data.json');
fs.rmSync(path.dirname(DATA_FILE), { recursive: true, force: true });

const server = spawn(process.execPath, ['durak-server.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DATA_FILE, MAX_BOT_TOKEN: '' },
  stdio: 'pipe',
});
server.stderr.on('data', (c) => process.stdout.write('[srv!] ' + c));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitServer() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/config`);
      if (res.ok) return;
    } catch (err) {}
    await sleep(100);
  }
  throw new Error('start');
}

function connect(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    const timer = setTimeout(() => reject(new Error('ws timeout')), 8000);
    ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'auth', user: { id: name, name } })));
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.t === 'auth_ok') {
        clearTimeout(timer);
        resolve(ws);
      }
    });
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
}

async function transferQueue() {
  const sockets = [];
  for (let i = 0; i < 3; i += 1) sockets.push(await connect('t3_' + i));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 15000);
    sockets.forEach((ws) => {
      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(event.data);
        if (msg.t !== 'room' || !msg.room.game) return;
        try {
          assert.strictEqual(msg.room.gameMode, 'transfer');
          assert.strictEqual(msg.room.game.mode, 'transfer');
          clearTimeout(timer);
          sockets.forEach((s) => s.close());
          resolve(true);
        } catch (err) {
          clearTimeout(timer);
          reject(err);
        }
      });
      ws.send(JSON.stringify({ t: 'queue', size: 3, gameMode: 'transfer' }));
    });
  });
}

(async () => {
  try {
    await waitServer();
    await transferQueue();
    console.log('OK transfer matchmaking');
    console.log('ALL OK');
    server.kill();
    process.exit(0);
  } catch (err) {
    console.error('FAIL', err);
    server.kill();
    process.exit(1);
  }
})();
