'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PORT = 8097;
const DATA_FILE = path.join(__dirname, '..', 'tmp-social-data', 'durak-data.json');
fs.rmSync(path.dirname(DATA_FILE), { recursive: true, force: true });

const server = spawn(process.execPath, ['durak-server.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DATA_FILE, MAX_BOT_TOKEN: '', ADMIN_PASSWORD: 'testpass' },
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

function waitFor(ws, type, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + type)), timeout);
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.t === type) {
        clearTimeout(timer);
        ws.removeEventListener('message', onMessage);
        resolve(msg);
      }
    };
    ws.addEventListener('message', onMessage);
  });
}

async function adminLogin() {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'testpass' }),
  });
  assert.strictEqual(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

(async () => {
  try {
    await waitServer();
    const cookie = await adminLogin();
    const saved = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/settings`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ social: { clanCost: 0, clanMax: 20, chatMinGames: 0, clanChatMinGames: 0 } }),
    })).json();
    assert.ok(saved.ok && saved.settings.social.clanCost === 0);
    console.log('OK social settings');

    const u1 = await connect('soc1');
    const u2 = await connect('soc2');

    u1.send(JSON.stringify({ t: 'social' }));
    const social1 = await waitFor(u1, 'social');
    assert.ok(Array.isArray(social1.clans) && social1.myClan === null);

    u1.send(JSON.stringify({ t: 'clan_create', name: 'Тестовый клан', tag: 'TST' }));
    const created = await waitFor(u1, 'social');
    assert.ok(created.myClan && created.myClan.tag === 'TST');
    console.log('OK clan create');

    u2.send(JSON.stringify({ t: 'social' }));
    const social2 = await waitFor(u2, 'social');
    const clan = social2.clans.find((c) => c.tag === 'TST');
    assert.ok(clan);
    u2.send(JSON.stringify({ t: 'clan_join', id: clan.id }));
    const joined = await waitFor(u2, 'social');
    assert.ok(joined.myClan && joined.myClan.membersCount === 2);
    console.log('OK clan join');

    u1.send(JSON.stringify({ t: 'clan_chat', id: clan.id }));
    const chatEmpty = await waitFor(u1, 'clan_chat');
    assert.ok(Array.isArray(chatEmpty.messages));
    u1.send(JSON.stringify({ t: 'clan_say', id: clan.id, text: 'Привет, клан!' }));
    const clanMsg = await waitFor(u2, 'clan_msg');
    assert.strictEqual(clanMsg.msg.text, 'Привет, клан!');
    console.log('OK clan chat');

    u1.send(JSON.stringify({ t: 'chat_say', text: 'Всем привет' }));
    const general = await waitFor(u2, 'chat_msg');
    assert.strictEqual(general.msg.text, 'Всем привет');
    console.log('OK general chat');

    const tour = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/tournaments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ title: 'Тест-турнир', startsAt: Date.now() + 60000, fee: 10, size: 2 }),
    })).json();
    assert.ok(tour.ok);
    u1.send(JSON.stringify({ t: 'tour_register', id: tour.tournament.id }));
    const profile = await waitFor(u1, 'profile');
    const coinsAfter = profile.profile ? profile.profile.coins : profile.coins;
    assert.ok(coinsAfter <= 60, 'fees deducted: ' + coinsAfter);
    u2.send(JSON.stringify({ t: 'tour_register', id: tour.tournament.id }));
    await waitFor(u2, 'profile');

    const roomPromise = waitFor(u1, 'room', 10000);
    const started = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/tournaments/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ id: tour.tournament.id }),
    })).json();
    assert.ok(started.ok && started.rooms === 1);
    const room1 = await roomPromise;
    assert.ok(room1.room.game, 'tournament room game');
    console.log('OK tournament start, rooms:', started.rooms, 'game delivered');

    const overview = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/social`, { headers: { cookie } })).json();
    assert.ok(overview.ok && overview.clans.length === 1 && overview.tournaments.length === 1);
    console.log('OK admin overview');

    console.log('ALL OK');
    server.kill();
    process.exit(0);
  } catch (err) {
    console.error('FAIL', err);
    server.kill();
    process.exit(1);
  }
})();
