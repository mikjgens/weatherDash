// =========================================================
// AIRSPACE RADAR MODULE (radarModule.js) - PUBLIC BYPASS
// =========================================================
const blessed = require('blessed');
const https = require('https');
const store = require('../core/store');

function createRadar(grid, screen, logBox) {
  const airspaceBox = grid.set(5, 8, 3, 4, blessed.box, {
    label: ' CENTRAL FL AIRSPACE (PUBLIC) ',
    border: { type: 'line' },
    tags: true,
    style: { fg: 'cyan', border: { fg: 'cyan' }, bg: 'black' }
  });

  const headerBox = blessed.box({
    parent: airspaceBox,
    top: 0, left: 1, width: '95%', height: 1,
    tags: true, style: { fg: 'white', bg: 'black' }
  });

  // Roster + analysis sit side-by-side ABOVE the fleet-stats strip. They are
  // bottom-anchored to `bottom: 4` so they always stop just above the 3-row
  // fleet box (anchored to `bottom: 0`) with a 1-row gap — no matter the panel
  // height. (Was `height: '85%'`, which ran them UNDERNEATH the bottom strip and
  // split the last roster/detail rows out below it.)
  const rosterBox = blessed.box({
    parent: airspaceBox,
    top: 2, left: 1, width: '32%', bottom: 4,
    tags: true, wrap: false, border: { type: 'line' },
    style: { fg: 'white', border: { fg: 'cyan' }, bg: 'black' },
    label: ' ROSTER '
  });

  const detailBox = blessed.box({
    parent: airspaceBox,
    top: 2, left: '34%', width: '64%', bottom: 4,
    tags: true, wrap: false, border: { type: 'line' },
    style: { fg: 'white', border: { fg: 'magenta' }, bg: 'black' },
    label: ' ACTIVE ANALYSIS '
  });

  // Fleet stats strip — full width, anchored to the very bottom of the panel.
  const fleetStatsBox = blessed.box({
    parent: airspaceBox,
    bottom: 0, left: 1, width: '97%', height: 3,
    tags: true, wrap: false, border: { type: 'line' },
    style: { fg: 'white', border: { fg: 'green' }, bg: 'black' },
    label: ' FLEET STATS '
  });

  const FL_MIN_LAT = 27.0;
  const FL_MAX_LAT = 29.9;
  const FL_MIN_LON = -83.5;
  const FL_MAX_LON = -80.0;

  let activeFlights = [];
  let currentFlightIndex = 0;
  let rosterScrollOffset = 0;
  let scanPulse = false;
  let sweepFrame = 0;
  let slowBlinkTick = 0;
  let slowSpinTick = 0;
  let phase = 'reveal';
  let revealTick = 0;
  let holdTick = 0;
  let transitionTick = 0;

  const detailFields = [
    { key: 'callsign', label: 'CALL' }, { key: 'country', label: 'ORIGIN' },
    { key: 'icao24', label: 'ICAO24' }, { key: 'position', label: 'POS' },
    { key: 'altitude', label: 'ALT' }, { key: 'geoAltitude', label: 'GEO' },
    { key: 'speed', label: 'SPD' }, { key: 'heading', label: 'HDG' },
    { key: 'vertical', label: 'VRT' }, { key: 'status', label: 'STATE' },
    { key: 'squawk', label: 'SQL' }, { key: 'contact', label: 'LINK' },
    { key: 'category', label: 'TYPE' }
  ];

  function padRight(str, width) {
    str = String(str || '');
    return str.length >= width ? str.slice(0, width) : str + ' '.repeat(width - str.length);
  }

  function scrambleText(length) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789▓▒█<>/=+*';
    let out = '';
    for (let i = 0; i < length; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function verticalState(verticalRate, onGround) {
    if (onGround) return { text: 'GROUND', color: 'red' };
    if (verticalRate === null || verticalRate === undefined) return { text: 'LEVEL', color: 'green' };
    const fpm = Math.round(verticalRate * 196.85);
    if (fpm > 300) return { text: `CLIMB +${fpm}`, color: 'yellow' };
    if (fpm < -300) return { text: `DESC ${fpm}`, color: 'red' };
    return { text: `LEVEL ${fpm}`, color: 'green' };
  }

  function statusState(onGround, velocity) {
    if (onGround) return { text: 'ON GROUND', color: 'red' };
    if (velocity > 450) return { text: 'FAST CRUISE', color: 'green' };
    return { text: 'TRANSIT', color: 'yellow' };
  }

  function buildFlightRecord(flight) {
    const callsign = flight[1] ? flight[1].trim() : 'UNKNOWN';
    const altitudeNum = Math.round((flight[7] || 0) * 3.28084);
    const velocityNum = Math.round((flight[9] || 0) * 2.23694);
    return {
      altitudeNum, rosterText: callsign,
      lat: flight[6], lon: flight[5],
      callsign: { text: callsign, color: 'white' },
      country: { text: (flight[2] || 'UNKNOWN').toUpperCase(), color: 'white' },
      icao24: { text: (flight[0] || 'UNKNOWN').toUpperCase(), color: 'white' },
      position: { text: `${(flight[6] || 0).toFixed(2)} / ${(flight[5] || 0).toFixed(2)}`, color: 'yellow' },
      altitude: { text: `${altitudeNum}FT`, color: 'yellow' },
      geoAltitude: { text: `${Math.round((flight[13] || 0) * 3.28084)}FT`, color: 'yellow' },
      speed: { text: `${velocityNum}MPH`, color: 'yellow' },
      heading: { text: `${Math.round(flight[10] || 0)}°`, color: 'yellow' },
      vertical: verticalState(flight[11], !!flight[8]),
      status: statusState(!!flight[8], velocityNum),
      squawk: { text: flight[14] || 'NONE', color: 'grey' },
      contact: { text: 'PUBLIC-DATA', color: 'cyan' },
      category: { text: 'AIRCRAFT', color: 'magenta' }
    };
  }

  // OpenSky's anonymous API has a small daily credit budget, so we DON'T poll on
  // a fixed fast timer — the old 30s interval (~2880 calls/day) blew the ~400/day
  // anonymous budget within hours and then silently rate-limited. Instead each
  // sweep schedules the next one, backing off exponentially on 429/error and
  // snapping back to RADAR_BASE_MS on success. (Wiring OpenSky credentials would
  // raise the budget and allow a faster base rate.)
  const RADAR_BASE_MS = 60 * 1000;
  const RADAR_MAX_MS = 5 * 60 * 1000;
  const RADAR_TIMEOUT_MS = 8 * 1000;
  let scanDelayMs = RADAR_BASE_MS;

  function scheduleNextScan(success) {
    scanDelayMs = success ? RADAR_BASE_MS : Math.min(scanDelayMs * 2, RADAR_MAX_MS);
    setTimeout(fetchAirspace, scanDelayMs);
  }

  function fetchAirspace() {
    if (logBox) logBox.log('RADAR: SWEEPING PUBLIC AIRSPACE...');
    const url = `https://opensky-network.org/api/states/all?lamin=${FL_MIN_LAT}&lomin=${FL_MIN_LON}&lamax=${FL_MAX_LAT}&lomax=${FL_MAX_LON}`;

    let settled = false;
    const finish = (success) => {
      if (settled) return;
      settled = true;
      scheduleNextScan(success);
    };

    const req = https.get(url, { headers: { 'User-Agent': 'Node-Radar-App' } }, (res) => {
      if (res.statusCode === 429 || res.statusCode === 503) {
        res.resume(); // drain the body so the socket is freed
        if (logBox) logBox.log(`RADAR: RATE LIMITED (${res.statusCode}) - BACKING OFF`);
        finish(false);
        return;
      }
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          activeFlights = (parsed.states || []).map(buildFlightRecord).sort((a, b) => b.altitudeNum - a.altitudeNum);
          if (logBox) logBox.log(`RADAR: ${activeFlights.length} TRACKS FOUND (PUBLIC)`);

          // publish the headline to the signal core (consumed by the Lee anchor)
          const lead = activeFlights[0];
          store.setSignal('radar', {
            count: activeFlights.length,
            top: lead ? {
              callsign: lead.callsign && lead.callsign.text ? lead.callsign.text : 'UNKNOWN',
              country: lead.country && lead.country.text ? lead.country.text : 'UNKNOWN',
              altitude: lead.altitudeNum
            } : null,
            // live positions for the Florida map overlay (planes over the state)
            flights: activeFlights
              .filter(f => typeof f.lat === 'number' && typeof f.lon === 'number')
              .slice(0, 14)
              .map(f => ({ lat: f.lat, lon: f.lon, callsign: f.rosterText }))
          });
          finish(true);
        } catch (e) {
          if (logBox) logBox.log('RADAR ERROR: RATE LIMIT OR PARSE FAILURE');
          finish(false);
        }
      });
    });

    req.on('error', () => {
      if (logBox) logBox.log('RADAR: NETWORK ERROR');
      finish(false);
    });

    // Settle explicitly on timeout. Radar SELF-SCHEDULES (each sweep queues the
    // next via finish()), so a hung socket that never emits 'error' would stop
    // finish() from ever running and freeze the panel for the rest of uptime.
    // Passing an error makes Node emit 'error' → req.on('error') → finish(false)
    // (idempotent via `settled`), guaranteeing the next sweep is always scheduled.
    req.setTimeout(RADAR_TIMEOUT_MS, () => req.destroy(new Error('radar timeout')));
  }

  function renderHeader() {
    if (++slowBlinkTick >= 8) { scanPulse = !scanPulse; slowBlinkTick = 0; }
    if (++slowSpinTick >= 10) { sweepFrame = (sweepFrame + 1) % 4; slowSpinTick = 0; }
    // When fetchAirspace has hit a 429/error, scanDelayMs is backed off above the
    // base rate — we're NOT actually sweeping, so don't keep pulsing SCANNING (it
    // read as busy while the link was dead). Surface the retry state instead.
    const linkLost = scanDelayMs > RADAR_BASE_MS;
    const scanTag = linkLost
      ? '{yellow-bg}{black-fg} LINK RETRY {/}'
      : (scanPulse ? '{red-bg}{black-fg} SCANNING {/}' : '{grey-bg}{black-fg} SCANNING {/}');
    headerBox.setContent(`${scanTag} {cyan-fg}[${['-', '\\', '|', '/'][sweepFrame]}]{/} {yellow-fg}FLIGHTS{/}: {white-fg}${activeFlights.length}{/}   {magenta-fg}TRACK{/}: {white-fg}${activeFlights.length ? currentFlightIndex + 1 : 0}/${activeFlights.length}{/}`);
  }

  function renderRoster() {
    if (!activeFlights.length) { rosterBox.setContent('{grey-fg}NO TRAFFIC{/}'); return; }
    const visRows = Math.max(6, (rosterBox.height || 12) - 2);
    if (holdTick === 1 && activeFlights.length > visRows) rosterScrollOffset = (rosterScrollOffset + 1) % activeFlights.length;
    rosterBox.setContent(Array.from({ length: visRows }, (_, i) => {
      const idx = (rosterScrollOffset + i) % activeFlights.length;
      const f = activeFlights[idx];
      const altK = f.altitudeNum >= 1000 ? Math.round(f.altitudeNum / 1000) + 'k' : String(f.altitudeNum);
      const active = idx === currentFlightIndex;
      return `${active ? '{red-bg}{black-fg}>{/}' : '{cyan-fg}>{/}'} {white-fg}${padRight(f.rosterText, 9)}{/}{gray-fg}${altK.padStart(4)}{/}`;
    }).join('\n'));
  }

  function visLen(s) { return s.replace(/\{[^{}]*\}/g, '').length; }
  // Tag-aware pad to a fixed VISIBLE width (ignores {color-fg}…{/} markup).
  function padVis(s, w) {
    return s + ' '.repeat(Math.max(0, w - visLen(s)));
  }
  // Tag-aware truncate to a max VISIBLE width, keeping markup intact.
  function clipVis(s, w) {
    if (visLen(s) <= w) return s;
    let out = '', vis = 0, i = 0;
    while (i < s.length && vis < w) {
      if (s[i] === '{') { const e = s.indexOf('}', i); out += s.slice(i, e + 1); i = e + 1; }
      else { out += s[i]; vis++; i++; }
    }
    return out + '{/}';
  }
  // Lay cells out two per row so all 13 fields fit the box. The column width is
  // derived from the box's REAL inner width (was a fixed 27, which overflowed once
  // the panel ran narrow at 213 cols — "ORIGIN: UNITED STATES" ran past the edge).
  // Each cell is clipped to the half-width so the pair can never exceed the box.
  function pairUp(cells) {
    const inner = (detailBox.width || 56) - 2;
    const half = Math.max(12, Math.floor(inner / 2));
    const rows = [];
    for (let i = 0; i < cells.length; i += 2) {
      const left = padVis(clipVis(cells[i], half - 1), half);
      const right = cells[i + 1] ? clipVis(cells[i + 1], inner - half) : '';
      rows.push(left + right);
    }
    return rows.join('\n');
  }

  function renderDetailCard() {
    if (!activeFlights.length) {
      const cells = detailFields.map(f => `{cyan-fg}${padRight(f.label, 6)}{/}: {grey-fg}NO LOCK{/}`);
      detailBox.setContent('{red-bg}{black-fg} ANALYZER IDLE {/}\n' + pairUp(cells));
      return;
    }
    const current = activeFlights[currentFlightIndex];
    const cells = detailFields.map((field, idx) => {
      const val = current[field.key];
      let valStr;
      if (phase === 'reveal' && idx >= Math.floor(revealTick / 3)) valStr = `{grey-fg}${scrambleText(6)}{/}`;
      else if (phase === 'transition' && transitionTick % 2 === 0)  valStr = `{grey-fg}${scrambleText(6)}{/}`;
      else valStr = `{${val.color}-fg}${val.text}{/}`;
      return `{cyan-fg}${padRight(field.label, 6)}{/}: ${valStr}`;
    });
    const head = `{red-bg}{black-fg} ${phase === 'transition' ? 'REINDEXING' : 'ACTIVE ANALYSIS'} {/}`;
    detailBox.setContent(head + '\n' + pairUp(cells));
  }

  function renderFleetStats() {
    if (!activeFlights.length) {
      fleetStatsBox.setContent('{gray-fg}AWAITING RADAR SWEEP...{/}');
      return;
    }
    const altitudes = activeFlights.map(f => f.altitudeNum).filter(a => a > 0);
    const speeds = activeFlights.map(f => parseInt((f.speed && f.speed.text) || '0', 10)).filter(s => s > 0);
    const avgAlt = altitudes.length ? Math.round(altitudes.reduce((a, b) => a + b, 0) / altitudes.length) : 0;
    const maxAlt = altitudes.length ? Math.max(...altitudes) : 0;
    const avgSpd = speeds.length ? Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length) : 0;
    const maxSpd = speeds.length ? Math.max(...speeds) : 0;
    const groundCount = activeFlights.filter(f => f.status && f.status.text === 'ON GROUND').length;
    const climbCount  = activeFlights.filter(f => f.vertical && f.vertical.text && f.vertical.text.startsWith('CLIMB')).length;
    const descCount   = activeFlights.filter(f => f.vertical && f.vertical.text && f.vertical.text.startsWith('DESC')).length;
    const countries = [...new Set(activeFlights.map(f => f.country && f.country.text).filter(Boolean))];

    // Single-row strip. Avg/max are folded into one "avg/max" pair per metric and
    // the fields are PACKED to the box's real inner width — lowest-priority field
    // (ORIG, then GND) drops first if the panel is narrow. This is what keeps it
    // from clipping at the real 213-col terminal (box inner ~64) where the fixed
    // line ran ~67 and lost ORIG off the right edge. ASCII CLB/DSC (not ↑/↓, which
    // render a cell wide on some terminals) keeps the widths deterministic.
    const fsInner = (fleetStatsBox.width || 85) - 2;
    const fsTokens = [
      { s: `{cyan-fg}ALT{/} {yellow-fg}${avgAlt.toLocaleString()}/${maxAlt.toLocaleString()}ft{/}`, w: ('ALT ' + avgAlt.toLocaleString() + '/' + maxAlt.toLocaleString() + 'ft').length },
      { s: `{cyan-fg}SPD{/} {yellow-fg}${avgSpd}/${maxSpd}mph{/}`, w: ('SPD ' + avgSpd + '/' + maxSpd + 'mph').length },
      { s: `{green-fg}CLB ${climbCount}{/}`, w: ('CLB ' + climbCount).length },
      { s: `{red-fg}DSC ${descCount}{/}`, w: ('DSC ' + descCount).length },
      { s: `{gray-fg}GND ${groundCount}{/}`, w: ('GND ' + groundCount).length },
      { s: `{magenta-fg}ORIG ${countries.length}{/}`, w: ('ORIG ' + countries.length).length }
    ];
    let fsLine = '', fsW = 0;
    for (const t of fsTokens) {
      const add = (fsW ? 2 : 0) + t.w;
      if (fsW && fsW + add > fsInner) break;   // drop the rest rather than clip
      fsLine += (fsW ? '  ' : '') + t.s; fsW += add;
    }
    fleetStatsBox.setContent(fsLine);
  }

  function updateAnimationState() {
    if (!activeFlights.length) return;
    if (phase === 'reveal') { if (++revealTick >= (detailFields.length + 1) * 3) { phase = 'hold'; revealTick = 0; holdTick = 0; } }
    else if (phase === 'hold') { if (++holdTick >= 175) { phase = 'transition'; holdTick = 0; } }
    else if (phase === 'transition') { if (++transitionTick >= 18) { currentFlightIndex = (currentFlightIndex + 1) % activeFlights.length; transitionTick = 0; phase = 'reveal'; } }
  }

  fetchAirspace(); // self-schedules subsequent sweeps with adaptive backoff
  // 50ms = 20fps, the skill's ceiling (was 40ms/25fps — over the cap for no
  // visible gain).
  setInterval(() => { try { updateAnimationState(); renderHeader(); renderRoster(); renderDetailCard(); renderFleetStats(); screen.render(); } catch (_) {} }, 50);
  return airspaceBox;
}

module.exports = { createRadar };