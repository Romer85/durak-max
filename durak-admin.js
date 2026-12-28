'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { FEATURE_DEFAULTS } = require('./durak-store');

function bool(value, fallback) {
  if (value === undefined || value === null) return Boolean(fallback);
  return value === true || value === 'true' || value === 1 || value === '1' || value === 'on';
}

function int(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(max, Math.max(min, n)));
}

function numList(value, fallback, min, max, count) {
  let list;
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') list = value.split(/[,\s]+/).filter(Boolean);
  else list = null;
  if (!list) return fallback.slice();
  const out = [];
  for (const item of list) {
    const n = Number(item);
    if (!Number.isFinite(n)) continue;
    out.push(Math.round(Math.min(max, Math.max(min, n))));
  }
  if (count && out.length < count) return fallback.slice();
  return count ? out.slice(0, count) : out;
}

const DEFAULT_SETTINGS = {
  payments: {
    provider: 'none',
    shopId: '',
    secret: '',
    testMode: false,
    returnUrl: '',
  },
  ads: {
    network: 'demo',
    rewardCoins: 20,
    dailyLimit: 5,
    cooldownSec: 60,
  },
  social: {
    clanCost: 100,
    clanMax: 20,
    chatMinGames: 0,
    clanChatMinGames: 0,
  },
  packs: [
    { id: 'p100', title: 'Горсть монет', coins: 100, price: 99, active: true },
    { id: 'p300', title: 'Кошелёк', coins: 300, price: 249, active: true },
    { id: 'p700', title: 'Сундук', coins: 700, price: 499, active: true },
    { id: 'p1500', title: 'Клад', coins: 1500, price: 999, active: true },
  ],
  features: JSON.parse(JSON.stringify(FEATURE_DEFAULTS)),
  updatedAt: 0,
};

const MAX_PURCHASES = 5000;
const MAX_AD_EVENTS = 20000;

function todayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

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

function num(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value, max = 200) {
  return String(value == null ? '' : value).slice(0, max);
}

class DurakAdmin {
  constructor(store, dataDir) {
    this.store = store;
    this.dataDir = dataDir;
    this.settingsFile = path.join(dataDir, 'settings.json');
    this.purchasesFile = path.join(dataDir, 'purchases.json');
    this.adsFile = path.join(dataDir, 'ads.json');
    this.passwordFile = path.join(dataDir, 'admin-password.txt');
    this.settings = this._loadSettings();
    this.purchases = readJson(this.purchasesFile, []);
    if (!Array.isArray(this.purchases)) this.purchases = [];
    this.ads = readJson(this.adsFile, []);
    if (!Array.isArray(this.ads)) this.ads = [];
    this.attempts = new Map();
    this.password = this._loadPassword();
    this.secret = crypto.createHmac('sha256', 'durak-admin').update(this.password).digest();
  }

  _loadSettings() {
    const loaded = readJson(this.settingsFile, null);
    const merged = {
      ...DEFAULT_SETTINGS,
      ...(loaded || {}),
      payments: { ...DEFAULT_SETTINGS.payments, ...((loaded && loaded.payments) || {}) },
      ads: { ...DEFAULT_SETTINGS.ads, ...((loaded && loaded.ads) || {}) },
      social: { ...DEFAULT_SETTINGS.social, ...((loaded && loaded.social) || {}) },
      packs: Array.isArray(loaded && loaded.packs) ? loaded.packs : DEFAULT_SETTINGS.packs,
      features: this._mergeFeatures(loaded && loaded.features),
    };
    return merged;
  }

  _mergeFeatures(input) {
    const src = input || {};
    const def = FEATURE_DEFAULTS;
    const out = {};
    for (const key of Object.keys(def)) {
      out[key] = { ...def[key], ...(src[key] || {}) };
    }
    return out;
  }

  _saveSettings() {
    this.settings.updatedAt = Date.now();
    writeJson(this.settingsFile, this.settings);
  }

