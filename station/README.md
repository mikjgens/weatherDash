# weatherDash • Clermont station

## Run the full board

Use Linux, Node 24.5 or newer and FFmpeg with the Flite filter and MP3 encoder.
From the repository root run

```sh
npm ci
npm run web
```

Open `http://127.0.0.1:8787` in Chromium and press **P** to tune in.
Run `node --test station/web/check.js` in a second terminal to check the running station.
Set `PORT` to change the local port. The server binds to loopback.

| Key | Action |
| --- | --- |
| P / O | Play or pause music / pause only |
| N / R | Next / random track |
| B / I / K / T | Weather / news / markets / combined bulletin |
| C | Toggle automatic reports |
| F | Fullscreen on desktop, switch between stacked panels and the full grid on a phone |
| V | Start or stop a local recording in a supported browser |

Click the footer controls or use the phone toolbar. During a report, a desk key toggles
voice mute. Music keeps playing quietly underneath. With music playing and AUTO on,
weather runs at :00 and :45 Eastern, local news at :15 and markets at :30. A busy
desk skips its next slot. Reports use the Mac app’s narrative functions and local
Flite speech. Character voices differ from the Mac. The web schedule replaces the
Mac hourly chime. Missing marine data permits an inland-only brief. A combined report
falls back to weather if the other desks lack recent data.

### Clermont Sky

Tap the flamingo to say hello. In calm weather, watch for a fish breaking the
surface. When it rains, the bird tucks an umbrella under its wing. The browser
draws [the lake](web/lake.js) directly onto the recording canvas using the same
weather classification as the terminal. The original braille scene still runs
in the Mac app and the two-panel pilot. No additional weather calls are needed.

### Playback and capture

One server polls the feeds, renders the original terminal panels and sends changed
rows to viewers. Each browser runs its own playlist and schedule. The radio spectrum,
transcript and controls are painted on the same 1920×1080 canvas used for recording.
Portrait mode stacks crops of this canvas. Unavailable NWS checks show an unknown
alert status. Consult [weather.gov](https://www.weather.gov/) for official warnings.

Keep the tab in the foreground. Recording uses browser memory and stops after ten
minutes. Chromium saves WebM with the mixed audio. For a continuous channel the
next step is to keep one dedicated player running on the host, route its picture
and sound to FFmpeg and rehearse unlisted on YouTube. Browser timers can be
throttled in background tabs. A public site also needs a decision on serving the
bundled music directly versus embedding the channel.

## Earlier two-panel Linux pilot

On Linux use Node 24, Python 3 with Pillow, DejaVu Sans Mono and FFmpeg with
libx264, AAC and showfreqs. On Ubuntu the system packages for the last three
are `python3-pil fonts-dejavu-core ffmpeg`. From the repo root run

```sh
npm ci
python3 station/pilot.py /tmp/clermont.mp4 --seconds 30 --track "Azure Drift"
```

Choose a new output filename and a [bundled MP3 title](../music/CREDITS.md).
A take runs 1–600 seconds and repeats the chosen track if needed. The recorder
waits five seconds for the staggered Florida probes, then captures in real time.
It uses Open-Meteo over HTTPS. Check the forecast and observation time in the
video before sharing. A missing Clermont reading shows SYNCING. Partial regional
coverage can still produce an interpolated map.

The Node process renders a 128×36 terminal in memory. The existing map and
braille sky share one Clermont reading. Python paints changed cells at 10 Hz.
FFmpeg adds the stereo spectrum and encodes 720p30 H.264 with AAC. The Mac
voices, VLC, news, markets and keyboard controls stay in the interactive app.
This command only writes a local file.
