// =========================================================
// FLORIDA MAP & WEATHER COMMAND MODULE
// Three sections stacked vertically — no side-by-side columns:
//   A) Clermont forecast header (current + today)
//   B) Hourly temp / rain / cloud strip
//   C) Full-width braille heat map (wider canvas)
//   D) Colour scale
//   E) Statewide rankings hot→cool
// =========================================================

const stationTime = require('../core/stationTime');
const blessed = require('blessed');
const fs      = require('fs');
const path    = require('path');
const https   = require('https');

const { sharedState } = require('./clockModule');

// =========================================================
// CITY PROBES — alphabetical; index 0 = Clermont home base
// =========================================================
const CITIES = [
  { name: 'Clermont',       lat: 28.54, lon: -81.76, temp: '--' },
  { name: 'Daytona Beach',  lat: 29.21, lon: -81.02, temp: '--' },
  { name: 'Fort Lauderdale',lat: 26.12, lon: -80.13, temp: '--' },
  { name: 'Fort Myers',     lat: 26.64, lon: -81.87, temp: '--' },
  { name: 'Gainesville',    lat: 29.65, lon: -82.32, temp: '--' },
  { name: 'Jacksonville',   lat: 30.33, lon: -81.65, temp: '--' },
  { name: 'Lakeland',       lat: 28.03, lon: -81.95, temp: '--' },
  { name: 'Leesburg',       lat: 28.81, lon: -81.87, temp: '--' },
  { name: 'Melbourne',      lat: 28.08, lon: -80.60, temp: '--' },
  { name: 'Miami',          lat: 25.76, lon: -80.19, temp: '--' },
  { name: 'Naples',         lat: 26.14, lon: -81.79, temp: '--' },
  { name: 'Ocala',          lat: 29.18, lon: -82.13, temp: '--' },
  { name: 'Ocoee',          lat: 28.57, lon: -81.54, temp: '--' },
  { name: 'Orlando',        lat: 28.53, lon: -81.37, temp: '--' },
  { name: 'Panama City',    lat: 30.15, lon: -85.66, temp: '--' },
  { name: 'Pensacola',      lat: 30.42, lon: -87.21, temp: '--' },
  { name: 'Port St. Lucie', lat: 27.27, lon: -80.34, temp: '--' },
  { name: 'Sarasota',       lat: 27.33, lon: -82.53, temp: '--' },
  { name: 'St. Petersburg', lat: 27.76, lon: -82.64, temp: '--' },
  { name: 'Tallahassee',    lat: 30.43, lon: -84.28, temp: '--' },
  { name: 'Tampa',          lat: 27.95, lon: -82.45, temp: '--' },
  { name: 'Tavares',        lat: 28.80, lon: -81.73, temp: '--' },
  { name: 'West Palm Beach',lat: 26.71, lon: -80.03, temp: '--' }
];

// Module-level caches populated by fetchClermontTelemetry
let telemetryData = [
  'INITIALIZING LOCAL TELEMETRY LINK...',
  'ESTABLISHING SENSOR HANDSHAKE...',
  'AWAITING REGIONAL DOWNLINK DATA...'
];
let cityTelemetryBlocks = {};
let clermontConditions  = null;  // parsed scalars for the forecast header
let clermontHourly      = null;  // raw hourly arrays (24 elements each)

// =========================================================
// TEMPERATURE COLOUR RAMP
// =========================================================
const TEMP_STOPS = [
  { min: 100, color: '#ff2a2a', label: '100+' },
  { min: 97,  color: '#ff4420', label: '097'  },
  { min: 94,  color: '#ff5e16', label: '094'  },
  { min: 91,  color: '#ff780c', label: '091'  },
  { min: 88,  color: '#ff9202', label: '088'  },
  { min: 85,  color: '#ffaa00', label: '085'  },
  { min: 82,  color: '#ffc200', label: '082'  },
  { min: 79,  color: '#ffda00', label: '079'  },
  { min: 76,  color: '#f4ee00', label: '076'  },
  { min: 73,  color: '#d0ec00', label: '073'  },
  { min: 70,  color: '#a8df18', label: '070'  },
  { min: 67,  color: '#7fcf38', label: '067'  },
  { min: 64,  color: '#57bf58', label: '064'  },
  { min: 61,  color: '#36b07a', label: '061'  },
  { min: 58,  color: '#1ca39d', label: '058'  },
  { min: 55,  color: '#1896bf', label: '055'  },
  { min: 52,  color: '#1488df', label: '052'  },
  { min: 49,  color: '#1074f2', label: '049'  },
  { min: 46,  color: '#2358da', label: '046'  },
  { min: 43,  color: '#3c3fc0', label: '043'  }
];

