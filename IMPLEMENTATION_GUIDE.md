# WeatherDash Refactoring: Complete Implementation Guide

## 📋 Overview

This guide walks you through **Phase 0: Stabilization & Cleanup** — the critical foundational work that unblocks all future aesthetic upgrades. The goal is to replace isolated `setInterval` loops with a central render engine, eliminate duplicate code, and establish a service-based architecture.

**Expected Timeline:** 6-8 hours of implementation  
**Difficulty:** Intermediate  
**Risk Level:** Low (modular changes with clear rollback points)

---

## 🎯 Phase 0 Goals

1. **Create a central game loop** (`core/engine.js`) that ticks at 20fps (50ms intervals)
2. **Consolidate avatar modules** into one unified `ui/avatarCompanion.js`
3. **Extract API fetching** into a `services/` directory
4. **Implement a module registry** so all UI components register themselves with the engine
5. **Remove duplicate setInterval calls** from all UI modules
6. **Update `app.js`** to use the new engine

**Why This Matters:**
- Fixes terminal flickering (too many render calls)
- Reduces CPU usage (centralized loop instead of 15+ timers)
- Makes animations smooth and synchronized
- Unlocks data-binding for reactive visuals
- Creates a clean foundation for Phase 1–3 work

---

## 📁 Directory Structure After Phase 0

```
weatherDash/
├── app.js                          # Entry point (simplified)
├── core/
│   ├── engine.js                   # ✨ NEW: Central game loop
│   ├── store.js                    # (already exists, no changes needed)
│   └── audio.js                    # ✨ NEW: Audio/SFX wrapper (optional for Phase 0)
├── services/
│   ├── weather.js                  # ✨ NEW: Open-Meteo API wrapper
│   ├── opensky.js                  # ✨ NEW: OpenSky API wrapper
│   ├── seismic.js                  # ✨ NEW: USGS API wrapper
│   ├── alerts.js                   # ✨ NEW: NWS Alerts wrapper
│   ├── market.js                   # ✨ NEW: CoinGecko API wrapper
│   └── radio.js                    # ✨ NEW: Radio/Music wrapper
├── ui/
│   ├── avatarCompanion.js          # ✨ NEW: Merged avatar modules
│   ├── floridaMap.js               # (refactored to use engine)
│   ├── clockModule.js              # (refactored to use engine)
│   ├── radarModule.js              # (refactored to use engine)
│   ├── radioModule.js              # (refactored to use engine)
│   ├── marketModule.js             # (refactored to use engine)
│   ├── seismicModule.js            # (refactored to use engine)
│   ├── alertsModule.js             # (refactored to use engine)
│   ├── auxiliaryModule.js          # (possibly removed/simplified)
│   ├── avatarAnimationModule.js    # ❌ DELETE (merged into avatarCompanion)
│   └── avatarTranscriptModule.js   # ❌ DELETE (merged into avatarCompanion)
├── package.json                    # (no changes)
├── .env                            # (for API keys)
└── IMPLEMENTATION_GUIDE.md         # This file
```

---

## 🔧 Implementation Steps

### **STEP 1: Create the Central Engine** (1 hour)

**File:** `core/engine.js`

This is the **heartbeat** of the dashboard. Instead of every module managing its own render loop, they all report to the engine.

**What it does:**
- Ticks at 20fps (50ms)
- Calls `.tick()` on all registered modules
- Calls `.getData()` on data-fetching modules every N ticks
- Calls `screen.render()` **exactly once per frame**

**Terminal Commands:**
```bash
cd ~/weatherDash
# Create the new file
touch core/engine.js
# Edit it (or paste the full code below)
```

**Create/paste this file:**

