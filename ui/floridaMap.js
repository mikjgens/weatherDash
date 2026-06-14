// =========================================================
// FLORIDA MAP & WEATHER TELEMETRY ENGINE
// RETRO HEAT MAP / BRAILLE EDITION
// Statewide anchor cities + full marquee + dynamically padded temp scale
// =========================================================

const blessed = require('blessed');
const Canvas = require('drawille');
const fs = require('fs');
const path = require('path');
const https = require('https');

const { sharedState } = require('./clockModule');
const store = require('../core/store');

// =========================================================
// CITY TEMPERATURE PROBES
// Alphabetical order for bottom ticker
// Must-keep cities preserved + statewide spread added
// =========================================================
const CITIES = [
  { name: 'Clermont', lat: 28.54, lon: -81.76, temp: '--' },
  { name: 'Daytona Beach', lat: 29.21, lon: -81.02, temp: '--' },
  { name: 'Fort Lauderdale', lat: 26.12, lon: -80.13, temp: '--' },
  { name: 'Fort Myers', lat: 26.64, lon: -81.87, temp: '--' },
  { name: 'Gainesville', lat: 29.65, lon: -82.32, temp: '--' },
  { name: 'Jacksonville', lat: 30.33, lon: -81.65, temp: '--' },
  { name: 'Lakeland', lat: 28.03, lon: -81.95, temp: '--' },
  { name: 'Leesburg', lat: 28.81, lon: -81.87, temp: '--' },
  { name: 'Melbourne', lat: 28.08, lon: -80.60, temp: '--' },
  { name: 'Miami', lat: 25.76, lon: -80.19, temp: '--' },
  { name: 'Naples', lat: 26.14, lon: -81.79, temp: '--' },
  { name: 'Ocala', lat: 29.18, lon: -82.13, temp: '--' },
  { name: 'Ocoee', lat: 28.57, lon: -81.54, temp: '--' },
  { name: 'Orlando', lat: 28.53, lon: -81.37, temp: '--' },
  { name: 'Panama City', lat: 30.15, lon: -85.66, temp: '--' },
  { name: 'Pensacola', lat: 30.42, lon: -87.21, temp: '--' },
  { name: 'Port St. Lucie', lat: 27.27, lon: -80.34, temp: '--' },
  { name: 'Sarasota', lat: 27.33, lon: -82.53, temp: '--' },
  { name: 'St. Petersburg', lat: 27.76, lon: -82.64, temp: '--' },
  { name: 'Tallahassee', lat: 30.43, lon: -84.28, temp: '--' },
  { name: 'Tampa', lat: 27.95, lon: -82.45, temp: '--' },
  { name: 'Tavares', lat: 28.80, lon: -81.73, temp: '--' },
  { name: 'West Palm Beach', lat: 26.71, lon: -80.03, temp: '--' }
];

let telemetryData = [
  'INITIALIZING LOCAL TELEMETRY LINK...',
  'ESTABLISHING SENSOR HANDSHAKE...',
  'AWAITING REGIONAL DOWNLINK DATA...'
];

let cityTelemetryBlocks = {};

