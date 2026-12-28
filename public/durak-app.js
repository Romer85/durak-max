'use strict';

(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const RANK = { 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'В', 12: 'Д', 13: 'К', 14: 'Т' };
  const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const EMOTES = ['Бито!', 'Ну и карта…', 'Ха-ха!', 'Реванш?', 'Думай быстрее', 'Красиво', 'Хороший ход!', 'Повезло!', 'Беру!', 'Ещё по одной'];
  const DEFAULT_FEATURES = {
    quests: { enabled: true },
    season: { enabled: true, passEnabled: true, days: 14 },
    wheel: { enabled: true },
    duel: { enabled: true, bets: [0, 50, 100, 250, 500] },
    bot: { enabled: true, easy: true, normal: true, hard: true },
    referral: { enabled: true },
    tutorial: { enabled: true },
    hints: { enabled: true, delaySec: 7 },
    ads: { doubleReward: true },
    moderation: { nameFilter: true, reportsEnabled: true },
    tournaments: { autoEnabled: true, hourMsk: 19 },
  };
  const DIFF_LABEL = { easy: 'лёгкий', normal: 'обычный', hard: 'сложный' };
  const TUTORIAL_STEPS = [
    { icon: '♠', title: 'Ваш ход — атака', text: 'Выберите карту в руке и нажмите «Ходить». Можно выбрать сразу несколько карт одного достоинства — подкинуть их одним ходом.' },
    { icon: '🛡', title: 'Защита', text: 'Если ходят на вас — отбейтесь картой (та же масть старше или козырь) или нажмите «Взять».' },
    { icon: '➕', title: 'Подкидывание', text: 'После отбоя можно подкинуть карты тех же достоинств, что на столе. Если соперник сказал «Беру», вы тоже можете подкинуть карты, а затем нажать «Хватит».' },
    { icon: '🏆', title: 'Плюшки', text: 'Выполняйте ежедневные задания, крутите колесо фортуны, поднимайтесь в лигах сезона и открывайте награды сезонного пропуска!' },
  ];

  const S = {
    ws: null,
    connected: false,
    authed: false,
    reconnect: 0,
    reconnectTimer: null,
    replaced: false,
    profile: null,
    config: { botLink: '', demo: true },
    achievements: [],
    backs: [],
    tables: [],
    titles: [],
    quests: null,
    pass: null,
    season: null,
    referrals: [],
    features: DEFAULT_FEATURES,
    online: 0,
    screen: 'home',
    room: null,
    queue: null,
    tableSize: 2,
    gameMode: 'classic',
    duelBet: 0,
    social: { clans: [], myClan: null, general: [], tournaments: [], chat: null, chatId: null, tab: 'clans' },
    board: null,
    boards: {},
    boardPeriod: 'all',
    seenTable: new Set(),
    lastMoves: -1,
    targetIndex: null,
    selected: [],
    resultKey: null,
    sound: true,
    httpToken: '',
    maxCtx: null,
    startParam: '',
    tutorialStep: 0,
    tutorialShown: false,
    wheelSpinning: false,
    hintTimer: null,
    adBusy: false,
  };

  const el = {
    app: $('#app'),
    splash: $('#splash'),
    splashHint: $('#splashHint'),
    btnRetry: $('#btnRetry'),
    screens: $('#screens'),
    topbar: $('#topbar'),
    coinsValue: $('#coinsValue'),
    topAvatar: $('#topAvatar'),
    homeAvatar: $('#homeAvatar'),
    homeName: $('#homeName'),
    homeRank: $('#homeRank'),
    homeStreak: $('#homeStreak'),
    streakBadge: $('#streakBadge'),
    dailyCard: $('#dailyCard'),
    dailyHint: $('#dailyHint'),
    dailyCta: $('#dailyCta'),
    onlineCount: $('#onlineCount'),
    miniBoard: $('#miniBoard'),
    oppAvatar: $('#oppAvatar'),
    oppName: $('#oppName'),
    oppMeta: $('#oppMeta'),
    oppChip: $('#oppChip'),
    game: document.querySelector('.game'),
    oppHand: $('#oppHand'),
    oppRow: $('#oppRow'),
    tableSize: $('#tableSize'),
    trumpValue: $('#trumpValue'),
    deck: $('#deck'),
    deckCount: $('#deckCount'),
    deckTrumpCard: $('#deckTrumpCard'),
    discard: $('#discard'),
    table: $('#table'),
    hand: $('#hand'),
    actions: $('#actions'),
    turnNote: $('#turnNote'),
    queueModal: $('#queueModal'),
    queueTitle: $('#queueTitle'),
    queueSub: $('#queueSub'),
    btnQueueBot: $('#btnQueueBot'),
    waitModal: $('#waitModal'),
    roomCode: $('#roomCode'),
    waitPlayers: $('#waitPlayers'),
    waitHint: $('#waitHint'),
    resultModal: $('#resultModal'),
    resultBadge: $('#resultBadge'),
    resultTitle: $('#resultTitle'),
    resultSub: $('#resultSub'),
    resultStats: $('#resultStats'),
    leaveModal: $('#leaveModal'),
    leaveText: $('#leaveText'),
    shopModal: $('#shopModal'),
    shopBody: $('#shopBody'),
    friendModal: $('#friendModal'),
    boardList: $('#boardList'),
    playersList: $('#playersList'),
    playersHint: $('#playersHint'),
    boardTabs: $('#boardTabs'),
    profAvatar: $('#profAvatar'),
    profName: $('#profName'),
    profSub: $('#profSub'),
    profStats: $('#profStats'),
    achGrid: $('#achGrid'),
    achCount: $('#achCount'),
    backsGrid: $('#backsGrid'),
    tablesGrid: $('#tablesGrid'),
    titlesGrid: $('#titlesGrid'),
    homeLeague: $('#homeLeague'),
    profLeague: $('#profLeague'),
    questsBox: $('#questsBox'),
    passBox: $('#passBox'),
    passStatus: $('#passStatus'),
    profExtra: $('#profExtra'),
    profHistory: $('#profHistory'),
    friendsList: $('#friendsList'),
    refActiveCount: $('#refActiveCount'),
    duelBets: $('#duelBets'),
    botDiffButtons: $('#botDiffButtons'),
    tutorialBody: $('#tutorialBody'),
    tutorialDots: $('#tutorialDots'),
    tutorialModal: $('#tutorialModal'),
    wheelModal: $('#wheelModal'),
    wheelDial: $('#wheelDial'),
    wheelResult: $('#wheelResult'),
    btnWheelSpin: $('#btnWheelSpin'),
    btnDoubleReward: $('#btnDoubleReward'),
    btnLike: $('#btnLike'),
    btnReport: $('#btnReport'),
    btnWheel: $('#btnWheel'),
    btnHowTo: $('#btnHowTo'),
    coinsLabel: $('#coinsLabel'),
    btnSound: $('#btnSound'),
    demoNote: $('#demoNote'),
    inviteLink: $('#inviteLink'),
    friendsCount: $('#friendsCount'),
    toasts: $('#toasts'),
    emoteSheet: $('#emoteSheet'),
    emoteGrid: $('#emoteGrid'),
    confetti: $('#confetti'),
  };

  /* ---------------- utils ---------------- */

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function plural(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
  }

  function hashString(str) {
    let hash = 0;
    for (let i = 0; i < String(str).length; i += 1) {
      hash = (hash * 31 + String(str).charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
  }

  function todayUtc() {
    return new Date().toISOString().slice(0, 10);
  }

  function setAvatar(node, user, fallbackName) {
    if (!node) return;
    const name = String((user && user.name) || fallbackName || '?').trim() || '?';
    const hue = hashString((user && user.uid) || name) % 300;
    node.style.setProperty('--hue', hue);
    node.innerHTML = '';
    const initial = document.createElement('span');
    initial.className = 'avatar__initial';
    initial.textContent = name.charAt(0).toUpperCase();
    node.appendChild(initial);
    const src = user && user.avatar;
    if (src) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove());
      node.appendChild(img);
    }
  }

  function toast(text, kind = 'info') {
    const node = document.createElement('div');
    node.className = `toast toast--${kind}`;
    node.textContent = text;
    el.toasts.appendChild(node);
    setTimeout(() => {
      node.classList.add('is-out');
      setTimeout(() => node.remove(), 260);
    }, 3200);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
    } catch (err) {
      /* ignore */
    }
    area.remove();
  }

  /* ---------------- sound ---------------- */

  let audioCtx = null;

  function audio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      try {
        audioCtx = new Ctx();
      } catch (err) {
        return null;
      }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function tone(freq, duration, type, volume, delay = 0) {
    const ctx = audio();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }


  function rustle(duration = 0.18, volume = 0.05, delay = 0) {
    const ctx = audio();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      const t = i / frames;
      const env = Math.sin(Math.PI * Math.min(1, t * 1.6)) * Math.pow(1 - t, 1.6);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2600, start);
    filter.Q.setValueAtTime(0.8, start);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, start);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + duration + 0.02);
  }

  function playSound(name) {
    if (!S.sound) return;
    switch (name) {
      case 'card':
        rustle(0.22, 0.06);
        rustle(0.12, 0.03, 0.07);
        tone(190, 0.05, 'triangle', 0.03);
        break;
      case 'beat':
        rustle(0.14, 0.045);
        tone(300, 0.06, 'square', 0.03);
        tone(440, 0.05, 'triangle', 0.025, 0.03);
        break;
      case 'click':
        tone(520, 0.04, 'sine', 0.03);
        break;
      case 'coin':
        tone(880, 0.08, 'sine', 0.04);
        tone(1320, 0.1, 'sine', 0.03, 0.06);
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((freq, i) => tone(freq, 0.22, 'sine', 0.05, i * 0.1));
        break;
      case 'lose':
        [392, 330, 262].forEach((freq, i) => tone(freq, 0.26, 'sine', 0.045, i * 0.12));
        break;
      default:
        break;
    }
  }

  /* ---------------- confetti ---------------- */

  const confetti = { ctx: null, particles: [], raf: null, dpr: 1 };

  function initConfetti() {
    confetti.ctx = el.confetti.getContext('2d');
    resizeConfetti();
    window.addEventListener('resize', resizeConfetti);
  }

  function resizeConfetti() {
    confetti.dpr = Math.min(2, window.devicePixelRatio || 1);
    el.confetti.width = Math.floor(window.innerWidth * confetti.dpr);
    el.confetti.height = Math.floor(window.innerHeight * confetti.dpr);
    el.confetti.style.width = `${window.innerWidth}px`;
    el.confetti.style.height = `${window.innerHeight}px`;
  }

  function burstConfetti(count = 120) {
    if (!confetti.ctx) return;
    const colors = ['#f5c451', '#8b5cf6', '#2dd4a7', '#ff8ea4', '#fff3cf'];
    for (let i = 0; i < count; i += 1) {
      confetti.particles.push({
        x: window.innerWidth / 2 + (Math.random() - 0.5) * 120,
        y: window.innerHeight * 0.35,
        vx: (Math.random() - 0.5) * 11,
        vy: -Math.random() * 9 - 2,
        size: 3 + Math.random() * 5,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.25,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0,
      });
    }
    if (!confetti.raf) confetti.raf = requestAnimationFrame(confettiTick);
  }

  function confettiTick() {
    const ctx = confetti.ctx;
    const w = el.confetti.width;
    const h = el.confetti.height;
    ctx.clearRect(0, 0, w, h);
    const dpr = confetti.dpr;
    confetti.particles = confetti.particles.filter((p) => p.life < 220 && p.y < window.innerHeight + 40);
    for (const p of confetti.particles) {
      p.life += 1;
      p.vy += 0.24;
      p.vx *= 0.995;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x * dpr, p.y * dpr);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, 1 - p.life / 220);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size * dpr / 2, -p.size * dpr / 2, p.size * dpr, p.size * dpr * 0.6);
      ctx.restore();
    }
    if (confetti.particles.length) {
      confetti.raf = requestAnimationFrame(confettiTick);
    } else {
      ctx.clearRect(0, 0, w, h);
      confetti.raf = null;
    }
  }

  /* ---------------- MAX ---------------- */

  async function detectMax() {
    const started = Date.now();
    while (!window.WebApp && Date.now() - started < 2000) {
      await sleep(60);
    }
    const wa = window.WebApp;
    if (wa && wa.initData) {
      S.maxCtx = {
        initData: wa.initData,
        unsafe: wa.initDataUnsafe || null,
        platform: wa.platform || '',
      };
    }
    const query = new URLSearchParams(window.location.search);
    const fromUnsafe = S.maxCtx && S.maxCtx.unsafe ? S.maxCtx.unsafe.start_param : '';
    S.startParam = fromUnsafe || query.get('startapp') || query.get('start') || '';

    const unsafeUser = S.maxCtx && S.maxCtx.unsafe ? S.maxCtx.unsafe.user : null;
    if (unsafeUser && unsafeUser.id) {
      S.pendingUser = {
        id: unsafeUser.id,
        first_name: unsafeUser.first_name || '',
        last_name: unsafeUser.last_name || '',
        username: unsafeUser.username || '',
        photo_url: unsafeUser.photo_url || '',
      };
    }
    if (wa && wa.BackButton && S.maxCtx) {
      wa.BackButton.onClick(() => {
        if (S.screen === 'game') openLeave();
        else if (S.screen !== 'home') showScreen('home');
      });
    }
  }

  function devIdentity() {
    let slot = '';
    try {
      slot = (new URLSearchParams(window.location.search).get('as') || '').replace(/[^\w-]/g, '').slice(0, 8);
    } catch (err) {
      slot = '';
    }
    const key = slot ? `durak.dev.identity.${slot}` : 'durak.dev.identity';
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.id) return parsed;
      }
    } catch (err) {
      /* ignore */
    }
    const id = 800000 + Math.floor(Math.random() * 190000);
    const names = ['Гость', 'Картёжник', 'Тестер', 'Игрок', 'Шулер'];
    const user = {
      id,
      name: `${names[Math.floor(Math.random() * names.length)]} ${id % 1000}`,
      avatar: '',
    };
    try {
      localStorage.setItem(key, JSON.stringify(user));
    } catch (err) {
      /* ignore */
    }
    return user;
  }

  function buildLink(param) {
    const base = S.config.botLink || `${window.location.origin}${window.location.pathname}`;
    try {
      const url = new URL(base, window.location.href);
      url.searchParams.set('startapp', param);
      return url.toString();
    } catch (err) {
      return `${base}?startapp=${encodeURIComponent(param)}`;
    }
  }

  async function shareContent(text, link) {
    const wa = S.maxCtx ? window.WebApp : null;
    if (wa && typeof wa.shareMaxContent === 'function') {
      try {
        const result = await wa.shareMaxContent({ text, link });
        if (result && result.status === 'shared') return true;
        if (result && result.status === 'cancelled') return false;
      } catch (err) {
        /* fall through */
      }
    }
    if (wa && typeof wa.shareContent === 'function') {
      try {
        const result = await wa.shareContent({ text, link });
        if (result && result.status === 'shared') return true;
        if (result && result.status === 'cancelled') return false;
      } catch (err) {
        /* fall through */
      }
    }
    if (navigator.share) {
      try {
        await navigator.share({ text, url: link });
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
      }
    }
    await copyText(link);
    toast('Ссылка скопирована', 'good');
    return true;
  }

  function updateMaxUi() {
    if (!S.maxCtx) return;
    const wa = window.WebApp;
    if (!wa) return;
    if (wa.BackButton) {
      if (S.screen === 'home') wa.BackButton.hide();
      else wa.BackButton.show();
    }
    const inGame = S.screen === 'game' && S.room && S.room.status !== 'over';
    if (inGame && wa.enableClosingConfirmation) wa.enableClosingConfirmation();
    if (!inGame && wa.disableClosingConfirmation) wa.disableClosingConfirmation();
  }

  /* ---------------- ws ---------------- */

  function wsSend(payload) {
    if (!S.ws || S.ws.readyState !== WebSocket.OPEN) return false;
    S.ws.send(JSON.stringify(payload));
    return true;
  }

  function connect() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try {
      ws = new WebSocket(`${proto}//${window.location.host}`);
    } catch (err) {
      scheduleReconnect();
      return;
    }
    S.ws = ws;

    ws.addEventListener('open', () => {
      if (S.ws !== ws) {
        try {
          ws.close();
        } catch (err) {
          /* ignore */
        }
        return;
      }
      S.connected = true;
      S.reconnect = 0;
      sendAuth();
    });

    ws.addEventListener('message', (event) => {
      if (S.ws !== ws) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (err) {
        return;
      }
      handleMessage(msg);
    });

    ws.addEventListener('close', (ev) => {
      if (S.ws !== ws) return;
      S.connected = false;
      S.authed = false;
      if (ev.code === 4001) {
        S.replaced = true;
        toast('Игра открыта в другой вкладке или на другом устройстве', 'info');
        return;
      }
      if (!S.room) setSplash(true, 'Переподключаемся…');
      else toast('Связь с сервером потеряна, переподключаемся…', 'info');
      scheduleReconnect();
    });

    ws.addEventListener('error', (ev) => {
      if (S.ws !== ws) return;
      try {
        ws.close();
      } catch (err) {
        /* ignore */
      }
    });
  }

  function scheduleReconnect() {
    if (S.reconnectTimer) return;
    S.reconnect += 1;
    const delay = Math.min(8000, 600 * 1.7 ** Math.min(S.reconnect, 6));
    S.reconnectTimer = setTimeout(() => {
      S.reconnectTimer = null;
      if (!S.connected && !S.replaced) connect();
    }, delay);
  }

  function sendAuth() {
    const user = S.pendingUser || devIdentity();
    wsSend({
      t: 'auth',
      initData: S.maxCtx ? S.maxCtx.initData : '',
      user,
      startParam: S.startParam,
    });
  }

  function setSplash(visible, hint) {
    if (hint) el.splashHint.textContent = hint;
    el.splash.classList.toggle('is-hidden', !visible);
    el.btnRetry.hidden = true;
  }

  function handleMessage(msg) {
    switch (msg.t) {
      case 'auth_ok':
        onAuth(msg);
        break;
      case 'auth_error':
        el.splashHint.textContent = msg.message || 'Не удалось войти';
        el.btnRetry.hidden = false;
        el.splash.classList.remove('is-hidden');
        break;
      case 'profile':
        applyProfile(msg);
        break;
      case 'room':
        onRoom(msg.room);
        break;
      case 'queue':
        onQueue(msg);
        break;
      case 'social':
        S.social = {
          ...S.social,
          clans: msg.clans || [],
          myClan: msg.myClan || null,
          general: msg.general || [],
          tournaments: msg.tournaments || [],
          clanCost: msg.clanCost || 0,
          chatMinGames: msg.chatMinGames || 0,
          clanChatMinGames: msg.clanChatMinGames || 0,
        };
        if (S.screen === 'social') renderSocial();
        break;
      case 'tournaments':
        S.social.tournaments = msg.list || [];
        if (S.screen === 'social') renderSocial();
        break;
      case 'clan_chat':
        S.social.chat = msg.messages || [];
        S.social.chatId = msg.id;
        if (S.screen === 'social') renderSocial();
        break;
      case 'clan_msg':
        if (S.social.chatId === msg.id) {
          S.social.chat = (S.social.chat || []).concat(msg.msg).slice(-60);
          if (S.screen === 'social') renderSocial();
        }
        break;
      case 'chat_msg':
        S.social.general = (S.social.general || []).concat(msg.msg).slice(-60);
        if (S.screen === 'social') renderSocial();
        break;
      case 'room_created':
        if (msg.size) S.tableSize = Number(msg.size) || S.tableSize;
        if (msg.gameMode) S.gameMode = msg.gameMode;
        showWaitRoom(msg.code);
        break;
      case 'board':
        S.boards[msg.period] = msg;
        S.board = msg;
        renderBoard();
        renderMiniBoard();
        break;
      case 'players':
        renderPlayers(msg.list || []);
        break;
      case 'no_room':
        if (S.room) {
          S.room = null;
          S.resultKey = null;
          S.lastMoves = -1;
          el.resultModal.hidden = true;
          if (S.screen === 'game') showScreen('home');
        }
        break;
      case 'toast':
        toast(msg.text, msg.kind);
        if (msg.kind === 'good') playSound('coin');
        break;
      case 'online':
        S.online = msg.count;
        if (el.onlineCount) el.onlineCount.textContent = String(S.online);
        break;
      case 'emote':
        showEmoteBubble(msg.text);
        break;
      case 'wheel':
        onWheelResult(msg);
        break;
      case 'doubled':
        if (S.room && S.room.result) {
          S.room.result.coins[S.room.you] = msg.total;
          if (!Array.isArray(S.room.result.doubled)) S.room.result.doubled = [];
          S.room.result.doubled[S.room.you] = true;
        }
        if (el.btnDoubleReward) el.btnDoubleReward.hidden = true;
        if (coinsValueNode()) coinsValueNode().textContent = `+${msg.total}`;
        break;
      default:
        break;
    }
  }

  function coinsValueNode() {
    return document.getElementById('resultCoinsValue');
  }

  function mergeFeatures(incoming) {
    const out = JSON.parse(JSON.stringify(DEFAULT_FEATURES));
    if (!incoming) return out;
    for (const key of Object.keys(incoming)) {
      const val = incoming[key];
      if (val && typeof val === 'object' && !Array.isArray(val)) out[key] = { ...(out[key] || {}), ...val };
      else out[key] = val;
    }
    return out;
  }

  function applyPayload(msg) {
    if (msg.profile) S.profile = msg.profile;
    if (msg.achievements) S.achievements = msg.achievements;
    if (msg.backs) S.backs = msg.backs;
    if (msg.tables) S.tables = msg.tables;
    if (msg.titles) S.titles = msg.titles;
    if (msg.quests) S.quests = msg.quests;
    if (msg.pass) S.pass = msg.pass;
    if (msg.season) S.season = msg.season;
    if (msg.referrals) S.referrals = msg.referrals;
    if (msg.features) S.features = mergeFeatures(msg.features);
    if (typeof msg.online === 'number') S.online = msg.online;
  }

  function applyProfile(msg) {
    applyPayload(msg);
    if (msg.profile) {
      S.config = S.config || {};
      renderChrome();
      if (S.screen === 'home') renderHome();
      if (S.screen === 'profile') renderProfile();
      if (S.screen === 'invite') renderInvite();
      if (S.screen === 'game' && S.room && S.room.game) renderGame(S.room);
      renderDuelBets();
    }
  }

  function onAuth(msg) {
    S.authed = true;
    S.replaced = false;
    S.profile = null;
    applyPayload(msg);
    S.achievements = msg.achievements || S.achievements;
    S.backs = msg.backs || S.backs;
    S.config = { botLink: '', demo: true, ...(msg.config || {}) };
    if (msg.config && msg.config.features) S.features = mergeFeatures(msg.config.features);
    S.online = msg.online || 0;
    S.demo = Boolean(S.config.demo);
    S.httpToken = msg.httpToken || '';

    setSplash(false);
    renderChrome();
    renderHome();
    showScreen(S.room ? 'game' : 'home', { silent: true });
    requestBoard('all');
    wsSend({ t: 'players' });
    setTimeout(() => el.splash.classList.add('is-hidden'), 40);
    updateMaxUi();
    renderDuelBets();
    scheduleTutorial();
  }

  function scheduleTutorial() {
    if (!S.features.tutorial.enabled) return;
    if (!S.profile || S.profile.tutorialDone || S.tutorialShown) return;
    S.tutorialShown = true;
    setTimeout(() => {
      if (S.screen === 'home' && !S.room) openTutorial();
    }, 700);
  }

  /* ---------------- screens ---------------- */

  function showScreen(name, opts = {}) {
    if (!opts.silent) playSound('click');
    S.screen = name;
    $$('.screen').forEach((node) => {
      node.classList.toggle('is-active', node.dataset.screen === name);
      if (node.dataset.screen === name) node.scrollTop = 0;
    });
    $$('.tab').forEach((node) => node.classList.toggle('is-active', node.dataset.go === name));
    el.app.classList.toggle('is-playing', name === 'game');
    if (name === 'board') {
      requestBoard(S.boardPeriod);
      wsSend({ t: 'players' });
    }
    if (name === 'home') {
      renderHome();
      if (!S.boards.all) requestBoard('all');
    }
    if (name === 'profile') renderProfile();
    if (name === 'social') { wsSend({ t: 'social' }); renderSocial(); }
    if (name === 'invite') renderInvite();
    updateMaxUi();
  }

  function requestBoard(period) {
    const p = period || S.boardPeriod || 'all';
    wsSend({ t: 'board', period: p });
  }

  /* ---------------- chrome / home ---------------- */

  function renderChrome() {
    const profile = S.profile;
    if (!profile) return;
    el.coinsValue.textContent = String(profile.coins || 0);
    setAvatar(el.topAvatar, profile);
    setAvatar(el.homeAvatar, profile);
    setAvatar(el.profAvatar, profile);
    const gameEl = document.querySelector('.game');
    if (gameEl) gameEl.dataset.table = profile.table || 'green';
  }

  function leagueText(profile) {
    const league = profile && profile.league;
    if (!league || !S.features.season.enabled) return '';
    const season = S.season || {};
    const tail = season.daysLeft != null ? ` · до конца сезона ${season.daysLeft} ${plural(season.daysLeft, 'день', 'дня', 'дней')}` : '';
    return `${league.icon} ${league.name}${league.progress < 100 && league.next ? ` · до «${league.next.name}» ${league.progress}%` : ''}${tail}`;
  }

  function renderQuests() {
    if (!el.questsBox) return;
    const q = S.quests;
    if (!S.features.quests.enabled || !q) {
      el.questsBox.innerHTML = '';
      el.questsBox.hidden = true;
      return;
    }
    el.questsBox.hidden = false;
    const row = (item, scope) => {
      const pct = Math.min(100, Math.round((item.progress / item.target) * 100));
      let action = '';
      if (item.claimed) action = '<span class="quest-row__done">✓ Получено</span>';
      else if (item.done) action = `<button class="btn btn--primary small" data-quest-claim="${esc(item.id)}" data-quest-scope="${scope}">Забрать +${item.reward}</button>`;
      else action = `<span class="quest-row__reward">+${item.reward}</span>`;
      return `<div class="quest-row ${item.done ? 'is-done' : ''}">
        <span class="quest-row__icon">${esc(item.icon)}</span>
        <div class="quest-row__body">
          <b>${esc(item.title)}</b>
          <span>${esc(item.hint)} · ${item.progress}/${item.target}</span>
          <div class="quest-bar"><i style="width:${pct}%"></i></div>
        </div>
        ${action}
      </div>`;
    };
    const chest = q.chest || { ready: false, dayInWeek: 0, reward: 0 };
    const chestBtn = chest.ready
      ? `<button class="btn btn--primary small" data-chest-claim>Открыть сундук +${chest.reward}</button>`
      : `<span class="quest-row__reward">${chest.dayInWeek}/7 дней</span>`;
    el.questsBox.innerHTML = `
      <div class="quests-head"><b>Задания на сегодня</b><span>обновляются в 00:00</span></div>
      ${(q.daily || []).map((item) => row(item, 'daily')).join('')}
      <div class="quests-head"><b>Задания недели</b></div>
      ${(q.weekly || []).map((item) => row(item, 'weekly')).join('')}
      <div class="quest-row quest-row--chest">
        <span class="quest-row__icon">🎁</span>
        <div class="quest-row__body"><b>Сундук недели</b><span>Заходите 7 дней подряд · серия ${chest.streak}</span></div>
        ${chestBtn}
      </div>
    `;
  }

  function renderHome() {
    if (el.tableSize) el.tableSize.scrollLeft = 0;
    const p = S.profile;
    if (!p) return;
    el.homeName.textContent = p.name;
    el.homeRank.textContent = String(p.rating);
    el.homeStreak.textContent = String(p.streak);
    el.streakBadge.textContent = String(p.streak);
    el.streakBadge.style.opacity = p.streak > 0 ? '1' : '0.45';
    el.onlineCount.textContent = String(S.online || 0);
    el.coinsValue.textContent = String(p.coins || 0);

    const available = !p.daily || p.daily.last !== todayUtc();
    el.dailyCard.classList.toggle('is-done', !available);
    el.dailyCta.textContent = available ? 'Смотреть' : 'Готово';
    const nextStreak = available
      ? (p.daily && p.daily.last === yesterdayUtc() ? p.daily.streak + 1 : 1)
      : p.daily.streak;
    el.dailyHint.textContent = available
      ? `Реклама за бонус: +${20 + Math.min(7, Math.max(1, nextStreak)) * 5} монет`
      : `Серия ${p.daily.streak} ${plural(p.daily.streak, 'день', 'дня', 'дней')} · завтра снова`;

    if (el.homeLeague) {
      const title = p.title && S.titles ? S.titles.find((t) => t.id === p.title) : null;
      const titleText = title && title.title ? ` · 🏷 ${title.title}` : '';
      el.homeLeague.textContent = leagueText(p) + titleText;
    }
    renderQuests();
    if (el.btnWheel) {
      const spun = p.wheel && p.wheel.last === todayUtc();
      el.btnWheel.hidden = !S.features.wheel.enabled;
      el.btnWheel.textContent = spun ? '🎁 Колесо: на сегодня крутили' : '🎁 Колесо фортуны';
    }
    renderMiniBoard();
  }

  function yesterdayUtc() {
    return new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  }

  function renderMiniBoard() {
    if (!el.miniBoard) return;
    const list = S.boards.all && S.boards.all.top ? S.boards.all.top.slice(0, 3) : [];
    if (!list.length) {
      el.miniBoard.innerHTML = '<div class="board-empty">Рейтинг появится после первых матчей</div>';
      return;
    }
    el.miniBoard.innerHTML = list.map((row) => `
      <div class="mini-row">
        <span class="mini-row__rank ${row.rank === 1 ? 'top1' : ''}">${row.rank}</span>
        <span class="avatar avatar--sm" data-avatar="${esc(row.uid)}"></span>
        <span class="mini-row__name">${esc(row.name)}</span>
        <span class="mini-row__meta"><b>${row.rating}</b></span>
      </div>
    `).join('');
    list.forEach((row) => {
      const node = el.miniBoard.querySelector(`[data-avatar="${cssEscape(row.uid)}"]`);
      if (node) setAvatar(node, row);
    });
  }

  function cssEscape(value) {
    if (window.CSS && CSS.escape) return CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  }

  /* ---------------- board ---------------- */

  function renderBoard() {
    if (!el.boardList) return;
    const data = S.boards[S.boardPeriod] || S.board;
    if (!data) return;
    const list = data.top || [];
    if (!list.length) {
      el.boardList.innerHTML = '<div class="board-empty">Пока пусто. Сыграйте первый матч — и попадёте в таблицу.</div>';
      return;
    }
    el.boardList.innerHTML = list.map((row) => {
      const rankClass = row.rank === 1 ? 'board-rank--1' : row.rank === 2 ? 'board-rank--2' : row.rank === 3 ? 'board-rank--3' : '';
      let sub = `${row.wins} ${plural(row.wins, 'победа', 'победы', 'побед')}`;
      if (data.period === 'week') sub = `${row.weeklyWins} ${plural(row.weeklyWins, 'победа', 'победы', 'побед')} за неделю`;
      if (data.period === 'season') {
        const pts = Number(row.seasonPoints) || 0;
        sub = `${row.seasonWins || 0} ${plural(row.seasonWins || 0, 'победа', 'победы', 'побед')} за сезон · ${pts >= 0 ? '+' : ''}${pts} рейтинга`;
      }
      return `
        <div class="board-row ${row.me ? 'board-row--me' : ''}">
          <span class="board-rank ${rankClass}">${row.rank}</span>
          <span class="avatar avatar--sm" data-avatar="${esc(row.uid)}"></span>
          <span class="board-row__name">${esc(row.name)}<span class="board-row__sub">${esc(sub)}</span></span>
          <span class="board-row__rating">${row.rating}<small>рейтинг</small></span>
        </div>
      `;
    }).join('');
    for (const row of list) {
      const node = el.boardList.querySelector(`[data-avatar="${cssEscape(row.uid)}"]`);
      if (node) setAvatar(node, row);
    }
    $$('.seg', el.boardTabs).forEach((tab) => {
      tab.classList.toggle('is-active', tab.dataset.period === data.period);
    });
  }

  function renderPlayers(list) {
    if (!el.playersList) return;
    if (el.playersHint) el.playersHint.textContent = list.length ? String(list.length) : '';
    if (!list.length) {
      el.playersList.innerHTML = '<div class="board-empty">Пока никого нет — позовите друга по ссылке из профиля.</div>';
      return;
    }
    el.playersList.innerHTML = list.map((p) => `
      <div class="board-row">
        <span class="avatar avatar--sm" data-player-avatar="${esc(p.uid)}"></span>
        <span class="board-row__name">${esc(p.name)}<span class="board-row__sub">${p.rating} рейтинг</span></span>
        <button class="invite-btn" type="button" data-invite="${esc(p.uid)}">Позвать</button>
      </div>
    `).join('');
    for (const p of list) {
      const node = el.playersList.querySelector(`[data-player-avatar="${cssEscape(p.uid)}"]`);
      if (node) setAvatar(node, p);
    }
  }

  /* ---------------- profile ---------------- */
  function renderProfile() {
    const p = S.profile;
    if (!p) return;
    setAvatar(el.profAvatar, p);
    el.profName.textContent = p.name;
    el.profSub.textContent = `${S.config.demo ? 'Демо' : 'MAX'} · рейтинг ${p.rating}`;
    el.profStats.innerHTML = `
      <div class="stat"><b class="gold">${p.rating}</b><span>рейтинг</span></div>
      <div class="stat"><b>${p.wins}</b><span>победы</span></div>
      <div class="stat"><b>${p.games}</b><span>матчи</span></div>
      <div class="stat"><b>${p.bestStreak}</b><span>серия</span></div>
      <div class="stat"><b class="gold">${p.level || 1}</b><span>уровень</span></div>
      <button class="btn btn--primary small" data-upgrade style="grid-column:1/-1;margin-top:8px">Прокачать уровень · ${(p.level || 1) * 50} монет</button>
    `;

    const unlocked = new Set(p.achievements || []);
    el.achGrid.innerHTML = (S.achievements || []).map((a) => `
      <div class="ach ${unlocked.has(a.id) ? '' : 'is-locked'}">
        <span class="ach__icon">${esc(a.icon)}</span>
        <span class="ach__title">${esc(a.title)}</span>
        <span class="ach__hint">${esc(a.hint)}</span>
      </div>
    `).join('');
    el.achCount.textContent = `${unlocked.size} / ${(S.achievements || []).length}`;
    el.coinsLabel.textContent = `${p.coins} ${plural(p.coins, 'монета', 'монеты', 'монет')}`;

    el.backsGrid.innerHTML = (S.backs || []).map((b) => {
      const owned = b.owned;
      const selected = p.back === b.id;
      const price = !owned ? `<span class="back-card__price">${b.price}</span>` : '';
      return `
        <button class="back-card ${selected ? 'is-selected' : ''} ${owned ? '' : 'is-locked'}"
          data-back-id="${esc(b.id)}"
          style="background:linear-gradient(160deg, ${b.colors[0]}, ${b.colors[1]})">
          <span class="back-card__inner">♠</span>
          ${price}
          <span class="back-card__label">${esc(b.title)}</span>
        </button>
      `;
    }).join('');

    if (el.profLeague) {
      const title = p.title && S.titles ? S.titles.find((t) => t.id === p.title) : null;
      el.profLeague.textContent = leagueText(p) + (title && title.title ? ` · 🏷 ${title.title}` : '');
    }
    renderPass();
    renderProfileExtras();
    renderTablesTitles();

    el.btnSound.textContent = `Звук: ${S.sound ? 'включён' : 'выключен'}`;
    el.demoNote.hidden = !S.config.demo;
    el.friendsCount.textContent = String(p.friends || 0);
    renderInvite();
  }

  function renderPass() {
    if (!el.passBox) return;
    const pass = S.pass;
    if (!pass || !S.features.season.passEnabled) {
      el.passBox.innerHTML = '<div class="board-empty">Сезонный пропуск отключён.</div>';
      if (el.passStatus) el.passStatus.textContent = '';
      return;
    }
    if (el.passStatus) {
      el.passStatus.textContent = `Уровень ${pass.tier}/${pass.maxTier} · ${pass.xp} XP${pass.paid ? ' · платный' : ''}`;
    }
    const button = pass.paid
      ? ''
      : `<button class="btn btn--primary small" data-pass-buy>Купить платный пропуск · ${pass.price} монет</button>`;
    const tiers = (pass.tiers || []).map((t) => {
      const free = t.free.claimed
        ? '<span class="pass-claimed">✓</span>'
        : t.free.available
          ? `<button class="btn btn--primary small" data-pass-claim="${t.tier}" data-pass-track="free">Забрать</button>`
          : `<span class="${t.unlocked ? '' : 'muted'}">${esc(t.free.label)}</span>`;
      let paid;
      if (t.paid.claimed) paid = '<span class="pass-claimed">✓</span>';
      else if (t.paid.available) paid = `<button class="btn btn--primary small" data-pass-claim="${t.tier}" data-pass-track="paid">Забрать</button>`;
      else paid = `<span class="${t.unlocked ? '' : 'muted'}">${pass.paid ? '' : '🔒 '}${esc(t.paid.label)}</span>`;
      return `<div class="pass-tier ${t.unlocked ? 'is-open' : ''}">
        <span class="pass-tier__num">${t.tier}</span>
        <div class="pass-tier__line"><b>Бесплатно:</b> ${free}</div>
        <div class="pass-tier__line pass-tier__line--paid"><b>Платно:</b> ${paid}</div>
      </div>`;
    }).join('');
    el.passBox.innerHTML = `
      <div class="pass-head">
        <div class="pass-bar"><i style="width:${Math.round((pass.xp / (pass.maxTier * 20)) * 100)}%"></i></div>
        <span>${pass.nextXp != null ? `до следующего уровня: ${pass.nextXp} XP` : 'Максимальный уровень!'}</span>
        ${button}
      </div>
      <div class="pass-tiers">${tiers}</div>
    `;
  }

  function renderProfileExtras() {
    if (!el.profExtra && !el.profHistory) return;
    const p = S.profile;
    if (!p) return;
    const stats = p.stats || {};
    const winrate = p.games > 0 ? Math.round((p.wins / p.games) * 100) : 0;
    const suits = stats.trumpSuit || {};
    const favSuit = Object.keys(SUIT).reduce((best, s) => ((suits[s] || 0) > (suits[best] || 0) ? s : best), 's');
    const favText = (suits[favSuit] || 0) > 0 ? `${SUIT[favSuit]} (${suits[favSuit]})` : '—';
    if (el.profExtra) {
      el.profExtra.innerHTML = `
        <div class="extra-grid">
          <div class="extra-item"><b>${winrate}%</b><span>побед</span></div>
          <div class="extra-item"><b>${favText}</b><span>любимый козырь</span></div>
          <div class="extra-item"><b>${stats.combos || 0}</b><span>мульти-ходов</span></div>
          <div class="extra-item"><b>${p.likes || 0}</b><span>лайков</span></div>
          <div class="extra-item"><b>${p.duelWins || 0}</b><span>побед в дуэлях</span></div>
        </div>
      `;
    }
    if (el.profHistory) {
      const hist = (p.history || []).slice(0, 8);
      if (!hist.length) {
        el.profHistory.innerHTML = '<div class="board-empty">История матчей появится после первой партии.</div>';
      } else {
        el.profHistory.innerHTML = hist.map((h) => {
          const label = h.outcome === 'win' ? 'Победа' : h.outcome === 'draw' ? 'Ничья' : 'Поражение';
          const cls = h.outcome === 'win' ? 'good' : h.outcome === 'draw' ? 'muted' : 'bad';
          const delta = h.delta ? ` · ${h.delta > 0 ? '+' : ''}${h.delta}` : '';
          const opp = h.opp ? ` · ${esc(h.opp)}` : '';
          const mode = h.mode === 'bot' ? 'бот' : `${h.players} ${plural(h.players, 'игрок', 'игрока', 'игроков')}`;
          const date = new Date(h.at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
          return `<div class="history-row">
            <span class="history-row__res ${cls}">${label}</span>
            <span class="history-row__meta">${mode}${opp}${delta} · +${h.coins || 0} монет</span>
            <span class="history-row__date">${date}</span>
          </div>`;
        }).join('');
      }
    }
  }

  function renderTablesTitles() {
    const p = S.profile;
    if (!p) return;
    if (el.tablesGrid) {
      el.tablesGrid.innerHTML = (S.tables || []).map((t) => {
        const owned = t.owned;
        const selected = p.table === t.id;
        const price = !owned ? `<span class="back-card__price">${t.price}</span>` : '';
        return `<button class="table-card ${selected ? 'is-selected' : ''} ${owned ? '' : 'is-locked'}"
          data-table-id="${esc(t.id)}"
          style="background:linear-gradient(160deg, ${t.colors[0]}, ${t.colors[1]})">
          <span class="table-card__inner">♠</span>
          ${price}
          <span class="back-card__label">${esc(t.title)}</span>
        </button>`;
      }).join('');
    }
    if (el.titlesGrid) {
      el.titlesGrid.innerHTML = (S.titles || []).map((t) => {
        if (!t.id) return '';
        const status = t.active ? 'Выбран' : t.owned ? 'Выбрать' : t.locked ? 'Закрыт' : `${t.price} монет`;
        return `<button class="title-chip ${t.active ? 'is-selected' : ''} ${t.owned ? '' : 'is-locked'}"
          data-title-id="${esc(t.id)}">
          <b>${esc(t.title)}</b><span>${status}</span>
        </button>`;
      }).join('');
    }
  }

  function renderInvite() {
    if (!S.profile) return;
    const link = buildLink(`ref_${S.profile.uid}`);
    el.inviteLink.textContent = link;
    el.inviteLink.title = link;
    el.friendsCount.textContent = String(S.profile.friends || 0);
    if (el.refActiveCount) {
      el.refActiveCount.textContent = `${S.profile.refActive || 0} сыграли`;
    }
    if (el.friendsList) {
      const list = S.referrals || [];
      if (!list.length) {
        el.friendsList.innerHTML = '<div class="board-empty">Пока никого. Поделитесь ссылкой — друг появится здесь.</div>';
      } else {
        el.friendsList.innerHTML = list.map((f) => `
          <div class="friend-row">
            <b>${esc(f.name)}</b>
            <span>${f.active ? '✓ сыграл первую партию' : 'пришёл, ждём первую партию'}</span>
            <small>${f.games || 0} ${plural(f.games || 0, 'матч', 'матча', 'матчей')}</small>
          </div>
        `).join('');
      }
    }
  }

  /* ---------------- game render ---------------- */

  const CARD_FILES = { 11: 'j', 12: 'q', 13: 'k', 14: 'a' };

  function cardMarkup(card, cls = '', tag = 'div') {
    const attrs = tag === 'button' ? ` type="button" data-card="${card.id}"` : '';
    const file = `${card.s}${CARD_FILES[card.r] || card.r}`;
    return `<${tag} class="card ${cls}"${attrs}>
      <img class="card__img" src="/cards/${file}.png" alt="${SUIT[card.s]}${RANK[card.r]}" draggable="false">
    </${tag}>`;
  }

  function onRoom(room) {
    const prev = S.room;
    S.room = room;

    if (!prev || prev.code !== room.code) {
      S.seenTable.clear();
      S.lastMoves = -1;
      S.targetIndex = null;
      S.resultKey = null;
    } else if (!room.game || !prev.game || room.game.moves < prev.game.moves) {
      S.seenTable.clear();
      S.lastMoves = -1;
      S.targetIndex = null;
    }
    if (room.status === 'playing' && (!prev || prev.status === 'over')) {
      S.resultKey = null;
      el.resultModal.hidden = true;
    }

    const freshGame = room.game;
    if (freshGame && !freshGame.over && freshGame.turn === room.you && freshGame.phase !== 'defend') {
      const canPlay = new Set((freshGame.can && freshGame.can.play) || []);
      S.selected = S.selected.filter((id) => canPlay.has(id));
    } else {
      S.selected = [];
    }

    if (room.status === 'waiting') {
      showWaitRoom(room.code, room);
      return;
    }

    el.waitModal.hidden = true;
    el.queueModal.hidden = true;
    showScreen('game', { silent: true });
    renderGame(room);
    if (room.status === 'over') maybeShowResult(room);
    updateMaxUi();
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }

  function renderGame(room) {
    const game = room.game;
    if (!game) return;
    const opps = (game.opponents || []).map((o) => ({ ...(room.players[o.idx] || {}), ...o }));
    const isMulti = opps.length > 1;
    if (el.game) el.game.classList.toggle('is-multi', isMulti);

    if (isMulti) {
      el.oppChip.hidden = true;
      el.oppHand.hidden = true;
      el.oppRow.hidden = false;
      el.oppRow.innerHTML = opps.map((o) => {
        const avatar = o.avatar
          ? `<img src="${esc(o.avatar)}" alt="">`
          : `<span>${esc(initials(o.name))}</span>`;
        let role = '';
        if (!o.active) role = 'вышел';
        else if (game.phase === 'take' && o.defender) role = 'берёт';
        else if (game.turn === o.idx) role = game.phase === 'take' ? 'подкидывает' : (game.phase === 'defend' ? 'отбивается' : 'ходит');
        else if (o.defender) role = 'отбивается';
        else if (o.attacker) role = 'атакует';
        const cls = [
          'opp-chip',
          game.turn === o.idx ? 'is-turn' : '',
          o.defender ? 'is-defender' : '',
          o.defender && game.phase === 'take' ? 'is-taking' : '',
          !o.active ? 'is-out' : '',
          o.connected === false ? 'is-offline' : '',
        ].filter(Boolean).join(' ');
        return `<div class="${cls}">
          <div class="opp-chip__avatar">${avatar}</div>
          <div class="opp-chip__text"><b>${esc(o.name)}</b><span>${o.cards} ${plural(o.cards, 'карта', 'карты', 'карт')}${o.connected === false ? ' · не в сети' : ''}</span></div>
          ${role ? `<span class="opp-chip__role">${role}</span>` : ''}
        </div>`;
      }).join('');
    } else {
      const opp = opps[0] || { name: 'Соперник', rating: 0, connected: true };
      el.oppChip.hidden = false;
      el.oppHand.hidden = false;
      el.oppRow.hidden = true;
      setAvatar(el.oppAvatar, opp);
      el.oppName.textContent = opp.name;
      const takeNote = game.phase === 'take' ? ' · берёт' : '';
      const botNote = opp.bot
        ? ` · бот${room.botDifficulty ? ' (' + (DIFF_LABEL[room.botDifficulty] || room.botDifficulty) + ')' : ''}`
        : '';
      const duelNote = room.bet ? ` · дуэль ${room.bet}` : '';
      el.oppMeta.textContent = `${opp.rating} · ${game.oppCards} ${plural(game.oppCards, 'карта', 'карты', 'карт')}${botNote}${takeNote}${duelNote}`;
      el.oppChip.classList.toggle('is-offline', !opp.connected);
      renderOppHand(game.oppCards, opp.back);
    }

    el.trumpValue.textContent = SUIT[game.trump];
    el.trumpValue.classList.toggle('red', game.trump === 'h' || game.trump === 'd');

    renderDeck(game);
    renderTable(game, room);
    renderHand(game, room);
    renderActions(game, room);
    renderTurnNote(game, room);
    scheduleHint(game, room);

    if (S.lastMoves >= 0 && game.moves > S.lastMoves) playSound('card');
    S.lastMoves = game.moves;
  }

  function scheduleHint(game, room) {
    clearTimeout(S.hintTimer);
    S.hintTimer = null;
    if (!S.features.hints.enabled || !game || game.over || game.turn !== room.you) return;
    const key = `${room.code}:${game.moves}:${game.turn}:${game.phase}`;
    const delay = Math.max(1, Number(S.features.hints.delaySec) || 7) * 1000;
    S.hintTimer = setTimeout(() => {
      const cur = S.room;
      if (!cur || !cur.game || cur.game.over) return;
      if (`${cur.code}:${cur.game.moves}:${cur.game.turn}:${cur.game.phase}` !== key) return;
      if (cur.game.turn !== cur.you) return;
      let target = document.querySelector('#hand .card.is-playable');
      if (!target) target = document.querySelector('#actions .act');
      if (target) target.classList.add('is-hinted');
    }, delay);
  }

  function renderOppHand(count, back) {
    const shown = Math.min(count, 7);
    let html = '';
    for (let i = 0; i < shown; i += 1) {
      html += `<span class="mini-back card card--back" data-back="${esc(back || 'classic')}"></span>`;
    }
    html += `<span class="opp-hand__count">${count} ${plural(count, 'карта', 'карты', 'карт')}</span>`;
    el.oppHand.innerHTML = html;
  }

  function renderDeck(game) {
    el.deckCount.textContent = String(game.deck);
    el.deck.classList.toggle('is-empty', game.deck === 0);
    const trump = game.trumpCard;
    if (trump && el.deckTrumpCard) {
      const file = `${trump.s}${CARD_FILES[trump.r] || trump.r}`;
      const src = `/cards/${file}.png`;
      if (el.deckTrumpCard.getAttribute('src') !== src) el.deckTrumpCard.setAttribute('src', src);
      el.deckTrumpCard.hidden = false;
    } else if (el.deckTrumpCard) {
      el.deckTrumpCard.hidden = true;
    }
    el.discard.textContent = String(game.discard);
  }

  function renderTable(game, room) {
    if (!game.table.length) {
      el.table.innerHTML = '';
      return;
    }
    const myTurn = game.turn === room.you;
    const pieces = [];
    for (let index = 0; index < game.table.length; index += 1) {
      const row = game.table[index];
      const isNewAttack = !S.seenTable.has(row.a.id);
      const isNewDefense = row.d && !S.seenTable.has(row.d.id);
      const target = myTurn && game.phase === 'defend' && !row.d && S.targetIndex === index;
      const clickable = myTurn && game.phase === 'defend' && !row.d;
      pieces.push(`
        <div class="pair ${target ? 'is-target' : ''} ${clickable ? 'is-clickable' : ''}" data-index="${index}">
          ${cardMarkup(row.a, `card--attack ${isNewAttack ? 'card--enter' : ''}`)}
          ${row.d ? cardMarkup(row.d, `card--def ${isNewDefense ? 'card--slam' : ''}`) : ''}
        </div>
      `);
      S.seenTable.add(row.a.id);
      if (row.d) S.seenTable.add(row.d.id);
    }
    el.table.innerHTML = pieces.join('');
  }

  function renderHand(game, room) {
    const hand = game.hand || [];
    if (!hand.length) {
      el.hand.innerHTML = '<div class="hand__empty">Карт нет</div>';
      return;
    }
    const myTurn = game.turn === room.you;
    const playable = new Set(game.can ? game.can.play : []);
    const beatable = new Set((game.can && game.can.beat ? game.can.beat : []).map((pair) => pair.cardId));
    const transferable = new Set(game.can && game.can.transfer ? game.can.transfer : []);

    const width = el.hand.clientWidth || window.innerWidth - 24;
    const styles = getComputedStyle(el.hand);
    const cardWidth = parseFloat(styles.getPropertyValue('--cw')) || 60;
    const n = hand.length;
    const step = n > 1 ? Math.min(cardWidth * 0.74, (width - cardWidth - 10) / (n - 1)) : 0;
    const overlap = step - cardWidth;

    const html = hand.map((card, index) => {
      const t = n === 1 ? 0 : (index / (n - 1) - 0.5) * 2;
      const rot = t * Math.min(14, 2 + n * 1.25);
      const dy = Math.abs(t) * Math.min(12, n * 1.3);
      const selected = myTurn && S.selected.includes(card.id);
      const canPlay = myTurn && (game.phase === 'defend' ? (beatable.has(card.id) || transferable.has(card.id)) : playable.has(card.id));
      const dim = myTurn && !canPlay && !selected;
      const margin = index === 0 ? 0 : overlap;
      return `
        <div class="slot ${selected ? 'is-selected' : ''}" style="--rot:${rot.toFixed(2)}deg;--dy:${dy.toFixed(2)}px;margin-left:${margin.toFixed(1)}px">
          ${cardMarkup(card, `${canPlay ? 'is-playable' : ''} ${dim ? 'is-disabled' : ''} ${selected ? 'is-selected' : ''}`, 'button')}
        </div>
      `;
    }).join('');

    el.hand.innerHTML = html;
  }

  function renderActions(game, room) {
    const can = game.can || {};
    const buttons = [];
    const me = room ? room.you : -1;
    const myTurn = Boolean(room && game.turn === me);
    const attackPhase = game.phase === 'attack' || game.phase === 'take';
    if (myTurn && attackPhase && S.selected.length) {
      const label = game.table.length
        ? `Подкинуть (${S.selected.length})`
        : `Ходить (${S.selected.length})`;
      buttons.push(`<button class="act act--primary" data-act="confirm">${label}</button>`);
    }
    if (can.pass) {
      let label = 'Пропустить';
      if (room && me === game.attacker) {
        label = game.phase === 'take' ? 'Хватит' : 'Бито';
      }
      buttons.push(`<button class="act act--gold" data-act="pass">${label}</button>`);
    }
    if (can.take) buttons.push('<button class="act act--danger" data-act="take">Взять</button>');
    el.actions.innerHTML = buttons.join('');
  }

  function renderTurnNote(game, room) {
    const me = room.you;
    const myTurn = game.turn === me;
    el.turnNote.classList.toggle('turn-note--mine', myTurn && !game.over);
    if (game.over) {
      el.turnNote.textContent = 'Игра завершена';
      return;
    }
    if (game.phase === 'take' && game.defender === me) {
      el.turnNote.innerHTML = '<b>Вы берёте карты</b> · соперник может подкинуть ещё';
      return;
    }
    if (!myTurn) {
      const current = game.turn === null ? null : room.players[game.turn];
      if (!current) {
        el.turnNote.textContent = 'Ждём хода…';
        return;
      }
      el.turnNote.innerHTML = current.bot ? 'Бот думает…' : `<b>${esc(current.name)}</b> думает…`;
      return;
    }
    if (game.phase === 'attack') {
      el.turnNote.innerHTML = game.table.length
        ? '<b>Ваш ход</b> · выберите карты и жмите «Подкинуть» или «Бито»'
        : '<b>Ваш ход</b> · выберите карту или несколько и жмите «Ходить»';
    } else if (game.phase === 'take') {
      el.turnNote.innerHTML = '<b>Соперник берёт</b> · подкиньте карты или жмите «Хватит»';
    } else if (game.phase === 'defend') {
      el.turnNote.innerHTML = (game.can && game.can.transfer && game.can.transfer.length)
        ? '<b>Отражайтесь</b> · можно перевести картой того же достоинства'
        : '<b>Отражайтесь</b> · выберите карту или «Взять»';
    }
    if (myTurn && room.turnDeadline) {
      el.turnNote.insertAdjacentHTML('beforeend', ' <span class="turn-timer" id="turnTimer">—</span>');
      updateTurnTimer();
    }
  }

  function updateTurnTimer() {
    const node = document.getElementById('turnTimer');
    if (!node) return;
    const room = S.room;
    if (!room || !room.turnDeadline || !room.game || room.game.over) {
      node.textContent = '—';
      return;
    }
    const left = Math.max(0, Math.ceil((room.turnDeadline - Date.now()) / 1000));
    node.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    node.classList.toggle('is-low', left <= 15);
  }

  function openLeave() {
    if (!S.room) {
      showScreen('home');
      return;
    }
    if (S.room.status === 'playing') {
      el.leaveText.textContent = 'Партия будет засчитана как поражение.';
    } else {
      el.leaveText.textContent = 'Вы вернётесь на главный экран.';
    }
    el.leaveModal.hidden = false;
  }

  /* ---------------- result ---------------- */

  function maybeShowResult(room) {
    const result = room.result;
    if (!result) return;
    const key = `${room.code}:${result.finishedAt || `${result.winner}:${result.draw}`}`;
    if (S.resultKey === key) return;
    S.resultKey = key;

    const me = room.you;
    const win = !result.draw && result.winner === me;
    const draw = Boolean(result.draw);
    const imDurak = !result.draw && !win && result.durak === me;
    const delta = result.deltas ? result.deltas[me] || 0 : 0;
    const coins = result.coins ? result.coins[me] || 0 : 0;
    const others = room.players.filter((_, i) => i !== me);
    const opp = others[0] || { name: 'Соперник' };
    const durakMeta = result.durak !== null && result.durak !== undefined ? room.players[result.durak] : null;
    const durakName = durakMeta ? durakMeta.name : '';

    el.resultBadge.classList.toggle('is-loss', !win && !draw);
    el.resultBadge.textContent = draw ? '=' : win ? '♠' : '♦';

    if (draw) {
      el.resultTitle.textContent = 'Ничья';
      el.resultSub.textContent = result.drawByLimit
        ? 'Партия затянулась — засчитана ничья.'
        : 'Все вышли из игры одновременно.';
    } else if (win) {
      el.resultTitle.textContent = result.forfeit ? 'Соперник вышел' : 'Победа';
      if (room.players.length > 2) {
        el.resultSub.textContent = result.forfeit
          ? 'Партия завершена досрочно. Победа за вами.'
          : `Вы вышли из игры первым. ${durakName} остался в дураках.`;
      } else {
        el.resultSub.textContent = result.forfeit
          ? 'Партия завершена досрочно. Победа за вами.'
          : `${opp.name} остался в дураках.`;
      }
    } else if (imDurak) {
      el.resultTitle.textContent = 'Вы в дураках';
      el.resultSub.textContent = 'Вы остались с картами. Реванш?';
    } else {
      el.resultTitle.textContent = result.forfeit ? 'Вы вышли' : 'Поражение';
      el.resultSub.textContent = result.forfeit
        ? 'Партия завершена досрочно.'
        : 'Партия завершена. Реванш?';
    }

    if (!result.ranked) {
      el.resultSub.textContent = room.players.length > 2
        ? 'Стол на несколько игроков. Рейтинг не изменился.'
        : 'Тренировка с ботом. Рейтинг не изменился.';
    }

    const stats = [];
    if (result.ranked) {
      const sign = delta > 0 ? `+${delta}` : String(delta);
      stats.push(`<div class="result__stat"><b class="${delta < 0 ? 'negative' : ''}">${sign}</b><span>рейтинг</span></div>`);
    } else {
      stats.push('<div class="result__stat"><b>—</b><span>рейтинг</span></div>');
    }
    stats.push(`<div class="result__stat"><b id="resultCoinsValue">+${coins}</b><span>монет</span></div>`);
    if (room.bet > 0 && result.duel) {
      const duel = result.duel;
      const wonPot = duel.winner === me;
      const refunded = duel.refunded;
      const value = wonPot ? `+${duel.pool}` : refunded ? `${duel.bet}↩` : `−${duel.bet}`;
      const cls = wonPot ? '' : refunded ? '' : 'negative';
      stats.push(`<div class="result__stat"><b class="${cls}">${value}</b><span>банк дуэли</span></div>`);
    }

    const unlocked = result.unlocked && result.unlocked[me] ? result.unlocked[me] : [];
    if (unlocked.length) {
      const titles = unlocked.map((id) => {
        const ach = (S.achievements || []).find((a) => a.id === id);
        return ach ? ach.title : id;
      });
      stats.push(`<div class="result__ach">Достижение: ${esc(titles.join(', '))}</div>`);
    }

    el.resultStats.innerHTML = stats.join('');
    if (el.btnDoubleReward) {
      const canDouble = S.features.ads.doubleReward && coins > 0 && !(result.doubled && result.doubled[me]);
      el.btnDoubleReward.hidden = !canDouble;
      el.btnDoubleReward.disabled = false;
    }
    if (el.btnLike) {
      el.btnLike.hidden = room.mode === 'bot';
      el.btnLike.disabled = false;
      el.btnLike.textContent = '👍 Лайк сопернику';
    }
    if (el.btnReport) {
      el.btnReport.hidden = room.mode === 'bot' || !S.features.moderation.reportsEnabled;
      el.btnReport.disabled = false;
    }
    el.resultModal.hidden = false;

    if (win) {
      playSound('win');
      burstConfetti(150);
      if (navigator.vibrate) navigator.vibrate([12, 40, 18]);
    } else if (!draw) {
      playSound('lose');
    }
    if (!result.ranked) playSound('click');
  }

  /* ---------------- queue / wait ---------------- */

  function onQueue(msg) {
    S.queue = msg.status;
    if (msg.status === 'searching') {
      el.queueModal.hidden = false;
      el.queueTitle.textContent = S.tableSize > 2 ? `Ищем стол на ${S.tableSize}` : 'Ищем соперника';
      el.queueSub.textContent = `Ищем соперников среди онлайн: ${S.online || 0}. Если никого не найдётся — предложим бота.`;
      el.btnQueueBot.hidden = true;
      el.btnCancelQueue.hidden = false;
    } else if (msg.status === 'empty') {
      el.queueModal.hidden = false;
      el.queueTitle.textContent = 'Пока никого';
      el.queueSub.textContent = 'Можно подождать или размяться с ботом.';
      el.btnQueueBot.hidden = false;
      el.btnCancelQueue.hidden = true;
    } else if (msg.status === 'matched' || msg.status === 'canceled') {
      el.queueModal.hidden = true;
    }
  }

  function showWaitRoom(code, room) {
    el.roomCode.textContent = code;
    const capacity = (room && room.size) || S.tableSize || 2;
    const players = room && room.players ? room.players : [];
    const have = players.length || 1;
    const need = Math.max(0, capacity - have);
    if (el.waitPlayers) {
      el.waitPlayers.innerHTML = players.map((p) => {
        const status = p.bot
          ? 'бот'
          : p.connected ? 'за столом' : 'не в сети — ждём';
        return `<div class="wait-player ${p.connected || p.bot ? '' : 'is-offline'}">
          <span class="wait-player__dot"></span>
          <b>${esc(p.name)}</b>
          <span>${status}</span>
        </div>`;
      }).join('');
    }
    if (el.waitHint) {
      const bet = room && room.bet ? `Дуэль на ${room.bet} монет · банк ${room.bet * 2} · ` : '';
      if (have >= capacity) {
        el.waitHint.textContent = bet + 'Все за столом. Ждём, пока все игроки будут на связи…';
      } else if (capacity > 2) {
        el.waitHint.textContent = bet + 'Стол на ' + capacity + ' · за столом ' + have + ' · ждём ещё ' + need + '. Ссылка работает, даже если закрыть окно.';
      } else {
        el.waitHint.textContent = bet + 'Ждём соперника. Ссылка работает, даже если закрыть окно.';
      }
    }
    el.waitModal.hidden = false;
    el.queueModal.hidden = true;
    el.resultModal.hidden = true;
    S.pendingRoomCode = code;
  }

  /* ---------------- emotes ---------------- */

  function showEmoteBubble(text) {
    const bubble = document.createElement('div');
    bubble.className = 'emote-bubble';
    bubble.textContent = text;
    document.body.appendChild(bubble);
    setTimeout(() => {
      bubble.style.transition = 'opacity .25s, transform .25s';
      bubble.style.opacity = '0';
      bubble.style.transform = 'translateY(-6px)';
      setTimeout(() => bubble.remove(), 280);
    }, 2800);
  }

  /* ---------------- actions ---------------- */

  function sendAction(action) {
    if (!S.room || !S.room.game) return;
    wsSend({ t: 'action', a: action });
    if (navigator.vibrate) navigator.vibrate(8);
  }

  function nudge(node) {
    if (!node || !node.animate) return;
    node.animate([
      { transform: 'translateX(0)' },
      { transform: 'translateX(-4px)' },
      { transform: 'translateX(4px)' },
      { transform: 'translateX(0)' },
    ], { duration: 180 });
    playSound('click');
  }

  function canSelectCard(game, id) {
    const playable = (game.can && game.can.play) || [];
    if (!playable.includes(id)) return false;
    const card = (game.hand || []).find((item) => item.id === id);
    if (!card) return false;
    const ranks = new Set();
    for (const row of game.table) {
      ranks.add(row.a.r);
      if (row.d) ranks.add(row.d.r);
    }
    let len = game.table.length;
    for (const selId of S.selected) {
      const sel = (game.hand || []).find((item) => item.id === selId);
      if (!sel) continue;
      ranks.add(sel.r);
      len += 1;
    }
    if (len >= game.maxTable) return false;
    if (len === 0) return true;
    return ranks.has(card.r);
  }

  function handleHandClick(event) {
    const cardNode = event.target.closest('[data-card]');
    if (!cardNode) return;
    const game = S.room && S.room.game;
    if (!game || game.over) return;
    const me = S.room.you;
    if (game.turn !== me) {
      nudge(cardNode);
      return;
    }
    const id = cardNode.dataset.card;
    if (game.phase === 'defend') {
      const transfers = game.can && game.can.transfer ? game.can.transfer : [];
      if (transfers.includes(id)) {
        playSound('card');
        sendAction({ type: 'transfer', cardId: id });
        return;
      }
      const options = (game.can.beat || []).filter((pair) => pair.cardId === id);
      if (!options.length) {
        nudge(cardNode);
        return;
      }
      const chosen = options.find((pair) => pair.index === S.targetIndex) || options[0];
      S.targetIndex = null;
      playSound('beat');
      sendAction({ type: 'beat', cardId: id, index: chosen.index });
      return;
    }
    if (game.phase !== 'attack' && game.phase !== 'take') {
      nudge(cardNode);
      return;
    }
    const selectedIdx = S.selected.indexOf(id);
    if (selectedIdx >= 0) {
      S.selected.splice(selectedIdx, 1);
      playSound('click');
      renderGame(S.room);
      return;
    }
    if (!canSelectCard(game, id)) {
      nudge(cardNode);
      return;
    }
    S.selected.push(id);
    playSound('card');
    renderGame(S.room);
  }

  function handleTableClick(event) {
    const pair = event.target.closest('.pair');
    if (!pair) return;
    const game = S.room && S.room.game;
    if (!game || game.over) return;
    if (game.turn !== S.room.you || game.phase !== 'defend') return;
    const index = Number(pair.dataset.index);
    const row = game.table[index];
    if (!row || row.d) return;
    S.targetIndex = S.targetIndex === index ? null : index;
    renderTable(game, S.room);
    playSound('click');
  }

  /* ---------------- modals / nav ---------------- */

  function hideModals() {
    [el.queueModal, el.waitModal, el.resultModal, el.leaveModal, el.friendModal, el.emoteSheet].forEach((node) => {
      if (node) node.hidden = true;
    });
  }

  function goHome() {
    if (S.room && S.room.status === 'playing') {
      openLeave();
      return;
    }
    if (S.room) {
      wsSend({ t: 'leave_room' });
      S.room = null;
      S.resultKey = null;
      S.lastMoves = -1;
    }
    hideModals();
    showScreen('home');
  }

  /* ---------------- shop ---------------- */

  async function openShop(note) {
    if (!el.shopModal) return;
    el.shopModal.hidden = false;
    el.shopBody.innerHTML = '<div class="muted">Загрузка…</div>';
    try {
      const res = await fetch('/api/shop');
      const shop = await res.json();
      renderShop(shop, note);
    } catch (err) {
      el.shopBody.innerHTML = '<div class="muted">Не удалось загрузить магазин</div>';
    }
  }

  function renderShop(shop, note) {
    const coins = (S.profile && S.profile.coins) || 0;
    const owned = new Set((S.profile && S.profile.backs) || []);
    const packs = shop.packs || [];
    const backs = S.backs || [];
    el.shopBody.innerHTML = `
      ${note ? `<div class="shop-note">${esc(note)}</div>` : ''}
      <div class="shop-balance">Баланс: <b>${coins}</b> монет</div>
      <h3>Монеты</h3>
      <div class="shop-grid">
        ${packs.length ? packs.map((p) => `<button class="shop-pack" data-pack="${esc(p.id)}"><b>${p.coins}</b><span>монет</span><i>${p.price} ₽</i></button>`).join('') : '<div class="muted">Пакеты не настроены</div>'}
      </div>
      <h3>Скины карт</h3>
      <div class="shop-grid">
        ${backs.map((b) => `<button class="shop-skin ${owned.has(b.id) ? 'is-owned' : ''}" data-back-id="${esc(b.id)}" style="background:linear-gradient(160deg, ${b.colors[0]}, ${b.colors[1]})"><span>${esc(b.title)}</span><i>${owned.has(b.id) ? 'есть' : b.price + ' монет'}</i></button>`).join('')}
      </div>
      <h3>Бонус за рекламу</h3>
      <button class="btn btn--primary" id="btnAd">Смотреть рекламу · +${shop.ads.rewardCoins} монет</button>
      <div class="muted">Лимит: ${shop.ads.dailyLimit} в день</div>
    `;
    el.shopBody.querySelectorAll('[data-pack]').forEach((node) => {
      node.addEventListener('click', () => buyPack(node.dataset.pack));
    });
    el.shopBody.querySelectorAll('[data-back-id]').forEach((node) => {
      node.addEventListener('click', () => {
        wsSend({ t: 'buy_back', backId: node.dataset.backId });
      });
    });
    const adBtn = el.shopBody.querySelector('#btnAd');
    if (adBtn) adBtn.addEventListener('click', () => watchAd(adBtn));
  }

  async function buyPack(packId) {
    if (!S.httpToken) {
      toast('Откройте игру заново', 'bad');
      return;
    }
    try {
      const res = await fetch('/api/pay/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: S.httpToken, packId }),
      });
      const data = await res.json();
      if (data.ok && data.credited) {
        toast(`+${data.coins} монет`, 'good');
        wsSend({ t: 'profile' });
        openShop();
        return;
      }
      if (data.ok && data.payUrl) {
        location.href = data.payUrl;
        return;
      }
      toast(data.error || 'Оплата недоступна', 'bad');
    } catch (err) {
      toast('Не удалось начать оплату', 'bad');
    }
  }

  function adOverlay(show) {
    let node = document.getElementById('adOverlay');
    if (!show) {
      if (node) node.remove();
      return;
    }
    if (node) return;
    node = document.createElement('div');
    node.id = 'adOverlay';
    node.className = 'ad-overlay';
    node.innerHTML = '<div class="ad-overlay__box"><div class="ad-overlay__label">Реклама</div><div class="ad-overlay__timer">5</div><div class="ad-overlay__hint">Награда начислится после просмотра</div></div>';
    document.body.appendChild(node);
    let left = 5;
    const timer = setInterval(() => {
      left -= 1;
      const t = node.querySelector('.ad-overlay__timer');
      if (t) t.textContent = String(Math.max(0, left));
      if (left <= 0) clearInterval(timer);
    }, 1000);
  }

  async function watchAd(btn) {
    if (btn) btn.disabled = true;
    adOverlay(true);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    adOverlay(false);
    try {
      const res = await fetch('/api/ads/reward', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: S.httpToken }),
      });
      const data = await res.json();
      if (data.ok) {
        toast(`+${data.coins} монет`, 'good');
        wsSend({ t: 'profile' });
        openShop();
      } else if (data.reason === 'limit') {
        toast('Лимит на сегодня исчерпан', 'info');
      } else if (data.reason === 'cooldown') {
        toast(`Подождите ${data.wait} сек.`, 'info');
      } else {
        toast(data.error || 'Не удалось начислить награду', 'bad');
      }
    } catch (err) {
      toast('Ошибка награды', 'bad');
    }
  }


  /* ---------------- social ---------------- */

  function renderSocial() {
    const root = document.getElementById('socialRoot');
    if (!root) return;
    const tab = S.social.tab || 'tours';
    const tabs = document.querySelectorAll('#socialTabs [data-social]');
    tabs.forEach((t) => t.classList.toggle('is-active', t.dataset.social === tab));
    if (tab === 'clans') root.innerHTML = renderClans();
    else if (tab === 'tours') root.innerHTML = renderTours();
    else root.innerHTML = renderChat();
    const boxes = root.querySelectorAll('.chat-box');
    boxes.forEach((box) => { box.scrollTop = box.scrollHeight; });
  }

  function renderClans() {
    const my = S.social.myClan;
    const clans = S.social.clans || [];
    if (my) {
      const members = (my.members || []).map((m) => `<div class="social-row"><span>${esc(m.name)}${m.role === 'owner' ? ' · владелец' : ''}</span><b>${m.rating}</b></div>`).join('');
      const chat = (S.social.chatId === my.id ? S.social.chat || [] : []);
      const msgs = chat.map((m) => `<div class="chat-line"><b>${esc(m.name)}</b> ${esc(m.text)}</div>`).join('');
      return `
        <div class="social-card">
          <div class="social-head"><div class="social-emblem">${esc(my.emblem)}</div><div><b>${esc(my.name)}</b><span>[${esc(my.tag)}] · ${my.membersCount} участников · рейтинг ${my.rating}</span></div></div>
          <div class="social-members">${members}</div>
          <div class="social-actions">
            <button class="btn btn--primary small" data-social-act="clan-chat" data-id="${my.id}">Чат клана</button>
            <button class="btn btn--ghost small" data-social-act="clan-leave">Выйти из клана</button>
          </div>
        </div>
        <div class="social-card">
          <h3>Чат клана</h3>
          <div class="chat-box" id="clanChatBox">${msgs || '<div class="muted">Пока тихо</div>'}</div>
          <div class="chat-input"><input id="clanText" maxlength="300" placeholder="Сообщение клана…"><button class="btn btn--primary small" data-social-act="clan-say" data-id="${my.id}">Отправить</button></div>
        </div>
      `;
    }
    const list = clans.map((cl) => `
      <div class="social-row">
        <span><b>${esc(cl.emblem)} ${esc(cl.name)}</b> [${esc(cl.tag)}] · ${cl.membersCount} чел. · ${cl.rating}</span>
        ${cl.isMember ? '<b class="good">мой</b>' : `<button class="btn btn--ghost small" data-social-act="clan-join" data-id="${cl.id}">${cl.open ? 'Вступить' : 'Закрыт'}</button>`}
      </div>`).join('');
    return `
      <div class="social-card">
        <h3>Создать клан · ${S.social.clanCost || 500} монет</h3>
        <div class="row">
          <input id="clanName" maxlength="24" placeholder="Название">
          <input id="clanTag" maxlength="5" placeholder="ТЕГ">
        </div>
        <div class="row" style="margin-top:8px">
          <input id="clanEmblem" maxlength="2" placeholder="♠">
          <label class="social-open"><input id="clanOpen" type="checkbox" checked> Открытый набор</label>
        </div>
        <div class="social-actions"><button class="btn btn--primary small" data-social-act="clan-create">Создать</button></div>
      </div>
      <div class="social-card"><h3>Кланы</h3>${list || '<div class="muted">Пока нет кланов</div>'}</div>`;
  }

  function renderTours() {
    const list = S.social.tournaments || [];
    const rows = list.map((t) => {
      const date = new Date(t.startsAt).toLocaleString('ru', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const status = t.status === 'upcoming' ? 'скоро' : t.status === 'active' ? 'идёт' : t.status === 'canceled' ? 'отменён' : 'завершён';
      const canReg = t.status === 'upcoming' && !t.registered;
      return `<div class="social-row">
        <span><b>${esc(t.title)}</b><br><small>${date} · стол ${t.size} · банк ${t.pool} · ${t.participants} участников · ${status}</small></span>
        ${canReg ? `<button class="btn btn--primary small" data-social-act="tour-reg" data-id="${t.id}">Записаться</button>` : ''}
      </div>`;
    }).join('');
    return `<div class="social-card"><h3>Турниры</h3>
      <div class="chat-input" style="flex-wrap:wrap">
        <button class="btn btn--primary small" data-social-act="tour-create" data-fee="50">Создать · 50</button>
        <button class="btn btn--glass small" data-social-act="tour-create" data-fee="100">100</button>
        <button class="btn btn--glass small" data-social-act="tour-create" data-fee="500">500</button>
      </div>
      <div class="muted" style="margin:6px 0 10px">Создатель платит взнос, победитель забирает банк.</div>
      ${rows || '<div class="muted">Турниров пока нет</div>'}</div>`;
  }

  function renderChat() {
    const msgs = (S.social.general || []).map((m) => `<div class="chat-line"><b>${esc(m.name)}</b> ${esc(m.text)}</div>`).join('');
    const need = S.social.chatMinGames || 0;
    const games = (S.profile && S.profile.games) || 0;
    return `<div class="social-card">
      <h3>Общий чат</h3>
      <div class="chat-box" id="generalChatBox">${msgs || '<div class="muted">Пока тихо</div>'}</div>
      <div class="chat-input"><input id="chatText" maxlength="300" placeholder="Сообщение…"><button class="btn btn--primary small" data-social-act="chat-say">Отправить</button></div>
      ${need > 0 && games < need ? `<div class="muted">Чат доступен с ${need} игр (у вас ${games})</div>` : ''}
    </div>`;
  }

  function socialAct(act, id, node) {
    if (act === 'tour-create') {
      const fee = Number(node && node.dataset.fee) || 50;
      wsSend({ t: 'tour_create', title: `Турнир на ${fee}`, fee, size: 2 });
      return;
    }
    if (act === 'clan-create') {
      const cost = Number(S.social.clanCost) || 100;
      const coins = (S.profile && S.profile.coins) || 0;
      if (coins < cost) {
        toast(`Для клана нужно ${cost} монет`, 'info');
        openShop(`Для создания клана нужно ${cost} монет. Пополните баланс.`);
        return;
      }
      const name = (document.getElementById('clanName') || {}).value || '';
      const tag = (document.getElementById('clanTag') || {}).value || '';
      const emblem = (document.getElementById('clanEmblem') || {}).value || '♠';
      const open = !(document.getElementById('clanOpen') && !document.getElementById('clanOpen').checked);
      wsSend({ t: 'clan_create', name, tag, emblem, open });
      return;
    }
    if (act === 'clan-join') { wsSend({ t: 'clan_join', id }); return; }
    if (act === 'clan-leave') { wsSend({ t: 'clan_leave' }); return; }
    if (act === 'clan-chat') { wsSend({ t: 'clan_chat', id }); return; }
    if (act === 'clan-say') {
      const input = document.getElementById('clanText');
      const text = input ? input.value.trim() : '';
      if (text) {
        wsSend({ t: 'clan_say', id, text });
        input.value = '';
      }
      return;
    }
    if (act === 'chat-say') {
      const input = document.getElementById('chatText');
      const text = input ? input.value.trim() : '';
      if (text) {
        wsSend({ t: 'chat_say', text });
        input.value = '';
      }
      return;
    }
    if (act === 'tour-reg') { wsSend({ t: 'tour_register', id }); return; }
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const target = event.target;
    if (!target || !target.id) return;
    if (target.id === 'chatText') {
      event.preventDefault();
      const btn = document.querySelector('[data-social-act="chat-say"]');
      if (btn) btn.click();
    } else if (target.id === 'clanText') {
      event.preventDefault();
      const btn = document.querySelector('[data-social-act="clan-say"]');
      if (btn) btn.click();
    }
  });

  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-social-act]');
    if (btn) socialAct(btn.dataset.socialAct, btn.dataset.id, btn);
    const tab = event.target.closest('#socialTabs [data-social]');
    if (tab) { S.social.tab = tab.dataset.social; renderSocial(); }
  });

  /* ---------------- wiring ---------------- */


  function renderDuelBets() {
    if (!el.duelBets) return;
    const f = S.features.duel || {};
    const bets = (f.enabled ? (f.bets || []) : [0]).map(Number).filter((b) => b >= 0);
    if (!bets.includes(0)) bets.unshift(0);
    if (!bets.includes(Number(S.duelBet))) S.duelBet = 0;
    el.duelBets.innerHTML = bets.map((b) => `<button class="size-chip ${b === Number(S.duelBet) ? 'is-active' : ''}" type="button" data-bet="${b}">${b === 0 ? 'Без ставки' : b + ' монет'}</button>`).join('');
    const visible = S.tableSize === 2 && bets.length > 1;
    const prev = el.duelBets.previousElementSibling;
    const label = prev && prev.classList.contains('bet-label') ? prev : null;
    if (label) label.hidden = !visible;
    el.duelBets.hidden = !visible;
  }

  function openBotModal() {
    if (!S.features.bot.enabled) {
      toast('Игра с ботом сейчас отключена', 'info');
      return;
    }
    const bf = S.features.bot;
    const diffs = [];
    if (bf.easy) diffs.push(['easy', 'Лёгкий', 'Ошибается и часто берёт']);
    if (bf.normal) diffs.push(['normal', 'Обычный', 'Ровная игра']);
    if (bf.hard) diffs.push(['hard', 'Сложный', 'Отбивается и подкидывает по максимуму']);
    if (!diffs.length) diffs.push(['normal', 'Обычный', 'Ровная игра']);
    if (el.botDiffButtons) {
      el.botDiffButtons.innerHTML = diffs.map(([id, title, hint]) => `
        <button class="bot-diff" type="button" data-bot-diff="${id}">
          <b>${title}</b><span>${hint}</span>
        </button>`).join('');
    }
    const modal = document.getElementById('botModal');
    if (modal) modal.hidden = false;
  }

  function renderTutorial() {
    const step = TUTORIAL_STEPS[S.tutorialStep] || TUTORIAL_STEPS[0];
    if (el.tutorialBody) {
      el.tutorialBody.innerHTML = `<div class="tutorial-icon">${step.icon}</div><h2>${esc(step.title)}</h2><p>${esc(step.text)}</p>`;
    }
    if (el.tutorialDots) {
      el.tutorialDots.innerHTML = TUTORIAL_STEPS.map((_, i) => `<span class="${i === S.tutorialStep ? 'is-active' : ''}"></span>`).join('');
    }
    const next = document.getElementById('btnTutorialNext');
    if (next) next.textContent = S.tutorialStep >= TUTORIAL_STEPS.length - 1 ? 'Понятно, играем' : 'Далее';
  }

  function openTutorial() {
    S.tutorialStep = 0;
    renderTutorial();
    if (el.tutorialModal) el.tutorialModal.hidden = false;
  }

  function closeTutorial() {
    if (el.tutorialModal) el.tutorialModal.hidden = true;
    if (S.profile && !S.profile.tutorialDone) {
      S.profile.tutorialDone = true;
      wsSend({ t: 'tutorial_done' });
    }
  }

  function openWheel() {
    if (!S.features.wheel.enabled) {
      toast('Колесо фортуны сейчас отключено', 'info');
      return;
    }
    const p = S.profile;
    const spun = Boolean(p && p.wheel && p.wheel.last === todayUtc());
    if (el.wheelModal) el.wheelModal.hidden = false;
    if (el.wheelResult) el.wheelResult.textContent = spun ? 'Сегодня уже крутили — приходите завтра.' : '';
    if (el.btnWheelSpin) {
      el.btnWheelSpin.disabled = spun || S.wheelSpinning;
      el.btnWheelSpin.textContent = spun ? 'На сегодня всё' : 'Крутить';
    }
    if (el.wheelDial && !S.wheelSpinning) {
      el.wheelDial.style.transition = 'none';
      el.wheelDial.style.transform = 'rotate(0deg)';
    }
  }

  function spinWheel() {
    if (S.wheelSpinning) return;
    if (!S.features.wheel.enabled) return;
    const p = S.profile;
    if (p && p.wheel && p.wheel.last === todayUtc()) {
      toast('Сегодня уже крутили — приходите завтра', 'info');
      return;
    }
    S.wheelSpinning = true;
    if (el.btnWheelSpin) el.btnWheelSpin.disabled = true;
    if (el.wheelResult) el.wheelResult.textContent = 'Крутим…';
    wsSend({ t: 'wheel_spin' });
  }

  function onWheelResult(msg) {
    if (!msg.ok) {
      S.wheelSpinning = false;
      if (el.btnWheelSpin) {
        el.btnWheelSpin.disabled = true;
        el.btnWheelSpin.textContent = 'На сегодня всё';
      }
      if (el.wheelResult) {
        el.wheelResult.textContent = msg.reason === 'disabled'
          ? 'Колесо сейчас отключено.'
          : 'Сегодня уже крутили — приходите завтра.';
      }
      return;
    }
    const deg = 360 * 5 + Math.floor(Math.random() * 360);
    if (el.wheelDial) {
      el.wheelDial.style.transition = 'transform 2.2s cubic-bezier(.2, .8, .2, 1)';
      el.wheelDial.style.transform = `rotate(${deg}deg)`;
    }
    setTimeout(() => {
      S.wheelSpinning = false;
      if (el.wheelResult) el.wheelResult.textContent = `Ваш выигрыш: ${msg.prize.label}`;
      if (el.btnWheelSpin) {
        el.btnWheelSpin.disabled = true;
        el.btnWheelSpin.textContent = 'На сегодня всё';
      }
      if (S.profile) S.profile.wheel = { last: todayUtc() };
      renderHome();
    }, 2300);
  }

  function injectModalClose() {
    document.querySelectorAll('.modal__card').forEach((card) => {
      const modal = card.closest('.modal');
      if (!modal || !modal.id || modal.id === 'queueModal') return;
      if (card.querySelector('.modal__x')) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'modal__x';
      btn.setAttribute('aria-label', 'Закрыть');
      btn.textContent = '×';
      btn.addEventListener('click', () => {
        if (modal.id === 'waitModal') {
          const cancel = document.getElementById('btnWaitCancel');
          if (cancel) cancel.click();
          else modal.hidden = true;
          return;
        }
        if (modal.id === 'resultModal') {
          const home = document.getElementById('btnResultHome');
          if (home) home.click();
          else modal.hidden = true;
          return;
        }
        if (modal.id === 'tutorialModal') {
          closeTutorial();
          return;
        }
        modal.hidden = true;
      });
      card.prepend(btn);
    });
  }

  function bindEvents() {
    document.addEventListener('pointerdown', () => audio(), { once: true });

    const modeBtn = document.getElementById('modeTransfer');
    if (modeBtn) {
      modeBtn.addEventListener('click', () => {
        S.gameMode = S.gameMode === 'transfer' ? 'classic' : 'transfer';
        modeBtn.classList.toggle('is-active', S.gameMode === 'transfer');
        playSound('click');
      });
    }

    if (el.tableSize) {
      el.tableSize.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-size]');
        if (!chip) return;
        S.tableSize = Number(chip.dataset.size) || 2;
        [...el.tableSize.querySelectorAll('[data-size]')].forEach((node) => {
          node.classList.toggle('is-active', node === chip);
        });
        renderDuelBets();
        playSound('click');
      });
    }

    $('#btnShop').addEventListener('click', () => { playSound('click'); openShop(); });
    const coinsPill = document.getElementById('coinsPill');
    if (coinsPill) {
      coinsPill.addEventListener('click', () => { playSound('click'); openShop(); });
    }
    if (el.shopModal) {
      $('#btnShopClose').addEventListener('click', () => { el.shopModal.hidden = true; });
    }

    $('#btnPlay').addEventListener('click', () => {
      if (S.room) return;
      playSound('click');
      el.queueModal.hidden = false;
      el.queueTitle.textContent = S.tableSize > 2 ? `Ищем стол на ${S.tableSize}` : 'Ищем соперника';
      el.queueSub.textContent = `Ищем соперников среди онлайн: ${S.online || 0}. Если никого не найдётся — предложим бота.`;
      el.btnQueueBot.hidden = false;
      el.btnCancelQueue.hidden = false;
      const sent = wsSend({ t: 'queue', size: S.tableSize, gameMode: S.gameMode });
      clearTimeout(S.queueFallback);
      S.queueFallback = setTimeout(() => {
        if (S.room || el.queueModal.hidden) return;
        if (el.queueTitle.textContent === 'Пока никого') return;
        el.queueTitle.textContent = 'Пока никого';
        el.queueSub.textContent = sent ? 'Можно подождать или размяться с ботом.' : 'Нет связи с сервером. Можно размяться с ботом.';
        el.btnQueueBot.hidden = false;
        el.btnCancelQueue.hidden = true;
      }, 6000);
    });

    $('#btnBot').addEventListener('click', () => {
      playSound('click');
      openBotModal();
    });

    $('#btnFriend').addEventListener('click', () => {
      playSound('click');
      $('#joinCode').value = '';
      renderDuelBets();
      el.friendModal.hidden = false;
    });

    $('#btnCreateRoom').addEventListener('click', () => {
      el.friendModal.hidden = true;
      wsSend({
        t: 'create_room',
        size: S.tableSize,
        gameMode: S.gameMode,
        password: (document.getElementById('roomPass') || {}).value || '',
        bet: S.tableSize === 2 ? Number(S.duelBet) || 0 : 0,
      });
    });

    const btnBotCancel = document.getElementById('btnBotCancel');
    if (btnBotCancel) btnBotCancel.addEventListener('click', () => { document.getElementById('botModal').hidden = true; });

    if (el.btnWheel) el.btnWheel.addEventListener('click', () => { playSound('click'); openWheel(); });
    if (el.btnHowTo) el.btnHowTo.addEventListener('click', () => { playSound('click'); openTutorial(); });
    const btnWheelClose = document.getElementById('btnWheelClose');
    if (btnWheelClose) btnWheelClose.addEventListener('click', () => { el.wheelModal.hidden = true; });
    if (el.btnWheelSpin) el.btnWheelSpin.addEventListener('click', () => { playSound('click'); spinWheel(); });
    const btnTutorialNext = document.getElementById('btnTutorialNext');
    if (btnTutorialNext) {
      btnTutorialNext.addEventListener('click', () => {
        playSound('click');
        if (S.tutorialStep < TUTORIAL_STEPS.length - 1) {
          S.tutorialStep += 1;
          renderTutorial();
        } else {
          closeTutorial();
        }
      });
    }
    if (el.btnDoubleReward) {
      el.btnDoubleReward.addEventListener('click', async () => {
        if (S.adBusy) return;
        S.adBusy = true;
        el.btnDoubleReward.disabled = true;
        playSound('click');
        adOverlay(true);
        await new Promise((resolve) => setTimeout(resolve, 5000));
        adOverlay(false);
        S.adBusy = false;
        wsSend({ t: 'double_reward' });
      });
    }
    if (el.btnLike) {
      el.btnLike.addEventListener('click', () => {
        playSound('click');
        wsSend({ t: 'like' });
        el.btnLike.disabled = true;
        el.btnLike.textContent = 'Лайк отправлен';
      });
    }
    if (el.btnReport) {
      el.btnReport.addEventListener('click', () => {
        if (!window.confirm('Отправить жалобу модератору на соперника?')) return;
        playSound('click');
        wsSend({ t: 'report', reason: 'Жалоба из партии' });
        el.btnReport.disabled = true;
        el.btnReport.textContent = 'Жалоба отправлена';
      });
    }

    if (el.duelBets) {
      el.duelBets.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-bet]');
        if (!chip) return;
        S.duelBet = Number(chip.dataset.bet) || 0;
        playSound('click');
        renderDuelBets();
      });
    }

    document.addEventListener('click', (event) => {
      const quest = event.target.closest('[data-quest-claim]');
      if (quest) {
        playSound('click');
        wsSend({ t: 'quest_claim', scope: quest.dataset.questScope, id: quest.dataset.questClaim });
        return;
      }
      if (event.target.closest('[data-chest-claim]')) {
        playSound('click');
        wsSend({ t: 'chest_claim' });
        return;
      }
      const passClaim = event.target.closest('[data-pass-claim]');
      if (passClaim) {
        playSound('click');
        wsSend({ t: 'pass_claim', tier: Number(passClaim.dataset.passClaim), track: passClaim.dataset.passTrack });
        return;
      }
      if (event.target.closest('[data-pass-buy]')) {
        playSound('click');
        wsSend({ t: 'pass_buy' });
        return;
      }
      const tableBtn = event.target.closest('[data-table-id]');
      if (tableBtn) {
        playSound('click');
        wsSend({ t: 'buy_table', tableId: tableBtn.dataset.tableId });
        return;
      }
      const titleBtn = event.target.closest('[data-title-id]');
      if (titleBtn) {
        playSound('click');
        wsSend({ t: 'buy_title', titleId: titleBtn.dataset.titleId });
        return;
      }
      const botDiff = event.target.closest('[data-bot-diff]');
      if (botDiff) {
        playSound('click');
        const modal = document.getElementById('botModal');
        if (modal) modal.hidden = true;
        wsSend({ t: 'play_bot', size: S.tableSize, gameMode: S.gameMode, difficulty: botDiff.dataset.botDiff });
      }
    });

    $('#btnJoinCode').addEventListener('click', () => {
      const code = ($('#joinCode').value || '').trim().toUpperCase();
      if (!code) {
        toast('Введите код комнаты', 'bad');
        return;
      }
      el.friendModal.hidden = true;
      wsSend({ t: 'join_room', code, password: (document.getElementById('roomPass') || {}).value || '' });
    });

    $('#joinCode').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') $('#btnJoinCode').click();
    });

    $('#btnFriendCancel').addEventListener('click', () => {
      el.friendModal.hidden = true;
    });

    $('#dailyCard').addEventListener('click', async () => {
      if (!S.profile) return;
      if (S.profile.daily && S.profile.daily.last === todayUtc()) {
        toast('Сегодняшний бонус уже получен', 'info');
        return;
      }
      adOverlay(true);
      await new Promise((resolve) => setTimeout(resolve, 5000));
      adOverlay(false);
      wsSend({ t: 'daily' });
    });

    $('#btnInvite').addEventListener('click', () => showScreen('invite'));

    $('#btnShareInvite').addEventListener('click', () => {
      if (!S.profile) return;
      const link = buildLink(`ref_${S.profile.uid}`);
      shareContent('Играем в «Дурака» в MAX. Заходи по ссылке — тебе +100 монет на старт.', link);
    });

    $('#btnCopyInvite').addEventListener('click', async () => {
      if (!S.profile) return;
      await copyText(buildLink(`ref_${S.profile.uid}`));
      toast('Ссылка скопирована', 'good');
    });

    $('#btnWaitShare').addEventListener('click', () => {
      const code = S.pendingRoomCode || (S.room && S.room.code);
      if (!code) return;
      const link = buildLink(`d_${code}`);
      shareContent('Садись за стол — «Дурак» в MAX. Комната уже открыта.', link);
    });

    $('#btnWaitCopy').addEventListener('click', async () => {
      const code = S.pendingRoomCode || (S.room && S.room.code);
      if (!code) return;
      await copyText(code);
      toast(`Код ${code} скопирован`, 'good');
    });

    $('#btnWaitCancel').addEventListener('click', () => {
      el.waitModal.hidden = true;
      S.pendingRoomCode = null;
      wsSend({ t: 'leave_room' });
      S.room = null;
      showScreen('home');
    });

    $('#btnCancelQueue').addEventListener('click', () => {
      wsSend({ t: 'cancel_queue' });
    });

    $('#btnQueueBot').addEventListener('click', () => {
      el.queueModal.hidden = true;
      wsSend({ t: 'play_bot', size: S.tableSize });
    });

    $('#btnLeaveGame').addEventListener('click', openLeave);

    $('#btnLeaveCancel').addEventListener('click', () => {
      el.leaveModal.hidden = true;
    });

    $('#btnLeaveConfirm').addEventListener('click', () => {
      el.leaveModal.hidden = true;
      wsSend({ t: 'leave_room' });
      S.room = null;
      S.resultKey = null;
      S.lastMoves = -1;
      el.resultModal.hidden = true;
      showScreen('home');
    });

    $('#btnResultHome').addEventListener('click', () => {
      el.resultModal.hidden = true;
      if (S.room) wsSend({ t: 'leave_room' });
      S.room = null;
      S.resultKey = null;
      S.lastMoves = -1;
      showScreen('home');
    });

    $('#btnRematch').addEventListener('click', () => {
      playSound('click');
      wsSend({ t: 'rematch' });
      el.resultModal.hidden = true;
      if (S.room && S.room.mode === 'bot') {
        /* server restarts instantly and sends room */
      }
    });

    $('#btnShareResult').addEventListener('click', () => {
      if (!S.room || !S.profile) return;
      const result = S.room.result;
      const me = S.room.you;
      const delta = result && result.deltas ? result.deltas[me] || 0 : 0;
      const win = result && !result.draw && result.winner === me;
      let text = 'Сыграл партию в «Дурака» в MAX. Реванш?';
      if (result && result.draw) text = 'Ничья в «Дурака» в MAX. Сыграй со мной!';
      else if (win) text = `Я обыграл соперника в «Дурака» в MAX. Рейтинг ${delta > 0 ? '+' : ''}${delta}. Сыграй со мной!`;
      shareContent(text, buildLink(`ref_${S.profile.uid}`));
    });

    $('#btnSound').addEventListener('click', () => {
      S.sound = !S.sound;
      try {
        localStorage.setItem('durak.sound', S.sound ? '1' : '0');
      } catch (err) {
        /* ignore */
      }
      el.btnSound.textContent = `Звук: ${S.sound ? 'включён' : 'выключен'}`;
      if (S.sound) playSound('click');
    });

    $('#btnEmote').addEventListener('click', () => {
      el.emoteSheet.hidden = false;
    });

    $('#btnEmoteClose').addEventListener('click', () => {
      el.emoteSheet.hidden = true;
    });

    el.emoteGrid.innerHTML = EMOTES.map((text) => (
      `<button class="emote-btn" data-emote="${esc(text)}">${esc(text)}</button>`
    )).join('');

    el.emoteGrid.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-emote]');
      if (!btn) return;
      wsSend({ t: 'emote', text: btn.dataset.emote });
      el.emoteSheet.hidden = true;
      playSound('click');
    });

    el.emoteSheet.addEventListener('click', (event) => {
      if (event.target === el.emoteSheet) el.emoteSheet.hidden = true;
    });

    el.friendModal.addEventListener('click', (event) => {
      if (event.target === el.friendModal) el.friendModal.hidden = true;
    });

    el.leaveModal.addEventListener('click', (event) => {
      if (event.target === el.leaveModal) el.leaveModal.hidden = true;
    });

    el.hand.addEventListener('click', handleHandClick);
    el.table.addEventListener('click', handleTableClick);

    el.actions.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'confirm') {
        const game = S.room && S.room.game;
        if (!game || !S.selected.length) return;
        const cardIds = S.selected.slice();
        S.selected = [];
        playSound('card');
        sendAction({ type: 'play', cardIds });
        return;
      }
      playSound('click');
      S.selected = [];
      sendAction({ type: btn.dataset.act });
    });

    document.addEventListener('click', (event) => {
      const chatTab = event.target.closest('[data-chat]');
      if (chatTab) {
        S.social.tab = 'chat';
        showScreen('social');
        renderSocial();
        return;
      }
      const shopTab = event.target.closest('[data-shop]');
      if (shopTab) {
        openShop();
        return;
      }
      const go = event.target.closest('[data-go]');
      if (go) {
        const target = go.dataset.go;
        if (target === 'game' && !S.room) return;
        if (target === 'social') S.social.tab = 'clans';
        showScreen(target);
        return;
      }
      const tab = event.target.closest('.tab');
      if (tab && tab.dataset.go) showScreen(tab.dataset.go);
    });

    el.topAvatar.addEventListener('click', () => showScreen('profile'));

    el.boardTabs.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-period]');
      if (!tab) return;
      S.boardPeriod = tab.dataset.period;
      $$('.seg', el.boardTabs).forEach((node) => node.classList.toggle('is-active', node === tab));
      requestBoard(S.boardPeriod);
    });

    el.playersList.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-invite]');
      if (!btn || btn.disabled) return;
      playSound('click');
      wsSend({ t: 'invite', to: btn.dataset.invite });
      btn.disabled = true;
      btn.textContent = 'Отправлено';
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = 'Позвать';
      }, 15000);
    });

    el.backsGrid.addEventListener('click', (event) => {
      const card = event.target.closest('[data-back-id]');
      if (!card) return;
      wsSend({ t: 'buy_back', backId: card.dataset.backId });
      playSound('click');
    });

    $('#btnRetry').addEventListener('click', () => window.location.reload());

    document.addEventListener('click', (event) => {
      if (!event.target.closest('[data-upgrade]')) return;
      playSound('click');
      wsSend({ t: 'profile_upgrade' });
    });

    window.addEventListener('online', () => {
      if (!S.connected) connect();
    });
  }

  /* ---------------- boot ---------------- */

  async function boot() {
    initConfetti();
  injectModalClose();
    try {
      S.sound = localStorage.getItem('durak.sound') !== '0';
    } catch (err) {
      S.sound = true;
    }
    await detectMax();
    bindEvents();
    renderChrome();
    connect();
    setInterval(() => {
      if (S.authed) wsSend({ t: 'ping' });
    }, 25000);
    setInterval(() => {
      if (S.screen === 'game') updateTurnTimer();
    }, 500);
  }

  window.addEventListener('error', (e) => console.log('[page error]', e.message, e.filename, e.lineno));
  window.addEventListener('unhandledrejection', (e) => console.log('[rejection]', String(e.reason)));
  boot();
})();