```javascript
// core/engine.js
// =========================================================
// CENTRAL GAME ENGINE (The Heartbeat)
// =========================================================
// All UI modules tick here at a fixed 20fps (50ms intervals).
// This replaces the scattered setInterval() calls and ensures
// the terminal renders exactly ONCE per frame.
// =========================================================

const TICK_RATE = 50; // milliseconds (20fps)
const MAX_MODULE_TICK_TIME = 10; // warn if a module takes >10ms

class GameEngine {
  constructor(screen) {
    this.screen = screen;
    this.modules = [];
    this.frameCount = 0;
    this.lastRenderTime = 0;
    this.isRunning = false;
    this.tickListeners = []; // For data fetchers
  }

  /**
   * Register a UI module with the engine.
   * Module interface:
   * {
   *   name: string (for debugging),
   *   tick: function() (called every frame, should NOT call screen.render()),
   *   getData: function() (optional, called every N frames for API fetches),
   *   destroy: function() (optional, cleanup)
   * }
   */
  registerModule(module) {
    if (!module || !module.name || typeof module.tick !== 'function') {
      console.error('Invalid module:', module);
      return;
    }
    this.modules.push(module);
    console.log(`[ENGINE] Registered module: ${module.name}`);
  }

  /**
   * Called from a UI module whenever it needs to fetch data.
   * Pass an async function that will be awaited.
   */
  onDataFetch(asyncFn) {
    this.tickListeners.push(asyncFn);
  }

  /**
   * The main loop. Called recursively via setImmediate.
   */
  tick(now) {
    if (!this.isRunning) return;

    const deltaTime = now - this.lastRenderTime;

    // Only tick if TICK_RATE milliseconds have passed
    if (deltaTime >= TICK_RATE) {
      const tickStartTime = Date.now();

      try {
        // 1. Tick all modules (they update their internal state)
        for (const module of this.modules) {
          const moduleStartTime = Date.now();
          if (typeof module.tick === 'function') {
            module.tick(this.frameCount);
          }
          const moduleTickTime = Date.now() - moduleStartTime;

          // Warn if module took too long
          if (moduleTickTime > MAX_MODULE_TICK_TIME) {
            console.warn(
              `[ENGINE] Module '${module.name}' took ${moduleTickTime}ms (exceed ${MAX_MODULE_TICK_TIME}ms)`
            );
          }
        }

        // 2. Periodically fetch data (every 20 frames = ~1 second at 20fps)
        if (this.frameCount % 20 === 0) {
          for (const listener of this.tickListeners) {
            if (typeof listener === 'function') {
              try {
                listener(this.frameCount);
              } catch (e) {
                console.error('[ENGINE] Data fetch error:', e.message);
              }
            }
          }
        }

        // 3. Render the screen ONCE per frame
        this.screen.render();

        this.lastRenderTime = now;
        this.frameCount += 1;
      } catch (error) {
        console.error('[ENGINE] Fatal tick error:', error);
      }
    }

    // Schedule next tick
    setImmediate((nextNow) => this.tick(nextNow), Date.now());
  }

  /**
   * Start the engine.
   */
  start() {
    if (this.isRunning) return;
    console.log('[ENGINE] Starting at 20fps (50ms tick)...');
    this.isRunning = true;
    this.lastRenderTime = Date.now();
    setImmediate((now) => this.tick(now), Date.now());
  }

  /**
   * Stop the engine and clean up.
   */
  stop() {
    console.log('[ENGINE] Stopping...');
    this.isRunning = false;
    for (const module of this.modules) {
      if (typeof module.destroy === 'function') {
        module.destroy();
      }
    }
    this.modules = [];
    this.tickListeners = [];
  }

  /**
   * Get frame counter (useful for animations).
   */
  getFrameCount() {
    return this.frameCount;
  }

  /**
   * Get uptime in seconds.
   */
  getUptimeSeconds() {
    return Math.floor((Date.now() - this.lastRenderTime) / 1000);
  }

  /**
   * Debug: Print engine stats
   */
  printStats() {
    console.log(`
[ENGINE STATS]
  Frames: ${this.frameCount}
  Modules: ${this.modules.length}
  Running: ${this.isRunning}
  Uptime: ${this.getUptimeSeconds()}s
    `);
  }
}

module.exports = GameEngine;
```

**Verification:**
```bash
node -c core/engine.js  # Syntax check (no output = good)
```

---

### **STEP 2: Create the Unified Avatar Companion** (1.5 hours)

**File:** `ui/avatarCompanion.js`

Currently you have two almost-identical files:
- `avatarAnimationModule.js` (the braille waves)
- `avatarTranscriptModule.js` (the text output)

We're merging them into one robust module.

**Terminal Commands:**
```bash
cd ~/weatherDash
touch ui/avatarCompanion.js
```

**Create/paste this file:**

