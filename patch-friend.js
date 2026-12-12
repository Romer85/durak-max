const fs = require('fs');

let h = fs.readFileSync('public/index.html', 'utf8');
h = h.replace(
  '<p class="modal__text">Создайте комнату и отправьте ссылку или введите код друга.</p>',
  '<p class="modal__text">Создайте комнату и отправьте ссылку или введите код друга.</p>\n        <div class="code-input"><input id="roomPass" maxlength="4" placeholder="ПАРОЛЬ (необязательно)" inputmode="numeric" autocomplete="off" spellcheck="false"></div>',
);
fs.writeFileSync('public/index.html', h);

let a = fs.readFileSync('public/durak-app.js', 'utf8');
a = a.replace(
  "      wsSend({ t: 'create_room', size: S.tableSize, gameMode: S.gameMode });",
  "      wsSend({ t: 'create_room', size: S.tableSize, gameMode: S.gameMode, password: (document.getElementById('roomPass') || {}).value || '' });",
);
a = a.replace(
  "      wsSend({ t: 'join_room', code });",
  "      wsSend({ t: 'join_room', code, password: (document.getElementById('roomPass') || {}).value || '' });",
);
fs.writeFileSync('public/durak-app.js', a);

console.log('html:', h.includes('roomPass'), 'create:', a.includes('create_room\', size: S.tableSize, gameMode: S.gameMode, password'), 'join:', a.includes('join_room\', code, password'));
