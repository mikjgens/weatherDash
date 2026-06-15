// =========================================================
// MAIN DASHBOARD (app.js)
// =========================================================

// This is a full-screen animated terminal dashboard — it only makes sense on
// an interactive TTY. If stdout is piped or redirected, bail with a clear
// message instead of spraying escape codes into a file/pipe.
if (!process.stdout.isTTY) {
  console.error('weatherDash needs an interactive terminal (TTY). ' +
    'Run it directly in a terminal, not piped or redirected.');
  process.exit(1);
}

// Optimized for a full-screen, set-and-forget terminal at 271x75. The 12x12
// contrib grid is fractional, so every panel scales up to fill the real estate.
process.stdout.write('\x1b[8;75;271t');
const path = require('path');
const { spawn } = require('child_process');
const blessed = require('blessed');
const contrib = require('blessed-contrib');
const { createGrid } = require('./core/gridLayout');
const { createFloridaMap } = require('./ui/floridaMap');
const { createClocks } = require('./ui/clockModule');
const { createRadar } = require('./ui/radarModule');
const { createWeatherVoice } = require('./ui/weatherVoiceModule');
const createAvatarTranscriptModule = require('./ui/avatarTranscriptModule');
const { createAlerts } = require('./ui/alertsModule');
const { createSeismic } = require('./ui/seismicModule');
const { createMarket } = require('./ui/marketModule');
const { createRadio } = require('./ui/radioModule');
const { createHourlyChime } = require('./ui/chimeModule');
const { createAbout } = require('./ui/aboutModule');

// Tracked so shutdown() can kill it — previously this was a detached/unref'd
// child that kept playing after the app quit if you exited during the ~3s
// dial-up (the one audio child not covered by the exit teardown).
let startupChild = null;
function playStartupSound(logBox) {
  const soundPath = path.join(__dirname, 'sfx', 'startup.wav');
  startupChild = spawn('afplay', [soundPath], {
    stdio: 'ignore'
  });
  startupChild.on('error', (err) => {
    if (logBox) {
      logBox.log('SFX ERROR: ' + err.message);
    }
  });
  startupChild.on('close', () => { startupChild = null; });
  if (logBox) {
    logBox.log('SFX: STARTUP DIAL-UP SOUND TRIGGERED');
  }
}

const screen = blessed.screen({
  // smartCSR is intentionally OFF. blessed's own docs warn it "is known to cause
  // flickering with elements that are not full-width" — it optimizes scrolling by
  // emitting a terminal scroll-region (CSR) escape, but EVERY panel here is a
  // partial-width column sharing rows with its neighbors. On a scrolling panel
  // (the LOCAL TELEMETRY typewriter, the INTEL FEED log) that produced a mangled,
  // shifted line with a stray border char (e.g. "GST" rendering as ">GSTD" with a
  // leading │). The default (full-width-only CSR) repaints those cells correctly;
  // the perf cost is negligible since blessed still only writes changed cells.
  smartCSR: false,
  fullUnicode: true,
  title: 'WEATHER TACTICAL COMMAND',
  dockBorders: true
});

screen.on('resize', () => {
  // Recompute every panel's integer geometry for the new size FIRST, so the
  // per-module contrib-canvas resize handlers (seismic map, clock LCD) re-emit
  // "attach" against the updated panel dimensions. `grid` is a const declared
  // just below; this closure only runs on a later resize event, by which point
  // it's initialized. checkTerminalSize() is hoisted and repaints itself.
  if (grid && typeof grid.relayout === 'function') grid.relayout();
  try { renderFooter(); } catch (_) {}   // re-pad the credit/keys to the new width
  // Force a FULL repaint after a resize. blessed's render is "smart" — it only
  // rewrites cells it thinks changed (diffing against olines), so growing the
  // window (e.g. going full-screen) leaves STALE characters from the old, smaller
  // layout behind — they showed up as stray border bars / shifted text inside
  // panels like LOCAL TELEMETRY. realloc() blanks both buffers and clears the
  // screen, so the render below repaints every panel from scratch with nothing
  // left over. (Same resize-fragility class as the contrib-canvas widgets.)
  try { if (typeof screen.realloc === 'function') screen.realloc(); } catch (_) {}
  checkTerminalSize();
});