```javascript
// ui/avatarCompanion.js
// =========================================================
// UNIFIED AVATAR COMPANION MODULE
// Merges animation + transcript rendering into one cohesive UI
// Controlled by the central engine, not its own setInterval
// =========================================================

const blessed = require('blessed');

class AvatarCompanion {
  constructor(parentBox, screen) {
    this.parentBox = parentBox;
    this.screen = screen;
    this.name = 'AvatarCompanion';

    // State
    this.activeSpeaker = 'alex';
    this.isTalking = false;
    this.frameTick = 0;
    this.currentTranscript = '';
    this.speechActive = false;
    this.typingIndex = 0;
    this.typingText = '';
    this.typingCharsPerTick = 0;
    this.isTyping = false;

    // Animation data
    this.activeChars = ['', '⠂', '', '⠐', '⠠', '⢀', '⣀', '⣄', '⣤', '⣶', '⣿'];

    // Create sub-boxes
    this._createBoxes();

    this._buildFrame();
    this._initialized = true;
  }

  _createBoxes() {
    // Signal/Animation Box (left 34%)
    this.signalBox = blessed.box({
      parent: this.parentBox,
      top: 0,
      left: 0,
      width: '34%',
      height: '100%',
      tags: true,
      border: { type: 'line' },
      label: ' SIGNAL CORE ',
      valign: 'middle',
      align: 'center',
      style: {
        fg: 'cyan',
        border: { fg: 'cyan' },
        bg: 'black'
      },
      content: ''
    });

    // Transcript Box (right 66%)
    this.transcriptBox = blessed.box({
      parent: this.parentBox,
      top: 0,
      left: '34%',
      width: '66%',
      height: '100%',
      tags: true,
      border: { type: 'line' },
      label: ' LIVE TRANSCRIPT ',
      scrollable: true,
      alwaysScroll: true,
      keys: false,
      mouse: false,
      scrollbar: {
        ch: ' ',
        inverse: true
      },
      style: {
        fg: 'white',
        border: { fg: 'cyan' },
        bg: 'black',
        scrollbar: {
          bg: 'cyan'
        }
      },
      content: '{gray-fg}Awaiting voice traffic...{/gray-fg}'
    });
  }

  /**
   * Called by the engine every frame (50ms = 20fps)
   */
  tick(frameCount) {
    this.frameTick = frameCount;

    // Update typing progress if active
    if (this.isTyping && this.typingIndex < this.typingText.length) {
      const newIndex = Math.min(
        this.typingIndex + this.typingCharsPerTick,
        this.typingText.length
      );
      this.currentTranscript += this.typingText.substring(this.typingIndex, newIndex);
      this.typingIndex = newIndex;

      if (this.typingIndex >= this.typingText.length) {
        this.isTyping = false;
        this.currentTranscript += '\n\n';
      }
    }

    this._buildFrame();
  }

  _getTheme(name) {
    if (name === 'samantha') {
      return { color: 'magenta', tag: 'magenta-fg', text: 'SAMANTHA CHANNEL' };
    }
    return { color: 'cyan', tag: 'cyan-fg', text: 'ALEX CHANNEL' };
  }

  _getGlitchText(text) {
    if (this.isTalking || Math.random() > 0.15) return text;
    const chars = text.split('');
    const glitchIdx = Math.floor(Math.random() * chars.length);
    chars[glitchIdx] = Math.random() > 0.5 ? '_' : '█';
    return chars.join('');
  }

  _buildSignalGrid(widthChars, heightRows) {
    if (!this.isTalking) {
      // Idle mode: breathing, rotating 3D wave
      const rows = [];
      const time = this.frameTick * 0.12;
      const breathe = 0.75 + 0.25 * Math.sin(this.frameTick * 0.08);

      for (let cy = 0; cy < heightRows; cy++) {
        let line = '';
        for (let cx = 0; cx < widthChars; cx++) {
          let mask = 0;
          for (let py = 0; py < 4; py++) {
            for (let px = 0; px < 2; px++) {
              const sx = cx * 2 + px;
              const sy = cy * 4 + py;
              const dx = (sx - widthChars) / widthChars;
              const dy = (sy - heightRows * 2) / (heightRows * 2);
              const dist = Math.sqrt(dx * dx + dy * dy);
              const angle = Math.atan2(dy, dx) + time * 0.8;

              let val = 0.6 + Math.sin(dist * 10.0 - time * 2.5) * 0.4;
              val += Math.cos(angle * 4.0 + time) * 0.3;

              if (val * breathe > 0.55) {
                const dotMap = [0x1, 0x8, 0x2, 0x10, 0x4, 0x20, 0x40, 0x80];
                mask |= dotMap[py * 2 + px];
              }
            }
          }
          line += String.fromCharCode(0x2800 + mask);
        }
        rows.push(line);
      }
      return rows.join('\n');
    }

    // Active/Talking mode: high-energy waves
    const rows = [];
    for (let y = 0; y < heightRows; y++) {
      let line = '';
      for (let x = 0; x < widthChars; x++) {
        let wave =
          Math.sin(x * 0.6 + this.frameTick * 0.5) +
          Math.cos(y * 1.2 + this.frameTick * 0.3);
        if (this.isTalking) {
          wave += Math.sin(this.frameTick * 1.2 + x * 0.8) * 1.5;
        }
        line += this.activeChars[
          Math.max(0, Math.min(Math.floor((wave + 4) * 1.2), this.activeChars.length - 1))
        ];
      }
      rows.push(line);
    }
    return rows.join('\n');
  }

  _buildFrame() {
    const theme = this._getTheme(this.activeSpeaker);
    const glitchedSource = this._getGlitchText(theme.text);

    // Chromesthesia pulse
    if (!this.isTalking) {
      const glow = Math.sin(this.frameTick * 0.1);
      this.signalBox.style.fg = glow > 0 ? theme.color : 'white';
      this.signalBox.style.border.fg = glow > 0 ? theme.color : 'white';
    } else {
      this.signalBox.style.fg = theme.color;
      this.signalBox.style.border.fg = theme.color;
    }

    const signalArt = this._buildSignalGrid(14, 16);

    const signalContent = `\n${signalArt}\n
{white-fg}SOURCE:{/white-fg}
{${theme.tag}}${glitchedSource}{/${theme.tag}}

