'use strict';
const { absOf, SAFE_ABS } = require('../public/js/board.js');
const { FINISH, HOME0 } = require('./engine.js');

function scoreMove(game, color, mv) {
  let s = 0;
  if (mv.captures.length) s += 60 + mv.captures.length * 10;
  if (mv.to === FINISH) s += 50;
  if (mv.release) s += 35;
  if (mv.to >= HOME0 && mv.from < HOME0) s += 25;
  const abs = absOf(color, mv.to);
  if (abs !== null && SAFE_ABS.includes(abs)) s += 12;
  // danger: opponent tokens within 6 squares behind the landing square
  if (abs !== null && !(game.settings.safeSquares && SAFE_ABS.includes(abs))) {
    for (const c of game.active) {
      if (game.friendly(c, color)) continue;
      for (const p of game.tokens[c]) {
        const a = absOf(c, p);
        if (a === null) continue;
        const d = (abs - a + 52) % 52;
        if (d > 0 && d <= 6) s -= 15;
      }
    }
  }
  s += (mv.from >= 0 ? mv.from : 0) / 10; // advance leaders a bit
  return s;
}

/** Pick the bot's action for the current game state. */
function chooseAction(game) {
  if (game.phase === 'roll') return { type: 'roll' };
  const color = game.mover;
  const o = game.options();
  let best = null;
  for (const mv of o.moves) {
    const s = scoreMove(game, color, mv);
    if (!best || s > best.s) best = { s, action: { type: 'move', idx: mv.idx } };
  }
  for (const mv of o.doubleMoves) {
    const s = scoreMove(game, color, mv) + 2;
    if (!best || s > best.s) best = { s, action: { type: 'move', idx: mv.idx, double: true } };
  }
  if (o.rescue) {
    const s = 34;
    if (!best || s > best.s) best = { s, action: { type: 'rescue' } };
  }
  if (!best && o.swap) {
    return { type: 'swap', idx: o.swap.mine[0], tColor: o.swap.targets[0].color, tIdx: o.swap.targets[0].idx };
  }
  return best && best.action;
}

module.exports = { chooseAction };
