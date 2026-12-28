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
  if (game.table.length >= game.maxTable) return null;
  const hand = game.hands[me];
  const tableRanks = new Set();
  for (const row of game.table) {
    tableRanks.add(row.a.r);
    if (row.d) tableRanks.add(row.d.r);
  }

  if (game.table.length === 0) {
    if (game.deck.length === 0) {
      const high = hand.filter((card) => card.s !== game.trump).sort((a, b) => b.r - a.r)[0];
      if (high && hand.length <= 2) return { type: 'play', cardId: high.id };
    }
    const low = lowestNonTrump(hand, game.trump);
    if (low) return { type: 'play', cardId: low.id };
    const trump = hand.slice().sort(byRank)[0];
    return trump ? { type: 'play', cardId: trump.id } : null;
  }

  const limit = game.maxTable - game.table.length;
  const candidates = hand
    .filter((card) => tableRanks.has(card.r) && card.s !== game.trump)
    .sort(byRank)
    .slice(0, limit);
  if (candidates.length > 0) {
    if (candidates.length === 1) return { type: 'play', cardId: candidates[0].id };
    return { type: 'play', cardIds: candidates.map((card) => card.id) };
  }
  return null;
}

function chooseTakeAttack(game, me) {
  if (game.table.length >= game.maxTable) return null;
  const tableRanks = new Set();
  for (const row of game.table) {
    tableRanks.add(row.a.r);
    if (row.d) tableRanks.add(row.d.r);
  }
  const limit = game.maxTable - game.table.length;
  const picked = [];
  const hand = game.hands[me].slice().sort(byRank);
  for (const card of hand) {
    if (picked.length >= limit) break;
    if (card.s === game.trump) continue;
    if (!tableRanks.has(card.r)) continue;
    picked.push(card);
  }
  if (!picked.length) return null;
  return { type: 'play', cardIds: picked.map((card) => card.id) };
}

function chooseDefense(game, me) {
  const hand = game.hands[me];
  const best = cheapestBeat(hand, game.table, game.trump);
  if (!best) return { type: 'take' };
  // Без колоды отбиваемся, если есть чем: иначе партия может зациклиться на взятиях.
  if (game.deck.length === 0) return { type: 'beat', cardId: best.card.id, index: best.index };
  const trumpCount = hand.filter((card) => card.s === game.trump).length;
  const unbeat = game.table.filter((row) => !row.d).length;
  if (best.cost >= 100) {
    if (trumpCount <= 1) return { type: 'take' };
    if (unbeat >= 3 && trumpCount <= 2) return { type: 'take' };
    if (game.deck.length === 0 && hand.length <= 4 && trumpCount <= 2 && best.card.r < 12) {
      return { type: 'take' };
    }
  }
  return { type: 'beat', cardId: best.card.id, index: best.index };
}

function chooseEasyAction(game, me) {
  if (game.phase === 'defend') {
    const best = cheapestBeat(game.hands[me], game.table, game.trump);
    if (best && Math.random() < 0.5) {
      return { type: 'beat', cardId: best.card.id, index: best.index };
    }
    return { type: 'take' };
  }
  if (game.phase === 'attack' || game.phase === 'take') {
    const can = game.canFor(me);
    if (game.phase === 'take') {
      if (Math.random() < 0.35 && can.play.length) {
        return { type: 'play', cardId: can.play[Math.floor(Math.random() * can.play.length)] };
      }
      return can.pass ? { type: 'pass' } : null;
    }
    if (game.table.length > 0 && Math.random() < 0.4) {
      return can.pass ? { type: 'pass' } : null;
    }
    if (!can.play.length) return can.pass ? { type: 'pass' } : null;
    return { type: 'play', cardId: can.play[Math.floor(Math.random() * can.play.length)] };
  }
  return null;
}

function chooseHardAction(game, me) {
  if (game.phase === 'defend') {
    const best = cheapestBeat(game.hands[me], game.table, game.trump);
    if (best) return { type: 'beat', cardId: best.card.id, index: best.index };
    return { type: 'take' };
  }
  if (game.phase === 'take') {
    return chooseTakeAttack(game, me) || { type: 'pass' };
  }
  if (game.phase === 'attack') {
    const action = chooseAttack(game, me);
    if (!action) return { type: 'pass' };
    if (game.table.length === 0 && game.deck.length === 0 && game.hands[me].length <= 2) {
      // В эндшпиле давим старшей некозырной картой.
      const high = game.hands[me]
        .filter((card) => card.s !== game.trump)
        .sort((a, b) => b.r - a.r)[0];
      if (high) return { type: 'play', cardId: high.id };
    }
    return action;
  }
  return null;
}

function chooseBotAction(game, me, difficulty = 'normal') {
  if (!game || game.over) return null;
  if (game.turnIndex !== me) return null;
  if (game.active && !game.active[me]) return null;
  const level = difficulty === 'easy' || difficulty === 'hard' ? difficulty : 'normal';
  if (level === 'easy') return chooseEasyAction(game, me);
  if (level === 'hard') return chooseHardAction(game, me);

  if (game.phase === 'take') {
    return chooseTakeAttack(game, me) || { type: 'pass' };
  }

  if (game.phase === 'attack') {
    return chooseAttack(game, me) || { type: 'pass' };
  }

  if (game.phase === 'defend') {
    return chooseDefense(game, me);
  }

  return null;
}

function fallbackAction(game, me) {
  if (!game || game.over) return null;
  if (game.turnIndex !== me) return null;
  const can = game.canFor(me);
  if (game.phase === 'defend') return { type: 'take' };
  if (game.phase === 'attack' || game.phase === 'take') {
    if (!can.play.length) return can.pass ? { type: 'pass' } : null;
    return { type: 'play', cardId: can.play[0] };
  }
  return null;
}

module.exports = { chooseBotAction, fallbackAction, cheapestBeat };
