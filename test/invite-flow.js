'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const PORT = 8091;
const DATA = path.join(__dirname, '..', 'data', 'test-invite.json');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function connect(user) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    const queue = [];
    const waiters = [];
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (err) {
        return;
      }
      const idx = waiters.findIndex((w) => w.match(msg));
      if (idx >= 0) {
        const [w] = waiters.splice(idx, 1);
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        queue.push(msg);
      }
    };
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', initData: '', user }));
    ws.onerror = () => reject(new Error('ws error'));
    const timer = setTimeout(() => reject(new Error('auth timeout')), 5000);
    (function check() {
      const idx = queue.findIndex((m) => m.t === 'auth_ok' || m.t === 'auth_error');
      if (idx < 0) return setTimeout(check, 30);
      const msg = queue.splice(idx, 1)[0];
      clearTimeout(timer);
      if (msg.t === 'auth_error') return reject(new Error(msg.message));
      resolve({
        ws,
        profile: msg.profile,
        expect(match, ms = 4000) {
          const found = queue.findIndex(match);
          if (found >= 0) return Promise.resolve(queue.splice(found, 1)[0]);
          return new Promise((res, rej) => {
            const w = { match, resolve: res, timer: null };
            w.timer = setTimeout(() => {
              const i = waiters.indexOf(w);
              if (i >= 0) waiters.splice(i, 1);
              rej(new Error('timeout waiting message'));
            }, ms);
            waiters.push(w);
          });
        },
      });
    })();
  });
}

(async () => {
  try {
    fs.rmSync(DATA, { force: true });
  } catch (err) {
    /* ignore */
  }
  const proc = spawn(process.execPath, ['durak-server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_FILE: DATA, MAX_BOT_TOKEN: '' },
    stdio: 'ignore',
  });
  try {
    await wait(1200);
    const a = await connect({ id: 'inv-a', name: 'Приглашающий' });
    const b = await connect({ id: 'inv-b', name: 'Приглашённый' });

    a.ws.send(JSON.stringify({ t: 'players' }));
    const players = await a.expect((m) => m.t === 'players');
    const names = (players.list || []).map((p) => p.name);
    console.log('players:', names.join(', ') || '(empty)');

    a.ws.send(JSON.stringify({ t: 'invite', to: b.profile.uid }));
    const toast = await a.expect((m) => m.t === 'toast');
    console.log('invite toast:', toast.kind, '-', toast.text);

    const self = await (async () => {
      a.ws.send(JSON.stringify({ t: 'invite', to: a.profile.uid }));
      return a.expect((m) => m.t === 'toast' && /карточка/.test(m.text));
    })();
    console.log('self invite:', self.text);

    a.ws.close();
    b.ws.close();
    console.log('OK');
  } finally {
    proc.kill();
  }
})().catch((err) => {
  console.error('FAIL:', err.message);
  process.exitCode = 1;
});