  _loadPassword() {
    const envPassword = String(process.env.ADMIN_PASSWORD || '').trim();
    if (envPassword) return envPassword;
    try {
      const saved = fs.readFileSync(this.passwordFile, 'utf8').trim();
      if (saved) return saved;
    } catch (err) {
      /* no file */
    }
    const generated = crypto.randomBytes(9).toString('base64url');
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.passwordFile, generated + '\n', { mode: 0o600 });
    console.log(`[admin] пароль создан: ${this.passwordFile}`);
    return generated;
  }

  _savePurchases() {
    if (this.purchases.length > MAX_PURCHASES) this.purchases = this.purchases.slice(-MAX_PURCHASES);
    writeJson(this.purchasesFile, this.purchases);
  }

  _saveAds() {
    if (this.ads.length > MAX_AD_EVENTS) this.ads = this.ads.slice(-MAX_AD_EVENTS);
    writeJson(this.adsFile, this.ads);
  }

  checkPassword(password) {
    const a = Buffer.from(String(password || ''));
    const b = Buffer.from(this.password);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  signToken(uid) {
    const exp = Date.now() + 7 * 86400000;
    const payload = `${uid}:${exp}`;
    const sig = crypto.createHmac('sha256', this.secret).update(payload).digest('hex');
    return `${Buffer.from(uid).toString('base64url')}.${exp}.${sig}`;
  }

  verifyToken(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    let uid;
    try {
      uid = Buffer.from(parts[0], 'base64url').toString('utf8');
    } catch (err) {
      return null;
    }
    const exp = Number(parts[1]);
    if (!Number.isFinite(exp) || exp < Date.now()) return null;
    const payload = `${uid}:${exp}`;
    const expected = crypto.createHmac('sha256', this.secret).update(payload).digest('hex');
    const a = Buffer.from(parts[2], 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return uid;
  }

  cookieValue() {
    const exp = Date.now() + 7 * 86400000;
    const sig = crypto.createHmac('sha256', this.secret).update(`admin:${exp}`).digest('hex');
    return `${exp}.${sig}`;
  }

  verifyCookie(value) {
    const parts = String(value || '').split('.');
    if (parts.length !== 2) return false;
    const exp = Number(parts[0]);
    if (!Number.isFinite(exp) || exp < Date.now()) return false;
    const expected = crypto.createHmac('sha256', this.secret).update(`admin:${exp}`).digest('hex');
    const a = Buffer.from(parts[1], 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  tooManyAttempts(ip) {
    const now = Date.now();
    const entry = this.attempts.get(ip);
    if (!entry || entry.reset < now) {
      this.attempts.set(ip, { count: 1, reset: now + 10 * 60000 });
      return false;
    }
    entry.count += 1;
    return entry.count > 10;
  }

  publicSettings() {
    return {
      payments: {
        provider: this.settings.payments.provider,
        testMode: Boolean(this.settings.payments.testMode),
        configured: Boolean(this.settings.payments.shopId && this.settings.payments.secret),
        returnUrl: this.settings.payments.returnUrl,
      },
      ads: { ...this.settings.ads },
      social: { ...this.settings.social },
      features: JSON.parse(JSON.stringify(this.settings.features)),
      packs: this.settings.packs.map((p) => ({ ...p })),
      updatedAt: this.settings.updatedAt,
    };
  }

  publicFeatures() {
    const f = this.settings.features;
    return {
      quests: { enabled: Boolean(f.quests.enabled) },
      season: {
        enabled: Boolean(f.season.enabled),
        passEnabled: Boolean(f.season.passEnabled),
        days: f.season.days,
      },
      wheel: { enabled: Boolean(f.wheel.enabled) },
      duel: { enabled: Boolean(f.duel.enabled), bets: (f.duel.bets || []).slice() },
      bot: {
        enabled: Boolean(f.bot.enabled),
        easy: Boolean(f.bot.easy),
        normal: Boolean(f.bot.normal),
        hard: Boolean(f.bot.hard),
      },
      referral: { enabled: Boolean(f.referral.enabled) },
      tutorial: { enabled: Boolean(f.tutorial.enabled) },
      hints: { enabled: Boolean(f.hints.enabled), delaySec: f.hints.delaySec },
      ads: { doubleReward: Boolean(f.ads.doubleReward) },
      tournaments: { autoEnabled: Boolean(f.tournaments.autoEnabled), hourMsk: f.tournaments.hourMsk },
      moderation: { nameFilter: Boolean(f.moderation.nameFilter), reportsEnabled: Boolean(f.moderation.reportsEnabled) },
    };
  }

  adminSettings() {
    const s = this.settings;
    return {
      payments: {
        provider: s.payments.provider,
        shopId: s.payments.shopId,
        secretSet: Boolean(s.payments.secret),
        testMode: Boolean(s.payments.testMode),
        returnUrl: s.payments.returnUrl,
      },
      ads: { ...s.ads },
      social: { ...s.social },
      features: JSON.parse(JSON.stringify(s.features)),
      packs: s.packs.map((p) => ({ ...p })),
      updatedAt: s.updatedAt,
    };
  }

  updateSettings(input) {
    const body = input || {};
    const payments = body.payments || {};
    const ads = body.ads || {};
    const provider = ['none', 'yookassa', 'test'].includes(payments.provider) ? payments.provider : 'none';
    this.settings.payments = {
      provider,
      shopId: str(payments.shopId, 120).trim(),
      secret: payments.secret ? str(payments.secret, 300).trim() : this.settings.payments.secret,
      testMode: Boolean(payments.testMode),
      returnUrl: str(payments.returnUrl, 300).trim(),
    };
    this.settings.ads = {
      network: ['demo', 'yandex', 'vk', 'custom'].includes(ads.network) ? ads.network : 'demo',
      rewardCoins: Math.round(num(ads.rewardCoins, 20, 1, 5000)),
      dailyLimit: Math.round(num(ads.dailyLimit, 5, 1, 50)),
      cooldownSec: Math.round(num(ads.cooldownSec, 60, 10, 3600)),
    };
    if (Array.isArray(body.packs)) {
      this.settings.packs = body.packs.slice(0, 20).map((p, index) => ({
        id: str(p.id || `p${index + 1}`, 40).replace(/[^a-zA-Z0-9_-]/g, '') || `p${index + 1}`,
        title: str(p.title || `Пакет ${index + 1}`, 60),
        coins: Math.round(num(p.coins, 100, 1, 1000000)),
        price: Math.round(num(p.price, 99, 1, 1000000)),
        active: p.active !== false,
      }));
    }
    const social = body.social || {};
    this.settings.social = {
      clanCost: Math.round(num(social.clanCost, 500, 0, 1000000)),
      clanMax: Math.round(num(social.clanMax, 20, 2, 100)),
      chatMinGames: Math.round(num(social.chatMinGames, 0, 0, 10000)),
      clanChatMinGames: Math.round(num(social.clanChatMinGames, 0, 0, 10000)),
    };
    if (body.features && typeof body.features === 'object') {
      const f = body.features;
      const cur = this.settings.features;
      const q = f.quests || {};
      const se = f.season || {};
      const wh = f.wheel || {};
      const du = f.duel || {};
      const bt = f.bot || {};
      const rf = f.referral || {};
      const tu = f.tutorial || {};
      const hi = f.hints || {};
      const ad = f.ads || {};
      const tr = f.tournaments || {};
      const mo = f.moderation || {};
      const curQ = cur.quests;
      const curS = cur.season;
      const curD = cur.duel;
      const curB = cur.bot;
      const curR = cur.referral;
      const curH = cur.hints;
      const curT = cur.tournaments;
      const thinkMin = int(bt.thinkMinMs, curB.thinkMinMs, 0, 5000);
      let bets = numList(du.bets, curD.bets, 0, 100000);
      bets = [...new Set(bets)].sort((a, b) => a - b);
      if (!bets.includes(0)) bets.unshift(0);
      this.settings.features = {
        quests: {
          enabled: bool(q.enabled, curQ.enabled),
          dailyGamesTarget: int(q.dailyGamesTarget, curQ.dailyGamesTarget, 1, 20),
          dailyGamesReward: int(q.dailyGamesReward, curQ.dailyGamesReward, 0, 5000),
          dailyWinsTarget: int(q.dailyWinsTarget, curQ.dailyWinsTarget, 1, 20),
          dailyWinsReward: int(q.dailyWinsReward, curQ.dailyWinsReward, 0, 5000),
          dailyComboTarget: int(q.dailyComboTarget, curQ.dailyComboTarget, 1, 20),
          dailyComboReward: int(q.dailyComboReward, curQ.dailyComboReward, 0, 5000),
          weeklyGamesTarget: int(q.weeklyGamesTarget, curQ.weeklyGamesTarget, 1, 100),
          weeklyGamesReward: int(q.weeklyGamesReward, curQ.weeklyGamesReward, 0, 10000),
          weeklyWinsTarget: int(q.weeklyWinsTarget, curQ.weeklyWinsTarget, 1, 100),
          weeklyWinsReward: int(q.weeklyWinsReward, curQ.weeklyWinsReward, 0, 10000),
          weeklyCombosTarget: int(q.weeklyCombosTarget, curQ.weeklyCombosTarget, 1, 100),
          weeklyCombosReward: int(q.weeklyCombosReward, curQ.weeklyCombosReward, 0, 10000),
          chestReward: int(q.chestReward, curQ.chestReward, 0, 10000),
        },
        season: {
          enabled: bool(se.enabled, curS.enabled),
          days: int(se.days, curS.days, 1, 90),
          leagueRewards: numList(se.leagueRewards, curS.leagueRewards, 0, 10000, 5),
          passEnabled: bool(se.passEnabled, curS.passEnabled),
          passPrice: int(se.passPrice, curS.passPrice, 0, 100000),
          passXpWin: int(se.passXpWin, curS.passXpWin, 0, 1000),
          passXpGame: int(se.passXpGame, curS.passXpGame, 0, 1000),
        },
        wheel: { enabled: bool(wh.enabled, cur.wheel.enabled) },
        duel: {
          enabled: bool(du.enabled, curD.enabled),
          bets,
        },
        bot: {
          enabled: bool(bt.enabled, curB.enabled),
          easy: bool(bt.easy, curB.easy),
          normal: bool(bt.normal, curB.normal),
          hard: bool(bt.hard, curB.hard),
          thinkMinMs: thinkMin,
          thinkMaxMs: int(bt.thinkMaxMs, curB.thinkMaxMs, thinkMin, 5000),
        },
        referral: {
          enabled: bool(rf.enabled, curR.enabled),
          welcomeCoins: int(rf.welcomeCoins, curR.welcomeCoins, 0, 10000),
          signupBonus: int(rf.signupBonus, curR.signupBonus, 0, 10000),
          firstGameBonus: int(rf.firstGameBonus, curR.firstGameBonus, 0, 10000),
        },
        tutorial: { enabled: bool(tu.enabled, cur.tutorial.enabled) },
        hints: {
          enabled: bool(hi.enabled, curH.enabled),
          delaySec: int(hi.delaySec, curH.delaySec, 1, 60),
        },
        ads: { doubleReward: bool(ad.doubleReward, cur.ads.doubleReward) },
        tournaments: {
          autoEnabled: bool(tr.autoEnabled, curT.autoEnabled),
          hourMsk: int(tr.hourMsk, curT.hourMsk, 0, 23),
          size: int(tr.size, curT.size, 2, 6),
          bonus: int(tr.bonus, curT.bonus, 0, 100000),
        },
        moderation: {
          nameFilter: bool(mo.nameFilter, cur.moderation.nameFilter),
          reportsEnabled: bool(mo.reportsEnabled, cur.moderation.reportsEnabled),
        },
      };
    }
    this._saveSettings();
    return this.adminSettings();
  }

  publicShop() {
    return {
      packs: this.settings.packs.filter((p) => p.active).map((p) => ({ ...p })),
      ads: {
        network: this.settings.ads.network,
        rewardCoins: this.settings.ads.rewardCoins,
        dailyLimit: this.settings.ads.dailyLimit,
        cooldownSec: this.settings.ads.cooldownSec,
      },
      payments: {
        provider: this.settings.payments.provider,
        testMode: Boolean(this.settings.payments.testMode),
        configured: Boolean(this.settings.payments.shopId && this.settings.payments.secret),
      },
      features: this.publicFeatures(),
    };
  }

  stats(online) {
    let players = 0;
    let games = 0;
    let coins = 0;
    const now = Date.now();
    let active24 = 0;
    for (const profile of this.store.players.values()) {
      players += 1;
      games += Number(profile.games || 0);
      coins += Number(profile.coins || 0);
      if (profile.lastSeen && now - profile.lastSeen < 86400000) active24 += 1;
    }
    const succeeded = this.purchases.filter((p) => p.status === 'succeeded');
    const revenue = succeeded.reduce((sum, p) => sum + Number(p.price || 0), 0);
    const today = todayKey();
    const adsToday = this.ads.filter((a) => a.day === today).length;
    return {
      players,
      active24,
      online: typeof online === 'function' ? online() : 0,
      games,
      coins,
      revenue,
      purchases: succeeded.length,
      purchasesSum: this.purchases.length,
      adsToday,
      settings: this.adminSettings(),
      recent: this.listPurchases(8),
    };
  }

  listUsers(limit = 100) {
    const list = [...this.store.players.values()];
    list.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    return list.slice(0, limit).map((p) => ({
      uid: p.uid,
      name: p.name,
      coins: p.coins,
      rating: p.rating,
      games: p.games,
      wins: p.wins,
      lastSeen: p.lastSeen,
      createdAt: p.createdAt,
    }));
  }

  listPurchases(limit = 100) {
    return this.purchases.slice(-limit).reverse();
  }

  createPurchase(uid, packId) {
    const pack = this.settings.packs.find((p) => p.id === packId && p.active);
    if (!pack) throw new Error('Пакет не найден');
    const purchase = {
      id: `buy_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      uid,
      packId: pack.id,
      title: pack.title,
      coins: pack.coins,
      price: pack.price,
      status: 'pending',
      provider: this.settings.payments.provider,
      createdAt: Date.now(),
    };
    this.purchases.push(purchase);
    this._savePurchases();
    return purchase;
  }

  _credit(purchase) {
    if (!purchase || purchase.status === 'succeeded') return false;
    const profile = this.store.get(purchase.uid);
    if (!profile) return false;
    this.store.addCoins(profile, purchase.coins);
    purchase.status = 'succeeded';
    purchase.paidAt = Date.now();
    this._savePurchases();
    return true;
  }

  async createPayment(uid, packId, baseUrl) {
    const purchase = this.createPurchase(uid, packId);
    const payments = this.settings.payments;

    if (payments.provider === 'test' || payments.testMode) {
      this._credit(purchase);
      return { ok: true, credited: true, coins: purchase.coins, balance: this.balance(uid), purchaseId: purchase.id };
    }
    if (payments.provider !== 'yookassa') {
      throw new Error('Платежи не настроены');
    }
    if (!payments.shopId || !payments.secret) {
      throw new Error('Не заданы shopId и secret ЮKassa');
    }

    const auth = 'Basic ' + Buffer.from(`${payments.shopId}:${payments.secret}`).toString('base64');
    const returnUrl = payments.returnUrl || `${baseUrl}/?pay=ok`;
    const res = await fetch('https://api.yookassa.ru/v3/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotence-Key': purchase.id, Authorization: auth },
      body: JSON.stringify({
        amount: { value: Number(purchase.price).toFixed(2), currency: 'RUB' },
        capture: true,
        description: `Дурак онлайн — ${purchase.title}`,
        confirmation: { type: 'redirect', return_url: returnUrl },
        metadata: { uid, packId, purchaseId: purchase.id },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      purchase.status = 'failed';
      this._savePurchases();
      throw new Error(data.description || 'ЮKassa отклонила платёж');
    }
    purchase.providerId = data.id;
    this._savePurchases();
    return { ok: true, credited: false, payUrl: data.confirmation && data.confirmation.confirmation_url, purchaseId: purchase.id };
  }

  async handleWebhook(body) {
    const event = body && body.event;
    const payment = body && body.object;
    if (!payment || !payment.id) return { ok: false };
    const purchase = this.purchases.find((p) => p.providerId === payment.id || p.id === (payment.metadata && payment.metadata.purchaseId));
    if (!purchase) return { ok: false, error: 'purchase not found' };
    if (event !== 'payment.succeeded') {
      if (event === 'payment.canceled' && purchase.status !== 'succeeded') {
        purchase.status = 'canceled';
        this._savePurchases();
      }
      return { ok: true };
    }

    const payments = this.settings.payments;
    if (!payments.shopId || !payments.secret) return { ok: false };
    const auth = 'Basic ' + Buffer.from(`${payments.shopId}:${payments.secret}`).toString('base64');
    const res = await fetch(`https://api.yookassa.ru/v3/payments/${encodeURIComponent(payment.id)}`, {
      headers: { Authorization: auth },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status !== 'succeeded') return { ok: false };
    const credited = this._credit(purchase);
    return { ok: true, credited };
  }

  balance(uid) {
    const profile = this.store.get(uid);
    return profile ? profile.coins : 0;
  }

  adReward(uid) {
    const ads = this.settings.ads;
    const profile = this.store.get(uid);
    if (!profile) throw new Error('Профиль не найден');
    const now = Date.now();
    const day = todayKey();
    const today = this.ads.filter((a) => a.uid === uid && a.day === day);
    if (today.length >= ads.dailyLimit) {
      return { ok: false, reason: 'limit', left: 0 };
    }
    const last = this.ads.filter((a) => a.uid === uid).slice(-1)[0];
    if (last && now - last.at < ads.cooldownSec * 1000) {
      return { ok: false, reason: 'cooldown', wait: Math.ceil((ads.cooldownSec * 1000 - (now - last.at)) / 1000) };
    }
    this.store.addCoins(profile, ads.rewardCoins);
    this.ads.push({ uid, at: now, day, coins: ads.rewardCoins, network: ads.network });
    this._saveAds();
    return {
      ok: true,
      coins: ads.rewardCoins,
      balance: profile.coins,
      left: Math.max(0, ads.dailyLimit - today.length - 1),
    };
  }
}

module.exports = { DurakAdmin, DEFAULT_SETTINGS };
