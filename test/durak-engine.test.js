'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { DurakGame, beats, makeDeck } = require('../durak-engine');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function totalCards(game) {
  let n = game.deck.length + game.discard;
  n += game.hands[0].length + game.hands[1].length;
  for (const row of game.table) n += row.d ? 2 : 1;
  return n;
}

test('в колоде 36 уникальных карт', () => {
  const deck = makeDeck();
  assert.strictEqual(deck.length, 36);
  assert.strictEqual(new Set(deck.map((c) => c.id)).size, 36);
});

test('козырь бьёт некозырную карту, старшая карта той же масти бьёт младшую', () => {
  assert.strictEqual(beats({ r: 10, s: 'h' }, { r: 11, s: 'h' }, 's'), true);
  assert.strictEqual(beats({ r: 10, s: 'h' }, { r: 9, s: 'h' }, 's'), false);
  assert.strictEqual(beats({ r: 10, s: 'h' }, { r: 6, s: 's' }, 's'), true);
  assert.strictEqual(beats({ r: 10, s: 's' }, { r: 6, s: 'h' }, 's'), false);
  assert.strictEqual(beats({ r: 10, s: 's' }, { r: 14, s: 's' }, 's'), true);
  assert.strictEqual(beats({ r: 10, s: 'h' }, { r: 14, s: 'd' }, 's'), false);
});

test('первым ходит игрок с младшим козырем', () => {
  const rng = mulberry32(7);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const game = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    const low = (hand) => {
      let best = null;
      for (const card of hand) {
        if (card.s === game.trump && (!best || card.r < best.r)) best = card;
      }
      return best;
    };
    const a = low(game.hands[0]);
    const b = low(game.hands[1]);
    if (a && b && a.r !== b.r) {
      assert.strictEqual(game.attacker, a.r < b.r ? 0 : 1);
    }
    if (a && !b) assert.strictEqual(game.attacker, 0);
    if (!a && b) assert.strictEqual(game.attacker, 1);
  }
});

test('подкидывать можно только карты достоинств со стола и не больше лимита', () => {
  const rng = mulberry32(3);
  let game = null;
  let attacker = null;
  let card = null;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const candidate = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    const atk = candidate.attacker;
    const def = candidate.defender;
    const first = candidate.hands[atk][0];
    candidate.act(atk, { type: 'play', cardId: first.id });
    const answer = candidate.hands[def].find((c) => beats(first, c, candidate.trump));
    if (!answer) continue;
    candidate.act(def, { type: 'beat', cardId: answer.id, index: 0 });
    if (candidate.phase !== 'attack') continue;
    if (!candidate.hands[atk].some((c) => c.r !== first.r)) continue;
    if (!candidate.hands[atk].some((c) => c.r === first.r)) continue;
    game = candidate;
    attacker = atk;
    card = first;
    break;
  }
  assert.ok(game, 'нужен стол в фазе атаки');

  const rankOnTable = card.r;
  const wrongRank = game.hands[attacker].find((c) => c.r !== rankOnTable);
  assert.ok(wrongRank, 'в руке есть карта другого достоинства');
  assert.throws(() => game.act(attacker, { type: 'play', cardId: wrongRank.id }), /достоинств/);

  game.maxTable = game.table.length;
  const sameRank = game.hands[attacker].find((c) => c.r === rankOnTable);
  assert.ok(sameRank, 'в руке есть карта достоинства со стола');
  assert.throws(() => game.act(attacker, { type: 'play', cardId: sameRank.id }), /нельзя/);
});

test('после «беру» атакующий может подкинуть карту, затем «хватит» завершает кон', () => {
  const rng = mulberry32(11);
  let game = null;
  let attacker = null;
  let defender = null;
  let extra = null;
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const candidate = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    const atk = candidate.attacker;
    const def = candidate.defender;
    const card = candidate.hands[atk][0];
    const same = candidate.hands[atk].find((c) => c.id !== card.id && c.r === card.r);
    if (!same || candidate.maxTable < 2) continue;
    candidate.act(atk, { type: 'play', cardId: card.id });
    candidate.act(def, { type: 'take' });
    game = candidate;
    attacker = atk;
    defender = def;
    extra = same;
    break;
  }
  assert.ok(game, 'нужен случай с парой карт одного достоинства');
  assert.strictEqual(game.phase, 'take');
  assert.strictEqual(game.table.length, 1);
  assert.strictEqual(game.turnIndex, attacker);
  assert.ok(game.canFor(attacker).play.includes(extra.id), 'подкидывание доступно после «беру»');
  const beforeDef = game.hands[defender].length;
  game.act(attacker, { type: 'play', cardId: extra.id });
  assert.strictEqual(game.table.length, 2);
  assert.strictEqual(game.phase, 'take');
  assert.strictEqual(game.canFor(attacker).pass, true);
  game.act(attacker, { type: 'pass' });
  assert.strictEqual(game.table.length, 0);
  assert.ok(game.hands[defender].length >= beforeDef + 2);
  assert.strictEqual(game.attacker, attacker);
});

