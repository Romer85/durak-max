'use strict';

const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const crypto = require('crypto');

const PORT = 8099;
const API_PORT = 8098;
const TOKEN = 'test-token';
const DATA_DIR = path.join(__dirname, '..', 'tmp-invite-data');

function signInitData(user, token) {
  const params = {
    user: JSON.stringify(user),
    auth_date: String(Math.floor(Date.now() / 1000)),
  };
  const launch = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', secret).update(launch).digest('hex');
  return `user=${encodeURIComponent(params.user)}&auth_date=${params.auth_date}&hash=${hash}`;
}

fs.rmSync(DATA_DIR, { recursive: true, force: true });

const received = [];
const api = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    received.push({ url: req.url, auth: req.headers.authorization, body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
});
api.listen(API_PORT);

const server = spawn(process.execPath, ['durak-server.js'], {
  cwd: path.join(__dirname, '..'),
  env: {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR,
    MAX_BOT_TOKEN: TOKEN,
    MAX_API_URL: `http://127.0.0.1:${API_PORT}`,
    MAX_BOT_USERNAME: 'se14609213_bot',
  },
  stdio: 'pipe',
});
server.stdout.on('data', (chunk) => process.stdout.write('[srv] ' + chunk));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitServer() {
  for (let i = 0; i < 60; i += 1) {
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

function connect(id, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    const inbox = [];
    const timer = setTimeout(() => reject(new Error('auth timeout ' + name)), 8000);
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      inbox.push(msg);
      if (msg.t === 'auth_ok') {
        clearTimeout(timer);
        resolve({ ws, inbox });
      }
      if (msg.t === 'auth_error') {
        clearTimeout(timer);
        reject(new Error(msg.message));
      }
    });
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ t: 'auth', initData: signInitData({ id, name }, TOKEN), user: { id, name } }));
    });
    ws.addEventListener('error', () => reject(new Error('ws error ' + name)));
  });
}

async function run() {
  await waitServer();
  const alice = await connect('111', 'Alice');
  const bob = await connect('222', 'Bob');

  alice.ws.send(JSON.stringify({ t: 'players' }));
  await sleep(300);
  const playersMessages = alice.inbox.filter((m) => m.t === 'players');
  const players = playersMessages[playersMessages.length - 1];
  console.log('players:', JSON.stringify(players && players.list));
  assert.ok(players, 'players message');
  assert.ok(players.list.some((p) => p.uid === 'max_222' && p.name === 'Bob'), 'bob in players');

  alice.ws.send(JSON.stringify({ t: 'invite', to: 'max_222' }));
  await sleep(600);

  const toast = alice.inbox.filter((m) => m.t === 'toast').pop();
  console.log('toast:', toast ? toast.text : 'none');
  assert.ok(toast && /отправлено/i.test(toast.text), 'invite toast');

  assert.strictEqual(received.length, 1, 'one api call');
  const call = received[0];
  console.log('api:', call.url, 'auth:', call.auth);
  const body = JSON.parse(call.body);
  console.log('text:', body.text);
  const button = body.attachments[0].payload.buttons[0][0];
  console.log('button:', JSON.stringify(button));
  assert.ok(call.url.includes('/messages?user_id=222'), 'recipient');
  assert.ok(body.text.includes('Alice'), 'sender name in text');
  assert.ok(body.text.includes('сыграем'), 'invite wording');
  assert.strictEqual(button.type, 'open_app');
  assert.strictEqual(button.web_app, 'se14609213_bot');
  assert.strictEqual(button.payload, 'inv_222');

  const again = await new Promise((resolve) => {
    alice.ws.send(JSON.stringify({ t: 'invite', to: 'max_222' }));
    setTimeout(() => resolve(alice.inbox.filter((m) => m.t === 'toast').pop()), 400);
  });
  console.log('second:', again ? again.text : 'none');
  assert.ok(again && /Подождите/.test(again.text), 'rate limit');

  alice.ws.close();
  bob.ws.close();
  console.log('OK');
}

run()
  .catch((err) => {
    console.error('FAIL', err.message);
    process.exitCode = 1;
  })
  .finally(() => {
    server.kill();
    api.close();
    setTimeout(() => process.exit(process.exitCode || 0), 200);
  });
