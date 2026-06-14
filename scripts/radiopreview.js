// Headless preview of the RADIO panel — stubs VLC (no real audio/process),
// renders the real module, lets the spectrum animate a few frames, and writes
// an SVG reproducing each cell so the Winamp look can be checked by eye.
//   node scripts/radiopreview.js  ->  /tmp/radio.svg

const fs = require('fs');
const cp = require('child_process');
const { EventEmitter } = require('events');
const blessed = require('blessed');
const bcolors = require('blessed/lib/colors');
const { createGrid } = require('../core/gridLayout');

const W = 213, H = 66;

// stub VLC so nothing launches; pretend it's installed
const realExists = fs.existsSync;
fs.existsSync = (p) => (String(p).includes('VLC.app') ? true : realExists(p));
cp.spawn = function () {
  const proc = new EventEmitter();
  proc.stdin = { write() {} };
  proc.stdout = new EventEmitter();
  proc.kill = () => {};
  return proc;
};

const screen = blessed.screen({
  smartCSR: true, dockBorders: true, terminal: 'xterm-256color',
  output: new (require('stream').Writable)({ write(c, e, cb) { cb(); } })
});
screen.program.cols = W; screen.program.rows = H;
screen.alloc();

const grid = createGrid(screen, { rows: 12, cols: 12 });
const { createRadio } = require('../ui/radioModule');
const ctl = createRadio(grid, screen, { log() {} });

setTimeout(() => { ctl.playCurrent(); }, 100);   // kick the analyzer to life
setTimeout(() => { screen.render(); writeSvg(); process.exit(0); }, 1200);

function idxToRgb(idx, dflt) {
  if (idx === 0x1ff || idx == null) return dflt;
  return bcolors.vcolors[idx] || dflt;
}
const rgb = a => `rgb(${a[0]},${a[1]},${a[2]})`;

// block char -> {x,y,w,h fractions} fill rect (fractions of the cell)
const LOWER = { '▁': 1 / 8, '▂': 2 / 8, '▃': 3 / 8, '▄': 4 / 8, '▅': 5 / 8, '▆': 6 / 8, '▇': 7 / 8 };

function writeSvg() {
  const CWp = 8, CHp = 16;
  const lines = screen.lines;
  const cols = 74, rows = 14;   // radio panel sits in the top-left
  let svg = `<svg viewBox="0 0 ${cols * CWp} ${rows * CHp}" xmlns="http://www.w3.org/2000/svg">`;
  svg += `<rect width="100%" height="100%" fill="#000"/>`;
  svg += `<style>text{font-family:monospace;font-size:13px;dominant-baseline:middle;text-anchor:middle}</style>`;
  for (let y = 0; y < rows; y++) {
    if (!lines[y]) continue;
    for (let x = 0; x < cols; x++) {
      const cell = lines[y][x];
      if (!cell) continue;
      const ch = cell[1];
      const fg = idxToRgb((cell[0] >> 9) & 0x1ff, [205, 205, 205]);
      const px = x * CWp, py = y * CHp;
      if (ch === ' ' || !ch) continue;
      if (ch === '█') svg += `<rect x="${px}" y="${py}" width="${CWp}" height="${CHp}" fill="${rgb(fg)}"/>`;
      else if (ch === '▀') svg += `<rect x="${px}" y="${py}" width="${CWp}" height="${CHp / 2}" fill="${rgb(fg)}"/>`;
      else if (ch === '▄') svg += `<rect x="${px}" y="${py + CHp / 2}" width="${CWp}" height="${CHp / 2}" fill="${rgb(fg)}"/>`;
      else if (ch === '▔') svg += `<rect x="${px}" y="${py}" width="${CWp}" height="${CHp / 8}" fill="${rgb(fg)}"/>`;
      else if (LOWER[ch] != null) { const h = CHp * LOWER[ch]; svg += `<rect x="${px}" y="${py + CHp - h}" width="${CWp}" height="${h}" fill="${rgb(fg)}"/>`; }
      else { const esc = ch.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); svg += `<text x="${px + CWp / 2}" y="${py + CHp / 2}" fill="${rgb(fg)}">${esc}</text>`; }
    }
  }
  svg += `</svg>`;
  fs.writeFileSync('/tmp/radio.svg', svg);
  console.log('wrote /tmp/radio.svg');
}
