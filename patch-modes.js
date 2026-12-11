'use strict';
const fs = require('fs');
const p = 'durak-server.js';
let c = fs.readFileSync(p, 'utf8');

function rep(from, to) {
  if (!c.includes(from)) throw new Error('not found: ' + from.slice(0, 70));
  c = c.replace(from, to);
}

rep('function createRoom(mode, meta, uids, start, size) {', 'function createRoom(mode, meta, uids, start, size, gameMode) {');
rep('    size: Number(size) || meta.length,', "    size: Number(size) || meta.length,\n    gameMode: gameMode === 'transfer' ? 'transfer' : 'classic',");

rep('  room.game = new DurakGame(\n    room.meta.map((m) => ({ id: m.uid, name: m.name })),\n    Math.random,\n  );',
  '  room.game = new DurakGame(\n    room.meta.map((m) => ({ id: m.uid, name: m.name })),\n    Math.random,\n    { mode: room.gameMode },\n  );');

rep('function joinQueue(uid, rawSize) {\n  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;',
  "function joinQueue(uid, rawSize, rawMode) {\n  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;\n  const gameMode = rawMode === 'transfer' ? 'transfer' : 'classic';");
rep('  queue.push({ uid, size, since: Date.now() });', '  queue.push({ uid, size, gameMode, since: Date.now() });');

rep("    for (const size of [2, 3, 4, 5, 6]) {\n      const group = queue.filter((entry) => entry.size === size);",
  "    for (const size of [2, 3, 4, 5, 6]) {\n      for (const gameMode of ['classic', 'transfer']) {\n      const group = queue.filter((entry) => entry.size === size && entry.gameMode === gameMode);");
rep('      const room = createRoom(\'pvp\', meta, picked.map((entry) => entry.uid), true, size);',
  "      const room = createRoom('pvp', meta, picked.map((entry) => entry.uid), true, size, gameMode);");
rep('      matchedAny = true;\n      break;\n    }\n  }\n}',
  '      matchedAny = true;\n      break;\n      }\n      if (matchedAny) break;\n    }\n  }\n}');

rep('function createFriendRoom(uid, rawSize) {\n  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;',
  "function createFriendRoom(uid, rawSize, rawMode) {\n  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;\n  const gameMode = rawMode === 'transfer' ? 'transfer' : 'classic';");
rep('    [uid],\n    false,\n    size,\n  );', '    [uid],\n    false,\n    size,\n    gameMode,\n  );');
rep("send(uid, { t: 'room_created', code: room.code, size });", "send(uid, { t: 'room_created', code: room.code, size, gameMode });");

rep('function startBotGame(uid, rawSize) {\n  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;',
  "function startBotGame(uid, rawSize, rawMode) {\n  const size = [2, 3, 4, 5, 6].includes(Number(rawSize)) ? Number(rawSize) : 2;\n  const gameMode = rawMode === 'transfer' ? 'transfer' : 'classic';");
rep("  const room = createRoom('bot', meta, uids, false, size);", "  const room = createRoom('bot', meta, uids, false, size, gameMode);");

rep('joinQueue(uid, msg.size);', 'joinQueue(uid, msg.size, msg.gameMode);');
rep('createFriendRoom(uid, msg.size);', 'createFriendRoom(uid, msg.size, msg.gameMode);');
rep('startBotGame(uid, msg.size);', 'startBotGame(uid, msg.size, msg.gameMode);');

rep('    mode: room.mode,', "    mode: room.mode,\n    gameMode: room.gameMode || 'classic',");

fs.writeFileSync(p, c, 'utf8');
console.log('server modes patched');
