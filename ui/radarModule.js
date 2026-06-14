// =========================================================
// AIRSPACE RADAR MODULE (radarModule.js) - PUBLIC BYPASS
// =========================================================
const blessed = require('blessed');
const https = require('https');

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
    top: 2, left: 1, width: '32%', height: '78%',
    tags: true, border: { type: 'line' },
    style: { fg: 'white', border: { fg: 'cyan' }, bg: 'black' },
    label: ' ROSTER '
  });

  const detailBox = blessed.box({
    parent: airspaceBox,
    top: 2, left: '34%', width: '64%', height: '78%',
    tags: true, border: { type: 'line' },
    style: { fg: 'white', border: { fg: 'magenta' }, bg: 'black' },
    label: ' ACTIVE ANALYSIS '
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

  function fetchAirspace() {
    if (logBox) logBox.log('RADAR: SWEEPING PUBLIC AIRSPACE...');
    const url = `https://opensky-network.org/api/states/all?lamin=${FL_MIN_LAT}&lomin=${FL_MIN_LON}&lamax=${FL_MAX_LAT}&lomax=${FL_MAX_LON}`;

    https.get(url, { headers: { 'User-Agent': 'Node-Radar-App' } }, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          activeFlights = (parsed.states || []).map(buildFlightRecord).sort((a, b) => b.altitudeNum - a.altitudeNum);
          if (logBox) logBox.log(`RADAR: ${activeFlights.length} TRACKS FOUND (PUBLIC)`);
        } catch (e) {
          if (logBox) logBox.log('RADAR ERROR: RATE LIMIT OR PARSE FAILURE');
        }
      });
    }).on('error', (err) => {
        if (logBox) logBox.log('RADAR: NETWORK ERROR');
    });
  }

  function renderHeader() {
    if (++slowBlinkTick >= 8) { scanPulse = !scanPulse; slowBlinkTick = 0; }
    if (++slowSpinTick >= 10) { sweepFrame = (sweepFrame + 1) % 4; slowSpinTick = 0; }
    const scanTag = scanPulse ? '{red-bg}{black-fg} SCANNING {/}' : '{grey-bg}{black-fg} SCANNING {/}';
    headerBox.setContent(`${scanTag} {cyan-fg}[${['-', '\\', '|', '/'][sweepFrame]}]{/} {yellow-fg}FLIGHTS{/}: {white-fg}${activeFlights.length}{/}   {magenta-fg}TRACK{/}: {white-fg}${activeFlights.length ? currentFlightIndex + 1 : 0}/${activeFlights.length}{/}`);
  }

  function renderRoster() {
    if (!activeFlights.length) { rosterBox.setContent('{grey-fg}NO TRAFFIC{/}'); return; }
    if (holdTick === 1 && activeFlights.length > 8) rosterScrollOffset = (rosterScrollOffset + 1) % activeFlights.length;
    rosterBox.setContent(Array.from({ length: 8 }, (_, i) => {
      const idx = (rosterScrollOffset + i) % activeFlights.length;
      return `${idx === currentFlightIndex ? '{red-bg}{black-fg} > {/}' : '{cyan-fg} > {/}'} {white-fg}${padRight(activeFlights[idx].rosterText, 12)}{/}`;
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

  function updateAnimationState() {
    if (!activeFlights.length) return;
    if (phase === 'reveal') { if (++revealTick >= (detailFields.length + 1) * 3) { phase = 'hold'; revealTick = 0; holdTick = 0; } }
    else if (phase === 'hold') { if (++holdTick >= 175) { phase = 'transition'; holdTick = 0; } }
    else if (phase === 'transition') { if (++transitionTick >= 18) { currentFlightIndex = (currentFlightIndex + 1) % activeFlights.length; transitionTick = 0; phase = 'reveal'; } }
  }

  fetchAirspace();
  setInterval(fetchAirspace, 30000); // 30 seconds for public tier
  setInterval(() => { try { updateAnimationState(); renderHeader(); renderRoster(); renderDetailCard(); screen.render(); } catch (_) {} }, 40);
  return airspaceBox;
}

module.exports = { createRadar };