'use strict';

const fs = require('fs');
const path = require('path');

const ACHIEVEMENTS = [
  { id: 'first_win', title: 'Первая победа', hint: 'Выиграйте первый матч', icon: '♠', reward: 50, check: (p) => p.wins >= 1 },
  { id: 'wins_5', title: 'Пятёрка', hint: 'Победите 5 раз', icon: '5', reward: 80, check: (p) => p.wins >= 5 },
  { id: 'wins_25', title: 'Виртуоз', hint: 'Победите 25 раз', icon: '♦', reward: 250, check: (p) => p.wins >= 25 },
  { id: 'streak_3', title: 'На кураже', hint: '3 победы подряд', icon: '3', reward: 100, check: (p) => p.bestStreak >= 3 },
  { id: 'streak_5', title: 'Неуязвимый', hint: '5 побед подряд', icon: '★', reward: 200, check: (p) => p.bestStreak >= 5 },
  { id: 'streak_10', title: 'Легенда', hint: '10 побед подряд', icon: '♛', reward: 500, check: (p) => p.bestStreak >= 10 },
  { id: 'games_10', title: 'Завсегдатай', hint: 'Сыграйте 10 матчей', icon: '♣', reward: 60, check: (p) => p.games >= 10 },
  { id: 'games_50', title: 'Ветеран стола', hint: 'Сыграйте 50 матчей', icon: '♥', reward: 300, check: (p) => p.games >= 50 },
  { id: 'friend_1', title: 'Дружеский подгон', hint: 'Пригласите друга', icon: '+', reward: 0, check: (p) => p.friends >= 1 },
  { id: 'friend_5', title: 'Амбассадор', hint: 'Пригласите 5 друзей', icon: '✦', reward: 400, check: (p) => p.friends >= 5 },
  { id: 'daily_7', title: 'Неделя в игре', hint: 'Заходите 7 дней подряд', icon: '7', reward: 150, check: (p) => p.daily.streak >= 7 },
];

const CARD_BACKS = [
  { id: 'classic', title: 'Классика', price: 0, colors: ['#241a4d', '#12102a'] },
  { id: 'gold', title: 'Золото', price: 300, colors: ['#7a4a10', '#2a1a05'] },
  { id: 'neon', title: 'Неон', price: 600, colors: ['#0b4a52', '#06202a'] },
  { id: 'royal', title: 'Корона', price: 1200, colors: ['#4b1248', '#1a0620'] },
];

const DEFAULT_PROFILE = {
  uid: '',
  name: 'Игрок',
  avatar: '',
  rating: 1000,
  level: 1,
  wins: 0,
  losses: 0,
  draws: 0,
  games: 0,
  streak: 0,
  bestStreak: 0,
  coins: 60,
  back: 'classic',
  backs: ['classic'],
  achievements: [],
  friends: 0,
  refBy: null,
  daily: { last: null, streak: 0 },
  weekKey: '',
  weeklyWins: 0,
  createdAt: 0,
  lastSeen: 0,
};

function todayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function dayDiff(a, b) {
  const da = Date.parse(a + 'T00:00:00Z');
  const db = Date.parse(b + 'T00:00:00Z');
  return Math.round((db - da) / 86400000);
}

function isoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function ratingDelta(myRating, oppRating, score) {
  const expected = 1 / (1 + Math.pow(10, (oppRating - myRating) / 400));
  return Math.max(-40, Math.min(40, Math.round(28 * (score - expected))));
}