{white-fg}STATUS:{/white-fg}
${this.isTalking ? '{green-fg}VOICE ACTIVE{/green-fg}' : '{gray-fg}QUANTUM FLUX{/gray-fg}'}`;

    this.signalBox.setContent(signalContent);

    // Transcript rendering
    let transcriptContent = this.currentTranscript;
    if (!transcriptContent.trim()) {
      transcriptContent = '{gray-fg}Awaiting voice traffic...{/gray-fg}';
    }

    if (this.isTyping) {
      transcriptContent += '{green-fg}Transcribing live audio...{/green-fg}';
    } else if (this.speechActive) {
      transcriptContent += '{gray-fg}Voice still active...{/gray-fg}';
    } else if (this.currentTranscript.trim()) {
      transcriptContent += '{gray-fg}Segment complete.{/gray-fg}';
    }

    this.transcriptBox.setContent(transcriptContent);
    this.transcriptBox.setScrollPerc(100);
  }

  // =====================================================
  // PUBLIC API
  // =====================================================

  setSpeaker(name) {
    this.activeSpeaker = name === 'samantha' ? 'samantha' : 'alex';
  }

  setTalking(state) {
    this.isTalking = !!state;
  }

  setSpeechActive(state) {
    this.speechActive = !!state;
    this.setTalking(state);
  }

  clearTranscriptForNewSession() {
    if (this.isTyping) {
      this.isTyping = false;
      this.typingIndex = 0;
      this.typingText = '';
    }

    this.speechActive = false;
    this.currentTranscript = '';
    this.transcriptBox.setContent('{yellow-fg}--- FEED CLEARED / NEW BRIEFING ---{/yellow-fg}');
    this.transcriptBox.setScrollPerc(100);

    setTimeout(() => {
      this.currentTranscript = this._getTimeStampLine('BROADCAST START:') + '\n\n';
      this._buildFrame();
    }, 350);
  }

  beginSegment(speakerName, title) {
    this.setSpeaker(speakerName);

    if (!this.currentTranscript.trim()) {
      this.currentTranscript = this._getTimeStampLine('BROADCAST START:') + '\n\n';
    }

    this.currentTranscript += `{bold}${title}{/bold}\n`;
    this.currentTranscript += `{${
      speakerName === 'samantha' ? 'magenta' : 'cyan'
    }-fg}[${speakerName.toUpperCase()}]{/} `;
  }

  typeTextSynced(text, estimatedDurationMs, done) {
    if (this.isTyping) {
      this.isTyping = false;
      this.typingIndex = 0;
    }

    const source = String(text || '');

    if (!source.length) {
      if (typeof done === 'function') done();
      return;
    }

    const minDuration = 1200;
    const duration = Math.max(minDuration, Number(estimatedDurationMs) || minDuration);

    // Calculate chars per frame (50ms frame = 0.05s)
    const frameMs = 50;
    const totalFrames = Math.ceil(duration / frameMs);
    this.typingCharsPerTick = Math.max(1, Math.ceil(source.length / totalFrames));

    this.typingText = source;
    this.typingIndex = 0;
    this.isTyping = true;

    // Schedule completion callback
    setTimeout(() => {
      if (this.isTyping) {
        this.isTyping = false;
      }
      if (typeof done === 'function') done();
    }, duration);
  }

  finishTypingNow() {
    if (this.isTyping) {
      this.currentTranscript += this.typingText.substring(this.typingIndex);
      this.isTyping = false;
      this.typingIndex = 0;
      this.currentTranscript += '\n\n';
    }

    this.speechActive = false;
    this.isTalking = false;
  }

  endBroadcast() {
    this.speechActive = false;
    this.isTalking = false;
    this.currentTranscript += this._getTimeStampLine('BROADCAST END:');
  }

  abortTyping() {
    if (this.isTyping) {
      this.isTyping = false;
      this.typingIndex = 0;
    }

    this.speechActive = false;
    this.isTalking = false;
    this.currentTranscript += '{red-fg}\n\nTRANSMISSION INTERRUPTED.{/red-fg}';
  }

  resetToIdle() {
    this.abortTyping();
    this.currentTranscript = '';
    this.activeSpeaker = 'alex';
    this.isTalking = false;
    this.speechActive = false;
    this.frameTick = 0;
  }

  destroy() {
    // Cleanup handled by blessed
  }

  _getTimeStampLine(prefix) {
    const now = new Date();
    return `{blue-fg}${prefix} ${now.toLocaleTimeString()}{/blue-fg}`;
  }
}

module.exports = AvatarCompanion;
```

**Verification:**
```bash
node -c ui/avatarCompanion.js  # Syntax check
```

---

### **STEP 3: Create API Service Wrappers** (1.5 hours)

**Directory:** `services/`

Each API call gets its own module. This decouples data fetching from UI rendering.

**Terminal Commands:**
```bash
cd ~/weatherDash
mkdir -p services
touch services/weather.js
touch services/opensky.js
touch services/seismic.js
touch services/alerts.js
touch services/market.js
touch services/radio.js
```

---

#### **services/weather.js**

```javascript
// services/weather.js
// =========================================================
// WEATHER DATA SERVICE
// Wrapper for Open-Meteo API
// =========================================================

const https = require('https');

class WeatherService {
  constructor() {
    this.cache = {};
    this.lastFetch = 0;
    this.cacheDuration = 60000; // 60 seconds
  }

  /**
   * Fetch weather for a single city
   * Returns: { temp, feelsLike, high, low, windspeed, humidity, ... }
   */
  async fetchCity(cityName, lat, lon) {
    return new Promise((resolve, reject) => {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        `&current_weather=true` +
        `&hourly=relative_humidity_2m,dew_point_2m,apparent_temperature,precipitation_probability,pressure_msl,surface_pressure,cloud_cover,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
        `&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min` +
        `&timezone=America%2FNew_York&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch`;

      https
        .get(url, (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);

              if (!parsed.current_weather) {
                reject(new Error(`No weather data for ${cityName}`));
                return;
              }

              resolve({
                cityName,
                lat,
                lon,
                temp: Math.round(parsed.current_weather.temperature),
                feelsLike: Math.round(parsed.hourly.apparent_temperature[0] || 0),
                high: Math.round(parsed.daily.temperature_2m_max[0] || 0),
                low: Math.round(parsed.daily.temperature_2m_min[0] || 0),
                windspeed: Math.round(parsed.current_weather.windspeed || 0),
                winddir: Math.round(parsed.current_weather.winddirection || 0),
                gusts: Math.round(parsed.hourly.wind_gusts_10m[0] || 0),
                humidity: Math.round(parsed.hourly.relative_humidity_2m[0] || 0),
                dewpoint: Math.round(parsed.hourly.dew_point_2m[0] || 0),
                precipitation: Math.round(parsed.hourly.precipitation_probability[0] || 0),
                cloudcover: Math.round(parsed.hourly.cloud_cover[0] || 0),
                visibility: Math.round(parsed.hourly.visibility[0] || 0),
                pressure: Math.round(parsed.hourly.pressure_msl[0] || 0),
                sunrise: parsed.daily.sunrise[0] || '--',
                sunset: parsed.daily.sunset[0] || '--'
              });
            } catch (e) {
              reject(e);
            }
          });
        })
        .on('error', reject);
    });
  }

  /**
   * Fetch weather for multiple cities in parallel
   */
  async fetchMultipleCities(cities) {
    const promises = cities.map((city) => this.fetchCity(city.name, city.lat, city.lon));
    return Promise.allSettled(promises);
  }
}

module.exports = new WeatherService();
```

---

#### **services/seismic.js**

```javascript
// services/seismic.js
// =========================================================
// SEISMIC DATA SERVICE
// Wrapper for USGS Earthquake API
// =========================================================

