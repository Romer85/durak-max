'use strict';

const { beats } = require('./durak-engine');

function byRank(a, b) {
  return a.r - b.r;
}

function lowestNonTrump(hand, trump) {
  const list = hand.filter((card) => card.s !== trump).sort(byRank);
  return list[0] || null;
}

function cheapestBeat(hand, table, trump) {
  let best = null;
  for (let index = 0; index < table.length; index += 1) {
    const row = table[index];
    if (row.d) continue;
    for (const card of hand) {
      if (!beats(row.a, card, trump)) continue;
      const cost = card.s === trump ? 100 + card.r : card.r;
      if (!best || cost < best.cost) best = { card, index, cost };
    }
  }
  return best;
}

function chooseAttack(game, me) {
  const hand = game.hands[me];
  const oppHand = game.hands[1 - me];
  const tableRanks = new Set();
  for (const row of game.table) {
    tableRanks.add(row.a.r);
    if (row.d) tableRanks.add(row.d.r);
  }

  if (game.table.length === 0) {
    if (game.deck.length === 0 && oppHand.length <= 2) {
      const high = hand.filter((card) => card.s !== game.trump).sort((a, b) => b.r - a.r)[0];
      if (high) return { type: 'play', cardId: high.id };
    }
    const low = lowestNonTrump(hand, game.trump);
    if (low) return { type: 'play', cardId: low.id };
    const trump = hand.slice().sort(byRank)[0];
    return trump ? { type: 'play', cardId: trump.id } : null;
  }

  const candidates = hand
    .filter((card) => tableRanks.has(card.r) && card.s !== game.trump)
    .sort(byRank);
  if (candidates.length > 0) {
    return { type: 'play', cardId: candidates[0].id };
  }

  if (game.deck.length === 0 && oppHand.length <= 2) {
    const trumps = hand.filter((card) => tableRanks.has(card.r)).sort(byRank);
    if (trumps.length > 0) return { type: 'play', cardId: trumps[0].id };
  }
  return null;
}

function chooseBotAction(game, me) {
  if (!game || game.over) return null;
  if (game.turnIndex !== me) return null;

  if (game.phase === 'attack') {
    return chooseAttack(game, me) || { type: 'pass' };
  }

  if (game.phase === 'take') {
    const hand = game.hands[me];
    const ranks = new Set();
    for (const row of game.table) {
      ranks.add(row.a.r);
      if (row.d) ranks.add(row.d.r);
    }
    const extra = hand
      .filter((card) => ranks.has(card.r) && card.s !== game.trump && card.r <= 10)
      .sort(byRank)[0];
    if (extra && game.table.length < game.maxTable) {
      return { type: 'play', cardId: extra.id };
    }
    return { type: 'done' };
  }

  if (game.phase === 'defend') {
    const hand = game.hands[me];
    const best = cheapestBeat(hand, game.table, game.trump);
    if (!best) return { type: 'take' };
    const trumpCount = hand.filter((card) => card.s === game.trump).length;
    if (best.cost >= 100) {
      const pairCount = game.table.filter((row) => !row.d).length;
      if (trumpCount <= 1) return { type: 'take' };
      if (pairCount >= 3 && trumpCount <= 2) return { type: 'take' };
      if (game.deck.length === 0 && hand.length <= 4 && trumpCount <= 2 && best.card.r < 12) {
        return { type: 'take' };
      }
    }
    return { type: 'beat', cardId: best.card.id, index: best.index };
  }

  return null;
}

function fallbackAction(game, me) {
  if (!game || game.over) return null;
  if (game.turnIndex !== me) return null;
  if (game.phase === 'defend') return { type: 'take' };
  if (game.phase === 'take') return { type: 'done' };
  if (game.phase === 'attack') {
    const can = game.canFor(me);
    if (!can.play.length) return can.pass ? { type: 'pass' } : null;
    return { type: 'play', cardId: can.play[0] };
  }
  return null;
}

module.exports = { chooseBotAction, fallbackAction, cheapestBeat };