function getTempHex(temp) {
  if (typeof temp !== 'number') return '#888888';
  for (const stop of TEMP_STOPS) {
    if (temp >= stop.min) return stop.color;
  }
  return '#6d6d6d';
}

// ---- Smooth (interpolated) version of the ramp, for the thermal heat field ----
// The stepwise getTempHex is fine for text, but the filled map wants a continuous
// gradient so the state glows smoothly instead of banding. Parse the hex stops to
// RGB once, then lerp between the two bracketing stops.
function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const TEMP_RGB = TEMP_STOPS.map(s => ({ min: s.min, rgb: hexToRgb(s.color) }));

function smoothRgb(t) {
  if (typeof t !== 'number' || Number.isNaN(t)) return [70, 70, 70];
  if (t >= TEMP_RGB[0].min) return TEMP_RGB[0].rgb;
  const last = TEMP_RGB[TEMP_RGB.length - 1];
  if (t <= last.min) return last.rgb;
  for (let i = 0; i < TEMP_RGB.length - 1; i++) {
    const hi = TEMP_RGB[i], lo = TEMP_RGB[i + 1];
    if (t <= hi.min && t >= lo.min) {
      const f = (t - lo.min) / (hi.min - lo.min);
      return [
        Math.round(lo.rgb[0] + (hi.rgb[0] - lo.rgb[0]) * f),
        Math.round(lo.rgb[1] + (hi.rgb[1] - lo.rgb[1]) * f),
        Math.round(lo.rgb[2] + (hi.rgb[2] - lo.rgb[2]) * f)
      ];
    }
  }
  return [128, 128, 128];
}

function hx(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('');
}

function compass(deg) {
  if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return '--';
  return ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(Number(deg) / 22.5) % 16];
}

function dewComfort(dp) {
  if (typeof dp !== 'number') return '';
  if (dp < 55) return 'DRY';
  if (dp < 60) return 'COMFY';
  if (dp < 65) return 'STICKY';
  if (dp < 70) return 'HUMID';
  if (dp < 75) return 'OPPRESSIVE';
  return 'TROPICAL';
}

function uvColor(uv) {
  if (typeof uv !== 'number') return 'white';
  if (uv >= 11) return '#ff00ff';
  if (uv >= 8)  return '#ff2a2a';
  if (uv >= 6)  return '#ff9202';
  if (uv >= 3)  return '#ffda00';
  return '#a8df18';
}