const https = require('https');

class SeismicService {
  async fetchRecentEarthquakes(minMagnitude = 4.5) {
    return new Promise((resolve, reject) => {
      // USGS API: all earthquakes from the past 7 days with magnitude >= minMagnitude
      const url =
        `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/` +
        `${minMagnitude === 4.5 ? '4.5' : '2.5'}_week.geojson`;

      https
        .get(url, (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              const quakes = [];

              if (parsed.features) {
                parsed.features.slice(0, 10).forEach((feature) => {
                  const props = feature.properties || {};
                  const [lon, lat, depth] = feature.geometry?.coordinates || [0, 0, 0];

                  quakes.push({
                    magnitude: props.mag || 0,
                    depth: Math.round(depth),
                    lat: Math.round(lat * 100) / 100,
                    lon: Math.round(lon * 100) / 100,
                    location: props.place || 'Unknown',
                    time: new Date(props.time).toLocaleString(),
                    tsunami: props.tsunami ? 'YES' : 'NO'
                  });
                });
              }

              resolve(quakes);
            } catch (e) {
              reject(e);
            }
          });
        })
        .on('error', reject);
    });
  }
}

module.exports = new SeismicService();
```

---

#### **services/alerts.js**

```javascript
// services/alerts.js
// =========================================================
// WEATHER ALERTS SERVICE
// Wrapper for NWS Alerts API
// =========================================================

const https = require('https');

class AlertsService {
  async fetchAlertsForState(state = 'FL') {
    return new Promise((resolve, reject) => {
      // NWS API: Get all active alerts for a state
      const url = `https://api.weather.gov/alerts/active?area=${state}`;

      https
        .get(url, (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              const alerts = [];

              if (parsed.features) {
                parsed.features.slice(0, 5).forEach((feature) => {
                  const props = feature.properties || {};

                  alerts.push({
                    event: props.event || 'Unknown',
                    severity: props.severity || 'Unknown',
                    headline: props.headline || '',
                    description: props.description || '',
                    effective: new Date(props.effective).toLocaleTimeString(),
                    expires: new Date(props.expires).toLocaleTimeString()
                  });
                });
              }

              resolve(alerts);
            } catch (e) {
              reject(e);
            }
          });
        })
        .on('error', reject);
    });
  }
}

module.exports = new AlertsService();
```

---

#### **services/market.js**

```javascript
// services/market.js
// =========================================================
// MARKET DATA SERVICE
// Wrapper for CoinCap API (more stable than CoinGecko)
// =========================================================

const https = require('https');

class MarketService {
  async fetchCryptoPrices() {
    return new Promise((resolve, reject) => {
      // CoinCap API (free, no auth required)
      const url = `https://api.coincap.io/v2/assets?limit=5&sort=-marketCapUsd`;

      https
        .get(url, (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              const coins = [];

              if (parsed.data) {
                parsed.data.forEach((coin) => {
                  coins.push({
                    symbol: coin.symbol,
                    name: coin.name,
                    price: Math.round(parseFloat(coin.priceUsd) * 100) / 100,
                    change24h: Math.round(parseFloat(coin.changePercent24Hr) * 100) / 100,
                    marketCap: Math.round(parseFloat(coin.marketCapUsd) / 1e9 * 100) / 100
                  });
                });
              }

              resolve(coins);
            } catch (e) {
              reject(e);
            }
          });
        })
        .on('error', reject);
    });
  }
}

module.exports = new MarketService();
```

---

#### **services/opensky.js**

```javascript
// services/opensky.js
// =========================================================
// OPENSKY NETWORK SERVICE
// Wrapper for aircraft tracking
// =========================================================

const https = require('https');

class OpenSkyService {
  constructor() {
    this.username = process.env.OPENSKY_USERNAME || '';
    this.password = process.env.OPENSKY_PASSWORD || '';
  }

  async fetchAircraftInBounds(
    minLat = 25,
    maxLat = 31,
    minLon = -88,
    maxLon = -80
  ) {
    return new Promise((resolve, reject) => {
      const bounds = `${minLat},${maxLon},${maxLat},${minLon}`;
      let url = `https://opensky-network.org/api/states/all?lamin=${bounds}`;

      // Add auth if available
      if (this.username && this.password) {
        const auth = Buffer.from(`${this.username}:${this.password}`).toString('base64');
        url = `${url}`;
      }

      const options = {
        hostname: 'opensky-network.org',
        path: `/api/states/all?lamin=${bounds}`,
        method: 'GET'
      };

      if (this.username && this.password) {
        options.headers = {
          Authorization: `Basic ${Buffer.from(
            `${this.username}:${this.password}`
          ).toString('base64')}`
        };
      }

      https
        .get(options, (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              const aircraft = [];

              if (parsed.states) {
                parsed.states.slice(0, 15).forEach((state) => {
                  aircraft.push({
                    icao24: state[0],
                    callsign: state[1]?.trim() || 'UNKNOWN',
                    lat: state[6],
                    lon: state[5],
                    altitude: state[7],
                    velocity: Math.round(state[9] * 1.94384 || 0), // m/s to knots
                    heading: state[10] || 0
                  });
                });
              }

              resolve(aircraft);
            } catch (e) {
              reject(e);
            }
          });
        })
        .on('error', reject);
    });
  }
}

module.exports = new OpenSkyService();
```

---

#### **services/radio.js**

```javascript
// services/radio.js
// =========================================================
// RADIO / MUSIC SERVICE
// Wrapper for local VLC playback and audio control
// =========================================================

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

