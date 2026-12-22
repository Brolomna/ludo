'use strict';
/*
 * Authoritative Ludo rules engine. Pure state machine: no timers, no sockets.
 * Every action returns a list of events that the server broadcasts so clients can animate.
 */
const { COLORS, OFFSET, SAFE_ABS, HOME0, FINISH, absOf, relOf } = require('../public/js/board.js');

const POWER_FACES = ['double', 'shield', 'extra', 'swap', 'rescue', 'blank'];

const DEFAULT_SETTINGS = {
  mode: 'classic',            // 'classic' | 'power' (second, special dice)
  teams: false,               // 2v2: red+yellow vs green+blue
  tokensPerPlayer: 4,         // 1..4
  startWithTokenOut: false,   // first token already on its start square
  releaseOn: 'six',           // 'six' | 'six_one' | 'five_six' | 'any'
  sixBonusRolls: 1,           // extra rolls for rolling a 6 (0..3)
  threeSixesPenalty: 'lose_turn', // third 6 in a row: 'off' | 'lose_turn' | 'send_home' (also sends the most advanced token home)
  captureBonusRolls: 1,       // extra rolls for capturing (0..3)
  homeBonusRolls: 1,          // extra rolls for bringing a token home (0..3)
  safeSquares: true,          // start squares + stars are safe
  startCapture: false,        // releasing a token captures opponents sitting on your start square
  blocks: false,              // two of your tokens on a square form a wall opponents can't pass
  exactFinish: true,          // need the exact number to reach home
  captureToEnterHome: false,  // must capture at least once before tokens may enter the home column
  autoMove: true,             // play the move automatically if there is only one option
  turnTimer: 0,               // seconds; 0 = off
};

const SETTING_LIMITS = {
  mode: ['classic', 'power'],
  releaseOn: ['six', 'six_one', 'five_six', 'any'],
  threeSixesPenalty: ['off', 'lose_turn', 'send_home'],
  tokensPerPlayer: [1, 4],
  sixBonusRolls: [0, 3],
  captureBonusRolls: [0, 3],
  homeBonusRolls: [0, 3],
  turnTimer: [0, 120],
};

const PARTNER = { red: 'yellow', yellow: 'red', green: 'blue', blue: 'green' };
const TEAM_OF = { red: 0, yellow: 0, green: 1, blue: 1 };

const RELEASE_VALUES = { six: [6], six_one: [1, 6], five_six: [5, 6], any: [1, 2, 3, 4, 5, 6] };

function sanitizeSettings(input, base = DEFAULT_SETTINGS) {
  const out = { ...base };
  if (!input || typeof input !== 'object') return out;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!(key in input)) continue;
    let v = input[key];
    if (key === 'threeSixesPenalty' && typeof v === 'boolean') v = v ? 'lose_turn' : 'off'; // older saved settings
    const def = DEFAULT_SETTINGS[key];
    const lim = SETTING_LIMITS[key];
    if (typeof def === 'boolean') out[key] = !!v;
    else if (typeof def === 'number') {
      const n = Math.round(Number(v));
      if (Number.isFinite(n)) out[key] = Math.min(lim[1], Math.max(lim[0], n));
    } else if (Array.isArray(lim) && lim.includes(v)) out[key] = v;
  }
  return out;
}

class Game {
  constructor(colors, settings, rng = Math.random) {
    this.settings = sanitizeSettings(settings);
    this.rng = rng;
    this.order = COLORS.filter((c) => colors.includes(c));
    if (this.order.length < 2) throw new Error('Need at least 2 players');
    if (this.settings.teams && this.order.length !== 4) throw new Error('2v2 Teams needs all four seats filled (add bots?)');
    const n = this.settings.tokensPerPlayer;
    this.tokens = {};
    this.shield = {};
    this.captured = {};
    for (const c of this.order) {
      this.tokens[c] = Array(n).fill(-1);
      if (this.settings.startWithTokenOut) this.tokens[c][0] = 0;
      this.shield[c] = Array(n).fill(false);
      this.captured[c] = false;
    }
    this.turn = this.order[Math.floor(rng() * this.order.length)];
    this.phase = 'roll'; // 'roll' | 'move' | 'winner' (paused after first finisher) | 'over'
    this.dice = null;
    this.power = null;
    this.sixStreak = 0;
    this.bonus = 0;
    this.finished = [];
    this.removed = [];
    this.continued = false;
    this.turnNo = 1;
    this.forced = [];      // dev: queued dice values [{value, color|null}]
    this.forcedPower = []; // dev: queued power faces
  }

