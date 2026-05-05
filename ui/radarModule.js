// =========================================================
// AIRSPACE RADAR MODULE (radarModule.js)
// Split-panel radar with OpenSky OAuth2 wired in
// =========================================================

const blessed = require('blessed');
const https = require('https');
const querystring = require('querystring');

const OPENSKY_CLIENT_ID = process.env.OPENSKY_CLIENT_ID;
const OPENSKY_CLIENT_SECRET = process.env.OPENSKY_CLIENT_SECRET;

let accessToken = null;
let tokenExpiresAt = 0;

function getOpenSkyToken(callback) {
  const now = Date.now();

  if (accessToken && now < tokenExpiresAt) {
    return callback(null, accessToken);
  }

  if (!OPENSKY_CLIENT_ID || !OPENSKY_CLIENT_SECRET) {
    return callback(new Error('Missing OPENSKY_CLIENT_ID or OPENSKY_CLIENT_SECRET'));
  }

  const postData = querystring.stringify({
    grant_type: 'client_credentials',
    client_id: OPENSKY_CLIENT_ID,
    client_secret: OPENSKY_CLIENT_SECRET
  });

  const options = {
    hostname: 'auth.opensky-network.org',
    path: '/auth/realms/opensky-network/protocol/openid-connect/token',
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(postData)
    }
  };

  const req = https.request(options, (res) => {
    let data = '';

    res.on('data', (chunk) => {
      data += chunk;
    });

    res.on('end', () => {
      try {
        const parsed = JSON.parse(data);

        if (!parsed.access_token) {
          return callback(new Error('No access token returned from OpenSky'));
        }

        accessToken = parsed.access_token;

        const expiresIn = parsed.expires_in || 1800;
        tokenExpiresAt = Date.now() + Math.max(0, (expiresIn - 30) * 1000);

        callback(null, accessToken);
      } catch (err) {
        callback(err);
      }
    });
  });

  req.on('error', (err) => {
    callback(err);
  });

  req.write(postData);
  req.end();
}

