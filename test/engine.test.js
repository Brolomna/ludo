'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game, FINISH } = require('../src/engine.js');
const B = require('../public/js/board.js');

const rng0 = () => 0; // first player = first colour in order
function game(colors = ['red', 'green'], settings = {}) {
  return new Game(colors, settings, rng0);
}
function rig(g, ...values) {
  values.forEach((value) => g.forced.push({ value, color: null }));
}

test('board geometry is consistent', () => {
  assert.equal(B.TRACK.length, 52);
  const keys = new Set(B.TRACK.map((c) => c.join(',')));
  assert.equal(keys.size, 52);
  for (const c of B.COLORS) {
    // start squares are at the documented coordinates
    const start = B.TRACK[B.OFFSET[c]];
    assert.deepEqual(start, { red: [6, 1], green: [1, 8], yellow: [8, 13], blue: [13, 6] }[c]);
    // the last track square (rel 50) is adjacent to the first home-column square
    const last = B.TRACK[B.absOf(c, 50)];
    const hc = B.HOME_COL[c][0];
    assert.equal(Math.abs(last[0] - hc[0]) + Math.abs(last[1] - hc[1]), 1, c);
  }
});

test('needs a 6 to release and the 6 gives a bonus roll', () => {
  const g = game();
  assert.equal(g.turn, 'red');
  rig(g, 3);
  const ev = g.roll('red');
  assert.ok(ev.some((e) => e.type === 'nomove'));
  assert.equal(g.turn, 'green');
  rig(g, 6);
  g.roll('green');
  assert.equal(g.phase, 'move');
  g.move('green', 0);
  assert.equal(g.tokens.green[0], 0);
  assert.equal(g.turn, 'green', 'six grants another roll');
  assert.equal(g.phase, 'roll');
});

test('release on 6 or 1 house rule', () => {
  const g = game(['red', 'green'], { releaseOn: 'six_one' });
  rig(g, 1);
  g.roll('red');
  assert.equal(g.phase, 'move');
  g.move('red', 2);
  assert.equal(g.tokens.red[2], 0);
  assert.equal(g.turn, 'green');
});

test('capture sends token home and grants bonus roll', () => {
  const g = game();
  g.tokens.red[0] = 10;
  g.tokens.green[0] = B.relOf('green', B.absOf('red', 14));
  rig(g, 4);
  g.roll('red');
  const ev = g.move('red', 0);
  const mv = ev.find((e) => e.type === 'move');
  assert.deepEqual(mv.captures, [{ color: 'green', idx: 0 }]);
  assert.equal(g.tokens.green[0], -1);
  assert.equal(g.turn, 'red');
  assert.equal(g.phase, 'roll');
});

test('no capture on safe squares, and capture bonus can be disabled', () => {
  const g = game(['red', 'green'], { captureBonusRolls: 0 });
  g.tokens.red[0] = 4;
  g.tokens.green[0] = B.relOf('green', 8); // star square
  rig(g, 4);
  g.roll('red');
  g.move('red', 0);
  assert.equal(g.tokens.green[0], B.relOf('green', 8));
  assert.equal(g.turn, 'green');

  g.tokens.red[1] = 1;
  g.tokens.green[1] = B.relOf('green', B.absOf('red', 3));
  rig(g, 1);
  g.roll('green'); // green moves something irrelevant
  g.move('green', 0);
  rig(g, 2);
  g.roll('red');
  g.move('red', 1);
  assert.equal(g.tokens.green[1], -1);
  assert.equal(g.turn, 'green', 'no bonus roll when captureBonusRolls is 0');
});

test('three sixes in a row forfeits the turn', () => {
  const g = game();
  g.tokens.red[0] = 0;
  rig(g, 6, 6, 6);
  g.roll('red'); g.move('red', 0);
  g.roll('red'); g.move('red', 0);
  const ev = g.roll('red');
  assert.ok(ev.some((e) => e.type === 'penalty'));
  assert.equal(g.turn, 'green');
  assert.equal(g.tokens.red[0], 12);
});

