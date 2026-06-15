const blessed = require('blessed');

// SYSTEM BRIEFING — an MS-DOS-style "about/help" pop-up (toggled with [?]).
// Explains every panel, where its data comes from, and the key map, with a
// blinking DOS prompt cursor. Modal: while it's open, blessed's `grabKeys`
// routes ALL keys to this box only, so the dashboard's global keys (incl. the
// [ESC]/[Q] quit) are suppressed — [ESC] closes the briefing instead of killing
// the app. Closing restores everything. Matches the dashboard's dark/cyan theme.

function createAbout(screen, logBox) {
  let open = false;
  let blinkOn = true;
  let blinkTimer = null;

  const box = blessed.box({
    parent: screen,
    top: 'center', left: 'center',
    width: 60, height: 20,   // real size is computed from content in show()
    hidden: true,
    tags: true,
    border: { type: 'line' },
    label: ' SYSTEM BRIEFING ',
    style: { fg: 'white', bg: 'black', border: { fg: 'cyan' } }
  });

  // Scrollable body (the briefing text) + a fixed bottom prompt bar.
  const body = blessed.box({
    parent: box,
    top: 0, left: 1, right: 1, bottom: 2,
    tags: true, wrap: false,
    scrollable: true, alwaysScroll: true, keys: true, vi: true,
    scrollbar: { ch: ' ', inverse: true },
    style: { fg: 'white', bg: 'black', scrollbar: { bg: 'cyan' } }
  });

  const bar = blessed.box({
    parent: box,
    left: 1, right: 1, bottom: 0, height: 1,
    tags: true, style: { fg: 'white', bg: 'black' }
  });

  // ---- content -------------------------------------------------------------
  const D = '{cyan-fg}' + '═'.repeat(58) + '{/}';   // ═════ divider
  function feed(name, what, src) {
    return `{cyan-fg}${name.padEnd(14)}{/}{white-fg}${what.padEnd(30)}{/}{green-fg}${src}{/}`;
  }
  const LINES = [
    '{cyan-fg}{bold}WEATHER TACTICAL COMMAND{/}   {gray-fg}// weatherDash{/}',
    '{gray-fg}A single-screen terminal command console for Clermont, FL.{/}',
    '{gray-fg}Set-and-forget: it just runs and shows live data at a glance.{/}',
    D,
    '{magenta-fg}{bold}PANELS  ·  WHAT THEY SHOW  ·  WHERE THE DATA COMES FROM{/}',
    '',
    feed('FL THEATER', 'Florida heat map + forecast', 'Open-Meteo'),
    feed('LOCAL TELEM', 'Clermont live conditions', 'Open-Meteo'),
    feed('LIVE SKY', 'weather-reactive flamingo', 'Open-Meteo'),
    feed('WORLD CLOCKS', 'time, sun + moon cycle', 'local / computed'),
    feed('MARKET WATCH', 'crypto prices + market', 'CoinGecko'),
    feed('SEISMIC', 'global earthquakes', 'USGS'),
    feed('WARNING SIREN', 'Florida weather alerts', 'NWS weather.gov'),
    feed('AIRSPACE', 'aircraft overhead', 'ADS-B airplanes.live'),
    feed('VIBE MACHINE', 'original soundtrack (VLC)', 'local music/'),
    feed('BROADCAST', 'spoken anchors (macOS say)', 'all feeds above'),
    feed('INTEL FEED', 'system activity log', 'local'),
    '',
    '{gray-fg}All feeds are free and need NO account or API key.{/}',
    D,
    '{magenta-fg}{bold}KEY MAP{/}',
    '{yellow-fg}[B]{/} weather   {yellow-fg}[I]{/} news   {yellow-fg}[K]{/} market   {yellow-fg}[T]{/} total broadcast',
    '{yellow-fg}[P]{/} play/pause   {yellow-fg}[O]{/} pause   {yellow-fg}[N]{/} next   {yellow-fg}[R]{/} reshuffle',
    '{yellow-fg}[C]{/} hourly chime   {yellow-fg}[A]{/} this briefing   {yellow-fg}[ESC]/[Q]{/} quit',
    D,
    '{magenta-fg}{bold}CREDITS{/}',
    '{white-fg}weatherDash{/}   {gray-fg}© 2026{/} {cyan-fg}Mikel Jorgensen{/}',
    '{cyan-fg}https://mikeljorgensen.com{/}',
    '{gray-fg}Original soundtrack composed + produced by Mikel Jorgensen.{/}',
    '{gray-fg}Code: PolyForm Noncommercial 1.0.0  ·  Music: all rights reserved.{/}',
    '{gray-fg}Built with blessed + blessed-contrib. macOS only.{/}',
    ''
  ];
  body.setContent(LINES.join('\n'));

  function renderBar() {
    const cur = blinkOn ? '{green-fg}█{/}' : ' ';
    bar.setContent(
      `{green-fg}C:\\WEATHERDASH>{/}${cur}  ` +
      `{gray-fg}[UP/DN] SCROLL   [A]/[ESC] CLOSE{/}`
    );
  }

  // Size the dialog to its CONTENT (no dead space), centred for the current
  // terminal, capped so it never exceeds the screen (then the body scrolls).
  const visLen = (s) => s.replace(/\{[^}]*\}/g, '').length;
  function sizeBox() {
    const maxLine = Math.max(46, ...LINES.map(visLen));
    const W = Math.min(maxLine + 6, (screen.width || 120) - 6);
    const H = Math.min(LINES.length + 4, (screen.height || 40) - 4);
    box.width = W; box.height = H;
    box.left = Math.max(0, Math.floor(((screen.width || 120) - W) / 2));
    box.top = Math.max(0, Math.floor(((screen.height || 40) - H) / 2));
  }

  function show() {
    if (open) return;
    open = true;
    blinkOn = true;
    renderBar();
    sizeBox();          // fit to content + current terminal size
    box.show();
    box.setFront();
    body.setScrollPerc(0);
    body.focus();
    screen.grabKeys = true;       // modal: dashboard global keys are suppressed
    blinkTimer = setInterval(() => {
      blinkOn = !blinkOn;
      try { renderBar(); screen.render(); } catch (_) {}
    }, 530);
    if (logBox) logBox.log('SYSTEM BRIEFING OPEN ([?]/[ESC] CLOSE)');
    screen.render();
  }

  function close() {
    if (!open) return;
    open = false;
    if (blinkTimer) { clearInterval(blinkTimer); blinkTimer = null; }
    screen.grabKeys = false;      // hand the keyboard back to the dashboard
    box.hide();
    screen.render();
  }

  function toggle() { open ? close() : show(); }

  // Close keys live on the focused body so they fire while grabKeys routes
  // everything here. Guarded by `open` so a stale press after close is a no-op.
  body.key(['escape', 'q', 'Q', 'a', 'A', 'h', 'H', '?', 'enter'], () => { if (open) close(); });

  // stop(): kill the blink timer on app exit so nothing lingers.
  function stop() {
    if (blinkTimer) { clearInterval(blinkTimer); blinkTimer = null; }
  }

  return { toggle, show, close, stop, isOpen: () => open };
}

module.exports = { createAbout };