function createRadar(grid, screen, logBox) {
  const airspaceBox = grid.set(5, 8, 3, 4, blessed.box, {
    label: ' CENTRAL FL AIRSPACE ',
    border: { type: 'line' },
    tags: true,
    style: {
      fg: 'cyan',
      border: { fg: 'cyan' },
      bg: 'black'
    }
  });

  const headerBox = blessed.box({
    parent: airspaceBox,
    top: 0,
    left: 1,
    width: '95%',
    height: 1,
    tags: true,
    style: {
      fg: 'white',
      bg: 'black'
    },
    content: ''
  });

  const rosterBox = blessed.box({
    parent: airspaceBox,
    top: 2,
    left: 1,
    width: '32%',
    height: '78%',
    tags: true,
    border: { type: 'line' },
    style: {
      fg: 'white',
      border: { fg: 'cyan' },
      bg: 'black'
    },
    label: ' ROSTER ',
    content: ''
  });

  const detailBox = blessed.box({
    parent: airspaceBox,
    top: 2,
    left: '34%',
    width: '64%',
    height: '78%',
    tags: true,
    border: { type: 'line' },
    style: {
      fg: 'white',
      border: { fg: 'magenta' },
      bg: 'black'
    },
    label: ' ACTIVE ANALYSIS ',
    content: ''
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

  const HOLD_DURATION = 175;
  const TRANSITION_DURATION = 18;
  const FIELD_REVEAL_STEP = 3;

  const BLINK_SLOWDOWN = 8;
  const SPIN_SLOWDOWN = 10;

  const detailFields = [
    { key: 'callsign', label: 'CALL' },
    { key: 'country', label: 'ORIGIN' },
    { key: 'icao24', label: 'ICAO24' },
    { key: 'position', label: 'POS' },
    { key: 'altitude', label: 'ALT' },
    { key: 'geoAltitude', label: 'GEO' },
    { key: 'speed', label: 'SPD' },
    { key: 'heading', label: 'HDG' },
    { key: 'vertical', label: 'VRT' },
    { key: 'status', label: 'STATE' },
    { key: 'squawk', label: 'SQL' },
    { key: 'contact', label: 'LINK' },
    { key: 'category', label: 'TYPE' }
  ];

  function padRight(str, width) {
    str = String(str || '');
    if (str.length >= width) return str.slice(0, width);
    return str + ' '.repeat(width - str.length);
  }

  function scrambleText(length) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789▓▒█<>/=+*';
    let out = '';
    for (let i = 0; i < length; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function categoryName(cat) {
    const map = {
      0: 'NO DATA',
      1: 'LIGHT',
      2: 'SMALL',
      3: 'LARGE',
      4: 'VORTEX',
      5: 'HEAVY',
      6: 'HIGH PERF',
      7: 'ROTOR',
      8: 'GLIDER',
      9: 'L-AIR',
      10: 'PARA',
      11: 'ULTRA',
      12: 'UAV',
      13: 'SPACE',
      14: 'SURFACE',
      15: 'EMERG'
    };
    return map[cat] || 'UNKNOWN';
  }

  function contactAge(lastContact) {
    if (!lastContact) return { text: 'NO LINK', color: 'red' };

    const age = Math.max(0, Math.round(Date.now() / 1000 - lastContact));

    if (age <= 5) return { text: `LIVE ${age}S`, color: 'green' };
    if (age <= 15) return { text: `${age}S OLD`, color: 'yellow' };
    return { text: `${age}S OLD`, color: 'red' };
  }

  function verticalState(verticalRate, onGround) {
    if (onGround) return { text: 'GROUND', color: 'red' };

    if (verticalRate === null || verticalRate === undefined) {
      return { text: 'LEVEL', color: 'green' };
    }

    const fpm = Math.round(verticalRate * 196.85);

    if (fpm > 300) return { text: `CLIMB +${fpm}`, color: 'yellow' };
    if (fpm < -300) return { text: `DESC ${fpm}`, color: 'red' };
    return { text: `LEVEL ${fpm}`, color: 'green' };
  }

  function statusState(onGround, velocity) {
    if (onGround) return { text: 'ON GROUND', color: 'red' };
    if (velocity > 450) return { text: 'FAST CRUISE', color: 'green' };
    if (velocity > 180) return { text: 'TRANSIT', color: 'yellow' };
    return { text: 'LOW SPEED', color: 'yellow' };
  }

  function buildFlightRecord(flight) {
    const callsign = flight[1] ? flight[1].trim() : 'UNKNOWN';
    const country = flight[2] || 'UNKNOWN';
    const icao24 = flight[0] || 'UNKNOWN';
    const lastContact = flight[4] || null;
    const lon = flight[5] !== null && flight[5] !== undefined ? Number(flight[5]).toFixed(2) : 'N/A';
    const lat = flight[6] !== null && flight[6] !== undefined ? Number(flight[6]).toFixed(2) : 'N/A';
    const altitudeNum = flight[7] !== null && flight[7] !== undefined ? Math.round(flight[7] * 3.28084) : 0;
    const onGround = !!flight[8];
    const velocityNum = flight[9] !== null && flight[9] !== undefined ? Math.round(flight[9] * 2.23694) : 0;
    const headingNum = flight[10] !== null && flight[10] !== undefined ? Math.round(flight[10]) : 0;
    const verticalRate = flight[11] !== null && flight[11] !== undefined ? flight[11] : null;
    const geoAltitudeNum = flight[13] !== null && flight[13] !== undefined ? Math.round(flight[13] * 3.28084) : 0;
    const squawk = flight[14] || 'NONE';
    const category = flight[17] !== null && flight[17] !== undefined ? flight[17] : 0;

    return {
      altitudeNum,
      rosterText: callsign,
      callsign: { text: callsign, color: 'white' },
      country: { text: country.toUpperCase(), color: 'white' },
      icao24: { text: icao24.toUpperCase(), color: 'white' },
      position: { text: `${lat} / ${lon}`, color: 'yellow' },
      altitude: { text: `${altitudeNum}FT`, color: 'yellow' },
      geoAltitude: { text: `${geoAltitudeNum}FT`, color: 'yellow' },
      speed: { text: `${velocityNum}MPH`, color: 'yellow' },
      heading: { text: `${headingNum}°`, color: 'yellow' },
      vertical: verticalState(verticalRate, onGround),
      status: statusState(onGround, velocityNum),
      squawk: { text: squawk, color: squawk === 'NONE' ? 'grey' : 'white' },
      contact: contactAge(lastContact),
      category: { text: categoryName(category), color: 'magenta' }
    };
  }

  function fetchAirspace() {
    if (logBox) logBox.log('RADAR: SWEEPING CENTRAL FL AIRSPACE...');

    const url = `https://opensky-network.org/api/states/all?lamin=${FL_MIN_LAT}&lomin=${FL_MIN_LON}&lamax=${FL_MAX_LAT}&lomax=${FL_MAX_LON}&extended=1`;

    getOpenSkyToken((tokenErr, token) => {
      if (tokenErr) {
        if (logBox) logBox.log(`RADAR AUTH ERROR: ${tokenErr.message}`);
        return;
      }

      const options = {
        headers: {
          'User-Agent': 'Node-Radar-App',
          'Authorization': `Bearer ${token}`
        }
      };

      https.get(url, options, (res) => {
        let data = '';

        res.on('data', (chunk) => {
          data += chunk;
        });

        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            activeFlights = [];

            if (parsed.states && parsed.states.length > 0) {
              parsed.states.forEach((flight) => {
                const altitude = flight[7] !== null && flight[7] !== undefined
                  ? Math.round(flight[7] * 3.28084)
                  : 0;

                const onGround = !!flight[8];

                if (altitude > 0 || onGround) {
                  activeFlights.push(buildFlightRecord(flight));
                }
              });
            }

            activeFlights.sort((a, b) => b.altitudeNum - a.altitudeNum);

            if (currentFlightIndex >= activeFlights.length) {
              currentFlightIndex = 0;
            }

            if (rosterScrollOffset >= activeFlights.length) {
              rosterScrollOffset = 0;
            }

            if (logBox) {
              logBox.log(`RADAR: ${activeFlights.length} AIRCRAFT TRACKS INDEXED`);
            }
          } catch (e) {
            if (logBox) logBox.log('RADAR ERROR: FAILED TO PARSE OPENSKY DATA');
          }
        });
      }).on('error', () => {
        if (logBox) logBox.log('RADAR ERROR: NETWORK FAILURE');
      });
    });
  }

  function renderHeader() {
    slowBlinkTick++;
    slowSpinTick++;

    if (slowBlinkTick >= BLINK_SLOWDOWN) {
      scanPulse = !scanPulse;
      slowBlinkTick = 0;
    }

    if (slowSpinTick >= SPIN_SLOWDOWN) {
      sweepFrame = (sweepFrame + 1) % 4;
      slowSpinTick = 0;
    }

    const sweepChars = ['-', '\\', '|', '/'];
    const scanTag = scanPulse
      ? '{red-bg}{black-fg} SCANNING {/}'
      : '{grey-bg}{black-fg} SCANNING {/}';

    const currentLabel = activeFlights.length
      ? `${currentFlightIndex + 1}/${activeFlights.length}`
      : '0/0';

    headerBox.setContent(
      `${scanTag} {cyan-fg}[${sweepChars[sweepFrame]}]{/} {yellow-fg}FLIGHTS IN RANGE{/}: {white-fg}${activeFlights.length}{/}   {magenta-fg}TRACK{/}: {white-fg}${currentLabel}{/}`
    );
  }

  function renderRoster() {
    if (!activeFlights.length) {
      rosterBox.setContent('{grey-fg}NO ACTIVE AIR TRAFFIC IN RANGE{/}');
      return;
    }

    const visibleRows = 8;
    const lines = [];

    if (holdTick === 1 && activeFlights.length > visibleRows) {
      rosterScrollOffset = (rosterScrollOffset + 1) % activeFlights.length;
    }

    for (let i = 0; i < visibleRows; i++) {
      const idx = (rosterScrollOffset + i) % activeFlights.length;
      const f = activeFlights[idx];
      const isActive = idx === currentFlightIndex;

      const prefix = isActive
        ? '{red-bg}{black-fg} > {/}'
        : '{cyan-fg} > {/}';

      lines.push(`${prefix} {white-fg}${padRight(f.rosterText, 12)}{/}`);
    }

    rosterBox.setContent(lines.join('\n'));
  }

  function renderDetailIdle() {
    const lines = [
      '{red-bg}{black-fg} ANALYZER IDLE {/}',
      '',
      '{cyan-fg}CALL  {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}ORIGIN{/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}ICAO24{/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}POS   {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}ALT   {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}GEO   {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}SPD   {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}HDG   {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}VRT   {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}STATE {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}SQL   {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}LINK  {/}: {grey-fg}NO LOCK{/}',
      '{cyan-fg}TYPE  {/}: {grey-fg}NO LOCK{/}'
    ];

    detailBox.setContent(lines.join('\n'));
  }

  function renderDetailCard() {
    if (!activeFlights.length) {
      renderDetailIdle();
      return;
    }

    const current = activeFlights[currentFlightIndex];
    const lines = [];

    if (phase === 'transition') {
      lines.push('{red-bg}{black-fg} REINDEXING NEXT TRACK {/}');
    } else {
      lines.push('{red-bg}{black-fg} ACTIVE ANALYSIS {/}');
    }

    lines.push('');

    if (phase === 'reveal') {
      const revealedFields = Math.floor(revealTick / FIELD_REVEAL_STEP);

      detailFields.forEach((field, idx) => {
        const value = current[field.key];

        if (idx < revealedFields) {
          lines.push(`{cyan-fg}${padRight(field.label, 6)}{/}: {${value.color}-fg}${value.text}{/}`);
        } else {
          lines.push(`{cyan-fg}${padRight(field.label, 6)}{/}: {grey-fg}${scrambleText(Math.max(8, value.text.length))}{/}`);
        }
      });
    } else if (phase === 'hold') {
      detailFields.forEach((field) => {
        const value = current[field.key];
        lines.push(`{cyan-fg}${padRight(field.label, 6)}{/}: {${value.color}-fg}${value.text}{/}`);
      });
    } else if (phase === 'transition') {
      detailFields.forEach((field) => {
        const value = current[field.key];
        const glitched = transitionTick % 2 === 0;

        lines.push(
          `{cyan-fg}${padRight(field.label, 6)}{/}: ${
            glitched
              ? `{grey-fg}${scrambleText(Math.max(8, value.text.length))}{/}`
              : `{white-fg}${value.text}{/}`
          }`
        );
      });
    }

    detailBox.setContent(lines.join('\n'));
  }

  function updateAnimationState() {
    if (!activeFlights.length) return;

    if (phase === 'reveal') {
      revealTick++;

      const revealedFields = Math.floor(revealTick / FIELD_REVEAL_STEP);
      if (revealedFields >= detailFields.length + 1) {
        phase = 'hold';
        revealTick = 0;
        holdTick = 0;
      }
    } else if (phase === 'hold') {
      holdTick++;

      if (holdTick >= HOLD_DURATION) {
        phase = 'transition';
        holdTick = 0;
      }
    } else if (phase === 'transition') {
      transitionTick++;

      if (transitionTick >= TRANSITION_DURATION) {
        currentFlightIndex = (currentFlightIndex + 1) % activeFlights.length;
        transitionTick = 0;
        phase = 'reveal';
      }
    }
  }

  function renderRadar() {
    updateAnimationState();
    renderHeader();
    renderRoster();
    renderDetailCard();
    screen.render();
  }

  fetchAirspace();
  setInterval(fetchAirspace, 15000);
  setInterval(renderRadar, 40);

  return airspaceBox;
}

module.exports = { createRadar };