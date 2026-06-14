var blessed = require('blessed');
var store = require('../core/store');
var { createBrailleCanvas } = require('./brailleCanvas');
var { IDLE_FACTORIES, makeFace, FACE_STYLE } = require('./avatarVisualizers');

// =============================================================================
// SIGNAL CORE avatar host. Owns a braille canvas sized to its box and drives it
// with the visualizer library:
//   - idle: one of several real visualizers (3D torus, orbiting system, DNA
//     helix, warp field, living swarm) — cycle them live with number keys 1-5.
//   - speaking: a per-anchor talking head whose mouth moves to the speech.
// Live data subtly drives the *energy* of the idle motion (a storm makes it
// churn harder) — no redundant data readout (the panels already show numbers).
// =============================================================================
function createAvatarAnimationModule(parentBox, screen) {
  var signalBox = blessed.box({
    parent: parentBox,
    top: 0,
    left: 0,
    width: '34%',
    height: '100%',
    tags: true,
    border: { type: 'line' },
    label: ' SIGNAL CORE ',
    style: { fg: 'cyan', border: { fg: 'cyan' }, bg: 'black' },
    content: ''
  });

  var SPEAKER_COLOR = { alex: 'cyan', samantha: 'magenta', lee: 'green', walter: 'blue', penny: 'yellow' };

  var idle = IDLE_FACTORIES.map(function (f) { return f(); });
  var face = makeFace();
  var idleIdx = 0;

  var canvas = null, canvasCols = 0, canvasRows = 0;
  var activeSpeaker = 'alex';
  var talking = false;
  var talkAmp = 0;
  var frameTick = 0;
  var talkStart = 0;
  var animationTimer = null;

  // Resize the braille canvas to the current box interior (so it fills the
  // full-screen real estate instead of a fixed grid).
  function ensureCanvas() {
    var cols = Math.max(8, (signalBox.width || 18) - 3);
    var rows = Math.max(8, (signalBox.height || 24) - 3);
    if (!canvas || cols !== canvasCols || rows !== canvasRows) {
      canvasCols = cols; canvasRows = rows;
      canvas = createBrailleCanvas(cols * 2, rows * 4);
    }
  }

  // Live conditions -> a 0..1 "energy" that drives idle motion intensity.
  function dataEnergy() {
    var w = (store.getSignals() || {}).weather || {};
    var e = 0.15;
    if (typeof w.windMph === 'number') e += Math.min(w.windMph / 40, 1) * 0.4;
    if (typeof w.cape === 'number') e += Math.min(w.cape / 3000, 1) * 0.45;
    return Math.min(e, 1);
  }

  // Speech envelope: a lively mouth that opens/closes like talking, with a short
  // "signal acquire" burst right as a voice starts.
  function updateTalkAmp() {
    var age = frameTick - talkStart;
    var base = 0.5 + 0.5 * Math.sin(frameTick * 0.55) * Math.sin(frameTick * 0.23 + 1);
    base = Math.abs(base);
    if (age < 10) base = Math.max(base, 0.6 + Math.random() * 0.4); // power-up flicker
    talkAmp = talkAmp * 0.4 + base * 0.6;
  }

  function buildFrame() {
    ensureCanvas();
    var label, color, threshold;

    if (talking) {
      updateTalkAmp();
      face.draw(canvas, frameTick, { character: activeSpeaker, talk: talkAmp });
      threshold = face.threshold;
      color = SPEAKER_COLOR[activeSpeaker] || 'cyan';
      label = '{' + color + '-fg}● ' + (activeSpeaker.toUpperCase()) + ' ON AIR{/}';
    } else {
      var vis = idle[idleIdx];
      vis.draw(canvas, frameTick, { energy: dataEnergy() });
      threshold = vis.threshold;
      color = vis.color || 'cyan';
      // subtle chromatic breath
      if (Math.sin(frameTick * 0.05) < -0.7) color = 'white';
      label = '{gray-fg}' + vis.name + '  {white-fg}[1-' + idle.length + ']{/}{/}';
    }

    signalBox.style.fg = color;
    signalBox.style.border.fg = color;
    signalBox.setContent('\n' + canvas.toBraille(threshold) + '\n' + label);
  }

  function startLoop() {
    if (animationTimer) clearInterval(animationTimer);
    animationTimer = setInterval(function () {
      frameTick += 1;
      try { buildFrame(); } catch (_) {}
      screen.render();
    }, talking ? 60 : 80);
  }

  function setSpeaker(name) {
    activeSpeaker = SPEAKER_COLOR[name] ? name : 'alex';
    try { buildFrame(); } catch (_) {}
  }

  function setTalking(state) {
    var was = talking;
    talking = !!state;
    if (talking && !was) { talkStart = frameTick; talkAmp = 0; }
    try { buildFrame(); } catch (_) {}
    startLoop();
  }

  function setIdleMode(i) {
    if (i < 0 || i >= idle.length) return;
    idleIdx = i;
    if (!talking) { try { buildFrame(); } catch (_) {} screen.render(); }
  }

  function cycleIdleMode() { setIdleMode((idleIdx + 1) % idle.length); }

  function reset() {
    activeSpeaker = 'alex';
    talking = false;
    talkAmp = 0;
    frameTick = 0;
    startLoop();
  }

  function destroy() {
    if (animationTimer) clearInterval(animationTimer);
  }

  // Number keys 1..N switch the idle visualizer live (the dash "switches up on
  // demand"). They set the idle mode even mid-broadcast so it's ready on return.
  for (var k = 0; k < idle.length; k++) {
    (function (idx) {
      screen.key([String(idx + 1)], function () { setIdleMode(idx); });
    })(k);
  }

  buildFrame();
  startLoop();

  return {
    setSpeaker: setSpeaker,
    setTalking: setTalking,
    setIdleMode: setIdleMode,
    cycleIdleMode: cycleIdleMode,
    idleModeNames: idle.map(function (v) { return v.name; }),
    reset: reset,
    destroy: destroy
  };
}

module.exports = createAvatarAnimationModule;
