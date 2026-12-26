(() => {
  'use strict';
  const B = window.LudoBoard;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const COLORS = B.COLORS;
  const CNAME = { red: 'Red', green: 'Green', yellow: 'Yellow', blue: 'Blue' };
  const HEX = { red: '#e94b4b', green: '#2fb36b', yellow: '#f6c026', blue: '#3b82f6' };
  const cvar = (c) => `--c: var(--${c}); --cd: var(--${c}-d);`;
  const POWER = {
    double: { icon: '×2', name: 'Double', desc: 'You may move double the number.' },
    shield: { icon: '🛡️', name: 'Shield', desc: 'The token you move can’t be captured until your next turn.' },
    extra: { icon: '🎲', name: 'Extra roll', desc: 'You roll again after this move.' },
    swap: { icon: '🔄', name: 'Swap', desc: 'Instead of moving, you may swap a token with an opponent’s.' },
    rescue: { icon: '🛟', name: 'Rescue', desc: 'Instead of moving, you may bring a token out of your yard.' },
    blank: { icon: '–', name: 'Blank', desc: 'No power this roll.' },
  };
  const FACE_ORDER = ['double', 'shield', 'extra', 'swap', 'rescue', 'blank'];
  const REACTIONS = ['😂', '😡', '😎', '🔥', '😭', '👏', '🙏', '💀'];
  const MEDALS = ['🥇', '🥈', '🥉', '4️⃣'];
  const ORD = ['1st', '2nd', '3rd', '4th'];

  // ---------- identity ----------
  let pid = localStorage.getItem('ludo.pid');
  if (!pid) {
    pid = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
    localStorage.setItem('ludo.pid', pid);
  }

  const S = {
    code: null,
    room: null,
    shown: null,        // token positions currently drawn
    pickColor: localStorage.getItem('ludo.color') || 'red',
    double: false,
    swapMode: false,
    swapPick: null,
    interactKey: null,
    log: [],
    celebratedKey: null,
    devOpen: false,
    devState: { forced: [], forcedPower: [] },
    devKey: sessionStorage.getItem('ludo.devKey') || '',
    peek: null,
    settingsKey: null,
    rulesKey: null,
    spin: { x: 0, y: 0 },
    pspin: { x: 0, y: 0 },
  };

  const socket = io({ transports: ['websocket', 'polling'] });

  function send(ev, data = {}) {
    return new Promise((res) => {
      socket.emit(ev, data, (r) => {
        if (r && !r.ok && r.error) { toast(r.error, 'error'); Sound.error(); }
        res(r || {});
      });
    });
  }

  // ---------- helpers ----------
  const room = () => S.room;
  const game = () => S.room && S.room.game;
  const me = () => S.room && S.room.players.find((p) => p.id === pid);
  const isHost = () => S.room && S.room.hostId === pid;
  const myColor = () => (me() || {}).color;
  const playerOf = (color) => S.room && S.room.players.find((p) => p.color === color);
  const nameOf = (color) => { const p = playerOf(color); return p ? p.name : CNAME[color]; };
  const PARTNER = { red: 'yellow', yellow: 'red', green: 'blue', blue: 'green' };
  const teamsOn = () => !!(S.room && (S.room.game ? S.room.game.teams : S.room.settings.teams));
  const teamName = (c) => (c === 'red' || c === 'yellow' ? 'Red & Yellow' : 'Green & Blue');
  /** Colour whose tokens I move right now (my partner's once mine are all home). */
  const moveColor = () => { const g = game(); return g && isMyTurn() && g.mover ? g.mover : myColor(); };
  const isMyTurn = () => { const g = game(); return !!g && g.turn === myColor() && (g.phase === 'roll' || g.phase === 'move'); };

  function toast(msg, kind = 'info', color) {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    if (color) t.style.cssText = cvar(color);
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 3000);
  }

  function codeFromUrl() {
    const m = location.pathname.match(/\/r\/([A-Za-z0-9]{4,8})/);
    if (m) return m[1].toUpperCase();
    const q = new URLSearchParams(location.search).get('room');
    return q ? q.toUpperCase() : null;
  }
  const inviteUrl = (code) => location.origin + '/r/' + code;

  function showScreen(id) {
    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    document.body.dataset.screen = id;
  }

  // ======================================================================
  // HOME / JOIN
  // ======================================================================
  const nameInput = $('#name-input');
  nameInput.value = localStorage.getItem('ludo.name') || '';

  function renderColorPick(free) {
    const box = $('#color-pick');
    const allowed = free || COLORS;
    if (!allowed.includes(S.pickColor)) S.pickColor = allowed[0] || 'red';
    box.innerHTML = COLORS.map((c) => {
      const taken = !allowed.includes(c);
      const who = taken && S.peek ? (S.peek.players.find((p) => p.color === c) || {}).name : '';
      return `<button class="color-opt ${c === S.pickColor ? 'sel' : ''}" data-c="${c}" style="${cvar(c)}" ${taken ? 'disabled' : ''}>
        ${CNAME[c]}${taken ? `<small>${esc(who || 'taken')}</small>` : ''}</button>`;
    }).join('');
  }
  $('#color-pick').addEventListener('click', (e) => {
    const b = e.target.closest('.color-opt');
    if (!b || b.disabled) return;
    S.pickColor = b.dataset.c;
    localStorage.setItem('ludo.color', S.pickColor);
    Sound.click();
    renderColorPick(S.peek && S.peek.exists ? S.peek.freeColors : null);
  });

  function setJoinMode(code, peek) {
    S.peek = peek;
    const info = $('#join-info');
    if (code && peek && peek.exists) {
      $('#hero-title').innerHTML = 'Join <span>' + esc(code) + '</span>';
      $('#hero-sub').textContent = peek.inGame ? 'A game is already running. You can join and watch.' : 'Your friends are waiting. Enter your name and pick a colour.';
      info.hidden = !peek.players.length;
      info.innerHTML = '<b>In the room</b><div class="who">' + peek.players.map((p) =>
        `<span class="pill">${p.color ? `<i class="dot" style="${cvar(p.color)}"></i>` : '👀'} ${esc(p.name)}</span>`).join('') + '</div>';
      $('#primary-btn').textContent = peek.inGame ? 'Join & watch' : 'Join game';
      $('#primary-btn').dataset.mode = 'join';
      $('#primary-btn').dataset.code = code;
      $('#join-code-row').hidden = true;
      renderColorPick(peek.inGame ? COLORS : peek.freeColors);
      $('#color-field').hidden = !!peek.inGame;
    } else {
      $('#hero-title').innerHTML = 'Ludo <span>Party</span>';
      $('#hero-sub').textContent = 'Roll, race and capture with up to 4 friends. No sign-up. Just share the link.';
      info.hidden = true;
      $('#primary-btn').textContent = 'Create a room';
      $('#primary-btn').dataset.mode = 'create';
      $('#join-code-row').hidden = false;
      $('#color-field').hidden = false;
      renderColorPick(null);
    }
  }

  async function enterRoom(code) {
    S.code = code;
    localStorage.setItem('ludo.joined.' + code, '1');
    history.replaceState(null, '', '/r/' + code);
  }

  $('#primary-btn').addEventListener('click', async () => {
    Sound.unlock();
    const name = nameInput.value.trim();
    if (!name) { $('#home-error').textContent = 'Please enter your name first.'; nameInput.focus(); return; }
    localStorage.setItem('ludo.name', name);
    $('#home-error').textContent = '';
    const mode = $('#primary-btn').dataset.mode;
    if (mode === 'join') {
      const code = $('#primary-btn').dataset.code;
      const r = await send('join', { pid, code, name, color: S.pickColor });
      if (r.ok) enterRoom(r.code);
    } else {
      const r = await send('create', { pid, name, color: S.pickColor });
      if (r.ok) enterRoom(r.code);
    }
  });
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#primary-btn').click(); });

  async function tryCode(code) {
    code = (code || '').trim().toUpperCase();
    if (!code) return;
    const peek = await send('peek', { code });
    if (!peek.exists) { $('#home-error').textContent = 'No room with code ' + code + '.'; return; }
    history.replaceState(null, '', '/r/' + code);
    setJoinMode(code, peek);
  }
  $('#join-code-btn').addEventListener('click', () => tryCode($('#code-input').value));
  $('#code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryCode(e.target.value); });

  // ======================================================================
  // TOP BAR
  // ======================================================================
  function renderTopbar() {
    const inRoom = !!S.room;
    $('#room-chip').hidden = !inRoom;
    $('#leave-btn').hidden = !inRoom;
    $('#rules-btn').hidden = !(inRoom && game());
    if (inRoom) $('#room-chip-code').textContent = S.room.code;
  }
  $('#sound-btn').textContent = Sound.muted ? '🔇' : '🔊';
  $('#sound-btn').addEventListener('click', () => { $('#sound-btn').textContent = Sound.toggle() ? '🔇' : '🔊'; });
  $('#room-chip').addEventListener('click', () => openQr());
  $('#leave-btn').addEventListener('click', async () => {
    if (!confirm('Leave this room?')) return;
    await send('leave');
    localStorage.removeItem('ludo.joined.' + S.code);
    location.href = '/';
  });
  $('#rules-btn').addEventListener('click', () => { $('#rules-ov').hidden = false; S.rulesKey = null; renderRules(); });
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) $('#' + c.dataset.close).hidden = true;
    if (e.target.id === 'rules-ov') e.target.hidden = true;
  });

  async function copyLink() {
    const url = inviteUrl(S.room.code);
    try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); }
    catch { prompt('Copy this link:', url); }
  }

  // ======================================================================
  // SETTINGS UI (lobby + rules modal)
  // ======================================================================
  const SET_UI = [
    { key: 'teams', label: '👥 2v2 Teams', hint: 'Red + Yellow vs Green + Blue. Partners can’t capture each other, finished players roll for their partner, and both partners home wins.' },
    { group: 'Starting' },
    { key: 'tokensPerPlayer', label: 'Tokens per player', options: [[4, '4 (classic)'], [3, '3'], [2, '2 (quick)'], [1, '1 (blitz)']] },
    { key: 'releaseOn', label: 'Leave the yard on', options: [['six', '6 only'], ['six_one', '6 or 1'], ['five_six', '5 or 6'], ['any', 'Any number']] },
    { key: 'startWithTokenOut', label: 'Start with one token already out' },
    { group: 'Bonus rolls' },
    { key: 'sixBonusRolls', label: 'Rolling a 6 gives', options: [[0, 'Nothing extra'], [1, '+1 roll'], [2, '+2 rolls'], [3, '+3 rolls']] },
    { key: 'threeSixesPenalty', label: 'Three 6s in a row', hint: 'On the third 6 in a row. “Best token home” loses the turn and sends your most advanced token back to the yard', options: [['off', 'No penalty'], ['lose_turn', 'Lose turn'], ['send_home', 'Best token home']] },
    { key: 'captureBonusRolls', label: 'Capturing a token gives', options: [[0, 'Nothing extra'], [1, '+1 roll'], [2, '+2 rolls'], [3, '+3 rolls']] },
    { key: 'homeBonusRolls', label: 'Getting a token home gives', options: [[0, 'Nothing extra'], [1, '+1 roll'], [2, '+2 rolls'], [3, '+3 rolls']] },
    { group: 'Board' },
    { key: 'safeSquares', label: 'Safe squares', hint: 'No captures on ⭐ stars and start squares' },
    { key: 'startCapture', label: 'Coming out captures', hint: 'Releasing a token kicks opponents off your start square' },
    { key: 'blocks', label: 'Blockades', hint: 'Two of your tokens on one square can’t be passed' },
    { key: 'exactFinish', label: 'Exact roll to finish', hint: 'Off: any roll that reaches the centre counts' },
    { key: 'captureToEnterHome', label: 'Capture before going home', hint: 'Tokens keep lapping until you’ve captured once' },
    { group: 'Pace' },
    { key: 'autoMove', label: 'Auto-move single options' },
    { key: 'turnTimer', label: 'Turn timer', options: [[0, 'Off'], [15, '15 seconds'], [30, '30 seconds'], [60, '60 seconds']] },
  ];
  const LIVE_KEYS = ['sixBonusRolls', 'threeSixesPenalty', 'captureBonusRolls', 'homeBonusRolls', 'safeSquares', 'startCapture', 'blocks', 'exactFinish', 'captureToEnterHome', 'autoMove', 'turnTimer', 'releaseOn'];
  const PRESETS = {
    'Classic': { mode: 'classic', tokensPerPlayer: 4, startWithTokenOut: false, releaseOn: 'six', sixBonusRolls: 1, threeSixesPenalty: 'lose_turn', captureBonusRolls: 1, homeBonusRolls: 1, safeSquares: true, startCapture: false, blocks: false, exactFinish: true, captureToEnterHome: false },
    'Quick ⚡': { tokensPerPlayer: 2, startWithTokenOut: true, releaseOn: 'six_one', exactFinish: false, sixBonusRolls: 1, captureBonusRolls: 1, homeBonusRolls: 1 },
    'Cut-throat 🔪': { releaseOn: 'six', captureBonusRolls: 2, startCapture: true, safeSquares: false, captureToEnterHome: true, blocks: false },
    'Chill 🌴': { releaseOn: 'any', threeSixesPenalty: 'off', safeSquares: true, blocks: false, captureToEnterHome: false, exactFinish: false },
    '2v2 Teams 👥': { teams: true, blocks: true, captureBonusRolls: 1, safeSquares: true },
    'Fortress 🧱': { blocks: true, safeSquares: true, startCapture: false, captureBonusRolls: 1 },
  };

  function settingsHtml(s, editable, inGame) {
    let h = '';
    if (!inGame) {
      h += `<div class="modes">
        <button class="mode ${s.mode === 'classic' ? 'sel' : ''}" data-mode="classic" ${editable ? '' : 'disabled'}><span class="mi">🎲</span><b>Classic</b><span>The game you know, with your house rules.</span></button>
        <button class="mode ${s.mode === 'power' ? 'sel' : ''}" data-mode="power" ${editable ? '' : 'disabled'}><span class="mi">⚡</span><b>Power Dice</b><span>A second dice gives powers: ×2, Shield, Extra roll, Swap, Rescue.</span></button>
      </div>`;
      if (editable) h += '<div class="presets">' + Object.keys(PRESETS).map((k) => `<button data-preset="${esc(k)}">${esc(k)}</button>`).join('') + '</div>';
    } else {
      h += `<p class="hint">Mode: <b>${s.mode === 'power' ? '⚡ Power Dice' : '🎲 Classic'}</b>${s.teams ? ' · <b>👥 2v2 Teams</b>' : ''} · ${s.tokensPerPlayer} tokens each</p>`;
    }
    for (const it of SET_UI) {
      if (it.group) { h += `<div class="set-group">${it.group}</div>`; continue; }
      const live = LIVE_KEYS.includes(it.key);
      if (inGame && !live) continue;
      const dis = editable && (!inGame || live) ? '' : 'disabled';
      const v = s[it.key];
      const label = `<label>${esc(it.label)}${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</label>`;
      if (it.options) {
        h += `<div class="set-row">${label}<select data-key="${it.key}" ${dis}>${it.options.map(([ov, ol]) => `<option value="${ov}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select></div>`;
      } else {
        h += `<div class="set-row">${label}<label class="switch"><input type="checkbox" data-key="${it.key}" ${v ? 'checked' : ''} ${dis}><span></span></label></div>`;
      }
    }
    return h;
  }

  function bindSettings(box) {
    box.onchange = (e) => {
      const el = e.target;
      const key = el.dataset.key;
      if (!key) return;
      let val = el.type === 'checkbox' ? el.checked : el.value;
      if (el.tagName === 'SELECT' && /^\d+$/.test(val)) val = Number(val);
      Sound.click();
      send('settings', { settings: { [key]: val } });
    };
    box.onclick = (e) => {
      const m = e.target.closest('[data-mode]');
      if (m && !m.disabled) { Sound.click(); send('settings', { settings: { mode: m.dataset.mode } }); }
      const p = e.target.closest('[data-preset]');
      if (p) { Sound.click(); send('settings', { settings: PRESETS[p.dataset.preset] }); toast(p.dataset.preset + ' rules loaded'); }
    };
  }
  bindSettings($('#lobby-settings'));
  bindSettings($('#rules-settings'));
  $('#end-now').addEventListener('click', () => {
    if (!confirm('End the game for everyone and show the standings?')) return;
    $('#rules-ov').hidden = true;
    send('end');
  });

  function renderRules() {
    if ($('#rules-ov').hidden || !S.room) return;
    const key = JSON.stringify([S.room.settings, isHost(), !!game()]);
    if (key === S.rulesKey) return;
    S.rulesKey = key;
    $('#rules-hint').textContent = isHost() ? 'As host you can change these mid-game. Changes apply from the next move.' : 'Only the host can change the rules.';
    $('#rules-settings').innerHTML = settingsHtml(S.room.settings, isHost(), !!game());
    $('#host-tools').hidden = !(isHost() && game() && game().phase !== 'over');
  }

  // ======================================================================
  // LOBBY
  // ======================================================================
  function renderLobby() {
    const r = S.room;
    $('#lobby-code').textContent = r.code;
    $('#invite-link').value = inviteUrl(r.code);
    const qrSrc = '/qr/' + r.code + '.svg';
    if ($('#lobby-qr-img').getAttribute('src') !== qrSrc) $('#lobby-qr-img').src = qrSrc;
    $('#share-link').hidden = !navigator.share;
    const seated = r.players.filter((p) => p.color);
    $('#seat-count').textContent = seated.length + ' / 4';
    $('#seats').innerHTML = COLORS.map((c) => {
      const p = playerOf(c);
      if (!p) {
        return `<button class="seat open" data-take="${c}" style="${cvar(c)}"><div class="seat-color">${CNAME[c]}${r.settings.teams ? ' · 👥 ' + teamName(c) : ''}</div><div class="seat-name">Open seat</div><div class="tags"><span class="tag">${me() && me().color ? 'Tap to switch here' : 'Tap to sit here'}</span></div></button>`;
      }
      const tags = [];
      if (r.settings.teams) tags.push('👥 ' + teamName(c));
      if (p.id === r.hostId) tags.push('👑 Host');
      if (p.isBot) tags.push('🤖 Bot');
      if (p.id === pid) tags.push('You');
      if (!p.connected) tags.push('Offline');
      const kick = isHost() && p.id !== pid ? `<button class="kick" data-kick="${esc(p.id)}" title="Remove">✕</button>` : '';
      return `<div class="seat ${p.id === pid ? 'me' : ''} ${p.connected ? '' : 'offline'}" style="${cvar(c)}"><div class="seat-color">${CNAME[c]}</div><div class="seat-name">${esc(p.name)}</div><div class="tags">${tags.map((t) => `<span class="tag">${t}</span>`).join('')}</div>${kick}</div>`;
    }).join('');
    const specs = r.players.filter((p) => !p.color);
    $('#spectators').innerHTML = specs.length ? '👀 Watching: ' + specs.map((p) => esc(p.name)).join(', ') : '';
    const host = isHost();
    $('#add-bot').hidden = !host || seated.length >= 4;
    $('#start-btn').hidden = !host;
    const need = r.settings.teams ? 4 : 2;
    $('#start-btn').disabled = seated.length < need;
    const hostP = r.players.find((p) => p.id === r.hostId);
    $('#lobby-hint').textContent = host
      ? (seated.length < need ? (r.settings.teams ? '2v2 Teams needs all four seats filled. Share the link or add bots. Your partner sits opposite you.' : 'Share the link, or add a bot. You need at least 2 players.') : 'Everyone in? Hit start!')
      : 'Waiting for ' + (hostP ? hostP.name : 'the host') + ' to start the game…';
    $('.lobby-actions').hidden = !host;
    const key = JSON.stringify([r.settings, host]);
    if (key !== S.settingsKey) {
      S.settingsKey = key;
      $('#lobby-settings').innerHTML = settingsHtml(r.settings, host, false) + (host ? '' : '<p class="hint">Only the host can change these.</p>');
    }
  }
  $('#seats').addEventListener('click', (e) => {
    const k = e.target.closest('[data-kick]');
    if (k) { const p = S.room.players.find((x) => x.id === k.dataset.kick); if (confirm('Remove ' + (p ? p.name : 'player') + '?')) send('kick', { pid: k.dataset.kick }); return; }
    const t = e.target.closest('[data-take]');
    if (t) { Sound.click(); send('setColor', { color: t.dataset.take }); }
  });
  $('#copy-link').addEventListener('click', copyLink);
  $('#lobby-qr').addEventListener('click', () => openQr());
  $('#qr-full-btn').addEventListener('click', () => openQr());
  $('#share-link').addEventListener('click', () => navigator.share({ title: 'Ludo Party', text: 'Join my Ludo game!', url: inviteUrl(S.room.code) }).catch(() => {}));
  $('#add-bot').addEventListener('click', () => { Sound.click(); send('addBot'); });
  $('#start-btn').addEventListener('click', () => { Sound.unlock(); send('start'); });

  // ======================================================================
  // BOARD
  // ======================================================================
  const boardEl = $('#board');
  const tokensEl = $('#tokens');

  function star(cx, cy, r, fill) {
    let pts = '';
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rr = i % 2 ? r * 0.45 : r;
      pts += (cx + Math.cos(a) * rr).toFixed(3) + ',' + (cy + Math.sin(a) * rr).toFixed(3) + ' ';
    }
    return `<polygon class="star" points="${pts}" fill="${fill}"/>`;
  }

  function buildBoard() {
    let h = '<defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy=".06" stdDeviation=".06" flood-opacity=".25"/></filter></defs>';
    h += '<rect x="0" y="0" width="15" height="15" fill="#fbf6ea"/>';
    // track
    B.TRACK.forEach(([r, c], abs) => {
      const sc = COLORS.find((k) => B.OFFSET[k] === abs);
      h += `<rect x="${c + 0.05}" y="${r + 0.05}" width=".9" height=".9" rx=".16" fill="${sc ? `var(--${sc})` : '#ffffff'}" stroke="rgba(0,0,0,.08)" stroke-width=".03"/>`;
      if (sc) {
        // arrow showing direction of travel
        const dir = { red: 0, green: 90, yellow: 180, blue: 270 }[sc];
        h += `<g transform="translate(${c + 0.5} ${r + 0.5}) rotate(${dir})"><path d="M-.22 -.18 L.18 0 L-.22 .18 Z" fill="#fff" opacity=".9"/></g>`;
      } else if (B.SAFE_ABS.includes(abs)) {
        h += star(c + 0.5, r + 0.5, 0.33, '#c9c2ad');
      }
    });
    // home columns
    for (const col of COLORS) {
      B.HOME_COL[col].forEach(([r, c]) => {
        h += `<rect x="${c + 0.05}" y="${r + 0.05}" width=".9" height=".9" rx=".16" fill="var(--${col})" stroke="rgba(0,0,0,.08)" stroke-width=".03"/>`;
      });
    }
    // yards
    for (const col of COLORS) {
      const [oy, ox] = B.YARD_ORIGIN[col];
      h += `<g class="yard" data-color="${col}">
        <rect class="yard-glow" x="${ox + 0.05}" y="${oy + 0.05}" width="5.9" height="5.9" rx=".6" fill="none" stroke="#fff" stroke-width=".14"/>
        <rect class="yard-bg" x="${ox + 0.2}" y="${oy + 0.2}" width="5.6" height="5.6" rx=".5" fill="var(--${col})" filter="url(#sh)"/>
        <rect x="${ox + 0.9}" y="${oy + 0.9}" width="4.2" height="4.2" rx=".5" fill="#fffdf6"/>`;
      for (const [sy, sx] of [[1.9, 1.9], [1.9, 4.1], [4.1, 1.9], [4.1, 4.1]]) {
        h += `<circle cx="${ox + sx}" cy="${oy + sy}" r=".52" fill="var(--${col}-l)" stroke="var(--${col})" stroke-width=".07" opacity=".9"/>`;
      }
      h += '</g>';
    }
    // centre
    h += '<rect x="6" y="6" width="3" height="3" fill="#fff"/>';
    h += '<polygon points="6,6 6,9 7.5,7.5" fill="var(--red)"/><polygon points="6,6 9,6 7.5,7.5" fill="var(--green)"/>';
    h += '<polygon points="9,6 9,9 7.5,7.5" fill="var(--yellow)"/><polygon points="6,9 9,9 7.5,7.5" fill="var(--blue)"/>';
    h += '<path d="M6 6 L9 9 M9 6 L6 9" stroke="rgba(255,255,255,.5)" stroke-width=".04"/>';
    h += `<circle cx="7.5" cy="7.5" r=".45" fill="#fff" opacity=".9"/>`;
    h += `<text x="7.5" y="7.68" text-anchor="middle" font-size=".5">🏠</text>`;
    $('#board-svg').innerHTML = h;
  }
  buildBoard();

  new ResizeObserver(() => {
    boardEl.style.setProperty('--cell', (boardEl.clientWidth / 15) + 'px');
  }).observe(boardEl);

  function tokenEl(color, idx) {
    return document.getElementById('tok-' + color + '-' + idx);
  }

  function ensureTokens(g) {
    const want = new Set();
    for (const c of g.order) g.tokens[c].forEach((_, i) => want.add('tok-' + c + '-' + i));
    $$('.token', tokensEl).forEach((el) => { if (!want.has(el.id)) el.remove(); });
    for (const c of g.order) {
      g.tokens[c].forEach((_, i) => {
        if (tokenEl(c, i)) return;
        const el = document.createElement('div');
        el.className = 'token ' + c;
        el.id = 'tok-' + c + '-' + i;
        el.dataset.color = c;
        el.dataset.idx = i;
        el.style.cssText = cvar(c);
        el.innerHTML = '<div class="tk"></div>';
        tokensEl.appendChild(el);
      });
    }
  }

  const STACK = {
    1: [[0, 0]],
    2: [[-0.2, -0.05], [0.2, 0.05]],
    3: [[-0.2, -0.16], [0.2, -0.16], [0, 0.2]],
    4: [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]],
  };

  function layoutTokens() {
    const g = game();
    if (!g || !S.shown) return;
    const groups = {};
    for (const c of g.order) {
      if (g.removed.includes(c) || !S.shown[c]) continue;
      S.shown[c].forEach((p, i) => {
        const k = B.cellKey(c, p, i);
        (groups[k] = groups[k] || []).push([c, i]);
      });
    }
    for (const list of Object.values(groups)) {
      const n = list.length;
      const offs = STACK[Math.min(n, 4)];
      list.forEach(([c, i], k) => {
        const el = tokenEl(c, i);
        if (!el) return;
        const p = S.shown[c][i];
        const pt = B.pointFor(c, p, i);
        const o = n > 1 ? offs[k % 4] : [0, 0];
        el.style.left = ((pt.x + o[0]) / 15 * 100) + '%';
        el.style.top = ((pt.y + o[1]) / 15 * 100) + '%';
        el.style.setProperty('--s', n === 1 ? (p === B.FINISH ? 0.62 : 1) : n === 2 ? 0.78 : 0.66);
        el.classList.toggle('done', p === B.FINISH);
      });
    }
    for (const c of g.order) {
      const gone = g.removed.includes(c);
      (g.tokens[c] || []).forEach((_, i) => { const el = tokenEl(c, i); if (el) el.classList.toggle('gone', gone); });
    }
  }

  function pctOf(color, p, idx) {
    const pt = B.pointFor(color, p, idx);
    return { x: pt.x / 15 * 100, y: pt.y / 15 * 100 };
  }

  function floatText(color, p, idx, text) {
    const pt = pctOf(color, p, idx);
    const d = document.createElement('div');
    d.className = 'pop-text';
    d.textContent = text;
    d.style.left = pt.x + '%';
    d.style.top = pt.y + '%';
    $('#float-layer').appendChild(d);
    setTimeout(() => d.remove(), 1300);
  }

  function renderLabels(g) {
    $('#labels').innerHTML = g.order.map((c) => {
      const [oy, ox] = B.YARD_ORIGIN[c];
      const p = playerOf(c);
      const place = g.finished.indexOf(c);
      const removed = g.removed.includes(c);
      const name = removed ? 'Left' : p ? p.name : CNAME[c];
      return `<div class="yard-label ${p && !p.connected ? 'offline' : ''}" style="left:${(ox + 3) / 15 * 100}%;top:${(oy + 0.56) / 15 * 100}%">
        ${place >= 0 ? `<span class="medal">${g.teams ? '🏠' : MEDALS[place]}</span>` : ''}${g.teams ? '<span class="medal" title="Team ' + teamName(c) + '">👥</span>' : ''}${p && p.isBot ? '🤖' : ''}${esc(name)}${p && p.id === pid ? ' (you)' : ''}</div>`;
    }).join('');
    $$('#board-svg .yard').forEach((y) => y.classList.toggle('empty', !g.order.includes(y.dataset.color) || g.removed.includes(y.dataset.color)));
    $$('#board-svg .yard').forEach((y) => y.classList.toggle('active', y.dataset.color === g.turn && (g.phase === 'roll' || g.phase === 'move')));
    boardEl.classList.toggle('no-safe', !S.room.settings.safeSquares);
  }

  // ---------- dice ----------
  const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  // cube faces: value -> transform of the face, and rotation of the cube that shows it
  const FACE_T = { 1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 2: 'rotateY(90deg)', 5: 'rotateY(-90deg)', 3: 'rotateX(90deg)', 4: 'rotateX(-90deg)' };
  const SHOW = { 1: [0, 0], 6: [0, 180], 2: [0, -90], 5: [0, 90], 3: [-90, 0], 4: [90, 0] };

  function buildDice() {
    const die = $('#die');
    die.innerHTML = [1, 2, 3, 4, 5, 6].map((v) => {
      let pips = '';
      for (let k = 1; k <= 9; k++) pips += PIPS[v].includes(k) ? '<i></i>' : '<span></span>';
      return `<div class="face f${v}" style="transform:${FACE_T[v]} translateZ(calc(var(--size) / 2))">${pips}</div>`;
    }).join('');
    $('#pdie').innerHTML = FACE_ORDER.map((f, k) => `<div class="face" style="transform:${FACE_T[k + 1]} translateZ(calc(var(--size) / 2))" title="${POWER[f].name}">${POWER[f].icon}</div>`).join('');
  }
  buildDice();

  function spinTo(el, spin, value) {
    const [x, y] = SHOW[value];
    spin.x += 720 + 360 * Math.floor(Math.random() * 2);
    spin.y += 360 + 360 * Math.floor(Math.random() * 2);
    el.style.transform = `rotateX(${spin.x + x}deg) rotateY(${spin.y + y}deg)`;
  }
  function setDie(el, spin, value) {
    const [x, y] = SHOW[value];
    el.style.transform = `rotateX(${spin.x + x}deg) rotateY(${spin.y + y}deg)`;
  }

  // ======================================================================
  // EVENT ANIMATION QUEUE
  // ======================================================================
  const queue = [];
  let busy = false;

  socket.on('events', (evs) => { queue.push(...evs); pump(); });
  socket.on('state', (st) => {
    const prevCode = S.room && S.room.code;
    S.room = st;
    if (!prevCode && st) S.code = st.code;
    if (!busy) renderAll();
  });
  socket.on('devState', (d) => { S.devState = d; renderDev(); });
  socket.on('toast', ({ msg, kind }) => toast(msg, kind));
  socket.on('kicked', () => {
    toast('You were removed from the room', 'error');
    localStorage.removeItem('ludo.joined.' + S.code);
    S.room = null; S.code = null;
    setTimeout(() => { location.href = '/'; }, 1500);
  });
  socket.on('react', ({ emoji, color, name }) => {
    if (!game() || !color) { toast((name || 'Someone') + ' ' + emoji); return; }
    const [oy, ox] = B.YARD_ORIGIN[color];
    const d = document.createElement('div');
    d.className = 'float-emoji';
    d.textContent = emoji;
    d.style.left = ((ox + 3 + (Math.random() - 0.5) * 2) / 15 * 100) + '%';
    d.style.top = ((oy + 3) / 15 * 100) + '%';
    $('#float-layer').appendChild(d);
    Sound.pop();
    setTimeout(() => d.remove(), 2300);
  });

  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (queue.length) {
        const ev = queue.shift();
        try { await animate(ev); } catch (err) { console.error(err); }
      }
    } finally {
      busy = false;
      renderAll();
    }
  }

  function addLog(html, color) {
    S.log.unshift({ html, color });
    S.log = S.log.slice(0, 40);
    $('#log').innerHTML = S.log.map((l) => `<li>${l.color ? `<i class="dot" style="${cvar(l.color)}"></i>` : '•'}<span>${l.html}</span></li>`).join('');
  }
  const nm = (c) => `<b>${esc(nameOf(c))}</b>`;

  async function animate(ev) {
    const g = game();
    const onBoard = g && S.shown && document.body.dataset.screen === 'game';
    switch (ev.type) {
      case 'start':
        S.log = [];
        S.shown = null;
        S.celebratedKey = null;
        $('#log').innerHTML = '';
        $('#results-ov').hidden = true;
        $('#winner-ov').hidden = true;
        Sound.home();
        renderAll();
        addLog('Game on! Good luck everyone 🍀');
        break;
      case 'lobby':
        $('#results-ov').hidden = true;
        $('#winner-ov').hidden = true;
        S.shown = null;
        break;
      case 'roll': {
        if (!onBoard) break;
        $('#turn-card').style.setProperty('--pc', `var(--${ev.color})`);
        const tray = $('.dice-tray');
        tray.classList.remove('rolling'); void tray.offsetWidth; tray.classList.add('rolling');
        Sound.dice();
        spinTo($('#die'), S.spin, ev.value);
        if (ev.power) { $('#power-wrap').hidden = false; spinTo($('#pdie'), S.pspin, FACE_ORDER.indexOf(ev.power) + 1); }
        await sleep(760);
        Sound.diceLand();
        if (ev.power && ev.power !== 'blank') Sound.power();
        addLog(`${nm(ev.color)} rolled <b>${ev.value}</b>${ev.power ? ' + ' + POWER[ev.power].icon + ' ' + POWER[ev.power].name : ''}`, ev.color);
        break;
      }
      case 'penalty':
        Sound.error();
        if (ev.sent) {
          toast('Three 6s! ' + nameOf(ev.color) + '’s best token goes home 💀', 'big', ev.color);
          addLog(`${nm(ev.color)} rolled three 6s: lost the turn and their most advanced token`, ev.color);
          const el = tokenEl(ev.sent.color, ev.sent.idx);
          if (onBoard && el && S.shown[ev.sent.color]) {
            const pt = pctOf(ev.sent.color, ev.sent.from, ev.sent.idx);
            FX.burst($('#float-layer'), pt.x, pt.y, HEX[ev.sent.color], 16);
            floatText(ev.sent.color, ev.sent.from, ev.sent.idx, 'Busted!');
            Sound.capture();
            el.classList.add('flying');
            S.shown[ev.sent.color][ev.sent.idx] = -1;
            await sleep(60);
            layoutTokens();
            await sleep(650);
            el.classList.remove('flying');
          }
        } else {
          toast('Three 6s in a row! ' + nameOf(ev.color) + ' loses the turn 😬', 'big', ev.color);
          addLog(`${nm(ev.color)} rolled three 6s and lost the turn`, ev.color);
        }
        await sleep(700);
        break;
      case 'nomove':
        addLog(`${nm(ev.color)} has no possible move`, ev.color);
        if (ev.color === myColor()) toast('No possible moves');
        await sleep(650);
        break;
      case 'move': {
        if (!onBoard) break;
        const el = tokenEl(ev.color, ev.idx);
        if (ev.release) Sound.release();
        const stepMs = ev.path.length > 8 ? 135 : 170;
        for (let i = 0; i < ev.path.length; i++) {
          S.shown[ev.color][ev.idx] = ev.path[i];
          layoutTokens();
          if (el) { el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); }
          if (!ev.release) Sound.step(i);
          await sleep(stepMs);
        }
        if (ev.doubled) floatText(ev.color, ev.path[ev.path.length - 1], ev.idx, '×2!');
        if (ev.rescue) floatText(ev.color, 0, ev.idx, 'Rescued!');
        if (ev.by && !ev.captures.length) addLog(`${nm(ev.by)} moved partner ${nm(ev.color)}’s token`, ev.by);
        if (ev.release && !ev.rescue) addLog(`${nm(ev.color)} brought a token out`, ev.color);
        if (ev.captures.length) {
          const at = ev.path[ev.path.length - 1];
          const pt = pctOf(ev.color, at, ev.idx);
          Sound.capture();
          boardEl.classList.remove('shake'); void boardEl.offsetWidth; boardEl.classList.add('shake');
          FX.burst($('#float-layer'), pt.x, pt.y, HEX[ev.captures[0].color], 18);
          floatText(ev.color, at, ev.idx, 'Captured!');
          for (const cap of ev.captures) {
            const cel = tokenEl(cap.color, cap.idx);
            if (cel) cel.classList.add('flying');
            if (S.shown[cap.color]) S.shown[cap.color][cap.idx] = -1;
          }
          await sleep(60);
          layoutTokens();
          await sleep(650);
          for (const cap of ev.captures) { const cel = tokenEl(cap.color, cap.idx); if (cel) cel.classList.remove('flying'); }
          const victims = [...new Set(ev.captures.map((c) => c.color))];
          addLog(`${nm(ev.color)} captured ${victims.map(nm).join(' & ')} 💥`, ev.color);
        }
        break;
      }
      case 'shield': {
        if (!onBoard) break;
        Sound.shield();
        addLog(`${nm(ev.color)}’s token is shielded 🛡️`, ev.color);
        break;
      }
      case 'home': {
        if (!onBoard) break;
        Sound.home();
        const pt = pctOf(ev.color, B.FINISH, ev.idx);
        FX.burst($('#float-layer'), pt.x, pt.y, HEX[ev.color], 16);
        floatText(ev.color, B.FINISH, ev.idx, 'Home!');
        addLog(`${nm(ev.color)} got a token home 🏠`, ev.color);
        await sleep(350);
        break;
      }
      case 'swap': {
        if (!onBoard) break;
        Sound.swap();
        const a = tokenEl(ev.color, ev.idx), b = tokenEl(ev.tColor, ev.tIdx);
        [a, b].forEach((x) => x && x.classList.add('flying'));
        S.shown[ev.color][ev.idx] = ev.a;
        S.shown[ev.tColor][ev.tIdx] = ev.b;
        layoutTokens();
        await sleep(700);
        [a, b].forEach((x) => x && x.classList.remove('flying'));
        addLog(`${nm(ev.color)} swapped places with ${nm(ev.tColor)} 🔄`, ev.color);
        break;
      }
      case 'bonus':
        if (ev.color === myColor()) { Sound.bonus(); toast('Bonus roll! 🎲'); }
        break;
      case 'turn':
        if (ev.color === myColor()) { Sound.turn(); }
        break;
      case 'finish': {
        Sound.home();
        if (ev.team) {
          addLog(`${nm(ev.color)} has all tokens home 🏠${ev.partnerNext ? ' and now rolls for ' + nm(PARTNER[ev.color]) : ''}`, ev.color);
          if (ev.partnerNext) { toast(nameOf(ev.color) + ' is home! Now helping ' + nameOf(PARTNER[ev.color]) + ' 🤝', 'big', ev.color); FX.celebrate(HEX[ev.color]); }
          await sleep(500);
          break;
        }
        addLog(`${nm(ev.color)} finished ${ORD[ev.place - 1]}! ${MEDALS[ev.place - 1]}`, ev.color);
        if (ev.place > 1) { toast(nameOf(ev.color) + ' finished ' + ORD[ev.place - 1] + '!', 'big', ev.color); FX.celebrate(HEX[ev.color]); }
        await sleep(500);
        break;
      }
      case 'winner':
        showWinner(ev.color, true);
        break;
      case 'gameover':
        await sleep(300);
        renderAll();
        showResults(true);
        break;
      case 'removed':
        addLog(`${nm(ev.color)} left the game`, ev.color);
        break;
      case 'place':
        if (S.shown && S.shown[ev.color]) { S.shown[ev.color][ev.idx] = ev.p; layoutTokens(); }
        break;
      case 'recolor':
        S.shown = null;
        break;
      default:
        break;
    }
  }

  // ======================================================================
  // GAME RENDER
  // ======================================================================
  function currentMoves() {
    const g = game();
    if (!isMyTurn() || g.phase !== 'move' || busy || !g.options) return [];
    if (S.swapMode) return [];
    return S.double ? g.options.doubleMoves : g.options.moves;
  }

  function renderGame() {
    const g = game();
    const r = S.room;
    ensureTokens(g);
    if (!S.shown || !busy) S.shown = JSON.parse(JSON.stringify(g.tokens));
    layoutTokens();
    renderLabels(g);

    // interaction state resets every time the turn/phase changes
    const key = g.turnNo + ':' + g.phase + ':' + g.dice + ':' + g.power;
    if (key !== S.interactKey) {
      S.interactKey = key;
      S.double = false;
      S.swapMode = false;
      S.swapPick = null;
    }

    // tokens highlight
    const moves = currentMoves();
    const movable = new Set(moves.map((m) => m.idx));
    const mc = moveColor();
    let swapMine = new Set(), swapTargets = [];
    if (S.swapMode && g.options && g.options.swap) {
      swapMine = new Set(g.options.swap.mine);
      swapTargets = S.swapPick !== null ? g.options.swap.targets : [];
    }
    $$('.token', tokensEl).forEach((el) => {
      const c = el.dataset.color, i = Number(el.dataset.idx);
      const isMine = c === mc;
      const canPick = isMine && (movable.has(i) || (S.swapMode && swapMine.has(i)));
      const isTarget = swapTargets.some((t) => t.color === c && t.idx === i);
      el.classList.toggle('movable', canPick || isTarget);
      el.classList.toggle('target', isTarget);
      el.classList.toggle('picked', S.swapMode && isMine && S.swapPick === i);
      el.classList.toggle('shielded', !!(g.shield[c] && g.shield[c][i]));
    });

    // turn card
    const tc = $('#turn-card');
    tc.style.setProperty('--pc', `var(--${g.turn})`);
    const mine = isMyTurn();
    tc.classList.toggle('mine', mine);
    const tp = playerOf(g.turn);
    let text = '';
    if (g.phase === 'over') text = 'Game over';
    else if (g.phase === 'winner') text = `${esc(nameOf(g.finished[0]))} wins! <small>Waiting for the host…</small>`;
    else if (mine && g.phase === 'roll') text = `Your turn! <small>${g.mover && g.mover !== g.turn ? 'Rolling for ' + esc(nameOf(g.mover)) + ' · ' : ''}${g.bonus > 0 || g.sixStreak > 0 ? 'Bonus roll · ' : ''}Tap the dice or press Space</small>`;
    else if (mine && g.phase === 'move') {
      text = S.swapMode ? (S.swapPick === null ? 'Pick your token <small>to swap</small>' : 'Pick an opponent <small>to swap with</small>') : `You rolled ${g.dice}${S.double ? ' ×2' : ''} <small>${g.mover && g.mover !== g.turn ? 'Pick one of ' + esc(nameOf(g.mover)) + '’s tokens' : 'Pick a token to move'}</small>`;
    } else {
      const who = tp ? esc(tp.name) : CNAME[g.turn];
      text = `${who}’s turn <small>${g.mover && g.mover !== g.turn ? 'playing for ' + esc(nameOf(g.mover)) + ' · ' : ''}${g.phase === 'move' ? 'rolled ' + g.dice + ', choosing a move…' : tp && tp.isBot ? 'thinking…' : tp && !tp.connected ? 'offline, auto-playing soon' : 'waiting for the roll…'}</small>`;
    }
    $('#turn-text').innerHTML = text;
    const canRoll = mine && g.phase === 'roll' && !busy;
    $('#roll-btn').disabled = !canRoll;
    $('#roll-btn').hidden = !mine || g.phase !== 'roll';
    $('#die-btn').classList.toggle('ready', canRoll);
    $('#die-btn').disabled = !canRoll;
    if (g.dice && !busy) setDie($('#die'), S.spin, g.dice);

    // power die
    const power = r.settings.mode === 'power';
    $('#power-wrap').hidden = !power;
    if (power && g.power && !busy) setDie($('#pdie'), S.pspin, FACE_ORDER.indexOf(g.power) + 1);
    const pi = $('#power-info');
    const pa = $('#power-actions');
    pi.innerHTML = '';
    pa.innerHTML = '';
    if (power && g.power && g.phase === 'move') {
      const P = POWER[g.power];
      pi.innerHTML = `<b>${P.icon} ${P.name}</b> · ${P.desc}`;
      if (mine && g.options) {
        const b = [];
        if (g.power === 'double' && g.options.doubleMoves.length) b.push(`<button data-pa="double" class="${S.double ? 'on' : ''}">×2 ${S.double ? 'ON' : 'Use double (' + g.dice * 2 + ')'}</button>`);
        if (g.power === 'rescue' && g.options.rescue) b.push('<button data-pa="rescue">🛟 Rescue a token</button>');
        if (g.power === 'swap' && g.options.swap) b.push(`<button data-pa="swap" class="${S.swapMode ? 'on' : ''}">🔄 ${S.swapMode ? 'Cancel swap' : 'Swap tokens'}</button>`);
        pa.innerHTML = b.join('');
      }
    } else if (power) {
      pi.innerHTML = 'Power dice: ×2 · 🛡️ · 🎲 · 🔄 · 🛟 · –';
    }

    // timer
    const timer = $('#timer');
    if (r.timer && (g.phase === 'roll' || g.phase === 'move')) {
      timer.hidden = false;
      S.timerEnd = Date.now() + r.timer.ms;
      S.timerTotal = r.timer.total;
    } else {
      timer.hidden = true;
      S.timerEnd = null;
    }

    // players list
    const listOrder = g.teams ? ['red', 'yellow', 'green', 'blue'].filter((c) => g.order.includes(c)) : g.order;
    $('#player-list').innerHTML = listOrder.map((c, li) => {
      const head = g.teams && (li === 0 || li === 2) ? `<div class="team-head">👥 Team ${teamName(c)}${g.winningTeam && g.winningTeam.includes(c) ? ' 🏆' : ''}</div>` : '';
      const p = playerOf(c);
      const toks = g.tokens[c];
      const place = g.finished.indexOf(c);
      const removed = g.removed.includes(c);
      const status = removed ? 'left' : place >= 0 ? (g.teams ? '🏠 all home' + (g.mover && g.turn === c && g.mover !== c ? ', rolling for partner' : '') : MEDALS[place] + ' ' + ORD[place]) : p && !p.connected ? 'offline' : p && p.isBot ? 'bot' : p && p.id === r.hostId ? 'host' : '';
      return head + `<div class="p-row ${g.turn === c && !removed && (g.phase === 'roll' || g.phase === 'move') ? 'turn' : ''} ${p && !p.connected ? 'offline' : ''} ${removed ? 'removed' : ''}" style="${cvar(c)}">
        <div class="av">${p && p.id === r.hostId ? '👑' : ''}</div>
        <div class="pn"><b>${esc(p ? p.name : CNAME[c])}${p && p.id === pid ? ' (you)' : ''}</b><small>${status}</small></div>
        <div class="homes" title="tokens home">${toks.map((t) => `<i class="${t === B.FINISH ? 'in' : t >= 0 ? 'out' : ''}"></i>`).join('')}</div></div>`;
    }).join('');

    // overlays
    if (g.phase === 'winner') showWinner(g.finished[0], false);
    else $('#winner-ov').hidden = true;
    if (g.phase === 'over') showResults(false);
    else $('#results-ov').hidden = true;
  }

  // timer ring tick
  setInterval(() => {
    if (!S.timerEnd) return;
    const left = Math.max(0, S.timerEnd - Date.now());
    const frac = S.timerTotal ? left / S.timerTotal : 0;
    $('#timer-fg').style.strokeDashoffset = String(94.25 * (1 - frac));
    $('#timer-text').textContent = Math.ceil(left / 1000);
  }, 250);

  // ---------- player input ----------
  function doRoll() {
    if (!isMyTurn() || game().phase !== 'roll' || busy) return;
    Sound.unlock();
    $('#roll-btn').disabled = true;
    $('#die-btn').disabled = true;
    send('roll');
  }
  $('#roll-btn').addEventListener('click', doRoll);
  $('#die-btn').addEventListener('click', doRoll);
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && document.body.dataset.screen === 'game' && !e.target.matches('input,textarea,select,button')) {
      e.preventDefault();
      doRoll();
    }
  });

  $('#power-actions').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pa]');
    if (!b) return;
    Sound.click();
    const a = b.dataset.pa;
    if (a === 'double') { S.double = !S.double; S.swapMode = false; }
    if (a === 'swap') { S.swapMode = !S.swapMode; S.swapPick = null; S.double = false; }
    if (a === 'rescue') { send('rescue'); return; }
    renderGame();
  });

  tokensEl.addEventListener('click', (e) => {
    const el = e.target.closest('.token');
    if (!el || !el.classList.contains('movable')) return;
    const c = el.dataset.color, i = Number(el.dataset.idx);
    const g = game();
    if (S.swapMode) {
      if (c === moveColor()) { S.swapPick = i; Sound.click(); renderGame(); return; }
      if (S.swapPick !== null) { send('swap', { idx: S.swapPick, tColor: c, tIdx: i }); hideDest(); }
      return;
    }
    if (c !== moveColor() || g.phase !== 'move') return;
    hideDest();
    $$('.token.movable', tokensEl).forEach((t) => t.classList.remove('movable'));
    send('move', { idx: i, double: S.double });
  });

  // destination preview on hover
  const destEl = $('#dest');
  function hideDest() { destEl.classList.remove('show'); }
  tokensEl.addEventListener('pointerover', (e) => {
    const el = e.target.closest('.token.movable');
    if (!el || S.swapMode) return;
    const m = currentMoves().find((x) => x.idx === Number(el.dataset.idx));
    if (!m) return;
    const pt = pctOf(el.dataset.color, m.to, m.idx);
    destEl.style.left = pt.x + '%';
    destEl.style.top = pt.y + '%';
    destEl.style.setProperty('--c', HEX[el.dataset.color]);
    destEl.classList.add('show');
  });
  tokensEl.addEventListener('pointerout', (e) => { if (e.target.closest('.token')) hideDest(); });

  $('#reactions').innerHTML = REACTIONS.map((r) => `<button data-r="${r}">${r}</button>`).join('');
  $('#reactions').addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]');
    if (b) send('react', { emoji: b.dataset.r });
  });

  // ======================================================================
  // WINNER & RESULTS
  // ======================================================================
  function showWinner(color, fresh) {
    const g = game();
    const key = 'w' + color + ':' + (g ? g.turnNo : '');
    const ov = $('#winner-ov');
    const box = $('.winner-box');
    box.style.cssText = cvar(color);
    $('#winner-pawn').style.cssText = cvar(color);
    const p = playerOf(color);
    const isMe = p && p.id === pid;
    $('#winner-title').textContent = isMe ? 'You win! 🎉' : (p ? p.name : CNAME[color]) + ' wins!';
    const left = g ? g.order.filter((c) => !g.finished.includes(c) && !g.removed.includes(c)).length : 0;
    $('#winner-sub').textContent = `All tokens home first. ${left} player${left === 1 ? '' : 's'} still racing for the other places.`;
    $('#winner-actions').innerHTML = isHost()
      ? '<button class="btn" id="w-continue">Keep playing for 2nd place</button><button class="btn ghost" id="w-end">End game &amp; show results</button>'
      : '<span class="waiting">Waiting for the host to continue or end the game…</span>';
    if (ov.hidden || (fresh && S.celebratedKey !== key)) {
      ov.hidden = false;
      if (S.celebratedKey !== key) {
        S.celebratedKey = key;
        Sound.win();
        FX.celebrate(HEX[color]);
        setTimeout(() => FX.celebrate(HEX[color]), 1600);
      }
    }
  }
  $('#winner-actions').addEventListener('click', (e) => {
    if (e.target.id === 'w-continue') send('continue');
    if (e.target.id === 'w-end') send('end');
  });

  function showResults(fresh) {
    const g = game();
    if (!g || !g.ranking) return;
    const ov = $('#results-ov');
    const wasHidden = ov.hidden;
    $('#results-title').textContent = g.winningTeam ? '🏆 Team ' + g.winningTeam.map(nameOf).join(' & ') + ' wins!' : 'Final standings';
    if (g.winningTeam) {
      if (wasHidden || fresh) {
        const win = g.winningTeam, lose = g.ranking.filter((c) => !win.includes(c));
        const col = (c, k, n, h, label) => `<div class="pod" style="${cvar(c)}"><div class="medal" style="animation-delay:${0.5 + n * 0.15}s">${k === 0 ? '🥇' : '🥈'}</div><div class="pname" style="animation-delay:${0.6 + n * 0.15}s">${esc(nameOf(c))}${g.removed.includes(c) ? ' (left)' : ''}</div>
          <div class="bar" style="height:${h}px;animation-delay:${0.15 * n}s">${label}</div></div>`;
        $('#podium').innerHTML = `<div class="team-pod win">${win.map((c, n) => col(c, 0, n, 210, '1')).join('')}</div><div class="team-pod">${lose.map((c, n) => col(c, 1, n + 2, 130, '2')).join('')}</div>`;
      }
      $('#results-actions').innerHTML = isHost()
        ? '<button class="btn" id="r-rematch">Rematch</button><button class="btn ghost" id="r-lobby">Back to lobby</button>'
        : '<span class="waiting">Waiting for the host…</span>';
      ov.hidden = false;
      if (wasHidden && fresh) {
        Sound.win();
        FX.celebrate(HEX[g.winningTeam[0]]);
        setTimeout(() => FX.celebrate(HEX[g.winningTeam[1]]), 900);
      }
      return;
    }
    const rank = g.ranking.filter((c) => !g.removed.includes(c));
    const order = rank.length >= 3 ? [1, 0, 2, 3] : [0, 1, 2, 3];
    const heights = [210, 160, 120, 80];
    if (wasHidden || fresh) {
      $('#podium').innerHTML = order.filter((k) => k < rank.length).map((k, n) => {
        const c = rank[k];
        return `<div class="pod" style="${cvar(c)}"><div class="medal" style="animation-delay:${0.5 + n * 0.15}s">${MEDALS[k]}</div><div class="pname" style="animation-delay:${0.6 + n * 0.15}s">${esc(nameOf(c))}</div>
          <div class="bar" style="height:${heights[k]}px;animation-delay:${0.15 * n}s">${k + 1}</div></div>`;
      }).join('');
    }
    $('#results-actions').innerHTML = isHost()
      ? '<button class="btn" id="r-rematch">Rematch</button><button class="btn ghost" id="r-lobby">Back to lobby</button>'
      : '<span class="waiting">Waiting for the host…</span>';
    ov.hidden = false;
    if (wasHidden && fresh) {
      Sound.win();
      FX.celebrate(HEX[rank[0]]);
    }
  }
  $('#results-actions').addEventListener('click', (e) => {
    if (e.target.id === 'r-rematch') send('start');
    if (e.target.id === 'r-lobby') send('lobby');
  });

  // ======================================================================
  // QR CODES: show the room's code big, or scan someone else's
  // ======================================================================
  function openQr() {
    if (!S.room) return;
    const code = S.room.code;
    $('#qr-big-img').src = '/qr/' + code + '.svg';
    $('#qr-big-code').textContent = code;
    $('#qr-big-url').textContent = inviteUrl(code).replace(/^https?:\/\//, '');
    $('#qr-ov').hidden = false;
    Sound.click();
  }
  $('#qr-copy').addEventListener('click', copyLink);
  $('#qr-ov').addEventListener('click', (e) => { if (e.target.id === 'qr-ov') e.target.hidden = true; });

  /** Pull a room code out of whatever a QR code contains (an invite link or a bare code). */
  function codeFromScan(text) {
    const t = String(text || '').trim();
    const m = t.match(/\/r\/([A-Za-z0-9]{4,8})(?:[/?#]|$)/) || t.match(/[?&]room=([A-Za-z0-9]{4,8})/) || t.match(/^([A-Za-z0-9]{4,8})$/);
    return m ? m[1].toUpperCase() : null;
  }

  const scan = { stream: null, raf: null, detector: null, canvas: null, busy: false };

  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = '/vendor/jsQR.js';
      s.onload = res;
      s.onerror = () => rej(new Error('Scanner failed to load'));
      document.head.appendChild(s);
    });
  }

  function stopScan() {
    cancelAnimationFrame(scan.raf);
    scan.raf = null;
    if (scan.stream) scan.stream.getTracks().forEach((t) => t.stop());
    scan.stream = null;
    $('#scan-video').srcObject = null;
    $('#scan-ov').hidden = true;
  }

  async function openScanner() {
    Sound.unlock();
    const status = $('#scan-status');
    $('#scan-ov').hidden = false;
    status.textContent = 'Starting camera…';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status.textContent = window.isSecureContext ? 'This browser can’t use the camera. Open your phone’s camera app and point it at the QR code instead.' : 'The camera only works on a secure (https) link. Use your phone’s camera app instead.';
      return;
    }
    try {
      scan.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (err) {
      status.textContent = err && err.name === 'NotAllowedError'
        ? 'Camera permission was blocked. Allow it in your browser settings, or use your phone’s camera app.'
        : 'No camera found. Type the room code instead.';
      return;
    }
    if ($('#scan-ov').hidden) { stopScan(); return; } // cancelled while asking for permission
    const video = $('#scan-video');
    video.srcObject = scan.stream;
    await video.play().catch(() => {});
    scan.detector = null;
    if ('BarcodeDetector' in window) {
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (formats.includes('qr_code')) scan.detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch { scan.detector = null; }
    }
    if (!scan.detector) {
      try { await loadJsQR(); } catch (e) { status.textContent = e.message; return; }
      scan.canvas = scan.canvas || document.createElement('canvas');
    }
    status.textContent = 'Looking for a QR code…';
    let last = 0;
    const tick = async (now) => {
      if (!scan.stream) return;
      scan.raf = requestAnimationFrame(tick);
      if (scan.busy || now - last < 150 || video.readyState < 2) return;
      last = now;
      scan.busy = true;
      try {
        let text = null;
        if (scan.detector) {
          const codes = await scan.detector.detect(video);
          if (codes.length) text = codes[0].rawValue;
        } else {
          const w = video.videoWidth, h = video.videoHeight;
          const k = Math.min(1, 640 / Math.max(w, h));
          const c = scan.canvas;
          c.width = Math.round(w * k); c.height = Math.round(h * k);
          const cx = c.getContext('2d', { willReadFrequently: true });
          cx.drawImage(video, 0, 0, c.width, c.height);
          const res = window.jsQR(cx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
          if (res) text = res.data;
        }
        if (text) {
          const code = codeFromScan(text);
          if (code) {
            Sound.home();
            if (navigator.vibrate) navigator.vibrate(60);
            stopScan();
            $('#code-input').value = code;
            tryCode(code);
          } else {
            status.textContent = 'That QR code isn’t a Ludo Party room. Try the one on the host’s screen.';
          }
        }
      } catch { /* keep scanning */ }
      scan.busy = false;
    };
    scan.raf = requestAnimationFrame(tick);
  }
  $('#scan-btn').addEventListener('click', openScanner);
  $('#scan-cancel').addEventListener('click', stopScan);

  // ======================================================================
  // HIDDEN DEV CONSOLE (host only)
  //   desktop: type "devmode" anywhere · touch: long-press the logo for 2 s
  // ======================================================================
  let keyBuf = '';
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input,textarea,select')) return;
    if (e.key.length !== 1) return;
    keyBuf = (keyBuf + e.key.toLowerCase()).slice(-7);
    if (keyBuf === 'devmode') { keyBuf = ''; openDev(); }
  });
  let pressTimer = null;
  $('#logo').addEventListener('pointerdown', () => { pressTimer = setTimeout(openDev, 2000); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => $('#logo').addEventListener(ev, () => clearTimeout(pressTimer)));
  $('#logo').addEventListener('contextmenu', (e) => e.preventDefault());

  async function openDev() {
    if (!S.room || !isHost()) return; // silently ignore for everyone else
    let key = S.devKey;
    if (S.room.adminKeyRequired && !key) {
      key = prompt('Key') || '';
      if (!key) return;
    }
    const r = await new Promise((res) => socket.emit('devAuth', { key }, res));
    if (!r || !r.ok) { S.devKey = ''; sessionStorage.removeItem('ludo.devKey'); return; }
    S.devKey = key;
    sessionStorage.setItem('ludo.devKey', key);
    S.devOpen = true;
    $('#dev').hidden = false;
    Sound.power();
    renderDev(true);
  }
  $('#dev-close').addEventListener('click', () => { S.devOpen = false; $('#dev').hidden = true; });
  $('#dev-min').addEventListener('click', () => $('#dev').classList.toggle('min'));

  // draggable
  (() => {
    const panel = $('#dev'), head = $('#dev-head');
    let sx, sy, ox, oy, drag = false;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      drag = true; sx = e.clientX; sy = e.clientY;
      const rc = panel.getBoundingClientRect(); ox = rc.left; oy = rc.top;
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', (e) => {
      if (!drag) return;
      panel.style.left = Math.max(0, ox + e.clientX - sx) + 'px';
      panel.style.top = Math.max(0, oy + e.clientY - sy) + 'px';
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
    });
    head.addEventListener('pointerup', () => { drag = false; });
  })();

  function posOptions() {
    let h = '<option value="-1">Yard</option><option value="0">Start square (0)</option>';
    for (let i = 1; i <= 50; i++) h += `<option value="${i}">Track +${i}</option>`;
    h += '<option value="51">Lap square (51)</option>';
    for (let i = 52; i <= 56; i++) h += `<option value="${i}">Home column ${i - 51}</option>`;
    h += '<option value="57">Finished</option>';
    return h;
  }

  function renderDev(force) {
    if (!S.devOpen || !S.room) return;
    if (!isHost()) { S.devOpen = false; $('#dev').hidden = true; return; }
    const g = game();
    const body = $('#dev-body');
    // keep form values while re-rendering
    const keep = {};
    $$('[data-k]', body).forEach((el) => { keep[el.dataset.k] = el.value; });
    const colors = g ? g.order.filter((c) => !g.removed.includes(c)) : S.room.players.filter((p) => p.color).map((p) => p.color);
    const colOpts = (sel, any) => (any ? '<option value="">Anyone</option>' : '') + colors.map((c) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${esc(nameOf(c))} (${CNAME[c]})</option>`).join('');
    let h = '';
    if (g) {
      h += `<h4>Rig the dice</h4>
        <div class="row">Next roll for <select data-k="qcolor">${colOpts(keep.qcolor, true)}</select> × <input type="number" min="1" max="50" value="${keep.qtimes || 1}" data-k="qtimes"></div>
        <div class="row">${[1, 2, 3, 4, 5, 6].map((v) => `<button class="d num" data-dev="queue" data-v="${v}">${v}</button>`).join('')}</div>
        <div class="row queue">${S.devState.forced.length ? S.devState.forced.map((f, i) => `<span class="q" data-dev="unqueue" data-i="${i}" title="remove">${f.value}${f.color ? ` <small>→ ${esc(nameOf(f.color))}</small>` : ''}</span>`).join('') : '<span class="muted">Queue empty, rolls are random</span>'}</div>`;
      if (S.room.settings.mode === 'power') {
        h += `<div class="row">${FACE_ORDER.map((f) => `<button class="d" data-dev="power" data-f="${f}" title="${POWER[f].name}">${POWER[f].icon}</button>`).join('')}</div>
          <div class="row queue">${S.devState.forcedPower.map((f) => `<span class="q">${POWER[f].icon}</span>`).join('') || '<span class="muted">Power faces random</span>'}</div>`;
      }
      h += `<div class="row"><button class="d" data-dev="clearQueue">Clear queue</button></div>
        <h4>Place a token</h4>
        <div class="row"><select data-k="pcolor">${colOpts(keep.pcolor)}</select>
          <select data-k="pidx">${[0, 1, 2, 3].slice(0, S.room.settings.tokensPerPlayer).map((i) => `<option value="${i}" ${String(i) === keep.pidx ? 'selected' : ''}>Token ${i + 1}</option>`).join('')}</select></div>
        <div class="row"><select data-k="ppos">${posOptions()}</select><button class="d" data-dev="place">Place</button></div>
        <div class="muted">Track +N is counted from that colour's start square. Hover the picker to preview.</div>
        <h4>Whose turn</h4>
        <div class="row">${colors.map((c) => `<button class="d" data-dev="turn" data-c="${c}" style="border-color:${HEX[c]}">${CNAME[c]}</button>`).join('')}</div>`;
    } else {
      h += '<p class="muted">Dice rigging and token placement unlock once the game starts.</p>';
    }
    h += '<h4>Players &amp; colours</h4>';
    h += S.room.players.filter((p) => !p.isBot || true).map((p) => `<div class="row"><span style="flex:1">${p.color ? `<i class="dot" style="${cvar(p.color)}"></i>` : '👀'} ${esc(p.name)}</span>
      <select data-assign="${esc(p.id)}">${p.color ? '' : '<option value="">(watching)</option>'}${COLORS.map((c) => `<option value="${c}" ${c === p.color ? 'selected' : ''}>${CNAME[c]}${playerOf(c) && playerOf(c).id !== p.id ? ' ⇄ ' + esc(playerOf(c).name) : ''}</option>`).join('')}</select></div>`).join('');
    h += '<div class="muted">Picking a taken colour swaps the two players. Mid-game, each player keeps their progress.</div>';
    body.innerHTML = h;
    const pp = $('[data-k=ppos]', body);
    if (pp && keep.ppos !== undefined) pp.value = keep.ppos;
  }

  $('#dev-body').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dev]');
    if (!b) return;
    const op = b.dataset.dev;
    const val = (k) => { const el = $(`[data-k=${k}]`, $('#dev-body')); return el ? el.value : ''; };
    if (op === 'queue') send('dev', { op, value: Number(b.dataset.v), times: Number(val('qtimes')) || 1, color: val('qcolor') || null });
    else if (op === 'unqueue') send('dev', { op, index: Number(b.dataset.i) });
    else if (op === 'clearQueue') send('dev', { op });
    else if (op === 'power') send('dev', { op, face: b.dataset.f });
    else if (op === 'place') send('dev', { op, color: val('pcolor'), idx: Number(val('pidx')), p: Number(val('ppos')) });
    else if (op === 'turn') send('dev', { op, color: b.dataset.c });
    Sound.click();
  });
  $('#dev-body').addEventListener('change', (e) => {
    const s = e.target.closest('[data-assign]');
    if (s && s.value) send('dev', { op: 'assign', pid: s.dataset.assign, color: s.value });
  });
  // preview placement square
  $('#dev-body').addEventListener('input', (e) => {
    if (!['ppos', 'pcolor', 'pidx'].includes(e.target.dataset.k)) return;
    const b = $('#dev-body');
    const c = $('[data-k=pcolor]', b).value, p = Number($('[data-k=ppos]', b).value), i = Number($('[data-k=pidx]', b).value);
    if (!c || !game()) return;
    const pt = pctOf(c, p, i);
    destEl.style.left = pt.x + '%';
    destEl.style.top = pt.y + '%';
    destEl.style.setProperty('--c', HEX[c]);
    destEl.classList.add('show');
    clearTimeout(S.destT);
    S.destT = setTimeout(hideDest, 1800);
  });

  // ======================================================================
  // MAIN RENDER
  // ======================================================================
  function renderAll() {
    renderTopbar();
    const r = S.room;
    if (!r) { showScreen('home'); return; }
    if (!r.game) {
      $('#winner-ov').hidden = true;
      $('#results-ov').hidden = true;
      showScreen('lobby');
      renderLobby();
    } else {
      showScreen('game');
      renderGame();
    }
    renderRules();
    renderDev();
  }

  // ======================================================================
  // BOOT
  // ======================================================================
  document.addEventListener('pointerdown', () => Sound.unlock(), { once: true });

  socket.on('connect', async () => {
    if (S.code) {
      const r = await send('join', { pid, code: S.code });
      if (!r.ok) { S.room = null; S.code = null; renderAll(); }
    }
  });

  (async function boot() {
    const code = codeFromUrl();
    if (!code) { setJoinMode(null); return; }
    await new Promise((res) => (socket.connected ? res() : socket.once('connect', res)));
    const peek = await send('peek', { code });
    if (!peek.exists) {
      setJoinMode(null);
      $('#home-error').textContent = 'Room ' + code + ' doesn’t exist any more. Create a new one!';
      history.replaceState(null, '', '/');
      return;
    }
    const known = localStorage.getItem('ludo.joined.' + code) && localStorage.getItem('ludo.name');
    if (known) {
      const r = await send('join', { pid, code, name: localStorage.getItem('ludo.name') });
      if (r.ok) { enterRoom(r.code); return; }
    }
    setJoinMode(code, peek);
    if (!nameInput.value) nameInput.focus();
  })();
})();