test('exact roll needed to finish; home grants bonus', () => {
  const g = game();
  g.tokens.red[0] = 55;
  rig(g, 4);
  g.roll('red');
  assert.equal(g.turn, 'green', 'overshoot = no move');
  rig(g, 1);
  g.roll('green');
  rig(g, 2);
  g.roll('red');
  const ev = g.move('red', 0);
  assert.ok(ev.some((e) => e.type === 'home'));
  assert.equal(g.tokens.red[0], FINISH);
  assert.equal(g.turn, 'red');
});

test('non-exact finish lets overshoot finish', () => {
  const g = game(['red', 'green'], { exactFinish: false });
  g.tokens.red[0] = 55;
  rig(g, 5);
  g.roll('red');
  g.move('red', 0);
  assert.equal(g.tokens.red[0], FINISH);
});

test('blocks stop opponents passing', () => {
  const g = game(['red', 'green'], { blocks: true });
  const rel = B.relOf('green', B.absOf('red', 5));
  g.tokens.green[0] = rel;
  g.tokens.green[1] = rel;
  g.tokens.red[0] = 3;
  rig(g, 4);
  g.roll('red');
  assert.equal(g.turn, 'green', 'red cannot pass the block');
});

test('capture-to-enter-home makes tokens lap', () => {
  const g = game(['red', 'green'], { captureToEnterHome: true });
  g.tokens.red[0] = 49;
  rig(g, 4);
  g.roll('red');
  const ev = g.move('red', 0);
  assert.deepEqual(ev.find((e) => e.type === 'move').path, [50, 51, 0, 1]);
  g.captured.green = true;
  g.tokens.green[0] = 49;
  rig(g, 3);
  g.roll('green');
  g.move('green', 0);
  assert.equal(g.tokens.green[0], 53);
});

test('first finisher pauses for host, continue resumes, last player ends game', () => {
  const g = game(['red', 'green', 'yellow'], { tokensPerPlayer: 1 });
  g.tokens.red[0] = 56;
  rig(g, 1);
  g.roll('red');
  const ev = g.move('red', 0);
  assert.ok(ev.some((e) => e.type === 'winner'));
  assert.equal(g.phase, 'winner');
  g.hostContinue();
  assert.equal(g.turn, 'green');
  g.tokens.green[0] = 56;
  rig(g, 1);
  g.roll('green');
  const ev2 = g.move('green', 0);
  assert.ok(ev2.some((e) => e.type === 'gameover'));
  assert.deepEqual(g.ranking, ['red', 'green', 'yellow']);
});

test('forced rolls can target a colour', () => {
  const g = game();
  g.forced.push({ value: 6, color: 'green' });
  g.forced.push({ value: 2, color: null });
  const ev = g.roll('red');
  assert.equal(ev[0].value, 2);
  const ev2 = g.roll('green');
  assert.equal(ev2[0].value, 6);
});

test('power dice: double, shield, swap, rescue', () => {
  const g = game(['red', 'green'], { mode: 'power' });
  g.tokens.red[0] = 0;
  rig(g, 3);
  g.forcedPower.push('double');
  g.roll('red');
  assert.equal(g.options().doubleMoves.length, 1);
  g.move('red', 0, { double: true });
  assert.equal(g.tokens.red[0], 6);

  rig(g, 2); g.forcedPower.push('rescue');
  g.roll('green');
  g.rescue('green');
  assert.equal(g.tokens.green[0], 0);

  rig(g, 1); g.forcedPower.push('shield');
  g.roll('red');
  g.move('red', 0);
  assert.equal(g.shield.red[0], true);

  // green lands on the shielded red token: no capture
  g.tokens.green[0] = B.relOf('green', B.absOf('red', 7)) - 2;
  rig(g, 2); g.forcedPower.push('blank');
  g.roll('green');
  g.move('green', 0);
  assert.equal(g.tokens.red[0], 7);
  // shield expires when red's turn starts
  assert.equal(g.shield.red[0], false);

  rig(g, 1); g.forcedPower.push('swap');
  g.roll('red');
  const before = { r: B.absOf('red', g.tokens.red[0]), gr: B.absOf('green', g.tokens.green[0]) };
  g.swap('red', 0, 'green', 0);
  assert.equal(B.absOf('red', g.tokens.red[0]), before.gr);
  assert.equal(B.absOf('green', g.tokens.green[0]), before.r);
});

