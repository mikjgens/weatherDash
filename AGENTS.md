# weatherDash

macOS-only terminal dashboard using `blessed` + `blessed-contrib` (grid-based TUI).

## Run

```
node app.js
```

Syntax check any file: `node -c <path>` — no linter, typechecker, or test framework is configured.

## Current architecture

`app.js` is the entrypoint. UI modules live in `ui/`, the shared EventEmitter store is in `core/store.js`. Every module manages its own `setInterval` for data fetching and `screen.render()` calls — the central game engine (`core/engine.js`) and `services/` API layer described in `IMPLEMENTATION_GUIDE.md` have **not** been implemented yet. That file is a forward plan, not the current state.

## Key constraints

- **macOS only** — uses `afplay`, `say` (TTS), VLC via `open -a VLC`, and `osascript` for audio
- **No CI, no tests, no linter** — verify changes with `node -c <file>` and run `node app.js`
- **`.env` is gitignored** — copy `.env.example` for OpenSky credentials (optional)
- Sound files live in `sfx/`, music in `music/` — this repo ships some MP3s

## Module pattern

Each `ui/*Module.js` exports a `create*` function that receives `(grid, screen, logBox?)`, places itself on the blessed grid, and starts its own fetch/render loop. The store (`core/store.js`) is a singleton EventEmitter used for cross-module state (currently only map markers/target).
