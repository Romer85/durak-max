'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { WebSocketServer } = require('./ws-server');
const { DurakGame } = require('./durak-engine');
const { chooseBotAction, fallbackAction } = require('./durak-bot');
const { Store, ACHIEVEMENTS, CARD_BACKS, TABLE_SKINS, TITLES, publicProfile } = require('./durak-store');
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
const EMOTES = ['Бито!', 'Ну и карта…', 'Ха-ха!', 'Реванш?', 'Думай быстрее', 'Красиво', 'Хороший ход!', 'Повезло!', 'Беру!', 'Ещё по одной'];

const store = new Store(DATA_FILE);
const admin = new DurakAdmin(store, path.dirname(DATA_FILE));
store.setSettingsProvider(() => admin.settings);
const social = new Social(store, path.dirname(DATA_FILE), () => admin.settings.social);

function features() {
  return admin.settings.features;
}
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

async function sendMaxMessage(uid, text, startPayload = '') {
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
            payload: startPayload || `inv_${userId}`,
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
  const season = store.seasonView(profile);
  const referrals = (profile.refUids || [])
    .map((id) => store.get(id))
    .filter(Boolean)
    .map((p) => ({
      uid: p.uid,
      name: p.name,
      games: p.games || 0,
      rating: p.rating || 1000,
      active: Boolean(p.refRewarded || (p.games || 0) > 0),
    }));
  return {
    profile: { ...publicProfile(profile), league: season.league },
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
    tables: TABLE_SKINS.map((t) => ({
      id: t.id,
      title: t.title,
      price: t.price,
      colors: t.colors,
      owned: profile.tables.includes(t.id),
    })),
    titles: TITLES.map((t) => ({
      id: t.id,
      title: t.title,
      price: t.price,
      owned: profile.titles.includes(t.id),
      active: profile.title === t.id,
      locked: Boolean((t.friends && profile.friends < t.friends) || (t.duelWins && profile.duelWins < t.duelWins)),
    })),
    quests: store.questView(profile),
    pass: store.passView(profile),
    season,
    referrals,
    features: admin.publicFeatures(),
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
    config: { botLink: BOT_LINK, demo: !BOT_TOKEN, verified, features: admin.publicFeatures() },
  });

  if (profile.seasonReward) {
    const reward = profile.seasonReward;
    profile.seasonReward = null;
    store.save();
    if (reward.coins > 0) {
      toast(uid, `Награда за прошлый сезон: +${reward.coins} монет (${reward.icon} ${reward.league})`, 'good');
    }
  }

  const refF = features().referral;
  if (refF.enabled && startParam.startsWith('ref_') && !profile.refBy) {
    const refUid = startParam.slice(4);
    if (refUid !== uid && store.get(refUid)) {
      store.markReferred(profile, refUid);
      store.creditReferral(refUid, uid);
      send(uid, { t: 'toast', text: `Друг приглашён: +${refF.welcomeCoins} монет`, kind: 'good' });
      send(refUid, { t: 'toast', text: `${profile.name} пришёл по вашей ссылке: +${refF.signupBonus} монет. Ещё +${refF.firstGameBonus} после первой партии!`, kind: 'good' });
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

function refundEscrow(room) {
  if (!room || !room.escrow) return;
  for (const [uid, amount] of Object.entries(room.escrow)) {
    const profile = store.get(uid);
    if (profile && amount > 0) store.addCoins(profile, amount);
  }
  room.escrow = null;
}

function destroyRoom(room) {
  clearRoomTimers(room);
  for (const timer of room.graceTimers || []) clearTimeout(timer);
  refundEscrow(room);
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
    bet: 0,
    escrow: null,
    botDifficulty: null,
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
    room.meta.map((m) => ({ id: m.uid, name: m.name, bot: Boolean(m.bot) })),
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
    bet: room.bet || 0,
    botDifficulty: room.botDifficulty || null,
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
  const bf = features().bot;
  const minMs = Math.max(0, Number(bf.thinkMinMs) || 350);
  const maxMs = Math.max(minMs, Number(bf.thinkMaxMs) || 900);
  const difficulty = room.botDifficulty || 'normal';
  room.botTimer = setTimeout(() => {
    if (room.game !== game || game.over) return;
    const action = chooseBotAction(game, idx, difficulty) || fallbackAction(game, idx);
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
  }, minMs + Math.random() * (maxMs - minMs));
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
    bet: room.bet || 0,
    duel: null,
    doubled: new Array(size).fill(false),
    finishedAt: Date.now(),
    deltas: new Array(size).fill(0),
    coins: new Array(size).fill(0),
    baseCoins: new Array(size).fill(0),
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
    const rec = store.recordMatch(profile, {
      outcome,
      ranked,
      mode: room.mode,
      players: size,
      opp: others.map((m) => m.name).slice(0, 2).join(', '),
      trump: game.trump,
      delta: applied.delta,
      coins: applied.coins,
    });
    if (rec && rec.refBonus) {
      const refUid = rec.refBonus.uid;
      toast(refUid, `Друг ${profile.name} сыграл первую партию: +${rec.refBonus.coins} монет`, 'good');
      const refSession = sessions.get(refUid);
      if (refSession && refSession.conn) {
        sendRaw(refSession.conn, { t: 'profile', ...profilePayload(refUid) });
      }
    }
    result.deltas[i] = applied.delta;
    result.coins[i] = applied.coins;
    result.baseCoins[i] = applied.coins;
    result.unlocked[i] = applied.unlocked;
  }

  // Банк дуэли: победитель забирает всё, при ничьей ставки возвращаются.
  if (room.bet > 0 && room.escrow) {
    const entries = Object.entries(room.escrow);
    const pool = entries.reduce((sum, [, amount]) => sum + (Number(amount) || 0), 0);
    if (game.draw) {
      for (const [escrowUid, amount] of entries) {
        const p = store.get(escrowUid);
        if (p && amount > 0) {
          store.addCoins(p, amount);
          const idx = room.uids.indexOf(escrowUid);
          if (idx >= 0) result.coins[idx] += amount;
        }
      }
      result.duel = { bet: room.bet, pool, winner: null, refunded: true };
    } else {
      const winnerIdx = game.winner;
      if (winnerIdx !== null && winnerIdx !== undefined && room.uids[winnerIdx]) {
        const winnerProfile = store.get(room.uids[winnerIdx]);
        if (winnerProfile) {
          store.addCoins(winnerProfile, pool);
          store.addDuelWin(winnerProfile);
          result.coins[winnerIdx] += pool;
        }
      }
      result.duel = { bet: room.bet, pool, winner: winnerIdx };
    }
    room.escrow = null;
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

function createFriendRoom(uid, rawSize, rawMode, rawPass, rawBet) {
  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;
  const gameMode = rawMode === 'transfer' ? 'transfer' : 'classic';
  const session = sessions.get(uid);
  if (!session) return;
  removeFromQueue(uid);
  if (session.roomCode) leaveRoom(uid);
  const profile = store.get(uid);
  if (!profile) return;
  const duelF = features().duel;
  let bet = 0;
  if (duelF.enabled && size === 2) {
    const wanted = Number(rawBet) || 0;
    if ((duelF.bets || []).map(Number).includes(wanted)) bet = wanted;
  }
  if (bet > 0) {
    if (profile.coins < bet) {
      toast(uid, `Не хватает монет для дуэли на ${bet}`, 'bad');
      return;
    }
    store.addCoins(profile, -bet);
  }
  const room = createRoom(
    'pvp',
    [{ uid, name: profile.name, avatar: profile.avatar, back: profile.back, rating: profile.rating, bot: false }],
    [uid],
    false,
    size,
    gameMode,
  );
  room.bet = bet;
  if (bet > 0) room.escrow = { [uid]: bet };
  const password = String(rawPass || '').replace(/[^0-9]/g, '').slice(0, 4);
  if (password) room.password = password;
  send(uid, { t: 'room_created', code: room.code, size, gameMode, password: room.password || '', bet });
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
  if (!profile) return;
  if (room.bet > 0) {
    if (profile.coins < room.bet) {
      toast(uid, `Не хватает ${room.bet} монет для дуэли`, 'bad');
      return;
    }
    store.addCoins(profile, -room.bet);
    room.escrow = room.escrow || {};
    room.escrow[uid] = room.bet;
  }
  room.meta.push({ uid, name: profile.name, avatar: profile.avatar, back: profile.back, rating: profile.rating, bot: false });
  room.uids.push(uid);
  room.connected.push(true);
  room.graceTimers.push(null);
  room.lastActivity = Date.now();
  session.roomCode = room.code;

  const host = room.meta[0];
  if (host && host.uid !== uid && !host.bot) {
    if (room.connected[0]) toast(host.uid, `${profile.name} присоединился к столу`, 'good');
    else sendMaxMessage(host.uid, `${profile.name} зашёл за твой стол в «Дураке» — возвращайся в игру!`, `d_${room.code}`).catch(() => {});
  }
  if (!maybeStartWaitingRoom(room)) broadcastRoom(room);
}

function startBotGame(uid, rawSize, rawMode, rawDifficulty) {
  const bf = features().bot;
  if (!bf.enabled) {
    toast(uid, 'Игра с ботом сейчас отключена', 'bad');
    return;
  }
  let difficulty = ['easy', 'normal', 'hard'].includes(rawDifficulty) ? rawDifficulty : 'normal';
  if (difficulty === 'easy' && !bf.easy) difficulty = 'normal';
  if (difficulty === 'normal' && !bf.normal) difficulty = bf.hard ? 'hard' : (bf.easy ? 'easy' : 'normal');
  if (difficulty === 'hard' && !bf.hard) difficulty = 'normal';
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
  room.botDifficulty = difficulty;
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
    if (room.escrow && room.escrow[uid]) {
      const p = store.get(uid);
      if (p) store.addCoins(p, room.escrow[uid]);
      delete room.escrow[uid];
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
  const phaseBefore = room.game.phase;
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
  const actorProfile = store.get(room.uids[idx]);
  if (actorProfile) {
    const cardsCount = action.type === 'play'
      ? (Array.isArray(action.cardIds) && action.cardIds.length ? action.cardIds.length : 1)
      : 0;
    if (action.type === 'play') {
      store.noteAction(actorProfile, 'play');
      if (cardsCount > 1) store.noteAction(actorProfile, 'combo');
      if (phaseBefore === 'take') store.noteAction(actorProfile, 'throw');
    } else if (action.type === 'beat') {
      store.noteAction(actorProfile, 'beat');
    } else if (action.type === 'take') {
      store.noteAction(actorProfile, 'take');
    }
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
  let text = `${me.name}: давай сыграем с тобой партию в «Дурак»!`;
  let startPayload = '';
  if (session && session.roomCode) {
    const room = rooms.get(session.roomCode);
    if (room && !room.game) {
      text = `${me.name} ждёт тебя за столом в «Дураке»! Комната ${room.code}${room.bet ? ` · дуэль на ${room.bet} монет` : ''}. Нажми «Сесть за стол» — и ты сразу окажешься в игре.`;
      startPayload = `d_${room.code}`;
    }
  }
  const ok = await sendMaxMessage(to, text, startPayload);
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
    if (tour && tour.status === 'upcoming' && tour.participants.length >= tour.size && !tour.autoStartTimer) {
      tour.autoStartTimer = true;
      setTimeout(() => {
        tour.autoStartTimer = false;
        const current = social.data.tournaments.find((t) => t.id === tour.id);
        if (!current || current.status !== 'upcoming' || current.participants.length < current.size) return;
        try {
          startTournamentRooms(current.id);
        } catch (err) {
          social.cancelTournament(current.id, err.message || 'Не удалось запустить');
        }
      }, 1500);
    }
    send(uid, { t: 'tournaments', list: social.listTournaments() });
    sendRaw(sessions.get(uid).conn, { t: 'profile', ...profilePayload(uid) });
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function startTournamentRooms(id) {
  const existing = social.data.tournaments.find((t) => t.id === id);
  if (existing && existing.status === 'active' && existing.rooms && existing.rooms.length) {
    return { ok: true, rooms: existing.rooms.length, players: existing.participants.length, alreadyStarted: true };
  }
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
  const period = ['week', 'season'].includes(msg.period) ? msg.period : 'all';
  const top = store.top(period, 50).map((profile, index) => {
    const season = period === 'season' ? store.seasonView(profile) : null;
    return {
      rank: index + 1,
      uid: profile.uid,
      name: profile.name,
      avatar: profile.avatar,
      rating: profile.rating,
      wins: profile.wins,
      weeklyWins: profile.weeklyWins,
      seasonWins: season ? season.wins : 0,
      seasonGames: season ? season.games : 0,
      seasonPoints: season ? season.points : 0,
      me: profile.uid === uid,
    };
  });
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

function pushProfile(uid) {
  const payload = profilePayload(uid);
  if (payload) send(uid, { t: 'profile', ...payload });
}

function handleQuestClaim(uid, msg) {
  const profile = store.get(uid);
  if (!profile) return;
  try {
    const res = store.claimQuest(profile, msg.scope === 'weekly' ? 'weekly' : 'daily', String(msg.id || ''));
    toast(uid, `Награда за задание: +${res.coins} монет`, 'good');
    pushProfile(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleChestClaim(uid) {
  const profile = store.get(uid);
  if (!profile) return;
  try {
    const res = store.claimChest(profile);
    toast(uid, `Сундук недели: +${res.coins} монет`, 'good');
    pushProfile(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleWheelSpin(uid) {
  const profile = store.get(uid);
  if (!profile) return;
  const res = store.spinWheel(profile);
  if (!res.ok) {
    const text = res.reason === 'disabled' ? 'Колесо сейчас отключено' : 'Сегодня уже крутили — приходите завтра';
    send(uid, { t: 'wheel', ok: false, reason: res.reason });
    toast(uid, text, 'info');
    return;
  }
  send(uid, { t: 'wheel', ok: true, prize: res.prize });
  toast(uid, `Колесо фортуны: ${res.prize.label}`, 'good');
  pushProfile(uid);
}

function handleCosmetic(uid, msg) {
  const profile = store.get(uid);
  if (!profile) return;
  const kind = String(msg.kind || '');
  const id = String(msg.id || '');
  let res;
  if (kind === 'table') res = store.buyTable(profile, id);
  else if (kind === 'title') res = store.buyTitle(profile, id);
  else if (kind === 'back') res = store.buyBack(profile, id);
  else res = { ok: false, reason: 'unknown' };
  if (!res.ok) {
    const text = res.reason === 'coins' ? 'Не хватает монет' : res.reason === 'locked' ? 'Сначала откройте доступ к титулу' : 'Недоступно';
    toast(uid, text, 'bad');
    return;
  }
  if (kind === 'table') toast(uid, 'Стол выбран', 'good');
  else if (kind === 'title') toast(uid, 'Титул выбран', 'good');
  else toast(uid, 'Рубашка выбрана', 'good');
  pushProfile(uid);
}

function handlePassBuy(uid) {
  const profile = store.get(uid);
  if (!profile) return;
  try {
    store.buyPass(profile);
    toast(uid, 'Сезонный пропуск куплен!', 'good');
    pushProfile(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handlePassClaim(uid, msg) {
  const profile = store.get(uid);
  if (!profile) return;
  try {
    const res = store.claimPass(profile, msg.tier, msg.track === 'paid' ? 'paid' : 'free');
    toast(uid, `Получено: ${res.label}`, 'good');
    pushProfile(uid);
  } catch (err) {
    toast(uid, err.message, 'bad');
  }
}

function handleTutorialDone(uid) {
  const profile = store.get(uid);
  if (!profile) return;
  profile.tutorialDone = true;
  store.save();
  pushProfile(uid);
}

function handleDoubleReward(uid) {
  if (!features().ads.doubleReward) {
    toast(uid, 'Удвоение награды сейчас отключено', 'info');
    return;
  }
  const room = roomOf(uid);
  if (!room || !room.result) {
    toast(uid, 'Награда уже недоступна', 'info');
    return;
  }
  const idx = room.uids.indexOf(uid);
  if (idx < 0) return;
  if (!Array.isArray(room.result.doubled)) room.result.doubled = new Array(room.meta.length).fill(false);
  if (room.result.doubled[idx]) {
    toast(uid, 'Награда уже удвоена', 'info');
    return;
  }
  const base = Number((room.result.baseCoins && room.result.baseCoins[idx]) || room.result.coins[idx] || 0);
  if (base <= 0) {
    toast(uid, 'Здесь нечего удваивать', 'info');
    return;
  }
  const profile = store.get(uid);
  if (!profile) return;
  const oldTotal = Number(room.result.coins[idx] || 0);
  store.addCoins(profile, base);
  room.result.coins[idx] = oldTotal + base;
  room.result.doubled[idx] = true;
  send(uid, { t: 'doubled', amount: base, total: room.result.coins[idx] });
  toast(uid, `Награда удвоена: +${base} монет`, 'good');
  pushProfile(uid);
}

function handleLike(uid) {
  const room = roomOf(uid);
  if (!room || !room.result || room.mode === 'bot') return;
  room.likes = room.likes || new Set();
  if (room.likes.has(uid)) {
    toast(uid, 'Лайк уже поставлен', 'info');
    return;
  }
  const target = room.meta.find((m) => m.uid !== uid && !m.bot);
  if (!target) return;
  room.likes.add(uid);
  store.addLike(target.uid);
  const me = store.get(uid);
  toast(uid, `Лайк поставлен: ${target.name}`, 'good');
  toast(target.uid, `${me ? me.name : 'Соперник'} поставил(а) вам лайк 👍`, 'good');
  pushProfile(target.uid);
}

function handleReport(uid, msg) {
  if (!features().moderation.reportsEnabled) {
    toast(uid, 'Жалобы сейчас отключены', 'info');
    return;
  }
  const room = roomOf(uid);
  if (!room || room.mode === 'bot') return;
  room.reports = room.reports || new Set();
  if (room.reports.has(uid)) {
    toast(uid, 'Жалоба уже отправлена', 'info');
    return;
  }
  const target = room.meta.find((m) => m.uid !== uid && !m.bot);
  if (!target) return;
  room.reports.add(uid);
  store.addReport(uid, target.uid, String(msg.reason || 'Жалоба из партии').slice(0, 120));
  toast(uid, 'Жалоба отправлена модератору', 'good');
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
          createFriendRoom(uid, msg.size, msg.gameMode, msg.password, msg.bet);
          break;
        case 'join_room':
          joinRoom(uid, msg.code, msg.password);
          break;
        case 'play_bot':
          startBotGame(uid, msg.size, msg.gameMode, msg.difficulty);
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
        case 'buy_cosmetic':
          handleCosmetic(uid, msg);
          break;
        case 'buy_table':
          handleCosmetic(uid, { kind: 'table', id: msg.tableId });
          break;
        case 'buy_title':
          handleCosmetic(uid, { kind: 'title', id: msg.titleId });
          break;
        case 'quest_claim':
          handleQuestClaim(uid, msg);
          break;
        case 'chest_claim':
          handleChestClaim(uid);
          break;
        case 'wheel_spin':
          handleWheelSpin(uid);
          break;
        case 'pass_buy':
          handlePassBuy(uid);
          break;
        case 'pass_claim':
          handlePassClaim(uid, msg);
          break;
        case 'tutorial_done':
          handleTutorialDone(uid);
          break;
        case 'double_reward':
          handleDoubleReward(uid);
          break;
        case 'like':
          handleLike(uid);
          break;
        case 'report':
          handleReport(uid, msg);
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
    sendJson(res, 200, { botLink: BOT_LINK, demo: !BOT_TOKEN, features: admin.publicFeatures() });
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
      sendJson(res, 200, { ok: true, ...admin.stats(onlineCount), reportsCount: store.reports.length });
      return true;
    }
    if (pathname === '/api/admin/reports') {
      const reports = store.reports.slice(-100).reverse().map((r) => {
        const from = store.get(r.from);
        const target = store.get(r.target);
        return {
          ...r,
          fromName: from ? from.name : r.from,
          targetName: target ? target.name : r.target,
        };
      });
      sendJson(res, 200, { ok: true, reports });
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

function tickAutoTournaments() {
  const tf = features().tournaments;
  if (!tf.autoEnabled) return;
  const { tournament, created } = social.ensureDailyTournament(tf);
  if (created && tournament) {
    for (const session of sessions.values()) {
      if (!session || !session.conn) continue;
      toast(session.uid, `Открыт «Турнир дня» в ${String(tf.hourMsk).padStart(2, '0')}:00 — запись в разделе «Сообщество»`, 'info');
      sendRaw(session.conn, { t: 'tournaments', list: social.listTournaments() });
    }
  }
  const now = Date.now();
  for (const tour of social.data.tournaments) {
    if (!tour.auto || tour.status !== 'upcoming' || tour.startsAt > now) continue;
    if (tour.participants.length >= 2) {
      try {
        startTournamentRooms(tour.id);
      } catch (err) {
        social.cancelTournament(tour.id, err.message || 'Не удалось запустить');
      }
    } else {
      social.cancelTournament(tour.id, 'Мало участников');
    }
  }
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

setInterval(() => {
  try {
    tickAutoTournaments();
  } catch (err) {
    console.error('[tournaments]', err.message);
  }
}, 60000).unref();

function shutdown() {
  store.flush();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
