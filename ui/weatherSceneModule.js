// =============================================================================
// LIVE SKY — weatherSceneModule.js
// A single braille animation that runs the WHOLE TIME and morphs to the live
// weather + day/night via a simple logic tree. No talking head, no idle-mode
// menu — one delightful, low-cost scene that always tells you, at a glance,
// what it's doing outside in Clermont right now.
//
// Design goals (per the owner):
//   - runs continuously, never "off"
//   - changes dynamically with day/night + weather_code
//   - super simple + clearly readable as a weather condition
//   - LIGHT: bounded particle counts, ~8 fps, one small braille canvas — it
//     must never bog the dashboard down.
//
// Data: store.signals.weather (published by weatherVoiceModule) →
//   { temp, windMph, code (WMO), isDay (0/1), ... }. Everything is null-safe:
//   a missing signal falls back to a calm "calibrating" scene, never a crash.
// =============================================================================

const blessed = require('blessed');
const store = require('../core/store');
const { createBrailleCanvas } = require('./brailleCanvas');

// --- LOGIC TREE: WMO weather_code (+ day flag) -> a scene descriptor ----------
// open-meteo weather_code reference:
//   0 clear · 1,2 mainly/partly · 3 overcast · 45,48 fog · 51-57 drizzle
//   61-67 rain · 71-77/85,86 snow · 80-82 rain showers · 95-99 thunderstorm
function classify(weather) {
  if (!weather || typeof weather.code !== 'number') {
    return { key: 'calib', name: 'CALIBRATING', glyph: '∴', color: 'gray', day: true };
  }
  const code = weather.code;
  const day = weather.isDay !== 0;
  if (code >= 95) return { key: 'storm',    name: 'THUNDERSTORM',  glyph: '⚡', color: 'yellow', day, intensity: 1 };
  if (code >= 80) return { key: 'rain',     name: 'RAIN SHOWERS',  glyph: '☂', color: 'cyan',   day, intensity: code >= 82 ? 1 : 0.65 };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86)
                  return { key: 'snow',     name: 'SNOW',          glyph: '❄', color: 'white',  day };
  if (code >= 61) return { key: 'rain',     name: 'RAIN',          glyph: '☂', color: 'cyan',   day, intensity: code >= 65 ? 1 : code >= 63 ? 0.7 : 0.45 };
  if (code >= 51) return { key: 'rain',     name: 'DRIZZLE',       glyph: '☂', color: 'cyan',   day, intensity: 0.3 };
  if (code === 45 || code === 48)
                  return { key: 'fog',      name: 'FOG',           glyph: '≡', color: 'gray',   day };
  if (code === 3) return { key: 'overcast', name: 'OVERCAST',      glyph: '☁', color: 'white',  day };
  if (code === 1 || code === 2)
                  return { key: 'partly',   name: 'PARTLY CLOUDY', glyph: day ? '⛅' : '☁', color: day ? 'yellow' : 'white', day };
  return            { key: 'clear',    name: day ? 'CLEAR' : 'CLEAR NIGHT', glyph: day ? '☀' : '☾', color: day ? 'yellow' : 'white', day };
}

