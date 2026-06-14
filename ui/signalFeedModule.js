// =========================================================
// SIGNAL FEED MODULE (signalFeedModule.js)
// grid.set(1, 0, 1, 4) — freed by radio shrinking to 1 row
// Live snapshot of every data signal already in the store:
// seismic lead, FL alert count, market BTC+mover, radar count
// No extra API calls — pure store.getSignals() reads.
// =========================================================

const blessed = require('blessed');
const store   = require('../core/store');

function createSignalFeed(grid, screen) {
  const feedBox = grid.set(1, 0, 1, 4, blessed.box, {
    label: ' SIGNAL FEED ',
    border: { type: 'line' },
    tags: true,
    style: { fg: 'white', border: { fg: 'green' }, bg: 'black' }
  });

  function fmtPct(val) {
    if (typeof val !== 'number') return '';
    const sign = val >= 0 ? '+' : '';
    return sign + val.toFixed(1) + '%';
  }
  function pctColor(val) { return (typeof val === 'number' && val >= 0) ? 'green' : 'red'; }

  function shortPlace(p) {
    if (!p) return 'UNKNOWN';
    return String(p).replace(/^[\d\s.km]+of\s+/i, '').toUpperCase().slice(0, 22);
  }

  function render() {
    const sig = store.getSignals();
    const lines = [];

    // --- SEISMIC ---
    if (sig.seismic) {
      const s = sig.seismic;
      const magColor = s.mag >= 6 ? 'red' : s.mag >= 5 ? 'yellow' : s.mag >= 4 ? 'cyan' : 'green';
      const tsu = s.tsunami ? '  {cyan-fg}≈ TSUNAMI WATCH{/}' : '';
      lines.push(
        `{magenta-fg}SEISMIC{/}  {${magColor}-fg}M${s.mag.toFixed(1)}{/} {white-fg}${shortPlace(s.place)}{/}` +
        `  {gray-fg}[${s.count} events >=2.5 today]{/}${tsu}`
      );
    } else {
      lines.push('{gray-fg}SEISMIC  AWAITING USGS FEED...{/}');
    }

    // --- ALERTS ---
    const alerts = sig.alerts;
    if (alerts && alerts.count > 0) {
      const sevColor = alerts.maxSeverity === 'Extreme' ? 'red' : alerts.maxSeverity === 'Severe' ? 'yellow' : 'cyan';
      lines.push(
        `{yellow-fg}ALERTS{/}   {${sevColor}-fg}${alerts.count} ACTIVE{/}  {white-fg}${(alerts.lead || '').toUpperCase().slice(0, 55)}{/}`
      );
    } else {
      lines.push('{yellow-fg}ALERTS{/}   {green-fg}CLEAR — NO ACTIVE FL WARNINGS{/}');
    }

    // --- MARKET ---
    if (sig.market && sig.market.btc) {
      const btc = sig.market.btc;
      const mover = sig.market.mover;
      const btcColor = pctColor(btc.change);
      const moverColor = mover ? pctColor(mover.change) : 'white';
      const moverStr = mover
        ? `  {gray-fg}|{/}  {cyan-fg}MOVER:{/} {white-fg}${mover.name}{/} {${moverColor}-fg}${fmtPct(mover.change)}{/}`
        : '';
      lines.push(
        `{magenta-fg}MARKET{/}   {cyan-fg}BTC{/} {white-fg}$${btc.price.toLocaleString(undefined, { maximumFractionDigits: 0 })}{/}` +
        ` {${btcColor}-fg}${fmtPct(btc.change)}{/}${moverStr}`
      );
    } else {
      lines.push('{gray-fg}MARKET   AWAITING COINGECKO FEED...{/}');
    }

    // --- RADAR ---
    if (sig.radar) {
      const r = sig.radar;
      const topStr = r.top
        ? `  {gray-fg}|{/}  {cyan-fg}LEAD:{/} {white-fg}${r.top.callsign}{/} {gray-fg}${r.top.country} ${r.top.altitude.toLocaleString()}ft{/}`
        : '';
      lines.push(
        `{cyan-fg}RADAR{/}    {white-fg}${r.count} TRACKS{/} over Central FL${topStr}`
      );
    } else {
      lines.push('{gray-fg}RADAR    AWAITING OPENSKY SWEEP...{/}');
    }

    feedBox.setContent(lines.join('\n'));
    screen.render();
  }

  setInterval(() => { try { render(); } catch (_) {} }, 1000);
  return feedBox;
}

module.exports = { createSignalFeed };