test('remapColors keeps progress', () => {
  const g = game(['red', 'green']);
  g.tokens.red[0] = 20;
  g.remapColors({ red: 'blue', green: 'red' });
  assert.deepEqual(g.order, ['red', 'blue']);
  assert.equal(g.tokens.blue[0], 20);
  assert.equal(g.turn, 'blue');
});

test('removing a player hands the turn on and can end the game', () => {
  const g = game(['red', 'green', 'blue']);
  g.removeColor('red');
  assert.equal(g.turn, 'green');
  const ev = g.removeColor('blue');
  assert.ok(ev.some((e) => e.type === 'gameover'));
});

test('random full games terminate', () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 30; n++) {
    const g = new Game(['red', 'green', 'yellow', 'blue'], { mode: n % 2 ? 'power' : 'classic', blocks: n % 3 === 0, captureToEnterHome: n % 4 === 0 }, rng);
    let guard = 0;
    while (g.phase !== 'over' && guard++ < 20000) {
      if (g.phase === 'winner') { g.hostContinue(); continue; }
      if (g.phase === 'roll') { g.roll(g.turn); continue; }
      const o = g.options();
      if (o.moves.length) g.move(g.turn, o.moves[Math.floor(rng() * o.moves.length)].idx);
      else if (o.doubleMoves.length) g.move(g.turn, o.doubleMoves[0].idx, { double: true });
      else if (o.rescue) g.rescue(g.turn);
      else g.swap(g.turn, o.swap.mine[0], o.swap.targets[0].color, o.swap.targets[0].idx);
    }
    assert.equal(g.phase, 'over', 'game ' + n + ' finished');
    assert.equal(g.ranking.length, 4);
  }
});

// ---------------- 2v2 teams ----------------
const ALL = ['red', 'green', 'yellow', 'blue'];
function teamGame(settings = {}) {
  const g = new Game(ALL, { teams: true, ...settings }, rng0);
  g.turn = 'red';
  return g;
}

test('teams need four players', () => {
  assert.throws(() => new Game(['red', 'green'], { teams: true }, rng0), /four/);
});

test('partners cannot capture each other but opponents can', () => {
  const g = teamGame();
  g.tokens.red[0] = 10;
  g.tokens.yellow[0] = B.relOf('yellow', B.absOf('red', 14));
  rig(g, 4);
  g.roll('red');
  g.move('red', 0);
  assert.equal(g.tokens.yellow[0], B.relOf('yellow', B.absOf('red', 14)), 'partner untouched');
  assert.equal(g.turn, 'green', 'no capture bonus');

  g.tokens.green[0] = 1;
  g.tokens.blue[0] = B.relOf('blue', B.absOf('green', 4)); // partner of green
  g.tokens.red[1] = B.relOf('red', B.absOf('green', 3));    // opponent
  rig(g, 2);
  g.roll('green');
  const ev = g.move('green', 0);
  assert.deepEqual(ev.find((e) => e.type === 'move').captures, [{ color: 'red', idx: 1 }]);
});

test('mixed team blockade stops opponents, but not the team', () => {
  const g = teamGame({ blocks: true });
  const abs = B.absOf('green', 5);
  g.tokens.red[0] = B.relOf('red', abs);
  g.tokens.yellow[0] = B.relOf('yellow', abs);
  g.tokens.green[0] = 3;
  g.turn = 'green';
  rig(g, 4);
  g.roll('green');
  assert.equal(g.turn, 'yellow', 'green blocked -> no move');
  // yellow can pass its own team blockade
  g.tokens.yellow[1] = B.relOf('yellow', abs) - 2;
  rig(g, 4);
  g.roll('yellow');
  assert.equal(g.phase, 'move');
  assert.ok(g.options().moves.some((m) => m.idx === 1));
});

test('finished player rolls for partner, team wins when both are home', () => {
  const g = teamGame({ tokensPerPlayer: 1, homeBonusRolls: 0 });
  g.tokens.red[0] = 56;
  rig(g, 1);
  g.roll('red');
  const ev = g.move('red', 0);
  assert.ok(ev.some((e) => e.type === 'finish' && e.partnerNext));
  assert.equal(g.phase, 'roll', 'no winner pause in teams');
  assert.equal(g.turn, 'green');
  // advance to red's seat again
  g.devSetTurn('red');
  assert.equal(g.mover, 'yellow');
  g.tokens.yellow[0] = 55;
  rig(g, 2);
  g.roll('red');
  assert.deepEqual(g.options().moves.map((m) => m.idx), [0]);
  const ev2 = g.move('red', 0);
  assert.equal(ev2.find((e) => e.type === 'move').by, 'red');
  assert.ok(ev2.some((e) => e.type === 'gameover'));
  assert.deepEqual(g.winningTeam, ['red', 'yellow']);
  assert.deepEqual(g.ranking.slice(0, 2), ['red', 'yellow']);
});

