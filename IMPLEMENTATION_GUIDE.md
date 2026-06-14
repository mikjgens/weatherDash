# weatherDash — Implementation & Roadmap Guide

_Last updated: 2026-06-14._

This is the living status + roadmap for the project. It documents **where the code actually is today** and a **prioritized, realistic plan** for what's next. For day-to-day working conventions (run/verify, theme, fetch idiom, gotchas), see [CLAUDE.md](CLAUDE.md) — this guide does not repeat them.

> History note: an earlier version of this file was a step-by-step "Phase 0" refactor plan built around a central game engine and a `services/` layer. None of that was ever implemented, and several of its sample snippets referenced dead APIs. The project has since taken a lighter path (below). That plan is preserved in git history if you want it.

---

## 1. Current state

A single-screen macOS terminal dashboard on `blessed` + `blessed-contrib`, laid out on a 12×12 grid. Architecture is deliberately simple: **`app.js` wires up self-contained `ui/*` modules**, each owning its own `setInterval` paint loop and its own `node:https` fetches. There is **no central engine and no `services/` layer** — and that's fine; the app is small enough that the per-module pattern is easy to reason about.

### Live modules → grid cell

| Module | File | Cell `(row,col,h,w)` | Data source |
|---|---|---|---|
| Intel feed (log) | `app.js` | `8,0,3,3` | — |
| Radio / music | `ui/radioModule.js` | `0,0,2,4` | local `music/` via VLC (`-I rc`) |
| Market watch | `ui/marketModule.js` | `0,4,2,4` | CoinGecko + BBC RSS |
| Clocks / sun cycle | `ui/clockModule.js` | top row | local + open-meteo (sun times) |
| Florida heat map | `ui/floridaMap.js` | `2,0,6,4` | open-meteo (per city) |
| Local telemetry | `ui/floridaMap.js` | `2,8,3,4` | open-meteo |
| Aux / avatar | `ui/avatarTranscriptModule.js` (+ `avatarAnimationModule.js`) | `2,4,6,4` | driven by voice module |
| Airspace radar | `ui/radarModule.js` | `5,8,3,4` | OpenSky (anonymous) |
| Seismic map + events | `ui/seismicModule.js` | `8,3,3,5` | USGS GeoJSON |
| Florida alert siren | `ui/alertsModule.js` | `8,9,3,3` | NWS `api.weather.gov` |
| Weather voice brief | `ui/weatherVoiceModule.js` | no cell | open-meteo + macOS `say` |

The avatar is **already a composition, not two rival files**: `avatarTranscriptModule` creates `avatarAnimationModule` internally and exposes the interface the voice module drives (`beginSegment`, `setSpeechActive`, `typeTextSynced`, `finishTypingNow`, `clearTranscriptForNewSession`, `abortTyping`, `endBroadcast`).

### Stable / works today
Startup sound, auto-play radio, all live data feeds, the `B` weather-brief voice flow, and clean exit (`q`/`Esc`/`Ctrl-C`, which also kills VLC).

---

## 2. Recently completed (stabilization)

- **Global crash net** — `app.js` installs `uncaughtException` / `unhandledRejection` handlers that log to the intel feed and keep running, so a single bad render frame can't take down the whole dashboard. This was the main cause of "sometimes it loads broken / not at all."
- **Resize-safe seismic map & clock** — `blessed-contrib` canvas widgets (`contrib.map`, `contrib.lcd`) size their canvas once on `attach` and never rebuild. Both now rebuild on a debounced `screen.on('resize')`. See [CLAUDE.md](CLAUDE.md) → "Known gotchas" for the exact pattern.
- **Seismic render guards** — `renderMap()` no-ops until the widget is attached and wraps marker calls in try/catch, and the map cell was widened so it doesn't collapse on smaller terminals.

---

## 3. Known issues / tech debt

Prioritized by impact ÷ effort.

