# weatherDash — Weather Tactical Command

A full-screen **terminal dashboard** for macOS, styled like a tactical command
console. It runs entirely in your terminal window and shows a wall of live
information at a glance: weather, earthquakes, weather alerts, the crypto
market, aircraft overhead, world clocks, a cast of animated voice anchors that
read the data out loud, a living braille "signal core" avatar that *renders the
real data*, and a built-in radio playing original music.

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
- **Live broadcast network** — a little newsroom of five characters that read
  the real data out loud. There's no AI writing this: every line is built from
  the live numbers by a "delight engine," so it sounds like a real broadcast but
  is fully deterministic. Press a key to put one on the air:
  - `B` **Weather** — Alex (inland), Samantha (the Gulf coast), and **Lee** (the
    Atlantic) — a fast-talking, fourth-wall-breaking Florida-man who riffs on
    whatever Alex and Samantha just said *and* on the rest of the dashboard
    (earthquakes, crypto, planes overhead). Press `B` 5–6 times in an hour and
    he never repeats himself.
  - `I` **Central Florida news** — Walter reads the latest Orlando/Clermont-area
    headlines in his best anchor voice
  - `K` **Market** — Penny calls the crypto tape with bull/bear play-by-play
  - `T` **Total broadcast** — all of the above, back to back, with hand-offs
  Press the same key again while it's playing to mute/unmute (a `[MUTED]` tag
  shows on the transcript panel). The radio automatically ducks while anyone's
  talking, then comes back when they're done.
- **Signal-core avatar** — a braille animation engine. Cycle it live with keys
  **1–5**: a spinning 3D torus, an orbiting solar system, a DNA helix, a warp
  starfield, or a living swarm. When an anchor speaks, the whole panel becomes
  the **AI core** — a wall of braille with a pulsing center, energy rings, and
  rotating spokes that react to the voice, tinted to that anchor's color. Live
  weather subtly drives how hard the idle motion churns.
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
- A terminal window sized around **271 × 75** characters — it's built to run
  **full-screen and set-and-forget** on a big display. If it's too small, the
  dashboard shows a friendly "enlarge your window" message instead of looking
  broken.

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
| `B` | **Weather** broadcast (Alex → Samantha → Lee); press again to mute / unmute |
| `I` | **Central Florida news** broadcast (Walter) |
| `K` | **Market** broadcast (Penny) |
| `T` | **Total** broadcast — weather, news, and market back to back |
| `1`–`5` | Switch the avatar visualizer (torus / orbit / helix / warp / swarm) |
| `C` | Toggle the hourly chime on / off |
| `M` | Toggle the matrix screensaver |
| `Esc` / `q` / `Ctrl-C` | Exit |

## Data sources

All feeds are free and need no account or API key: USGS (earthquakes), National
Weather Service (alerts), Open-Meteo (weather + marine), CoinGecko (market),
OpenSky (aircraft, anonymous access), and Google News (Central Florida
headlines for the news broadcast).

## License

- **Code:** [MIT](LICENSE) — you're welcome to read, learn from, and reuse it.
- **Music:** the tracks in [`music/`](music/CREDITS.md) are original work by
  **Mikel Jorgensen**, © 2026, **all rights reserved**. They are *not* covered
  by the MIT license — please don't reuse or redistribute them separately.