  // ---------- helpers ----------
  get active() {
    return this.order.filter((c) => !this.removed.includes(c));
  }

  get teams() {
    return !!this.settings.teams;
  }

  partner(color) {
    return this.teams ? PARTNER[color] : null;
  }

  /** Same colour, or partners in teams mode. */
  friendly(a, b) {
    return a === b || (this.teams && TEAM_OF[a] === TEAM_OF[b]);
  }

  /** Whose tokens the player in `seat` moves: their partner's once their own are all home. */
  moverOf(seat) {
    const p = this.partner(seat);
    if (p && this.finished.includes(seat) && !this.removed.includes(p) && !this.finished.includes(p)) return p;
    return seat;
  }

  get mover() {
    return this.moverOf(this.turn);
  }

  /** Can this seat still take turns? */
  seatLive(c) {
    if (this.removed.includes(c)) return false;
    return this.moverOf(c) !== c || !this.finished.includes(c);
  }

  /** In teams mode: the team (pair of colours) whose remaining members are all home, if any. */
  teamDone() {
    for (const t of [0, 1]) {
      const members = this.order.filter((c) => TEAM_OF[c] === t && !this.removed.includes(c));
      if (members.length && members.every((c) => this.finished.includes(c))) return this.order.filter((c) => TEAM_OF[c] === t);
    }
    return null;
  }

  liveTeams() {
    return new Set(this.order.filter((c) => this.seatLive(c)).map((c) => TEAM_OF[c])).size;
  }

  isSafe(abs) {
    return this.settings.safeSquares && SAFE_ABS.includes(abs);
  }

  tokensAt(abs) {
    const out = [];
    for (const c of this.active) {
      this.tokens[c].forEach((p, idx) => {
        if (absOf(c, p) === abs) out.push({ color: c, idx });
      });
    }
    return out;
  }

  opponentBlockAt(abs, color) {
    if (!this.settings.blocks) return false;
    const counts = {};
    for (const t of this.tokensAt(abs)) {
      if (this.friendly(t.color, color)) continue;
      const side = this.teams ? 'team' + TEAM_OF[t.color] : t.color;
      counts[side] = (counts[side] || 0) + 1;
      if (counts[side] >= 2) return true;
    }
    return false;
  }

  capturableAt(abs, color, ignoreSafe = false) {
    if (!ignoreSafe && this.isSafe(abs)) return [];
    return this.tokensAt(abs).filter((t) => !this.friendly(t.color, color) && !this.shield[t.color][t.idx]);
  }

  canEnterHome(color) {
    if (!this.settings.captureToEnterHome) return true;
    const p = this.partner(color);
    return this.captured[color] || (!!p && this.captured[p]);
  }

  canRelease(value) {
    return RELEASE_VALUES[this.settings.releaseOn].includes(value);
  }

  next(color, p) {
    if (p === 50) return this.canEnterHome(color) ? HOME0 : 51;
    if (p === 51) return 0;
    return p + 1;
  }

  releaseMove(color, idx) {
    const abs = OFFSET[color];
    const block = this.opponentBlockAt(abs, color);
    if (block && !this.settings.startCapture) return null;
    const captures = this.capturableAt(abs, color, this.settings.startCapture);
    return { idx, from: -1, to: 0, path: [0], captures, release: true };
  }

  /** Returns the move descriptor or null if illegal. */
  computeMove(color, idx, steps, releaseAllowed) {
    const p = this.tokens[color][idx];
    if (p === undefined || p === FINISH) return null;
    if (p === -1) return releaseAllowed ? this.releaseMove(color, idx) : null;
    const path = [];
    let c = p;
    for (let i = 0; i < steps; i++) {
      if (c === FINISH) {
        if (this.settings.exactFinish) return null;
        break;
      }
      c = this.next(color, c);
      if (c <= 51 && this.opponentBlockAt(absOf(color, c), color)) return null;
      path.push(c);
    }
    const captures = c <= 51 ? this.capturableAt(absOf(color, c), color) : [];
    return { idx, from: p, to: c, path, captures, release: false };
  }

  legalMoves(color, value, doubled = false) {
    const steps = doubled ? value * 2 : value;
    const out = [];
    this.tokens[color].forEach((_, idx) => {
      const m = this.computeMove(color, idx, steps, this.canRelease(value));
      if (m) out.push(m);
    });
    return out;
  }

