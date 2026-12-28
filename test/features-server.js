'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PORT = 8105;
const DATA_FILE = path.join(__dirname, '..', 'tmp-features-data', 'durak-data.json');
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
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/config`);
      if (r.ok) return;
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
    const client = {
      ws,
      inbox,
      uid: `max_${id}`,
      send(obj) { ws.send(JSON.stringify(obj)); },
      wait(predicate, timeoutMs = 8000) {
        const existing = inbox.find(predicate);
        if (existing) return Promise.resolve(existing);
        return new Promise((res, rej) => {
          const w = {
            match: predicate,
            resolve: res,
            timer: setTimeout(() => {
              const i = waiters.indexOf(w);
              if (i >= 0) waiters.splice(i, 1);
              rej(new Error('wait timeout'));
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
      if (msg.t === 'auth_ok') { clearTimeout(timer); resolve(client); }
      if (msg.t === 'auth_error') { clearTimeout(timer); reject(new Error(msg.message)); }
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].match(msg)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(msg);
        }
      }
    });
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
}

(async () => {
  try {
    await waitServer();

    // --- Админка: вход, настройки плюшек ---
    const login = await fetch(`http://127.0.0.1:${PORT}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass' }),
    });
    assert.strictEqual(login.status, 200);
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie);
    const getSettings = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/settings`, { headers: { Cookie: cookie } })).json();
    assert.ok(getSettings.settings.features && getSettings.settings.features.quests, 'настройки плюшек в админке');
    const save = await fetch(`http://127.0.0.1:${PORT}/api/admin/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ features: { quests: { enabled: true, dailyGamesReward: 77 }, hints: { enabled: true, delaySec: 5 } } }),
    });
    assert.strictEqual(save.status, 200);
    const afterSave = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/settings`, { headers: { Cookie: cookie } })).json();
    assert.strictEqual(afterSave.settings.features.quests.dailyGamesReward, 77);
    assert.strictEqual(afterSave.settings.features.hints.delaySec, 5);
    const cfg = await (await fetch(`http://127.0.0.1:${PORT}/api/config`)).json();
    assert.ok(cfg.features && cfg.features.tutorial.enabled === true && cfg.features.hints.delaySec === 5);
    console.log('OK admin feature settings');

    // --- Клиент A: полезная нагрузка, туториал, колесо, отмена дуэли, сложность бота ---
    const a = await connect('feat_a', 'FeatA');
    const auth = a.inbox.find((m) => m.t === 'auth_ok');
    assert.ok(auth.quests && auth.quests.daily.length === 3);
    assert.strictEqual(auth.quests.daily.find((q) => q.id === 'games').reward, 77, 'настройка админки применилась к квестам');
    assert.ok(auth.pass && auth.pass.tiers.length === 10);
    assert.ok(auth.season && auth.season.league && auth.season.league.name);
    assert.ok(auth.features && auth.features.duel);
    assert.ok(Array.isArray(auth.tables) && Array.isArray(auth.titles));
    console.log('OK auth payload with new features');

    a.send({ t: 'tutorial_done' });
    const profTut = await a.wait((m) => m.t === 'profile' && m.profile.tutorialDone === true);
    assert.ok(profTut);
    console.log('OK tutorial done');

    a.send({ t: 'wheel_spin' });
    const wheel1 = await a.wait((m) => m.t === 'wheel');
    assert.strictEqual(wheel1.ok, true, 'первый прокрут колеса');
    assert.ok(wheel1.prize && wheel1.prize.label);
    a.inbox.length = 0;
    a.send({ t: 'wheel_spin' });
    const wheel2 = await a.wait((m) => m.t === 'wheel');
    assert.strictEqual(wheel2.ok, false, 'второй прокрут запрещён');
    console.log('OK wheel');

    // Профиль до ставки
    a.inbox.length = 0;
    a.send({ t: 'profile' });
    const beforeDuel = (await a.wait((m) => m.t === 'profile' && m.profile)).profile.coins;
    a.inbox.length = 0;
    a.send({ t: 'create_room', size: 2, gameMode: 'classic', password: '', bet: 50 });
    const created = await a.wait((m) => m.t === 'room_created');
    assert.strictEqual(created.bet, 50);
    await sleep(150);
    a.inbox.length = 0;
    a.send({ t: 'profile' });
    const duringDuel = (await a.wait((m) => m.t === 'profile' && m.profile)).profile.coins;
    assert.strictEqual(duringDuel, beforeDuel - 50, 'ставка списана при создании комнаты');
    a.send({ t: 'leave_room' });
    await sleep(250);
    a.inbox.length = 0;
    a.send({ t: 'profile' });
    const afterCancel = (await a.wait((m) => m.t === 'profile' && m.profile)).profile.coins;
    assert.strictEqual(afterCancel, beforeDuel, 'ставка возвращена при отмене комнаты');
    console.log('OK duel escrow refund on cancel');

    // Сложность бота
    a.inbox.length = 0;
    a.send({ t: 'play_bot', size: 2, gameMode: 'classic', difficulty: 'hard' });
    const botRoom = await a.wait((m) => m.t === 'room' && m.room.game);
    assert.strictEqual(botRoom.room.botDifficulty, 'hard');
    assert.ok(botRoom.room.game.opponents[0].bot);
    a.send({ t: 'leave_room' });
    await sleep(150);
    a.close();
    console.log('OK bot difficulty');

    // --- Дуэль D vs E, победа, лайк, жалоба, удвоение, задание, рейтинг сезона ---
    const d = await connect('feat_d', 'FeatD');
    const e = await connect('feat_e', 'FeatE');
    d.inbox.length = 0;
    d.send({ t: 'create_room', size: 2, gameMode: 'classic', password: '', bet: 50 });
    const roomCreated = await d.wait((m) => m.t === 'room_created');
    assert.strictEqual(roomCreated.bet, 50);
    e.inbox.length = 0;
    e.send({ t: 'join_room', code: roomCreated.code });
    const [roomD, roomE] = await Promise.all([
      d.wait((m) => m.t === 'room' && m.room.game),
      e.wait((m) => m.t === 'room' && m.room.game),
    ]);
    assert.strictEqual(roomD.room.bet, 50);
    assert.strictEqual(roomE.room.players.length, 2);
    // D выходит — E побеждает и забирает банк
    d.send({ t: 'leave_room' });
    const overE = await e.wait((m) => m.t === 'room' && m.room.status === 'over');
    assert.ok(overE.room.result.duel, 'результат дуэли есть');
    assert.strictEqual(overE.room.result.duel.pool, 100);
    assert.strictEqual(overE.room.result.duel.winner, overE.room.you);
    assert.ok(overE.room.result.coins[overE.room.you] >= 100, 'банк дуэли зачислен победителю');
    console.log('OK duel win pot');

    // Лайк и жалоба
    const dProfileBefore = await (async () => {
      d.close();
      return null;
    })();
    e.inbox.length = 0;
    e.send({ t: 'like' });
    e.send({ t: 'report', reason: 'Тест жалобы' });
    await sleep(300);
    const reports = await (await fetch(`http://127.0.0.1:${PORT}/api/admin/reports`, { headers: { Cookie: cookie } })).json();
    assert.strictEqual(reports.reports.length, 1, 'жалоба видна в админке');
    assert.strictEqual(reports.reports[0].reason, 'Тест жалобы');
    console.log('OK like/report');

    // Задание за победу
    e.inbox.length = 0;
    e.send({ t: 'profile' });
    const profE = await e.wait((m) => m.t === 'profile' && m.profile);
    assert.ok(profE.quests.daily.find((q) => q.id === 'wins').done, 'квест за победу выполнен');
    e.inbox.length = 0;
    e.send({ t: 'quest_claim', scope: 'daily', id: 'wins' });
    const afterQuest = await e.wait((m) => m.t === 'profile' && m.quests && m.quests.daily.find((q) => q.id === 'wins').claimed === true);
    assert.ok(afterQuest);
    console.log('OK quest progress & claim');

    // Удвоение награды: удваивается только базовая награда, не банк дуэли
    e.inbox.length = 0;
    e.send({ t: 'double_reward' });
    const doubled = await e.wait((m) => m.t === 'doubled');
    assert.ok(doubled.amount > 0 && doubled.amount < 60, 'базовая награда небольшая, без банка дуэли');
    assert.ok(doubled.total >= 100 + doubled.amount);
    console.log('OK double reward');

    // Рейтинг сезона
    e.inbox.length = 0;
    e.send({ t: 'board', period: 'season' });
    const seasonBoard = await e.wait((m) => m.t === 'board' && m.period === 'season');
    const rowE = seasonBoard.top.find((r) => r.uid === e.uid);
    assert.ok(rowE && rowE.seasonWins >= 1, 'в рейтинге сезона есть победа');
    console.log('OK season board');

    e.close();
    console.log('ALL SERVER FEATURE TESTS OK');
    server.kill();
    process.exit(0);
  } catch (err) {
    console.error('FAIL', err);
    server.kill();
    process.exit(1);
  }
})();
