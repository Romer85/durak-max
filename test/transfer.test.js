'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { DurakGame } = require('../durak-engine');

function mulberry32(a) {
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cardsInPlay(game) {
  let total = game.deck.length + game.discard;
  for (const hand of game.hands) total += hand.length;
  for (const row of game.table) total += row.d ? 2 : 1;
  return total;
}

test('переводной: перевод переводит защиту на следующего игрока', () => {
  const game = new DurakGame(
    [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
    mulberry32(5),
    { mode: 'transfer' },
  );
  game.phase = 'defend';
  game.attacker = 0;
  game.defender = 1;
  game.table = [{ a: { id: '9s', r: 9, s: 's' }, d: null }];
  game.hands[1] = [{ id: '9h', r: 9, s: 'h' }, { id: '6c', r: 6, s: 'c' }];
  game.maxTable = 6;

  const can = game.canFor(1);
  assert.ok(can.transfer.includes('9h'), 'перевод доступен картой того же достоинства');

  const before = game.hands[1].length;
  game.act(1, { type: 'transfer', cardId: '9h' });
  assert.strictEqual(game.defender, 2, 'защищается следующий игрок');
  assert.strictEqual(game.hands[1].length, before - 1, 'карта ушла из руки');
  assert.strictEqual(game.table.length, 2, 'карта легла на стол');
  assert.strictEqual(game.phase, 'defend');
});

test('переводной: в 1×1 переводить не на кого', () => {
  const game = new DurakGame(
    [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    mulberry32(7),
    { mode: 'transfer' },
  );
  game.phase = 'defend';
  game.attacker = 0;
  game.defender = 1;
  game.table = [{ a: { id: '9s', r: 9, s: 's' }, d: null }];
  game.hands[1] = [{ id: '9h', r: 9, s: 'h' }];
  const can = game.canFor(1);
  assert.deepStrictEqual(can.transfer, []);
  assert.throws(() => game.act(1, { type: 'transfer', cardId: '9h' }), /не на кого/);
});

function playRandom(game, rng) {
  const i = game.turnIndex;
  if (i === null) return false;
  const can = game.canFor(i);
  const options = [];
  for (const cardId of can.play) options.push({ type: 'play', cardId });
  for (const pair of can.beat) options.push({ type: 'beat', cardId: pair.cardId, index: pair.index });
  for (const cardId of can.transfer || []) options.push({ type: 'transfer', cardId });
  if (can.take) options.push({ type: 'take' });
  if (can.pass) options.push({ type: 'pass' });
  if (!options.length) return false;
  game.act(i, options[Math.floor(rng() * options.length)]);
  return true;
}

for (const n of [3, 4, 5, 6]) {
  test(`переводной на ${n}: партии завершаются, карты не теряются`, () => {
    const rng = mulberry32(500 + n);
    for (let gameNo = 0; gameNo < 60; gameNo += 1) {
      const players = Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}` }));
      const game = new DurakGame(players, rng, { mode: 'transfer' });
      let guard = 0;
      while (!game.over && guard < 5000) {
        guard += 1;
        assert.strictEqual(cardsInPlay(game), 36, 'баланс карт');
        if (!playRandom(game, rng)) break;
      }
      assert.ok(game.over, 'партия завершилась');
      assert.strictEqual(cardsInPlay(game), 36, 'баланс карт после партии');
    }
  });
}
