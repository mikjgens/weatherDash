// Emit the actual blessed cells as newline-delimited JSON, never ANSI escapes.
const blessed = require('blessed');
const { Writable } = require('node:stream');
const { createGrid } = require('../core/gridLayout');
const store = require('../core/store');
const { createFloridaMap } = require('../ui/floridaMap');
const createSky = require('../ui/weatherSceneModule');

const [title, frameCount, fps] = process.argv.slice(2);
if (!title || !(Number(frameCount) > 0) || !(Number(fps) > 0)) {
  throw new Error('Run station/pilot.py to supply the soundtrack and timing');
}
const screen = blessed.screen({
  terminal: 'xterm-256color', fullUnicode: true, dockBorders: true,
  output: new Writable({ write(chunk, enc, done) { done(); } })
});
screen.program.cols = 128;
screen.program.rows = 36;
screen.alloc();
const grid = createGrid(screen, { cols: 127, rows: 35 });
createFloridaMap(grid, screen, { log: console.error }, {
  mapArea: [1, 0, 33, 72], telemetryArea: null,
  onConditions: weather => store.setSignal('weather', weather)
});
const sky = blessed.box({ parent: screen, left: 72, top: 1, width: 56, height: 25 });
createSky(sky, screen, '100%');
grid.set(25, 72, 9, 55, blessed.box, {
  label: ' LAKE COUNTY RADIO ', tags: true, wrap: false,
  style: { border: { fg: 'magenta' } },
  content: '  {#ff77bb-fg}●{/}  NOW PLAYING   /   MIKEL JORGENSEN\n  {#70f6ff-fg}' + title + '{/}\n  {gray-fg}MP3  /  STEREO                         48 kHz{/}'
});
function band(top, fg, bg) {
  return blessed.box({ parent: screen, top, height: 1, wrap: false, style: { fg, bg } });
}
const header = band(0, 'black', 'cyan');
const footer = band(35, 'cyan', 'black');
const clock = new Intl.DateTimeFormat('en-US', { timeStyle: 'medium' });
const write = data => process.stdout.write(JSON.stringify(data) + '\n');
let frame = 0;
let start;
function capture() {
  if (!frame) start = performance.now();
  const now = new Date();
  const weather = store.getSignals().weather;
  header.setContent('  weatherDash   //   CLERMONT, FL     +     28.54 N   81.76 W'.padEnd(112)
    + clock.format(now).padStart(11) + ' ET');
  footer.setContent('  ORIGINAL MUSIC   /   Mikel Jorgensen     ·     mikeljorgensen.com'.padEnd(89)
    + 'WEATHER   /   Open-Meteo   ' + (weather ? weather.time.slice(-5) + ' ET' : 'SYNCING'));
  screen.render();
  const ready = write(screen.lines);
  if (++frame >= Number(frameCount)) return process.stdout.end(() => process.exit(0));
  // Bound memory if the encoder cannot keep up.
  const schedule = () => setTimeout(capture, start + frame * 1000 / fps - performance.now());
  if (ready) schedule();
  else process.stdout.once('drain', schedule);
}
write(require('blessed/lib/colors').vcolors);
// Give the staggered regional probes time to paint before the first frame.
setTimeout(capture, 5000);
