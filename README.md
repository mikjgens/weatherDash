# weatherDash — Weather Tactical Command

A full-screen **terminal dashboard** for macOS, styled like a tactical command
console. It runs entirely in your terminal window and shows a wall of live
information at a glance: weather, earthquakes, weather alerts, the crypto
market, aircraft overhead, world clocks, a cast of animated voice anchors that
read the data out loud, a live thermal map of Florida, an always-on braille sky
that animates the real weather, and a built-in radio playing original music.

Built with [`blessed`](https://github.com/chjj/blessed) and
[`blessed-contrib`](https://github.com/yaronn/blessed-contrib) on a 12×12 grid.

> This is a personal passion project — my first time building something like
> this. It's meant to be fun to look at and to run on a spare screen.

## What's on screen

- **FL Theater** — the centerpiece weather panel for **Clermont, FL** home base,
  stacked top to bottom:
  - a **forecast header** (current temp, feels-like, wind + gusts, UV, rain
    chance, humidity, dew point, today's high/low, cloud, visibility, pressure)
  - an **hourly strip** — the next several hours of temperature, rain chance,
    and cloud cover, each colour-coded
  - a **live thermal map of Florida** — the whole state rendered as a glowing
    temperature field interpolated from ~23 city sensors, with a temperature
    legend down the side (home-base **Clermont** is named in the header above)
  - a **statewide hot/cool ranking** of cities
- **Seismic activity** — global earthquakes from USGS, with a data table
  showing magnitude, depth, region, age, and tsunami flags
- **FL warning siren** — live National Weather Service alerts; when all-clear it
  shows the feed status, refresh cadence, and what it's watching for
- **Market watch** — live crypto prices for 12 assets across two auto-flipping
  pages, with 1-hour / 24-hour / 7-day change, volume, and market cap (CoinGecko)
- **Aircraft radar** — planes overhead (OpenSky), with a per-aircraft analysis
  card and a **fleet-stats** footer (average/max altitude and speed, climb/
  descent counts, origin countries)
- **World clocks** — plus a **cycle** box with sunrise, sunset, daylight length,
  and the current moon phase + illumination (computed, no API)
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
- **Live Sky** — an always-on braille animation of the sky over Clermont that
  changes itself to match the real weather and the time of day: a sun with
  turning rays by day, a crescent moon and twinkling stars by night, drifting
  clouds when it's cloudy, falling rain (tilted by the wind) when it rains, a
  flashing lightning bolt in a thunderstorm, drifting flakes when it snows, and
  haze when it's foggy. A one-line caption names the condition and temperature.
  It picks the scene from a simple logic tree on the weather code, so it's
  lightweight and just runs on its own — no keys, no menu.
- **Hourly chime** — a town-clock strike + spoken time in the singing "Bells"
  voice at the top of every hour (press `C` to toggle off)
- **Secure radio** — a Winamp-flavored player for the original soundtrack: an
  animated purple spectrum analyzer, a scrolling title, a position bar, and live
  bitrate. Shuffles on launch and loops forever. Drop any audio
  into the `music/` folder and it's picked up automatically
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
- A roomy terminal — it's built to run **full-screen and set-and-forget** on a
  big display. It targets **271 × 75** characters but adapts its panels to
  whatever size your terminal actually is (full-screen on a laptop or mirrored to
  a TV is typically smaller, e.g. ~213 × 66, and that's fine). If the window is
  too small (below ~200 × 54) it shows a friendly "enlarge your window" message
  instead of looking broken.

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
| `R` | Reshuffle the playlist |
| `B` | **Weather** broadcast (Alex → Samantha → Lee); press again to mute / unmute |
| `I` | **Central Florida news** broadcast (Walter) |
| `K` | **Market** broadcast (Penny) |
| `T` | **Total** broadcast — weather, news, and market back to back |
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
