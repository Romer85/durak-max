'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PORT = 8091;
const DATA_DIR = path.join(__dirname, '..', 'tmp-test-data');

fs.rmSync(DATA_DIR, { recursive: true, force: true });

const server = spawn(process.execPath, ['durak-server.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DATA_DIR, MAX_BOT_TOKEN: '' },
  stdio: 'pipe',
});

server.stdout.on('data', (chunk) => process.stdout.write('[srv] ' + chunk));
server.stderr.on('data', (chunk) => process.stdout.write('[srv!] ' + chunk));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitServer() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/`);
      if (res.ok) return;
    } catch (err) {
      /* ignore */
    }
    await sleep(100);
  }
  throw new Error('server did not start');
}

function connect(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    const timer = setTimeout(() => reject(new Error('auth timeout ' + name)), 8000);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ t: 'auth', user: { id: name, name } }));
    });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.t === 'auth_ok') {
        clearTimeout(timer);
        resolve(ws);
      }
      if (msg.t === 'auth_error') {
        clearTimeout(timer);
        reject(new Error(msg.message));
      }
    });
    ws.addEventListener('error', () => reject(new Error('ws error ' + name)));
  });
}

function playBotTable(size) {
  return new Promise(async (resolve, reject) => {
    const ws = await connect('human' + size);
    let finished = false;
    const timeout = setTimeout(() => reject(new Error('game timeout')), 120000);

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.t !== 'room') return;
      const room = msg.room;
      const game = room.game;
      if (!game) return;
      if (room.status === 'over' && !finished) {
        finished = true;
        clearTimeout(timeout);
        try {
          assert.strictEqual(room.players.length, size, 'place count');
          assert.strictEqual(game.opponents.length, size - 1, 'opponents');
          resolve({ room, game });
        } catch (err) {
          reject(err);
        }
        ws.close();
        return;
      }
      if (game.over) return;
      if (game.turn === room.you) {
        const can = game.can || {};
        let action = null;
        if (can.play && can.play.length) action = { type: 'play', cardId: can.play[0] };
        else if (can.beat && can.beat.length) action = { type: 'beat', cardId: can.beat[0].cardId, index: can.beat[0].index };
        else if (can.take) action = { type: 'take' };
        else if (can.pass) action = { type: 'pass' };
        if (action) setTimeout(() => ws.send(JSON.stringify({ t: 'action', a: action })), 40);
      }
    });

    ws.send(JSON.stringify({ t: 'play_bot', size }));
  });
}

function queueTable(size) {
  return new Promise(async (resolve, reject) => {
    const sockets = [];
    for (let i = 0; i < size; i += 1) sockets.push(await connect('q' + size + '_' + i));
    const timeout = setTimeout(() => reject(new Error('match timeout')), 15000);
    let firstRoom = null;
    let done = 0;
    sockets.forEach((ws) => {
      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(event.data);
        if (msg.t !== 'room') return;
        const room = msg.room;
        if (!room.game) return;
        if (!firstRoom) {
          firstRoom = room;
          try {
            assert.strictEqual(room.players.length, size, 'matchmaking place count');
            assert.ok(room.game.opponents.length === size - 1, 'matchmaking opponents');
          } catch (err) {
            clearTimeout(timeout);
            reject(err);
            return;
          }
        }
        done += 1;
        if (done >= size) {
          clearTimeout(timeout);
          sockets.forEach((s) => s.close());
          resolve(firstRoom);
        }
      });
      ws.send(JSON.stringify({ t: 'queue', size }));
    });
  });
}

(async () => {
  try {
    await waitServer();
    const bot3 = await playBotTable(3);
    console.log('OK bot table 3, players:', bot3.room.players.length, 'durak:', bot3.room.result.durak);
    const bot4 = await playBotTable(4);
    console.log('OK bot table 4, players:', bot4.room.players.length, 'durak:', bot4.room.result.durak);
    const pvp3 = await queueTable(3);
    console.log('OK matchmaking 3, players:', pvp3.players.length);
    const pvp4 = await queueTable(4);
    console.log('OK matchmaking 4, players:', pvp4.players.length);
    console.log('ALL OK');
    server.kill();
    process.exit(0);
  } catch (err) {
    console.error('FAIL', err);
    server.kill();
    process.exit(1);
  }
})();
