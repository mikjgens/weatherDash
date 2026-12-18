const blessed = require('blessed');
const https   = require('https');
const store   = require('../core/store');

function createAlerts(grid, screen, logBox) {
  const alertBox = grid.set(8, 9, 3, 3, blessed.box, {
    label: ' FL WARNING SIREN ',
    border: { type: 'line' },
    tags: true,
    style: { fg: 'white', border: { fg: 'cyan' }, bg: 'black' }
  });

  const headerBox = blessed.box({
    parent: alertBox,
    top: 0,
    left: 1,
    width: '95%',
    height: 1,
    tags: true,
    style: { fg: 'white', bg: 'black' },
    content: ''
  });

  const dossierBox = blessed.box({
    parent: alertBox,
    top: 2,
    bottom: 2,
    left: 1,
    right: 1,
    tags: true,
    style: { fg: 'white', bg: 'black' },
    content: ''
  });

  const tickerBox = blessed.box({
    parent: alertBox,
    bottom: 0,
    left: 1,
    width: '95%',
    height: 1,
    tags: true,
    style: { fg: 'green', bg: 'black' },
    content: 'LOADING FLORIDA ALERT FEED...'
  });

  const ALERT_REFRESH_MS = 2 * 60 * 1000;

  let activeAlerts = [];
  let lastFetchTime = 0;
  let status = 'CONNECTING';
  let blinkOn = false;
  let pulseTick = 0;
  let tickerOffset = 0;
  let tickerText = 'LOADING FLORIDA ALERT FEED...';
  const tickerSpacer = ' • ';

  function fetchJson(url, onSuccess, onError) {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'WeatherDashboard ([email protected])',
          'Accept': 'application/geo+json'
        }
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          onError(new Error('HTTP ' + res.statusCode));
          return;
        }
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            onSuccess(JSON.parse(data));
          } catch (err) {
            onError(err);
          }
        });
      }
    );

    req.on('error', onError);
    req.setTimeout(8000, () => req.destroy(new Error("request timeout")));
  }

  function severityRank(value) {
    const map = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1 };
    return map[value] || 0;
  }

  function severityColor(value) {
    // NOTE: blessed's TAG parser is strict — `{lightred-fg}` is NOT recognized and
    // renders the literal tag text, whereas `{light-red-fg}` parses correctly. Use
    // the hyphenated form (this color flows into a `{${color}-fg}` tag below).
    const map = { Extreme: 'red', Severe: 'light-red', Moderate: 'yellow', Minor: 'green' };
    return map[value] || 'gray';
  }

  function formatTimeLeft(ms) {
    if (ms <= 0) return '00H 00M 00S';
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${String(h).padStart(2, '0')}H ${String(m).padStart(2, '0')}M ${String(s).padStart(2, '0')}S`;
  }

  function buildTickerMessages(alerts) {
    if (!alerts.length) {
      return ['NO ACTIVE FLORIDA ALERTS', 'SYSTEM GREEN', 'NWS FEED ONLINE'];
    }
    return alerts.slice(0, 6).map((item) => {
      const p = item.properties || {};
      return `${(p.event || 'ALERT').toUpperCase()} • ${(p.urgency || 'UNKNOWN').toUpperCase()} • ${(p.severity || 'UNKNOWN').toUpperCase()}`;
    });
  }

  function updateAlertData() {
    fetchJson(
      'https://api.weather.gov/alerts/active?area=FL',
      (parsed) => {
        if (!Array.isArray(parsed.features)) throw new Error('Invalid NWS response');
        const alerts = parsed.features;

        activeAlerts = alerts.sort((a, b) => {
          const pA = a.properties || {};
          const pB = b.properties || {};
          const sevDiff = severityRank(pB.severity) - severityRank(pA.severity);
          if (sevDiff !== 0) return sevDiff;
          const timeA = new Date(pA.effective || pA.sent || 0).getTime();
          const timeB = new Date(pB.effective || pB.sent || 0).getTime();
          return timeB - timeA;
        });

        tickerText = buildTickerMessages(activeAlerts).join(tickerSpacer) + tickerSpacer;
        tickerOffset = 0;

        // publish to signal core so other modules (Lee's fourth-wall asides) can read it
        const lead = activeAlerts[0];
        store.setSignal('alerts', {
          count: activeAlerts.length,
          maxSeverity: lead ? (lead.properties.severity || 'Unknown') : null,
          lead: lead ? (lead.properties.event || '') : null
        });

        lastFetchTime = Date.now();
        status = 'ONLINE';
        if (logBox) logBox.log(`ALERT FEED OK: ${activeAlerts.length} ACTIVE FL ALERTS`);
      },
      (err) => {
        status = lastFetchTime ? 'STALE' : 'OFFLINE';
        store.setSignal('alerts', null);
        tickerText = 'ALERT FEED ERROR • RETRYING • NWS LINK DOWN ';
        if (logBox) logBox.log(`ALERT FEED ERROR: ${err.message}`);
      }
    );
  }

  function renderHeader() {
    const count = activeAlerts.length;
    const topSeverity = count > 0 ? (activeAlerts[0].properties.severity || 'Unknown') : 'Calm';

    let badgeColor = 'black';
    let badgeBg = 'green';

    if (severityRank(topSeverity) >= 3) {
      badgeBg = 'red';
      badgeColor = blinkOn ? 'black' : 'white';
      alertBox.style.border.fg = blinkOn ? 'red' : 'light-red';
    } else if (severityRank(topSeverity) === 2) {
      badgeBg = 'yellow';
      badgeColor = blinkOn ? 'black' : 'white';
      alertBox.style.border.fg = 'yellow';
    } else {
      alertBox.style.border.fg = 'cyan';
    }

    if (status !== 'ONLINE') {
      alertBox.style.border.fg = 'yellow';
      headerBox.setContent(`FLORIDA {cyan-fg}ALERT GRID{/} {yellow-bg}{black-fg} ${status} {/}`);
      return;
    }
    const badgeText = count > 0 ? `${String(count).padStart(2, '0')} ACTIVE` : '00 CLEAR';
    headerBox.setContent(
      `{white-fg}FLORIDA{/} {cyan-fg}ALERT GRID{/} {${badgeBg}-bg}{${badgeColor}-fg} ${badgeText} {/}`
    );
  }

  function renderDossier() {
    if (status !== 'ONLINE') {
      const age = Math.round((Date.now() - lastFetchTime) / 60000);
      const last = lastFetchTime ? 'Last successful check ' + age + 'm ago' : 'Awaiting first successful check';
      dossierBox.setContent([
        '{yellow-fg}FLORIDA ALERT STATUS UNKNOWN{/}', '',
        'NWS / ' + last, 'Automatic retry every ' + ALERT_REFRESH_MS / 60000 + ' min',
        '', '{cyan-fg}Check weather.gov for active warnings{/}'
      ].join('\n'));
      return;
    }
    if (!activeAlerts.length) {
      const fetchAge = Math.round((Date.now() - lastFetchTime) / 60000);
      const nextMin = ALERT_REFRESH_MS / 60000;
      dossierBox.setContent(
        '{green-fg}ALL CLEAR — NO ACTIVE FL WARNINGS{/}\n' +
        '{gray-fg}─────────────────────────────{/}\n' +
        `{cyan-fg}NWS FEED{/}  {white-fg}ONLINE{/}  {gray-fg}last checked ${fetchAge}m ago{/}\n` +
        `{cyan-fg}REFRESH{/}  {gray-fg}every ${nextMin} min{/}\n` +
        '{cyan-fg}REGION{/}   {white-fg}STATE OF FLORIDA (NWS){/}\n' +
        '{cyan-fg}SCOPE{/}    {white-fg}TORNADO · FLOOD · HURRICANE{/}\n' +
        '         {white-fg}HEAT · MARINE · FREEZE{/}\n' +
        '{gray-fg}─────────────────────────────{/}\n' +
        '{green-fg}MONITOR ARMED{/}'
      );
      return;
    }

    const now = Date.now();
    const out = [];
    const displayCount = Math.min(3, activeAlerts.length);

    for (let i = 0; i < displayCount; i++) {
      const p = activeAlerts[i].properties || {};
      const color = severityColor(p.severity);

      const onset = new Date(p.onset || p.effective || p.sent || now).getTime();
      const expires = new Date(p.expires || p.ends || now + 3600000).getTime();

      const totalLifespan = expires - onset;
      const elapsed = now - onset;
      let pct = totalLifespan > 0 ? elapsed / totalLifespan : 1;
      pct = Math.max(0, Math.min(1, pct));

      const timeLeft = Math.max(0, expires - now);

      const barWidth = 16;
      const filled = Math.floor(pct * barWidth);
      const empty = barWidth - filled;
      const bar = '█'.repeat(filled) + '░'.repeat(empty);

      // Truncate to the panel's real width (minus the "ZONES: " prefix) so the
      // line fits on one row instead of wrapping — the old fixed 45 overflowed the
      // ~47-col panel at the real 213-col terminal.
      const zoneMax = Math.max(20, (dossierBox.width - 2) - 'ZONES: '.length - 1);
      let zones = String(p.areaDesc || 'Unknown Area');
      if (zones.length > zoneMax) zones = zones.substring(0, zoneMax - 3) + '...';

      let block = `{${color}-fg}[${(p.severity || 'UNK').toUpperCase()}] ${(p.event || 'ALERT').toUpperCase()}{/}\n`;
      block += `{gray-fg}ZONES:{/} ${zones}\n`;
      block += `{gray-fg}TIMER:{/} {cyan-fg}[${bar}]{/} {white-fg}${formatTimeLeft(timeLeft)}{/}`;

      out.push(block);
    }

    dossierBox.setContent(out.join('\n\n'));
  }

  function renderTicker() {
    const width = Math.max(10, (tickerBox.width || 20) - 2);
    const longText = tickerText + tickerText;
    tickerBox.setContent(longText.slice(tickerOffset, tickerOffset + width));
  }

  function renderAll() {
    pulseTick += 1;
    blinkOn = pulseTick % 8 < 4;

    renderHeader();
    renderDossier();
    renderTicker();

    tickerOffset += 1;
    if (tickerOffset >= tickerText.length) tickerOffset = 0;

    screen.render();
  }

  updateAlertData();
  setInterval(updateAlertData, ALERT_REFRESH_MS);
  // Guard each frame so one bad paint skips instead of killing the loop.
  setInterval(() => { try { renderAll(); } catch (_) {} }, 120);

  return alertBox;
}

module.exports = { createAlerts };