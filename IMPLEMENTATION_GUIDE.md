# weatherDash — Implementation & Roadmap Guide

_Last updated: 2026-06-15._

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
| Market watch | `ui/marketModule.js` | `0,4,2,4` | CoinGecko + Google News (Central FL) |
| Clocks / sun cycle | `ui/clockModule.js` | top row | local + open-meteo (sun times) |
| Florida heat map | `ui/floridaMap.js` | `2,0,6,4` | open-meteo (per city) |
| Local telemetry | `ui/floridaMap.js` | `2,8,3,4` | open-meteo |
| Aux / live sky + transcript | `ui/avatarTranscriptModule.js` (+ `weatherSceneModule.js`) | `2,4,6,4` | LIVE SKY weather scene (left) + voice transcript (right) |
| Airspace radar | `ui/radarModule.js` | `5,8,3,4` | OpenSky (anonymous) |
| Seismic map + events | `ui/seismicModule.js` | `8,3,3,5` | USGS GeoJSON |
| Florida alert siren | `ui/alertsModule.js` | `8,9,3,3` | NWS `api.weather.gov` |
| Broadcast network | `ui/weatherVoiceModule.js` (+ `weatherNarrative.js`, `newscastNarrative.js`) | no cell | open-meteo + signal core + macOS `say` |

The aux pane is a **composition**: `avatarTranscriptModule` creates the LIVE SKY weather scene (`weatherSceneModule.js`) on the left and the voice transcript on the right, and exposes the interface the voice module drives (`beginSegment`, `setSpeechActive`, `typeTextSynced`, `finishTypingNow`, `clearTranscriptForNewSession`, `abortTyping`, `endBroadcast`). The scene runs autonomously off the `weather` signal; the broadcast verbs don't change it.

### Stable / works today
Startup sound, auto-play radio, all live data feeds, the full **broadcast network** (`B` weather / `I` news / `K` market / `T` total — see §2), and clean exit (`q`/`Esc`/`Ctrl-C`, which also kills VLC).

---

## 2. Recently completed (stabilization & cleanup)

Done 2026-06-14:

- **Global crash net** — `app.js` installs `uncaughtException` / `unhandledRejection` handlers that log to the intel feed and keep running, so a single bad render frame can't take down the whole dashboard. This was the main cause of "sometimes it loads broken / not at all."
- **Per-panel frame guards** — every module's paint loop (seismic, alerts, market, radar, clock, Florida telemetry) is wrapped in its own try/catch, so one bad frame skips instead of dropping that panel until its next tick.
- **Resize-safe seismic map & clock** — `blessed-contrib` canvas widgets (`contrib.map`, `contrib.lcd`) size their canvas once on `attach` and never rebuild. Both now rebuild on a debounced `screen.on('resize')`. See [CLAUDE.md](CLAUDE.md) → "Known gotchas".
- **Minimum-size guard** — below **200×54** the dashboard shows a full-screen "enlarge terminal" overlay instead of a cramped, broken layout (`checkTerminalSize()` in `app.js`).
- **Clean audio shutdown** — the voice module tracks its active `say`/`afplay` child and exposes `stop()`, which `app.js` calls on exit so a brief stops talking when you quit.
- **Dead code removed** — `ui/map.js` and `ui/auxiliaryModule.js` (never imported) deleted.
- **Hygiene** — `.env.example` now states no env vars are required; `package.json` gained a `start` script and a description; macOS `.DS_Store` files untracked and ignored.
- **Feed efficiency / rate limits** — radar no longer hammers OpenSky (fixed 30s → adaptive backoff with 429/503 detection); the 23 FL-map requests use `forecast_days=1` (~85% less payload), are staggered ~90ms apart, and read the **current hour** instead of midnight; every feed now has an 8s request timeout and HTTP status-code handling.
- **Florida coastline cached** — the braille outline + city-dot positions are projected once and reused; only the dot colors and marquee recompute per frame (was re-projecting the entire outline ~5×/sec).
- **Tactical matrix screensaver** ([ui/screensaverModule.js](ui/screensaverModule.js)) — opt-in via [M] (any key returns), built per the `ascii-terminal-animation-pack` skill: TTY-only, 12fps, easy-exit, with a static poster frame in the module header. Also added a non-TTY guard to `app.js` (no escape-code spew when piped) and capped the radar render loop to 20fps (was 25).

### Broadcast network (added 2026-06-14)