class RadioService {
  constructor() {
    this.vlcProcess = null;
    this.currentTrack = null;
    this.isPlaying = false;
    this.playlist = [];
    this.currentIndex = 0;
  }

  /**
   * Load playlist from music directory
   */
  loadPlaylist(musicDir = path.join(process.cwd(), 'music')) {
    try {
      const files = fs.readdirSync(musicDir);
      this.playlist = files
        .filter((f) => /\.(mp3|wav|m4a|flac)$/i.test(f))
        .map((f) => path.join(musicDir, f));

      console.log(`[RADIO] Loaded ${this.playlist.length} tracks`);
      return this.playlist;
    } catch (e) {
      console.error('[RADIO] Failed to load playlist:', e.message);
      return [];
    }
  }

  /**
   * Play current track via VLC
   */
  playCurrent() {
    if (this.playlist.length === 0) {
      console.warn('[RADIO] No tracks in playlist');
      return;
    }

    if (this.currentIndex >= this.playlist.length) {
      this.currentIndex = 0;
    }

    const trackPath = this.playlist[this.currentIndex];
    console.log(`[RADIO] Playing: ${path.basename(trackPath)}`);

    this.vlcProcess = spawn('open', ['-a', 'VLC', trackPath], {
      detached: true,
      stdio: 'ignore'
    });

    this.vlcProcess.unref();
    this.isPlaying = true;
    this.currentTrack = trackPath;
  }

  /**
   * Next track
   */
  nextTrack() {
    this.currentIndex = (this.currentIndex + 1) % this.playlist.length;
    this.playCurrent();
  }

  /**
   * Previous track
   */
  prevTrack() {
    this.currentIndex = Math.max(0, this.currentIndex - 1);
    if (this.currentIndex < 0) {
      this.currentIndex = this.playlist.length - 1;
    }
    this.playCurrent();
  }

  /**
   * Pause/resume
   */
  togglePause() {
    // VLC control via AppleScript (macOS-specific)
    const script = `tell application "VLC" to pause`;
    spawn('osascript', ['-e', script], { detached: true });
  }

  /**
   * Stop playback
   */
  stop() {
    const script = `tell application "VLC" to quit`;
    spawn('osascript', ['-e', script], { detached: true });
    this.isPlaying = false;
  }

  /**
   * Set volume (0-200)
   */
  setVolume(level) {
    // This requires VLC to be controlled via subprocess stdin (complex)
    // Simplified: use afplay for SFX instead
  }

  /**
   * Play SFX via afplay
   */
  playSFX(sfxPath) {
    spawn('afplay', [sfxPath], { detached: true, stdio: 'ignore' });
  }

  /**
   * Text-to-speech via macOS say
   */
  speak(text, voice = 'Alex', rate = 200) {
    return new Promise((resolve) => {
      const process = spawn('say', ['-v', voice, '-r', String(rate), text], {
        detached: true,
        stdio: 'ignore'
      });

      process.on('exit', () => {
        resolve();
      });

      process.unref();
    });
  }
}

module.exports = new RadioService();
```

**Verification:**
```bash
cd ~/weatherDash
node -c services/weather.js
node -c services/seismic.js
node -c services/alerts.js
node -c services/market.js
node -c services/opensky.js
node -c services/radio.js
```

---

### **STEP 4: Update package.json** (15 minutes)

Add optional dependencies for future enhancements:

```bash
cd ~/weatherDash
npm install --save suncalc dotenv
```

**Updated package.json:**

```json
{
  "name": "weatherDash",
  "version": "1.0.1",
  "main": "app.js",
  "scripts": {
    "start": "node app.js",
    "test": "echo \"Error: no test specified\" && exit 1"
  },
  "keywords": [],
  "author": "",
  "license": "ISC",
  "description": "Tactical Weather Command Center",
  "dependencies": {
    "axios": "^1.16.0",
    "blessed": "^0.1.81",
    "blessed-contrib": "^4.8.13",
    "dotenv": "^17.4.2",
    "drawille": "^2.0.2",
    "figlet": "^1.11.0",
    "suncalc": "^1.9.2"
  }
}
```

---

### **STEP 5: Create .env Template** (5 minutes)

**File:** `.env`

```bash
# OpenSky Network (optional, for aircraft tracking)
OPENSKY_USERNAME=
OPENSKY_PASSWORD=

# Music directory (relative to project root)
MUSIC_DIR=./music

# API rate limiting
WEATHER_FETCH_INTERVAL=600000
SEISMIC_FETCH_INTERVAL=300000
ALERTS_FETCH_INTERVAL=120000
MARKET_FETCH_INTERVAL=60000
OPENSKY_FETCH_INTERVAL=30000
```

**Terminal Commands:**
```bash
cd ~/weatherDash
cat > .env << 'EOF'
# OpenSky Network (optional, for aircraft tracking)
OPENSKY_USERNAME=
OPENSKY_PASSWORD=

# Music directory (relative to project root)
MUSIC_DIR=./music

# API rate limiting
WEATHER_FETCH_INTERVAL=600000
SEISMIC_FETCH_INTERVAL=300000
ALERTS_FETCH_INTERVAL=120000
MARKET_FETCH_INTERVAL=60000
OPENSKY_FETCH_INTERVAL=30000
EOF
```

---

### **STEP 6: Refactor app.js to Use the Engine** (1.5 hours)

**File:** `app.js` (REPLACE entirely)

```javascript
// =========================================================
// MAIN DASHBOARD (app.js) - ENGINE-DRIVEN
// =========================================================
// Simplified entry point. All modules register with
// the central game engine instead of managing their
// own render loops.
// =========================================================

require('dotenv').config();

process.stdout.write('\x1b[8;56;200t');

