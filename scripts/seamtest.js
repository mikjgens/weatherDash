// Headless seam test. Lays out the real panel rectangles on a forced-size
// blessed screen with dockBorders, renders, then scans screen.lines for
// doubled vertical borders (││) and hanging horizontal stubs.
//
//   node scripts/seamtest.js            # test both modes at all sizes
//
// Mode "contrib" = percentage placement exactly like blessed-contrib's grid.
// Mode "snap"    = integer shared-border placement (the fix under test).

const blessed = require('blessed');
const { createGrid } = require('../core/gridLayout');

// Real layout: [row, col, rowSpan, colSpan, hasBorder]
const PANELS = [
  [8, 0, 3, 1.5, true],     // logBox / INTEL FEED
  [0, 0, 2, 4, true],       // radio (2 rows; took the SIGNAL FEED row, removed 2026-06-16)
  [0, 4, 2, 3.5, true],       // market
  [0, 7.5, 2, 1.5, true],   // clock LCD
  [0, 9, 2, 1, true],       // cycle
  [0, 10, 2, 2, true],      // worldClock
  [2, 0, 6, 4, true],       // floridaMap
  [2, 8, 3, 4, true],       // telemetry
  [2, 4, 6, 4, true],       // auxBox
  [5, 8, 3, 4, true],       // radar
  [8, 1.5, 3, 5, true],     // seismic worldMap
  [8, 6.5, 3, 2.5, true],   // seismic sidePanel
  [8, 9, 3, 3, true],       // alerts
  // bottom bar (11,0,1,12) has no border -> skip
];

const ROWS = 12, COLS = 12;

// --- placement strategies -------------------------------------------------

// blessed-contrib grid: independent percentage strings for left/top/width/height.
function contribPos(row, col, rowSpan, colSpan) {
  return {
    top: (row * (100 / ROWS)) + '%',
    left: (col * (100 / COLS)) + '%',
    width: (colSpan * (100 / COLS)) + '%',
    height: (rowSpan * (100 / ROWS)) + '%',
  };
}

// The "snap" mode uses the real createGrid() from core/gridLayout.js (see
// place()), so this harness verifies the actually-shipped placement math.

// --- harness --------------------------------------------------------------

function buildScreen(W, H) {
  const screen = blessed.screen({
    smartCSR: true,
    dockBorders: true,
    output: new (require('stream').Writable)({ write(c, e, cb) { cb(); } }),
  });
  screen.program.cols = W;
  screen.program.rows = H;
  // blessed allocates this.lines lazily on alloc(); force it to the forced size.
  screen.alloc();
  return screen;
}

function place(screen, mode, W, H) {
  if (mode === 'snap') {
    // Exercise the REAL shipped module so this test guards production code.
    const grid = createGrid(screen, { rows: ROWS, cols: COLS });
    for (const [row, col, rs, cs] of PANELS) {
      grid.set(row, col, rs, cs, blessed.box, {
        border: { type: 'line' }, style: { border: { fg: 'cyan' } },
      });
    }
    return;
  }
  for (const [row, col, rs, cs] of PANELS) {
    blessed.box({
      parent: screen,
      ...contribPos(row, col, rs, cs),
      border: { type: 'line' },
      style: { border: { fg: 'cyan' } },
    });
  }
}

// vertical border chars (have a vertical component)
const VBORDER = new Set('│┤├┼┐┘┌└╮╯╭╰'.split(''));
// horizontal border chars
const HBORDER = new Set('─┤├┼┬┴┐┘┌└'.split(''));

const ch = (lines, x, y) => (lines[y] && lines[y][x] && lines[y][x][1]) || '';

function scan(screen) {
  const lines = screen.lines;
  const W = screen.width, H = screen.height;
  let doubledV = 0, doubledH = 0;
  const samples = [];
  for (let y = 0; y < H; y++) {
    if (!lines[y]) continue;
    for (let x = 0; x + 1 < W; x++) {
      if (VBORDER.has(ch(lines, x, y)) && VBORDER.has(ch(lines, x + 1, y))) {
        doubledV++;
        if (samples.length < 8) samples.push(`  V y=${y} x=${x} '${ch(lines, x, y)}${ch(lines, x + 1, y)}'`);
      }
    }
  }
  // doubled horizontal: a pure '─' directly above another pure '─'
  for (let y = 0; y + 1 < H; y++) {
    for (let x = 0; x < W; x++) {
      if (ch(lines, x, y) === '─' && ch(lines, x, y + 1) === '─') {
        doubledH++;
        if (samples.length < 12) samples.push(`  H x=${x} y=${y} stacked '─'`);
      }
    }
  }
  // outer frame must reach the last visible column / first column
  const leftFrame = ch(lines, 0, Math.floor(H / 2));
  const rightFrame = ch(lines, W - 1, Math.floor(H / 2));
  const topFrame = ch(lines, Math.floor(W / 2), 0);
  return { doubledV, doubledH, samples, leftFrame, rightFrame, topFrame };
}

function run(mode, W, H) {
  const screen = buildScreen(W, H);
  place(screen, mode, W, H);
  screen.render();
  const r = scan(screen);
  screen.destroy();
  console.log(`mode=${mode}  size=${W}x${H}  doubledV=${r.doubledV} doubledH=${r.doubledH}  ` +
    `frame[L'${r.leftFrame}' R'${r.rightFrame}' T'${r.topFrame}']`);
  if (mode === 'snap' && r.samples.length) console.log(r.samples.join('\n'));
  return r.doubledV + r.doubledH;
}

const SIZES = [[213, 60], [213, 66], [271, 75]];
let totalSnap = 0;
for (const [W, H] of SIZES) {
  run('contrib', W, H);
  totalSnap += run('snap', W, H);
  console.log('');
}
console.log(totalSnap === 0
  ? 'PASS: snap layout has zero doubled seams at all tested sizes'
  : `FAIL: snap layout still has ${totalSnap} doubled seams`);
if (totalSnap) process.exitCode = 1;
