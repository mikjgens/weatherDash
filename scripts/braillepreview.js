// Headless preview of the CLERMONT SKY flamingo scene. Builds the REAL
// weatherSceneModule on a forced-size headless blessed screen, injects a weather
// signal per scene, advances a few animation frames, and prints the braille to
// stdout with colour tags stripped so the shapes can be verified by eye.
//
//   node scripts/braillepreview.js [WIDTH HEIGHT]
//
// Colour is just tags (pink bird / teal water / yellow umbrella) and is trusted
// once the shapes read right — this only needs to confirm the silhouettes.

const blessed = require('blessed');
const store = require('../core/store');
const createWeatherSceneModule = require('../ui/weatherSceneModule');

const PW = parseInt(process.argv[2], 10) || 68;  // AUX inner width-ish
const PH = parseInt(process.argv[3], 10) || 33;  // 6 grid rows tall-ish

const screen = blessed.screen({
  smartCSR: true, terminal: 'xterm-256color',
  output: new (require('stream').Writable)({ write(c, e, cb) { cb(); } })
});
screen.program.cols = PW + 4; screen.program.rows = PH + 2;
screen.alloc();

// Parent box mimicking the AUX shell; the module makes a 34%-wide SKY box in it.
const parent = blessed.box({ parent: screen, top: 0, left: 0, width: PW, height: PH });
const mod = createWeatherSceneModule(parent, screen);

const SCENES = [
  ['CLEAR DAY',     { code: 0,  isDay: 1, temp: 93, windMph: 6 }],
  ['CLEAR NIGHT',   { code: 0,  isDay: 0, temp: 74, windMph: 4 }],
  ['PARTLY DAY',    { code: 2,  isDay: 1, temp: 88, windMph: 8 }],
  ['RAIN',          { code: 63, isDay: 1, temp: 78, windMph: 14 }],
  ['THUNDERSTORM',  { code: 95, isDay: 1, temp: 80, windMph: 22 }],
  ['HIGH WIND DAY', { code: 1,  isDay: 1, temp: 89, windMph: 28 }],
  ['SYNCING (no data yet)', null]
];

const strip = (s) => s.replace(/\{[^}]*\}/g, '');

for (const [name, w] of SCENES) {
  store.setSignal ? store.setSignal('weather', w) : (store.state.signals.weather = w);
  const content = mod.__debugRender(40); // advance a few frames so motion settles
  console.log('\n========== ' + name + ' ==========');
  console.log(strip(content));
}
process.exit(0);
