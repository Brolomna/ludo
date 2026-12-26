'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const QRCode = require('qrcode');
const { Server } = require('socket.io');
const { Game, DEFAULT_SETTINGS, sanitizeSettings, POWER_FACES } = require('./src/engine.js');
const { chooseAction } = require('./src/bot.js');
const { COLORS } = require('./public/js/board.js');

const PORT = process.env.PORT || 3000;
// Optional: if set, the hidden developer console also asks for this key.
const ADMIN_KEY = process.env.ADMIN_KEY || '';

const app = express();
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/r/:code', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/healthz', (req, res) => res.send('ok'));
// Render and most hosts sit behind a proxy: trust it so the QR links use https.
app.set('trust proxy', true);
// QR code (SVG) pointing at a room's invite link, built from the host the browser used.
app.get('/qr/:code.svg', async (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) return res.status(400).send('bad code');
  const url = `${req.protocol}://${req.get('host')}/r/${code}`;
  try {
    const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#14183a', light: '#ffffff' } });
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
  } catch (err) {
    res.status(500).send('qr failed');
  }
});
// QR scanner used by browsers without the built-in BarcodeDetector.
app.get('/vendor/jsQR.js', (req, res) => res.sendFile(require.resolve('jsqr/dist/jsQR.js')));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });

const rooms = new Map();
const BOT_NAMES = ['Robo Rani', 'Captain Dice', 'Sir Hops-a-lot', 'Lady Luck', 'Turbo Tok', 'Professor Pawn'];
// Settings that are safe to change while a game is running.
const LIVE_KEYS = ['sixBonusRolls', 'threeSixesPenalty', 'captureBonusRolls', 'homeBonusRolls', 'safeSquares', 'startCapture', 'blocks', 'exactFinish', 'captureToEnterHome', 'autoMove', 'turnTimer', 'releaseOn'];

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function cleanName(name) {
  const n = String(name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 18);
  return n || 'Player';
}

/** Rough time the clients need to animate a batch of events. */
function animMs(events) {
  let ms = 0;
  for (const e of events) {
    if (e.type === 'roll') ms += 800;
    else if (e.type === 'move') ms += 120 + e.path.length * 170 + (e.captures.length ? 750 : 0);
    else if (e.type === 'swap') ms += 800;
    else if (e.type === 'home') ms += 400;
    else if (e.type === 'penalty' || e.type === 'nomove') ms += e.sent ? 1450 : 700;
    else if (e.type === 'finish') ms += 1200;
  }
  return ms;
}

class Room {
  constructor(code, hostId) {
    this.code = code;
    this.hostId = hostId;
    this.players = []; // {id, name, color, connected, isBot, sockets:Set}
    this.settings = { ...DEFAULT_SETTINGS };
    this.game = null;
    this.timer = null;
    this.deadline = null;
    this.timerTotal = 0;
    this.busyUntil = 0;
    this.lastActive = Date.now();
    this.hostGoneTimer = null;
  }

  get host() { return this.players.find((p) => p.id === this.hostId); }
  player(id) { return this.players.find((p) => p.id === id); }
  byColor(color) { return this.players.find((p) => p.color === color); }
  freeColors() { return COLORS.filter((c) => !this.byColor(c)); }

