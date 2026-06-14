// =========================================================
// FLORIDA MAP & WEATHER COMMAND MODULE
// Three sections stacked vertically — no side-by-side columns:
//   A) Clermont forecast header (current + today)
//   B) Hourly temp / rain / cloud strip
//   C) Full-width braille heat map (wider canvas)
//   D) Colour scale
//   E) Statewide rankings hot→cool
// =========================================================

const blessed = require('blessed');
const Canvas  = require('drawille');
const fs      = require('fs');
const path    = require('path');
const https   = require('https');

const { sharedState } = require('./clockModule');
const store = require('../core/store');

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
  const lines = [];
  let cur = '', curW = 0;
  for (const t of tokens) {
    const add = (curW ? 2 : 1) + t.w;        // 2-space gap, or 1-space lead-in
    if (curW && curW + add > innerWidth) { lines.push(cur); cur = ''; curW = 0; }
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
    tok(`{gray-fg}RAIN{/} {blue-fg}${c.rain}%{/}`, ('RAIN ' + c.rain + '%').length),
    tok(`{green-fg}HIGH{/} {white-fg}${c.high}°F{/} {gray-fg}/{/} {blue-fg}LOW ${c.low}°F{/}`, ('HIGH ' + c.high + '°F / LOW ' + c.low + '°F').length),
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
  const startH = new Date().getHours();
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
// SECTION D — COLOUR SCALE (single row)
// =========================================================
function buildColorScale(innerWidth) {
  // Every-other stop so it fits on one line
  const stops = TEMP_STOPS.filter((_, i) => i % 2 === 0);
  const parts = stops.map(s => `{${s.color}-fg}●{/}{gray-fg}${s.label}{/}`);
  return ' ' + parts.join(' ');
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
function createFloridaMap(grid, screen, logBox) {
  const mapBox = grid.set(2, 0, 6, 4, blessed.box, {
    label: ' FL THEATER : HEAT MAP + FORECAST ',
    border: { type: 'line' },
    tags: true,
    wrap: false,   // blessed wraps on raw string length; tags make every line look huge
    style: { fg: 'green', border: { fg: 'cyan' }, bg: 'black' },
    content: ''
  });

  const telemetryBox = grid.set(2, 8, 3, 4, blessed.box, {
    label: ' LOCAL TELEMETRY ',
    border: { type: 'line' },
    tags: true,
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

  setInterval(() => {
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
      displayBuffer.push(full);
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
        req.setTimeout(8000, () => req.destroy());
      }, index * 120);
    });
    fetchClermontTelemetry();
  }

  function fetchClermontTelemetry() {
    const c = CITIES[0];
    // temperature_2m added to hourly so we have per-hour temp for the strip
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}` +
      `&current_weather=true` +
      `&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,` +
      `precipitation_probability,pressure_msl,surface_pressure,cloud_cover,visibility,` +
      `wind_gusts_10m,soil_temperature_0cm,uv_index,direct_radiation` +
      `&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min` +
      `&forecast_days=1` +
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
            const hourIdx = Math.min(new Date().getHours(), (h.apparent_temperature || []).length - 1);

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
            clermontHourly = h; // full 24-element arrays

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
    req.setTimeout(8000, () => req.destroy());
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

  let baseMap = null;

  function buildBaseMap() {
    const parsed = loadGeo();
    if (!parsed) return null;

    function getGeometry(node) {
      if (!node) return null;
      if (node.type === 'FeatureCollection') return getGeometry(node.features[0]);
      if (node.type === 'Feature')            return getGeometry(node.geometry);
      if (node.type === 'Polygon' || node.type === 'MultiPolygon') return node;
      return null;
    }

    const geometry = getGeometry(parsed);
    if (!geometry) return 'NOGEO';

    const rings = [];
    if (geometry.type === 'Polygon') {
      geometry.coordinates.forEach(r => rings.push(r));
    } else {
      geometry.coordinates.forEach(poly => poly.forEach(r => rings.push(r)));
    }

    const allPoints = [];
    rings.forEach(r => r.forEach(pt => allPoints.push(pt)));

    let minLon = Infinity, maxLon = -Infinity;
    let minLat = Infinity, maxLat = -Infinity;
    allPoints.forEach(([lon, lat]) => {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    });

    // Compact canvas: 130 braille px = 65 char cols; 68 px = 17 char rows. Scaled
    // ~0.75 from the old 172×88 (same ~1.9 aspect, so Florida keeps its shape) —
    // the full-width map read as oversized/chunky and dominated the panel. The
    // narrower map is centred in drawFlorida(), leaving tidy margins either side.
    const CW = 130, CH = 68;
    const PX = 2, PY = 2;
    const DW = CW - PX * 2;
    const DH = CH - PY * 2;

    const canvas = new Canvas(CW, CH);

    function project(lon, lat) {
      const px = Math.round(PX + ((lon - minLon) / (maxLon - minLon)) * DW);
      const py = Math.round(PY + (1 - (lat - minLat) / (maxLat - minLat)) * DH);
      return [px, py];
    }

    function drawLine(x1, y1, x2, y2) {
      let dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
      const sx = x1 < x2 ? 1 : -1, sy = y1 < y2 ? 1 : -1;
      let err = dx - dy;
      while (true) {
        canvas.set(x1, y1);
        if (x1 === x2 && y1 === y2) break;
        const e2 = err * 2;
        if (e2 > -dy) { err -= dy; x1 += sx; }
        if (e2 <  dx) { err += dx; y1 += sy; }
      }
    }

    rings.forEach(ring => {
      if (!ring || ring.length < 2) return;
      for (let i = 0; i < ring.length - 1; i++) {
        const [lo1, la1] = ring[i];
        const [lo2, la2] = ring[i + 1];
        const [x1, y1] = project(lo1, la1);
        const [x2, y2] = project(lo2, la2);
        drawLine(x1, y1, x2, y2);
      }
    });

    const mapLines = canvas.frame().split('\n');

    const cityDots = CITIES.map((city, cityIndex) => {
      const [cx, cy] = project(city.lon, city.lat);
      return { x: Math.floor(cx / 2), y: Math.floor(cy / 4), cityIndex };
    });

    function projectToChar(lon, lat) {
      const [cx, cy] = project(lon, lat);
      return { x: Math.floor(cx / 2), y: Math.floor(cy / 4) };
    }

    return { mapLines, cityDots, projectToChar };
  }

  // =======================================================
  // MAIN DRAW — three vertical sections, no side columns
  // =======================================================
  function drawFlorida() {
    if (!baseMap || baseMap === 'NOGEO') baseMap = buildBaseMap();
    if (!baseMap) return;
    if (baseMap === 'NOGEO') {
      mapBox.setContent('\n MAP ERROR: FLORIDA GEOMETRY NOT FOUND');
      screen.render();
      return;
    }

    const { mapLines, cityDots, projectToChar } = baseMap;
    const innerWidth = Math.max(40, (mapBox.width || 90) - 2);
    const mapCols = mapLines.reduce((m, l) => Math.max(m, l.length), 0); // widest row = canvas char width
    const mapPad = Math.max(0, Math.floor((innerWidth - mapCols) / 2)); // centre it

    const sig = store.getSignals() || {};
    const flightDots = (sig.radar && Array.isArray(sig.radar.flights)
      ? sig.radar.flights : [])
      .map(f => projectToChar(f.lon, f.lat))
      .filter(d => d.x >= 0 && d.x < mapCols && d.y >= 0);

    // Overlay city dots + aircraft onto map lines
    const decoratedMap = mapLines.map((line, row) => {
      const chars = line.split('');

      cityDots.forEach(dot => {
        if (dot.y === row && dot.x >= 0 && dot.x < chars.length) {
          chars[dot.x] = `{${getTempHex(CITIES[dot.cityIndex].temp)}-fg}●{/}`;
        }
      });

      flightDots.forEach(dot => {
        if (dot.y === row && dot.x >= 0 && dot.x < chars.length) {
          chars[dot.x] = '{yellow-fg}▲{/}';
        }
      });

      return ' '.repeat(mapPad) + `{green-fg}${chars.join('')}{/}`;
    });

    const sepWidth = Math.min(innerWidth, 88);
    const sep = '{gray-fg}' + '─'.repeat(sepWidth) + '{/}';

    // Build the fixed (non-map) sections first so we know how many rows are
    // left for the map. The map then fills exactly the remaining space — so the
    // whole panel always fits its box, at any size, with nothing clipped.
    const header   = buildForecastHeader(innerWidth);   // 2-3 rows (responsive)
    const hourly   = buildHourlyStrip(innerWidth);       // 4 rows (cols fit width)
    const scale    = buildColorScale(innerWidth); // 1 row
    const rankings = buildRankings(innerWidth);    // 2 rows

    const top = [...header, sep, ...hourly, sep];
    const bottom = [scale, sep, ...rankings];

    const usableRows = Math.max(8, (mapBox.height || 37) - 2);
    const mapRows = Math.max(4, usableRows - top.length - bottom.length);
    const mapSlice = decoratedMap.slice(0, mapRows);

    const out = [...top, ...mapSlice, ...bottom];

    mapBox.setContent(out.join('\n'));
    screen.render();
  }

  // Resize safety (canvas is fixed-size, map is redrawn each frame — resize-safe)
  try { drawFlorida(); } catch (_) {
    mapBox.setContent('\n MAP BOOT ERROR');
    screen.render();
  }

  fetchWeather();
  setInterval(fetchWeather, 600000);
  setInterval(() => { try { drawFlorida(); } catch (_) {} }, 220);

  return mapBox;
}

module.exports = { createFloridaMap };
