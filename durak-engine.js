'use strict';

const SUITS = ['s', 'h', 'd', 'c'];
const RANKS = [6, 7, 8, 9, 10, 11, 12, 13, 14];

const SUIT_SYMBOL = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RANK_LABEL = {
  6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'В', 12: 'Д', 13: 'К', 14: 'Т',
};

function cardLabel(card) {
  return RANK_LABEL[card.r] + SUIT_SYMBOL[card.s];
}

function makeDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push({ id: r + s, r, s });
    }
  }
  return deck;
}

function shuffle(array, rng) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = array[i];
    array[i] = array[j];
    array[j] = tmp;
  }
  return array;
}

function beats(attack, defense, trump) {
  if (attack.s === defense.s) return defense.r > attack.r;
  return defense.s === trump && attack.s !== trump;
}

class DurakGame {
  constructor(players, rng = Math.random, options = {}) {
    if (!Array.isArray(players) || players.length < 2 || players.length > 6) {
      throw new Error('Нужно от двух до шести игроков');
    }
    this.players = players.map((p, i) => ({
      id: String(p.id),
      name: p.name || `Игрок ${i + 1}`,
      bot: Boolean(p.bot),
    }));
    this.rng = rng;
    this.mode = options.mode === 'transfer' ? 'transfer' : 'classic';
    this.n = this.players.length;
    this.deck = shuffle(makeDeck(), rng);
    this.trumpCard = this.deck[0];
    this.trump = this.trumpCard.s;
    this.hands = this.players.map(() => []);
    for (let round = 0; round < 6; round += 1) {
      for (let p = 0; p < this.n; p += 1) {
        this.hands[p].push(this.deck.pop());
      }
    }
    this.table = [];
    this.phase = 'attack';
    this.active = this.players.map(() => true);
    this.finished = [];
    this.attacker = this._firstAttacker();
    this.defender = this._nextActive(this.attacker);
    this._resetToss();
    this.maxTable = Math.min(6, Math.max(1, this.hands[this.defender].length));
    this.discard = 0;
    this.log = [];
    this.logSeq = 0;
    this.over = false;
    this.winner = null;
    this.durak = null;
    this.draw = false;
    this.drawByLimit = false;
    this.startedAt = Date.now();
    this.moves = 0;
    this.maxMoves = 600;

    this._log(
      `Стол на ${this.n}: ${this._name(this.attacker)} ходит первым, отбивается ${this._name(this.defender)} — козырь ${SUIT_SYMBOL[this.trump]}`,
      'system',
    );
  }

  _name(i) {
    return this.players[i].name;
  }

  _nextActive(from) {
    for (let k = 1; k <= this.n; k += 1) {
      const idx = (from + k) % this.n;
      if (this.active[idx]) return idx;
    }
    return null;
  }

  _activeCount() {
    return this.active.filter(Boolean).length;
  }

  _resetToss() {
    const order = [];
    let idx = this.attacker;
    for (let k = 0; k < this.n; k += 1) {
      if (this.active[idx] && idx !== this.defender) order.push(idx);
      idx = (idx + 1) % this.n;
    }
    this.tossOrder = order;
    this.tossPos = 0;
    this.passes = 0;
  }

