// =========================================================
// SEISMIC ACTIVITY MODULE (seismicModule.js)
// Global earthquake map using blessed-contrib world map
// + top events dossier + live seismic ticker
// Data: USGS Earthquake Catalog GeoJSON (no key required)
// Refresh: every 10 minutes
// =========================================================

const blessed = require('blessed');
const contrib = require('blessed-contrib');
const https = require('https');
const store = require('../core/store');

function createSeismic(grid, screen, logBox) {

  // Map must be placed directly on the grid.
  // contrib.map's canvas width is (cellWidth*2 - 12) chars; give it 5 cols so
  // it doesn't collapse to a squished/blank smear on narrower terminals.
  // Map slides left (INTEL FEED was halved to 1.5 cols) but keeps its width of
  // 5 cols — contrib.map's canvas collapses below that on a 200-wide terminal.
  const worldMap = grid.set(8, 1.5, 3, 5, contrib.map, {
    label: ' SEISMIC ACTIVITY ',
    border: { type: 'line' },
    style: {
      fg: 'green',
      border: { fg: 'magenta' },
      bg: 'black',
      shapeColor: 'green'
    }
  });

  // Seismic data table — widened to 2.5 cols (cols 6.5 -> 9) using the space
  // freed by halving INTEL FEED. It no longer overlaps the FL WARNING SIREN
  // (cols 9 -> 12), so the full table is actually visible now.
  const sidePanel = grid.set(8, 6.5, 3, 2.5, blessed.box, {
    label: ' SEISMIC DATA ',
    border: { type: 'line' },
    tags: true,
    style: {
      fg: 'white',
      border: { fg: 'magenta' },
      bg: 'black'
    }
  });

  const headerBox = blessed.box({
    parent: sidePanel,
    top: 0,
    left: 1,
    right: 1,
    height: 1,
    tags: true,
    style: {
      fg: 'white',
      bg: 'black'
    },
    content: '{magenta-fg}GLOBAL SEISMIC{/}'
  });

  const dossierBox = blessed.box({
    parent: sidePanel,
    top: 2,
    left: 1,
    right: 1,
    bottom: 2,
    tags: true,
    style: {
      fg: 'white',
      bg: 'black'
    },
    content: ''
  });

  const tickerBox = blessed.box({
    parent: sidePanel,
    bottom: 0,
    left: 1,
    right: 1,
    height: 1,
    tags: true,
    style: {
      fg: 'cyan',
      bg: 'black'
    },
    content: 'LOADING USGS SEISMIC FEED...'
  });

  const USGS_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson';
  const REFRESH_MS = 10 * 60 * 1000;

  let quakes = [];
  let tickerText = 'LOADING USGS SEISMIC FEED...';
  let tickerOffset = 0;
  let pulseTick = 0;

  function magColor(mag) {
    if (mag >= 6.0) return 'red';
    if (mag >= 5.0) return 'yellow';
    if (mag >= 4.0) return 'cyan';
    return 'green';
  }

  function magBadge(mag) {
    return 'M' + mag.toFixed(1);
  }

  function rankColor(index) {
    if (index === 0) return 'yellow';
    if (index === 1) return 'white';
    if (index === 2) return 'cyan';
    return 'green';
  }

  function alertChar(mag) {
    if (mag >= 6.0) return '!';
    if (mag >= 5.0) return '*';
    if (mag >= 4.0) return '+';
    return '.';
  }

  function depthStr(depth) {
    if (isNaN(depth)) return '--';
    return Math.round(depth) + 'km';
  }

  // Truncate-then-pad helpers so colored table columns stay aligned (blessed
  // tag markup adds no visible width, so we size the raw text first).
  function padR(s, n) {
    s = String(s);
    return s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length);
  }

  function padL(s, n) {
    s = String(s);
    return s.length >= n ? s.slice(0, n) : ' '.repeat(n - s.length) + s;
  }

  function shortPlace(place, maxLen) {
    place = String(place || 'Unknown').trim();
    if (place.length <= maxLen) return place;
    return place.substring(0, maxLen - 2) + '..';
  }

  function ageFromTime(timestamp) {
    const diff = Math.max(0, Date.now() - timestamp);
    const minutes = Math.floor(diff / 60000);

    if (minutes < 1) return 'NOW';
    if (minutes < 60) return minutes + 'M';
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + 'H';
    const days = Math.floor(hours / 24);
    return days + 'D';
  }

  function buildTicker(quakeList) {
    if (!quakeList.length) {
      return 'NO MAJOR SEISMIC EVENTS | MONITORING USGS';
    }

    return quakeList
      .slice(0, 6)
      .map((q) => magBadge(q.mag) + ' ' + shortPlace(q.place, 14).toUpperCase())
      .join(' | ');
  }

  function fetchQuakes() {
    const req = https.get(USGS_URL, {
      headers: { 'User-Agent': 'Weather Tactical Dashboard' }
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        tickerText = 'SEISMIC FEED HTTP ' + res.statusCode;
        if (logBox) logBox.log('SEISMIC ERROR: HTTP ' + res.statusCode);
        return;
      }
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          const features = Array.isArray(parsed.features) ? parsed.features : [];

          quakes = features
            .filter(f => f.properties && f.geometry && Array.isArray(f.geometry.coordinates))
            .map(f => ({
              mag: parseFloat(f.properties.mag) || 0,
              place: String(f.properties.place || 'Unknown').trim(),
              time: f.properties.time || 0,
              depth: parseFloat(f.geometry.coordinates[2]),
              tsunami: f.properties.tsunami === 1,
              lon: parseFloat(f.geometry.coordinates[0]),
              lat: parseFloat(f.geometry.coordinates[1])
            }))
            .filter(q => !isNaN(q.lon) && !isNaN(q.lat))
            .sort((a, b) => {
              if (b.mag !== a.mag) return b.mag - a.mag;
              return b.time - a.time;
            });

          tickerText = buildTicker(quakes);
          tickerOffset = 0;

          // publish the headline to the signal core (consumed by the Lee anchor)
          if (quakes.length) {
            const top = quakes[0];
            store.setSignal('seismic', {
              mag: top.mag,
              place: top.place,
              count: quakes.length,
              tsunami: quakes.some(q => q.tsunami)
            });
          }

          if (logBox) {
            logBox.log('SEISMIC: ' + quakes.length + ' GLOBAL EVENTS INDEXED FROM USGS.');
          }

        } catch (err) {
          tickerText = 'SEISMIC DATA PARSE FAILURE';
          if (logBox) logBox.log('SEISMIC ERROR: FAILED TO PARSE USGS DATA.');
        }
      });
    });

    req.on('error', (err) => {
      tickerText = 'SEISMIC NETWORK ERROR';
      if (logBox) logBox.log('SEISMIC ERROR: ' + err.message);
    });
    // Pass an error so a hung socket emits 'error' (surfacing the stale state)
    // instead of silently dropping the callback. Next interval still retries.
    req.setTimeout(8000, () => req.destroy(new Error('request timeout')));
  }

  function renderMap() {
    // innerMap is only created once the widget fires its "attach" event.
    // If the render loop fires before that, clearMarkers()/addMarker() throw,
    // so bail until the map is ready and never let a frame escape as an error.
    if (!worldMap.innerMap) return;

    try {
      worldMap.clearMarkers();

      quakes.forEach((q) => {
        worldMap.addMarker({
          lon: q.lon,
          lat: q.lat,
          color: magColor(q.mag),
          char: alertChar(q.mag)
        });
      });
    } catch (err) {
      // Map not sized/attached yet — skip this frame rather than crash the loop.
    }
  }

  function renderDossier() {
    if (!quakes.length) {
      headerBox.setContent('{magenta-fg}GLOBAL SEISMIC{/}');
      dossierBox.setContent(
        '{gray-fg}AWAITING USGS FEED...{/}\n' +
        '{gray-fg}NO LIVE DATA{/}'
      );
      return;
    }

    const strongest = quakes[0];
    const strongestColor = magColor(strongest.mag);
    const blinkOn = pulseTick % 8 < 4;

    // Fit as many event rows as the (now taller-feeling, wider) panel allows:
    // one header row plus one row per quake.
    const rows = Math.max(3, dossierBox.height || 8);
    const top = quakes.slice(0, rows - 1);

    // Keep the strongest magnitude ALWAYS visible (the old blink swapped it for
    // "LIVE" every 4 frames, hiding the headline number half the time) and pulse a
    // separate liveness dot instead — same ● vocabulary as the other data panels.
    const dot = blinkOn ? '{' + strongestColor + '-fg}●{/}' : '{gray-fg}●{/}';
    headerBox.setContent(
      '{white-fg}TOP ' + top.length + '{/} {gray-fg}|{/} {' +
      strongestColor + '-fg}' + magBadge(strongest.mag) + '{/} ' + dot
    );

    // Column layout (raw widths): flag(1) ' ' rank(1) ' ' mag(5) depth(5) ' '
    // region(16) age(4)  -> ~35 chars, fits the 2.5-col panel.
    let out =
      '{gray-fg} ' +
      ' ' + padR('#', 1) + ' ' +
      padR('MAG', 5) + padL('DEP', 5) + ' ' +
      padR('REGION', 16) + padL('AGE', 4) + '{/}\n';

    top.forEach((q, i) => {
      const mColor = magColor(q.mag);
      const rColor = rankColor(i);
      const region = shortPlace(q.place, 16).toUpperCase();
      const age = ageFromTime(q.time);
      const flag = q.tsunami ? '{cyan-fg}≈{/}' : ' ';

      out +=
        flag + ' ' +
        '{' + rColor + '-fg}' + (i + 1) + '{/} ' +
        '{' + mColor + '-fg}' + padR(magBadge(q.mag), 5) + '{/}' +
        '{gray-fg}' + padL(depthStr(q.depth), 5) + '{/} ' +
        '{white-fg}' + padR(region, 16) + '{/}' +
        '{gray-fg}' + padL(age, 4) + '{/}\n';
    });

    dossierBox.setContent(out);
  }

  function renderTicker() {
    if (!tickerText || !tickerText.length) {
      tickerBox.setContent('NO SEISMIC DATA');
      return;
    }

    const width = Math.max(10, (tickerBox.width || 30) - 2);
    const longText = tickerText + '   ' + tickerText + '   ';
    tickerBox.setContent(longText.slice(tickerOffset, tickerOffset + width));

    tickerOffset += 1;
    if (tickerOffset >= tickerText.length) {
      tickerOffset = 0;
    }
  }

  function renderAll() {
    pulseTick += 1;
    renderMap();
    renderDossier();
    renderTicker();
    screen.render();
  }

  // The map's drawing canvas and its lon/lat projection are built once, in the
  // widget's one-time "attach" handler, using the box size at that instant. On
  // a terminal resize blessed updates the box dimensions but never rebuilds the
  // canvas/projection, so the map ends up squished/misaligned. Re-emitting
  // "attach" re-runs both handlers (canvas first, then innerMap) against the new
  // size; it's a no-op for our markers since we rebuild those every frame.
  let resizeTimer = null;
  screen.on('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      try {
        worldMap.emit('attach');
      } catch (err) {
        // Box too small to project at this size — renderMap() will skip frames
        // until it's resized larger again.
      }
      renderAll();
    }, 120);
  });

  fetchQuakes();
  setInterval(fetchQuakes, REFRESH_MS);
  setInterval(renderAll, 150);

  return worldMap;
}

module.exports = { createSeismic };