// Snap grid: same 12x12 layout as blessed-contrib's grid, but resolves panel
// geometry to shared integer gridlines so adjacent borders coincide and
// dockBorders merges them cleanly (no doubled "││" seams) at any terminal size.
// See core/gridLayout.js and scripts/seamtest.js.
const grid = createGrid(screen, { rows: 12, cols: 12 });

// Half-width (1.5 cols) so the seismic data table can open up to the right.
const logBox = grid.set(8, 0, 3, 1.5, contrib.log, {
  fg: 'green',
  label: ' INTEL FEED ',
  border: { type: 'line' },
  style: {
    fg: 'green',
    border: { fg: 'cyan' }
  }
});

// ---------------------------------------------------------
// GLOBAL RESILIENCE NET
// Every module paints on a fast timer (40-250ms). Without this,
// a single thrown error in ANY one of those frames takes down the
// whole dashboard and leaves the terminal in a broken state — the
// "sometimes it just doesn't load / dies" symptom. Instead, log the
// fault to the intel feed and keep every other panel alive.
// ---------------------------------------------------------
process.on('uncaughtException', (err) => {
  try {
    logBox.log('SYSTEM FAULT (RECOVERED): ' + ((err && err.message) || err));
    screen.render();
  } catch (_) { /* never let the safety net itself crash the app */ }
});

process.on('unhandledRejection', (reason) => {
  try {
    logBox.log('ASYNC FAULT (RECOVERED): ' + ((reason && reason.message) || reason));
    screen.render();
  } catch (_) {}
});

playStartupSound(logBox);

const radioControls = createRadio(grid, screen, logBox);
// Automatically start music 2 seconds after the startup sound begins
setTimeout(() => {
  if (radioControls && typeof radioControls.playCurrent === 'function') {
    radioControls.playCurrent();
    logBox.log('RADIO: AUTOMATIC STARTUP PLAYBACK INITIATED');
  }
}, 2000);
createMarket(grid, screen, logBox);
createClocks(grid, screen);

const auxBox = grid.set(2, 4, 6, 4, blessed.box, {
  label: ' AUXILIARY MODULE ',
  border: { type: 'line' },
  style: { fg: 'white', border: { fg: 'cyan' } },
  content: ''
});

const avatarTranscript = createAvatarTranscriptModule(auxBox, screen);
createFloridaMap(grid, screen, logBox);
createRadar(grid, screen, logBox);
createSeismic(grid, screen, logBox);
createAlerts(grid, screen, logBox);
const weatherVoice = createWeatherVoice(screen, logBox, avatarTranscript, radioControls);

// Town-clock chime: the Bells voice strikes and announces each hour, on the
// hour. Coordinates with the weather brief so the two never talk over each
// other. Toggle with [C].
const hourlyChime = createHourlyChime(screen, logBox, weatherVoice, radioControls);

// Bottom bar: key map on the left, an "official" credit on the right, padded to
// the real width so the credit hugs the right edge at any terminal size.
const footerBox = grid.set(11, 0, 1, 12, blessed.box, {
  wrap: false,
  style: { fg: 'black', bg: 'cyan' }
});
function renderFooter() {
  // Keys on line 1, the full credit on its OWN line 2 — so the website can't
  // wrap off the right edge (it overran when packed onto the keys line).
  const keys = ' [P] PLAY  [N] NEXT  [B] WX  [I] NEWS  [K] MKT  [T] TOTAL  [C] CHIME  [A] ABOUT  [ESC] EXIT';
  const credit = ' weatherDash   © 2026 Mikel Jorgensen   ·   mikeljorgensen.com';
  footerBox.setContent(keys + '\n' + credit);
}
renderFooter();