  swapOptions(color) {
    const mine = [];
    this.tokens[color].forEach((p, idx) => { if (p >= 0 && p <= 51) mine.push(idx); });
    const targets = [];
    for (const c of this.active) {
      if (this.friendly(c, color) || this.finished.includes(c)) continue;
      this.tokens[c].forEach((p, idx) => {
        if (p >= 0 && p <= 51 && !this.shield[c][idx]) targets.push({ color: c, idx });
      });
    }
    return mine.length && targets.length ? { mine, targets } : null;
  }

  rescueOption(color) {
    const idx = this.tokens[color].indexOf(-1);
    if (idx === -1) return null;
    return this.releaseMove(color, idx);
  }

  options() {
    if (this.phase !== 'move') return null;
    const color = this.mover;
    return {
      moves: this.legalMoves(color, this.dice),
      doubleMoves: this.power === 'double' ? this.legalMoves(color, this.dice, true) : [],
      rescue: this.power === 'rescue' ? this.rescueOption(color) : null,
      swap: this.power === 'swap' ? this.swapOptions(color) : null,
    };
  }

  hasAnyOption(o) {
    return o.moves.length > 0 || o.doubleMoves.length > 0 || !!o.rescue || !!o.swap;
  }

  assertTurn(color, phase) {
    if (this.turn !== color) throw new Error('Not your turn');
    if (this.phase !== phase) throw new Error(phase === 'roll' ? 'You have already rolled' : 'Roll the dice first');
  }

  takeForced(color) {
    const i = this.forced.findIndex((f) => !f.color || f.color === color);
    if (i === -1) return null;
    return this.forced.splice(i, 1)[0].value;
  }

  // ---------- actions ----------
  roll(color) {
    this.assertTurn(color, 'roll');
    const value = this.takeForced(color) ?? 1 + Math.floor(this.rng() * 6);
    let power = null;
    if (this.settings.mode === 'power') {
      power = this.forcedPower.length ? this.forcedPower.shift() : POWER_FACES[Math.floor(this.rng() * POWER_FACES.length)];
    }
    this.dice = value;
    this.power = power;
    const events = [{ type: 'roll', color, value, power }];

    this.sixStreak = value === 6 ? this.sixStreak + 1 : 0;
    if (value === 6 && this.settings.threeSixesPenalty !== 'off' && this.sixStreak >= 3) {
      const ev = { type: 'penalty', color };
      if (this.settings.threeSixesPenalty === 'send_home') {
        const mover = this.moverOf(color);
        const idx = this.mostAdvanced(mover);
        if (idx !== -1) {
          ev.sent = { color: mover, idx, from: this.tokens[mover][idx] };
          this.tokens[mover][idx] = -1;
          this.shield[mover][idx] = false;
        }
      }
      events.push(ev);
      this.bonus = 0;
      this.nextTurn(events);
      return events;
    }
    if (value === 6) this.bonus += this.settings.sixBonusRolls;
    if (power === 'extra') this.bonus += 1;

    this.phase = 'move';
    if (!this.hasAnyOption(this.options())) {
      events.push({ type: 'nomove', color });
      this.afterAction(color, events);
    }
    return events;
  }

  applyMove(color, mv, events, extra = {}) {
    this.tokens[color][mv.idx] = mv.to;
    for (const cap of mv.captures) {
      this.tokens[cap.color][cap.idx] = -1;
      this.shield[cap.color][cap.idx] = false;
    }
    events.push({ type: 'move', color, idx: mv.idx, from: mv.from, path: mv.path, captures: mv.captures, release: mv.release, ...extra });
    if (mv.captures.length) {
      this.captured[color] = true;
      this.bonus += this.settings.captureBonusRolls;
    }
    if (this.power === 'shield' && mv.to !== FINISH) {
      this.shield[color][mv.idx] = true;
      events.push({ type: 'shield', color, idx: mv.idx });
    }
    if (mv.to === FINISH) {
      this.bonus += this.settings.homeBonusRolls;
      events.push({ type: 'home', color, idx: mv.idx });
    }
  }

  // `seat` is the player whose turn it is; in teams mode a finished seat moves its partner's tokens.
  move(seat, idx, { double = false } = {}) {
    this.assertTurn(seat, 'move');
    const color = this.moverOf(seat);
    const doubled = !!double && this.power === 'double';
    const steps = doubled ? this.dice * 2 : this.dice;
    const mv = this.computeMove(color, idx, steps, this.canRelease(this.dice));
    if (!mv) throw new Error('That token cannot move');
    const events = [];
    this.applyMove(color, mv, events, { ...(doubled ? { doubled: true } : {}), ...(color !== seat ? { by: seat } : {}) });
    this.afterAction(seat, events, color);
    return events;
  }