1. **Fixed-size layout assumption (highest-impact).** `app.js` forces the terminal to 200×56 via the `\x1b[8;56;200t` escape, and every panel is sized for that. Terminals that ignore the escape, or any manual shrink, cause cramping. There is no graceful "too small" state. → see Roadmap §4.1.
2. **Dead code (quick win).** `ui/map.js` (`createMap`) and `ui/auxiliaryModule.js` (`createAuxiliaryModule`) are never imported. Delete both.
3. **No per-module render guards.** Alerts / market / radar paint loops have no try/catch of their own — currently caught only by the global net, which means a thrown frame still skips that one panel until its next tick.
4. **Exit doesn't stop in-flight TTS.** VLC is killed on quit, but a mid-sentence `say` child in `weatherVoiceModule.js` is not.
5. **Stale env.** `.env.example` lists OpenSky creds the radar no longer uses (it's on the anonymous endpoint).

---

## 4. Roadmap

Each item is independent — do them in any order, smallest first. Verify every change with `node -c <file>` and a `node app.js` launch (watch the intel feed).

### 4.1 Minimum-size guard _(recommended next — biggest visible win)_
When the terminal is smaller than the design size, show a centered "↔ enlarge to 200×56" overlay instead of a broken render; hide it once there's room. Sketch:

```js
// in app.js, after the grid is built
const tooSmall = blessed.box({
  parent: screen, top: 'center', left: 'center', width: 'shrink', height: 'shrink',
  border: { type: 'line' }, tags: true, hidden: true,
  style: { fg: 'yellow', border: { fg: 'yellow' }, bg: 'black' },
});
function checkSize() {
  const ok = screen.width >= 180 && screen.height >= 50;
  tooSmall.setContent(`{center}↔ TERMINAL TOO SMALL\nenlarge to ~200x56\n(${screen.width}x${screen.height}){/center}`);
  tooSmall.hidden = ok;
  tooSmall.setFront();
  screen.render();
}
screen.on('resize', checkSize);
checkSize();
```
This doesn't reflow panels (a much larger job) — it just stops the dashboard from looking broken at small sizes.

### 4.2 Delete dead code _(5 min)_
`git rm ui/map.js ui/auxiliaryModule.js`, confirm nothing imports them (it doesn't), `node -c` the tree, launch.

### 4.3 Per-module render guards + clean TTS exit _(small)_
Wrap each module's `renderAll()` body in try/catch (mirror the seismic guard) so a bad frame skips instead of relying on the global net. In `app.js`'s exit handler, also `child.kill()` any active `say` process tracked by `weatherVoiceModule`.

### 4.4 Central render loop _(optional, larger — now an optimization, not a rescue)_
The original motivation (stop the app crashing/flickering) is largely handled by the crash net + resize fixes. A single loop is still worth it **if** you want *synchronized* animation and exactly one `screen.render()` per frame (lower CPU than ~10 independent timers).

If you build it: drive it with **one `setInterval(tick, 50)`** — _not_ recursive `setImmediate`, which busy-spins and burns CPU. Each module exposes a `tick(frame)` that updates state only (no `render()`); the loop calls `screen.render()` once at the end. Migrate modules one at a time; keep the others on their own timers until converted.

### 4.5 Extract a `services/` layer _(optional)_
Pull the `https` fetch/parse out of each UI module into `services/*.js` so data and rendering are separable (and testable). Keep the **current, working** endpoints — do not switch providers:
- Market → **CoinGecko** (the old plan's CoinCap `api.coincap.io` is dead).
- Radar → OpenSky with **four separate** bbox params `lamin/lomin/lamax/lomax` (as in `radarModule.js` today), not a single packed string.
- Weather → open-meteo, Seismic → USGS, Alerts → NWS.

### 4.6 Aesthetic / audio polish _(optional, fun)_
- Audio ducking: lower VLC volume over the `rc` stdin pipe while a brief is speaking, restore after.
- Moon phase in the clock/cycle box (`suncalc`).
- Pre-compute the Florida braille geometry once on boot instead of re-projecting every frame.

---

## 5. Reference

```bash
node app.js                                   # launch
node -c <file>                                # syntax-check one file
for f in app.js ui/*.js core/*.js; do node -c "$f" && echo "ok $f"; done
```

No tests, linter, or CI — verification is `node -c` + launching and watching the **INTEL FEED** panel for `SYSTEM FAULT (RECOVERED)` lines. macOS-only (`afplay`, `say`, VLC). All data sources are public/no-key. Conventions and the resize/crash gotchas live in [CLAUDE.md](CLAUDE.md).
