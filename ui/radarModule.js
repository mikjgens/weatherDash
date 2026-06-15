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

  // Central-Florida coverage as a center + radius (the keyless ADS-B feeds take
  // point/radius, not a bbox). Centered near Clermont; 150nm covers the peninsula
  // core. Two free, NO-KEY community ADS-B sources — we rotate to the other on
  // failure so one provider being down doesn't kill the panel. (OpenSky used to
  // serve this anonymously but throttled anonymous access to ~nothing in 2025;
  // these need no account, so weatherDash stays 100% keyless.)
  const RADAR_LAT = 28.5;
  const RADAR_LON = -81.7;
  const RADAR_RADIUS_NM = 150;
  const RADAR_SOURCES = [
    (la, lo, r) => `https://api.airplanes.live/v2/point/${la}/${lo}/${r}`,
    (la, lo, r) => `https://api.adsb.lol/v2/point/${la}/${lo}/${r}`
  ];
  let sourceIndex = 0;

  let activeFlights = [];
  let fleetStats = null;   // aggregate stats, recomputed only when activeFlights changes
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

  // fpm is already feet-per-minute from the ADS-B feed (baro_rate), so no unit
  // conversion here (unlike OpenSky, which gave m/s).
  function verticalState(fpm, onGround) {
    if (onGround) return { text: 'GROUND', color: 'red' };
    if (fpm === null || fpm === undefined || isNaN(fpm)) return { text: 'LEVEL', color: 'green' };
    fpm = Math.round(fpm);
    if (fpm > 300) return { text: `CLIMB +${fpm}`, color: 'yellow' };
    if (fpm < -300) return { text: `DESC ${fpm}`, color: 'red' };
    return { text: `LEVEL ${fpm}`, color: 'green' };
  }

  // The keyless ADS-B feeds don't carry origin_country (OpenSky did), but they DO
  // carry the tail-number registration, whose prefix maps to a country by ICAO
  // allocation. Cover the common ones over Florida; unknown → "INTL" so the
  // ORIGIN field and the fleet-stats country count stay meaningful.
  const REG_COUNTRY = {
    N: 'UNITED STATES', C: 'CANADA', XA: 'MEXICO', XB: 'MEXICO', XC: 'MEXICO',
    G: 'UNITED KINGDOM', D: 'GERMANY', F: 'FRANCE', I: 'ITALY', EC: 'SPAIN',
    PH: 'NETHERLANDS', OO: 'BELGIUM', HB: 'SWITZERLAND', OE: 'AUSTRIA',
    EI: 'IRELAND', CS: 'PORTUGAL', SE: 'SWEDEN', LN: 'NORWAY', OY: 'DENMARK',
    TC: 'TURKEY', VH: 'AUSTRALIA', JA: 'JAPAN', B: 'CHINA', VT: 'INDIA',
    PT: 'BRAZIL', PP: 'BRAZIL', PR: 'BRAZIL', PS: 'BRAZIL', LV: 'ARGENTINA',
    CC: 'CHILE', HK: 'COLOMBIA', YV: 'VENEZUELA', HP: 'PANAMA', TI: 'COSTA RICA',
    CU: 'CUBA', C6: 'BAHAMAS', '6Y': 'JAMAICA', ZS: 'SOUTH AFRICA', A6: 'UAE',
    A7: 'QATAR', HZ: 'SAUDI ARABIA', '4X': 'ISRAEL'
  };
  function countryFromReg(reg) {
    if (!reg) return 'UNKNOWN';
    const r = String(reg).toUpperCase().replace(/-/g, '');
    return REG_COUNTRY[r.slice(0, 2)] || REG_COUNTRY[r.slice(0, 1)] || 'INTL';
  }

  function statusState(onGround, velocity) {
    if (onGround) return { text: 'ON GROUND', color: 'red' };
    if (velocity > 450) return { text: 'FAST CRUISE', color: 'green' };
    return { text: 'TRANSIT', color: 'yellow' };
  }

  // ADS-B aircraft object (airplanes.live / adsb.lol share this schema):
  //   hex, flight, r(eg), t(ype), desc, ownOp, alt_baro (ft or "ground"),
  //   alt_geom (ft), gs (knots), track, baro_rate (ft/min), squawk, lat, lon.
  function buildFlightRecord(ac) {
    const onGround = ac.alt_baro === 'ground' || ac.alt_baro === 'gnd';
    const altitudeNum = (typeof ac.alt_baro === 'number') ? Math.round(ac.alt_baro) : 0;
    const velocityNum = Math.round((Number(ac.gs) || 0) * 1.15078); // knots -> mph
    const lat = Number(ac.lat), lon = Number(ac.lon);
    const callsign = (ac.flight && ac.flight.trim()) ||
      (ac.r && String(ac.r).trim()) || (ac.hex || 'UNKNOWN');
    const typeText = ac.desc || ac.t || 'AIRCRAFT';
    return {
      altitudeNum, rosterText: callsign,
      lat, lon,
      callsign: { text: callsign, color: 'white' },
      country: { text: countryFromReg(ac.r), color: 'white' },
      icao24: { text: String(ac.hex || 'UNKNOWN').toUpperCase(), color: 'white' },
      position: { text: `${(lat || 0).toFixed(2)} / ${(lon || 0).toFixed(2)}`, color: 'yellow' },
      altitude: { text: onGround ? 'GROUND' : `${altitudeNum}FT`, color: 'yellow' },
      geoAltitude: { text: `${Math.round(Number(ac.alt_geom) || 0)}FT`, color: 'yellow' },
      speed: { text: `${velocityNum}MPH`, color: 'yellow' },
      heading: { text: `${Math.round(Number(ac.track) || 0)}°`, color: 'yellow' },
      vertical: verticalState(Number(ac.baro_rate), onGround),
      status: statusState(onGround, velocityNum),
      squawk: { text: ac.squawk || 'NONE', color: 'grey' },
      contact: { text: 'ADS-B LIVE', color: 'cyan' },
      category: { text: String(typeText).toUpperCase(), color: 'magenta' }
    };
  }

  // Be a good citizen of the free community feeds: poll gently (60s base), and on
  // any failure back off AND rotate to the other source, so one provider being
  // down or rate-limiting just fails over instead of freezing the panel.
  const RADAR_BASE_MS = 60 * 1000;
  const RADAR_MAX_MS = 5 * 60 * 1000;
  const RADAR_TIMEOUT_MS = 8 * 1000;
  let scanDelayMs = RADAR_BASE_MS;

  function scheduleNextScan(success) {
    if (success) {
      scanDelayMs = RADAR_BASE_MS;
    } else {
      scanDelayMs = Math.min(scanDelayMs * 2, RADAR_MAX_MS);
      sourceIndex = (sourceIndex + 1) % RADAR_SOURCES.length; // fail over
    }
    setTimeout(fetchAirspace, scanDelayMs);
  }

  function fetchAirspace() {
    if (logBox) logBox.log('RADAR: SWEEPING PUBLIC AIRSPACE...');
    const url = RADAR_SOURCES[sourceIndex](RADAR_LAT, RADAR_LON, RADAR_RADIUS_NM);

    let settled = false;
    const finish = (success) => {
      if (settled) return;
      settled = true;
      scheduleNextScan(success);
    };

    const req = https.get(url, { headers: { 'User-Agent': 'weatherDash-radar (personal dashboard)' } }, (res) => {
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
          activeFlights = (parsed.ac || [])
            .filter(ac => ac && typeof ac.lat === 'number' && typeof ac.lon === 'number')
            .map(buildFlightRecord)
            .sort((a, b) => b.altitudeNum - a.altitudeNum);
          // The flight set just changed — clamp the cursors so a smaller sweep
          // can't leave currentFlightIndex pointing past the array (renderDetailCard
          // would read undefined and the frame would throw), and recompute the
          // fleet-stats aggregates ONCE here instead of every render frame.
          if (currentFlightIndex >= activeFlights.length) currentFlightIndex = 0;
          if (rosterScrollOffset >= activeFlights.length) rosterScrollOffset = 0;
          recomputeFleetStats();
          if (logBox) logBox.log(`RADAR: ${activeFlights.length} TRACKS FOUND (ADS-B)`);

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
    if (!current) return; // clamped on fetch, but never index past the array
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

  // Heavy aggregation over the WHOLE fleet — runs ONCE per sweep (called from the
  // fetch handler), not every render frame. The data only changes every ~60s, so
  // recomputing this 20×/sec was pure waste (the owner's "never bog" rule).
  function recomputeFleetStats() {
    if (!activeFlights.length) { fleetStats = null; return; }
    let altSum = 0, altN = 0, altMax = 0, spdSum = 0, spdN = 0, spdMax = 0;
    let groundCount = 0, climbCount = 0, descCount = 0;
    const countries = new Set();
    for (const f of activeFlights) {
      if (f.altitudeNum > 0) { altSum += f.altitudeNum; altN++; if (f.altitudeNum > altMax) altMax = f.altitudeNum; }
      const sp = parseInt((f.speed && f.speed.text) || '0', 10);
      if (sp > 0) { spdSum += sp; spdN++; if (sp > spdMax) spdMax = sp; }
      const vt = f.vertical && f.vertical.text;
      if (f.status && f.status.text === 'ON GROUND') groundCount++;
      if (vt && vt.startsWith('CLIMB')) climbCount++;
      else if (vt && vt.startsWith('DESC')) descCount++;
      if (f.country && f.country.text) countries.add(f.country.text);
    }
    fleetStats = {
      avgAlt: altN ? Math.round(altSum / altN) : 0, maxAlt: altMax,
      avgSpd: spdN ? Math.round(spdSum / spdN) : 0, maxSpd: spdMax,
      groundCount, climbCount, descCount, originCount: countries.size
    };
  }

  function renderFleetStats() {
    if (!fleetStats) {
      fleetStatsBox.setContent('{gray-fg}AWAITING RADAR SWEEP...{/}');
      return;
    }
    const { avgAlt, maxAlt, avgSpd, maxSpd, groundCount, climbCount, descCount, originCount } = fleetStats;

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
      { s: `{magenta-fg}ORIG ${originCount}{/}`, w: ('ORIG ' + originCount).length }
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