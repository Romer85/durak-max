'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = 8096;
const TOKEN = 'test-token';
const DATA_DIR = path.join(__dirname, '..', 'tmp-level-data');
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

(async () => {
  for (let i = 0; i < 60; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch (e) {}
    await sleep(100);
  }
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
  const inbox = [];
  ws.addEventListener('message', (e) => inbox.push(JSON.parse(e.data)));
  await new Promise((resolve) => ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ t: 'auth', initData: sign({ id: '333', name: 'Carl' }), user: { id: '333', name: 'Carl' } }));
    resolve();
  }));
  await sleep(400);
  ws.send(JSON.stringify({ t: 'profile_upgrade' }));
  await sleep(400);
  const toast = inbox.filter((m) => m.t === 'toast').pop();
  console.log('toast:', toast ? toast.text : 'none');
  ws.close(); server.kill();
  setTimeout(() => process.exit(0), 200);
})().catch((e) => { console.error('FAIL', e.message); server.kill(); process.exit(1); });
