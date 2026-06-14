var blessed = require('blessed');
var store = require('../core/store');

// =============================================================================
// AVATAR ANIMATION — "the avatar IS the data".
//
// A living braille field that renders the dashboard's real pulse, pulled from
// the signal core (core/store.js state.signals) every frame:
//   wind speed    -> flow velocity            temperature -> color warmth
//   humidity      -> field density            CAPE        -> turbulence
//   barometer     -> breathing rate           market up/down -> mood (border)
//   a real quake  -> an expanding shockwave    aircraft count -> drifting dots
//   day / night   -> brightness
// When an anchor speaks it switches to a reactive, per-character waveform with a
// short "signal acquire" power-up. Sizes itself to fill its box. No fixed art.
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

  // Per-dot bit positions inside a 2x4 braille cell (col-major: [py*2+px]).
  var DOT = [0x1, 0x8, 0x2, 0x10, 0x4, 0x20, 0x40, 0x80];

  var SPEAKER_THEME = {
    alex:     { color: 'cyan',    label: 'ALEX' },
    samantha: { color: 'magenta', label: 'SAMANTHA' },
    lee:      { color: 'green',   label: 'LEE' },
    walter:   { color: 'blue',    label: 'WALTER' },
    penny:    { color: 'yellow',  label: 'PENNY' }
  };

  var activeSpeaker = 'alex';
  var talking = false;
  var animationTimer = null;
  var frameTick = 0;
  var talkStartTick = 0;
  var shockTick = -999;      // frame a seismic shock was last launched
  var lastQuakeKey = '';     // so a new quake (not the same one) re-triggers

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // Temperature -> color "warmth" ladder (Fahrenheit).
  function tempColor(t) {
    if (t === null) return 'cyan';
    if (t < 55) return 'blue';
    if (t < 68) return 'cyan';
    if (t < 78) return 'green';
    if (t < 86) return 'yellow';
    if (t < 93) return 'red';
    return 'magenta';
  }

  // Market mood -> border color. Falls back to the field color when flat/absent.
  function moodColor(sig, fallback) {
    var m = sig.market;
    var chg = m && m.btc && typeof m.btc.change === 'number' ? m.btc.change
            : (m && m.mover && typeof m.mover.change === 'number' ? m.mover.change : null);
    if (chg === null) return fallback;
    if (chg > 0.3) return 'green';
    if (chg < -0.3) return 'red';
    return fallback;
  }

  // Detect a freshly-reported quake and arm a shockwave for it.
  function maybeArmShock(sig) {
    var s = sig.seismic;
    if (!s || typeof s.mag !== 'number') return;
    var key = String(s.mag) + '|' + (s.place || '');
    if (key !== lastQuakeKey) {
      lastQuakeKey = key;
      shockTick = frameTick; // launch a ring now
    }
  }

  function innerDims() {
    var w = (signalBox.width || 18) - 3;   // minus borders + safety
    var h = (signalBox.height || 24) - 2;
    return { cols: clamp(Math.floor(w), 6, 40), rows: clamp(Math.floor(h), 6, 44) };
  }

  // ---- IDLE: weather-driven flow field --------------------------------------
  function buildIdleField(cols, artRows, sig) {
    var wx = sig.weather || {};
    var temp = typeof wx.temp === 'number' ? wx.temp : null;
    var wind = typeof wx.windMph === 'number' ? wx.windMph : 4;
    var hum = typeof wx.humidity === 'number' ? wx.humidity : 60;
    var cape = typeof wx.cape === 'number' ? wx.cape : 0;
    var press = typeof wx.pressure === 'number' ? wx.pressure : 1015;
    var isDay = wx.isDay === 0 ? 0 : 1;
    var windDir = typeof wx.windDir === 'number' ? wx.windDir : 200;

    // wind -> flow speed; barometer -> breathing rate; humidity -> density;
    // CAPE -> turbulence; day/night -> brightness threshold.
    var t = frameTick * (0.05 + clamp(wind, 0, 40) * 0.006);
    var breatheRate = 0.05 + clamp(1020 - press, -20, 40) * 0.0016; // low press = faster
    var breathe = 0.78 + 0.22 * Math.sin(frameTick * breatheRate);
    var densityBias = (hum - 55) / 180;                 // humid = denser
    var turb = clamp(cape, 0, 4000) / 4000;             // storm fuel = chaos
    var thresh = (isDay ? 0.52 : 0.66) - densityBias;   // night = sparser
    var wa = (windDir / 360) * Math.PI * 2;

    // expanding seismic shock ring (radius grows with age, fades out)
    var shockAge = frameTick - shockTick;
    var shockMag = (sig.seismic && typeof sig.seismic.mag === 'number') ? sig.seismic.mag : 0;
    var shockOn = shockAge >= 0 && shockAge < 26 && shockMag > 0;
    var shockR = shockOn ? shockAge / 26 : -1;          // 0..1 ring radius
    var shockGain = shockOn ? clamp(shockMag / 6, 0.2, 1) * (1 - shockR) : 0;

    // drifting "aircraft" points — count-scaled, capped
    var planes = sig.radar && typeof sig.radar.count === 'number'
      ? clamp(Math.round(sig.radar.count / 3), 0, 7) : 0;

    var pxW = cols * 2, pxH = artRows * 4;
    var rows = [];
    for (var cy = 0; cy < artRows; cy++) {
      var line = '';
      for (var cx = 0; cx < cols; cx++) {
        var mask = 0;
        for (var i = 0; i < 8; i++) {
          var px = i % 2, py = (i / 2) | 0;
          var sx = cx * 2 + px, sy = cy * 4 + py;
          var nx = sx / pxW, ny = sy / pxH;
          var dx = nx - 0.5, dy = ny - 0.5;
          var dist = Math.sqrt(dx * dx + dy * dy);

          // multi-octave flow, advected along the wind direction
          var u = nx * 6 + Math.cos(wa) * t;
          var v = ny * 6 + Math.sin(wa) * t;
          var val = Math.sin(u + Math.cos(v * 0.8 + t * 0.5)) * 0.5
                  + Math.sin(v * 1.3 - u * 0.6 + t * 0.7) * 0.3
                  + Math.sin((nx + ny) * 4 + t * 0.4) * 0.2;
          if (turb > 0.05) val += Math.sin(sx * 1.7 + sy * 1.3 + t * 2.2) * 0.35 * turb;

          // seismic shock ring
          if (shockOn) {
            var ring = 1 - Math.min(Math.abs(dist - shockR * 0.5) * 9, 1);
            val += ring * shockGain * 1.3;
          }

          if ((val * breathe) > thresh) mask |= DOT[i];
        }

        // aircraft dots: bright cells drifting left->right at varied heights
        for (var p = 0; p < planes; p++) {
          var py2 = (((p * 2654435761) % 0xffff) / 0xffff);
          var ax = ((frameTick * (0.4 + py2 * 0.5) + p * 13) % (cols + 4)) - 2;
          var ay = (py2 * artRows) | 0;
          if (Math.abs(cx - ax) < 0.7 && cy === ay) mask |= 0xff; // full cell = bright dot
        }

        line += String.fromCharCode(0x2800 + mask);
      }
      rows.push(line);
    }
    return rows.join('\n');
  }

  // ---- TALKING: reactive per-anchor waveform with power-up pre-roll ----------
  function buildTalkField(cols, artRows) {
    var age = frameTick - talkStartTick;
    var lock = clamp(age / 12, 0, 1);   // 0 = static, 1 = clean signal ("acquire")
    var mid = (artRows * 4) / 2;
    var pxW = cols * 2, pxH = artRows * 4;
    var rows = [];
    for (var cy = 0; cy < artRows; cy++) {
      var line = '';
      for (var cx = 0; cx < cols; cx++) {
        var mask = 0;
        for (var i = 0; i < 8; i++) {
          var px = i % 2, py = (i / 2) | 0;
          var sx = cx * 2 + px, sy = cy * 4 + py;
          // layered voice-like waveform, symmetric about the centre line
          var amp = (Math.sin(sx * 0.5 + frameTick * 0.5)
                   + Math.sin(sx * 0.17 - frameTick * 0.31) * 0.6
                   + Math.sin(sx * 0.9 + frameTick * 0.9) * 0.4);
          amp *= (0.45 + 0.55 * Math.abs(Math.sin(frameTick * 0.2)));
          var envelope = (1 - Math.abs((sx / pxW) - 0.5) * 1.3); // taper at edges
          var h = mid + amp * (pxH * 0.34) * envelope;
          var on = Math.abs(sy - h) < 2.2;
          // static melts away as the signal "locks"
          if (Math.random() > lock && Math.random() > 0.6) on = !on;
          if (on) mask |= DOT[i];
        }
        line += String.fromCharCode(0x2800 + mask);
      }
      rows.push(line);
    }
    return rows.join('\n');
  }

  // Compact live telemetry readout under the field.
  function readout(sig) {
    var wx = sig.weather || {};
    var parts = [];
    if (typeof wx.temp === 'number') parts.push(Math.round(wx.temp) + '°');
    if (typeof wx.windMph === 'number') parts.push('WND ' + Math.round(wx.windMph));
    if (typeof wx.humidity === 'number') parts.push('HUM ' + Math.round(wx.humidity) + '%');
    var l1 = parts.length ? parts.join('  ') : 'ACQUIRING...';

    var l2parts = [];
    if (sig.market && sig.market.btc && typeof sig.market.btc.change === 'number') {
      var ch = sig.market.btc.change;
      l2parts.push('{' + (ch >= 0 ? 'green' : 'red') + '-fg}BTC ' + (ch >= 0 ? '+' : '') + ch.toFixed(1) + '%{/}');
    }
    if (sig.seismic && typeof sig.seismic.mag === 'number') l2parts.push('SEIS M' + sig.seismic.mag.toFixed(1));
    if (sig.radar && typeof sig.radar.count === 'number') l2parts.push('AIR ' + sig.radar.count);
    return { l1: l1, l2: l2parts.join('  ') };
  }

  function buildFrame() {
    var sig = store.getSignals() || {};
    maybeArmShock(sig);

    var dims = innerDims();
    var artRows = clamp(dims.rows - 4, 4, 40); // reserve 4 rows for the readout
    var theme = SPEAKER_THEME[activeSpeaker] || SPEAKER_THEME.alex;

    var fieldColor, borderColor, statusLine, art;
    if (talking) {
      fieldColor = theme.color;
      borderColor = theme.color;
      art = buildTalkField(dims.cols, artRows);
      statusLine = '{' + theme.color + '-fg}● ' + theme.label + ' ON AIR{/}';
    } else {
      var wx = sig.weather || {};
      fieldColor = tempColor(typeof wx.temp === 'number' ? wx.temp : null);
      borderColor = moodColor(sig, fieldColor);
      // gentle chromesthesia breath on the idle border
      if (Math.sin(frameTick * 0.08) < -0.6) borderColor = 'white';
      art = buildIdleField(dims.cols, artRows, sig);
      var ro = readout(sig);
      statusLine = '{white-fg}' + ro.l1 + '{/}\n' + (ro.l2 || '{gray-fg}standby{/}');
    }

    signalBox.style.fg = fieldColor;
    signalBox.style.border.fg = borderColor;

    signalBox.setContent('\n' + art + '\n\n' + statusLine);
  }

  function startLoop() {
    if (animationTimer) clearInterval(animationTimer);
    animationTimer = setInterval(function () {
      frameTick += 1;
      try { buildFrame(); } catch (_) {}
      screen.render();
    }, talking ? 70 : 110);
  }

  function setSpeaker(name) {
    activeSpeaker = SPEAKER_THEME[name] ? name : 'alex';
    try { buildFrame(); } catch (_) {}
  }

  function setTalking(state) {
    var was = talking;
    talking = !!state;
    if (talking && !was) talkStartTick = frameTick; // arm the "signal acquire"
    try { buildFrame(); } catch (_) {}
    startLoop();
  }

  function reset() {
    activeSpeaker = 'alex';
    talking = false;
    frameTick = 0;
    startLoop();
  }

  function destroy() {
    if (animationTimer) clearInterval(animationTimer);
  }

  buildFrame();
  startLoop();

  return { setSpeaker: setSpeaker, setTalking: setTalking, reset: reset, destroy: destroy };
}

module.exports = createAvatarAnimationModule;