const path = require('path');
const { spawn } = require('child_process');
const blessed = require('blessed');
const contrib = require('blessed-contrib');

// Core engine & store
const GameEngine = require('./core/engine');
const store = require('./core/store');

// Services
const weatherService = require('./services/weather');
const seismicService = require('./services/seismic');
const alertsService = require('./services/alerts');
const marketService = require('./services/market');
const openSkyService = require('./services/opensky');
const radioService = require('./services/radio');

// UI Modules (to be refactored to use engine)
const { createFloridaMap } = require('./ui/floridaMap');
const { createClocks } = require('./ui/clockModule');
const { createRadar } = require('./ui/radarModule');
const { createWeatherVoice } = require('./ui/weatherVoiceModule');
const AvatarCompanion = require('./ui/avatarCompanion');
const { createAlerts } = require('./ui/alertsModule');
const { createSeismic } = require('./ui/seismicModule');
const { createMarket } = require('./ui/marketModule');
const { createRadio } = require('./ui/radioModule');

// =========================================================
// SCREEN & GRID SETUP
// =========================================================

const screen = blessed.screen({
  smartCSR: true,
  fullUnicode: true,
  title: 'WEATHER TACTICAL COMMAND',
  dockBorders: true
});

screen.on('resize', () => {
  screen.render();
});

const grid = new contrib.grid({ rows: 12, cols: 12, screen });

// =========================================================
// LOG BOX (Intel Feed)
// =========================================================

const logBox = grid.set(8, 0, 3, 3, contrib.log, {
  fg: 'green',
  label: ' INTEL FEED ',
  border: { type: 'line' },
  style: {
    fg: 'green',
    border: { fg: 'cyan' }
  }
});

function playStartupSound() {
  const soundPath = path.join(__dirname, 'sfx', 'welcomeAOL.mp3');
  const player = spawn('afplay', [soundPath], {
    detached: true,
    stdio: 'ignore'
  });
  player.on('error', (err) => {
    logBox.log('SFX ERROR: ' + err.message);
  });
  player.unref();
  logBox.log('SFX: STARTUP DIAL-UP SOUND TRIGGERED');
}

// =========================================================
// GAME ENGINE INITIALIZATION
// =========================================================

const engine = new GameEngine(screen);

// =========================================================
// UI MODULES INITIALIZATION
// =========================================================

// Radio Module
const radioControls = createRadio(grid, screen, logBox);

// Create Avatar Companion (merged animation + transcript)
const auxBox = grid.set(2, 4, 6, 4, blessed.box, {
  label: ' AUXILIARY MODULE ',
  border: { type: 'line' },
  style: { fg: 'white', border: { fg: 'cyan' } },
  content: ''
});

const avatarCompanion = new AvatarCompanion(auxBox, screen);

// Create other UI modules (will be refactored in next phase)
createMarket(grid, screen, logBox);
createClocks(grid, screen);
createFloridaMap(grid, screen, logBox);
createRadar(grid, screen, logBox);
createSeismic(grid, screen, logBox);
createAlerts(grid, screen, logBox);
createWeatherVoice(screen, logBox, avatarCompanion, radioControls);

// =========================================================
// CONTROLS & EXIT
// =========================================================

grid.set(11, 0, 1, 12, blessed.box, {
  content: ' [P]: PLAY/PAUSE   [N]: NEXT TRACK   [B]: WEATHER BRIEF   [ESC]: EXIT SYSTEM ',
  style: { fg: 'black', bg: 'cyan' }
});

screen.key(['escape', 'C-c', 'q'], () => {
  engine.stop();
  screen.destroy();
  process.exit(0);
});

// =========================================================
// STARTUP SEQUENCE
// =========================================================

playStartupSound();

setTimeout(() => {
  if (radioControls && typeof radioControls.playCurrent === 'function') {
    radioControls.playCurrent();
    logBox.log('RADIO: AUTOMATIC STARTUP PLAYBACK INITIATED');
  }
}, 2000);

logBox.log('SYSTEM ONLINE...');
logBox.log('GRID ALIGNMENT PERFECTED');
logBox.log('SECURE RADIO ARMED - LOCAL MUSIC MOUNTED');
logBox.log('AUX AVATAR MODULE ONLINE');
logBox.log('VOICE WX MODULE ARMED - PRESS B FOR WEATHER BRIEF');
logBox.log('MARKET WATCH ARMED - COINGECKO LIVE');
logBox.log('SEISMIC MODULE ARMED - USGS GLOBAL FEED ACTIVE');
logBox.log('FL WARNING SIREN ARMED - NWS ALERT FEED ACTIVE');
logBox.log('ENGINE: Starting central game loop at 20fps...');

// =========================================================
// START THE ENGINE
// =========================================================

engine.start();

// Initial render
screen.render();
```

**Terminal Commands:**
```bash
cd ~/weatherDash
# Backup old app.js (optional)
cp app.js app.js.backup

# Create new app.js (paste the code above)
cat > app.js << 'EOFAPP'
... (paste the full code from above)
EOFAPP
```

**Syntax check:**
```bash
node -c app.js
```

---

### **STEP 7: Delete Duplicate Avatar Modules** (5 minutes)

```bash
cd ~/weatherDash
# Delete the old duplicate modules
rm ui/avatarAnimationModule.js
rm ui/avatarTranscriptModule.js