test('можно сходить несколькими картами одного достоинства сразу', () => {
  const rng = mulberry32(17);
  let game = null;
  let attacker = null;
  let pair = null;
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const candidate = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    const atk = candidate.attacker;
    const byRank = new Map();
    let found = null;
    for (const card of candidate.hands[atk]) {
      if (byRank.has(card.r)) {
        found = [byRank.get(card.r), card];
        break;
      }
      byRank.set(card.r, card);
    }
    if (!found || candidate.maxTable < 2) continue;
    game = candidate;
    attacker = atk;
    pair = found;
    break;
  }
  assert.ok(game && pair, 'нужна рука с двумя картами одного достоинства');
  const before = game.hands[attacker].length;
  game.act(attacker, { type: 'play', cardIds: pair.map((c) => c.id) });
  assert.strictEqual(game.table.length, 2);
  assert.strictEqual(game.phase, 'defend');
  assert.strictEqual(game.hands[attacker].length, before - 2);
  assert.strictEqual(totalCards(game), 36);
});

test('мульти-ход запрещает карты разных достоинств и дубли', () => {
  const rng = mulberry32(19);
  let game = null;
  let attacker = null;
  let cards = null;
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const candidate = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    const atk = candidate.attacker;
    const a = candidate.hands[atk][0];
    const b = candidate.hands[atk].find((c) => c.r !== a.r);
    const c = candidate.hands[atk].find((x) => x.id !== a.id && x.r === a.r);
    if (!b || !c || candidate.maxTable < 2) continue;
    game = candidate;
    attacker = atk;
    cards = { a, b, c };
    break;
  }
  assert.ok(game, 'нужен подходящий расклад');
  assert.throws(
    () => game.act(attacker, { type: 'play', cardIds: [cards.a.id, cards.b.id] }),
    /достоинств/,
  );
  assert.throws(
    () => game.act(attacker, { type: 'play', cardIds: [cards.a.id, cards.a.id] }),
    /дважды/,
  );
  game.act(attacker, { type: 'play', cardIds: [cards.a.id, cards.c.id] });
  assert.strictEqual(game.table.length, 2);
});

test('бито передаёт ход сопернику', () => {
  const rng = mulberry32(21);
  let checked = 0;
  for (let attempt = 0; attempt < 200 && checked < 5; attempt += 1) {
    const game = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    const attacker = game.attacker;
    const defender = game.defender;
    const attackCard = game.hands[attacker][0];
    game.act(attacker, { type: 'play', cardId: attackCard.id });
    const answer = game.hands[defender].find((c) => beats(attackCard, c, game.trump));
    if (!answer) continue;
    game.act(defender, { type: 'beat', cardId: answer.id, index: 0 });
    if (game.phase !== 'attack') continue;
    game.act(attacker, { type: 'pass' });
    assert.strictEqual(game.phase, 'attack');
    assert.strictEqual(game.attacker, 1 - attacker);
    checked += 1;
  }
  assert.ok(checked > 0);
});

test('карта не может исчезнуть: баланс 36 карт на протяжении 300 случайных партий', () => {
  const rng = mulberry32(99);
  for (let gameNo = 0; gameNo < 300; gameNo += 1) {
    const game = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    let guard = 0;
    while (!game.over && guard < 3000) {
      guard += 1;
      const i = game.turnIndex;
      const can = game.canFor(i);
      const actions = [];
      for (const cardId of can.play) {
        actions.push({ type: 'play', cardId });
      }
      for (const pair of can.beat) {
        actions.push({ type: 'beat', cardId: pair.cardId, index: pair.index });
      }
      if (can.pass) actions.push({ type: 'pass' });
      if (can.done) actions.push({ type: 'done' });
      if (can.take) actions.push({ type: 'take' });
      assert.ok(actions.length > 0, 'должен быть хотя бы один ход');
      const action = actions[Math.floor(rng() * actions.length)];
      game.act(i, action);

      assert.strictEqual(totalCards(game), 36, 'карты не должны теряться');
      const ids = [
        ...game.deck,
        ...game.hands[0],
        ...game.hands[1],
        ...game.table.flatMap((row) => (row.d ? [row.a, row.d] : [row.a])),
      ].map((c) => c.id);
      assert.strictEqual(new Set(ids).size, ids.length, 'карты в игре не должны дублироваться');
      assert.ok(game.hands[0].length <= 36 && game.hands[1].length <= 36);
    }
    assert.ok(game.over, 'партия должна завершиться');
    if (!game.draw) {
      assert.ok(game.winner === 0 || game.winner === 1);
      const loser = 1 - game.winner;
      assert.ok(game.hands[loser].length > 0, 'у проигравшего остаются карты');
      assert.strictEqual(game.hands[game.winner].length, 0);
    }
  }
});

test('нельзя отбиться неподходящей картой', () => {
  const rng = mulberry32(5);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const game = new DurakGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rng);
    const attacker = game.attacker;
    const defender = game.defender;
    const attackCard = game.hands[attacker][0];
    game.act(attacker, { type: 'play', cardId: attackCard.id });
    const bad = game.hands[defender].find((c) => !beats(attackCard, c, game.trump));
    if (!bad) continue;
    assert.throws(
      () => game.act(defender, { type: 'beat', cardId: bad.id, index: 0 }),
      /не бьёт/,
    );
    return;
  }
  assert.fail('не нашлось подходящего случая');
});
