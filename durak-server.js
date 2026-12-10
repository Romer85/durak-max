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

const PORT = Number(process.env.PORT || 8080);
const BOT_TOKEN = String(process.env.MAX_BOT_TOKEN || '').trim();
const BOT_LINK = String(process.env.MAX_BOT_LINK || '').trim();
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'durak-data.json');
const TURN_LIMIT_MS = 90000;
const DISCONNECT_GRACE_MS = 60000;
const EMOTES = ['Бито!', 'Ну и карта…', 'Ха-ха!', 'Реванш?', 'Думай быстрее', 'Красиво'];

const store = new Store(DATA_FILE);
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
      broadcastRoom(room);
    } else {
      session.roomCode = null;
    }
  }

  if (!session.roomCode && startParam.startsWith('d_')) {
    const code = startParam.slice(2).toUpperCase();
    if (rooms.has(code)) joinRoom(uid, code);
    else toast(uid, 'Комната по ссылке уже закрыта', 'bad');
  }

  if (!session.roomCode) sendRaw(conn, { t: 'no_room' });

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

function createRoom(mode, meta, uids, start) {
  const room = {
    code: newCode(),
    mode,
    uids: uids.slice(),
    meta: meta.map((m) => ({ ...m })),
    connected: uids.map(() => true),
    game: null,
    result: null,
    rematch: new Set(),
    left: new Set(),
    botTimer: null,
    turnTimer: null,
    graceTimers: [null, null],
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
    const action = chooseBotAction(game, idx);
    if (!action) return;
    try {
      game.act(idx, action);
    } catch (err) {
      console.error('[bot]', err.message);
      return;
    }
    afterAction(room);
  }, 650 + Math.random() * 900);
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
  const ranked = room.mode !== 'bot';
  const result = {
    winner: game.winner,
    draw: game.draw,
    forfeit: Boolean(room.forfeit),
    ranked,
    finishedAt: Date.now(),
    deltas: [0, 0],
    coins: [0, 0],
    unlocked: [[], []],
  };

  for (let i = 0; i < room.meta.length; i += 1) {
    const meta = room.meta[i];
    if (meta.bot) continue;
    const profile = store.get(meta.uid);
    if (!profile) continue;
    const outcome = game.draw ? 'draw' : game.winner === i ? 'win' : 'loss';
    const oppRating = room.meta[1 - i] ? room.meta[1 - i].rating : profile.rating;
    const applied = store.applyResult(profile, oppRating, outcome, ranked);
    result.deltas[i] = applied.delta;
    result.coins[i] = applied.coins;
    result.unlocked[i] = applied.unlocked;
  }

  room.result = result;
  room.lastActivity = Date.now();
  room.turnDeadline = null;
  clearRoomTimers(room);
  broadcastRoom(room);

  for (let i = 0; i < room.meta.length; i += 1) {
    if (room.meta[i].bot) continue;
    const session = sessions.get(room.meta[i].uid);
    if (session && session.conn) sendRaw(session.conn, { t: 'profile', ...profilePayload(room.meta[i].uid) });
  }
}

function finishByForfeit(room, loserIdx) {
  if (!room.game || room.game.over) return;
  room.game.over = true;
  room.game.winner = 1 - loserIdx;
  room.game.draw = false;
  room.game.log.push({
    id: (room.game.logSeq += 1),
    text: `${room.meta[loserIdx].name} вышел из игры`,
    kind: 'bad',
  });
  room.forfeit = true;
  settle(room);
}

function joinQueue(uid) {
  const session = sessions.get(uid);
  if (!session || !session.conn) return;
  if (session.roomCode) leaveRoom(uid);
  if (queue.some((entry) => entry.uid === uid)) return;
  queue.push({ uid, since: Date.now() });
  send(uid, { t: 'queue', status: 'searching' });
  session.queueTimer = setTimeout(() => {
    if (queue.some((entry) => entry.uid === uid)) {
      send(uid, { t: 'queue', status: 'empty' });
    }
  }, 9000);
  tryMatch();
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
  while (queue.length >= 2) {
    const first = queue.shift();
    const second = queue.shift();
    const firstSession = sessions.get(first.uid);
    const secondSession = sessions.get(second.uid);
    if (!firstSession || !firstSession.conn) continue;
    if (!secondSession || !secondSession.conn) continue;

    clearTimeout(firstSession.queueTimer);
    clearTimeout(secondSession.queueTimer);
    firstSession.queueTimer = null;
    secondSession.queueTimer = null;

    const a = store.get(first.uid);
    const b = store.get(second.uid);
    if (!a || !b) continue;

    const meta = [
      { uid: a.uid, name: a.name, avatar: a.avatar, back: a.back, rating: a.rating, bot: false },
      { uid: b.uid, name: b.name, avatar: b.avatar, back: b.back, rating: b.rating, bot: false },
    ];
    send(first.uid, { t: 'queue', status: 'matched' });
    send(second.uid, { t: 'queue', status: 'matched' });
    const room = createRoom('pvp', meta, [a.uid, b.uid], true);
    broadcastRoom(room);
  }
}