test('capture-to-enter-home is shared by the team', () => {
  const g = teamGame({ captureToEnterHome: true });
  g.captured.yellow = true;
  g.tokens.red[0] = 49;
  rig(g, 3);
  g.roll('red');
  g.move('red', 0);
  assert.equal(g.tokens.red[0], 53);
});

test('swap cannot target your partner', () => {
  const g = teamGame({ mode: 'power' });
  g.tokens.red[0] = 5;
  g.tokens.yellow[0] = 5;
  g.forcedPower.push('swap');
  rig(g, 3);
  g.roll('red');
  assert.equal(g.options().swap, null);
});

test('leaving player: a team with nobody left loses', () => {
  const g = teamGame();
  g.removeColor('green');
  assert.notEqual(g.phase, 'over');
  const ev = g.removeColor('blue');
  assert.ok(ev.some((e) => e.type === 'gameover'));
  assert.deepEqual(g.winningTeam, ['red', 'yellow']);
});

test('random team games terminate', () => {
  let seed = 11;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 30; n++) {
    const g = new Game(ALL, { teams: true, mode: n % 2 ? 'power' : 'classic', blocks: n % 3 === 0, tokensPerPlayer: 1 + (n % 4) }, rng);
    let guard = 0;
    while (g.phase !== 'over' && guard++ < 30000) {
      if (g.phase === 'roll') { g.roll(g.turn); continue; }
      const o = g.options();
      if (o.moves.length) g.move(g.turn, o.moves[Math.floor(rng() * o.moves.length)].idx);
      else if (o.doubleMoves.length) g.move(g.turn, o.doubleMoves[0].idx, { double: true });
      else if (o.rescue) g.rescue(g.turn);
      else g.swap(g.turn, o.swap.mine[0], o.swap.targets[0].color, o.swap.targets[0].idx);
    }
    assert.equal(g.phase, 'over', 'team game ' + n);
    assert.equal(g.winningTeam.length, 2);
    assert.ok(g.winningTeam.every((c) => g.tokens[c].every((p) => p === FINISH)));
  }
});

test('three sixes can send the most advanced token home', () => {
  const g = game(['red', 'green'], { threeSixesPenalty: 'send_home' });
  g.tokens.red[0] = 0;
  g.tokens.red[1] = 40;
  g.tokens.red[2] = 53; // in the home column: still the most advanced
  rig(g, 6, 6, 6);
  g.roll('red'); g.move('red', 0);
  g.roll('red'); g.move('red', 0);
  const ev = g.roll('red');
  const pen = ev.find((e) => e.type === 'penalty');
  assert.deepEqual(pen.sent, { color: 'red', idx: 2, from: 53 });
  assert.deepEqual(g.tokens.red.slice(0, 3), [12, 40, -1]);
  assert.equal(g.turn, 'green');
});

test('three sixes with no tokens out just loses the turn; old boolean settings still work', () => {
  const g = game(['red', 'green'], { threeSixesPenalty: 'send_home' });
  g.sixStreak = 2;
  rig(g, 6);
  const ev = g.roll('red');
  assert.equal(ev.find((e) => e.type === 'penalty').sent, undefined);
  assert.equal(new Game(['red', 'green'], { threeSixesPenalty: true }, rng0).settings.threeSixesPenalty, 'lose_turn');
  assert.equal(new Game(['red', 'green'], { threeSixesPenalty: false }, rng0).settings.threeSixesPenalty, 'off');
});

test('three sixes penalty can be turned off', () => {
  const g = game(['red', 'green'], { threeSixesPenalty: 'off' });
  g.tokens.red[0] = 0;
  rig(g, 6, 6, 6);
  for (let i = 0; i < 3; i++) { g.roll('red'); g.move('red', 0); }
  assert.equal(g.tokens.red[0], 18);
  assert.equal(g.turn, 'red');
});
