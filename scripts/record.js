// Headless recorder for README assets. Mounts the REAL dashboard on an
// off-screen blessed screen (no TTY, no desktop capture), stubs audio + network,
// drives a live broadcast in the AUX box, and dumps each terminal cell to SVG —
// foreground AND background — so the thermal map, on-air borders and key bar
// reproduce faithfully. Convert the SVGs to PNG (cairosvg/qlmanage) and stitch a
// GIF with ffmpeg.
//
//   node scripts/record.js still           -> /tmp/wd/board.svg   (one full board)
//   node scripts/record.js frames <N> <ms> -> /tmp/wd/f####.svg   (broadcast anim)
//
// It never touches your screen; everything is rendered from the modules' own
// output buffer, the same way scripts/mappreview.js and radiopreview.js work.

const fs = require('fs');
const cp = require('child_process');
const { EventEmitter } = require('events');
const https = require('https');
const stream = require('stream');
const blessed = require('blessed');
const bcolors = require('blessed/lib/colors');

const W = 213, H = 66;            // the owner's real full-screen size
const OUT = '/tmp/wd';
fs.mkdirSync(OUT, { recursive: true });

// ---- stubs: no audio, no VLC, no real network (panels show idle/standby) -----
const realExists = fs.existsSync;
fs.existsSync = (p) => (String(p).includes('VLC.app') ? true : realExists(p));
cp.spawn = function () {
  const proc = new EventEmitter();
  proc.stdin = { write() {}, end() {} };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.kill = () => {};
  return proc;
};
cp.spawnSync = function () { return { status: 0, stdout: '', stderr: '' }; };
// Canned open-meteo payloads (borrowed from scripts/mappreview.js) so the FL
// thermal map + clocks fill; other feeds (USGS/NWS/CoinGecko/OpenSky) are left
// to their idle/standby states.
function cannedFor(url) {
  const lat = parseFloat((url.match(/latitude=([-\d.]+)/) || [])[1]);
  const arr = (b, a) => Array.from({ length: 24 }, (_, i) => b + a * Math.sin(i / 3));
  if (url.includes('current_weather=true')) {
    return {
      current_weather: { temperature: 88, windspeed: 9, winddirection: 200 },
      hourly: {
        temperature_2m: arr(86, 6).map(Math.round),
        relative_humidity_2m: arr(68, 12).map(Math.round),
        dew_point_2m: arr(72, 3).map(Math.round),
        apparent_temperature: arr(95, 5).map(Math.round),
        precipitation_probability: arr(28, 22).map(v => Math.max(0, Math.round(v))),
        pressure_msl: arr(1013, 2).map(Math.round),
        surface_pressure: arr(1012, 2).map(Math.round),
        cloud_cover: arr(45, 30).map(v => Math.max(0, Math.round(v))),
        visibility: arr(15000, 2000).map(Math.round),
        wind_gusts_10m: arr(15, 4).map(Math.round),
        soil_temperature_0cm: arr(88, 4).map(Math.round),
        uv_index: arr(5, 4).map(v => Math.max(0, +v.toFixed(2))),
        direct_radiation: arr(400, 300).map(v => Math.max(0, Math.round(v)))
      },
      daily: {
        sunrise: ['2026-06-14T06:30'], sunset: ['2026-06-14T20:25'],
        temperature_2m_max: [94.0], temperature_2m_min: [74.5]
      }
    };
  }
  const t = Math.round(94 - (lat - 25.7) * 2.2 + Math.sin(lat * 7) * 2);
  return { current: { temperature_2m: t } };
}
https.get = function (url, a, b) {
  const cb = typeof a === 'function' ? a : b;          // handle (url,cb) & (url,opts,cb)
  const req = new EventEmitter();
  req.setTimeout = () => req; req.destroy = () => {}; req.end = () => {}; req.abort = () => {};
  if (/open-meteo/.test(String(url)) && typeof cb === 'function') {
    const res = new EventEmitter();
    res.statusCode = 200; res.resume = () => {}; res.setEncoding = () => {};
    process.nextTick(() => {
      try { cb(res); } catch (_) {}
      res.emit('data', JSON.stringify(cannedFor(String(url))));
      res.emit('end');
    });
  }
  return req;                     // non-open-meteo feeds stay in idle state
};

// ---- off-screen screen at the real size ------------------------------------
const screen = blessed.screen({
  smartCSR: true, fullUnicode: true, dockBorders: true, terminal: 'xterm-256color',
  output: new stream.Writable({ write(c, e, cb) { cb(); } })
});
screen.program.cols = W; screen.program.rows = H;
screen.alloc();

