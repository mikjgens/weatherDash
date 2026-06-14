// =========================================================
// TACTICAL MATRIX SCREENSAVER (screensaverModule.js)
// Built per the `ascii-terminal-animation-pack` skill: an EXPLICITLY
// triggered demo animation (key [M]), not default output.
//
// --- animationSpec ---
//   theme  : matrix (tactical green / white head)
//   fps    : 12  (frame = ~83ms, well under the skill's 20fps cap)
//   loop   : true (it is an idle screensaver — runs until dismissed)
//   disable: only runs on an interactive TTY (process.stdout.isTTY);
//            any key returns to the dashboard.
//   refresh: full-frame string rebuilt each tick, but blessed diffs it to
//            the terminal (no manual full-screen clears) -> low flicker.
//
// --- static poster frame (ASCII-only, for README/tickets) ---
//   +------------------------------------------+
//   |   W E A T H E R   T A C T I C A L        |
//   |   : :  M A T R I X  S C R E E N  : :     |
//   |   1011  </>  =+*  0110   ABCDEF  1001     |
//   |   [M] toggle   -   any key returns        |
//   +------------------------------------------+
//
// --- safety notes ---
//   * Never auto-starts; only the [M] key engages it.
//   * Skipped entirely when stdout is not a TTY (piped/redirected runs).
//   * Any key exits; logs exactly one line when engaged, none while running.
// =========================================================

const blessed = require('blessed');

function createScreensaver(screen, logBox) {
  const FPS = 12;
  const FRAME_MS = Math.round(1000 / FPS);
  const TRAIL = 9;
  const GLYPHS = '0123456789<>/\\|=+*#ABCDEF░▒▓'.split('');

  const overlay = blessed.box({
    parent: screen,
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    tags: true,
    hidden: true,
    style: { fg: 'green', bg: 'black' }
  });

  let timer = null;
  let drops = [];
  let active = false;

  function seedColumns(w, h) {
    drops = new Array(w);
    for (let x = 0; x < w; x++) {
      drops[x] = Math.floor(Math.random() * -h);
    }
  }

  function renderFrame() {
    try {
      const w = Math.max(1, screen.width || 80);
      const h = Math.max(1, screen.height || 24);

      if (drops.length !== w) seedColumns(w, h);

      const grid = new Array(h);
      for (let y = 0; y < h; y++) grid[y] = new Array(w).fill(' ');

      for (let x = 0; x < w; x++) {
        const head = drops[x];
        for (let t = 0; t < TRAIL; t++) {
          const y = head - t;
          if (y < 0 || y >= h) continue;
          const g = GLYPHS[(Math.random() * GLYPHS.length) | 0];
          if (t === 0) grid[y][x] = '{bold}{white-fg}' + g + '{/}';
          else if (t <= 2) grid[y][x] = '{green-fg}' + g + '{/}';
          else grid[y][x] = '{#0b7a2e-fg}' + g + '{/}';
        }
        drops[x] = head + 1;
        // Respawn above the top once the whole trail clears the bottom, so the
        // rain stays continuous and staggered.
        if (head - TRAIL > h) {
          drops[x] = Math.floor(Math.random() * -h) - 1;
        }
      }

      overlay.setContent(grid.map((row) => row.join('')).join('\n'));
      overlay.setFront();
      screen.render();
    } catch (_) {
      /* skip a bad frame rather than break the loop */
    }
  }

  function start() {
    // Skill rule: do not animate for non-interactive / redirected output.
    if (!process.stdout.isTTY) return;
    if (active) return;
    active = true;
    seedColumns(Math.max(1, screen.width || 80), Math.max(1, screen.height || 24));
    overlay.show();
    overlay.setFront();
    timer = setInterval(renderFrame, FRAME_MS);
    renderFrame();
    if (logBox) logBox.log('SCREENSAVER: TACTICAL MATRIX ENGAGED - ANY KEY RETURNS');
  }

  function stop() {
    if (!active) return;
    active = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    overlay.hide();
    screen.render();
  }

  function toggle() {
    if (active) stop();
    else start();
  }

  function isActive() {
    return active;
  }

  return { start, stop, toggle, isActive };
}

module.exports = { createScreensaver };