  rescue(seat) {
    this.assertTurn(seat, 'move');
    if (this.power !== 'rescue') throw new Error('No rescue available');
    const color = this.moverOf(seat);
    const mv = this.rescueOption(color);
    if (!mv) throw new Error('No token to rescue');
    const events = [];
    this.applyMove(color, mv, events, { rescue: true, ...(color !== seat ? { by: seat } : {}) });
    this.afterAction(seat, events, color);
    return events;
  }

  swap(seat, idx, tColor, tIdx) {
    this.assertTurn(seat, 'move');
    if (this.power !== 'swap') throw new Error('No swap available');
    const color = this.moverOf(seat);
    const opts = this.swapOptions(color);
    if (!opts || !opts.mine.includes(idx) || !opts.targets.some((t) => t.color === tColor && t.idx === tIdx)) {
      throw new Error('Invalid swap');
    }
    const myAbs = absOf(color, this.tokens[color][idx]);
    const theirAbs = absOf(tColor, this.tokens[tColor][tIdx]);
    this.tokens[color][idx] = relOf(color, theirAbs);
    this.tokens[tColor][tIdx] = relOf(tColor, myAbs);
    const events = [{ type: 'swap', color, idx, tColor, tIdx, a: this.tokens[color][idx], b: this.tokens[tColor][tIdx] }];
    this.afterAction(seat, events, color);
    return events;
  }

  afterAction(seat, events, color = seat) {
    if (!this.finished.includes(color) && this.tokens[color].every((p) => p === FINISH)) {
      this.finished.push(color);
      if (this.teams) {
        const done = this.teamDone();
        events.push({ type: 'finish', color, place: this.finished.length, team: true, partnerNext: !done && this.moverOf(color) !== color });
        if (done || this.liveTeams() <= 1) {
          this.finish(events);
          return;
        }
      } else {
        this.bonus = 0;
        events.push({ type: 'finish', color, place: this.finished.length });
      }
      const remaining = this.active.filter((c) => !this.finished.includes(c));
      if (!this.teams && remaining.length <= 1) {
        this.finish(events);
        return;
      }
      if (!this.teams && this.finished.length === 1 && !this.continued) {
        this.phase = 'winner';
        this.dice = null;
        this.power = null;
        events.push({ type: 'winner', color });
        return;
      }
    }
    if (this.bonus > 0 && this.seatLive(seat)) {
      this.bonus--;
      this.phase = 'roll';
      events.push({ type: 'bonus', color: seat, left: this.bonus });
      return;
    }
    this.nextTurn(events);
  }

  nextTurn(events) {
    this.sixStreak = 0;
    this.bonus = 0;
    const live = this.order.filter((c) => this.seatLive(c));
    if (live.length === 0) return;
    let i = this.order.indexOf(this.turn);
    for (let k = 0; k < this.order.length; k++) {
      i = (i + 1) % this.order.length;
      if (live.includes(this.order[i])) break;
    }
    this.turn = this.order[i];
    this.shield[this.turn] = this.shield[this.turn].map(() => false);
    this.phase = 'roll';
    this.turnNo++;
    events.push({ type: 'turn', color: this.turn });
  }

  /** Index of the token furthest along its path (out of the yard, not finished), or -1. */
  mostAdvanced(color) {
    // p 51 is the square just past the home entry: it still needs a full lap, so it is the least advanced.
    const rank = (p) => (p === 51 ? -0.5 : p);
    let best = -1;
    this.tokens[color].forEach((p, idx) => {
      if (p < 0 || p === FINISH) return;
      if (best === -1 || rank(p) > rank(this.tokens[color][best])) best = idx;
    });
    return best;
  }

  progress(color) {
    return this.tokens[color].reduce((s, p) => s + (p === -1 ? 0 : p === FINISH ? 60 : p >= HOME0 ? p - 1 : Math.min(p, 50) + 1), 0);
  }

