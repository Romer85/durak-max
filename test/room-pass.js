'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = 8097;
const TOKEN = 'test-token';
const DATA_DIR = path.join(__dirname, '..', 'tmp-pass-data');
fs.rmSync(DATA_DIR, { recursive: true, force: true });

const server = spawn(process.execPath, ['durak-server.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DATA_DIR, MAX_BOT_TOKEN: TOKEN },
  stdio: 'pipe',
});
server.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));

function sign(user) {
  const p = { user: JSON.stringify(user), auth_date: String(Math.floor(Date.now() / 1000)) };
  const launch = Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return `user=${encodeURIComponent(p.user)}&auth_date=${p.auth_date}&hash=${crypto.createHmac('sha256', secret).update(launch).digest('hex')}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(id, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    const inbox = [];
    const t = setTimeout(() => reject(new Error('timeout')), 8000);
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      inbox.push(m);
      if (m.t === 'auth_ok') { clearTimeout(t); resolve({ ws, inbox }); }
    });
    ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'auth', initData: sign({ id, name }), user: { id, name } })));
    ws.addEventListener('error', () => reject(new Error('ws')));
  });
}

(async () => {
  for (let i = 0; i < 60; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch (e) {}
    await sleep(100);
  }
  const a = await connect('111', 'Alice');
  const b = await connect('222', 'Bob');

  a.ws.send(JSON.stringify({ t: 'create_room', size: 2, gameMode: 'classic', password: '1234' }));
  await sleep(500);
  const created = a.inbox.find((m) => m.t === 'room_created');
  console.log('created:', created ? created.code + ' pass=' + created.password : 'none');

  b.ws.send(JSON.stringify({ t: 'join_room', code: created.code, password: '9999' }));
  await sleep(400);
  const bad = b.inbox.filter((m) => m.t === 'toast').pop();
  console.log('wrong pass ->', bad ? bad.text : 'none');

  b.ws.send(JSON.stringify({ t: 'join_room', code: created.code, password: '1234' }));
  await sleep(600);
  const roomB = b.inbox.filter((m) => m.t === 'room').pop();
  console.log('right pass ->', roomB ? `status=${roomB.room.status} players=${roomB.room.players.length}` : 'none');

  a.ws.close(); b.ws.close(); server.kill();
  setTimeout(() => process.exit(0), 200);
})().catch((e) => { console.error('FAIL', e.message); server.kill(); process.exit(1); });
