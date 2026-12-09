'use strict';

const crypto = require('crypto');

function splitInitData(initData) {
  const entries = [];
  const seen = new Set();
  const source = String(initData || '').replace(/^[?#]/, '');
  for (const part of source.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = eq < 0 ? part : part.slice(0, eq);
    const raw = eq < 0 ? '' : part.slice(eq + 1);
    let value;
    try {
      value = decodeURIComponent(raw);
    } catch (err) {
      value = raw;
    }
    if (seen.has(key)) return { ok: false, error: 'duplicate', entries: [] };
    seen.add(key);
    entries.push([key, value]);
  }
  return { ok: true, entries };
}

function parseUser(entries) {
  const map = new Map(entries);
  const raw = map.get('user');
  if (!raw) return null;
  try {
    const user = JSON.parse(raw);
    if (!user || user.id === undefined || user.id === null) return null;
    return user;
  } catch (err) {
    return null;
  }
}

function validateInitData(initData, botToken, maxAgeSec = 0) {
  if (!initData) return { ok: false, error: 'empty' };
  if (!botToken) return { ok: false, error: 'no_token' };

  const parsed = splitInitData(initData);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const entries = parsed.entries;

  const hashes = entries.filter(([key]) => key === 'hash');
  if (hashes.length !== 1) return { ok: false, error: 'hash' };
  const originalHash = String(hashes[0][1]).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(originalHash)) return { ok: false, error: 'hash_format' };

  const launchParams = entries
    .filter(([key]) => key !== 'hash')
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const signature = crypto.createHmac('sha256', secret).update(launchParams).digest('hex');

  const a = Buffer.from(signature, 'hex');
  const b = Buffer.from(originalHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'signature' };
  }

  const data = Object.fromEntries(entries);
  if (maxAgeSec > 0) {
    const authDate = Number(data.auth_date);
    if (!Number.isFinite(authDate)) return { ok: false, error: 'auth_date' };
    if (Date.now() / 1000 - authDate > maxAgeSec) return { ok: false, error: 'expired' };
  }

  const user = parseUser(entries);
  if (!user) return { ok: false, error: 'user' };

  return { ok: true, data, user };
}

function readInitDataUnsafe(initData) {
  const parsed = splitInitData(initData);
  if (!parsed.ok) return null;
  const data = Object.fromEntries(parsed.entries);
  const user = parseUser(parsed.entries);
  if (!user) return null;
  return { data, user };
}

module.exports = { validateInitData, splitInitData, readInitDataUnsafe };