- **Deterministic delight engine** — the spoken script is pure data-in/sentences-out (no AI). [ui/weatherNarrative.js](ui/weatherNarrative.js) drives the weather trio (dew-point comfort, heat-index, CAPE storm-fuel, barometer trend, Beaufort/Douglas sea state, UV burn-time, daylight delta, moon phase, color commentary). Fixed the original "unknown" bug at the root: marine wind now comes from a separate forecast-API call (the marine endpoint has none), metric units are converted deliberately, and each report stamps from its own payload time (no more "unknown time" race).
- **Five characters, one generic runner** — `playBroadcast` + `runChain` handle the alert tone, transcript, radio-ducking and segment chain for every broadcast. `[B]` weather (Alex → Samantha → **Lee**), `[I]` Central-FL news (**Walter**), `[K]` market (**Penny**), `[T]` total. Built at speak time with a per-press seed so briefs never repeat.
- **Lee is reactive** — `buildInlandBrief`/`buildMarineBrief` return `{text, facts}`; Lee scores reactions to what Alex and Samantha just said, leads with the spiciest, and breaks the fourth wall using the **signal core** (`core/store.js` `state.signals`, published by the seismic/market/radar/news panels). Glitchy Florida-man persona.
- **News localized** — the market panel's news feed is now Google News scoped to Orlando/Clermont, feeding both the ticker and Walter's broadcast.
- **Radio ducking** — [ui/radioModule.js](ui/radioModule.js) exposes `duckForBroadcast`/`unduckAfterBroadcast`; any broadcast lowers the music **volume** (180 → 55 on VLC's 0-256 scale) so the anchors talk over a soft musical bed, then restores it. The music never pauses; muting an anchor mid-brief swells the music back up, unmuting re-ducks.

### Full-screen + living avatar (added 2026-06-14)

- **Full-screen target 271×75 (aspirational — see the 2026-06-15 correction below)** — `app.js` requests `\x1b[8;75;271t` (was 200×56) for a set-and-forget full-screen console; the min-size overlay threshold moved to 200×54. The 12×12 grid is fractional so panels scale up automatically. **Caveat discovered 2026-06-15:** that resize escape is *ignored* by terminals that are already full-screen / mirrored to a TV, so the app commonly runs at the terminal's native size (e.g. 213×66), not 271×75 — content must therefore size to each box's real width (now done; see below).
- **LIVE SKY weather scene** ([ui/brailleCanvas.js](ui/brailleCanvas.js), [ui/weatherSceneModule.js](ui/weatherSceneModule.js)) — **replaced the talking-avatar + idle-visualizer experiment** (deleted `avatarAnimationModule.js` + `avatarVisualizers.js`), which "wasn't hitting." Now one always-on braille animation that morphs to the live weather + day/night via a logic tree on the WMO `weather_code`: sun/rays by day, crescent moon + stars by night, drifting clouds, wind-tilted rain, lightning + flash for storms, snow, fog, and a calibrating scan before the first data. Bounded particle counts + ~8 fps so it never bogs the dashboard; null-safe; caption names the condition + temp. No keys — fully autonomous. Build/verify braille by rendering each scene to stdout and looking at it. _(Lesson reinforced across many avatar attempts: pick a genuinely striking, simple visual and verify it by eye.)_
- **Density pass + rate-limit fix (from a full-screen screenshot).** Fixed the HTTP 429 storm on the FL heat map (23 cities × ~15 hourly vars blew open-meteo's variable-billed daily quota → cities went dark): all-city dots now use a cheap `current=temperature_2m`, only Clermont pulls the rich hourly payload for LOCAL TELEMETRY (~95% less cost). Fixed `VIS` units (meters→miles, was mislabeled FT). Market shows all 6 assets at once (was paging 3). Avatar face enlarged to fill its box.
- **Density pass — filling the dead space at 271×75:**
  - **FL THEATER** subdivided into `[ braille map | live STATEWIDE temp board (23 cities, hottest→coldest, color-coded) | legend ]` — pattern: tag-aware-padded columns in one box, not re-gridding.
  - **Planes over the map**: the radar feed now publishes live aircraft lat/lon to the signal core (`radar.flights`); the FL map projects them onto the braille grid as yellow ▲ markers — real planes over Florida, updating each radar sweep. (`projectToChar` exposed from `buildBaseMap`.)
  - **LIVE TRANSCRIPT idle** is now a live STATION STANDBY board (Clermont conditions, BTC + top mover, seismic, airspace, the Central-FL news wire) refreshed on a timer instead of static "Awaiting voice traffic"; flips back to the transcript while an anchor speaks (`broadcasting` flag).
  - **MARKET** shows all 6 assets; **avatar** face enlarged; **LOCAL TELEMETRY** Clermont-focused + compass/comfort.
- **Still open:** the sparse top "LOCAL (24H)" panel; deeper per-panel density. Build by rendering to text and looking.

### Responsive layout / overflow fixes (added 2026-06-15)

Triggered by a screenshot at the **real** fullscreen size (213×66, not the requested 271×75 — the resize escape is ignored when mirrored to a TV). Panels budgeted for 271 were clipping content. Fix: **size every packed column/field to its box's actual width, not a 271-derived constant.** Verified by headless render at **both** 213×66 and 271×75 (read `screen.lines`, strip tags, assert visible width ≤ inner width).

- **FL THEATER** ([ui/floridaMap.js](ui/floridaMap.js)) — `buildForecastHeader(innerWidth)` packs field tokens into as many lines as fit; `buildHourlyStrip(innerWidth)` derives its column count from width; the braille map shrank ~0.75 (130×68) and is now **centred** (was oversized/full-width).
- **Radar** ([ui/radarModule.js](ui/radarModule.js)) — fleet stats packs to the box width (drops lowest-priority field rather than clipping; ASCII `CLB/DSC`, not cell-wide `↑/↓`); the ACTIVE ANALYSIS card derives its column width from the box and tag-aware-truncates.
- **Signal feed / alerts** — each line clipped / `ZONES` truncated to the real panel width.
- **SKY↔TRANSCRIPT seam** ([ui/avatarTranscriptModule.js](ui/avatarTranscriptModule.js)) — overlapped (`left:'34%-1'`) so the doubled `││` divider merges to a single line.
- **Docs** — CLAUDE.md/README corrected (271 is aspirational; blessed wraps on *visible* width, not raw tag length).

---

## 3. Known issues / tech debt

The concrete overflow/clipping issues are fixed (§2). **One cosmetic limitation remains:** with the fractional 12×12 grid, adjacent panel borders land on adjacent-but-not-shared columns at some terminal sizes, so `blessed`'s `dockBorders` (which only fixes line *junctions*, not parallel `││` duplicates) leaves doubled `││` seams / hanging `─` stubs — most visible around the seismic bottom row and the right column. There is **no clean static fix**: a fixed 1-col overlap merges them at one size but re-doubles them at another (verified — an overlap that cleans 213×66 re-doubles 271×75). A general fix needs **dynamic seam alignment or a non-fractional layout** (see §4.7). Everything else left is **optional architectural work, not bugs** — see §4.4–4.7.

---

## 4. Roadmap

Each item is independent — do them in any order, smallest first. Verify every change with `node -c <file>` and a `node app.js` launch (watch the intel feed).

### 4.1 Minimum-size guard — _✅ done 2026-06-14_
Implemented in `app.js` as `checkTerminalSize()`: a full-screen overlay appears below **200×54** asking the user to enlarge, and lifts once there's room. It does not reflow panels (a much larger job) — it just prevents the cramped/broken look.

### 4.2 Delete dead code — _✅ done 2026-06-14_
`ui/map.js` and `ui/auxiliaryModule.js` removed.

### 4.3 Per-module render guards + clean TTS exit — _✅ done 2026-06-14_
Every paint loop is wrapped in its own try/catch, and `app.js` calls `weatherVoice.stop()` on exit to kill any in-flight `say`/`afplay`.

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
- ~~Pre-compute the Florida braille geometry once on boot instead of re-projecting every frame.~~ — _✅ done 2026-06-14_

### 4.7 Clean panel seams at any size _(optional, cosmetic)_
Fix the `dockBorders` `││` seam doubling / hanging-`─` stubs that appear at fractional grid-column boundaries (seismic bottom row, right column) when the terminal isn't at a size where borders happen to coincide. A fixed overlap won't work (size-dependent — see §3). Real options: (a) compute each panel's neighbour border column at render time and align dynamically; (b) move the bottom row off fractional columns onto integers — but the current `1.5 / 5 / 2.5 / 3` split is tight (the seismic map needs ≥5 cols and the data/siren panels need their width, so integer-snapping forces a content clip somewhere); or (c) accept it as a minor cosmetic artifact. Verify by rendering at several sizes (213×66 **and** 271×75 at minimum).

---

## 5. Reference

```bash
node app.js                                   # launch
node -c <file>                                # syntax-check one file
for f in app.js ui/*.js core/*.js; do node -c "$f" && echo "ok $f"; done
```

No tests, linter, or CI — verification is `node -c` + launching and watching the **INTEL FEED** panel for `SYSTEM FAULT (RECOVERED)` lines. macOS-only (`afplay`, `say`, VLC). All data sources are public/no-key. Conventions and the resize/crash gotchas live in [CLAUDE.md](CLAUDE.md).
