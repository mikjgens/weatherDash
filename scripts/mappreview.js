// Headless preview of the FL THEATER panel. Stubs the open-meteo fetches with
// canned data, renders the REAL floridaMap module on a forced-size blessed
// screen, then writes an SVG that reproduces each terminal cell (half-blocks
// split into two coloured rects, text drawn in its real downsampled colour) so
// the thermal map can be verified by eye.
//
//   node scripts/mappreview.js [WIDTH HEIGHT]   ->  /tmp/flmap.svg

const fs = require('fs');
const https = require('https');
const { EventEmitter } = require('events');
const blessed = require('blessed');
const bcolors = require('blessed/lib/colors');
const { createGrid } = require('../core/gridLayout');

const W = parseInt(process.argv[2], 10) || 213;
const H = parseInt(process.argv[3], 10) || 66;

// ---- stub https.get with canned open-meteo payloads ----------------------
function cannedFor(url) {
  const lat = parseFloat((url.match(/latitude=([-\d.]+)/) || [])[1]);
  if (url.includes('current_weather=true')) {
    const arr = (base, amp) => Array.from({ length: 24 }, (_, i) => base + amp * Math.sin(i / 3));
    return {
      current_weather: { temperature: 96, windspeed: 11, winddirection: 270 },
      hourly: {
        temperature_2m: arr(90, 6).map(Math.round),
        relative_humidity_2m: arr(55, 15).map(Math.round),
        dew_point_2m: arr(68, 3).map(Math.round),
        apparent_temperature: arr(99, 5).map(Math.round),
        precipitation_probability: arr(20, 18).map(v => Math.max(0, Math.round(v))),
        pressure_msl: arr(1013, 2).map(Math.round),
        surface_pressure: arr(1012, 2).map(Math.round),
        cloud_cover: arr(30, 30).map(v => Math.max(0, Math.round(v))),
        visibility: arr(15000, 2000).map(Math.round),
        wind_gusts_10m: arr(14, 4).map(Math.round),
        soil_temperature_0cm: arr(88, 4).map(Math.round),
        uv_index: arr(5, 4).map(v => Math.max(0, +v.toFixed(2))),
        direct_radiation: arr(400, 300).map(v => Math.max(0, Math.round(v)))
      },
      daily: {
        sunrise: ['2026-06-14T06:30'], sunset: ['2026-06-14T20:25'],
        temperature_2m_max: [96.2], temperature_2m_min: [73.7]
      }
    };
  }
  // per-city current temp: warm gradient by latitude (south warmer)
  const t = Math.round(97 - (lat - 25.7) * 2.4 + (Math.sin(lat * 7) * 2));
  return { current: { temperature_2m: t } };
}

https.get = function (url, cb) {
  const res = new EventEmitter();
  res.statusCode = 200;
  res.resume = () => {};
  res.setEncoding = () => {};
  process.nextTick(() => {
    try { cb(res); } catch (_) {}
    const body = JSON.stringify(cannedFor(url));
    res.emit('data', body);
    res.emit('end');
  });
  const req = new EventEmitter();
  req.setTimeout = () => {};
  req.destroy = () => {};
  return req;
};

// ---- headless screen ------------------------------------------------------
const screen = blessed.screen({
  smartCSR: true, dockBorders: true, terminal: 'xterm-256color',
  output: new (require('stream').Writable)({ write(c, e, cb) { cb(); } })
});
screen.program.cols = W; screen.program.rows = H;
screen.alloc();

const grid = createGrid(screen, { rows: 12, cols: 12 });
const fakeLog = { log() {} };
const { createFloridaMap } = require('../ui/floridaMap');
createFloridaMap(grid, screen, fakeLog);

// ---- capture after data arrives + a few animation frames ------------------
setTimeout(() => {
  screen.render();
  writeSvg();
  process.exit(0);
}, 3600);

function idxToRgb(idx, dflt) {
  if (idx === 0x1ff || idx == null) return dflt;
  const v = bcolors.vcolors[idx];
  return v ? v : dflt;
}
const rgb = a => `rgb(${a[0]},${a[1]},${a[2]})`;

function writeSvg() {
  const CWp = 9, CHp = 18, half = CHp / 2;
  const lines = screen.lines;
  let svg = `<svg viewBox="0 0 ${W * CWp} ${H * CHp}" xmlns="http://www.w3.org/2000/svg">`;
  svg += `<rect width="100%" height="100%" fill="#000"/>`;
  svg += `<style>text{font-family:monospace;font-size:15px;dominant-baseline:middle;text-anchor:middle}</style>`;
  for (let y = 0; y < H; y++) {
    if (!lines[y]) continue;
    for (let x = 0; x < W; x++) {
      const cell = lines[y][x];
      if (!cell) continue;
      const attr = cell[0], ch = cell[1];
      const fg = idxToRgb((attr >> 9) & 0x1ff, [205, 205, 205]);
      const bg = idxToRgb(attr & 0x1ff, [0, 0, 0]);
      const px = x * CWp, py = y * CHp;
      if (ch === '▀') {
        svg += `<rect x="${px}" y="${py}" width="${CWp}" height="${half}" fill="${rgb(fg)}"/>`;
        svg += `<rect x="${px}" y="${py + half}" width="${CWp}" height="${half}" fill="${rgb(bg)}"/>`;
      } else if (ch === '▄') {
        svg += `<rect x="${px}" y="${py + half}" width="${CWp}" height="${half}" fill="${rgb(fg)}"/>`;
      } else if (ch === '█') {
        svg += `<rect x="${px}" y="${py}" width="${CWp}" height="${CHp}" fill="${rgb(fg)}"/>`;
      } else if (ch && ch !== ' ') {
        if (attr & 0x1ff !== 0x1ff) svg += `<rect x="${px}" y="${py}" width="${CWp}" height="${CHp}" fill="${rgb(bg)}"/>`;
        const esc = ch.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        svg += `<text x="${px + CWp / 2}" y="${py + CHp / 2}" fill="${rgb(fg)}">${esc}</text>`;
      }
    }
  }
  svg += `</svg>`;
  fs.writeFileSync('/tmp/flmap.svg', svg);
  console.log(`wrote /tmp/flmap.svg at ${W}x${H}`);
}
