/*
 * Board geometry shared by the server (rules engine) and the browser (rendering).
 *
 * Progress value `p` of a token, relative to its own colour:
 *   -1        in the yard (not released yet)
 *   0..50     on the shared track (0 = own start square, 50 = square before the home column)
 *   51        the square just past the home entry (only reached when a token has to
 *             do another lap, e.g. "capture before entering home" rule or a swap)
 *   52..56    the colour's home column
 *   57        finished (in the centre)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LudoBoard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const COLORS = ['red', 'green', 'yellow', 'blue'];
  const OFFSET = { red: 0, green: 13, yellow: 26, blue: 39 };
  const SAFE_ABS = [0, 8, 13, 21, 26, 34, 39, 47];
  const START_ABS = [0, 13, 26, 39];
  const HOME0 = 52;
  const FINISH = 57;

  // 52 track squares as [row, col] on a 15x15 grid, clockwise starting at red's start.
  const TRACK = [];
  for (let c = 1; c <= 5; c++) TRACK.push([6, c]);
  for (let r = 5; r >= 0; r--) TRACK.push([r, 6]);
  TRACK.push([0, 7]);
  for (let r = 0; r <= 5; r++) TRACK.push([r, 8]);
  for (let c = 9; c <= 14; c++) TRACK.push([6, c]);
  TRACK.push([7, 14]);
  for (let c = 14; c >= 9; c--) TRACK.push([8, c]);
  for (let r = 9; r <= 14; r++) TRACK.push([r, 8]);
  TRACK.push([14, 7]);
  for (let r = 14; r >= 9; r--) TRACK.push([r, 6]);
  for (let c = 5; c >= 0; c--) TRACK.push([8, c]);
  TRACK.push([7, 0]);
  TRACK.push([6, 0]);

  const HOME_COL = { red: [], green: [], yellow: [], blue: [] };
  for (let i = 1; i <= 5; i++) {
    HOME_COL.red.push([7, i]);
    HOME_COL.green.push([i, 7]);
    HOME_COL.yellow.push([7, 14 - i]);
    HOME_COL.blue.push([14 - i, 7]);
  }

  // Yard corner origin [row, col] of each 6x6 base.
  const YARD_ORIGIN = { red: [0, 0], green: [0, 9], yellow: [9, 9], blue: [9, 0] };
  const YARD_SPOTS = [[1.9, 1.9], [1.9, 4.1], [4.1, 1.9], [4.1, 4.1]]; // [y, x] inside the base
  // Finished tokens sit in their colour's triangle in the centre.
  const FINISH_CENTER = { red: [7.5, 6.75], green: [6.75, 7.5], yellow: [7.5, 8.25], blue: [8.25, 7.5] };

  function absOf(color, p) {
    if (p < 0 || p > 51) return null;
    return (OFFSET[color] + p) % 52;
  }

  function relOf(color, abs) {
    return (abs - OFFSET[color] + 52) % 52;
  }

  /** Centre of the cell where the token is drawn, in cell units {x, y}. */
  function pointFor(color, p, idx) {
    if (p === -1) {
      const [oy, ox] = YARD_ORIGIN[color];
      const [sy, sx] = YARD_SPOTS[idx % 4];
      return { x: ox + sx, y: oy + sy };
    }
    if (p === FINISH) {
      const [cy, cx] = FINISH_CENTER[color];
      const d = [[-0.28, -0.28], [-0.28, 0.28], [0.28, -0.28], [0.28, 0.28]][idx % 4];
      const vertical = color === 'green' || color === 'blue';
      return { x: cx + (vertical ? d[1] : d[0] * 0.6), y: cy + (vertical ? d[0] * 0.6 : d[1]) };
    }
    let cell;
    if (p >= HOME0) cell = HOME_COL[color][p - HOME0];
    else cell = TRACK[absOf(color, p)];
    return { x: cell[1] + 0.5, y: cell[0] + 0.5 };
  }

  /** Key identifying the physical square (for stacking several tokens). */
  function cellKey(color, p, idx) {
    if (p === -1) return 'yard-' + color + '-' + idx;
    if (p === FINISH) return 'fin-' + color + '-' + idx;
    if (p >= HOME0) return 'hc-' + color + '-' + p;
    return 't-' + absOf(color, p);
  }

  return { COLORS, OFFSET, SAFE_ABS, START_ABS, HOME0, FINISH, TRACK, HOME_COL, YARD_ORIGIN, absOf, relOf, pointFor, cellKey };
});
