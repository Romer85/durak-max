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
  { id: 'emerald', title: 'Изумруд', price: 450, colors: ['#0e4a2e', '#04240f'] },
  { id: 'sunset', title: 'Закат', price: 900, colors: ['#5a1f3a', '#1a0612'] },
];

const TABLE_SKINS = [
  { id: 'green', title: 'Классика', price: 0, colors: ['#0f5132', '#052b19'] },
  { id: 'blue', title: 'Синий бархат', price: 350, colors: ['#123a66', '#06172c'] },
  { id: 'night', title: 'Ночной', price: 500, colors: ['#2a1b4d', '#0c0620'] },
  { id: 'gold', title: 'Золотой', price: 900, colors: ['#6b4a10', '#2a1803'] },
];

const TITLES = [
  { id: '', title: '', price: 0 },
  { id: 'king', title: 'Король козырей', price: 450 },
  { id: 'master', title: 'Мастер дурака', price: 700 },
  { id: 'ambassador', title: 'Амбассадор', price: 0, friends: 5 },
  { id: 'duelist', title: 'Дуэлянт', price: 0, duelWins: 1 },
];

const DAILY_QUESTS = [
  { id: 'games', title: 'Сыграть 2 партии', hint: 'Любой режим, включая бота', target: 2, reward: 30, icon: '♠' },
  { id: 'wins', title: 'Победить 1 раз', hint: 'Победа в любой партии', target: 1, reward: 60, icon: '♛' },
  { id: 'combo', title: 'Сделать мульти-ход', hint: 'Сходите 2+ картами сразу', target: 1, reward: 40, icon: '✦' },
];

const WEEKLY_QUESTS = [
  { id: 'games', title: 'Сыграть 10 партий за неделю', target: 10, reward: 120, icon: '♣' },
  { id: 'wins', title: 'Выиграть 5 раз за неделю', target: 5, reward: 200, icon: '♥' },
  { id: 'combos', title: 'Сделать 5 мульти-ходов', target: 5, reward: 150, icon: '⚡' },
];

const WHEEL_PRIZES = [
  { id: 'c20', type: 'coins', amount: 20, label: '20 монет', weight: 30 },
  { id: 'c40', type: 'coins', amount: 40, label: '40 монет', weight: 22 },
  { id: 'c80', type: 'coins', amount: 80, label: '80 монет', weight: 14 },
  { id: 'c150', type: 'coins', amount: 150, label: '150 монет', weight: 7 },
  { id: 'back_emerald', type: 'back', itemId: 'emerald', amount: 120, label: 'Рубашка «Изумруд»', weight: 5 },
  { id: 'back_sunset', type: 'back', itemId: 'sunset', amount: 150, label: 'Рубашка «Закат»', weight: 3 },
  { id: 'table_blue', type: 'table', itemId: 'blue', amount: 100, label: 'Стол «Синий бархат»', weight: 5 },
  { id: 'title_master', type: 'title', itemId: 'master', amount: 150, label: 'Титул «Мастер дурака»', weight: 2 },
];

const PASS_TIERS = 10;
const PASS_PRICE = 500;
const PASS_FREE_REWARDS = [
  { coins: 20 }, { coins: 30 }, { coins: 40 }, { coins: 50 }, { coins: 60 },
  { coins: 80 }, { coins: 100 }, { coins: 120 }, { coins: 150 }, { coins: 200 },
];
const PASS_PAID_REWARDS = [
  { coins: 50 }, { back: 'gold' }, { coins: 100 }, { table: 'blue' }, { coins: 150 },
  { back: 'emerald' }, { coins: 200 }, { table: 'night' }, { coins: 250 }, { title: 'king' },
];

const SEASON_DAYS = 14;
const SEASON_EPOCH_MS = Date.UTC(2025, 0, 1);

const LEAGUES = [
  { id: 'bronze', name: 'Бронза', icon: '🥉', min: 0, reward: 40 },
  { id: 'silver', name: 'Серебро', icon: '🥈', min: 1100, reward: 80 },
  { id: 'gold', name: 'Золото', icon: '🥇', min: 1250, reward: 150 },
  { id: 'platinum', name: 'Платина', icon: '💎', min: 1400, reward: 250 },
  { id: 'diamond', name: 'Алмаз', icon: '👑', min: 1600, reward: 400 },
];