  finish(events) {
    if (this.teams) {
      // winning team: the one that got everybody home, else the one further ahead
      const teamScore = (t) => this.order.filter((c) => TEAM_OF[c] === t && !this.removed.includes(c)).reduce((s, c) => s + this.progress(c), 0)
        - (this.order.some((c) => TEAM_OF[c] === t && !this.removed.includes(c)) ? 0 : 1e6);
      const done = this.teamDone();
      const win = done ? TEAM_OF[done[0]] : (teamScore(0) >= teamScore(1) ? 0 : 1);
      const byFinish = (a, b) => {
        const fa = this.finished.indexOf(a), fb = this.finished.indexOf(b);
        if (fa >= 0 || fb >= 0) return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
        return this.progress(b) - this.progress(a);
      };
      const side = (t) => this.order.filter((c) => TEAM_OF[c] === t).sort(byFinish);
      this.winningTeam = side(win);
      this.ranking = [...side(win), ...side(1 - win)];
      this.phase = 'over';
      this.dice = null;
      this.power = null;
      events.push({ type: 'gameover', ranking: this.ranking, team: this.winningTeam });
      return;
    }
    const rest = this.active.filter((c) => !this.finished.includes(c)).sort((a, b) => this.progress(b) - this.progress(a));
    this.ranking = [...this.finished, ...rest, ...this.removed];
    this.phase = 'over';
    this.dice = null;
    this.power = null;
    events.push({ type: 'gameover', ranking: this.ranking });
  }

  // ---------- host controls ----------
  hostContinue() {
    if (this.phase !== 'winner') throw new Error('Nothing to continue');
    this.continued = true;
    const events = [];
    this.nextTurn(events);
    return events;
  }

  hostEnd() {
    const events = [];
    this.finish(events);
    return events;
  }

  removeColor(color) {
    if (!this.order.includes(color) || this.removed.includes(color)) return [];
    this.removed.push(color);
    this.tokens[color] = this.tokens[color].map(() => -1);
    const events = [{ type: 'removed', color }];
    if (this.phase === 'over') return events;
    const remaining = this.active.filter((c) => !this.finished.includes(c));
    const over = this.teams ? (this.liveTeams() <= 1 || !!this.teamDone()) : remaining.length <= 1;
    if (over) {
      this.finish(events);
    } else if (this.turn === color && this.phase !== 'winner') {
      this.nextTurn(events);
    }
    return events;
  }

  /** Rename colours (old -> new), keeping every player's relative progress. */
  remapColors(mapping) {
    const m = (c) => (c && mapping[c]) || c;
    const remapObj = (obj) => {
      const out = {};
      for (const k of Object.keys(obj)) out[m(k)] = obj[k];
      return out;
    };
    this.tokens = remapObj(this.tokens);
    this.shield = remapObj(this.shield);
    this.captured = remapObj(this.captured);
    const set = this.order.map(m);
    this.order = COLORS.filter((c) => set.includes(c));
    this.turn = m(this.turn);
    this.finished = this.finished.map(m);
    this.removed = this.removed.map(m);
    if (this.ranking) this.ranking = this.ranking.map(m);
    if (this.winningTeam) this.winningTeam = this.winningTeam.map(m);
    this.forced = this.forced.map((f) => ({ ...f, color: f.color ? m(f.color) : null }));
  }

  // ---------- dev tools ----------
  devPlace(color, idx, p) {
    if (!this.tokens[color] || this.tokens[color][idx] === undefined) throw new Error('No such token');
    p = Math.round(Number(p));
    if (!(p >= -1 && p <= FINISH)) throw new Error('Position must be between -1 and 57');
    this.tokens[color][idx] = p;
    return [{ type: 'place', color, idx, p }];
  }

  devSetTurn(color) {
    if (!this.seatLive(color)) throw new Error('Colour not playing');
    this.turn = color;
    this.phase = 'roll';
    this.dice = null;
    this.power = null;
    this.bonus = 0;
    this.sixStreak = 0;
    return [{ type: 'turn', color }];
  }

  toJSON() {
    const opts = this.options();
    const slim = (list) => list.map((mv) => ({ idx: mv.idx, from: mv.from, to: mv.to, captures: mv.captures.length }));
    return {
      order: this.order,
      tokens: this.tokens,
      shield: this.shield,
      captured: this.captured,
      turn: this.turn,
      mover: this.phase === 'over' ? null : this.mover,
      teams: this.teams,
      winningTeam: this.winningTeam || null,
      phase: this.phase,
      dice: this.dice,
      power: this.power,
      bonus: this.bonus,
      sixStreak: this.sixStreak,
      finished: this.finished,
      removed: this.removed,
      ranking: this.ranking || null,
      turnNo: this.turnNo,
      options: opts && {
        moves: slim(opts.moves),
        doubleMoves: slim(opts.doubleMoves),
        rescue: !!opts.rescue,
        swap: opts.swap,
      },
    };
  }
}

module.exports = { Game, PARTNER, TEAM_OF, DEFAULT_SETTINGS, sanitizeSettings, POWER_FACES, RELEASE_VALUES, FINISH, HOME0 };
