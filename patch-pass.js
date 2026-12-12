const fs = require('fs');
let t = fs.readFileSync('durak-server.js', 'utf8');

t = t.replace(
  'function createFriendRoom(uid, rawSize, rawMode) {',
  'function createFriendRoom(uid, rawSize, rawMode, rawPass) {',
);

t = t.replace(
  "  send(uid, { t: 'room_created', code: room.code, size, gameMode });",
  "  const password = String(rawPass || '').replace(/[^0-9]/g, '').slice(0, 4);\n  if (password) room.password = password;\n  send(uid, { t: 'room_created', code: room.code, size, gameMode, password: room.password || '' });",
);

t = t.replace('function joinRoom(uid, rawCode) {', 'function joinRoom(uid, rawCode, rawPass) {');

t = t.replace(
  "  const session = sessions.get(uid);\n  if (!session) return;\n  removeFromQueue(uid);\n\n  const existingIdx",
  "  const session = sessions.get(uid);\n  if (!session) return;\n  if (room.password && String(rawPass || '') !== room.password) {\n    toast(uid, 'Неверный пароль комнаты', 'bad');\n    return;\n  }\n  removeFromQueue(uid);\n\n  const existingIdx",
);

t = t.replace('createFriendRoom(uid, msg.size, msg.gameMode);', 'createFriendRoom(uid, msg.size, msg.gameMode, msg.password);');
t = t.replace('joinRoom(uid, msg.code);', 'joinRoom(uid, msg.code, msg.password);');

fs.writeFileSync('durak-server.js', t);
console.log('password:', t.includes('room.password'), 'args:', t.includes('msg.password'));