const FEATURE_DEFAULTS = {
  quests: {
    enabled: true,
    dailyGamesTarget: 2, dailyGamesReward: 30,
    dailyWinsTarget: 1, dailyWinsReward: 60,
    dailyComboTarget: 1, dailyComboReward: 40,
    weeklyGamesTarget: 10, weeklyGamesReward: 120,
    weeklyWinsTarget: 5, weeklyWinsReward: 200,
    weeklyCombosTarget: 5, weeklyCombosReward: 150,
    chestReward: 200,
  },
  season: {
    enabled: true,
    days: 14,
    leagueRewards: [40, 80, 150, 250, 400],
    passEnabled: true,
    passPrice: 500,
    passXpWin: 20,
    passXpGame: 10,
  },
  wheel: { enabled: true },
  duel: { enabled: true, bets: [0, 50, 100, 250, 500] },
  bot: { enabled: true, easy: true, normal: true, hard: true, thinkMinMs: 350, thinkMaxMs: 900 },
  referral: { enabled: true, welcomeCoins: 100, signupBonus: 50, firstGameBonus: 100 },
  tutorial: { enabled: true },
  hints: { enabled: true, delaySec: 7 },
  ads: { doubleReward: true },
  tournaments: { autoEnabled: true, hourMsk: 19, size: 6, bonus: 200 },
  moderation: { nameFilter: true, reportsEnabled: true },
};

const BAD_NAME_PATTERNS = [
  /ху[йяеиё]/i, /пизд/i, /бля[дт]/i, /[её]ба[нтл]/i, /сук[аи]/i, /мудак/i,
  /пидо?р/i, /педик/i, /долбо[её]б/i, /залуп/i, /гандон/i, /шлюх/i, /тварь/i,
  /говн[оа]/i, /нахуй/i, /у[её]бок/i,
];

function sanitizeName(raw) {
  const name = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, 32);
  if (!name) return 'Игрок';
  if (BAD_NAME_PATTERNS.some((re) => re.test(name))) return 'Игрок';
  return name;
}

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
  table: 'green',
  tables: ['green'],
  title: '',
  titles: [''],
  achievements: [],
  friends: 0,
  refBy: null,
  refUids: [],
  refActive: 0,
  refRewarded: false,
  daily: { last: null, streak: 0 },
  weekKey: '',
  weeklyWins: 0,
  quests: null,
  weeklyQuests: null,
  chest: { claimed: 0 },
  wheel: { last: '' },
  pass: null,
  season: null,
  seasonReward: null,
  tutorialDone: false,
  history: [],
  stats: null,
  likes: 0,
  duelWins: 0,
  reportsCount: 0,
  createdAt: 0,
  lastSeen: 0,
};

function todayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function isoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function seasonInfo(date = new Date(), days = SEASON_DAYS) {
  const span = Math.max(1, Math.round(Number(days) || SEASON_DAYS)) * 86400000;
  const now = date.getTime();
  const index = Math.floor((now - SEASON_EPOCH_MS) / span);
  const startsAt = SEASON_EPOCH_MS + index * span;
  const endsAt = startsAt + span;
  return {
    id: index + 1,
    startsAt,
    endsAt,
    daysLeft: Math.max(0, Math.ceil((endsAt - now) / 86400000)),
  };
}

function leagueOf(ratingValue, rewards) {
  const rating = Number(ratingValue) || 0;
  let idx = 0;
  for (let i = 0; i < LEAGUES.length; i += 1) {
    if (rating >= LEAGUES[i].min) idx = i;
  }
  const current = LEAGUES[idx];
  const next = LEAGUES[idx + 1] || null;
  const progress = next
    ? Math.max(0, Math.min(100, Math.round(((rating - current.min) / (next.min - current.min)) * 100)))
    : 100;
  const rewardList = Array.isArray(rewards) && rewards.length ? rewards : LEAGUES.map((l) => l.reward);
  return {
    id: current.id,
    name: current.name,
    icon: current.icon,
    min: current.min,
    reward: Number(rewardList[idx] == null ? current.reward : rewardList[idx]),
    progress,
    next: next ? { id: next.id, name: next.name, icon: next.icon, min: next.min } : null,
  };
}

function defaultStats() {
  return {
    combos: 0,
    throws: 0,
    beats: 0,
    takes: 0,
    cardsPlayed: 0,
    trumpSuit: { s: 0, h: 0, d: 0, c: 0 },
  };
}