function createFloridaMap(grid, screen, logBox) {
  const mapBox = grid.set(2, 0, 6, 4, blessed.box, {
    label: ' FL THEATER : TEMP HEAT MAP ',
    border: { type: 'line' },
    tags: true,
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
  // TYPEWRITER TELEMETRY
  // =======================================================
  let dataIndex = 0;
  let charIndex = 0;
  let pauseTicks = 0;
  let displayBuffer = [];

  setInterval(() => {
   try {
    if (telemetryData.length === 0) return;

    let boxH = typeof telemetryBox.height === 'number' ? telemetryBox.height - 2 : 10;
    if (boxH < 2) boxH = 2;

    if (pauseTicks > 0) {
      pauseTicks--;
      return;
    }

    if (dataIndex >= telemetryData.length) dataIndex = 0;

    const rawLine = telemetryData[dataIndex];
    const fullTypingString = ` > ${rawLine}`;

    if (charIndex < fullTypingString.length) {
      charIndex += 1;
    } else {
      displayBuffer.push(fullTypingString);
      dataIndex = (dataIndex + 1) % telemetryData.length;
      charIndex = 0;
      pauseTicks = rawLine.includes('---') ? 35 : 15;
      return;
    }

    while (displayBuffer.length > boxH - 1) {
      displayBuffer.shift();
    }

    const linesToRender = [...displayBuffer];
    const currentText = fullTypingString.substring(0, charIndex);
    linesToRender.push(currentText + '█');

    telemetryBox.setContent(linesToRender.join('\n'));
    screen.render();
   } catch (_) { /* skip a bad telemetry frame */ }
  }, 40);

  // =======================================================
  // MARQUEE
  // =======================================================
  let marqueeOffset = 0;

  function buildMarquee(width) {
    const items = CITIES.map(city => {
      const temp = typeof city.temp === 'number' ? `${city.temp}F` : '--';
      return `${city.name.toUpperCase()}: ${temp}`;
    });

    const source = '   ◆   ' + items.join('   ◆   ') + '   ◆   ';
    const loop = source + source + source;

    if (source.length <= width) return source.padEnd(width, ' ');

    const start = marqueeOffset % source.length;
    return loop.slice(start, start + width).padEnd(width, ' ');
  }

  // =======================================================
  // COLOR RAMP
  // 100+ down to 43 in even 3-degree steps
  // =======================================================
  const TEMP_STOPS = [
    { min: 100, color: '#ff2a2a', label: '100+' },
    { min: 97,  color: '#ff4420', label: '097' },
    { min: 94,  color: '#ff5e16', label: '094' },
    { min: 91,  color: '#ff780c', label: '091' },
    { min: 88,  color: '#ff9202', label: '088' },
    { min: 85,  color: '#ffaa00', label: '085' },
    { min: 82,  color: '#ffc200', label: '082' },
    { min: 79,  color: '#ffda00', label: '079' },
    { min: 76,  color: '#f4ee00', label: '076' },
    { min: 73,  color: '#d0ec00', label: '073' },
    { min: 70,  color: '#a8df18', label: '070' },
    { min: 67,  color: '#7fcf38', label: '067' },
    { min: 64,  color: '#57bf58', label: '064' },
    { min: 61,  color: '#36b07a', label: '061' },
    { min: 58,  color: '#1ca39d', label: '058' },
    { min: 55,  color: '#1896bf', label: '055' },
    { min: 52,  color: '#1488df', label: '052' },
    { min: 49,  color: '#1074f2', label: '049' },
    { min: 46,  color: '#2358da', label: '046' },
    { min: 43,  color: '#3c3fc0', label: '043' }
  ];

  function getTempHex(temp) {
    if (typeof temp !== 'number') return '#ffffff';

    for (const stop of TEMP_STOPS) {
      if (temp >= stop.min) return stop.color;
    }

    return '#6d6d6d';
  }

  function toCelsiusLabel(fLabel) {
    if (fLabel === '100+') return '38+';
    const f = parseInt(fLabel, 10);
    if (Number.isNaN(f)) return '--';
    return String(Math.round((f - 32) * 5 / 9)).padStart(2, '0');
  }

  function buildLegendLines(maxRows) {
    const rows = [];

    rows.push('');
    // Adjusted padding for F / C header so it sits exactly center over the color bars
    rows.push('{white-fg}     F / C{/}'); 
    rows.push('');

    for (let i = 0; i < TEMP_STOPS.length; i++) {
      if (rows.length >= maxRows) break;

      const stop = TEMP_STOPS[i];
      const cLabel = toCelsiusLabel(stop.label);

      rows.push(`{${stop.color}-fg}████{/} ${stop.label} / ${cLabel}`);
    }

    return rows;
  }

  // =======================================================
  // WEATHER API PULL
  // =======================================================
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

  // RATE-LIMIT FIX: open-meteo bills by variable-count, so the old code (23
  // cities x ~15 hourly vars every 10 min) blew past the daily quota and the
  // map went dark with HTTP 429s. Now: a CHEAP temperature-only sweep feeds all
  // 23 city dots + the bottom ticker, and a single RICH payload for the Clermont
  // home base drives the dense LOCAL TELEMETRY panel. ~95% less API cost.
  function fetchWeather() {
    if (logBox) logBox.log('FETCHING REGIONAL TELEMETRY SWEEP...');

    CITIES.forEach((city, index) => {
      setTimeout(() => {
        const url =
          `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}` +
          `&current=temperature_2m&temperature_unit=fahrenheit&timezone=America%2FNew_York`;
        const req = https.get(url, (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            if (logBox) logBox.log(`MAP ERROR: ${city.name.toUpperCase()} HTTP ${res.statusCode}`);
            return;
          }
          let data = '';
          res.on('data', chunk => { data += chunk; });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              if (parsed.current && typeof parsed.current.temperature_2m === 'number') {
                CITIES[index].temp = Math.round(parsed.current.temperature_2m);
                drawFlorida();
              }
            } catch (e) { /* skip a bad city frame */ }
          });
        });
        req.on('error', () => {
          if (logBox) logBox.log(`MAP ERROR: WEATHER FETCH FAILED FOR ${city.name.toUpperCase()}`);
        });
        req.setTimeout(8000, () => req.destroy());
      }, index * 120);
    });

    fetchClermontTelemetry();
  }

  function fetchClermontTelemetry() {
    const c = CITIES[0]; // Clermont — home base
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}` +
      `&current_weather=true` +
      `&hourly=relative_humidity_2m,dew_point_2m,apparent_temperature,precipitation_probability,pressure_msl,surface_pressure,cloud_cover,visibility,wind_gusts_10m,soil_temperature_0cm,uv_index,direct_radiation` +
      `&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min` +
      `&forecast_days=1` +
      `&timezone=America%2FNew_York&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch`;

    const req = https.get(url, (res) => {
      if (res.statusCode !== 200) { res.resume(); if (logBox) logBox.log(`MAP ERROR: TELEMETRY HTTP ${res.statusCode}`); return; }
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.daily) {
            sharedState.sunrise = parsed.daily.sunrise[0].slice(-5);
            sharedState.sunset = parsed.daily.sunset[0].slice(-5);
          }
          if (parsed.hourly && parsed.daily && parsed.current_weather) {
            const h = parsed.hourly, d = parsed.daily, cw = parsed.current_weather;
            const hourIdx = Math.min(new Date().getHours(), Math.max(0, (h.apparent_temperature || []).length - 1));
            const visMi = typeof h.visibility[hourIdx] === 'number' ? (h.visibility[hourIdx] / 1609.34).toFixed(1) : '--';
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
        } catch (e) { if (logBox) logBox.log('MAP ERROR: FAILED TO PARSE TELEMETRY'); }
      });
    });
    req.on('error', () => { if (logBox) logBox.log('MAP ERROR: TELEMETRY FETCH FAILED'); });
    req.setTimeout(8000, () => req.destroy());
  }

  // =======================================================
  // FLORIDA DRAW ENGINE
  // =======================================================
  // The geometry file never changes at runtime, but drawFlorida() runs ~5x/sec.
  // Read+parse it from disk once, then reuse the cached copy on every frame.
  let cachedGeo = null;
  function loadGeo() {
    if (cachedGeo) return cachedGeo;
    try {
      const geoPath = path.join(process.cwd(), 'data', 'florida_geo.json');
      cachedGeo = JSON.parse(fs.readFileSync(geoPath, 'utf8'));
    } catch (e) {
      cachedGeo = null; // missing at startup — will retry next frame
    }
    return cachedGeo;
  }

  // The coastline projection (geometry -> braille rows) and the city dot
  // POSITIONS never change — only the dot colors (temps) and the marquee do.
  // Build that invariant base once and reuse it every frame instead of
  // re-projecting the entire outline ~5x/sec. Returns the base, 'NOGEO' if the
  // geometry is malformed, or null if the file isn't readable yet.
  let baseMap = null;

  function buildBaseMap() {
    const parsed = loadGeo();
    if (!parsed) return null;

    function getGeometry(node) {
      if (!node) return null;
      if (node.type === 'FeatureCollection') return getGeometry(node.features[0]);
      if (node.type === 'Feature') return getGeometry(node.geometry);
      if (node.type === 'Polygon' || node.type === 'MultiPolygon') return node;
      return null;
    }

    const geometry = getGeometry(parsed);
    if (!geometry) return 'NOGEO';

    const rings = [];
    if (geometry.type === 'Polygon') {
      geometry.coordinates.forEach(r => rings.push(r));
    } else if (geometry.type === 'MultiPolygon') {
      geometry.coordinates.forEach(poly => poly.forEach(r => rings.push(r)));
    }

    const allPoints = [];
    rings.forEach(r => r.forEach(pt => allPoints.push(pt)));

    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    allPoints.forEach(([lon, lat]) => {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    });

    const canvasWidth = 76;
    const canvasHeight = 92;
    const canvas = new Canvas(canvasWidth, canvasHeight);

    const paddingX = 2;
    const paddingY = 2;
    const drawWidth = canvasWidth - (paddingX * 2);
    const drawHeight = canvasHeight - (paddingY * 2);
    const xStretch = 2.55;

    function project(lon, lat) {
      const percentX = (lon - minLon) / (maxLon - minLon);
      const percentY = 1 - ((lat - minLat) / (maxLat - minLat));

      const finalX = Math.round(
        paddingX + ((percentX * xStretch) * (drawWidth / xStretch))
      );
      const finalY = Math.round(
        paddingY + (percentY * drawHeight)
      );

      return [finalX, finalY];
    }

    function drawLine(targetCanvas, x1, y1, x2, y2) {
      const dx = Math.abs(x2 - x1);
      const dy = Math.abs(y2 - y1);
      const sx = x1 < x2 ? 1 : -1;
      const sy = y1 < y2 ? 1 : -1;
      let err = dx - dy;

      while (true) {
        targetCanvas.set(x1, y1);
        if (x1 === x2 && y1 === y2) break;
        const e2 = err * 2;
        if (e2 > -dy) {
          err -= dy;
          x1 += sx;
        }
        if (e2 < dx) {
          err += dx;
          y1 += sy;
        }
      }
    }

    rings.forEach(ring => {
      if (!ring || ring.length < 2) return;
      for (let i = 0; i < ring.length - 1; i++) {
        const [lon1, lat1] = ring[i];
        const [lon2, lat2] = ring[i + 1];
        const [x1, y1] = project(lon1, lat1);
        const [x2, y2] = project(lon2, lat2);
        drawLine(canvas, x1, y1, x2, y2);
      }
    });

    const mapLines = canvas.frame().split('\n');

    const cityDots = CITIES.map((city, cityIndex) => {
      const [cx, cy] = project(city.lon, city.lat);
      return {
        x: Math.floor(cx / 2),
        y: Math.floor(cy / 4),
        cityIndex
      };
    });

    // Expose the projection + char conversion so live data (aircraft) can be
    // mapped onto the same braille grid as the city dots.
    function projectToChar(lon, lat) {
      const [cx, cy] = project(lon, lat);
      return { x: Math.floor(cx / 2), y: Math.floor(cy / 4) };
    }

    return { mapLines, cityDots, projectToChar };
  }

  // Subdivide the panel's dead centre space with a live statewide board: all
  // FL cities sorted hottest -> coldest, color-coded by the same heat scale.
  // Uses the temps we already fetch (no extra API cost), turning empty gap into
  // dense, glanceable data.
  function buildStatewideBoard(rowCount) {
    const ranked = CITIES.map(c => ({ name: c.name, temp: c.temp }))
      .sort((a, b) => (typeof b.temp === 'number' ? b.temp : -999) - (typeof a.temp === 'number' ? a.temp : -999));

    const lines = ['{cyan-fg}STATEWIDE  °F{/}', '{cyan-fg}─────────────{/}'];
    ranked.forEach(c => {
      const name = c.name.toUpperCase().slice(0, 11).padEnd(11);
      const tStr = typeof c.temp === 'number' ? String(c.temp).padStart(3) : ' --';
      lines.push(`{green-fg}${name}{/} {${getTempHex(c.temp)}-fg}${tStr}°{/}`);
    });
    while (lines.length < rowCount) lines.push('');
    return lines.slice(0, rowCount);
  }

  function drawFlorida() {
    if (!baseMap || baseMap === 'NOGEO') {
      baseMap = buildBaseMap();
    }
    if (!baseMap) {
      // Geometry file not available yet (e.g. during startup) — skip this frame
      return;
    }
    if (baseMap === 'NOGEO') {
      mapBox.setContent('\n MAP ERROR: FLORIDA GEOMETRY NOT FOUND');
      screen.render();
      return;
    }

    const { mapLines, cityDots, projectToChar } = baseMap;

    // Live aircraft positions from the radar feed, projected onto the same grid
    // — real planes flying over the state right now (updates each radar sweep).
    const sig = store.getSignals() || {};
    const flightDots = (sig.radar && Array.isArray(sig.radar.flights) ? sig.radar.flights : [])
      .map(f => projectToChar(f.lon, f.lat))
      .filter(d => d.x >= 0 && d.x < 38 && d.y >= 0);

    // Overlay city dots (temperature-colored) and aircraft markers — the only
    // parts of the map that change frame to frame.
    const decoratedMapLines = mapLines.map((line, rowIndex) => {
      const chars = line.split('');

      cityDots.forEach(dot => {
        if (dot.y === rowIndex && dot.x >= 0 && dot.x < chars.length) {
          chars[dot.x] = `{${getTempHex(CITIES[dot.cityIndex].temp)}-fg}●{/}`;
        }
      });

      flightDots.forEach(dot => {
        if (dot.y === rowIndex && dot.x >= 0 && dot.x < chars.length) {
          chars[dot.x] = `{yellow-fg}▲{/}`;
        }
      });

      return `{green-fg}${chars.join('')}{/}`;
    });

    // =======================================================
    // DYNAMIC LAYOUT ENGINE
    // =======================================================
    const innerHeight = Math.max(8, (mapBox.height || 24) - 2);
    const usableRows = innerHeight - 1;

    const legendLines = buildLegendLines(usableRows);
    const boardLines = buildStatewideBoard(usableRows);
    const visibleMapLines = decoratedMapLines.slice(0, usableRows);

    const finalLines = [];

    // 1. Layout dimensions: [ map | statewide board | legend ]
    const innerWidth = Math.max(10, (mapBox.width || 70) - 2);
    const mapDrawWidth = 38;   // braille map (76 cols / 2)
    const boardVisWidth = 17;  // "CITYNAME...  88°"
    const legendVisWidth = 15; // "████ 100+ / 38+"

    // 2. Spread the three columns across the panel with even gaps.
    const slack = Math.max(2, innerWidth - mapDrawWidth - boardVisWidth - legendVisWidth);
    const gapA = ' '.repeat(Math.max(2, Math.floor(slack / 2)));
    const gapB = ' '.repeat(Math.max(2, slack - Math.floor(slack / 2)));

    const padTagAware = (s, w) => {
      const vis = s.replace(/{[^{}]+}/g, '').length;
      return s + ' '.repeat(Math.max(0, w - vis));
    };

    // 3. Assemble rows with tag-aware padding
    for (let i = 0; i < usableRows; i++) {
      const mapPart = padTagAware(visibleMapLines[i] || '', mapDrawWidth);
      const boardPart = padTagAware(boardLines[i] || '', boardVisWidth);
      const legendPart = legendLines[i] || '';

      finalLines.push(mapPart + gapA + boardPart + gapB + legendPart);
    }

    finalLines.push('{white-fg}' + buildMarquee(innerWidth) + '{/}');

    mapBox.setContent(finalLines.join('\n'));
    screen.render();
  }

  try {
    drawFlorida();
  } catch (error) {
    mapBox.setContent('\n MAP BOOT ERROR');
    screen.render();
  }

  fetchWeather();
  setInterval(fetchWeather, 600000);

  setInterval(() => {
    marqueeOffset += 1;
    try {
      drawFlorida();
    } catch (error) {}
  }, 220);

  return mapBox;
}

module.exports = { createFloridaMap };