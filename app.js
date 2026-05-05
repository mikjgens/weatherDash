// =========================================================
// MAIN DASHBOARD (app.js)
// =========================================================

process.stdout.write('\x1b[8;56;200t');

const path = require('path');
const { spawn } = require('child_process');
const blessed = require('blessed');
const contrib = require('blessed-contrib');
const { createFloridaMap } = require('./ui/floridaMap');
const { createClocks } = require('./ui/clockModule');
const { createRadar } = require('./ui/radarModule');
const { createWeatherVoice } = require('./ui/weatherVoiceModule');
const createAvatarTranscriptModule = require('./ui/avatarTranscriptModule');
const { createAlerts } = require('./ui/alertsModule');
const { createSeismic } = require('./ui/seismicModule');
const { createMarket } = require('./ui/marketModule');
const { createRadio } = require('./ui/radioModule');

function playStartupSound(logBox) {
  const soundPath = path.join(__dirname, 'sfx', 'welcomeAOL.mp3');

  const player = spawn('afplay', [soundPath], {
    detached: true,
    stdio: 'ignore'
  });

  player.on('error', (err) => {
    if (logBox) {
      logBox.log('SFX ERROR: ' + err.message);
    }
  });

  player.unref();

  if (logBox) {
    logBox.log('SFX: STARTUP DIAL-UP SOUND TRIGGERED');
  }
}

const screen = blessed.screen({
  smartCSR: true,
  fullUnicode: true,
  title: 'PERMA TACTICAL COMMAND',
  dockBorders: true
});

const grid = new contrib.grid({ rows: 12, cols: 12, screen });

// ── INTEL FEED LOG (defined first so EVERYTHING below can use it) ──
const logBox = grid.set(8, 0, 3, 3, contrib.log, {
  fg: 'green',
  label: ' INTEL FEED ',
  border: { type: 'line' },
  style: {
    fg: 'green',
    border: { fg: 'cyan' }
  }
});

// ── PLAY STARTUP SOUND ON BOOT ───────────────────────────
playStartupSound(logBox);

// ── TOP BAR ──────────────────────────────────────────────

// SECURE RADIO (Background Music Player)
// Takes the top left 4 columns, replaces the old static blessed.box
const radioControls = createRadio(grid, screen, logBox);

// Market Watch fills the extra space (columns 4 to 8)
createMarket(grid, screen, logBox);

// ── CLOCKS (top right) ───────────────────────────────────
createClocks(grid, screen);

// ── AUXILIARY MODULE (avatar + transcript) ───────────────
const auxBox = grid.set(2, 4, 6, 4, blessed.box, {
  label: ' AUXILIARY MODULE ',
  border: { type: 'line' },
  style: { fg: 'white', border: { fg: 'cyan' } },
  content: ''
});

const avatarTranscript = createAvatarTranscriptModule(auxBox, screen);

// ── FLORIDA THEATER MAP ──────────────────────────────────
createFloridaMap(grid, screen, logBox);

// ── CENTRAL FL AIRSPACE RADAR ────────────────────────────
createRadar(grid, screen, logBox);

// ── SEISMIC ACTIVITY (middle bottom, 6 columns) ──────────
createSeismic(grid, screen, logBox);

// ── FL WARNING SIREN (right bottom, 3 columns) ───────────
createAlerts(grid, screen, logBox);

// ── WEATHER VOICE ENGINE ─────────────────────────────────
// We pass radioControls in so the weather voice can duck the volume!
createWeatherVoice(screen, logBox, avatarTranscript, radioControls);

// ── BOTTOM STATUS BAR ────────────────────────────────────
grid.set(11, 0, 1, 12, blessed.box, {
  content: ' [P]: PLAY/PAUSE   [N]: NEXT TRACK   [B]: WEATHER BRIEF   [ESC]: EXIT SYSTEM ',
  style: { fg: 'black', bg: 'cyan' }
});

// ── STARTUP LOGS ─────────────────────────────────────────
logBox.log('SYSTEM ONLINE...');
logBox.log('GRID ALIGNMENT PERFECTED');
logBox.log('SECURE RADIO ARMED - LOCAL MUSIC MOUNTED');
logBox.log('AUX AVATAR MODULE ONLINE');
logBox.log('VOICE WX MODULE ARMED - PRESS B FOR WEATHER BRIEF');
logBox.log('MARKET WATCH ARMED - COINGECKO LIVE');
logBox.log('SEISMIC MODULE ARMED - USGS GLOBAL FEED ACTIVE');
logBox.log('FL WARNING SIREN ARMED - NWS ALERT FEED ACTIVE');

// ── KEYBOARD SHORTCUTS ───────────────────────────────────
screen.key(['escape', 'C-c', 'q'], () => {
  screen.destroy();
  process.exit(0);
});

screen.render();