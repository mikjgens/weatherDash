# weatherDash — Weather Tactical Command

A full-screen **terminal dashboard** for macOS, styled like a tactical command
console. It runs entirely in your terminal window and shows a wall of live
information at a glance: weather, earthquakes, weather alerts, the crypto
market, aircraft overhead, world clocks, an animated voice companion, and a
built-in radio playing original music.

Built with [`blessed`](https://github.com/chjj/blessed) and
[`blessed-contrib`](https://github.com/yaronn/blessed-contrib) on a 12×12 grid.

> This is a personal passion project — my first time building something like
> this. It's meant to be fun to look at and to run on a spare screen.

## What's on screen

- **Florida map** with live markers
- **Seismic activity** — global earthquakes from USGS, with a data table
  showing magnitude, depth, region, age, and tsunami flags
- **FL warning siren** — live National Weather Service alerts
- **Market watch** — live crypto prices (CoinGecko)
- **Aircraft radar** — planes overhead (OpenSky)
- **World clocks**
- **Voice weather brief** — press `B` for a spoken forecast; press `B` again
  while it's playing to mute/unmute the voice (a small `[MUTED]` tag shows on
  the transcript panel)
- **Hourly chime** — a town-clock strike + spoken time in the singing "Bells"
  voice at the top of every hour (press `C` to toggle off)
- **Secure radio** — plays original music from the `music/` folder
- **Intel feed** — a live log of what the system is doing

## Requirements

This dashboard is **macOS-only** — it uses built-in Mac tools (`afplay`, `say`)
for sound and speech.

- **macOS**
- **[Node.js](https://nodejs.org)** (version 18 or newer)
- **[VLC](https://www.videolan.org/vlc/)** — only needed for the radio.
  Install it from the website, or with [Homebrew](https://brew.sh):
  ```bash
  brew install --cask vlc
  ```
- A terminal window sized around **200 × 56** characters (make your terminal
  large / full-screen). If it's too small, the dashboard shows a friendly
  "enlarge your window" message instead of looking broken.

## Running it

```bash
# 1. Download the project
git clone https://github.com/mikjgens/weatherDash.git
cd weatherDash

# 2. Install the libraries it needs (one time)
npm install

# 3. Launch
node app.js
```

To quit: press `q`, `Esc`, or `Ctrl-C`.

## Keys

| Key | Action |
|-----|--------|
| `P` | Play / pause the radio |
| `O` | Pause the radio |
| `N` | Next track |
| `R` | Random track |
| `B` | Speak a weather brief; press again while it plays to mute / unmute the voice |
| `C` | Toggle the hourly chime on / off |
| `M` | Toggle the matrix screensaver |
| `Esc` / `q` / `Ctrl-C` | Exit |

## Data sources

All feeds are free and need no account or API key: USGS (earthquakes), National
Weather Service (alerts), Open-Meteo (weather), CoinGecko (market), and OpenSky
(aircraft, anonymous access).

## License

- **Code:** [MIT](LICENSE) — you're welcome to read, learn from, and reuse it.
- **Music:** the tracks in [`music/`](music/CREDITS.md) are original work by
  **Mikel Jorgensen**, © 2026, **all rights reserved**. They are *not* covered
  by the MIT license — please don't reuse or redistribute them separately.
