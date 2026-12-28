'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

class Social {
  constructor(store, dataDir, getSettings) {
    this.store = store;
    this.getSettings = getSettings;
    this.file = path.join(dataDir, 'social.json');
    const loaded = readJson(this.file, {});
    this.data = {
      clans: Array.isArray(loaded.clans) ? loaded.clans : [],
      chats: loaded.chats && typeof loaded.chats === 'object' ? loaded.chats : {},
      general: Array.isArray(loaded.general) ? loaded.general : [],
      tournaments: Array.isArray(loaded.tournaments) ? loaded.tournaments : [],
    };
    this.saveTimer = null;
    this.recent = new Map();
    this.seq = 0;
  }

  settings() {
    const s = typeof this.getSettings === 'function' ? this.getSettings() : null;
    return {
      clanCost: 100,
      clanMax: 20,
      chatMinGames: 0,
      clanChatMinGames: 0,
      ...(s || {}),
    };
  }

  save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        writeJson(this.file, this.data);
      } catch (err) {
        console.error('[social] save failed:', err.message);
      }
    }, 400);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  _name(uid) {
    const profile = this.store.get(uid);
    return profile ? profile.name : 'Игрок';
  }

  _allow(uid) {
    const now = Date.now();
    const list = (this.recent.get(uid) || []).filter((t) => now - t < 10000);
    if (list.length >= 5) return false;
    list.push(now);
    this.recent.set(uid, list);
    return true;
  }

  _member(clan, uid) {
    return clan.members.includes(uid);
  }

  _rating(clan) {
    let total = 0;
    let monthly = 0;
    for (const uid of clan.members) {
      const p = this.store.get(uid);
      if (!p) continue;
      total += p.rating || 0;
      monthly += p.weeklyWins || 0;
    }
    return { rating: total, monthly };
  }

  clanView(clan, viewerUid) {
    const { rating, monthly } = this._rating(clan);
    const owner = this.store.get(clan.owner);
    return {
      id: clan.id,
      name: clan.name,
      tag: clan.tag,
      desc: clan.desc,
      emblem: clan.emblem,
      open: Boolean(clan.open),
      owner: clan.owner,
      ownerName: owner ? owner.name : '—',
      members: clan.members.map((uid) => {
        const p = this.store.get(uid);
        return {
          uid,
          name: p ? p.name : 'Игрок',
          avatar: p ? p.avatar : '',
          rating: p ? p.rating : 0,
          role: uid === clan.owner ? 'owner' : 'member',
        };
      }),
      membersCount: clan.members.length,
      rating,
      monthly,
      createdAt: clan.createdAt,
      isMember: viewerUid ? clan.members.includes(viewerUid) : false,
    };
  }

  listClans(viewerUid) {
    const list = this.data.clans.map((clan) => this.clanView(clan, viewerUid));
    list.sort((a, b) => b.rating - a.rating);
    return list;
  }

  myClan(uid) {
    const clan = this.data.clans.find((c) => c.members.includes(uid));
    return clan ? this.clanView(clan, uid) : null;
  }

  createClan(uid, input) {
    const settings = this.settings();
    if (this.myClan(uid)) throw new Error('Вы уже в клане');
    const name = cleanText(input && input.name, 24);
    const tag = cleanText(input && input.tag, 5).toUpperCase().replace(/[^A-Z0-9А-ЯЁ]/g, '');
    if (name.length < 3) throw new Error('Название от 3 символов');
    if (tag.length < 2) throw new Error('Тег от 2 символов');
    if (this.data.clans.some((c) => c.tag === tag)) throw new Error('Такой тег уже занят');
    const profile = this.store.get(uid);
    if (!profile) throw new Error('Профиль не найден');
    if (profile.coins < settings.clanCost) throw new Error('Не хватает монет на создание клана');
    this.store.addCoins(profile, -settings.clanCost);
    const clan = {
      id: `clan_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      name,
      tag,
      desc: cleanText(input && input.desc, 120),
      emblem: cleanText(input && input.emblem, 4) || '♠',
      open: input && input.open !== false,
      owner: uid,
      members: [uid],
      createdAt: Date.now(),
    };
    this.data.clans.push(clan);
    this.data.chats[clan.id] = [];
    this.save();
    return this.clanView(clan, uid);
  }

  joinClan(uid, clanId) {
    if (this.myClan(uid)) throw new Error('Вы уже в клане');
    const clan = this.data.clans.find((c) => c.id === clanId);
    if (!clan) throw new Error('Клан не найден');
    if (!clan.open) throw new Error('Клан закрыт для вступления');
    if (clan.members.length >= this.settings().clanMax) throw new Error('В клане нет мест');
    clan.members.push(uid);
    this.save();
    return this.clanView(clan, uid);
  }

  leaveClan(uid) {
    const clan = this.data.clans.find((c) => c.members.includes(uid));
    if (!clan) throw new Error('Вы не в клане');
    clan.members = clan.members.filter((m) => m !== uid);
    if (!clan.members.length) {
      this.data.clans = this.data.clans.filter((c) => c.id !== clan.id);
      delete this.data.chats[clan.id];
    } else if (clan.owner === uid) {
      clan.owner = clan.members[0];
    }
    this.save();
    return true;
  }

  kick(uid, targetUid) {
    const clan = this.data.clans.find((c) => c.members.includes(uid));
    if (!clan) throw new Error('Вы не в клане');
    if (clan.owner !== uid) throw new Error('Исключать может только владелец');
    if (targetUid === uid) throw new Error('Себя исключить нельзя');
    clan.members = clan.members.filter((m) => m !== targetUid);
    this.save();
    return true;
  }

  clanChat(uid, clanId) {
    const clan = this.data.clans.find((c) => c.id === clanId);
    if (!clan || !clan.members.includes(uid)) throw new Error('Нет доступа к чату клана');
    return (this.data.chats[clanId] || []).slice(-60);
  }

  postClan(uid, clanId, text) {
    const settings = this.settings();
    const clan = this.data.clans.find((c) => c.id === clanId);
    if (!clan || !clan.members.includes(uid)) throw new Error('Нет доступа к чату клана');
    const profile = this.store.get(uid);
    if (!profile) throw new Error('Профиль не найден');
    if ((profile.games || 0) < settings.clanChatMinGames) {
      throw new Error(`Чат клана доступен с ${settings.clanChatMinGames} игр`);
    }
    const body = cleanText(text, 300);
    if (!body) throw new Error('Пустое сообщение');
    if (!this._allow(uid)) throw new Error('Слишком часто');
    const msg = { id: `${Date.now()}_${this.seq += 1}`, uid, name: profile.name, text: body, at: Date.now() };
    this.data.chats[clanId] = (this.data.chats[clanId] || []).concat(msg).slice(-200);
    this.save();
    return msg;
  }

  generalChat() {
    return this.data.general.slice(-60);
  }

  postGeneral(uid, text) {
    const settings = this.settings();
    const profile = this.store.get(uid);
    if (!profile) throw new Error('Профиль не найден');
    if ((profile.games || 0) < settings.chatMinGames) {
      throw new Error(`Общий чат доступен с ${settings.chatMinGames} игр`);
    }
    const body = cleanText(text, 300);
    if (!body) throw new Error('Пустое сообщение');
    if (!this._allow(uid)) throw new Error('Слишком часто');
    const msg = { id: `${Date.now()}_${this.seq += 1}`, uid, name: profile.name, text: body, at: Date.now() };
    this.data.general = this.data.general.concat(msg).slice(-500);
    this.save();
    return msg;
  }

  listTournaments() {
    const now = Date.now();
    return this.data.tournaments.map((t) => ({
      id: t.id,
      title: t.title,
      startsAt: t.startsAt,
      status: t.status,
      fee: t.fee,
      size: t.size,
      bonus: t.bonus,
      pool: (t.bonus || 0) + t.fee * (t.participants ? t.participants.length : 0),
      participants: t.participants ? t.participants.length : 0,
      rooms: t.rooms ? t.rooms.length : 0,
      results: t.results || [],
      isPast: t.startsAt < now,
    })).sort((a, b) => b.startsAt - a.startsAt);
  }

  createTournament(input) {
    const title = cleanText(input && input.title, 60);
    if (title.length < 3) throw new Error('Название турнира от 3 символов');
    const startsAt = Number(input && input.startsAt) || Date.now() + 3600000;
    const fee = Math.max(0, Math.round(Number(input && input.fee) || 0));
    const bonus = Math.max(0, Math.round(Number(input && input.bonus) || 0));
    const size = [2, 3, 4, 5, 6].includes(Number(input && input.size)) ? Number(input.size) : 6;
    const tour = {
      id: `tour_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      title,
      startsAt,
      status: 'upcoming',
      fee,
      bonus,
      size,
      participants: [],
      rooms: [],
      results: [],
      createdAt: Date.now(),
    };
    this.data.tournaments.push(tour);
    this.save();
    return tour;
  }

  registerTournament(uid, id) {
    const tour = this.data.tournaments.find((t) => t.id === id);
    if (!tour) throw new Error('Турнир не найден');
    if (tour.status !== 'upcoming') throw new Error('Регистрация закрыта');
    if (tour.startsAt < Date.now()) throw new Error('Турнир уже начался');
    if (tour.participants.includes(uid)) throw new Error('Вы уже записаны');
    const profile = this.store.get(uid);
    if (!profile) throw new Error('Профиль не найден');
    if (tour.fee > 0 && profile.coins < tour.fee) throw new Error('Не хватает монет на взнос');
    if (tour.fee > 0) this.store.addCoins(profile, -tour.fee);
    tour.participants.push(uid);
    this.save();
    return tour;
  }

  beginTournament(id) {
    const tour = this.data.tournaments.find((t) => t.id === id);
    if (!tour) throw new Error('Турнир не найден');
    if (tour.status !== 'upcoming') throw new Error('Турнир уже начат');
    tour.status = 'active';
    tour.startedAt = Date.now();
    this.save();
    return tour;
  }

  setRooms(id, codes, groups) {
    const tour = this.data.tournaments.find((t) => t.id === id);
    if (!tour) return;
    tour.rooms = codes.slice();
    tour.groups = groups.map((g) => g.slice());
    this.save();
  }

  cancelTournament(id, reason) {
    const tour = this.data.tournaments.find((t) => t.id === id);
    if (!tour) return;
    tour.status = 'canceled';
    tour.cancelReason = reason || 'Отменён';
    tour.finishedAt = Date.now();
    for (const uid of tour.participants) {
      if (tour.fee > 0) {
        const p = this.store.get(uid);
        if (p) this.store.addCoins(p, tour.fee);
      }
    }
    this.save();
  }

  roomFinished(code, winnerUid) {
    const tour = this.data.tournaments.find((t) => t.status === 'active' && (t.rooms || []).includes(code));
    if (!tour) return null;
    tour.results = (tour.results || []).filter((r) => r.code !== code);
    tour.results.push({ code, winner: winnerUid || null, at: Date.now() });
    const total = (tour.rooms || []).length;
    if (tour.results.length < total) {
      this.save();
      return { pending: total - tour.results.length };
    }
    const winners = tour.results.map((r) => r.winner).filter(Boolean);
    const pool = (tour.bonus || 0) + tour.fee * tour.participants.length;
    if (winners.length) {
      const share = Math.floor(pool / winners.length);
      for (const uid of winners) {
        const p = this.store.get(uid);
        if (p) this.store.addCoins(p, share);
      }
      tour.prizePerWinner = share;
    } else {
      for (const uid of tour.participants) {
        const p = this.store.get(uid);
        if (p && tour.fee > 0) this.store.addCoins(p, tour.fee);
      }
    }
    tour.status = 'finished';
    tour.finishedAt = Date.now();
    tour.pool = pool;
    this.save();
    return { finished: true, winners, pool };
  }

  nextDailyStart(hourMsk, now = Date.now()) {
    const hour = Math.max(0, Math.min(23, Math.round(Number(hourMsk) || 19)));
    const hourUtc = (hour - 3 + 24) % 24;
    const d = new Date(now);
    let start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hourUtc, 0, 0);
    if (start <= now) start += 86400000;
    return start;
  }

  ensureDailyTournament(opts = {}) {
    const startsAt = this.nextDailyStart(opts.hourMsk, Date.now());
    const existing = this.data.tournaments.find((t) => t.auto && t.status === 'upcoming' && t.startsAt === startsAt);
    if (existing) return { tournament: existing, created: false };
    const tour = this.createTournament({
      title: 'Турнир дня',
      startsAt,
      fee: 0,
      bonus: Math.max(0, Math.round(Number(opts.bonus) || 0)),
      size: [2, 3, 4, 5, 6].includes(Number(opts.size)) ? Number(opts.size) : 6,
    });
    tour.auto = true;
    this.save();
    return { tournament: tour, created: true };
  }

  deleteClan(id) {
    this.data.clans = this.data.clans.filter((c) => c.id !== id);
    delete this.data.chats[id];
    this.save();
    return true;
  }

  deleteMessage(kind, id, index) {
    if (kind === 'general') {
      this.data.general.splice(index, 1);
    } else {
      const list = this.data.chats[id] || [];
      list.splice(index, 1);
    }
    this.save();
    return true;
  }

  adminOverview() {
    return {
      clans: this.data.clans.map((c) => ({ ...this.clanView(c), clanId: c.id })),
      tournaments: this.listTournaments(),
      general: this.data.general.slice(-30),
    };
  }
}

module.exports = { Social };
