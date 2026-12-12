const fs = require('fs');

let s = fs.readFileSync('durak-store.js', 'utf8');
s = s.replace('    const cost = level * 150;', '    const cost = level * 50;');
s = s.replace(
  "    if (profile.coins < cost) throw new Error('Не хватает монет на прокачку');",
  "    if (profile.coins < cost) throw new Error('Не хватает монет: нужно ' + cost + ', у вас ' + profile.coins);",
);
fs.writeFileSync('durak-store.js', s);

let a = fs.readFileSync('public/durak-app.js', 'utf8');
a = a.replace('${(p.level || 1) * 150} монет', '${(p.level || 1) * 50} монет');
fs.writeFileSync('public/durak-app.js', a);

console.log('store:', s.includes('level * 50'), 'client:', a.includes('* 50} монет'));
