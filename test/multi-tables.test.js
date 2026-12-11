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

function playRandom(game, rng) {
  const i = game.turnIndex;
  if (i === null) return false;
  const can = game.canFor(i);
  const options = [];
  for (const cardId of can.play) options.push({ type: 'play', cardId });
  for (const pair of can.beat) options.push({ type: 'beat', cardId: pair.cardId, index: pair.index });
  if (can.take) options.push({ type: 'take' });
  if (can.pass) options.push({ type: 'pass' });
  if (!options.length) return false;
  const action = options[Math.floor(rng() * options.length)];
  game.act(i, action);
  return true;
}

for (const n of [3, 4, 5, 6]) {
  test(`стол на ${n}: партии завершаются и карты не теряются`, () => {
    const rng = mulberry32(1000 + n);
    for (let gameNo = 0; gameNo < 60; gameNo += 1) {
      const players = Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}` }));
      const game = new DurakGame(players, rng);
      let guard = 0;
      while (!game.over && guard < 5000) {
        guard += 1;
        assert.strictEqual(cardsInPlay(game), 36, 'баланс карт');
        if (!playRandom(game, rng)) break;
      }
      assert.ok(game.over, 'партия завершилась');
      assert.ok(game.draw || game.durak !== null, 'определён дурак');
      if (!game.draw) {
        assert.ok(game.durak >= 0 && game.durak < n);
        assert.ok(game.hands[game.durak].length > 0 || game.deck.length === 0);
      }
      assert.strictEqual(cardsInPlay(game), 36, 'баланс карт после партии');
    }
  });
}