// MS-DOS-style "SYSTEM BRIEFING" pop-up. [?] toggles it; it's MODAL (grabs the
// keyboard while open), so [ESC] closes the briefing rather than quitting.
const about = createAbout(screen, logBox);
// [A]/[H] open it (no shift needed); [?]/[F1] kept as aliases.
screen.key(['a', 'A', 'h', 'H', '?', 'f1'], () => about.toggle());

// ---------------------------------------------------------
// MINIMUM-SIZE GUARD
// The whole 12x12 layout is tuned for a full-screen ~271x75 terminal (see the
// resize escape at the top of this file). On smaller windows the panels cram
// into an unreadable mess. Instead of showing that, drop a full-screen overlay
// asking the user to enlarge, and lift it once there's room.
// ---------------------------------------------------------
const MIN_COLS = 200;
const MIN_ROWS = 54;

const tooSmallOverlay = blessed.box({
  parent: screen,
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  tags: true,
  hidden: true,
  align: 'center',
  valign: 'middle',
  style: { fg: 'yellow', bg: 'black' }
});

function checkTerminalSize() {
  const ok = screen.width >= MIN_COLS && screen.height >= MIN_ROWS;
  if (ok) {
    tooSmallOverlay.hide();
  } else {
    tooSmallOverlay.setContent(
      '{yellow-fg}↔  TERMINAL TOO SMALL{/}\n\n' +
      'Please enlarge this window.\n' +
      'Best at 271 x 75 full-screen  (minimum ' + MIN_COLS + ' x ' + MIN_ROWS + ')\n\n' +
      '{cyan-fg}Current: ' + screen.width + ' x ' + screen.height + '{/}'
    );
    tooSmallOverlay.show();
    tooSmallOverlay.setFront();
  }
  screen.render();
}

logBox.log('SYSTEM ONLINE...');
logBox.log('GRID ALIGNMENT PERFECTED');
logBox.log('SECURE RADIO ARMED - LOCAL MUSIC MOUNTED');
logBox.log('LIVE SKY MODULE ONLINE - WEATHER-DRIVEN BRAILLE SCENE');
logBox.log('VOICE WX MODULE ARMED - PRESS B FOR WEATHER BRIEF');
logBox.log('MARKET WATCH ARMED - COINGECKO LIVE');
logBox.log('SEISMIC MODULE ARMED - USGS GLOBAL FEED ACTIVE');
logBox.log('FL WARNING SIREN ARMED - NWS ALERT FEED ACTIVE');

// Single teardown for every exit path. Kills all spawned children (say/afplay/
// VLC) so nothing keeps talking or playing after the dashboard is gone. Done
// explicitly here rather than relying on each module's own key handler firing in
// the right order — that left an orphaned VLC on any non-keyboard exit.
function shutdown() {
  if (weatherVoice && typeof weatherVoice.stop === 'function') {
    try { weatherVoice.stop(); } catch (_) {}
  }
  if (hourlyChime && typeof hourlyChime.stop === 'function') {
    try { hourlyChime.stop(); } catch (_) {}
  }
  if (radioControls && typeof radioControls.stop === 'function') {
    try { radioControls.stop(); } catch (_) {}
  }
  if (startupChild) { try { startupChild.kill(); } catch (_) {} startupChild = null; }
  if (about && typeof about.stop === 'function') { try { about.stop(); } catch (_) {} }
  try { screen.destroy(); } catch (_) {}
}

screen.key(['escape', 'C-c', 'q'], () => {
  // If the briefing is open, [ESC]/[Q] closes IT, not the app. (grabKeys already
  // suppresses this handler while it's open; this is a belt-and-suspenders guard
  // so a stray path can never quit out from under an open dialog.)
  if (about && about.isOpen()) { about.close(); return; }
  shutdown();
  process.exit(0);
});

// Closed terminal / kill — fire the same teardown so children aren't orphaned.
process.on('SIGTERM', () => { shutdown(); process.exit(0); });
process.on('SIGHUP', () => { shutdown(); process.exit(0); });

screen.render();
checkTerminalSize();