const { createGrid } = require('../core/gridLayout');
const contrib = require('blessed-contrib');
const store = require('../core/store');
const { createFloridaMap } = require('../ui/floridaMap');
const { createClocks } = require('../ui/clockModule');
const { createRadar } = require('../ui/radarModule');
const { createWeatherVoice } = require('../ui/weatherVoiceModule');
const createAvatarTranscriptModule = require('../ui/avatarTranscriptModule');
const { createAlerts } = require('../ui/alertsModule');
const { createSeismic } = require('../ui/seismicModule');
const { createMarket } = require('../ui/marketModule');
const { createRadio } = require('../ui/radioModule');

const log = { log() {} };
const grid = createGrid(screen, { rows: 12, cols: 12 });
grid.set(8, 0, 3, 1.5, contrib.log, {
  fg: 'green', label: ' INTEL FEED ', border: { type: 'line' },
  style: { fg: 'green', border: { fg: 'cyan' } }
});
const radio = createRadio(grid, screen, log);
createMarket(grid, screen, log);
createClocks(grid, screen);
const auxBox = grid.set(2, 4, 6, 4, blessed.box, {
  label: ' AUXILIARY MODULE ', border: { type: 'line' },
  style: { fg: 'white', border: { fg: 'cyan' } }, content: ''
});
const transcript = createAvatarTranscriptModule(auxBox, screen);
createFloridaMap(grid, screen, log);
createRadar(grid, screen, log);
createSeismic(grid, screen, log);
createAlerts(grid, screen, log);
createWeatherVoice(screen, log, transcript, radio);
grid.set(11, 0, 1, 12, blessed.box, {
  content: ' [P] PLAY/PAUSE  [N] NEXT  [B] WEATHER  [I] NEWS  [K] MARKET  [T] TOTAL  [C] CHIME  [M] MATRIX  [ESC] EXIT ',
  style: { fg: 'black', bg: 'cyan' }
});

// ---- feed canned-but-real-shaped state so panels look alive -----------------
// Pin a pleasant partly-cloudy DAY so the LIVE SKY shows the flamingo (not the
// night/SYNCING fallback). Re-asserted on an interval so the voice module's own
// weather publish can't override it during the headless run.
const pinWeather = () => store.setSignal('weather', { code: 2, isDay: true, temp: 88, windMph: 9, humidity: 71 });
pinWeather();
setInterval(pinWeather, 150);
store.setSignal('market', { btc: { change: 1.8 }, mover: { sym: 'SOL', change: 6.4 } });
store.setSignal('seismic', { mag: 5.2, place: 'Off the coast of Chile' });
store.setSignal('radar', { count: 14 });
store.setSignal('news', { headlines: ['Clermont council approves lakefront park upgrade'] });
try { radio.playCurrent && radio.playCurrent(); } catch (_) {}

// ---- drive a live broadcast in the AUX box ----------------------------------
const BRIEF =
  "Good evening from Clermont — Alex here on the inland desk. We're sitting at a " +
  "muggy 88 degrees with a stiff lake breeze out of the south. Storm fuel is " +
  "building west of I-4, so watch for late-afternoon boomers rolling toward the " +
  "ridge. Humidity's the story tonight — it feels every bit of the tropics out there.";

function startBroadcast() {
  transcript.clearTranscriptForNewSession();
  transcript.beginSegment('ALEX', 'INLAND WEATHER');
  transcript.setSpeechActive(true);
  transcript.typeTextSynced(BRIEF, 9000, () => {});
}