  publicState() {
    let timer = null;
    if (this.deadline) timer = { ms: Math.max(0, this.deadline - Date.now()), total: this.timerTotal };
    return {
      code: this.code,
      hostId: this.hostId,
      settings: this.settings,
      adminKeyRequired: !!ADMIN_KEY,
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, connected: p.connected, isBot: p.isBot })),
      game: this.game ? this.game.toJSON() : null,
      timer,
    };
  }

  devState() {
    if (!this.game) return { forced: [], forcedPower: [] };
    return { forced: this.game.forced, forcedPower: this.game.forcedPower };
  }

  broadcast(events) {
    if (events && events.length) io.to(this.code).emit('events', events);
    io.to(this.code).emit('state', this.publicState());
    io.to(this.code + ':dev').emit('devState', this.devState());
  }

  toast(msg, kind = 'info') {
    io.to(this.code).emit('toast', { msg, kind });
  }

  // ---------- game flow ----------
  start() {
    const colors = this.players.filter((p) => p.color).map((p) => p.color);
    if (colors.length < 2) throw new Error('Need at least 2 players (add a bot?)');
    this.game = new Game(colors, this.settings);
    this.busyUntil = 0;
    this.broadcast([{ type: 'start' }, { type: 'turn', color: this.game.turn }]);
    this.schedule();
  }

  act(color, fn) {
    if (!this.game) throw new Error('No game running');
    const events = fn(this.game);
    this.busyUntil = Math.max(Date.now(), this.busyUntil) + animMs(events);
    this.broadcast(events);
    this.schedule();
    return events;
  }

  playerAction(pid, action) {
    const p = this.player(pid);
    if (!p || !p.color) throw new Error('You are watching this game');
    const g = this.game;
    if (!g) throw new Error('No game running');
    if (g.turn !== p.color) throw new Error('Not your turn');
    this.runAction(p.color, action);
  }

  runAction(color, a) {
    this.act(color, (g) => {
      switch (a.type) {
        case 'roll': return g.roll(color);
        case 'move': return g.move(color, Number(a.idx), { double: !!a.double });
        case 'rescue': return g.rescue(color);
        case 'swap': return g.swap(color, Number(a.idx), a.tColor, Number(a.tIdx));
        default: throw new Error('Unknown action');
      }
    });
  }

  clearTimer() {
    clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  /** Arrange automatic actions: bots, auto-move, disconnected players, turn timer. */
  schedule() {
    this.clearTimer();
    const g = this.game;
    if (!g || (g.phase !== 'roll' && g.phase !== 'move')) return;
    const p = this.byColor(g.turn);
    const wait = Math.max(0, this.busyUntil - Date.now());
    const later = (ms, fn) => {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.deadline = null;
        try { fn(); } catch (err) { console.error('auto action failed', err.message); }
      }, wait + ms);
    };

    if (!p || p.isBot) {
      later(g.phase === 'roll' ? 450 : 350, () => this.autoAct());
      return;
    }
    if (g.phase === 'move' && this.settings.autoMove) {
      const o = g.options();
      const froms = new Set(o.moves.map((m) => m.from));
      if (froms.size === 1 && !o.doubleMoves.length && !o.rescue && !o.swap) {
        const idx = o.moves[0].idx;
        later(250, () => this.runAction(g.turn, { type: 'move', idx }));
        return;
      }
    }
    if (!p.connected) {
      later(4000, () => this.autoAct());
      return;
    }
    if (this.settings.turnTimer > 0) {
      const ms = this.settings.turnTimer * 1000;
      this.timerTotal = ms;
      later(ms, () => this.autoAct());
      this.deadline = Date.now() + wait + ms;
    }
  }

  autoAct() {
    const g = this.game;
    if (!g || (g.phase !== 'roll' && g.phase !== 'move')) return;
    const action = chooseAction(g);
    if (action) this.runAction(g.turn, action);
  }

  backToLobby() {
    this.clearTimer();
    this.game = null;
    this.broadcast([{ type: 'lobby' }]);
  }

  removePlayer(pid) {
    const p = this.player(pid);
    if (!p) return;
    this.players = this.players.filter((x) => x !== p);
    if (this.game && p.color && this.game.order.includes(p.color)) {
      const events = this.game.removeColor(p.color);
      this.broadcast(events);
      this.schedule();
    }
    for (const sid of p.sockets || []) {
      const s = io.sockets.sockets.get(sid);
      if (s) { s.leave(this.code); s.leave(this.code + ':dev'); s.emit('kicked'); s.data.code = null; }
    }
    if (pid === this.hostId) this.pickNewHost();
  }

  pickNewHost() {
    const next = this.players.find((p) => !p.isBot && p.connected) || this.players.find((p) => !p.isBot);
    if (next) {
      this.hostId = next.id;
      this.toast(next.name + ' is now the host');
    }
  }
}

// ---------- sockets ----------
function roomOf(socket) {
  const code = socket.data.code;
  return code ? rooms.get(code) : null;
}

function requireHost(socket, room) {
  if (!room || room.hostId !== socket.data.pid) throw new Error('Only the host can do that');
}

function requireDev(socket, room) {
  requireHost(socket, room);
  if (ADMIN_KEY && socket.data.devKey !== ADMIN_KEY) throw new Error('nope');
}

function attach(socket, room, player) {
  socket.data.code = room.code;
  socket.join(room.code);
  player.sockets = player.sockets || new Set();
  player.sockets.add(socket.id);
  player.connected = true;
  if (room.hostId === player.id) clearTimeout(room.hostGoneTimer);
  room.lastActive = Date.now();
}

