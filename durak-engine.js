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
  constructor(players, rng = Math.random) {
    if (!Array.isArray(players) || players.length !== 2) {
      throw new Error('Нужно ровно два игрока');
    }
    this.players = players.map((p, i) => ({
      id: String(p.id),
      name: p.name || `Игрок ${i + 1}`,
    }));
    this.rng = rng;
    this.deck = shuffle(makeDeck(), rng);
    this.trumpCard = this.deck[0];
    this.trump = this.trumpCard.s;
    this.hands = [[], []];
    for (let round = 0; round < 6; round += 1) {
      this.hands[0].push(this.deck.pop());
      this.hands[1].push(this.deck.pop());
    }
    this.table = [];
    this.phase = 'attack';
    this.attacker = this._firstAttacker();
    this.defender = 1 - this.attacker;
    this.maxTable = Math.min(6, Math.max(1, this.hands[this.defender].length));
    this.discard = 0;
    this.log = [];
    this.logSeq = 0;
    this.over = false;
    this.winner = null;
    this.draw = false;
    this.startedAt = Date.now();
    this.moves = 0;

    this._log(`${this._name(this.attacker)} ходит первым — козырь ${SUIT_SYMBOL[this.trump]}`, 'system');
  }

  _name(i) {
    return this.players[i].name;
  }

  _firstAttacker() {
    const lowestTrump = (hand) => {
      let best = null;
      for (const card of hand) {
        if (card.s === this.trump && (!best || card.r < best.r)) best = card;
      }
      return best;
    };
    const a = lowestTrump(this.hands[0]);
    const b = lowestTrump(this.hands[1]);
    if (a && b) return a.r <= b.r ? 0 : 1;
    if (a) return 0;
    if (b) return 1;
    return Math.floor(this.rng() * 2);
  }

  _log(text, kind = 'info') {
    this.logSeq += 1;
    this.log.push({ id: this.logSeq, text, kind });
    if (this.log.length > 40) this.log.shift();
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
    return this.attacker;
  }

  act(playerIdx, action) {
    if (this.over) throw new Error('Игра уже завершена');
    if (!action || typeof action.type !== 'string') throw new Error('Некорректное действие');

    switch (action.type) {
      case 'play':
        return this._attack(playerIdx, action.cardId);
      case 'beat':
        return this._beat(playerIdx, action.cardId, action.index);
      case 'take':
        return this._take(playerIdx);
      case 'pass':
        return this._pass(playerIdx);
      case 'done':
        return this._done(playerIdx);
      default:
        throw new Error('Неизвестное действие');
    }
  }

  _attack(i, cardId) {
    if (i !== this.attacker) throw new Error('Сейчас ходит соперник');
    if (this.phase !== 'attack' && this.phase !== 'take') throw new Error('Сейчас нельзя подкидывать');
    const handIdx = this._handIndex(i, cardId);
    if (handIdx < 0) throw new Error('Этой карты нет в руке');
    const card = this.hands[i][handIdx];

    if (this.table.length > 0) {
      if (!this._tableRanks().has(card.r)) {
        throw new Error('Подкидывать можно только карты тех же достоинств');
      }
      if (this.table.length >= this.maxTable) {
        throw new Error('Больше карт в этом кону подкинуть нельзя');
      }
    }

    this.hands[i].splice(handIdx, 1);
    this.table.push({ a: card, d: null });
    this.moves += 1;
    this._log(`${this._name(i)}: ${cardLabel(card)}`);
    if (this.phase === 'take') {
      this.phase = 'take';
    } else {
      this.phase = 'defend';
    }
    this._checkOver();
    return true;
  }

  _beat(i, cardId, index) {
    if (i !== this.defender) throw new Error('Отбиваться должен соперник');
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
    if (this._allBeaten()) this.phase = 'attack';
    this._checkOver();
    return true;
  }

  _take(i) {
    if (i !== this.defender) throw new Error('Взять карты может только защищающийся');
    if (this.phase !== 'defend') throw new Error('Сейчас нечего брать');
    this.phase = 'take';
    this.moves += 1;
    this._log(`${this._name(i)} берёт карты`, 'bad');
    return true;
  }

  _done(i) {
    if (i !== this.attacker || this.phase !== 'take') throw new Error('Сейчас не ваш ход');
    const taken = [];
    for (const row of this.table) {
      taken.push(row.a);
      if (row.d) taken.push(row.d);
    }
    this.hands[this.defender].push(...taken);
    this.table = [];
    this.moves += 1;
    this._log(`${this._name(this.defender)} забирает ${taken.length} карт`, 'bad');
    this._finishBout(true);
    return true;
  }

  _pass(i) {
    if (i !== this.attacker || this.phase !== 'attack') throw new Error('Сейчас не ваш ход');
    if (!this._allBeaten()) throw new Error('Ещё есть неотбитые карты');
    const cards = this.table.length * 2;
    this.discard += cards;
    this.table = [];
    this.moves += 1;
    this._log('Бито', 'good');
    this._finishBout(false);
    return true;
  }

  _refill(i) {
    while (this.hands[i].length < 6 && this.deck.length > 0) {
      this.hands[i].push(this.deck.pop());
    }
  }

  _finishBout(taken) {
    const oldAttacker = this.attacker;
    const oldDefender = this.defender;
    this._refill(oldAttacker);
    this._refill(oldDefender);
    if (!taken) {
      this.attacker = oldDefender;
      this.defender = oldAttacker;
    }
    this._checkOver();
    if (this.over) return;
    this.phase = 'attack';
    this.maxTable = Math.min(6, Math.max(1, this.hands[this.defender].length));
  }

  _checkOver() {
    if (this.over || this.deck.length > 0) return;
    const attackerEmpty = this.hands[this.attacker].length === 0;
    const defenderEmpty = this.hands[this.defender].length === 0;
    const allBeaten = this._allBeaten();

    if (attackerEmpty && defenderEmpty) {
      this.over = true;
      this.draw = true;
      this._log('Ничья — оба вышли из игры', 'system');
      return;
    }
    if (attackerEmpty) {
      this.over = true;
      this.winner = this.attacker;
      this._log(`${this._name(this.attacker)} выходит из игры. ${this._name(this.defender)} — дурак!`, 'good');
      return;
    }
    if (defenderEmpty && allBeaten) {
      this.over = true;
      this.winner = this.defender;
      this._log(`${this._name(this.defender)} отбился и вышел. ${this._name(this.attacker)} — дурак!`, 'good');
    }
  }

  canFor(i) {
    const can = { play: [], beat: [], take: false, pass: false, done: false };
    if (this.over) return can;
    if (i === this.attacker && (this.phase === 'attack' || this.phase === 'take')) {
      const ranks = this._tableRanks();
      for (const card of this.hands[i]) {
        if (this.table.length === 0) {
          can.play.push(card.id);
        } else if (this.table.length < this.maxTable && ranks.has(card.r)) {
          can.play.push(card.id);
        }
      }
      can.pass = this.phase === 'attack' && this._allBeaten();
      can.done = this.phase === 'take';
    }
    if (i === this.defender && this.phase === 'defend') {
      can.take = true;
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
    const oppIdx = 1 - i;
    return {
      hand: this.hands[i].map((card) => ({ ...card })),
      oppCards: this.hands[oppIdx].length,
      opp: this.players[oppIdx],
      table: this.table.map((row) => ({
        a: { ...row.a },
        d: row.d ? { ...row.d } : null,
      })),
      deck: this.deck.length,
      trump: this.trump,
      trumpCard: this.deck.length > 0 ? { ...this.trumpCard } : null,
      phase: this.phase,
      turn: this.turnIndex,
      attacker: this.attacker,
      defender: this.defender,
      maxTable: this.maxTable,
      discard: this.discard,
      over: this.over,
      winner: this.winner,
      draw: this.draw,
      can: this.canFor(i),
      log: this.log.slice(-14),
      players: this.players.map((p) => p.name),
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
