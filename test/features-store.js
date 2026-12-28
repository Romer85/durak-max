'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store, FEATURE_DEFAULTS, leagueOf, seasonInfo, sanitizeName } = require('../durak-store');
const { Social } = require('../durak-social');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durak-store-'));
const file = path.join(dir, 'data.json');
const store = new Store(file);
store.setSettingsProvider(() => ({ features: FEATURE_DEFAULTS }));

const p = store.ensure('max_1', { name: 'Тест' });
assert.strictEqual(p.coins, 60, 'стартовые монеты');
assert.ok(store.questView(p).daily.length === 3, 'ежедневные задания есть');

// Квесты
store.trackQuest(p, 'game', 2);
store.trackQuest(p, 'win', 1);
store.trackQuest(p, 'combo', 1);
const qv = store.questView(p);
assert.ok(qv.daily.every((q) => q.done), 'все ежедневные квесты выполнены');
const coinsBefore = p.coins;
const claim = store.claimQuest(p, 'daily', 'wins');
assert.strictEqual(claim.coins, FEATURE_DEFAULTS.quests.dailyWinsReward);
assert.strictEqual(p.coins, coinsBefore + FEATURE_DEFAULTS.quests.dailyWinsReward);
assert.throws(() => store.claimQuest(p, 'daily', 'wins'), /уже получена/);

// Сундук 7 дней
p.daily.streak = 7;
p.chest = { claimed: 0 };
assert.strictEqual(store.questView(p).chest.ready, true);
const beforeChest = p.coins;
const chest = store.claimChest(p);
assert.strictEqual(chest.coins, FEATURE_DEFAULTS.quests.chestReward);
assert.strictEqual(p.coins, beforeChest + chest.coins);
assert.throws(() => store.claimChest(p), /ещё не готов/);

// Колесо
const spin = store.spinWheel(p);
assert.ok(spin.ok, 'первый прокрут колеса');
const spin2 = store.spinWheel(p);
assert.strictEqual(spin2.ok, false, 'второй прокрут в тот же день запрещён');

// Косметика
store.addCoins(p, 5000);
const tablesCount = p.tables.length;
const buyTable = store.buyTable(p, 'blue');
assert.ok(buyTable.ok && p.table === 'blue');
assert.ok(p.tables.length >= tablesCount);
const buyTitle = store.buyTitle(p, 'king');
assert.ok(buyTitle.ok && p.title === 'king');
assert.strictEqual(store.buyTitle(p, 'ambassador').ok, false, 'титул за друзей закрыт');

// Пропуск
p.pass.xp = 100;
assert.strictEqual(store.passView(p).tier, 5);
const beforePass = p.coins;
const freeClaim = store.claimPass(p, 1, 'free');
assert.ok(freeClaim.ok);
assert.strictEqual(p.coins, beforePass + 20);
assert.throws(() => store.claimPass(p, 1, 'paid'), /Куплен только бесплатный/);
assert.ok(store.buyPass(p).ok);
assert.ok(p.pass.paid);
const beforePaid = p.coins;
const paidClaim = store.claimPass(p, 1, 'paid');
assert.ok(paidClaim.ok);
assert.strictEqual(p.coins, beforePaid + 50, 'платная награда 1 уровня — 50 монет');
const paidClaim2 = store.claimPass(p, 2, 'paid');
assert.ok(paidClaim2.ok);
assert.ok(p.backs.includes('gold'), 'платная награда 2 уровня — рубашка gold');

// Запись матча: сезон, статистика, история
const beforeSeasonWins = p.season.wins;
const rec = store.recordMatch(p, { outcome: 'win', ranked: true, mode: 'pvp', players: 2, opp: 'Соперник', trump: 's', delta: 12, coins: 10 });
assert.strictEqual(p.season.wins, beforeSeasonWins + 1);
assert.ok(p.history.length >= 1 && p.history[0].outcome === 'win');
assert.ok(p.stats.trumpSuit.s >= 1, 'статистика козыря');
assert.strictEqual(rec.refBonus, null);

// Рефералка 2.0
const ref = store.ensure('max_ref', { name: 'Реферер' });
const newcomer = store.ensure('max_new', { name: 'Новичок' });
const refCoins = ref.coins;
assert.ok(store.markReferred(newcomer, 'max_ref'));
assert.strictEqual(newcomer.coins, 60 + FEATURE_DEFAULTS.referral.welcomeCoins);
assert.ok(store.creditReferral('max_ref', 'max_new'));
assert.strictEqual(ref.friends, 1);
assert.strictEqual(ref.coins, refCoins + FEATURE_DEFAULTS.referral.signupBonus);
const recRef = store.recordMatch(newcomer, { outcome: 'loss', ranked: false, mode: 'bot', players: 2, trump: 'h' });
assert.ok(recRef.refBonus && recRef.refBonus.coins === FEATURE_DEFAULTS.referral.firstGameBonus, 'бонус за первую партию друга');
assert.strictEqual(ref.refActive, 1);
assert.strictEqual(newcomer.refRewarded, true);
const recRef2 = store.recordMatch(newcomer, { outcome: 'win', ranked: false, mode: 'bot', players: 2, trump: 'h' });
assert.strictEqual(recRef2.refBonus, null, 'бонус за первую партию только один раз');

// Фильтр имён
assert.strictEqual(sanitizeName('Хуйло'), 'Игрок');
store.ensure('max_bad', { name: 'Пиздюк' });
assert.strictEqual(store.get('max_bad').name, 'Игрок');

// Лиги и сезон
assert.strictEqual(leagueOf(900).name, 'Бронза');
assert.strictEqual(leagueOf(1300).name, 'Золото');
assert.strictEqual(leagueOf(1700).name, 'Алмаз');
const si = seasonInfo(new Date(), 14);
assert.strictEqual(si.daysLeft >= 0, true);

// Жалобы и лайки
store.addLike('max_1');
assert.strictEqual(store.get('max_1').likes, 1);
store.addReport('max_1', 'max_bad', 'Тест');
assert.strictEqual(store.reports.length, 1);

// Автотурнир
const social = new Social(store, dir, () => ({}));
const auto = social.ensureDailyTournament({ hourMsk: 19, size: 6, bonus: 200 });
assert.ok(auto.tournament && auto.tournament.auto === true);
assert.strictEqual(auto.created, true);
const auto2 = social.ensureDailyTournament({ hourMsk: 19, size: 6, bonus: 200 });
assert.strictEqual(auto2.created, false, 'турнир дня не дублируется');

fs.rmSync(dir, { recursive: true, force: true });
console.log('ALL STORE FEATURE TESTS OK');