function ratingDelta(myRating, oppRating, score) {
  const expected = 1 / (1 + Math.pow(10, (oppRating - myRating) / 400));
  return Math.max(-40, Math.min(40, Math.round(28 * (score - expected))));
}

function passRewardLabel(reward) {
  if (reward.coins) return `${reward.coins} монет`;
  if (reward.back) {
    const b = CARD_BACKS.find((x) => x.id === reward.back);
    return `Рубашка «${b ? b.title : reward.back}»`;
  }
  if (reward.table) {
    const t = TABLE_SKINS.find((x) => x.id === reward.table);
    return `Стол «${t ? t.title : reward.table}»`;
  }
  if (reward.title) {
    const t = TITLES.find((x) => x.id === reward.title);
    return `Титул «${t ? t.title : reward.title}»`;
  }
  return 'Награда';
}

class Store {
  constructor(file) {
    this.file = file;
    this.players = new Map();
    this.reports = [];
    this.saveTimer = null;
    this.settingsProvider = null;
    this.load();
  }

  setSettingsProvider(fn) {
    this.settingsProvider = fn;
  }

  features() {
    let raw = {};
    try {
      raw = typeof this.settingsProvider === 'function' ? (this.settingsProvider() || {}) : {};
    } catch (err) {
      raw = {};
    }
    const src = raw.features || raw || {};
    const out = {};
    for (const key of Object.keys(FEATURE_DEFAULTS)) {
      out[key] = { ...FEATURE_DEFAULTS[key], ...(src[key] || {}) };
    }
    return out;
  }

