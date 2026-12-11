'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PORT = 8093;
const DATA_FILE = path.join(__dirname, '..', 'tmp-admin-data', 'durak-data.json');
fs.rmSync(path.dirname(DATA_FILE), { recursive: true, force: true });

const server = spawn(process.execPath, ['durak-server.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DATA_FILE, MAX_BOT_TOKEN: '', ADMIN_PASSWORD: 'testpass' },
  stdio: 'pipe',
});
server.stdout.on('data', (c) => process.stdout.write('[srv] ' + c));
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
  throw new Error('server start');
}

async function connectUser(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    const timer = setTimeout(() => reject(new Error('ws timeout')), 8000);
    ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'auth', user: { id: name, name } })));
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.t === 'auth_ok') {
        clearTimeout(timer);
        resolve({ ws, msg });
      }
    });
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
}

(async () => {
  try {
    await waitServer();

    const shop = await (await fetch(`http://127.0.0.1:${PORT}/api/shop`)).json();
    assert.ok(shop.ok && shop.packs.length > 0);
    console.log('OK shop, packs:', shop.packs.length, 'ads:', shop.ads.network);

    const bad = await fetch(`http://127.0.0.1:${PORT}/api/admin/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'wrong' }),
    });
    assert.strictEqual(bad.status, 403);

    const login = await fetch(`http://127.0.0.1:${PORT}/api/admin/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'testpass' }),
    });
    assert.strictEqual(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    console.log('OK admin login');

    const stats = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/stats`, { headers: { cookie } })).json();
    assert.ok(stats.ok && typeof stats.players === 'number');
    console.log('OK stats, players:', stats.players);

    const save = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/settings`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ payments: { provider: 'test', testMode: true }, ads: { network: 'demo', rewardCoins: 25, dailyLimit: 3, cooldownSec: 10 } }),
    })).json();
    assert.ok(save.ok && save.settings.payments.provider === 'test');
    console.log('OK settings saved');

    const { ws, msg } = await connectUser('payer');
    const token = msg.httpToken;
    assert.ok(token, 'httpToken');
    const before = msg.profile.coins;

    const pay = await (await fetch(`http://127.0.0.1:${PORT}/api/pay/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, packId: shop.packs[0].id }),
    })).json();
    assert.ok(pay.ok && pay.credited, 'test payment credited');
    console.log('OK test payment, coins:', pay.coins, 'balance:', pay.balance);

    const ad1 = await (await fetch(`http://127.0.0.1:${PORT}/api/ads/reward`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })).json();
    assert.ok(ad1.ok && ad1.coins === 25);
    const ad2 = await (await fetch(`http://127.0.0.1:${PORT}/api/ads/reward`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })).json();
    assert.ok(!ad2.ok && ad2.reason === 'cooldown');
    console.log('OK ads reward + cooldown');

    const stats2 = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/stats`, { headers: { cookie } })).json();
    assert.ok(stats2.purchases >= 1 && stats2.revenue >= shop.packs[0].price);
    console.log('OK revenue:', stats2.revenue, 'purchases:', stats2.purchases);

    ws.close();
    console.log('ALL OK');
    server.kill();
    process.exit(0);
  } catch (err) {
    console.error('FAIL', err);
    server.kill();
    process.exit(1);
  }
})();
