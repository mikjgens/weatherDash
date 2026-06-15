# weatherDash — Weather Tactical Command

<p align="center">
  <img src="docs/broadcast.gif" alt="A live weather broadcast running: the pink flamingo reacts to the weather on the left while the anchor's words type out on the LIVE TRANSCRIPT, the panel border lit red for ON-AIR" width="820">
  <br>
  <em>A weather broadcast on the air — the anchor's words type out live while the flamingo reacts to the sky.</em>
</p>

A full-screen **terminal dashboard** for macOS, styled like a tactical command
console. It runs entirely in your terminal window and shows a wall of live
information at a glance: weather, earthquakes, weather alerts, the crypto
market, aircraft overhead, world clocks, a cast of animated voice anchors that
read the data out loud, a live thermal map of Florida, an always-on braille sky
with a weather-reactive flamingo, and a built-in radio playing original music.

Built with [`blessed`](https://github.com/chjj/blessed) and
[`blessed-contrib`](https://github.com/yaronn/blessed-contrib) on a 12×12 grid.

> This is a personal passion project — my first time building something like
> this. It's meant to be fun to look at and to run on a spare screen.

<p align="center">
  <img src="docs/overview.png" alt="The full weatherDash command center: radio spectrum, market, thermal map of Florida, live broadcast with flamingo, world seismic map, radar, alerts and clocks tiled across one screen" width="900">
  <br>
  <em>The whole command center at a glance.</em>
</p>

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
- **Aircraft radar** — planes overhead (live ADS-B), with a per-aircraft analysis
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
- **Live Sky** — a tiny always-on braille scene of the Clermont lakeside, built
  around one star: a **pink flamingo** wading in the water, always awake with his
  head up so you can always tell it's a flamingo. He reacts to the live weather —
  pops a little umbrella when it rains, hunkers down in a storm, leans into the
  wind, blinks, and shifts which leg he's standing on. Around him the **sky always
  animates** to match the real conditions and time of day: a sun with turning rays
  by day; a glowing crescent moon, twinkling stars, and the odd shooting star by
  night; drifting clouds, wind-blown rain, lightning flashes, and fog as the
  weather calls for them. Below, the **lake keeps moving** (rippling, with
  whitecaps when it's breezy). A one-line caption names the condition and
  temperature. It picks everything from a simple logic tree on the weather code,
  so it's lightweight and just runs on its own — no keys, no menu. (No snow — this
  is Clermont, Florida.)
- **Hourly chime** — a town-clock strike + spoken time in the singing "Bells"
  voice at the top of every hour (press `C` to toggle off)
- **Secure radio** — a Winamp-flavored player for the original soundtrack: an
  animated purple spectrum analyzer, a scrolling title, a position bar, and live
  bitrate. Shuffles on launch and loops forever. Drop any audio
  into the `music/` folder and it's picked up automatically
- **Intel feed** — a live log of what the system is doing

## A closer look

**FL Theater — a live thermal map of Florida**

![FL Theater: the state of Florida drawn as a glowing orange-to-red temperature field with a vertical temperature legend, a Clermont forecast header, an hourly strip, and a statewide hot/cool city ranking](docs/fl-theater.png)

*The whole state rendered as a temperature field interpolated from ~23 city sensors, topped with the Clermont forecast and an hourly strip, with a statewide hot/cool ranking along the bottom.*

**Live Sky — a weather-reactive flamingo**

<img src="docs/live-sky.png" alt="A braille-art scene: a pink flamingo standing in a rippling cyan lake under drifting yellow clouds, captioned PARTLY CLOUDY 88F" width="260">

*An always-on braille scene of the Clermont lakeside. The flamingo reacts to the real weather — umbrella in rain, leaning into the wind — while the sky animates to match the conditions and time of day.*

**Vibe Machine — a Winamp-style radio for the original soundtrack**

![Radio panel: a purple spectrum analyzer under "PLAYING NOW: Mikel Jorgensen - weatherDash", with MP3 - STEREO, the next track, and playback key hints](docs/radio.png)

*An animated spectrum analyzer, scrolling title, position bar and live bitrate. Shuffles on launch and loops forever; drop any audio into `music/` and it's picked up automatically.*

**Seismic — global earthquakes on a live world map**

![Seismic panel: a green dot-matrix world map showing the continents, labeled SEISMIC ACTIVITY](docs/seismic.png)

*Worldwide earthquakes from the USGS feed, plotted on a world map with a data table of magnitude, depth, region, age and tsunami flags.*

> The images above are rendered straight from the dashboard's own panels (see [`scripts/record.js`](scripts/record.js)) — not screenshots of a desktop.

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
| `A` | **System Briefing** — a pop-up explaining every panel, its data source, and the keys (`H` / `?` also open it) |
| `Esc` / `q` / `Ctrl-C` | Exit (while the Briefing is open, `Esc` closes it instead) |

## Built to run for days

This is a set-and-forget dashboard meant to live on a spare screen, so it's
hardened to keep running without bogging, freezing, or talking over itself:

- Every data feed has a request timeout and backs off (rather than hammering) on
  errors or rate limits; a feed that fails surfaces its status instead of
  silently freezing on stale numbers, and the whole app has a crash net so one
  bad frame can never take it down.
- Each data panel shows its health at a glance with a small pulsing dot —
  **green** when the feed is fresh, **red** when it's gone stale — so you can
  tell live numbers from frozen ones across the whole board without reading the
  log. The radar says **LINK RETRY** (instead of pretending to scan) while it's
  backed off, and a live broadcast types into the transcript behind a blinking
  cursor, with the panel's border lit **red** while anyone's on the air.
- The broadcasts **and** the hourly chime coordinate so they never double-up or
  talk over each other, even if you mash the broadcast keys, and the radio ducks
  cleanly under anyone speaking — the voice anchors **and** the hourly bells —
  then always comes back up.
- Quitting (or just closing the terminal) always shuts the music and voices off,
  including the startup dial-up sound if you exit while it's still playing —
  nothing keeps playing in the background.

A reliability/endurance sweep on 2026-06-16 closed the remaining edge cases here;
see [IMPLEMENTATION_GUIDE.md](IMPLEMENTATION_GUIDE.md) §2 and
[CLAUDE.md](CLAUDE.md) for the engineering detail.

## Data sources

All feeds are free and need **no account or API key**: USGS (earthquakes),
National Weather Service (alerts), Open-Meteo (weather + marine), CoinGecko
(market), airplanes.live / adsb.lol (aircraft, community ADS-B — the radar uses
both and fails over between them), and Google News (Central Florida headlines
for the news broadcast).

## License

This is **freeware** — free to use, run, study, modify, and share for any
**noncommercial** purpose. You just can't sell it or use it commercially.

- **Code:** [PolyForm Noncommercial License 1.0.0](LICENSE) — read it, learn
  from it, tinker with it, and share it for free; commercial use and selling are
  not permitted. © 2026 Mikel Jorgensen.
- **Music:** the tracks in [`music/`](music/CREDITS.md) are original work by
  **Mikel Jorgensen**, © 2026, **all rights reserved**. They are *not* covered
  by the code license — please don't reuse or redistribute them separately.
- **Sound effects:** the two bundled SFX (`sfx/startup.wav`, `sfx/alert.wav`)
  are **original, procedurally-generated** retro sounds — see
  [`sfx/README.md`](sfx/README.md). They're covered by the code license; swap in
  your own anytime (same filenames).
