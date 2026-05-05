require('dotenv').config();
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

// ── BOOT CHECK ───────────────────────────────────────────
if (!process.env.OPENSKY_CLIENT_ID || !process.env.OPENSKY_CLIENT_SECRET) {
  console.error("\x1b[31mCRITICAL ERROR: OPENSKY credentials missing from .env file!\x1b[0m");
  process.exit(1);
}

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

screen.on('resize', () => {
  screen.render();
});

const grid = new contrib.grid({ rows: 12, cols: 12, screen });

const logBox = grid.set(8, 0, 3, 3, contrib.log, {
  fg: 'green',
  label: ' INTEL FEED ',
  border: { type: 'line' },
  style: {
    fg: 'green',
    border: { fg: 'cyan' }
  }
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
createWeatherVoice(screen, logBox, avatarTranscript, radioControls);

grid.set(11, 0, 1, 12, blessed.box, {
  content: ' [P]: PLAY/PAUSE   [N]: NEXT TRACK   [B]: WEATHER BRIEF   [ESC]: EXIT SYSTEM ',
  style: { fg: 'black', bg: 'cyan' }
});

logBox.log('SYSTEM ONLINE...');
logBox.log('GRID ALIGNMENT PERFECTED');
logBox.log('SECURE RADIO ARMED - LOCAL MUSIC MOUNTED');
logBox.log('AUX AVATAR MODULE ONLINE');
logBox.log('VOICE WX MODULE ARMED - PRESS B FOR WEATHER BRIEF');
logBox.log('MARKET WATCH ARMED - COINGECKO LIVE');
logBox.log('SEISMIC MODULE ARMED - USGS GLOBAL FEED ACTIVE');
logBox.log('FL WARNING SIREN ARMED - NWS ALERT FEED ACTIVE');

screen.key(['escape', 'C-c', 'q'], () => {
  screen.destroy();
  process.exit(0);
});

screen.render();