io.on('connection', (socket) => {
  const on = (name, handler) => {
    socket.on(name, (data = {}, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      try {
        const res = handler(data || {});
        reply({ ok: true, ...(res || {}) });
      } catch (err) {
        reply({ ok: false, error: err.message });
      }
    });
  };

  on('peek', ({ code }) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return { exists: false };
    return {
      exists: true,
      inGame: !!room.game,
      freeColors: room.freeColors(),
      players: room.players.map((p) => ({ name: p.name, color: p.color })),
    };
  });

  on('create', ({ pid, name, color }) => {
    if (!pid) throw new Error('Missing player id');
    const code = makeCode();
    const room = new Room(code, String(pid));
    rooms.set(code, room);
    const player = { id: String(pid), name: cleanName(name), color: COLORS.includes(color) ? color : 'red', connected: true, isBot: false };
    room.players.push(player);
    socket.data.pid = player.id;
    attach(socket, room, player);
    room.broadcast();
    return { code };
  });

  on('join', ({ pid, code, name, color }) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) throw new Error('Room not found. Ask the host for a new link.');
    if (!pid) throw new Error('Missing player id');
    socket.data.pid = String(pid);
    let player = room.player(String(pid));
    if (!player) {
      let c = null;
      if (!room.game) {
        const free = room.freeColors();
        c = free.includes(color) ? color : free[0] || null;
      }
      player = { id: String(pid), name: cleanName(name), color: c, connected: true, isBot: false };
      room.players.push(player);
      if (!c) room.toast(player.name + ' joined as a spectator');
      else room.toast(player.name + ' joined');
    } else if (name) {
      player.name = cleanName(name);
    }
    attach(socket, room, player);
    room.broadcast();
    room.schedule();
    return { code: room.code };
  });

  on('leave', () => {
    const room = roomOf(socket);
    if (!room) return;
    room.removePlayer(socket.data.pid);
    room.broadcast();
  });

  on('setColor', ({ color }) => {
    const room = roomOf(socket);
    if (!room) throw new Error('Not in a room');
    if (room.game) throw new Error('Colours are locked while the game runs');
    if (!COLORS.includes(color)) throw new Error('Unknown colour');
    if (room.byColor(color)) throw new Error('That colour is taken');
    room.player(socket.data.pid).color = color;
    room.broadcast();
  });

  on('settings', ({ settings }) => {
    const room = roomOf(socket);
    requireHost(socket, room);
    if (room.game) {
      const live = {};
      for (const k of LIVE_KEYS) if (k in settings) live[k] = settings[k];
      room.settings = sanitizeSettings(live, room.settings);
      room.game.settings = sanitizeSettings(live, room.game.settings);
      room.schedule();
    } else {
      room.settings = sanitizeSettings(settings, room.settings);
    }
    room.broadcast();
  });

  on('addBot', () => {
    const room = roomOf(socket);
    requireHost(socket, room);
    if (room.game) throw new Error('Add bots before starting');
    const color = room.freeColors()[0];
    if (!color) throw new Error('All four colours are taken');
    const used = new Set(room.players.map((p) => p.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot';
    room.players.push({ id: 'bot-' + Math.random().toString(36).slice(2, 8), name, color, connected: true, isBot: true });
    room.broadcast();
  });

  on('kick', ({ pid }) => {
    const room = roomOf(socket);
    requireHost(socket, room);
    if (pid === room.hostId) throw new Error('You cannot kick yourself');
    room.removePlayer(pid);
    room.broadcast();
  });

  on('start', () => {
    const room = roomOf(socket);
    requireHost(socket, room);
    if (room.game && room.game.phase !== 'over') throw new Error('Game already running');
    room.start();
  });

  for (const type of ['roll', 'move', 'rescue', 'swap']) {
    on(type, (data) => {
      const room = roomOf(socket);
      if (!room) throw new Error('Not in a room');
      room.playerAction(socket.data.pid, { ...data, type });
    });
  }

  on('continue', () => {
    const room = roomOf(socket);
    requireHost(socket, room);
    room.act(null, (g) => g.hostContinue());
  });

  on('end', () => {
    const room = roomOf(socket);
    requireHost(socket, room);
    if (!room.game) throw new Error('No game running');
    room.clearTimer();
    room.act(null, (g) => g.hostEnd());
  });

  on('lobby', () => {
    const room = roomOf(socket);
    requireHost(socket, room);
    room.backToLobby();
  });

  on('react', ({ emoji }) => {
    const room = roomOf(socket);
    if (!room) return;
    const allowed = ['😂', '😡', '😎', '🔥', '😭', '👏', '🙏', '💀'];
    if (!allowed.includes(emoji)) return;
    const now = Date.now();
    if (socket.data.lastReact && now - socket.data.lastReact < 700) return;
    socket.data.lastReact = now;
    const p = room.player(socket.data.pid);
    io.to(room.code).emit('react', { emoji, color: p && p.color, name: p && p.name });
  });

  // ---------- hidden developer console (host only) ----------
  on('devAuth', ({ key }) => {
    const room = roomOf(socket);
    requireHost(socket, room);
    if (ADMIN_KEY && key !== ADMIN_KEY) throw new Error('Wrong key');
    socket.data.devKey = key || '';
    socket.join(room.code + ':dev');
    socket.emit('devState', room.devState());
    return { faces: POWER_FACES };
  });

  on('dev', (d) => {
    const room = roomOf(socket);
    requireDev(socket, room);
    const g = room.game;
    const needGame = () => { if (!g) throw new Error('Start a game first'); };
    switch (d.op) {
      case 'queue': {
        needGame();
        const value = Math.round(Number(d.value));
        const times = Math.min(50, Math.max(1, Math.round(Number(d.times) || 1)));
        if (!(value >= 1 && value <= 6)) throw new Error('Dice value must be 1-6');
        const color = COLORS.includes(d.color) ? d.color : null;
        for (let i = 0; i < times; i++) g.forced.push({ value, color });
        break;
      }
      case 'unqueue': needGame(); g.forced.splice(Number(d.index), 1); break;
      case 'clearQueue': needGame(); g.forced = []; g.forcedPower = []; break;
      case 'power': {
        needGame();
        if (!POWER_FACES.includes(d.face)) throw new Error('Unknown face');
        g.forcedPower.push(d.face);
        break;
      }
      case 'place': needGame(); room.act(null, (gm) => gm.devPlace(d.color, Number(d.idx), d.p)); break;
      case 'turn': needGame(); room.act(null, (gm) => gm.devSetTurn(d.color)); break;
      case 'assign': {
        // give player `pid` colour `color`; swap with whoever had it
        const p = room.player(d.pid);
        if (!p) throw new Error('No such player');
        if (!COLORS.includes(d.color)) throw new Error('Unknown colour');
        if (p.color === d.color) break;
        const other = room.byColor(d.color);
        if (g && g.phase !== 'over') {
          if (!p.color) throw new Error('Spectators cannot take a colour mid-game');
          const mapping = { [p.color]: d.color };
          if (other || g.order.includes(d.color)) mapping[d.color] = p.color;
          g.remapColors(mapping);
        }
        if (other) other.color = p.color;
        p.color = d.color;
        room.toast(p.name + ' is now ' + d.color + (other ? ', ' + other.name + ' is ' + other.color : ''));
        room.broadcast([{ type: 'recolor' }]);
        room.schedule();
        break;
      }
      default: throw new Error('Unknown dev op');
    }
    room.broadcast();
  });

  socket.on('disconnect', () => {
    const room = roomOf(socket);
    if (!room) return;
    const p = room.player(socket.data.pid);
    if (!p) return;
    p.sockets && p.sockets.delete(socket.id);
    if (p.sockets && p.sockets.size) return;
    p.connected = false;
    room.lastActive = Date.now();
    if (p.id === room.hostId) {
      room.hostGoneTimer = setTimeout(() => {
        const h = room.host;
        if (h && !h.connected && room.players.some((x) => !x.isBot && x.connected)) room.pickNewHost();
        room.broadcast();
      }, 90 * 1000);
    }
    room.broadcast();
    room.schedule();
  });
});

// Forget rooms nobody has been in for a while.
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.players.some((p) => !p.isBot && p.connected);
    if (!anyone && now - room.lastActive > 30 * 60 * 1000) {
      room.clearTimer();
      rooms.delete(code);
    }
  }
}, 60 * 1000).unref();

server.listen(PORT, () => console.log('Ludo server on http://localhost:' + PORT + (ADMIN_KEY ? ' (dev console key required)' : '')));