function createWeatherSceneModule(parentBox, screen) {
  const skyBox = blessed.box({
    parent: parentBox,
    top: 0, left: 0, width: '34%', height: '100%',
    tags: true, wrap: false,
    border: { type: 'line' },
    label: ' CLERMONT SKY ',
    style: { fg: 'cyan', border: { fg: 'cyan' }, bg: 'black' },
    content: ''
  });

  let canvas = null, pw = 0, ph = 0, cols = 0, rows = 0;
  let frame = 0;
  let sceneKey = null;     // current scene key; particles rebuild when it changes
  let parts = null;        // particle sets for the active scene
  let flashUntil = -1;     // lightning flash frame window
  let nextBolt = 18;       // frames until next lightning bolt (~2s, then random)
  let timer = null;

  // A tiny seeded RNG so star/cloud layouts are STABLE between rebuilds (no
  // per-frame jitter that reads as noise). Deterministic given an index.
  function rnd(seed) {
    const x = Math.sin(seed * 99.13 + 7.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function ensureCanvas() {
    const c = Math.max(8, (skyBox.width || 18) - 3);
    // height-4 leaves room for the weather label line below the canvas without
    // clipping it (content = canvasRows + 1 label line <= inner height).
    const r = Math.max(8, (skyBox.height || 24) - 4);
    if (!canvas || c !== cols || r !== rows) {
      cols = c; rows = r; pw = c * 2; ph = r * 4;
      canvas = createBrailleCanvas(pw, ph);
      parts = null; // force rebuild at new size
    }
  }

  // Build the particle sets for a scene. Counts are bounded relative to canvas
  // size so it stays light on any terminal.
  function buildParts(scene) {
    const p = { clouds: [], drops: [], stars: [], flakes: [], fog: [] };

    const wantClouds =
      ['partly', 'overcast', 'fog', 'rain', 'storm', 'snow'].includes(scene.key);
    if (wantClouds) {
      const n = scene.key === 'partly' ? 2 : 3;
      for (let i = 0; i < n; i++) {
        p.clouds.push({
          x: rnd(i + 1) * pw,
          y: ph * (0.12 + rnd(i + 9) * 0.22),
          scale: 0.7 + rnd(i + 3) * 0.6,
          speed: 0.10 + rnd(i + 5) * 0.18
        });
      }
    }

    // Stars at night for clear AND partly skies.
    if (!scene.day && (scene.key === 'clear' || scene.key === 'partly')) {
      const n = Math.min(18, Math.round(cols * 0.7));
      for (let i = 0; i < n; i++) {
        p.stars.push({ x: rnd(i + 2) * pw, y: rnd(i + 40) * ph * 0.7, ph: rnd(i + 13) * 6.28 });
      }
    }

    if (scene.key === 'rain' || scene.key === 'storm') {
      const base = scene.key === 'storm' ? 0.9 : (scene.intensity || 0.6);
      const n = Math.min(40, Math.round(cols * base));
      for (let i = 0; i < n; i++) {
        p.drops.push({
          x: rnd(i + 1) * pw,
          y: rnd(i + 50) * ph,
          len: 3 + Math.round(rnd(i + 7) * 4),
          speed: 4 + rnd(i + 11) * 4
        });
      }
    }

    if (scene.key === 'snow') {
      const n = Math.min(28, Math.round(cols * 0.7));
      for (let i = 0; i < n; i++) {
        p.flakes.push({
          x: rnd(i + 1) * pw,
          y: rnd(i + 60) * ph,
          drift: rnd(i + 17) * 6.28,
          speed: 0.7 + rnd(i + 23) * 0.8
        });
      }
    }

    if (scene.key === 'fog') {
      const n = Math.min(7, Math.round(rows * 0.4));
      for (let i = 0; i < n; i++) {
        p.fog.push({ y: (i + 0.5) * (ph / (n + 0.5)), dir: i % 2 ? 1 : -1, off: rnd(i + 1) * pw });
      }
    }

    return p;
  }

  // --- element painters ------------------------------------------------------
  function paintSun(t) {
    const cx = pw * 0.5, cy = ph * 0.26, r = Math.max(3, Math.min(pw, ph) * 0.11);
    canvas.fillEllipse(cx, cy, r, r, 1);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + t * 0.02;
      const r0 = r + 2, r1 = r + 2 + (3 + 2 * Math.sin(t * 0.15 + i));
      canvas.line(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0,
                  cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, 0.9);
    }
  }

  function paintMoon() {
    const cx = pw * 0.56, cy = ph * 0.24, r = Math.max(3, Math.min(pw, ph) * 0.11);
    const sx = cx + r * 0.5, sr = r * 0.95; // shadow circle for the crescent
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        const inMoon = x * x + y * y <= r * r;
        const dx = (cx + x) - sx, dy = y;
        const inShadow = dx * dx + dy * dy <= sr * sr;
        if (inMoon && !inShadow) canvas.set(cx + x, cy + y, 1);
      }
    }
  }

  function paintStars(t) {
    for (const s of parts.stars) {
      const v = 0.45 + 0.55 * Math.abs(Math.sin(t * 0.08 + s.ph));
      canvas.splat(s.x, s.y, v, 0);
    }
  }

  function paintCloud(c, t, v) {
    const cx = (c.x + t * c.speed) % (pw + 20) - 10;
    const rx = 6 * c.scale, ry = 2.4 * c.scale;
    canvas.fillEllipse(cx, c.y, rx, ry, v);
    canvas.fillEllipse(cx - rx * 0.6, c.y + ry * 0.4, rx * 0.6, ry * 0.7, v);
    canvas.fillEllipse(cx + rx * 0.6, c.y + ry * 0.4, rx * 0.7, ry * 0.8, v);
    canvas.fillEllipse(cx + rx * 0.1, c.y - ry * 0.5, rx * 0.6, ry * 0.7, v);
    return cx;
  }

  function paintRain(t, windMph) {
    const tilt = Math.max(-2, Math.min(2, (windMph || 0) / 12));
    for (const d of parts.drops) {
      d.y += d.speed;
      d.x += tilt;
      if (d.y > ph) { d.y = -d.len; d.x = rnd(d.y + frame) * pw; }
      if (d.x > pw) d.x -= pw; if (d.x < 0) d.x += pw;
      canvas.line(d.x, d.y, d.x + tilt, d.y + d.len, 0.85);
    }
  }

  function paintSnow(t) {
    for (const f of parts.flakes) {
      f.y += f.speed;
      if (f.y > ph) { f.y = -1; }
      const x = (f.x + Math.sin(t * 0.05 + f.drift) * 3 + pw) % pw;
      canvas.splat(x, f.y, 0.9, 0);
    }
  }

  function paintFog(t) {
    for (const b of parts.fog) {
      const shift = (b.off + t * 0.4 * b.dir);
      for (let x = 0; x < pw; x += 4) {
        const on = ((x + Math.floor(shift)) % 8) < 4;
        if (on) canvas.set(x, b.y + Math.round(Math.sin((x + shift) * 0.1)), 0.7);
      }
    }
  }

  function paintBolt(t) {
    // jagged vertical bolt from a cloud zone to the ground
    let x = pw * (0.35 + rnd(frame) * 0.3);
    let y = ph * 0.3;
    while (y < ph * 0.85) {
      const nx = x + (rnd(y + frame) - 0.5) * 8;
      const ny = y + 4 + rnd(y) * 3;
      canvas.line(x, y, nx, ny, 1);
      x = nx; y = ny;
    }
  }

  function buildFrame() {
    ensureCanvas();
    const weather = (store.getSignals() || {}).weather || null;
    const scene = classify(weather);

    // Rebuild particles when the scene OR the day/night flag changes — clear-day
    // and clear-night share key 'clear' but need different particle sets (stars).
    const fullKey = scene.key + (scene.day ? 'D' : 'N');
    if (fullKey !== sceneKey || !parts) {
      sceneKey = fullKey;
      parts = buildParts(scene);
    }

    canvas.clear();
    const t = frame;

    switch (scene.key) {
      case 'clear':
        if (scene.day) paintSun(t);
        else { paintStars(t); paintMoon(); }
        break;
      case 'partly':
        if (scene.day) paintSun(t); else { paintStars(t); paintMoon(); }
        parts.clouds.forEach(c => paintCloud(c, t, 0.8));
        break;
      case 'overcast':
        parts.clouds.forEach(c => paintCloud(c, t, 0.85));
        break;
      case 'fog':
        parts.clouds.forEach(c => paintCloud(c, t, 0.5));
        paintFog(t);
        break;
      case 'rain':
        parts.clouds.forEach(c => paintCloud(c, t, 0.85));
        paintRain(t, weather && weather.windMph);
        break;
      case 'storm':
        parts.clouds.forEach(c => paintCloud(c, t, 0.9));
        paintRain(t, weather && weather.windMph);
        if (frame >= nextBolt) { flashUntil = frame + 2; nextBolt = frame + 40 + Math.floor(rnd(frame) * 60); }
        if (frame <= flashUntil) paintBolt(t);
        break;
      case 'snow':
        parts.clouds.forEach(c => paintCloud(c, t, 0.7));
        paintSnow(t);
        break;
      default: // calibrating — a calm scanning sweep until the first weather sync
        {
          const cy = ph * 0.5;
          const x = (t * 2) % pw;
          canvas.line(x, cy - 6, x, cy + 6, 0.8);
          canvas.splat(pw * 0.5, cy, 0.6, 1);
        }
    }

    // colour: scene colour, but a white flash on a lightning frame
    let color = scene.color;
    if (scene.key === 'storm' && frame <= flashUntil) color = 'white';
    skyBox.style.fg = color;
    skyBox.style.border.fg = color;

    // ground line for a sense of place (skip for clear night so stars own it)
    if (scene.key !== 'clear' || scene.day) {
      for (let x = 0; x < pw; x += 2) canvas.set(x, ph - 1, 0.5);
    }

    // Day/night is shown visually (sun vs moon+stars), so it's left out of the
    // label text — that also keeps the label safely under the panel width even
    // for the longest name + a 3-digit temperature.
    const tempStr = weather && typeof weather.temp === 'number' ? `  ${Math.round(weather.temp)}°F` : '';
    const label = `{${color}-fg}${scene.glyph} ${scene.name}${tempStr}{/}`;

    skyBox.setContent(canvas.toBraille(0.18) + '\n' + label);
  }

  function startLoop() {
    if (timer) clearInterval(timer);
    // ~8 fps — deliberately gentle; this animation must never be the thing that
    // makes the dashboard feel heavy.
    timer = setInterval(() => {
      frame += 1;
      try { buildFrame(); } catch (_) { /* skip a bad frame, keep the loop alive */ }
      screen.render();
    }, 120);
  }

  function destroy() { if (timer) clearInterval(timer); }

  buildFrame();
  startLoop();

  // The scene is fully autonomous (weather + clock drive it), so the old
  // avatar verbs are no-ops kept only for interface compatibility with the
  // transcript/voice modules.
  return {
    setSpeaker() {},
    setTalking() {},
    reset() {},
    destroy
  };
}

module.exports = createWeatherSceneModule;
