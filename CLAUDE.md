# CLAUDE.md — weatherDash

Guidance for Claude Code working in this repo. Read this before editing.

## What this is

A macOS-only terminal dashboard ("WEATHER TACTICAL COMMAND") built on `blessed` + `blessed-contrib`. It's a single-screen TUI laid out on a 12×12 contrib grid: live weather, seismic, NWS alerts, crypto market, aircraft radar, world clocks, an animated avatar/voice companion, and a local-music radio. This is the owner's first vibe-coding project — favor clear explanations and fixing over just listing problems.

## Run & verify

```bash
node app.js          # launch the dashboard
node -c <file>       # syntax-check a single file (no linter/typechecker/tests exist)
for f in app.js ui/*.js core/*.js; do node -c "$f" && echo "ok $f"; done
```

There is **no CI, no test framework, and no linter**. Verification = `node -c` on changed files, plus launching `node app.js` and watching the INTEL FEED panel for fault logs. To exit the running app: `q`, `Esc`, or `Ctrl-C`.

## Architecture

- **`app.js`** — entrypoint. Creates the `blessed` screen + 12×12 `contrib.grid`, then calls each module's `create*()` to place it on the grid. Also owns the global crash net, startup sound, keybindings, and clean exit.
- **`ui/*.js`** — one self-contained panel each. A module exports a `create*(grid, screen, logBox?)` function that places its widgets on the grid and starts **its own** `setInterval` paint loop (40–250ms) and `https` data fetches. Modules are independent; there is no central render loop (despite what `IMPLEMENTATION_GUIDE.md` proposes — that's an unbuilt plan).
- **`core/store.js`** — a singleton `EventEmitter` for cross-module state. Currently only used for map markers/target.
- **`data/florida_geo.json`** — GeoJSON outline for the Florida braille map.
- **`sfx/`, `music/`** — bundled audio (startup sound, radio tracks). The `music/` soundtrack is original work by Mikel Jorgensen — see [music/CREDITS.md](music/CREDITS.md). The radio auto-discovers any audio file dropped in `music/`, so no code change is needed to add/remove tracks.

### Live modules (wired in `app.js`) and their grid cells
`createFloridaMap` (2,0,6,4), `createClocks` (top row), `createRadar` (5,8,3,4), `createMarket` (0,4,2,4), `createSeismic` (8,3,3,5), `createAlerts` (8,9,3,3), `createRadio` (0,0,2,4), `createWeatherVoice` (no grid cell — drives the avatar; owns the `[B]` key, which starts the spoken brief and, pressed again mid-brief, toggles the TTS audio on/off — see the mute note under Known gotchas), `createAvatarTranscriptModule` + `avatarAnimationModule` (in the AUX box at 2,4,6,4), `logBox`/INTEL FEED (8,0,3,3), `createScreensaver` (full-screen matrix overlay — opt-in via [M], hidden by default), `createHourlyChime` (no grid cell — owns the `[C]` key; strikes + announces the hour in the "Bells" voice on the hour).

## Conventions

- **blessed tag markup** for styling: `{red-fg}…{/}`, `{cyan-bg}…{/}`. Boxes that render tags must set `tags: true`.
- **Theme:** dark/tactical — black bg, cyan/magenta/green accents, uppercase ALL-CAPS labels, monospace ASCII/braille art. Match this when adding UI.
- **Network:** raw `node:https` (not `axios`, though it's a dep) with `'data'`/`'end'` accumulation and a `try/JSON.parse` in `'end'`. Always send a `User-Agent` header. Public/no-key APIs only: USGS, NWS (`api.weather.gov`), open-meteo, CoinGecko, OpenSky (anonymous).
- **Audio is macOS-specific:** `afplay` (SFX), `say` (TTS voices), and VLC driven via `spawn(vlc, ['-I','rc',...])` over stdin. Do not assume these exist off-macOS.
- **`.env`** is gitignored; copy `.env.example`. OpenSky creds are optional (radar uses the anonymous endpoint).

## Known gotchas (verified in the 2026-06-14 sweep)

- **Resize fragility (partly fixed).** `blessed-contrib` Canvas widgets (`contrib.map`, `contrib.lcd`) size their drawing canvas **once** in a one-time `on("attach")` handler and never rebuild — so after a terminal resize they stay squished/misaligned. Fix pattern: a debounced `screen.on('resize')` that re-emits `attach` then `screen.render()`. Already applied to the seismic map ([ui/seismicModule.js](ui/seismicModule.js)) and the clock LCD ([ui/clockModule.js](ui/clockModule.js) — note: also null `widget.segment16` first). `contrib.map` canvas width is `cellWidth*2 - 12` chars, so narrow grid cells collapse it; guard render loops with `if (!widget.innerMap) return;` + try/catch. `floridaMap.js` (raw drawille, redraws each frame) and `radarModule.js` (plain boxes) are already resize-safe.
- **Global crash net + per-panel guards.** [app.js](app.js) installs `process.on('uncaughtException'/'unhandledRejection')` that log to the INTEL FEED and keep running, and each module's paint loop is additionally wrapped in its own try/catch so one bad frame skips rather than dropping the panel. Keep both; new modules should add their own frame guard, not lean on the global net.
- **Fixed-size layout (guarded).** [app.js](app.js) forces the terminal to 200×56 via the `\x1b[8;56;200t` escape, and all panels are sized for that. `checkTerminalSize()` shows a full-screen "enlarge terminal" overlay below ~180×50 so small windows degrade gracefully instead of looking broken. Panels still don't reflow — that's a larger future task.
- **Voice auto-resolution (don't hard-code `say` voices).** `say -v <missing>` silently falls back to the system default, which is how the male "Alex" anchor ended up sounding female (`Alex` isn't installed on this Mac). [ui/weatherVoiceModule.js](ui/weatherVoiceModule.js) reads the installed voice list once via `spawnSync('say', ['-v','?'])` and picks the best available voice of the right gender from ranked `MALE_VOICE_PREFS`/`FEMALE_VOICE_PREFS` (Premium → Enhanced → default tiers), logging the chosen anchors to the INTEL FEED. The owner downloaded **Jamie (Enhanced)** (→ Alex) and **Matilda (Premium)** (→ Samantha) via System Settings → Accessibility → Spoken Content → Manage Voices; these are pinned at the top of the lists. To change anchors, edit those arrays — never hard-code a single voice name.
- **Voice-brief mute toggle.** `[B]` starts the brief; pressing it again mid-brief toggles `isMuted` in [ui/weatherVoiceModule.js](ui/weatherVoiceModule.js). macOS `say` can't pause/resume a sentence, so the brief is a chain of segments advanced by each `say` process's `close` callback, and mute is faked: muting kills the current `say` (tagged `_mutedKill` so `close` doesn't treat it as an error) and the remaining segments run as `holdSilently()` timers while the transcript keeps typing. Unmuting **re-speaks the current segment from the top** (not a resume) via `resumeCurrentSegment()`; a `speakGen` counter makes any stale `say` close after a restart a no-op so the chain can't double-advance. The mute state persists across briefs and surfaces as a `[MUTED]` tag on the LIVE TRANSCRIPT label (`avatarTranscript.setMuted()`).
- **Hourly chime audio coordination.** [ui/chimeModule.js](ui/chimeModule.js) spawns its own `say -v Bells` on the hour and must not collide with a weather brief. Coordination is two-way: the chime polls `weatherVoice.isBusy()` before ringing, and the brief checks `externalAudioActive` (set via `weatherVoice.setExternalAudioActive()`) before starting — `[B]` yields to a ringing chime and the chime waits out a brief. It's a **time-polling** loop (every 15s, only fires during minute :00 of an hour not yet struck via a `lastChimedKey`), deliberately *not* a `setTimeout` to the next hour, so it can't fire a stale time after the Mac sleeps/wakes. It suppresses the launch hour to avoid clashing with the startup sound, and `chime.stop()` (called on exit) clears the timer and kills the child.
- **Clean exit.** The exit handler calls `weatherVoice.stop()` (kills in-flight `say`/`afplay`), `hourlyChime.stop()`, and `screensaver.stop()`; radio kills VLC via its own key handler. Anything that spawns a long-running child should be killable on exit the same way.
- **TTY-only.** [app.js](app.js) exits early with a message if `process.stdout.isTTY` is false (piped/redirected) instead of spraying escape codes. The matrix screensaver ([ui/screensaverModule.js](ui/screensaverModule.js)) follows the same rule and only animates on a TTY — it's an explicitly-triggered demo ([M] key), never auto-started.

## Working norms

- Confirm before deleting/overwriting files you didn't create, and before outward-facing or hard-to-reverse actions.
- Report outcomes honestly — if something is untested or skipped, say so.
- `IMPLEMENTATION_GUIDE.md` is a **forward plan, largely unbuilt** (central engine, `services/` layer, merged avatar). See its "Status & Reality Check" header before following any step — several of its sample snippets reference dead APIs or have bugs.