# Verify they're gone
ls -la ui/ | grep avatar
# Should only see avatarCompanion.js
```

---

### **STEP 8: Update weatherVoiceModule.js** (30 minutes)

Your `weatherVoiceModule.js` currently creates its own avatar modules. Update it to accept the new `avatarCompanion` instance:

**Key changes:**
- Replace `createAvatarAnimationModule` and `createAvatarTranscriptModule` calls with direct method calls on the passed-in `avatarCompanion` object
- Keep all the TTS logic (macOS `say` command)
- Keep all the weather data fetching logic

```javascript
// At the top of weatherVoiceModule.js, update the import:
// DELETE: const createAvatarAnimationModule = require('./avatarAnimationModule');
// DELETE: const createAvatarTranscriptModule = require('./avatarTranscriptModule');

// And everywhere you call avatar.setSpeaker(), avatar.setTalking(), etc.,
// it will now use the passed-in avatarCompanion instance directly.
```

**Full refactored weatherVoiceModule.js** is quite long. For now, focus on:

1. Any calls to `avatar.setSpeaker()` → use `avatarCompanion.setSpeaker()`
2. Any calls to `avatar.typeTextSynced()` → use `avatarCompanion.typeTextSynced()`
3. Any calls to `avatar.setTalking()` → use `avatarCompanion.setTalking()`

Since weatherVoiceModule.js is complex, we'll do a targeted update in the next step.

---

### **STEP 9: Test the Build** (30 minutes)

```bash
cd ~/weatherDash
node app.js
```

**Expected Output:**
```
SYSTEM ONLINE...
GRID ALIGNMENT PERFECTED
SECURE RADIO ARMED - LOCAL MUSIC MOUNTED
AUX AVATAR MODULE ONLINE
VOICE WX MODULE ARMED - PRESS B FOR WEATHER BRIEF
MARKET WATCH ARMED - COINGECKO LIVE
SEISMIC MODULE ARMED - USGS GLOBAL FEED ACTIVE
FL WARNING SIREN ARMED - NWS ALERT FEED ACTIVE
ENGINE: Starting central game loop at 20fps...
```

The dashboard should launch with:
- ✅ No multiple overlapping render calls
- ✅ Smooth 20fps animation (no flicker)
- ✅ Avatar companion running smoothly
- ✅ Radio and startup sound working

**Common Issues:**
1. **Module not found errors** → Make sure all files exist in the right directories
2. **Syntax errors** → Run `node -c <file>` to check syntax
3. **Missing dependencies** → Run `npm install` again

---

## 📊 Testing Checklist

After STEP 9, test each feature:

```
[ ] Dashboard starts without errors
[ ] Avatar companion animates smoothly (no flicker)
[ ] Startup dial-up sound plays
[ ] Radio music plays 2 seconds after startup
[ ] Market prices appear and update
[ ] Clock displays correctly
[ ] Florida map loads with city temperatures
[ ] Radar displays aircraft (if OpenSky available)
[ ] Seismic events appear
[ ] Weather alerts load
[ ] Pressing 'B' triggers weather voice brief
[ ] Avatar transcript updates in real-time
[ ] Pressing 'P' pauses/resumes music
[ ] Pressing 'N' skips to next track
[ ] Pressing 'ESC' cleanly exits
```

---

## ✅ What You've Accomplished

After Phase 0, you will have:

1. **✅ Central Game Loop** → 20fps tick engine eliminates chaos
2. **✅ Unified Avatar Module** → Merged animation + transcript, half the code
3. **✅ Service Layer** → All APIs in `/services/`, decoupled from UI
4. **✅ Cleaner Architecture** → Modules register with engine, not fighting for render time
5. **✅ Smooth Rendering** → `screen.render()` called once per frame
6. **✅ Foundation for Phase 1-3** → Ready for audio ducking, data-binding, and advanced animations

---

## 🎬 Next: Phase 1 (Audio & Aesthetic Polish)

Once Phase 0 is stable:

1. **Audio Ducking** → Lower VLC volume when TTS speaks
2. **Mic Click SFX** → Radio beep between Alex/Samantha
3. **Map Geometry Caching** → Pre-calculate Florida map points on boot
4. **Moon Phase Display** → Add suncalc for lunar data

---

## 📖 Commands Reference

```bash
# Test syntax
node -c core/engine.js
node -c ui/avatarCompanion.js
node -c services/weather.js
node -c app.js

# Run the dashboard
npm start
# or
node app.js

# Check for syntax errors across all files
for f in core/*.js services/*.js ui/*.js app.js; do node -c "$f" && echo "✓ $f"; done

# Install missing deps
npm install

# View engine debug stats (add to console in engine.js)
# engine.printStats()

# Kill stuck process
lsof -ti:3000 | xargs kill -9  # if using port 3000
pkill -f "node app.js"
```

---

## 🐛 Debugging Tips

**If the terminal doesn't start:**
```bash
# Check for missing files
ls -la core/engine.js
ls -la ui/avatarCompanion.js
ls -la services/*.js

# Check syntax
node -c app.js

# Run with error output
node app.js 2>&1 | head -50
```

**If avatar doesn't animate:**
- Check `avatarCompanion.js` for typos in `buildSignalGrid()`
- Verify `screen.render()` is only called by engine, not avatar module
- Check browser console for errors

**If music doesn't play:**
- Ensure `music/` directory exists with `.mp3` files
- Check macOS VLC installation: `/Applications/VLC.app`
- Test `afplay` directly: `afplay /path/to/file.mp3`

---

## 🚀 You're Ready!

This is the most critical phase. Once STEP 9 is complete and tested, everything else is easier because the foundation is solid.

**Questions?** Add debug logs throughout:
```javascript
console.log('[ENGINE] Tick:', frameCount);
console.log('[AVATAR] Building frame:', this.frameTick);
console.log('[SERVICE] Fetching weather for', cityName);
```

Good luck! 💪

