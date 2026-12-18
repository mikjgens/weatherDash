const blessed = require('blessed');
const contrib = require('blessed-contrib');
const { Writable } = require('node:stream');
const { createGrid } = require('../../core/gridLayout');
const { createWeatherVoice } = require('../../ui/weatherVoiceModule');
const createTranscript = require('../../ui/avatarTranscriptModule');

// Only the radio, speech playback and operator controls belong to the listener.
// One set of public feed requests serves all tabs.
function terminal() {
  const screen = blessed.screen({
    terminal: 'xterm-256color', fullUnicode: true, dockBorders: true,
    output: new Writable({ write(chunk, encoding, done) { done(); } })
  });
  screen.program.cols = 213;
  screen.program.rows = 60;
  screen.alloc();
  const grid = createGrid(screen);
  const log = grid.set(8, 0, 3, 1.5, contrib.log, {
    label: ' INTEL FEED ', border: { type: 'line' },
    style: { fg: 'green', border: { fg: 'cyan' } }
  });
  log.log('CLERMONT / STATION ONLINE');
  const aux = grid.set(2, 4, 6, 4, blessed.box, {
    label: ' AUXILIARY MODULE ', border: { type: 'line' }, style: { border: { fg: 'cyan' } }
  });
  const transcript = createTranscript(aux, screen);
  require('../../ui/marketModule').createMarket(grid, screen, log);
  require('../../ui/clockModule').createClocks(grid, screen);
  require('../../ui/floridaMap').createFloridaMap(grid, screen, log);
  require('../../ui/radarModule').createRadar(grid, screen, log);
  require('../../ui/seismicModule').createSeismic(grid, screen, log);
  require('../../ui/alertsModule').createAlerts(grid, screen, log);
  const voice = createWeatherVoice(screen, log, transcript, null);
  screen.render();

  // Compact runs of equal color. Send only changed rows after each keyframe.
  function rows() {
    return screen.lines.map(line => {
      const runs = [];
      let previous;
      for (const [attr, ch] of line) {
        if (attr !== previous) runs.push(attr, '');
        runs[runs.length - 1] += ch || ' ';
        previous = attr;
      }
      return JSON.stringify(runs);
    });
  }
  return { rows, bulletin: voice.bulletin };
}
module.exports = terminal;
