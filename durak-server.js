'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { WebSocketServer } = require('./ws-server');
const { DurakGame } = require('./durak-engine');
const { chooseBotAction, fallbackAction } = require('./durak-bot');
const { Store, ACHIEVEMENTS, CARD_BACKS, publicProfile } = require('./durak-store');
const { validateInitData, readInitDataUnsafe } = require('./max-auth');
const { DurakAdmin } = require('./durak-admin');
const { Social } = require('./durak-social');

const PORT = Number(process.env.PORT || 8080);
const BOT_TOKEN = String(process.env.MAX_BOT_TOKEN || '').trim();
const BOT_LINK = String(process.env.MAX_BOT_LINK || '').trim();
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'durak-data.json');
const TURN_LIMIT_MS = 90000;
const DISCONNECT_GRACE_MS = 60000;
const WAITING_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const EMOTES = ['Бито!', 'Ну и карта…', 'Ха-ха!', 'Реванш?', 'Думай быстрее', 'Красиво'];

const store = new Store(DATA_FILE);
const admin = new DurakAdmin(store, path.dirname(DATA_FILE));
const social = new Social(store, path.dirname(DATA_FILE), () => admin.settings.social);
const wss = new WebSocketServer();

const sessions = new Map();
const rooms = new Map();
const queue = [];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function sendRaw(conn, payload) {
  if (!conn || conn.closed) return;
  conn.send(JSON.stringify(payload));
}

function send(uid, payload) {
  const session = sessions.get(uid);
  if (session && session.conn) sendRaw(session.conn, payload);
}

const MAX_API = String(process.env.MAX_API_URL || 'https://platform-api2.max.ru').replace(/\/+$/, '');
const MAX_BOT_USERNAME = String(process.env.MAX_BOT_USERNAME || 'se14609213_bot').trim();