// ---- SVG writer: every cell, fg + bg, half-blocks split ---------------------
const LOWER = { '▁': 1/8, '▂': 2/8, '▃': 3/8, '▄': 4/8, '▅': 5/8, '▆': 6/8, '▇': 7/8 };
const rgb = a => `rgb(${a[0]},${a[1]},${a[2]})`;
function toRgb(idx, dflt) {
  if (idx === 0x1ff || idx == null) return dflt;
  return bcolors.vcolors[idx] || dflt;
}
const BG0 = [0, 0, 0], FG0 = [200, 200, 200];
function svgFor(x0, y0, cols, rows) {
  const CW = 8, CH = 16;
  const L = screen.lines;
  let s = `<svg viewBox="0 0 ${cols*CW} ${rows*CH}" xmlns="http://www.w3.org/2000/svg">`;
  s += `<rect width="100%" height="100%" fill="#000"/>`;
  s += `<style>text{font-family:'Menlo','DejaVu Sans Mono',monospace;font-size:13px;dominant-baseline:middle;text-anchor:middle}</style>`;
  for (let r = 0; r < rows; r++) {
    const row = L[y0 + r]; if (!row) continue;
    for (let c = 0; c < cols; c++) {
      const cell = row[x0 + c]; if (!cell) continue;
      const ch = cell[1];
      const fg = toRgb((cell[0] >> 9) & 0x1ff, FG0);
      const bg = toRgb(cell[0] & 0x1ff, BG0);
      const px = c*CW, py = r*CH;
      const bgIsBlack = bg[0] === 0 && bg[1] === 0 && bg[2] === 0;
      if (!bgIsBlack) s += `<rect x="${px}" y="${py}" width="${CW}" height="${CH}" fill="${rgb(bg)}"/>`;
      if (ch === ' ' || !ch) continue;
      if (ch === '█') s += `<rect x="${px}" y="${py}" width="${CW}" height="${CH}" fill="${rgb(fg)}"/>`;
      else if (ch === '▀') s += `<rect x="${px}" y="${py}" width="${CW}" height="${CH/2}" fill="${rgb(fg)}"/>`;
      else if (ch === '▄') s += `<rect x="${px}" y="${py+CH/2}" width="${CW}" height="${CH/2}" fill="${rgb(fg)}"/>`;
      else if (ch === '▔') s += `<rect x="${px}" y="${py}" width="${CW}" height="${CH/8}" fill="${rgb(fg)}"/>`;
      else if (LOWER[ch] != null) { const h = CH*LOWER[ch]; s += `<rect x="${px}" y="${py+CH-h}" width="${CW}" height="${h}" fill="${rgb(fg)}"/>`; }
      else { const e = ch.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); s += `<text x="${px+CW/2}" y="${py+CH/2}" fill="${rgb(fg)}">${e}</text>`; }
    }
  }
  return s + `</svg>`;
}

const mode = process.argv[2] || 'still';
if (mode === 'panels') {
  setTimeout(() => {
    startBroadcast();
    setTimeout(() => {
      screen.render();
      const dump = (name, x, y, c, r) => fs.writeFileSync(`${OUT}/${name}.svg`, svgFor(x, y, c, r));
      dump('board', 0, 0, W, H);
      dump('map',   0, 11, 72, 32);   // FL THEATER (2,0,6,4)
      dump('radio', 0, 0,  72, 11);   // VIBE MACHINE (0,0,2,4)
      dump('aux',   71, 11, 71, 33);  // full AUX broadcast
      dump('seismic', 27, 43, 88, 17);// SEISMIC world map (8,1.5,3,5)
      console.log(`wrote panel crops to ${OUT}`);
      process.exit(0);
    }, 4200);   // let open-meteo land + a few scene frames
  }, 1000);
} else if (mode === 'still') {
  setTimeout(() => {
    startBroadcast();
    setTimeout(() => {
      screen.render();
      fs.writeFileSync(`${OUT}/board.svg`, svgFor(0, 0, W, H));
      // AUX box crop (the broadcast): grid cell (2,4,6,4) -> x71..141 y11..43
      fs.writeFileSync(`${OUT}/aux.svg`, svgFor(71, 11, 71, 33));
      // LIVE SKY only (left of AUX) — daytime flamingo (never-return https keeps
      // the partly-cloudy signal set above, so this is the clean day scene)
      fs.writeFileSync(`${OUT}/sky.svg`, svgFor(72, 12, 22, 31));
      console.log(`wrote ${OUT}/board.svg + aux.svg + sky.svg`);
      process.exit(0);
    }, 1800);
  }, 1200);
} else { // frames N stepMs  -> capture the broadcast typing
  const N = parseInt(process.argv[3] || '28', 10);
  const STEP = parseInt(process.argv[4] || '320', 10);
  setTimeout(() => {
    startBroadcast();
    let i = 0;
    const tick = () => {
      screen.render();
      // crop to the AUX box (the live broadcast) — the README hero
      fs.writeFileSync(`${OUT}/f${String(i).padStart(4,'0')}.svg`, svgFor(71, 11, 71, 33));
      i++;
      if (i >= N) { console.log(`wrote ${N} frames to ${OUT}`); process.exit(0); }
      setTimeout(tick, STEP);
    };
    setTimeout(tick, 400);
  }, 1200);
}
