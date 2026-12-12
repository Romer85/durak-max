const fs = require('fs');

// ---- store ----
let s = fs.readFileSync('durak-store.js', 'utf8');
s = s.replace('  rating: 1000,\n', '  rating: 1000,\n  level: 1,\n');
s = s.replace(
  '  addCoins(profile, amount) {',
  "  upgradeLevel(profile) {\n    const level = profile.level || 1;\n    const cost = level * 150;\n    if (profile.coins < cost) throw new Error('Не хватает монет на прокачку');\n    profile.coins -= cost;\n    profile.level = level + 1;\n    this.save();\n    return { level: profile.level, cost };\n  }\n\n  addCoins(profile, amount) {",
);
s = s.replace(
  '        coins = 12 + Math.min(5, profile.streak) * 2;',
  '        coins = 12 + Math.min(5, profile.streak) * 2 + (profile.level || 1) * 2;',
);
fs.writeFileSync('durak-store.js', s);

// ---- server ----
let v = fs.readFileSync('durak-server.js', 'utf8');
v = v.replace(
  "        case 'profile': {",
  "        case 'profile_upgrade': {\n          const me = store.get(uid);\n          if (!me) break;\n          try {\n            const res = store.upgradeLevel(me);\n            toast(uid, 'Уровень ' + res.level + ': за победу теперь +' + res.level * 2 + ' монет', 'good');\n            sendRaw(conn, { t: 'profile', ...profilePayload(uid) });\n          } catch (err) {\n            toast(uid, err.message, 'bad');\n          }\n          break;\n        }\n        case 'profile': {",
);
fs.writeFileSync('durak-server.js', v);

// ---- client ----
let a = fs.readFileSync('public/durak-app.js', 'utf8');
a = a.replace(
  '      <div class="stat"><b>${p.bestStreak}</b><span>серия</span></div>\n    `;',
  '      <div class="stat"><b>${p.bestStreak}</b><span>серия</span></div>\n      <div class="stat"><b class="gold">${p.level || 1}</b><span>уровень</span></div>\n      <button class="btn btn--primary small" data-upgrade style="grid-column:1/-1;margin-top:8px">Прокачать уровень · ${(p.level || 1) * 150} монет</button>\n    `;',
);
a = a.replace(
  "    window.addEventListener('online', () => {",
  "    document.addEventListener('click', (event) => {\n      if (!event.target.closest('[data-upgrade]')) return;\n      playSound('click');\n      wsSend({ t: 'profile_upgrade' });\n    });\n\n    window.addEventListener('online', () => {",
);
fs.writeFileSync('public/durak-app.js', a);

console.log('store:', s.includes('upgradeLevel'), 'server:', v.includes('profile_upgrade'), 'client:', a.includes('data-upgrade'));