  _sanitizeName(raw) {
    const name = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, 32);
    if (!name) return 'Игрок';
    if (this.features().moderation.nameFilter && BAD_NAME_PATTERNS.some((re) => re.test(name))) return 'Игрок';
    return name;
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [uid, profile] of Object.entries(raw.players || {})) {
        this.players.set(uid, this._normalize({ ...profile, uid }));
      }
      this.reports = Array.isArray(raw.reports) ? raw.reports.slice(-500) : [];
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[store] load failed:', err.message);
    }
  }

  _normalize(profile) {
    const merged = { ...DEFAULT_PROFILE, ...profile };
    merged.daily = { ...DEFAULT_PROFILE.daily, ...(profile.daily || {}) };
    merged.chest = { claimed: 0, ...(profile.chest || {}) };
    merged.wheel = { last: '', ...(profile.wheel || {}) };
    merged.stats = { ...defaultStats(), ...(profile.stats || {}) };
    merged.stats.trumpSuit = { s: 0, h: 0, d: 0, c: 0, ...((profile.stats && profile.stats.trumpSuit) || {}) };
    merged.backs = Array.isArray(merged.backs) && merged.backs.length ? merged.backs : ['classic'];
    merged.tables = Array.isArray(merged.tables) && merged.tables.length ? merged.tables : ['green'];
    merged.titles = Array.isArray(merged.titles) && merged.titles.length ? merged.titles : [''];
    merged.achievements = Array.isArray(merged.achievements) ? merged.achievements : [];
    merged.refUids = Array.isArray(merged.refUids) ? merged.refUids : [];
    merged.history = Array.isArray(merged.history) ? merged.history.slice(-30) : [];
    if (!CARD_BACKS.some((b) => b.id === merged.back)) merged.back = 'classic';
    if (!TABLE_SKINS.some((t) => t.id === merged.table)) merged.table = 'green';
    if (!TITLES.some((t) => t.id === merged.title)) merged.title = '';
    merged.name = this._sanitizeName(merged.name);
    return merged;
  }

  get(uid) {
    return this.players.get(uid) || null;
  }

  ensure(uid, info = {}) {
    let profile = this.players.get(uid);
    if (!profile) {
      profile = this._normalize({ ...DEFAULT_PROFILE, uid, createdAt: Date.now(), stats: defaultStats() });
      this.players.set(uid, profile);
    }
    if (info.name) profile.name = this._sanitizeName(info.name);
    if (info.avatar !== undefined) profile.avatar = String(info.avatar || '').slice(0, 500);
    profile.lastSeen = Date.now();
    const week = isoWeekKey();
    if (profile.weekKey !== week) {
      profile.weekKey = week;
      profile.weeklyWins = 0;
    }
    this.ensureQuests(profile);
    this.ensureWeeklyQuests(profile);
    this.ensureSeason(profile);
    this.checkTitles(profile);
    this.save();
    return profile;
  }

  save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 600);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const players = {};
      for (const [uid, profile] of this.players) players[uid] = profile;
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 2, savedAt: Date.now(), players, reports: this.reports.slice(-500) }));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[store] save failed:', err.message);
    }
  }

  /* ---------- quests ---------- */

  ensureQuests(profile) {
    const today = todayKey();
    if (!profile.quests || profile.quests.date !== today) {
      profile.quests = { date: today, progress: { games: 0, wins: 0, combo: 0 }, claimed: [] };
    }
    if (!profile.quests.progress) profile.quests.progress = { games: 0, wins: 0, combo: 0 };
    if (!Array.isArray(profile.quests.claimed)) profile.quests.claimed = [];
    return profile.quests;
  }

  ensureWeeklyQuests(profile) {
    const week = isoWeekKey();
    if (!profile.weeklyQuests || profile.weeklyQuests.week !== week) {
      profile.weeklyQuests = { week, progress: { games: 0, wins: 0, combos: 0 }, claimed: [] };
    }
    if (!profile.weeklyQuests.progress) profile.weeklyQuests.progress = { games: 0, wins: 0, combos: 0 };
    if (!Array.isArray(profile.weeklyQuests.claimed)) profile.weeklyQuests.claimed = [];
    return profile.weeklyQuests;
  }

  trackQuest(profile, event, amount = 1) {
    const daily = this.ensureQuests(profile);
    const weekly = this.ensureWeeklyQuests(profile);
    if (event === 'game') {
      daily.progress.games += amount;
      weekly.progress.games += amount;
    } else if (event === 'win') {
      daily.progress.wins += amount;
      weekly.progress.wins += amount;
    } else if (event === 'combo') {
      daily.progress.combo += amount;
      weekly.progress.combos += amount;
    }
    this.save();
  }

  questDefs() {
    const f = this.features().quests;
    const daily = [
      { id: 'games', title: 'Сыграть партии', hint: `Сыграйте ${f.dailyGamesTarget} раз в любой режим`, target: f.dailyGamesTarget, reward: f.dailyGamesReward, icon: '♠' },
      { id: 'wins', title: 'Победить', hint: `Победы сегодня: ${f.dailyWinsTarget}`, target: f.dailyWinsTarget, reward: f.dailyWinsReward, icon: '♛' },
      { id: 'combo', title: 'Мульти-ход', hint: 'Сходите 2+ картами сразу', target: f.dailyComboTarget, reward: f.dailyComboReward, icon: '✦' },
    ];
    const weekly = [
      { id: 'games', title: 'Сыграть за неделю', hint: `Партий: ${f.weeklyGamesTarget}`, target: f.weeklyGamesTarget, reward: f.weeklyGamesReward, icon: '♣' },
      { id: 'wins', title: 'Побед за неделю', hint: `Побед: ${f.weeklyWinsTarget}`, target: f.weeklyWinsTarget, reward: f.weeklyWinsReward, icon: '♥' },
      { id: 'combos', title: 'Мульти-ходы за неделю', hint: `Мульти-ходов: ${f.weeklyCombosTarget}`, target: f.weeklyCombosTarget, reward: f.weeklyCombosReward, icon: '⚡' },
    ];
    return { daily, weekly };
  }

  questView(profile) {
    const daily = this.ensureQuests(profile);
    const weekly = this.ensureWeeklyQuests(profile);
    const defs = this.questDefs();
    const f = this.features().quests;
    const mapDef = (def, state) => {
      const raw = state.progress[def.id] || 0;
      const progress = Math.min(def.target, raw);
      return {
        id: def.id,
        title: def.title,
        hint: def.hint || '',
        icon: def.icon,
        target: def.target,
        progress,
        reward: def.reward,
        done: progress >= def.target,
        claimed: state.claimed.includes(def.id),
      };
    };
    const cycle = Math.floor((profile.daily.streak || 0) / 7);
    return {
      enabled: Boolean(f.enabled),
      daily: defs.daily.map((def) => mapDef(def, daily)),
      weekly: defs.weekly.map((def) => mapDef(def, weekly)),
      chest: {
        ready: cycle > (profile.chest.claimed || 0),
        streak: profile.daily.streak || 0,
        dayInWeek: (profile.daily.streak || 0) % 7,
        claimed: (profile.chest.claimed || 0),
        reward: f.chestReward,
      },
    };
  }

  claimQuest(profile, scope, questId) {
    if (!this.features().quests.enabled) throw new Error('Задания отключены');
    const isDaily = scope !== 'weekly';
    const defs = this.questDefs();
    const list = isDaily ? defs.daily : defs.weekly;
    const def = list.find((q) => q.id === questId);
    if (!def) throw new Error('Задание не найдено');
    const state = isDaily ? this.ensureQuests(profile) : this.ensureWeeklyQuests(profile);
    const key = isDaily ? questId : (questId === 'combos' ? 'combos' : questId);
    const progress = state.progress[key] || 0;
    if (progress < def.target) throw new Error('Задание ещё не выполнено');
    if (state.claimed.includes(questId)) throw new Error('Награда уже получена');
    state.claimed.push(questId);
    profile.coins += def.reward;
    this.save();
    return { ok: true, coins: def.reward };
  }

  claimChest(profile) {
    const reward = Math.max(0, Math.round(Number(this.features().quests.chestReward) || 0));
    const cycle = Math.floor((profile.daily.streak || 0) / 7);
    if (cycle <= (profile.chest.claimed || 0)) throw new Error('Сундук ещё не готов');
    profile.chest.claimed = cycle;
    profile.coins += reward;
    this.save();
    return { ok: true, coins: reward };
  }

  /* ---------- season / league / pass ---------- */

  ensureSeason(profile) {
    const f = this.features().season;
    const info = seasonInfo(new Date(), f.days);
    if (!profile.season || profile.season.id !== info.id) {
      if (profile.season && profile.season.id) {
        const league = leagueOf(profile.rating, f.leagueRewards);
        const rewardCoins = f.enabled ? league.reward : 0;
        if (rewardCoins > 0) profile.coins += rewardCoins;
        profile.seasonReward = { seasonId: profile.season.id, league: league.name, icon: league.icon, coins: rewardCoins };
      }
      profile.season = { id: info.id, startRating: profile.rating, wins: 0, games: 0 };
    }
    if (!profile.pass || profile.pass.seasonId !== info.id) {
      profile.pass = { seasonId: info.id, xp: 0, paid: false, claimedFree: [], claimedPaid: [] };
    }
    if (!Array.isArray(profile.pass.claimedFree)) profile.pass.claimedFree = [];
    if (!Array.isArray(profile.pass.claimedPaid)) profile.pass.claimedPaid = [];
    return profile.season;
  }

  seasonView(profile) {
    const f = this.features().season;
    const season = this.ensureSeason(profile);
    const info = seasonInfo(new Date(), f.days);
    return {
      ...info,
      enabled: Boolean(f.enabled),
      passEnabled: Boolean(f.passEnabled),
      startRating: season.startRating,
      wins: season.wins,
      games: season.games,
      points: profile.rating - season.startRating,
      league: leagueOf(profile.rating, f.leagueRewards),
    };
  }

  tierOfPass(profile) {
    const xp = (profile.pass && profile.pass.xp) || 0;
    return Math.min(PASS_TIERS, Math.floor(xp / 20));
  }

  passView(profile) {
    this.ensureSeason(profile);
    const pass = profile.pass;
    const tier = this.tierOfPass(profile);
    const tiers = [];
    for (let i = 0; i < PASS_TIERS; i += 1) {
      const free = PASS_FREE_REWARDS[i];
      const paid = PASS_PAID_REWARDS[i];
      const unlocked = tier > i;
      tiers.push({
        tier: i + 1,
        unlocked,
        free: {
          label: passRewardLabel(free),
          claimed: pass.claimedFree.includes(i + 1),
          available: unlocked && !pass.claimedFree.includes(i + 1),
        },
        paid: {
          label: passRewardLabel(paid),
          claimed: pass.claimedPaid.includes(i + 1),
          available: pass.paid && unlocked && !pass.claimedPaid.includes(i + 1),
        },
      });
    }
    return {
      seasonId: pass.seasonId,
      xp: pass.xp,
      tier,
      maxTier: PASS_TIERS,
      nextXp: tier >= PASS_TIERS ? null : (tier + 1) * 20 - pass.xp,
      paid: Boolean(pass.paid),
      price: Math.max(0, Math.round(Number(this.features().season.passPrice) || 0)),
      enabled: Boolean(this.features().season.passEnabled),
      tiers,
    };
  }

  buyPass(profile) {
    const f = this.features().season;
    this.ensureSeason(profile);
    if (!f.passEnabled) throw new Error('Сезонный пропуск отключён');
    if (profile.pass.paid) throw new Error('Пропуск уже куплен');
    const price = Math.max(0, Math.round(Number(f.passPrice) || 0));
    if (profile.coins < price) throw new Error('Не хватает монет на пропуск');
    profile.coins -= price;
    profile.pass.paid = true;
    this.save();
    return { ok: true, coins: profile.coins };
  }

  _grantReward(profile, reward) {
    let text = '';
    if (reward.coins) {
      profile.coins += reward.coins;
      text = `+${reward.coins} монет`;
    } else if (reward.back) {
      if (!profile.backs.includes(reward.back)) profile.backs.push(reward.back);
      profile.back = reward.back;
      const b = CARD_BACKS.find((x) => x.id === reward.back);
      text = `Рубашка «${b ? b.title : reward.back}»`;
    } else if (reward.table) {
      if (!profile.tables.includes(reward.table)) profile.tables.push(reward.table);
      profile.table = reward.table;
      const t = TABLE_SKINS.find((x) => x.id === reward.table);
      text = `Стол «${t ? t.title : reward.table}»`;
    } else if (reward.title) {
      if (!profile.titles.includes(reward.title)) profile.titles.push(reward.title);
      profile.title = reward.title;
      const t = TITLES.find((x) => x.id === reward.title);
      text = `Титул «${t ? t.title : reward.title}»`;
    }
    return text;
  }

  claimPass(profile, rawTier, track) {
    this.ensureSeason(profile);
    const tier = Number(rawTier);
    if (!Number.isInteger(tier) || tier < 1 || tier > PASS_TIERS) throw new Error('Неверный уровень пропуска');
    const unlocked = this.tierOfPass(profile) >= tier;
    if (!unlocked) throw new Error('Уровень ещё не открыт');
    const isPaid = track === 'paid';
    const list = isPaid ? profile.pass.claimedPaid : profile.pass.claimedFree;
    if (isPaid && !profile.pass.paid) throw new Error('Куплен только бесплатный пропуск');
    if (list.includes(tier)) throw new Error('Награда уже получена');
    const reward = (isPaid ? PASS_PAID_REWARDS : PASS_FREE_REWARDS)[tier - 1];
    const label = this._grantReward(profile, reward);
    list.push(tier);
    this.save();
    return { ok: true, label };
  }

  checkTitles(profile) {
    const unlock = (id) => {
      if (!profile.titles.includes(id)) profile.titles.push(id);
    };
    if ((profile.friends || 0) >= 5) unlock('ambassador');
    if ((profile.duelWins || 0) >= 1) unlock('duelist');
  }

  /* ---------- wheel ---------- */

  spinWheel(profile) {
    if (!this.features().wheel.enabled) return { ok: false, reason: 'disabled' };
    const today = todayKey();
    if (profile.wheel && profile.wheel.last === today) return { ok: false, reason: 'already' };
    const total = WHEEL_PRIZES.reduce((sum, p) => sum + p.weight, 0);
    let roll = Math.random() * total;
    let prize = WHEEL_PRIZES[WHEEL_PRIZES.length - 1];
    for (const p of WHEEL_PRIZES) {
      roll -= p.weight;
      if (roll <= 0) { prize = p; break; }
    }
    profile.wheel = { last: today };
    let label = prize.label;
    let converted = false;
    if (prize.type === 'coins') {
      profile.coins += prize.amount;
    } else if (prize.type === 'back') {
      if (profile.backs.includes(prize.itemId)) {
        profile.coins += prize.amount;
        label = `${prize.amount} монет (рубашка уже есть)`;
        converted = true;
      } else {
        profile.backs.push(prize.itemId);
        profile.back = prize.itemId;
      }
    } else if (prize.type === 'table') {
      if (profile.tables.includes(prize.itemId)) {
        profile.coins += prize.amount;
        label = `${prize.amount} монет (стол уже есть)`;
        converted = true;
      } else {
        profile.tables.push(prize.itemId);
        profile.table = prize.itemId;
      }
    } else if (prize.type === 'title') {
      if (profile.titles.includes(prize.itemId)) {
        profile.coins += prize.amount;
        label = `${prize.amount} монет (титул уже есть)`;
        converted = true;
      } else {
        profile.titles.push(prize.itemId);
        profile.title = prize.itemId;
      }
    }
    this.save();
    return { ok: true, prize: { id: prize.id, type: prize.type, label, converted } };
  }

  /* ---------- cosmetics / shop ---------- */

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

  buyTable(profile, tableId) {
    const table = TABLE_SKINS.find((t) => t.id === tableId);
    if (!table) return { ok: false, reason: 'unknown' };
    if (profile.tables.includes(tableId)) {
      profile.table = tableId;
      this.save();
      return { ok: true, owned: true, table: tableId };
    }
    if (profile.coins < table.price) return { ok: false, reason: 'coins' };
    profile.coins -= table.price;
    profile.tables.push(tableId);
    profile.table = tableId;
    this.save();
    return { ok: true, owned: true, table: tableId, coins: profile.coins };
  }

  buyTitle(profile, titleId) {
    const title = TITLES.find((t) => t.id === titleId);
    if (!title) return { ok: false, reason: 'unknown' };
    if (title.friends && profile.friends < title.friends) return { ok: false, reason: 'locked' };
    if (title.duelWins && profile.duelWins < title.duelWins) return { ok: false, reason: 'locked' };
    if (profile.titles.includes(titleId)) {
      profile.title = titleId;
      this.save();
      return { ok: true, owned: true, title: titleId };
    }
    if (profile.coins < title.price) return { ok: false, reason: 'coins' };
    profile.coins -= title.price;
    profile.titles.push(titleId);
    profile.title = titleId;
    this.save();
    return { ok: true, owned: true, title: titleId, coins: profile.coins };
  }

  /* ---------- social / moderation ---------- */

  addLike(targetUid) {
    const profile = this.players.get(targetUid);
    if (!profile) return false;
    profile.likes = (profile.likes || 0) + 1;
    this.save();
    return true;
  }

  addReport(fromUid, targetUid, reason) {
    this.reports.push({
      id: `rep_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
      from: fromUid,
      target: targetUid,
      reason: String(reason || '').slice(0, 120),
      at: Date.now(),
    });
    if (this.reports.length > 500) this.reports = this.reports.slice(-500);
    const target = this.players.get(targetUid);
    if (target) target.reportsCount = (target.reportsCount || 0) + 1;
    this.save();
    return true;
  }

  /* ---------- stats / game tracking ---------- */

  recordMatch(profile, meta = {}) {
    const outcome = meta.outcome || 'loss';
    this.ensureSeason(profile);
    this.ensureQuests(profile);
    this.ensureWeeklyQuests(profile);
    this.trackQuest(profile, 'game', 1);
    if (outcome === 'win') this.trackQuest(profile, 'win', 1);
    const pass = profile.pass;
    const seasonF = this.features().season;
    const xpGain = outcome === 'win'
      ? Math.max(0, Number(seasonF.passXpWin) || 20)
      : Math.max(0, Number(seasonF.passXpGame) || 10);
    pass.xp = Math.min(PASS_TIERS * 20, pass.xp + xpGain);
    if (profile.season && meta.ranked) {
      profile.season.games += 1;
      if (outcome === 'win') profile.season.wins += 1;
    }
    if (meta.ranked) {
      if (meta.trump && profile.stats.trumpSuit[meta.trump] !== undefined) {
        profile.stats.trumpSuit[meta.trump] += 1;
      }
    } else if (meta.trump && profile.stats.trumpSuit[meta.trump] !== undefined) {
      profile.stats.trumpSuit[meta.trump] += 1;
    }
    profile.history.unshift({
      at: Date.now(),
      mode: meta.mode || 'pvp',
      players: meta.players || 2,
      outcome,
      delta: meta.delta || 0,
      coins: meta.coins || 0,
      opp: meta.opp || '',
      trump: meta.trump || '',
      ranked: Boolean(meta.ranked),
    });
    if (profile.history.length > 20) profile.history = profile.history.slice(0, 20);

    let refBonus = null;
    const refF = this.features().referral;
    if (profile.refBy && !profile.refRewarded) {
      profile.refRewarded = true;
      const referrer = this.players.get(profile.refBy);
      if (referrer && refF.enabled) {
        const bonus = Math.max(0, Number(refF.firstGameBonus) || 100);
        referrer.coins += bonus;
        referrer.refActive = (referrer.refActive || 0) + 1;
        this.checkAchievements(referrer);
        refBonus = { uid: referrer.uid, name: referrer.name, coins: bonus };
        this.save();
      }
    }
    this.checkTitles(profile);
    this.save();
    return { refBonus };
  }

  noteAction(profile, kind) {
    if (!profile) return;
    if (!profile.stats) profile.stats = defaultStats();
    if (kind === 'combo') {
      profile.stats.combos += 1;
      this.trackQuest(profile, 'combo', 1);
    } else if (kind === 'throw') {
      profile.stats.throws += 1;
    } else if (kind === 'beat') {
      profile.stats.beats += 1;
    } else if (kind === 'take') {
      profile.stats.takes += 1;
    } else if (kind === 'play') {
      profile.stats.cardsPlayed += 1;
    }
    this.save();
  }

  addDuelWin(profile) {
    profile.duelWins = (profile.duelWins || 0) + 1;
    this.checkTitles(profile);
    this.save();
  }

  /* ---------- ratings / leaderboards ---------- */

  top(period = 'all', limit = 50) {
    const list = [...this.players.values()].filter((p) => p.games > 0);
    if (period === 'week') {
      list.sort((a, b) => b.weeklyWins - a.weeklyWins || b.rating - a.rating || b.wins - a.wins);
    } else if (period === 'season') {
      const info = seasonInfo(new Date(), this.features().season.days);
      const sWins = (p) => (p.season && p.season.id === info.id ? p.season.wins : 0);
      const sGames = (p) => (p.season && p.season.id === info.id ? p.season.games : 0);
      list.sort((a, b) => sWins(b) - sWins(a) || b.rating - a.rating || sGames(b) - sGames(a));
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
    this.checkTitles(profile);
    return unlocked;
  }

  creditReferral(referrerUid, referredUid) {
    const ref = this.players.get(referrerUid);
    if (!ref) return false;
    const f = this.features().referral;
    if (!f.enabled) return false;
    if (referredUid && !ref.refUids.includes(referredUid)) ref.refUids.push(referredUid);
    ref.friends += 1;
    ref.coins += Math.max(0, Number(f.signupBonus) || 50);
    this.checkTitles(ref);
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
    const f = this.features().referral;
    if (!f.enabled) return false;
    profile.refBy = referrerUid;
    profile.coins += Math.max(0, Number(f.welcomeCoins) || 100);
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
    else {
      profile.daily.streak = 1;
      profile.chest = { claimed: 0 };
    }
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
}

function publicProfile(profile) {
  return {
    uid: profile.uid,
    name: profile.name,
    avatar: profile.avatar,
    rating: profile.rating,
    level: profile.level || 1,
    wins: profile.wins,
    losses: profile.losses,
    draws: profile.draws,
    games: profile.games,
    streak: profile.streak,
    bestStreak: profile.bestStreak,
    coins: profile.coins,
    back: profile.back,
    backs: profile.backs,
    table: profile.table || 'green',
    tables: profile.tables || ['green'],
    title: profile.title || '',
    titles: profile.titles || [''],
    friends: profile.friends,
    refActive: profile.refActive || 0,
    achievements: profile.achievements,
    daily: profile.daily,
    weeklyWins: profile.weeklyWins,
    likes: profile.likes || 0,
    duelWins: profile.duelWins || 0,
    reportsCount: profile.reportsCount || 0,
    tutorialDone: Boolean(profile.tutorialDone),
    stats: profile.stats || defaultStats(),
    history: Array.isArray(profile.history) ? profile.history.slice(0, 10) : [],
    season: profile.season || null,
    pass: profile.pass ? {
      seasonId: profile.pass.seasonId,
      xp: profile.pass.xp,
      paid: Boolean(profile.pass.paid),
      tier: Math.min(PASS_TIERS, Math.floor((profile.pass.xp || 0) / 20)),
    } : null,
    wheel: profile.wheel || { last: '' },
  };
}

module.exports = {
  Store,
  FEATURE_DEFAULTS,
  ACHIEVEMENTS,
  CARD_BACKS,
  TABLE_SKINS,
  TITLES,
  DAILY_QUESTS,
  WEEKLY_QUESTS,
  WHEEL_PRIZES,
  PASS_TIERS,
  PASS_PRICE,
  PASS_FREE_REWARDS,
  PASS_PAID_REWARDS,
  LEAGUES,
  SEASON_DAYS,
  publicProfile,
  ratingDelta,
  isoWeekKey,
  todayKey,
  seasonInfo,
  leagueOf,
  sanitizeName,
};