class Store {
  constructor(file) {
    this.file = file;
    this.players = new Map();
    this.saveTimer = null;
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [uid, profile] of Object.entries(raw.players || {})) {
        this.players.set(uid, this._normalize({ ...profile, uid }));
      }
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[store] load failed:', err.message);
    }
  }

  _normalize(profile) {
    const merged = { ...DEFAULT_PROFILE, ...profile };
    merged.daily = { ...DEFAULT_PROFILE.daily, ...(profile.daily || {}) };
    merged.backs = Array.isArray(merged.backs) && merged.backs.length ? merged.backs : ['classic'];
    merged.achievements = Array.isArray(merged.achievements) ? merged.achievements : [];
    if (!CARD_BACKS.some((b) => b.id === merged.back)) merged.back = 'classic';
    return merged;
  }

  get(uid) {
    return this.players.get(uid) || null;
  }

  ensure(uid, info = {}) {
    let profile = this.players.get(uid);
    if (!profile) {
      profile = this._normalize({ ...DEFAULT_PROFILE, uid, createdAt: Date.now() });
      this.players.set(uid, profile);
    }
    if (info.name) profile.name = String(info.name).slice(0, 32);
    if (info.avatar !== undefined) profile.avatar = String(info.avatar || '').slice(0, 500);
    profile.lastSeen = Date.now();
    const week = isoWeekKey();
    if (profile.weekKey !== week) {
      profile.weekKey = week;
      profile.weeklyWins = 0;
    }
    this.save();
    return profile;
  }

  save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 800);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const players = {};
      for (const [uid, profile] of this.players) players[uid] = profile;
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, savedAt: Date.now(), players }));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[store] save failed:', err.message);
    }
  }

  top(period = 'all', limit = 50) {
    const list = [...this.players.values()].filter((p) => p.games > 0);
    if (period === 'week') {
      list.sort((a, b) => b.weeklyWins - a.weeklyWins || b.rating - a.rating || b.wins - a.wins);
    } else {
      list.sort((a, b) => b.rating - a.rating || b.wins - a.wins || b.games - a.games);
    }
    return list.slice(0, limit);
  }

  rankOf(uid, period = 'all') {
    const list = this.top(period, 100000);
    const idx = list.findIndex((p) => p.uid === uid);
    return idx < 0 ? null : idx + 1;
  }

  upgradeLevel(profile) {
    const level = profile.level || 1;
    const cost = level * 50;
    if (profile.coins < cost) throw new Error('Не хватает монет: нужно ' + cost + ', у вас ' + profile.coins);
    profile.coins -= cost;
    profile.level = level + 1;
    this.save();
    return { level: profile.level, cost };
  }

  addCoins(profile, amount) {
    profile.coins = Math.max(0, Math.round(profile.coins + amount));
    this.save();
  }

  applyResult(profile, oppRating, outcome, ranked = true) {
    const before = profile.rating;
    let delta = 0;
    let coins = 0;
    if (ranked) {
      const score = outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0;
      delta = ratingDelta(before, oppRating, score);
      profile.rating = Math.max(100, before + delta);
      profile.games += 1;
      if (outcome === 'win') {
        profile.wins += 1;
        profile.streak += 1;
        profile.bestStreak = Math.max(profile.bestStreak, profile.streak);
        profile.weeklyWins += 1;
        coins = 12 + Math.min(5, profile.streak) * 2 + (profile.level || 1) * 2;
      } else if (outcome === 'loss') {
        profile.losses += 1;
        profile.streak = 0;
        coins = 3;
      } else {
        profile.draws += 1;
        coins = 6;
      }
    } else {
      coins = outcome === 'win' ? 5 : 2;
    }

    const unlocked = this.checkAchievements(profile);
    profile.coins += coins + unlocked.reduce((sum, id) => {
      const ach = ACHIEVEMENTS.find((a) => a.id === id);
      return sum + (ach ? ach.reward : 0);
    }, 0);
    this.save();
    return { delta, rating: profile.rating, coins, unlocked };
  }

  checkAchievements(profile) {
    const unlocked = [];
    for (const ach of ACHIEVEMENTS) {
      if (profile.achievements.includes(ach.id)) continue;
      if (ach.check(profile)) {
        profile.achievements.push(ach.id);
        unlocked.push(ach.id);
      }
    }
    return unlocked;
  }

  creditReferral(referrerUid) {
    const ref = this.players.get(referrerUid);
    if (!ref) return false;
    ref.friends += 1;
    ref.coins += 100;
    const unlocked = this.checkAchievements(ref);
    ref.coins += unlocked.reduce((sum, id) => {
      const ach = ACHIEVEMENTS.find((a) => a.id === id);
      return sum + (ach ? ach.reward : 0);
    }, 0);
    this.save();
    return true;
  }

  markReferred(profile, referrerUid) {
    if (profile.refBy) return false;
    profile.refBy = referrerUid;
    profile.coins += 100;
    this.save();
    return true;
  }

  claimDaily(profile) {
    const today = todayKey();
    if (profile.daily.last === today) {
      return { ok: false, reason: 'already', coins: 0, streak: profile.daily.streak };
    }
    const yesterday = todayKey(new Date(Date.now() - 86400000));
    if (profile.daily.last === yesterday) profile.daily.streak += 1;
    else profile.daily.streak = 1;
    profile.daily.last = today;
    const reward = 20 + Math.min(7, profile.daily.streak) * 5;
    profile.coins += reward;
    const unlocked = this.checkAchievements(profile);
    profile.coins += unlocked.reduce((sum, id) => {
      const ach = ACHIEVEMENTS.find((a) => a.id === id);
      return sum + (ach ? ach.reward : 0);
    }, 0);
    this.save();
    return { ok: true, coins: reward, streak: profile.daily.streak, unlocked };
  }

  buyBack(profile, backId) {
    const back = CARD_BACKS.find((b) => b.id === backId);
    if (!back) return { ok: false, reason: 'unknown' };
    if (profile.backs.includes(backId)) {
      profile.back = backId;
      this.save();
      return { ok: true, owned: true, back: backId };
    }
    if (profile.coins < back.price) return { ok: false, reason: 'coins' };
    profile.coins -= back.price;
    profile.backs.push(backId);
    profile.back = backId;
    this.save();
    return { ok: true, owned: true, back: backId, coins: profile.coins };
  }

  selectBack(profile, backId) {
    if (!profile.backs.includes(backId)) return false;
    profile.back = backId;
    this.save();
    return true;
  }
}

function publicProfile(profile) {
  return {
    uid: profile.uid,
    name: profile.name,
    avatar: profile.avatar,
    rating: profile.rating,
    wins: profile.wins,
    losses: profile.losses,
    draws: profile.draws,
    games: profile.games,
    streak: profile.streak,
    bestStreak: profile.bestStreak,
    coins: profile.coins,
    back: profile.back,
    backs: profile.backs,
    friends: profile.friends,
    achievements: profile.achievements,
    daily: profile.daily,
    weeklyWins: profile.weeklyWins,
  };
}

module.exports = {
  Store,
  ACHIEVEMENTS,
  CARD_BACKS,
  publicProfile,
  ratingDelta,
  isoWeekKey,
  todayKey,
};