  _firstAttacker() {
    const lowestTrump = (hand) => {
      let best = null;
      for (const card of hand) {
        if (card.s === this.trump && (!best || card.r < best.r)) best = card;
      }
      return best;
    };
    let bestIdx = -1;
    let bestRank = Infinity;
    for (let i = 0; i < this.n; i += 1) {
      const card = lowestTrump(this.hands[i]);
      if (card && card.r < bestRank) {
        bestRank = card.r;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) return bestIdx;
    return Math.floor(this.rng() * this.n);
  }

  _log(text, kind = 'info') {
    this.logSeq += 1;
    this.log.push({ id: this.logSeq, text, kind });
    if (this.log.length > 60) this.log.shift();
  }

  _tableRanks() {
    const set = new Set();
    for (const row of this.table) {
      set.add(row.a.r);
      if (row.d) set.add(row.d.r);
    }
    return set;
  }

  _allBeaten() {
    return this.table.length > 0 && this.table.every((row) => row.d);
  }

  _handIndex(playerIdx, cardId) {
    return this.hands[playerIdx].findIndex((card) => card.id === cardId);
  }

  get turnIndex() {
    if (this.over) return null;
    if (this.phase === 'defend') return this.defender;
    return this.tossOrder[this.tossPos] === undefined ? null : this.tossOrder[this.tossPos];
  }

  act(playerIdx, action) {
    if (this.over) throw new Error('Игра уже завершена');
    if (!action || typeof action.type !== 'string') throw new Error('Некорректное действие');
    const result = this._act(playerIdx, action);
    if (!this.over && this.moves >= this.maxMoves) {
      this.over = true;
      this.draw = true;
      this.drawByLimit = true;
      this.winner = null;
      this.durak = null;
      this._log('Ничья — партия затянулась', 'system');
    }
    return result;
  }

  _act(playerIdx, action) {
    switch (action.type) {
      case 'play': {
        const ids = Array.isArray(action.cardIds) && action.cardIds.length
          ? action.cardIds
          : [action.cardId];
        return this._attackMany(playerIdx, ids);
      }
      case 'beat':
        return this._beat(playerIdx, action.cardId, action.index);
      case 'take':
        return this._take(playerIdx);
      case 'pass':
        return this._pass(playerIdx);
      case 'transfer':
        return this._transfer(playerIdx, action.cardId);
      default:
        throw new Error('Неизвестное действие');
    }
  }

  _attack(i, cardId) {
    return this._attackMany(i, [cardId]);
  }

  _attackMany(i, rawIds) {
    if (!this.active[i]) throw new Error('Вы уже вышли из игры');
    if (i === this.defender) throw new Error('Защищающийся не подкидывает');
    if (this.phase !== 'attack' && this.phase !== 'take') throw new Error('Сейчас нельзя подкидывать');
    if (this.tossOrder[this.tossPos] !== i) throw new Error('Сейчас не ваш ход');

    const ids = Array.isArray(rawIds) ? rawIds : [];
    if (!ids.length) throw new Error('Не выбрана карта');
    if (new Set(ids).size !== ids.length) throw new Error('Карта выбрана дважды');

    const hand = this.hands[i];
    const cards = [];
    for (const cardId of ids) {
      const card = hand.find((item) => item.id === cardId);
      if (!card) throw new Error('Этой карты нет в руке');
      cards.push(card);
    }

    const ranks = this._tableRanks();
    let tableLen = this.table.length;
    for (const card of cards) {
      if (tableLen === 0) {
        if (i !== this.attacker) throw new Error('Кон начинает первый атакующий');
      } else {
        if (!ranks.has(card.r)) {
          throw new Error('Подкидывать можно только карты тех же достоинств');
        }
        if (tableLen >= this.maxTable) {
          throw new Error('Больше карт в этом кону подкинуть нельзя');
        }
      }
      ranks.add(card.r);
      tableLen += 1;
    }

    for (const card of cards) {
      const idx = this._handIndex(i, card.id);
      this.hands[i].splice(idx, 1);
      this.table.push({ a: card, d: null });
      this._log(`${this._name(i)}: ${cardLabel(card)}`);
    }
    this.moves += cards.length;
    this.passes = 0;
    if (this.phase === 'attack') this.phase = 'defend';
    return true;
  }

  _beat(i, cardId, index) {
    if (i !== this.defender) throw new Error('Отбиваться должен защищающийся');
    if (this.phase !== 'defend') throw new Error('Сейчас нечего отбивать');
    const row = this.table[index];
    if (!row) throw new Error('Такой карты на столе нет');
    if (row.d) throw new Error('Эта карта уже отбита');
    const handIdx = this._handIndex(i, cardId);
    if (handIdx < 0) throw new Error('Этой карты нет в руке');
    const card = this.hands[i][handIdx];
    if (!beats(row.a, card, this.trump)) throw new Error('Эта карта не бьёт');

    this.hands[i].splice(handIdx, 1);
    row.d = card;
    this.moves += 1;
    this._log(`${this._name(i)} отбивается ${cardLabel(card)}`);
    if (this._allBeaten()) {
      this.phase = 'attack';
      this.passes = 0;
      if (this.tossOrder.length > 1) {
        this.tossPos = (this.tossPos + 1) % this.tossOrder.length;
        if (this.tossOrder[this.tossPos] === this.attacker) this.passes = 0;
      }
    }
    return true;
  }

  _take(i) {
    if (i !== this.defender) throw new Error('Взять карты может только защищающийся');
    if (this.phase !== 'defend') throw new Error('Сейчас нечего брать');
    this.moves += 1;
    this._log(`${this._name(i)} берёт карты — можно подкидывать`, 'bad');
    this.phase = 'take';
    this._resetToss();
    this.passes = 0;
    return true;
  }

  _pass(i) {
    if (this.phase === 'take') {
      if (this.tossOrder[this.tossPos] !== i) throw new Error('Сейчас не ваш ход');
      this.passes += 1;
      const total = this.tossOrder.length;
      if (this.passes >= total) {
        this._log(`${this._name(this.defender)} забирает карты`, 'bad');
        this._endBout(true);
        return true;
      }
      this.tossPos = (this.tossPos + 1) % total;
      return true;
    }
    if (this.phase !== 'attack') throw new Error('Сейчас не ваш ход');
    if (this.tossOrder[this.tossPos] !== i) throw new Error('Сейчас не ваш ход');
    if (!this._allBeaten()) throw new Error('Ещё есть неотбитые карты');
    if (this.table.length === 0) throw new Error('Сначала нужно начать кон');

    this.passes += 1;
    const len = this.tossOrder.length;
    if (this.passes >= len) {
      const cards = this.table.reduce((sum, row) => sum + (row.d ? 2 : 1), 0);
      this._log(`Бито: ${cards} карт в сброс`, 'good');
      this._endBout(false);
      return true;
    }
    this.tossPos = (this.tossPos + 1) % len;
    return true;
  }


  _transfer(i, cardId) {
    if (this.mode !== 'transfer') throw new Error('Перевод не включён');
    if (i !== this.defender) throw new Error('Переводить может только защищающийся');
    if (this.phase !== 'defend') throw new Error('Сейчас нельзя переводить');
    if (!this.table.length) throw new Error('Нечего переводить');
    if (this.table.some((row) => row.d)) throw new Error('Переводить можно, пока ничего не отбито');

    const handIdx = this._handIndex(i, cardId);
    if (handIdx < 0) throw new Error('Этой карты нет в руке');
    const card = this.hands[i][handIdx];
    const attackRanks = new Set(this.table.map((row) => row.a.r));
    if (!attackRanks.has(card.r)) throw new Error('Переводить можно картой того же достоинства');

    const next = this._nextActive(this.defender);
    if (next === null || next === this.attacker) throw new Error('Переводить не на кого');

    this.hands[i].splice(handIdx, 1);
    this.table.push({ a: card, d: null });
    this.moves += 1;
    this._log(`${this._name(i)} переводит ${cardLabel(card)} на ${this._name(next)}`, 'good');
    this.defender = next;
    this.phase = 'defend';
    this._resetToss();
    this.maxTable = Math.min(6, Math.max(1, this.hands[next].length));
    return true;
  }

  _refill(playerIdx) {
    while (this.hands[playerIdx].length < 6 && this.deck.length > 0) {
      this.hands[playerIdx].push(this.deck.pop());
    }
  }

  _endBout(taken) {
    const oldAttacker = this.attacker;
    const oldDefender = this.defender;

    if (taken) {
      const takenCards = [];
      for (const row of this.table) {
        takenCards.push(row.a);
        if (row.d) takenCards.push(row.d);
      }
      this.hands[oldDefender].push(...takenCards);
    } else {
      this.discard += this.table.length * 2;
    }
    this.table = [];

    for (let k = 0; k < this.n; k += 1) {
      const idx = (oldAttacker + k) % this.n;
      if (this.active[idx]) this._refill(idx);
    }

    if (this.deck.length === 0) {
      for (let k = 0; k < this.n; k += 1) {
        const idx = (oldAttacker + k) % this.n;
        if (!this.active[idx]) continue;
        if (this.hands[idx].length === 0) {
          this.active[idx] = false;
          this.finished.push(idx);
          this._log(`${this._name(idx)} выходит из игры`, 'good');
        }
      }
    }

    this._checkOver();
    if (this.over) return;

    const nextAttacker = taken
      ? this._nextActive(oldDefender)
      : (this.active[oldDefender] ? oldDefender : this._nextActive(oldDefender));
    if (nextAttacker === null) return;
    this.attacker = nextAttacker;
    const nextDefender = this._nextActive(this.attacker);
    if (nextDefender === null || nextDefender === this.attacker) return;
    this.defender = nextDefender;
    this.phase = 'attack';
    this._resetToss();
    this.maxTable = Math.min(6, Math.max(1, this.hands[this.defender].length));
  }

  _checkOver() {
    if (this.over) return;
    const activeCount = this._activeCount();
    if (activeCount > 1) return;

    this.over = true;
    this.draw = activeCount === 0;
    if (this.draw) {
      this._log('Ничья — все вышли из игры', 'system');
      return;
    }
    this.durak = this.active.findIndex(Boolean);
    this.winner = this.finished.length ? this.finished[this.finished.length - 1] : null;
    if (this.winner === null || this.winner === this.durak) {
      this.winner = this.players.findIndex((_, idx) => idx !== this.durak);
    }
    this._log(`${this._name(this.durak)} — дурак!`, 'good');
  }

  canFor(i) {
    const can = { play: [], beat: [], transfer: [], take: false, pass: false, done: false };
    if (this.over || !this.active[i]) return can;

    if ((this.phase === 'attack' || this.phase === 'take') && this.tossOrder[this.tossPos] === i) {
      const ranks = this._tableRanks();
      for (const card of this.hands[i]) {
        if (this.table.length === 0) {
          if (i === this.attacker) can.play.push(card.id);
        } else if (this.table.length < this.maxTable && ranks.has(card.r)) {
          can.play.push(card.id);
        }
      }
      can.pass = this.phase === 'take'
        ? true
        : (this._allBeaten() && this.table.length > 0);
    }

    if (this.phase === 'defend' && i === this.defender) {
      can.take = true;
      if (this.mode === 'transfer' && this.table.length && this.table.length < 6 && !this.table.some((row) => row.d)) {
        const next = this._nextActive(this.defender);
        if (next !== null && next !== this.attacker) {
          const attackRanks = new Set(this.table.map((row) => row.a.r));
          for (const card of this.hands[i]) {
            if (attackRanks.has(card.r)) can.transfer.push(card.id);
          }
        }
      }
      for (let index = 0; index < this.table.length; index += 1) {
        const row = this.table[index];
        if (row.d) continue;
        for (const card of this.hands[i]) {
          if (beats(row.a, card, this.trump)) {
            can.beat.push({ cardId: card.id, index });
          }
        }
      }
    }
    return can;
  }

  getStateFor(i) {
    const opponents = [];
    for (let j = 0; j < this.n; j += 1) {
      if (j === i) continue;
      opponents.push({
        idx: j,
        name: this.players[j].name,
        cards: this.hands[j].length,
        active: this.active[j],
        finished: this.finished.includes(j),
        attacker: j === this.attacker,
        defender: j === this.defender,
        bot: Boolean(this.players[j].bot),
      });
    }
    return {
      hand: this.hands[i].map((card) => ({ ...card })),
      opponents,
      oppCards: opponents.length ? opponents[0].cards : 0,
      opp: opponents.length ? { id: this.players[opponents[0].idx] ? this.players[opponents[0].idx].id : '', name: opponents[0].name } : null,
      table: this.table.map((row) => ({
        a: { ...row.a },
        d: row.d ? { ...row.d } : null,
      })),
      deck: this.deck.length,
      trump: this.trump,
      trumpCard: this.deck.length > 0 ? { ...this.trumpCard } : null,
      phase: this.phase,
      mode: this.mode,
      turn: this.turnIndex,
      attacker: this.attacker,
      defender: this.defender,
      maxTable: this.maxTable,
      discard: this.discard,
      over: this.over,
      winner: this.winner,
      durak: this.durak,
      draw: this.draw,
      can: this.canFor(i),
      log: this.log.slice(-18),
      players: this.players.map((p) => p.name),
      active: this.active.slice(),
      finished: this.finished.slice(),
      moves: this.moves,
    };
  }
}

module.exports = {
  DurakGame,
  beats,
  makeDeck,
  shuffle,
  cardLabel,
  SUITS,
  RANKS,
  SUIT_SYMBOL,
  RANK_LABEL,
};