// =========================================================
// SECTION A — CLERMONT FORECAST HEADER
// =========================================================
// Pack pre-rendered {s,w} field tokens into lines no wider than `innerWidth`
// (visible chars), two spaces between tokens. Returns as many lines as the
// fields need at this width — so the header is RESPONSIVE: it reflows from 2
// lines on a wide panel to 3 on a narrow one instead of clipping. (The map below
// fills whatever rows are left, so an extra header line just shortens the map.)
function packHeader(tokens, innerWidth) {
  // BALANCED packing: figure out how many lines the fields actually need at this
  // width, then aim for an even width per line. A plain greedy fill crammed lines
  // 1-2 full and left the last token (e.g. BARO) stranded alone on line 3, which
  // read as unfinished. Balancing makes every line look intentional.
  const total = tokens.reduce((a, t) => a + t.w, 0) + 2 * Math.max(0, tokens.length - 1);
  const lineCount = Math.max(1, Math.ceil(total / Math.max(1, innerWidth)));
  const target = total / lineCount;   // even share per line

  const lines = [];
  let cur = '', curW = 0;
  for (const t of tokens) {
    const add = (curW ? 2 : 1) + t.w;
    // wrap when we'd overflow the width, OR once this line has reached its even
    // share and there are still lines left to fill (don't force-wrap the last one)
    const reachedShare = curW >= target && lines.length < lineCount - 1;
    if (curW && (curW + add > innerWidth || reachedShare)) { lines.push(cur); cur = ''; curW = 0; }
    const gap = curW ? '  ' : ' ';
    cur += gap + t.s; curW += (curW ? 2 : 1) + t.w;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

function buildForecastHeader(innerWidth) {
  if (!clermontConditions) {
    return ['{gray-fg}CLERMONT FL — AWAITING TELEMETRY...{/}', ''];
  }
  const c = clermontConditions;
  const dewShort = String(c.dewComf).slice(0, 5);
  // Each token carries its own visible width so the packer never has to strip
  // tags. Order = priority (most important first → never the field that drops).
  const tok = (s, w) => ({ s, w });
  const tokens = [
    tok(`{yellow-fg}CLERMONT{/} {white-fg}${c.temp}°F{/}`, ('CLERMONT ' + c.temp + '°F').length),
    tok(`{gray-fg}FEELS{/} {white-fg}${c.feelsLike}°F{/}`, ('FEELS ' + c.feelsLike + '°F').length),
    tok(`{gray-fg}WND{/} {cyan-fg}${c.wind}mph ${c.windDir}{/}`, ('WND ' + c.wind + 'mph ' + c.windDir).length),
    tok(`{gray-fg}GST{/} {cyan-fg}${c.gust}mph{/}`, ('GST ' + c.gust + 'mph').length),
    tok(`{gray-fg}UV{/} {${uvColor(c.uv)}-fg}${c.uv}{/}`, ('UV ' + c.uv).length),
    tok(`{gray-fg}RAIN{/} {#4aa3ff-fg}${c.rain}%{/}`, ('RAIN ' + c.rain + '%').length),
    tok(`{green-fg}HIGH{/} {white-fg}${c.high}°F{/} {gray-fg}/{/} {#4aa3ff-fg}LOW ${c.low}°F{/}`, ('HIGH ' + c.high + '°F / LOW ' + c.low + '°F').length),
    tok(`{gray-fg}HUM{/} {white-fg}${c.humidity}%{/}`, ('HUM ' + c.humidity + '%').length),
    tok(`{gray-fg}DEW{/} {white-fg}${c.dew}°F ${dewShort}{/}`, ('DEW ' + c.dew + '°F ' + dewShort).length),
    tok(`{gray-fg}CLD{/} {white-fg}${c.cloud}%{/}`, ('CLD ' + c.cloud + '%').length),
    tok(`{gray-fg}BARO{/} {white-fg}${c.pressure}hPa{/}`, ('BARO ' + c.pressure + 'hPa').length)
  ];
  return packHeader(tokens, innerWidth);
}

// =========================================================
// SECTION B — HOURLY FORECAST STRIP
// =========================================================
function buildHourlyStrip(innerWidth) {
  if (!clermontHourly) {
    return ['{gray-fg}HOURLY FORECAST LOADING...{/}'];
  }
  const h = clermontHourly;
  const startH = Number(stationTime().hour);
  // Columns are derived from the REAL inner width so the strip always fits the
  // panel — was a hardcoded 14 (then 11), which overflowed once the dashboard
  // actually ran at 213 cols (panel inner ~69) instead of the intended 271. At
  // SLOT 6 the cells keep clear gaps (the old SLOT 5 read as "squashed"); a 4-char
  // row prefix ("HR  ") leaves (innerWidth-4)/6 hour columns, capped at 14.
  const SLOT    = 6;  // chars per hour column
  const COUNT   = Math.max(6, Math.min(14, Math.floor(((innerWidth || 70) - 4) / SLOT)));

  function hourLabel(raw) {
    const n = raw % 24;
    let s;
    if (n === 0)       s = '12A';
    else if (n === 12) s = '12P';
    else               s = n > 12 ? `${n - 12}P` : `${n}A`;
    return s.padStart(SLOT); // always exactly SLOT chars so columns line up
  }
  function cloudGlyph(pct) {
    if (typeof pct !== 'number') return '  -- ';
    const g = pct < 10 ? '○' : pct < 30 ? '◔' : pct < 60 ? '◑' : pct < 85 ? '◕' : '●';
    return (g + String(pct) + '%').padStart(SLOT);
  }
  function rainColor(pct) {
    if (typeof pct !== 'number') return 'gray';
    if (pct >= 70) return '#4488ff';
    if (pct >= 40) return '#88bbff';
    if (pct >= 20) return '#aaccff';
    return 'gray';
  }

  const prefix = '{gray-fg}HR  {/}';
  const hrLine  = prefix + Array.from({ length: COUNT }, (_, i) =>
    `{gray-fg}${hourLabel(startH + i)}{/}`).join('');

  const tmpLine = '{cyan-fg}TMP {/}' + Array.from({ length: COUNT }, (_, i) => {
    const idx = startH + i;
    const t = h.temperature_2m && idx < h.temperature_2m.length
      ? Math.round(h.temperature_2m[idx]) : null;
    const s = t !== null ? `${t}°` : '--°';
    const col = t !== null ? getTempHex(t) : '#888888';
    return `{${col}-fg}${s.padStart(SLOT)}{/}`;
  }).join('');

  const rnLine  = '{blue-fg}RN% {/}' + Array.from({ length: COUNT }, (_, i) => {
    const idx = startH + i;
    const r = h.precipitation_probability && idx < h.precipitation_probability.length
      ? h.precipitation_probability[idx] : null;
    const s = r !== null ? `${r}%` : '--';
    const col = rainColor(r);
    return `{${col}-fg}${s.padStart(SLOT)}{/}`;
  }).join('');

  const cldLine = '{gray-fg}CLD {/}' + Array.from({ length: COUNT }, (_, i) => {
    const idx = startH + i;
    const c = h.cloud_cover && idx < h.cloud_cover.length
      ? h.cloud_cover[idx] : null;
    return `{gray-fg}${cloudGlyph(c)}{/}`;
  }).join('');

  return [hrLine, tmpLine, rnLine, cldLine];
}

// =========================================================
// SECTION E — STATEWIDE RANKINGS
// =========================================================
function buildRankings(innerWidth) {
  const ranked = CITIES.map(c => ({ name: c.name, temp: c.temp }))
    .filter(c => typeof c.temp === 'number')
    .sort((a, b) => b.temp - a.temp);

  if (!ranked.length) return ['{gray-fg}STATEWIDE TEMPS LOADING...{/}'];

  // visible text of one entry: "CITYNAME 88°" (no tags)
  function plain(c) {
    const short = c.name.replace('St. ', 'St.').slice(0, 9).toUpperCase();
    return `${short} ${c.temp}°`;
  }
  function tagged(c) {
    return `{${getTempHex(c.temp)}-fg}${plain(c)}{/}`;
  }

  // Pack entries into one line, stopping before we exceed innerWidth (visible).
  function packLine(label, cities) {
    const SEP = ' · ';
    let vis = label.length;        // "HOT  " etc, plain length
    const out = [];
    for (const c of cities) {
      const add = (out.length ? SEP.length : 0) + plain(c).length;
      if (vis + add > innerWidth) break;
      vis += add;
      out.push(tagged(c));
    }
    return out;
  }

  const half = Math.ceil(ranked.length / 2);
  const hot  = ranked.slice(0, half);
  const cool = ranked.slice(half).reverse();
  const SEP = ' {gray-fg}·{/} ';

  return [
    '{green-fg}HOT{/}  ' + packLine('HOT  ', hot).join(SEP),
    '{cyan-fg}COOL{/} ' + packLine('COOL ', cool).join(SEP)
  ];
}

// =========================================================
// BASE MAP BUILDER (runs once, cached)
// Wider canvas: ~86 char cols × 22 char rows
// =========================================================
function createFloridaMap(grid, screen, logBox, {
  mapArea = [2, 0, 6, 4], telemetryArea = [2, 8, 3, 4], onConditions
} = {}) {
  const mapBox = grid.set(...mapArea, blessed.box, {
    label: ' FL THEATER : HEAT MAP + FORECAST ',
    border: { type: 'line' },
    tags: true,
    wrap: false,   // blessed wraps on raw string length; tags make every line look huge
    style: { fg: 'green', border: { fg: 'cyan' }, bg: 'black' },
    content: ''
  });

  const telemetryBox = telemetryArea && grid.set(...telemetryArea, blessed.box, {
    label: ' LOCAL TELEMETRY ',
    border: { type: 'line' },
    tags: true,
    // wrap:false — blessed wraps on VISIBLE width; a long telemetry line that
    // overran the inner width would wrap into the border and shift the rows
    // below it. Every panel in this app sets this; the typewriter relies on one
    // line per row for its height math.
    wrap: false,
    style: { fg: 'magenta', border: { fg: 'cyan' }, bg: 'black' },
    content: ''
  });

  // =======================================================
  // TYPEWRITER TELEMETRY (unchanged)
  // =======================================================
  let dataIndex   = 0;
  let charIndex   = 0;
  let pauseTicks  = 0;
  let displayBuffer = [];

  if (telemetryBox) setInterval(() => {
   try {
    if (!telemetryData.length) return;
    let boxH = typeof telemetryBox.height === 'number' ? telemetryBox.height - 2 : 10;
    if (boxH < 2) boxH = 2;
    if (pauseTicks > 0) { pauseTicks--; return; }
    if (dataIndex >= telemetryData.length) dataIndex = 0;
    const rawLine = telemetryData[dataIndex];
    const full = ` > ${rawLine}`;
    if (charIndex < full.length) {
      charIndex += 1;
    } else {
      // Colorize the KEY only once a line is COMMITTED (dim-cyan key / white value).
      // The live typing line must stay tag-free — its char-by-char substring would
      // otherwise slice a {tag} mid-token. Tags add zero visible width, so the
      // settled line's width is unchanged. Matches " > TMP : 96F FEELS 99F".
      const m = full.match(/^( > )([A-Z]{3})( : )(.*)$/);
      displayBuffer.push(m ? `${m[1]}{cyan-fg}${m[2]}{/}${m[3]}{white-fg}${m[4]}{/}` : full);
      dataIndex = (dataIndex + 1) % telemetryData.length;
      charIndex = 0;
      pauseTicks = rawLine.includes('---') ? 35 : 15;
      return;
    }
    while (displayBuffer.length > boxH - 1) displayBuffer.shift();
    const lines = [...displayBuffer, full.substring(0, charIndex) + '█'];
    telemetryBox.setContent(lines.join('\n'));
    screen.render();
   } catch (_) {}
  }, 40);

  // =======================================================
  // WEATHER FETCHING
  // =======================================================
  function fetchWeather() {
    if (logBox) logBox.log('FETCHING REGIONAL TELEMETRY SWEEP...');
    CITIES.forEach((city, index) => {
      setTimeout(() => {
        const url =
          `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}` +
          `&current=temperature_2m&temperature_unit=fahrenheit&timezone=America%2FNew_York`;
        const req = https.get(url, (res) => {
          if (res.statusCode !== 200) { res.resume(); return; }
          let data = '';
          res.on('data', chunk => { data += chunk; });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              if (parsed.current && typeof parsed.current.temperature_2m === 'number') {
                CITIES[index].temp = Math.round(parsed.current.temperature_2m);
                drawFlorida();
              }
            } catch (_) {}
          });
        });
        req.on('error', () => {});
        req.setTimeout(8000, () => req.destroy(new Error('request timeout')));
      }, index * 120);
    });
    fetchClermontTelemetry();
  }

  function fetchClermontTelemetry() {
    const c = CITIES[0];
    // forecast_days=2 (not 1): the hourly strip starts at the CURRENT hour and
    // walks forward ~14 hours, so in the afternoon/evening it runs past tonight's
    // midnight. With only 1 day of hourly data those columns (12A, 1A, 2A...) came
    // back empty ("--"). Two days = 48 hourly samples, so the strip is always full.
    // hourly index 0 is still today 00:00 ET, so the Eastern hour indexing is unchanged;
    // daily[0] is still today (high/low/sunrise/sunset).
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}` +
      `&current_weather=true` +
      `&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,` +
      `precipitation_probability,pressure_msl,surface_pressure,cloud_cover,visibility,` +
      `wind_gusts_10m,soil_temperature_0cm,uv_index,direct_radiation` +
      `&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min` +
      `&forecast_days=2` +
      `&timezone=America%2FNew_York&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch`;

    const req = https.get(url, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        if (logBox) logBox.log(`MAP ERROR: TELEMETRY HTTP ${res.statusCode}`);
        return;
      }
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.daily) {
            sharedState.sunrise = parsed.daily.sunrise[0].slice(-5);
            sharedState.sunset  = parsed.daily.sunset[0].slice(-5);
          }
          if (parsed.hourly && parsed.daily && parsed.current_weather) {
            const h   = parsed.hourly;
            const d   = parsed.daily;
            const cw  = parsed.current_weather;
            const hourIdx = Math.min(Number(stationTime().hour), (h.apparent_temperature || []).length - 1);

            const visMi = typeof h.visibility[hourIdx] === 'number'
              ? (h.visibility[hourIdx] / 1609.34).toFixed(1) : '--';

            // Cache for the forecast header strip
            clermontConditions = {
              temp:     Math.round(cw.temperature),
              feelsLike:Math.round(h.apparent_temperature[hourIdx]),
              wind:     Math.round(cw.windspeed),
              windDir:  compass(cw.winddirection),
              gust:     Math.round(h.wind_gusts_10m[hourIdx]),
              humidity: h.relative_humidity_2m[hourIdx],
              dew:      Math.round(h.dew_point_2m[hourIdx]),
              dewComf:  dewComfort(h.dew_point_2m[hourIdx]),
              rain:     h.precipitation_probability[hourIdx],
              uv:       h.uv_index[hourIdx],
              cloud:    h.cloud_cover[hourIdx],
              vis:      visMi,
              pressure: Math.round(h.surface_pressure[hourIdx]),
              soil:     Math.round(h.soil_temperature_0cm[hourIdx]),
              high:     d.temperature_2m_max[0],
              low:      d.temperature_2m_min[0]
            };
            clermontHourly = h;
            // Headless broadcasts have no voice module to supply the sky.
            if (onConditions) onConditions({
              temp: cw.temperature, windMph: cw.windspeed, code: cw.weathercode,
              isDay: cw.is_day, time: cw.time
            });

            telemetryData = [
              `SYS : SATELLITE UPLINK TO CLERMONT LOCKED`,
              `LOC : [${c.lat}, ${c.lon}]`,
              `TMP : ${cw.temperature}F  FEELS ${h.apparent_temperature[hourIdx]}F`,
              `EXT : HIGH ${d.temperature_2m_max[0]}F / LOW ${d.temperature_2m_min[0]}F`,
              `WND : ${cw.windspeed} MPH ${compass(cw.winddirection)} (${cw.winddirection}°)`,
              `GST : ${h.wind_gusts_10m[hourIdx]} MPH`,
              `HUM : ${h.relative_humidity_2m[hourIdx]}%`,
              `DEW : ${h.dew_point_2m[hourIdx]}F  ${dewComfort(h.dew_point_2m[hourIdx])}`,
              `PRC : ${h.precipitation_probability[hourIdx]}%`,
              `CLD : ${h.cloud_cover[hourIdx]}%`,
              `VIS : ${visMi} MI`,
              `PRS : ${h.surface_pressure[hourIdx]} hPa / MSL ${h.pressure_msl[hourIdx]}`,
              `SOL : ${h.soil_temperature_0cm[hourIdx]}F`,
              `RAD : ${h.direct_radiation[hourIdx]} W/M2`,
              `UVX : ${h.uv_index[hourIdx]}`,
              `SUN : RISE ${sharedState.sunrise || '--'} / SET ${sharedState.sunset || '--'}`
            ];
          }
          drawFlorida();
        } catch (e) {
          if (logBox) logBox.log('MAP ERROR: FAILED TO PARSE TELEMETRY');
        }
      });
    });
    req.on('error', () => { if (logBox) logBox.log('MAP ERROR: TELEMETRY FETCH FAILED'); });
    req.setTimeout(8000, () => req.destroy(new Error("request timeout")));
  }

  // =======================================================
  // BASE MAP (cached; wider canvas fills the full panel)
  // canvasWidth=172 → 86 char cols
  // canvasHeight=88  → 22 char rows
  // =======================================================
  let cachedGeo = null;
  function loadGeo() {
    if (cachedGeo) return cachedGeo;
    try {
      cachedGeo = JSON.parse(fs.readFileSync(
        path.join(process.cwd(), 'data', 'florida_geo.json'), 'utf8'));
    } catch (_) { cachedGeo = null; }
    return cachedGeo;
  }

  // =======================================================
  // THERMAL HEAT FIELD (filled Florida)
  // Replaces the old braille outline + chunky city dots. Florida is rendered as
  // a SOLID temperature field: each city probe seeds an inverse-distance-weighted
  // interpolation across the state, drawn with half-block chars (▀/▄) so every
  // terminal cell carries TWO independently-coloured pixels (fg = top pixel,
  // bg = bottom pixel) — double the vertical resolution of normal text. Reads as
  // a glowing thermal map instead of sparse dots, and it's lighter (no braille
  // outline + per-dot overlay; the field is cached and only the sweep animates).
  //
  // The inside-mask + projection depend only on the pixel size, so they're cached
  // per size (thermalBase). The temperature field is recomputed only when a probe
  // temp actually changes (fieldSig check), not every frame.
  // =======================================================
  let thermalBase = null;   // { PW, PH, inside, cityPx, clermont, projectToChar }
  let thermalKey  = '';     // size signature of the cached base
  let fieldCache  = null;   // { temps, rgb, hex } for the current probe temps
  let fieldSig    = '';     // probe-temps signature the cache was built for

  function getRings() {
    const parsed = loadGeo();
    if (!parsed) return null;
    const geom = parsed.type === 'FeatureCollection' ? parsed.features[0].geometry
               : parsed.type === 'Feature' ? parsed.geometry : parsed;
    if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return 'NOGEO';
    const rings = [];
    if (geom.type === 'Polygon') geom.coordinates.forEach(r => rings.push(r));
    else geom.coordinates.forEach(poly => poly.forEach(r => rings.push(r)));
    return rings;
  }

  // Half-blocks give only 1 pixel per column, so an aspect-true fit leaves Florida
  // floating in big side margins. A gentle horizontal stretch fills the wide panel
  // and still reads unmistakably as Florida (same spirit as the old stretched map).
  const HSTRETCH = 1.35;

  function buildThermalBase(PW, PH) {
    const rings = getRings();
    if (!rings) return null;
    if (rings === 'NOGEO') return 'NOGEO';

    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    rings.forEach(r => r.forEach(([lo, la]) => {
      if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo;
      if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
    }));

    const midLat = (minLat + maxLat) / 2;
    const kx = Math.cos(midLat * Math.PI / 180);   // lon degrees are shorter than lat
    const lonSpan = (maxLon - minLon) * kx;
    const latSpan = (maxLat - minLat);

    const sy = (PH - 2) / latSpan;
    let sx = sy * HSTRETCH;
    if (lonSpan * sx > PW - 2) sx = (PW - 2) / lonSpan;   // never overflow the width
    const offx = (PW - lonSpan * sx) / 2;
    const offy = (PH - latSpan * sy) / 2;

    const project = (lo, la) => [offx + (lo - minLon) * kx * sx, offy + (maxLat - la) * sy];

    // scanline polygon fill (even-odd rule) -> inside mask
    const edges = [];
    rings.forEach(r => {
      for (let i = 0; i < r.length - 1; i++) {
        const a = project(r[i][0], r[i][1]);
        const b = project(r[i + 1][0], r[i + 1][1]);
        edges.push([a[0], a[1], b[0], b[1]]);
      }
    });
    const inside = new Uint8Array(PW * PH);
    for (let y = 0; y < PH; y++) {
      const yc = y + 0.5;
      const xs = [];
      for (const [x1, y1, x2, y2] of edges) {
        if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) {
          xs.push(x1 + ((yc - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.ceil(xs[k] - 0.5), xb = Math.floor(xs[k + 1] - 0.5);
        for (let x = xa; x <= xb; x++) if (x >= 0 && x < PW) inside[y * PW + x] = 1;
      }
    }

    const cityPx = CITIES.map((c, index) => {
      const [x, y] = project(c.lon, c.lat);
      return { x, y, index };
    });
    const cl = project(CITIES[0].lon, CITIES[0].lat);
    const clermont = { px: cl[0], py: cl[1] };

    // lon/lat -> CHAR cell (col, row); row = pixel y / 2 (half-block stacks 2 rows)
    const projectToChar = (lon, lat) => {
      const [x, y] = project(lon, lat);
      return { x: Math.round(x), y: Math.floor(y / 2) };
    };

    return { PW, PH, inside, cityPx, clermont, projectToChar };
  }

  // Inverse-distance-weighted temperature for every inside pixel, pre-converted to
  // a hex colour so the compose is just string assembly (no math). Built only when
  // the probe temps change (see fieldSig), not per frame.
  function computeField(base) {
    const { PW, PH, inside, cityPx } = base;
    const pts = cityPx.filter(c => typeof CITIES[c.index].temp === 'number');
    const hex = new Array(PW * PH);
    if (!pts.length) return { hex };
    for (let y = 0; y < PH; y++) {
      for (let x = 0; x < PW; x++) {
        const i = y * PW + x;
        if (!inside[i]) continue;
        let num = 0, den = 0;
        for (const c of pts) {
          const dx = x - c.x, dy = y - c.y;
          const d2 = dx * dx + dy * dy + 0.6;
          const w = 1 / (d2 * d2);              // p≈2
          num += w * CITIES[c.index].temp; den += w;
        }
        hex[i] = hx(smoothRgb(num / den));
      }
    }
    return { hex };
  }

  function tempsSignature() {
    return CITIES.map(c => (typeof c.temp === 'number' ? c.temp : '-')).join(',');
  }

  // Vertical temperature legend (one token per map char-row) for the right margin —
  // replaces the old single horizontal scale line, freeing the map to keep its
  // full height. The bar spans a fixed 100..55°F so the colours are stable.
  function buildVerticalLegend(rows) {
    const TOP = 100, BOT = 55;
    const out = [];
    for (let r = 0; r < rows; r++) {
      const t = TOP - (r / Math.max(1, rows - 1)) * (TOP - BOT);
      const bar = `{${hx(smoothRgb(t))}-fg}██{/}`;
      const show = r === 0 || r === rows - 1 || r === (rows >> 1)
        || r === (rows >> 2) || r === rows - 1 - (rows >> 2);
      const lab = show ? `{gray-fg}${String(Math.round(t)).padStart(3)}{/}` : '   ';
      out.push(bar + lab);   // visible width 5: "██" + 3-char label
    }
    return out;
  }

  // =======================================================
  // MAIN DRAW — forecast header + hourly strip, then the thermal map with a
  // vertical legend on the right, then statewide rankings. The map fills exactly
  // the rows left over, so the panel always fits its box at any size.
  // =======================================================
  function drawFlorida() {
    const innerWidth = Math.max(40, (mapBox.width || 90) - 2);

    const header   = buildForecastHeader(innerWidth);   // 2-3 rows (responsive)
    const hourly   = buildHourlyStrip(innerWidth);      // 4 rows
    const rankings = buildRankings(innerWidth);         // 2 rows
    const sep = '{gray-fg}' + '─'.repeat(Math.min(innerWidth, 100)) + '{/}';

    const top    = [...header, sep, ...hourly, sep];
    const bottom = [sep, ...rankings];

    const usableRows = Math.max(8, (mapBox.height || 37) - 2);
    const mapRows = Math.max(5, usableRows - top.length - bottom.length);

    // Reserve the right margin for the vertical legend (" " + "██" + 3-char label).
    const LEGW = 6;
    const PW = Math.max(20, innerWidth - LEGW);
    const PH = mapRows * 2;

    const key = PW + 'x' + PH;
    if (thermalKey !== key) { thermalBase = buildThermalBase(PW, PH); thermalKey = key; fieldSig = ''; }

    if (!thermalBase) { mapBox.setContent('\n FL THEATER — AWAITING GEOMETRY...'); screen.render(); return; }
    if (thermalBase === 'NOGEO') {
      mapBox.setContent('\n MAP ERROR: FLORIDA GEOMETRY NOT FOUND'); screen.render(); return;
    }

    const sig = tempsSignature();
    if (fieldSig !== sig || !fieldCache) { fieldCache = computeField(thermalBase); fieldSig = sig; }

    const { inside } = thermalBase;
    const hex = fieldCache.hex;

    const legend = buildVerticalLegend(mapRows);

    // Plain thermal field — no glyphs, no sweep. A cell is "lit" only if it's
    // inside Florida AND has a colour yet (hex is undefined until the first temps
    // arrive, so the map stays cleanly blank rather than rendering garbage).
    const mapLines = [];
    for (let cy = 0; cy < mapRows; cy++) {
      let s = '';
      for (let x = 0; x < PW; x++) {
        const iT = (cy * 2) * PW + x, iB = (cy * 2 + 1) * PW + x;
        const tc = inside[iT] && hex[iT];
        const bc = inside[iB] && hex[iB];
        if (!tc && !bc)      s += ' ';
        else if (tc && bc)   s += `{${tc}-fg}{${bc}-bg}▀{/}`;
        else if (tc)         s += `{${tc}-fg}▀{/}`;
        else                 s += `{${bc}-fg}▄{/}`;
      }
      s += ' ' + (legend[cy] || '');
      mapLines.push(s);
    }

    const out = [...top, ...mapLines, ...bottom];
    mapBox.setContent(out.join('\n'));
    screen.render();
  }

  try { drawFlorida(); } catch (_) {
    mapBox.setContent('\n MAP BOOT ERROR');
    screen.render();
  }

  fetchWeather();
  setInterval(fetchWeather, 600000);

  // The thermal map is static between data updates (the animated sweep/markers
  // that needed a paint loop are gone), so we no longer redraw every 220ms.
  // drawFlorida runs on boot, when fresh temps arrive (the fetch callbacks call
  // it), and on resize — saving ~4-5 needless full-screen renders/sec.
  let flResizeTimer = null;
  screen.on('resize', () => {
    clearTimeout(flResizeTimer);
    flResizeTimer = setTimeout(() => { try { drawFlorida(); } catch (_) {} }, 140);
  });

  return mapBox;
}

module.exports = { createFloridaMap };