async function sendMaxMessage(uid, text) {
  if (!BOT_TOKEN) return false;
  const userId = String(uid || '').replace(/^max_/, '');
  if (!/^\d+$/.test(userId)) return false;
  const body = {
    text,
    attachments: [
      {
        type: 'inline_keyboard',
        payload: {
          buttons: [[{
            type: 'open_app',
            text: 'Сесть за стол',
            web_app: MAX_BOT_USERNAME,
            payload: `inv_${userId}`,
          }]],
        },
      },
    ],
  };
  try {
    const res = await fetch(`${MAX_API}/messages?user_id=${encodeURIComponent(userId)}`, {
      method: 'POST',
      headers: { Authorization: BOT_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[invite]', res.status, detail.slice(0, 200));
      return false;
    }
    return true;
  } catch (err) {
    console.error('[invite]', err.message);
    return false;
  }
}

function toast(uid, text, kind = 'info') {
  send(uid, { t: 'toast', text, kind });
}

function onlineCount() {
  let count = 0;
  for (const session of sessions.values()) if (session.conn) count += 1;
  return count;
}

function broadcastOnline() {
  const count = onlineCount();
  for (const session of sessions.values()) {
    if (session.conn) sendRaw(session.conn, { t: 'online', count });
  }
}

function profilePayload(uid) {
  const profile = store.get(uid);
  if (!profile) return null;
  return {
    profile: publicProfile(profile),
    achievements: ACHIEVEMENTS.map((a) => ({
      id: a.id,
      title: a.title,
      hint: a.hint,
      icon: a.icon,
      reward: a.reward,
      unlocked: profile.achievements.includes(a.id),
    })),
    backs: CARD_BACKS.map((b) => ({
      id: b.id,
      title: b.title,
      price: b.price,
      colors: b.colors,
      owned: profile.backs.includes(b.id),
    })),
    rank: store.rankOf(uid, 'all'),
    online: onlineCount(),
  };
}

function normalizeUser(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id !== undefined ? raw.id : raw.uid;
  if (id === undefined || id === null || String(id).length === 0) return null;
  const name = String(
    raw.name
    || [raw.first_name, raw.last_name].filter(Boolean).join(' ')
    || raw.username
    || 'Игрок',
  ).slice(0, 32);
  const avatarRaw = raw.avatar || raw.photo_url || '';
  const avatar = /^https?:\/\//i.test(String(avatarRaw)) ? String(avatarRaw).slice(0, 500) : '';
  return { id: String(id).replace(/[^\w-]/g, '').slice(0, 40), name, avatar };
}

function handleAuth(conn, msg) {
  let user = null;
  let startParam = String(msg.startParam || '');
  let verified = false;
  let demo = false;

  if (msg.initData && BOT_TOKEN) {
    const check = validateInitData(msg.initData, BOT_TOKEN, 86400);
    if (!check.ok) {
      sendRaw(conn, {
        t: 'auth_error',
        message: 'MAX не подтвердил вход. Откройте игру внутри мессенджера MAX.',
      });
      return;
    }
    user = normalizeUser(check.user);
    startParam = check.data.start_param || startParam;
    verified = true;
  } else if (msg.initData && !BOT_TOKEN) {
    const unsafe = readInitDataUnsafe(msg.initData);
    if (unsafe) {
      user = normalizeUser(unsafe.user);
      startParam = unsafe.data.start_param || startParam;
    }
    demo = true;
  }

  if (!user) user = normalizeUser(msg.user);
  if (!user) {
    sendRaw(conn, { t: 'auth_error', message: 'Не удалось получить профиль.' });
    return;
  }
  if (!user.id) {
    sendRaw(conn, { t: 'auth_error', message: 'Некорректный идентификатор профиля.' });
    return;
  }

  if (BOT_TOKEN && !verified) {
    sendRaw(conn, { t: 'auth_error', message: 'Вход возможен только из MAX.' });
    return;
  }

  const uid = `max_${user.id}`;
  const profile = store.ensure(uid, { name: user.name, avatar: user.avatar });

  const existing = sessions.get(uid);
  if (existing && existing.conn && existing.conn !== conn) {
    const oldConn = existing.conn;
    existing.conn = null;
    oldConn.uid = null;
    try {
      oldConn.close(4001, 'replaced');
    } catch (err) {
      /* ignore */
    }
  }

  const session = existing || { uid, conn: null, roomCode: null, graceTimer: null, queueTimer: null };
  session.conn = conn;
  sessions.set(uid, session);
  conn.uid = uid;
  conn.demo = demo;

  if (!verified && BOT_TOKEN) return;

  sendRaw(conn, {
    t: 'auth_ok',
    ...profilePayload(uid),
    httpToken: admin.signToken(uid),
    config: { botLink: BOT_LINK, demo: !BOT_TOKEN, verified },
  });

  if (startParam.startsWith('ref_') && !profile.refBy) {
    const refUid = startParam.slice(4);
    if (refUid !== uid && store.get(refUid)) {
      store.markReferred(profile, refUid);
      store.creditReferral(refUid);
      send(uid, { t: 'toast', text: 'Друг приглашён: +100 монет', kind: 'good' });
      send(refUid, { t: 'toast', text: `${profile.name} пришёл по вашей ссылке: +100 монет`, kind: 'good' });
      const refSession = sessions.get(refUid);
      if (refSession && refSession.conn) {
        sendRaw(refSession.conn, { t: 'profile', ...profilePayload(refUid) });
      }
    }
  }

  if (session.roomCode && rooms.has(session.roomCode)) {
    const room = rooms.get(session.roomCode);
    const idx = room.uids.indexOf(uid);
    if (idx >= 0) {
      room.connected[idx] = true;
      clearTimeout(room.graceTimers[idx]);
      room.graceTimers[idx] = null;
      room.lastActivity = Date.now();
      if (!maybeStartWaitingRoom(room)) broadcastRoom(room);
    } else {
      session.roomCode = null;
    }
  }

  if (!session.roomCode && startParam.startsWith('d_')) {
    const code = startParam.slice(2).toUpperCase();
    if (rooms.has(code)) joinRoom(uid, code);
    else toast(uid, 'Комната по ссылке уже закрыта', 'bad');
  } else if (!session.roomCode && startParam.startsWith('r_') && rooms.has(startParam.slice(2).toUpperCase())) {
    joinRoom(uid, startParam.slice(2));
  }

  if (!session.roomCode) sendRaw(conn, { t: 'no_room' });

  // Любой игрок, зашедший в бота без комнаты, становится доступен для быстрого матча.
  if (!session.roomCode) tryMatch();

  broadcastOnline();
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = '';
    for (let i = 0; i < 5; i += 1) {
      code += alphabet[crypto.randomInt(alphabet.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function roomOf(uid) {
  const session = sessions.get(uid);
  if (!session || !session.roomCode) return null;
  return rooms.get(session.roomCode) || null;
}

function clearRoomTimers(room) {
  clearTimeout(room.botTimer);
  clearTimeout(room.turnTimer);
  room.botTimer = null;
  room.turnTimer = null;
}

function destroyRoom(room) {
  clearRoomTimers(room);
  for (const timer of room.graceTimers || []) clearTimeout(timer);
  rooms.delete(room.code);
  for (const uid of room.uids) {
    const session = sessions.get(uid);
    if (session && session.roomCode === room.code) session.roomCode = null;
  }
}

function createRoom(mode, meta, uids, start, size, gameMode) {
  const room = {
    code: newCode(),
    mode,
    size: Number(size) || meta.length,
    gameMode: gameMode === 'transfer' ? 'transfer' : 'classic',
    uids: uids.slice(),
    meta: meta.map((m) => ({ ...m })),
    connected: uids.map(() => true),
    game: null,
    result: null,
    rematch: new Set(),
    left: new Set(),
    botTimer: null,
    turnTimer: null,
    graceTimers: uids.map(() => null),
    createdAt: Date.now(),
    lastActivity: Date.now(),
  };
  rooms.set(room.code, room);
  for (const uid of uids) {
    const session = sessions.get(uid);
    if (session) session.roomCode = room.code;
  }
  if (start) startGame(room);
  else broadcastRoom(room);
  return room;
}

function maybeStartWaitingRoom(room) {
  if (!room || room.game || room.result) return false;
  const capacity = room.size || 2;
  if (room.meta.length < capacity) return false;
  for (let i = 0; i < room.meta.length; i += 1) {
    if (room.meta[i].bot) continue;
    if (!room.connected[i]) return false;
  }
  startGame(room);
  return true;
}

function startGame(room) {
  clearRoomTimers(room);
  room.result = null;
  room.forfeit = false;
  room.rematch.clear();
  room.connected = room.uids.map((uid) => {
    if (room.mode === 'bot' && String(uid).startsWith('bot_')) return true;
    const session = sessions.get(uid);
    return Boolean(session && session.conn);
  });
  room.game = new DurakGame(
    room.meta.map((m) => ({ id: m.uid, name: m.name })),
    Math.random,
    { mode: room.gameMode },
  );
  for (const meta of room.meta) {
    if (meta.bot) continue;
    const profile = store.get(meta.uid);
    if (profile) meta.rating = profile.rating;
  }
  room.lastActivity = Date.now();
  afterAction(room);
}

function roomView(room, idx) {
  return {
    code: room.code,
    mode: room.mode,
    size: room.size || room.meta.length,
    gameMode: room.gameMode || 'classic',
    status: room.result ? 'over' : room.game ? 'playing' : 'waiting',
    you: idx,
    waiting: !room.game,
    players: room.meta.map((m, i) => ({
      uid: m.uid,
      name: m.name,
      avatar: m.avatar,
      back: m.back,
      rating: m.rating,
      bot: Boolean(m.bot),
      connected: Boolean(room.connected[i]),
    })),
    result: room.result ? { ...room.result, you: idx } : null,
    game: room.game ? room.game.getStateFor(idx) : null,
    turnDeadline: room.turnDeadline || null,
  };
}

function broadcastRoom(room) {
  room.meta.forEach((meta, idx) => {
    if (meta.bot) return;
    if (room.left && room.left.has(meta.uid)) return;
    const session = sessions.get(meta.uid);
    if (!session || !session.conn) return;
    sendRaw(session.conn, { t: 'room', room: roomView(room, idx) });
  });
}

function afterAction(room) {
  room.lastActivity = Date.now();
  const game = room.game;
  if (!game) return;
  if (game.over) {
    room.turnDeadline = null;
    settle(room);
    return;
  }
  const turn = game.turnIndex;
  room.turnDeadline = turn !== null && room.meta[turn] && !room.meta[turn].bot
    ? Date.now() + TURN_LIMIT_MS
    : null;
  broadcastRoom(room);
  scheduleBot(room);
  scheduleTurn(room);
}

function scheduleBot(room) {
  clearTimeout(room.botTimer);
  room.botTimer = null;
  const game = room.game;
  if (!game || game.over) return;
  const idx = game.turnIndex;
  if (idx === null || !room.meta[idx] || !room.meta[idx].bot) return;
  room.botTimer = setTimeout(() => {
    if (room.game !== game || game.over) return;
    const action = chooseBotAction(game, idx) || fallbackAction(game, idx);
    if (!action) return;
    try {
      game.act(idx, action);
    } catch (err) {
      console.error('[bot]', err.message);
      const safe = game.phase === 'defend' ? { type: 'take' } : { type: 'pass' };
      try {
        game.act(idx, safe);
      } catch (err2) {
        console.error('[bot-safe]', err2.message);
        return;
      }
    }
    afterAction(room);
  }, 350 + Math.random() * 550);
}

function scheduleTurn(room) {
  clearTimeout(room.turnTimer);
  room.turnTimer = null;
  const game = room.game;
  if (!game || game.over) return;
  const idx = game.turnIndex;
  if (idx === null || (room.meta[idx] && room.meta[idx].bot)) return;
  room.turnTimer = setTimeout(() => {
    if (room.game !== game || game.over) return;
    const action = fallbackAction(game, idx);
    if (!action) return;
    try {
      game.act(idx, action);
    } catch (err) {
      console.error('[timer]', err.message);
      return;
    }
    afterAction(room);
  }, TURN_LIMIT_MS);
}

function settle(room) {
  if (room.result || !room.game) return;
  const game = room.game;
  const size = room.meta.length;
  const ranked = room.mode !== 'bot' && size === 2;
  const result = {
    winner: game.winner,
    durak: game.durak,
    draw: game.draw,
    drawByLimit: Boolean(game.drawByLimit),
    forfeit: Boolean(room.forfeit),
    ranked,
    finishedAt: Date.now(),
    deltas: new Array(size).fill(0),
    coins: new Array(size).fill(0),
    unlocked: Array.from({ length: size }, () => []),
  };

  for (let i = 0; i < size; i += 1) {
    const meta = room.meta[i];
    if (meta.bot) continue;
    const profile = store.get(meta.uid);
    if (!profile) continue;
    const outcome = game.draw ? 'draw' : game.winner === i ? 'win' : 'loss';
    const others = room.meta.filter((_, j) => j !== i);
    const oppRating = others.length
      ? Math.round(others.reduce((sum, m) => sum + (m.rating || 1000), 0) / others.length)
      : profile.rating;
    const applied = store.applyResult(profile, oppRating, outcome, ranked);
    result.deltas[i] = applied.delta;
    result.coins[i] = applied.coins;
    result.unlocked[i] = applied.unlocked;
  }

  room.result = result;
  if (room.tournamentId) {
    const winnerUid = !game.draw && result.winner !== null && room.meta[result.winner] ? room.meta[result.winner].uid : null;
    social.roomFinished(room.code, winnerUid);
  }
  room.lastActivity = Date.now();
  room.turnDeadline = null;
  clearRoomTimers(room);
  broadcastRoom(room);

  for (let i = 0; i < size; i += 1) {
    if (room.meta[i].bot) continue;
    const session = sessions.get(room.meta[i].uid);
    if (session && session.conn) sendRaw(session.conn, { t: 'profile', ...profilePayload(room.meta[i].uid) });
  }
}

function finishByForfeit(room, loserIdx) {
  if (!room.game || room.game.over) return;
  const game = room.game;
  game.over = true;
  game.draw = false;
  game.active[loserIdx] = false;
  const remaining = game.active.findIndex(Boolean);
  game.winner = remaining >= 0 ? remaining : room.meta.findIndex((_, i) => i !== loserIdx);
  game.durak = remaining >= 0 ? remaining : null;
  game.log.push({
    id: (game.logSeq += 1),
    text: room.meta[loserIdx].name + ' вышел из игры',
    kind: 'bad',
  });
  room.forfeit = true;
  settle(room);
}

function joinQueue(uid, rawSize, rawMode) {
  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;
  const gameMode = rawMode === 'transfer' ? 'transfer' : 'classic';
  const session = sessions.get(uid);
  if (!session || !session.conn) return;
  if (session.roomCode) {
    const currentRoom = rooms.get(session.roomCode);
    if (currentRoom && currentRoom.game && !currentRoom.game.over) return;
    leaveRoom(uid);
  }
  if (queue.some((entry) => entry.uid === uid)) {
    tryMatch();
    return;
  }
  queue.push({ uid, size, gameMode, since: Date.now() });
  send(uid, { t: 'queue', status: 'searching', size });
  session.queueTimer = setTimeout(() => {
    if (queue.some((entry) => entry.uid === uid)) {
      send(uid, { t: 'queue', status: 'empty' });
    }
  }, 5000);
  tryMatch();
}

function idleOnlineUids() {
  const out = [];
  for (const [uid, session] of sessions.entries()) {
    if (!session || !session.conn || session.roomCode) continue;
    if (queue.some((entry) => entry.uid === uid)) continue;
    if (!store.get(uid)) continue;
    out.push(uid);
  }
  return out;
}

function removeFromQueue(uid) {
  const idx = queue.findIndex((entry) => entry.uid === uid);
  if (idx >= 0) queue.splice(idx, 1);
  const session = sessions.get(uid);
  if (session) {
    clearTimeout(session.queueTimer);
    session.queueTimer = null;
  }
}

function tryMatch() {
  let matchedAny = true;
  while (matchedAny) {
    matchedAny = false;
    for (const size of [2, 3, 4, 5, 6]) {
      for (const gameMode of ['classic', 'transfer']) {
      const group = queue.filter((entry) => entry.size === size && entry.gameMode === gameMode);
      if (!group.length) continue;

      for (let k = group.length - 1; k >= 0; k -= 1) {
        const session = sessions.get(group[k].uid);
        if (!session || !session.conn) {
          const qi = queue.indexOf(group[k]);
          if (qi >= 0) queue.splice(qi, 1);
          group.splice(k, 1);
        }
      }

      // К очереди подключаются и те, кто просто зашёл в бота и сидит на главном экране.
      const idle = idleOnlineUids();
      if (group.length + idle.length < size) continue;

      const picked = group.slice(0, size);
      let need = size - picked.length;
      for (const idleUid of idle) {
        if (need <= 0) break;
        picked.push({ uid: idleUid, size, gameMode, auto: true, since: Date.now() });
        need -= 1;
      }
      const profiles = picked.map((entry) => store.get(entry.uid));
      if (profiles.some((profile) => !profile)) continue;

      for (const entry of picked) {
        const qi = queue.indexOf(entry);
        if (qi >= 0) queue.splice(qi, 1);
        const session = sessions.get(entry.uid);
        if (session) {
          clearTimeout(session.queueTimer);
          session.queueTimer = null;
        }
      }

      const meta = profiles.map((profile) => ({
        uid: profile.uid,
        name: profile.name,
        avatar: profile.avatar,
        back: profile.back,
        rating: profile.rating,
        bot: false,
      }));
      for (const entry of picked) send(entry.uid, { t: 'queue', status: 'matched', size });
      const room = createRoom('pvp', meta, picked.map((entry) => entry.uid), true, size, gameMode);
      broadcastRoom(room);
      matchedAny = true;
      break;
      }
      if (matchedAny) break;
    }
  }
}

function createFriendRoom(uid, rawSize, rawMode, rawPass) {
  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;
  const gameMode = rawMode === 'transfer' ? 'transfer' : 'classic';
  const session = sessions.get(uid);
  if (!session) return;
  removeFromQueue(uid);
  if (session.roomCode) leaveRoom(uid);
  const profile = store.get(uid);
  const room = createRoom(
    'pvp',
    [{ uid, name: profile.name, avatar: profile.avatar, back: profile.back, rating: profile.rating, bot: false }],
    [uid],
    false,
    size,
    gameMode,
  );
  const password = String(rawPass || '').replace(/[^0-9]/g, '').slice(0, 4);
  if (password) room.password = password;
  send(uid, { t: 'room_created', code: room.code, size, gameMode, password: room.password || '' });
  broadcastRoom(room);
}

function joinRoom(uid, rawCode, rawPass) {
  const code = String(rawCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!code) {
    toast(uid, 'Введите код комнаты', 'bad');
    return;
  }
  const room = rooms.get(code);
  if (!room) {
    toast(uid, 'Комната не найдена', 'bad');
    return;
  }
  const session = sessions.get(uid);
  if (!session) return;
  if (room.password && String(rawPass || '') !== room.password) {
    toast(uid, 'Неверный пароль комнаты', 'bad');
    return;
  }
  removeFromQueue(uid);

  const existingIdx = room.uids.indexOf(uid);
  if (existingIdx >= 0) {
    room.connected[existingIdx] = true;
    clearTimeout(room.graceTimers[existingIdx]);
    room.graceTimers[existingIdx] = null;
    room.lastActivity = Date.now();
    session.roomCode = room.code;
    if (!maybeStartWaitingRoom(room)) broadcastRoom(room);
    return;
  }

  if (room.game) {
    toast(uid, 'В этой комнате уже идёт игра', 'bad');
    return;
  }
  const capacity = room.size || 2;
  if (room.meta.length >= capacity) {
    toast(uid, 'Комната заполнена', 'bad');
    return;
  }

  const profile = store.get(uid);
  room.meta.push({ uid, name: profile.name, avatar: profile.avatar, back: profile.back, rating: profile.rating, bot: false });
  room.uids.push(uid);
  room.connected.push(true);
  room.graceTimers.push(null);
  room.lastActivity = Date.now();
  session.roomCode = room.code;
  if (!maybeStartWaitingRoom(room)) broadcastRoom(room);
  else {
    for (const meta of room.meta) {
      if (meta.uid !== uid && !meta.bot) toast(meta.uid, `${profile.name} присоединился к столу`, 'good');
    }
  }
}

function startBotGame(uid, rawSize, rawMode) {
  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;
  const gameMode = rawMode === 'transfer' ? 'transfer' : 'classic';
  const session = sessions.get(uid);
  if (!session) return;
  removeFromQueue(uid);
  if (session.roomCode) leaveRoom(uid);
  const profile = store.get(uid);
  const code = newCode();
  const botNames = ['Бот Аркадий', 'Бот Борис', 'Бот Виктор', 'Бот Глеб', 'Бот Денис'];
  const meta = [{ uid, name: profile.name, avatar: profile.avatar, back: profile.back, rating: profile.rating, bot: false }];
  const uids = [uid];
  for (let k = 1; k < size; k += 1) {
    const botUid = 'bot_' + code + '_' + k;
    uids.push(botUid);
    meta.push({
      uid: botUid,
      name: botNames[k - 1] || ('Бот ' + k),
      avatar: '',
      back: k === 1 ? 'gold' : 'classic',
      rating: 880 + crypto.randomInt(240),
      bot: true,
    });
  }
  const room = createRoom('bot', meta, uids, false, size, gameMode);
  session.roomCode = room.code;
  startGame(room);
}

function leaveRoom(uid) {
  const session = sessions.get(uid);
  if (!session || !session.roomCode) return;
  const room = rooms.get(session.roomCode);
  session.roomCode = null;
  if (!room) return;
  const idx = room.uids.indexOf(uid);
  if (idx < 0) return;
  room.left.add(uid);

  if (room.game && !room.game.over) {
    finishByForfeit(room, idx);
    room.connected[idx] = false;
  } else if (!room.game) {
    // Комната ожидания: автор закрывает её, гость просто освобождает место.
    if (idx === 0) {
      for (const meta of room.meta) {
        if (meta.uid !== uid && !meta.bot) toast(meta.uid, 'Комната закрыта', 'info');
      }
      destroyRoom(room);
      return;
    }
    room.meta.splice(idx, 1);
    room.uids.splice(idx, 1);
    room.connected.splice(idx, 1);
    room.graceTimers.splice(idx, 1);
    room.lastActivity = Date.now();
    broadcastRoom(room);
    return;
  } else {
    room.connected[idx] = false;
    broadcastRoom(room);
  }

  for (let i = 0; i < room.meta.length; i += 1) {
    if (i === idx) continue;
    if (room.meta[i] && !room.meta[i].bot) {
      toast(room.meta[i].uid, room.meta[idx].name + ' покинул стол', 'info');
    }
  }
  setTimeout(() => {
    const current = rooms.get(room.code);
    if (current) destroyRoom(current);
  }, 60000);
}

function handleAction(uid, msg) {
  const room = roomOf(uid);
  if (!room || !room.game || room.result) return;
  const idx = room.uids.indexOf(uid);
  if (idx < 0) return;
  const action = msg.a;
  if (!action || typeof action.type !== 'string') return;
  if (!['play', 'beat', 'take', 'pass', 'transfer'].includes(action.type)) return;
  try {
    room.game.act(idx, {
      type: action.type,
      cardId: typeof action.cardId === 'string' ? action.cardId : undefined,
      cardIds: Array.isArray(action.cardIds)
        ? action.cardIds.filter((id) => typeof id === 'string').slice(0, 6)
        : undefined,
      index: Number.isInteger(action.index) ? action.index : undefined,
    });
  } catch (err) {
    toast(uid, err.message, 'bad');
    return;
  }
  afterAction(room);
}

function handleEmote(uid, msg) {
  const room = roomOf(uid);
  if (!room) return;
  const text = String(msg.text || '');
  if (!EMOTES.includes(text)) return;
  const now = Date.now();
  const last = room.lastEmoteAt || 0;
  if (now - last < 2500) return;
  room.lastEmoteAt = now;
  for (const meta of room.meta) {
    if (meta.uid === uid || meta.bot) continue;
    send(meta.uid, { t: 'emote', text, from: 'opp' });
  }
}

function sendPlayers(uid) {
  const list = [];
  for (const [id, session] of sessions.entries()) {
    if (id === uid || !session || !session.conn) continue;
    const profile = store.get(id);
    if (!profile) continue;
    list.push({ uid: id, name: profile.name, rating: profile.rating || 0 });
  }
  list.sort((a, b) => b.rating - a.rating);
  send(uid, { t: 'players', list: list.slice(0, 40) });
}

async function handleInvite(uid, msg) {
  const to = String(msg.to || '');
  const me = store.get(uid);
  const target = store.get(to);
  if (!me) return;
  if (!target) {
    toast(uid, 'Игрок не найден', 'bad');
    return;
  }
  if (to === uid) {
    toast(uid, 'Это ваша карточка', 'bad');
    return;
  }
  const session = sessions.get(uid);
  const now = Date.now();
  if (session) {
    if (now - (session.lastInviteAt || 0) < 15000) {
      toast(uid, 'Подождите 15 секунд перед следующим приглашением', 'bad');
      return;
    }
    session.lastInviteAt = now;
  }
  const ok = await sendMaxMessage(
    to,
    `${me.name}: давай сыграем с тобой партию в «Дурак»!`,
  );
  toast(uid, ok ? `Приглашение отправлено: ${target.name}` : 'Не удалось отправить приглашение', ok ? 'good' : 'bad');
}

function handleRematch(uid) {
  const room = roomOf(uid);
  if (!room || !room.result) return;
  if (room.mode === 'bot') {
    startGame(room);
    broadcastRoom(room);
    return;
  }
  const humans = room.meta.filter((meta) => !meta.bot && !(room.left && room.left.has(meta.uid)));
  if (humans.length < 2) {
    toast(uid, 'Соперники уже вышли', 'bad');
    return;
  }
  room.rematch.add(uid);
  toast(uid, 'Ждём остальных…', 'info');
  for (const meta of humans) {
    if (meta.uid === uid || room.rematch.has(meta.uid)) continue;
    send(meta.uid, { t: 'toast', text: 'Соперник предлагает реванш', kind: 'info' });
  }
  if (room.rematch.size >= humans.length) {
    startGame(room);
    broadcastRoom(room);
  }
}


function socialPayload(uid) {
  const socialSettings = admin.settings.social;
  return {
    t: 'social',
    clans: social.listClans(uid),
    myClan: social.myClan(uid),
    general: social.generalChat(),
    tournaments: social.listTournaments(),
    clanCost: socialSettings.clanCost,
    chatMinGames: socialSettings.chatMinGames,
    clanChatMinGames: socialSettings.clanChatMinGames,
  };
}

function sendSocial(uid) {
  send(uid, socialPayload(uid));
}

function clanMembers(clanId) {
  const clan = social.data.clans.find((c) => c.id === clanId);
  return clan ? clan.members.slice() : [];
}

function handleClanCreate(uid, msg) {
  try {
    social.createClan(uid, msg || {});
    toast(uid, 'Клан создан', 'good');
    sendSocial(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleClanJoin(uid, msg) {
  try {
    social.joinClan(uid, String((msg && msg.id) || ''));
    toast(uid, 'Вы вступили в клан', 'good');
    sendSocial(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleClanLeave(uid) {
  try {
    social.leaveClan(uid);
    toast(uid, 'Вы вышли из клана', 'info');
    sendSocial(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleClanKick(uid, msg) {
  try {
    social.kick(uid, String((msg && msg.uid) || ''));
    toast(uid, 'Участник исключён', 'info');
    sendSocial(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleClanChat(uid, msg) {
  try {
    const clanId = String((msg && msg.id) || '');
    send(uid, { t: 'clan_chat', id: clanId, messages: social.clanChat(uid, clanId) });
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleClanSay(uid, msg) {
  try {
    const clanId = String((msg && msg.id) || '');
    const out = social.postClan(uid, clanId, (msg && msg.text) || '');
    for (const member of clanMembers(clanId)) {
      send(member, { t: 'clan_msg', id: clanId, msg: out });
    }
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleChatSay(uid, msg) {
  try {
    const out = social.postGeneral(uid, (msg && msg.text) || '');
    for (const [otherUid, session] of sessions) {
      if (session && session.conn) send(otherUid, { t: 'chat_msg', msg: out });
    }
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleTourCreate(uid, msg) {
  try {
    const profile = store.get(uid);
    if (!profile) return;
    const tour = social.createTournament({
      title: String((msg && msg.title) || '').trim() || `Турнир ${profile.name}`,
      fee: Math.max(0, Math.round(Number(msg && msg.fee) || 0)),
      size: [2, 3, 4, 5, 6].includes(Number(msg && msg.size)) ? Number(msg.size) : 2,
      startsAt: Date.now() + 30 * 60 * 1000,
    });
    social.registerTournament(uid, tour.id);
    toast(uid, 'Турнир создан, взнос списан', 'good');
    send(uid, { t: 'tournaments', list: social.listTournaments() });
    const session = sessions.get(uid);
    if (session && session.conn) sendRaw(session.conn, { t: 'profile', ...profilePayload(uid) });
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleTourRegister(uid, msg) {
  try {
    social.registerTournament(uid, String((msg && msg.id) || ''));
    toast(uid, 'Вы записаны в турнир', 'good');
    const tour = social.data.tournaments.find((t) => t.id === String((msg && msg.id) || ''));
    if (tour && tour.status === 'upcoming' && tour.participants.length >= tour.size) {
      startTournamentRooms(tour.id);
    }
    send(uid, { t: 'tournaments', list: social.listTournaments() });
    sendRaw(sessions.get(uid).conn, { t: 'profile', ...profilePayload(uid) });
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function startTournamentRooms(id) {
  const tour = social.beginTournament(id);
  const online = tour.participants.filter((uid) => {
    const session = sessions.get(uid);
    return session && session.conn;
  });
  if (online.length < 2) {
    social.cancelTournament(tour.id, 'Мало участников онлайн');
    return { ok: false, error: 'Мало игроков онлайн, турнир отменён и взносы возвращены' };
  }
  const groups = [];
  for (let i = 0; i < online.length; i += tour.size) {
    const group = online.slice(i, i + tour.size);
    if (group.length >= 2) groups.push(group);
  }
  const codes = [];
  for (const group of groups) {
    const meta = group.map((uid) => {
      const profile = store.get(uid);
      return {
        uid,
        name: profile ? profile.name : 'Игрок',
        avatar: profile ? profile.avatar : '',
        back: profile ? profile.back : 'classic',
        rating: profile ? profile.rating : 1000,
        bot: false,
      };
    });
    const room = createRoom('pvp', meta, group, true, group.length, 'classic');
    room.tournamentId = tour.id;
    codes.push(room.code);
  }
  social.setRooms(tour.id, codes, groups);
  for (const uid of online) {
    send(uid, { t: 'tournaments', list: social.listTournaments() });
  }
  return { ok: true, rooms: codes.length, players: online.length };
}

function handleBoard(uid, msg) {
  const period = msg.period === 'week' ? 'week' : 'all';
  const top = store.top(period, 50).map((profile, index) => ({
    rank: index + 1,
    uid: profile.uid,
    name: profile.name,
    avatar: profile.avatar,
    rating: profile.rating,
    wins: profile.wins,
    weeklyWins: profile.weeklyWins,
    me: profile.uid === uid,
  }));
  const profile = store.get(uid);
  send(uid, {
    t: 'board',
    period,
    top,
    me: profile ? { rank: store.rankOf(uid, period), ...publicProfile(profile) } : null,
  });
}

function handleDaily(uid) {
  const profile = store.get(uid);
  if (!profile) return;
  const result = store.claimDaily(profile);
  if (!result.ok) {
    toast(uid, 'Сегодня бонус уже получен', 'info');
    return;
  }
  send(uid, { t: 'toast', text: `Ежедневный бонус: +${result.coins} монет`, kind: 'good' });
  for (const id of result.unlocked) {
    const ach = ACHIEVEMENTS.find((a) => a.id === id);
    if (ach) toast(uid, `Достижение: ${ach.title}`, 'good');
  }
  send(uid, { t: 'profile', ...profilePayload(uid) });
}

function handleBuyBack(uid, msg) {
  const profile = store.get(uid);
  if (!profile) return;
  const id = String(msg.backId || '');
  if (profile.backs.includes(id)) {
    store.selectBack(profile, id);
  } else {
    const result = store.buyBack(profile, id);
    if (!result.ok) {
      toast(uid, result.reason === 'coins' ? 'Не хватает монет' : 'Такая рубашка недоступна', 'bad');
      return;
    }
  }
  send(uid, { t: 'profile', ...profilePayload(uid) });
  send(uid, { t: 'toast', text: 'Рубашка выбрана', kind: 'good' });
}

function handleDisconnect(conn) {
  const uid = conn.uid;
  if (!uid) return;
  const session = sessions.get(uid);
  if (!session || session.conn !== conn) return;
  session.conn = null;
  removeFromQueue(uid);
  broadcastOnline();

  if (!session.roomCode) return;
  const room = rooms.get(session.roomCode);
  if (!room) return;
  const idx = room.uids.indexOf(uid);
  if (idx < 0) return;
  room.connected[idx] = false;
  broadcastRoom(room);

  if (room.game && !room.game.over) {
    clearTimeout(room.graceTimers[idx]);
    room.graceTimers[idx] = setTimeout(() => {
      const current = rooms.get(room.code);
      if (!current || !current.game || current.game.over) return;
      if (current.connected[idx]) return;
      finishByForfeit(current, idx);
    }, DISCONNECT_GRACE_MS);
  }
  // Комнату ожидания не закрываем при потере связи: стол ждёт игрока,
  // ссылка остаётся рабочей, а сам игрок вернётся в неё при повторном входе.

  setTimeout(() => {
    const current = sessions.get(uid);
    if (!current || current.conn) return;
    const waitingRoom = current.roomCode ? rooms.get(current.roomCode) : null;
    if (waitingRoom && !waitingRoom.game) return;
    sessions.delete(uid);
  }, 30 * 60000);
}

wss.on('connection', (conn) => {
  conn.bucket = 0;
  conn.bucketAt = Date.now();
  conn.id = (wss.nextId = (wss.nextId || 0) + 1);

  conn.on('message', (text) => {
    const now = Date.now();
    if (now - conn.bucketAt > 1000) {
      conn.bucketAt = now;
      conn.bucket = 0;
    }
    conn.bucket += 1;
    if (conn.bucket > 40) {
      conn.close(1008, 'rate');
      return;
    }

    let msg;
    try {
      msg = JSON.parse(text);
    } catch (err) {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;

    try {
      if (msg.t === 'auth') {
        handleAuth(conn, msg);
        return;
      }
      const uid = conn.uid;
      if (!uid) {
        sendRaw(conn, { t: 'auth_error', message: 'Сначала войдите' });
        return;
      }
      switch (msg.t) {
        case 'ping':
          sendRaw(conn, { t: 'pong', at: Date.now() });
          break;
        case 'queue':
          joinQueue(uid, msg.size, msg.gameMode);
          break;
        case 'cancel_queue':
          removeFromQueue(uid);
          send(uid, { t: 'queue', status: 'canceled' });
          break;
        case 'create_room':
          createFriendRoom(uid, msg.size, msg.gameMode, msg.password);
          break;
        case 'join_room':
          joinRoom(uid, msg.code, msg.password);
          break;
        case 'play_bot':
          startBotGame(uid, msg.size, msg.gameMode);
          break;
        case 'leave_room':
          leaveRoom(uid);
          break;
        case 'players':
          sendPlayers(uid);
          break;
        case 'invite':
          handleInvite(uid, msg).catch((err) => console.error('[invite]', err.message));
          break;
        case 'action':
          handleAction(uid, msg);
          break;
        case 'emote':
          handleEmote(uid, msg);
          break;
        case 'rematch':
          handleRematch(uid);
          break;
        case 'social':
          sendSocial(uid);
          break;
        case 'clan_create':
          handleClanCreate(uid, msg);
          break;
        case 'clan_join':
          handleClanJoin(uid, msg);
          break;
        case 'clan_leave':
          handleClanLeave(uid);
          break;
        case 'clan_kick':
          handleClanKick(uid, msg);
          break;
        case 'clan_chat':
          handleClanChat(uid, msg);
          break;
        case 'clan_say':
          handleClanSay(uid, msg);
          break;
        case 'chat_say':
          handleChatSay(uid, msg);
          break;
        case 'tour_create':
          handleTourCreate(uid, msg);
          break;
        case 'tour_register':
          handleTourRegister(uid, msg);
          break;
        case 'board':
          handleBoard(uid, msg);
          break;
        case 'profile_upgrade': {
          const me = store.get(uid);
          if (!me) break;
          try {
            const res = store.upgradeLevel(me);
            toast(uid, 'Уровень ' + res.level + ': за победу теперь +' + res.level * 2 + ' монет', 'good');
            sendRaw(conn, { t: 'profile', ...profilePayload(uid) });
          } catch (err) {
            toast(uid, err.message, 'bad');
          }
          break;
        }
        case 'profile': {
          const payload = profilePayload(uid);
          if (payload) sendRaw(conn, { t: 'profile', ...payload });
          break;
        }
        case 'daily':
          handleDaily(uid);
          break;
        case 'buy_back':
          handleBuyBack(uid, msg);
          break;
        default:
          break;
      }
    } catch (err) {
      console.error('[message]', err);
    }
  });

  conn.on('close', () => handleDisconnect(conn));
});

const ADMIN_COOKIE = 'admin_sess';

function parseCookies(req) {
  const out = {};
  const raw = String(req.headers.cookie || '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sendJson(res, code, data, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, limit = 1000000) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (err) {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function requestBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  return proto + '://' + host;
}

function isAdminRequest(req) {
  return admin.verifyCookie(parseCookies(req)[ADMIN_COOKIE]);
}

async function handleHttp(req, res, url, pathname) {
  const method = req.method || 'GET';

  if (pathname === '/admin' || pathname === '/admin/') {
    const file = path.join(PUBLIC_DIR, 'admin.html');
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
      res.end(data);
    });
    return true;
  }

  if (pathname === '/api/config' && method === 'GET') {
    sendJson(res, 200, { botLink: BOT_LINK, demo: !BOT_TOKEN });
    return true;
  }

  if (!pathname.startsWith('/api/')) return false;

  if (pathname === '/api/shop' && method === 'GET') {
    sendJson(res, 200, { ok: true, ...admin.publicShop() });
    return true;
  }

  if (pathname === '/api/pay/create' && method === 'POST') {
    const body = await readJsonBody(req);
    const uid = admin.verifyToken(body && body.token);
    if (!uid) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' });
      return true;
    }
    try {
      const out = await admin.createPayment(uid, String((body && body.packId) || ''), requestBaseUrl(req));
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (pathname === '/api/pay/webhook' && method === 'POST') {
    const body = await readJsonBody(req);
    try {
      const out = await admin.handleWebhook(body || {});
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 200, { ok: false });
    }
    return true;
  }

  if (pathname === '/api/pay/status' && method === 'GET') {
    const uid = admin.verifyToken(url.searchParams.get('token'));
    if (!uid) {
      sendJson(res, 401, { ok: false });
      return true;
    }
    const id = url.searchParams.get('id');
    const purchase = admin.purchases.find((x) => x.id === id && x.uid === uid);
    sendJson(res, 200, {
      ok: true,
      status: purchase ? purchase.status : 'unknown',
      balance: admin.balance(uid),
      coins: purchase ? purchase.coins : 0,
    });
    return true;
  }

  if (pathname === '/api/ads/reward' && method === 'POST') {
    const body = await readJsonBody(req);
    const uid = admin.verifyToken(body && body.token);
    if (!uid) {
      sendJson(res, 401, { ok: false });
      return true;
    }
    try {
      sendJson(res, 200, admin.adReward(uid));
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (admin.tooManyAttempts(ip)) {
      sendJson(res, 429, { ok: false, error: 'Слишком много попыток' });
      return true;
    }
    const body = await readJsonBody(req);
    if (!admin.checkPassword(body && body.password)) {
      sendJson(res, 403, { ok: false, error: 'Неверный пароль' });
      return true;
    }
    const secure = String(req.headers['x-forwarded-proto'] || '').includes('https') || Boolean(req.socket.encrypted);
    res.setHeader('Set-Cookie', ADMIN_COOKIE + '=' + admin.cookieValue() + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + 7 * 86400 + (secure ? '; Secure' : ''));
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/logout' && method === 'POST') {
    res.setHeader('Set-Cookie', ADMIN_COOKIE + '=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/me') {
    sendJson(res, 200, { ok: true, authed: isAdminRequest(req) });
    return true;
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!isAdminRequest(req)) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' });
      return true;
    }
    if (pathname === '/api/admin/social') {
      sendJson(res, 200, { ok: true, ...social.adminOverview() });
      return true;
    }
    if (pathname === '/api/admin/tournaments' && method === 'POST') {
      const body = await readJsonBody(req);
      try {
        const tour = social.createTournament(body || {});
        sendJson(res, 200, { ok: true, tournament: tour });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return true;
    }
    if (pathname === '/api/admin/tournaments/start' && method === 'POST') {
      const body = await readJsonBody(req);
      try {
        sendJson(res, 200, startTournamentRooms(String((body && body.id) || '')));
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return true;
    }
    if (pathname === '/api/admin/clans/delete' && method === 'POST') {
      const body = await readJsonBody(req);
      social.deleteClan(String((body && body.id) || ''));
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (pathname === '/api/admin/chat/delete' && method === 'POST') {
      const body = await readJsonBody(req);
      social.deleteMessage(String((body && body.kind) || 'general'), String((body && body.id) || ''), Number((body && body.index) || 0));
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (pathname === '/api/admin/stats') {
      sendJson(res, 200, { ok: true, ...admin.stats(onlineCount) });
      return true;
    }
    if (pathname === '/api/admin/settings' && method === 'GET') {
      sendJson(res, 200, { ok: true, settings: admin.adminSettings() });
      return true;
    }
    if (pathname === '/api/admin/settings' && method === 'POST') {
      const body = await readJsonBody(req);
      try {
        sendJson(res, 200, { ok: true, settings: admin.updateSettings(body || {}) });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return true;
    }
    if (pathname === '/api/admin/users') {
      sendJson(res, 200, { ok: true, users: admin.listUsers(200) });
      return true;
    }
    if (pathname === '/api/admin/purchases') {
      sendJson(res, 200, { ok: true, purchases: admin.listPurchases(200) });
      return true;
    }
  }

  sendJson(res, 404, { ok: false, error: 'not found' });
  return true;
}

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (err) {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  if (pathname === '/admin' || pathname === '/admin/' || pathname.startsWith('/api/')) {
    handleHttp(req, res, url, pathname).catch(() => { try { res.writeHead(500); res.end('error'); } catch (err) {} });
    return;
  }
  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, online: onlineCount(), rooms: rooms.size, uptime: process.uptime() }));
    return;
  }
  if (pathname === '/api/config') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ botLink: BOT_LINK, demo: !BOT_TOKEN }));
    return;
  }

  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      if (pathname !== '/index.html' && !path.extname(pathname)) {
        const fallback = path.join(PUBLIC_DIR, 'index.html');
        fs.readFile(fallback, (readErr, data) => {
          if (readErr) {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
          res.end(data);
        });
        return;
      }
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(serveStatic);
server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head));

server.listen(PORT, () => {
  console.log(`[durak-max] http://localhost:${PORT} (MAX bot token: ${BOT_TOKEN ? 'yes' : 'no, demo mode'})`);
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[durak-max] port ${PORT} is already in use — another instance is running`);
    process.exit(0);
  }
  throw err;
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const idle = now - room.lastActivity;
    if (room.result && idle > 10 * 60000) destroyRoom(room);
    else if (!room.game && idle > WAITING_ROOM_TTL_MS) destroyRoom(room);
    else if (room.game && !room.game.over && idle > 60 * 60000) destroyRoom(room);
  }
}, 60000).unref();

function shutdown() {
  store.flush();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