function createFriendRoom(uid) {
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
  );
  send(uid, { t: 'room_created', code: room.code });
  broadcastRoom(room);
}

function joinRoom(uid, rawCode) {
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
  removeFromQueue(uid);

  const existingIdx = room.uids.indexOf(uid);
  if (existingIdx >= 0) {
    room.connected[existingIdx] = true;
    clearTimeout(room.graceTimers[existingIdx]);
    session.roomCode = room.code;
    broadcastRoom(room);
    return;
  }

  if (room.game) {
    toast(uid, 'В этой комнате уже идёт игра', 'bad');
    return;
  }
  if (room.meta.length >= 2) {
    toast(uid, 'Комната заполнена', 'bad');
    return;
  }

  const profile = store.get(uid);
  room.meta.push({ uid, name: profile.name, avatar: profile.avatar, back: profile.back, rating: profile.rating, bot: false });
  room.uids.push(uid);
  room.connected.push(true);
  session.roomCode = room.code;
  startGame(room);
  broadcastRoom(room);
}

function startBotGame(uid) {
  const session = sessions.get(uid);
  if (!session) return;
  removeFromQueue(uid);
  if (session.roomCode) leaveRoom(uid);
  const profile = store.get(uid);
  const code = newCode();
  const botUid = `bot_${code}`;
  const botRating = 880 + crypto.randomInt(240);
  const room = {
    code,
    mode: 'bot',
    uids: [uid, botUid],
    meta: [
      { uid, name: profile.name, avatar: profile.avatar, back: profile.back, rating: profile.rating, bot: false },
      { uid: botUid, name: 'Бот Аркадий', avatar: '', back: 'gold', rating: botRating, bot: true },
    ],
    connected: [true, true],
    game: null,
    result: null,
    rematch: new Set(),
    left: new Set(),
    botTimer: null,
    turnTimer: null,
    graceTimers: [null, null],
    createdAt: Date.now(),
    lastActivity: Date.now(),
  };
  rooms.set(code, room);
  session.roomCode = code;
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
    destroyRoom(room);
    return;
  } else {
    room.connected[idx] = false;
    broadcastRoom(room);
  }

  const otherIdx = 1 - idx;
  if (room.meta[otherIdx] && !room.meta[otherIdx].bot) {
    toast(room.meta[otherIdx].uid, 'Соперник покинул стол', 'info');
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
  if (!['play', 'beat', 'take', 'pass', 'done'].includes(action.type)) return;
  try {
    room.game.act(idx, {
      type: action.type,
      cardId: typeof action.cardId === 'string' ? action.cardId : undefined,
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
  const idx = room.uids.indexOf(uid);
  const other = room.meta[1 - idx];
  if (other && !other.bot) {
    send(other.uid, { t: 'emote', text, from: 'opp' });
  }
}

function handleRematch(uid) {
  const room = roomOf(uid);
  if (!room || !room.result) return;
  if (room.mode === 'bot') {
    startGame(room);
    broadcastRoom(room);
    return;
  }
  const opponent = room.meta[1 - room.uids.indexOf(uid)];
  if (!opponent || opponent.bot) return;
  const opponentSession = sessions.get(opponent.uid);
  if (!opponentSession || !opponentSession.conn || (room.left && room.left.has(opponent.uid))) {
    toast(uid, 'Соперник уже вышел', 'bad');
    return;
  }
  room.rematch.add(uid);
  toast(uid, 'Ждём соперника…', 'info');
  send(opponent.uid, { t: 'toast', text: 'Соперник предлагает реванш', kind: 'info' });
  if (room.rematch.size >= 2) {
    startGame(room);
    broadcastRoom(room);
  }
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
  } else if (!room.game) {
    setTimeout(() => {
      const current = rooms.get(room.code);
      if (current && !current.game && !current.connected[idx]) destroyRoom(current);
    }, 45000);
  }

  setTimeout(() => {
    const current = sessions.get(uid);
    if (current && !current.conn) sessions.delete(uid);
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
          joinQueue(uid);
          break;
        case 'cancel_queue':
          removeFromQueue(uid);
          send(uid, { t: 'queue', status: 'canceled' });
          break;
        case 'create_room':
          createFriendRoom(uid);
          break;
        case 'join_room':
          joinRoom(uid, msg.code);
          break;
        case 'play_bot':
          startBotGame(uid);
          break;
        case 'leave_room':
          leaveRoom(uid);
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
        case 'board':
          handleBoard(uid, msg);
          break;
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
    else if (!room.game && idle > 10 * 60000) destroyRoom(room);
    else if (room.game && !room.game.over && idle > 60 * 60000) destroyRoom(room);
  }
}, 60000).unref();

function shutdown() {
  store.flush();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
