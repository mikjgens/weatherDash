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

  const rosterBox = blessed.box({
    parent: airspaceBox,
    top: 2, left: 1, width: '32%', height: '85%',
    tags: true, border: { type: 'line' },
    style: { fg: 'white', border: { fg: 'cyan' }, bg: 'black' },
    label: ' ROSTER '
  });

  const detailBox = blessed.box({
    parent: airspaceBox,
    top: 2, left: '34%', width: '64%', height: '85%',
    tags: true, border: { type: 'line' },
    style: { fg: 'white', border: { fg: 'magenta' }, bg: 'black' },
    label: ' ACTIVE ANALYSIS '
  });

  // Fleet stats strip — fills the dead space below the sub-boxes
  const fleetStatsBox = blessed.box({
    parent: airspaceBox,
    bottom: 1, left: 1, width: '97%', height: 3,
    tags: true, border: { type: 'line' },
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

    req.setTimeout(RADAR_TIMEOUT_MS, () => req.destroy());
  }

  function renderHeader() {
    if (++slowBlinkTick >= 8) { scanPulse = !scanPulse; slowBlinkTick = 0; }
    if (++slowSpinTick >= 10) { sweepFrame = (sweepFrame + 1) % 4; slowSpinTick = 0; }
    const scanTag = scanPulse ? '{red-bg}{black-fg} SCANNING {/}' : '{grey-bg}{black-fg} SCANNING {/}';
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

  function renderDetailCard() {
    if (!activeFlights.length) { detailBox.setContent('{red-bg}{black-fg} ANALYZER IDLE {/}\n\n' + detailFields.map(f => `{cyan-fg}${padRight(f.label, 6)}{/}: {grey-fg}NO LOCK{/}`).join('\n')); return; }
    const current = activeFlights[currentFlightIndex];
    let lines = [`{red-bg}{black-fg} ${phase === 'transition' ? 'REINDEXING' : 'ACTIVE ANALYSIS'} {/}\n`];
    detailFields.forEach((field, idx) => {
      const val = current[field.key];
      if (phase === 'reveal' && idx >= Math.floor(revealTick / 3)) lines.push(`{cyan-fg}${padRight(field.label, 6)}{/}: {grey-fg}${scrambleText(8)}{/}`);
      else if (phase === 'transition' && transitionTick % 2 === 0) lines.push(`{cyan-fg}${padRight(field.label, 6)}{/}: {grey-fg}${scrambleText(8)}{/}`);
      else lines.push(`{cyan-fg}${padRight(field.label, 6)}{/}: {${val.color}-fg}${val.text}{/}`);
    });
    detailBox.setContent(lines.join('\n'));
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
    const countryStr = countries.slice(0, 4).join(' / ');

    fleetStatsBox.setContent(
      `{cyan-fg}AVG ALT{/} {yellow-fg}${avgAlt.toLocaleString()}ft{/}  ` +
      `{cyan-fg}MAX{/} {yellow-fg}${maxAlt.toLocaleString()}ft{/}  ` +
      `{cyan-fg}AVG SPD{/} {yellow-fg}${avgSpd}mph{/}  ` +
      `{cyan-fg}MAX{/} {yellow-fg}${maxSpd}mph{/}  ` +
      `{green-fg}↑${climbCount}{/} {red-fg}↓${descCount}{/} {gray-fg}GND:${groundCount}{/}` +
      `  {magenta-fg}ORIGIN: ${countryStr || 'N/A'}{/}`
    );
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