'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PORT = 8103;
const DATA_DIR = path.join(__dirname, '..', 'tmp-fixes-data');
fs.rmSync(DATA_DIR, { recursive: true, force: true });

const server = spawn(process.execPath, ['durak-server.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DATA_DIR, MAX_BOT_TOKEN: '' },
  stdio: 'pipe',
});
server.stdout.on('data', (chunk) => process.stdout.write('[srv] ' + chunk));
server.stderr.on('data', (chunk) => process.stdout.write('[srv!] ' + chunk));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/config`);
      if (res.ok) return;
    } catch (err) { /* ignore */ }
    await sleep(100);
  }
  throw new Error('server did not start');
}

function connect(id, name, startParam = '') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    const timer = setTimeout(() => reject(new Error('auth timeout')), 8000);
    const inbox = [];
    const waiters = [];
    function dispatch(msg) {
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        const w = waiters[i];
        if (w.match(msg)) {
          waiters.splice(i, 1);
          clearTimeout(w.timer);
          w.resolve(msg);
        }
      }
    }
    const client = {
      ws,
      inbox,
      send(obj) { ws.send(JSON.stringify(obj)); },
      wait(predicate, timeoutMs = 8000) {
        const existing = inbox.find(predicate);
        if (existing) return Promise.resolve(existing);
        return new Promise((resolve2, reject2) => {
          const w = {
            match: predicate,
            resolve: resolve2,
            timer: setTimeout(() => {
              const idx = waiters.indexOf(w);
              if (idx >= 0) waiters.splice(idx, 1);
              reject2(new Error('wait timeout'));
            }, timeoutMs),
          };
          waiters.push(w);
        });
      },
      close() { try { ws.close(); } catch (err) { /* ignore */ } },
    };
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ t: 'auth', user: { id, name }, startParam }));
    });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      inbox.push(msg);
      if (msg.t === 'auth_ok') {
        clearTimeout(timer);
        resolve(client);
      }
      if (msg.t === 'auth_error') {
        clearTimeout(timer);
        reject(new Error(msg.message));
      }
      dispatch(msg);
    });
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
}

async function testMatchmakingPullsIdleOnline() {
  const a = await connect('idle_a', 'IdleA');
  const b = await connect('idle_b', 'IdleB');
  b.send({ t: 'queue', size: 2, gameMode: 'classic' });
  const [ra, rb] = await Promise.all([
    a.wait((m) => m.t === 'room' && m.room.game),
    b.wait((m) => m.t === 'room' && m.room.game),
  ]);
  assert.strictEqual(ra.room.code, rb.room.code, 'оба игрока попали в одну комнату');
  assert.strictEqual(ra.room.players.length, 2, 'в комнате два игрока');
  assert.ok(ra.room.game && rb.room.game, 'игра началась автоматически');
  assert.strictEqual(ra.room.status, 'playing');
  a.close();
  b.close();
  console.log('OK matchmaking pulls idle online player');
}

async function testWaitingRoomSurvivesDisconnectAndJoinsByLink() {
  const creator = await connect('host_c', 'HostC');
  creator.send({ t: 'create_room', size: 2, gameMode: 'classic', password: '' });
  const created = await creator.wait((m) => m.t === 'room_created');
  const code = created.code;
  assert.ok(code, 'комната создана');

  // Создатель закрывает окно / теряет связь.
  creator.close();
  await sleep(400);

  // Друг заходит по ссылке d_CODE, пока создателя нет онлайн.
  const friend = await connect('guest_d', 'GuestD', `d_${code}`);
  const waiting = await friend.wait((m) => m.t === 'room' && m.room.code === code);
  assert.strictEqual(waiting.room.status, 'waiting', 'комната ждёт, а не закрыта');
  assert.strictEqual(waiting.room.players.length, 2, 'создатель остаётся за столом');
  const hostSeat = waiting.room.players.find((p) => p.name === 'HostC');
  const guestSeat = waiting.room.players.find((p) => p.name === 'GuestD');
  assert.ok(hostSeat && guestSeat, 'в комнате создатель и друг');
  assert.strictEqual(hostSeat.connected, false, 'создатель отмечен как не в сети');
  assert.strictEqual(guestSeat.connected, true, 'друг на связи');

  // Создатель возвращается — партия стартует.
  const creatorBack = await connect('host_c', 'HostC');
  const [r1, r2] = await Promise.all([
    creatorBack.wait((m) => m.t === 'room' && m.room.code === code && m.room.game),
    friend.wait((m) => m.t === 'room' && m.room.code === code && m.room.game),
  ]);
  assert.strictEqual(r1.room.status, 'playing');
  assert.strictEqual(r2.room.status, 'playing');
  assert.strictEqual(r1.room.players.length, 2);
  creatorBack.close();
  friend.close();
  console.log('OK waiting room survives creator disconnect, friend joins by link');
}

async function testWaitingRoomMultiPlayers() {
  const host = await connect('m_host', 'HostM');
  host.send({ t: 'create_room', size: 3, gameMode: 'classic', password: '' });
  const created = await host.wait((m) => m.t === 'room_created');
  const code = created.code;
  const g1 = await connect('m_g1', 'GuestM1', `d_${code}`);
  const w1 = await g1.wait((m) => m.t === 'room' && m.room.code === code);
  assert.strictEqual(w1.room.status, 'waiting');
  assert.strictEqual(w1.room.players.length, 2);
  assert.strictEqual(w1.room.size, 3);
  const g2 = await connect('m_g2', 'GuestM2', `d_${code}`);
  const [rh, r1, r2] = await Promise.all([
    host.wait((m) => m.t === 'room' && m.room.code === code && m.room.game),
    g1.wait((m) => m.t === 'room' && m.room.code === code && m.room.game),
    g2.wait((m) => m.t === 'room' && m.room.code === code && m.room.game),
  ]);
  assert.strictEqual(rh.room.players.length, 3);
  assert.strictEqual(r1.room.players.length, 3);
  assert.strictEqual(r2.room.game.opponents.length, 2);
  host.close();
  g1.close();
  g2.close();
  console.log('OK waiting room for 3 players starts when full');
}

(async () => {
  try {
    await waitServer();
    await testMatchmakingPullsIdleOnline();
    await testWaitingRoomSurvivesDisconnectAndJoinsByLink();
    await testWaitingRoomMultiPlayers();
    console.log('ALL FIX TESTS OK');
    server.kill();
    process.exit(0);
  } catch (err) {
    console.error('FAIL', err);
    server.kill();
    process.exit(1);
  }
})();
