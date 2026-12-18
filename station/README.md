# weatherDash • Clermont broadcast pilot

A little Lake County station for the second screen. The sky changes with the weather.
The flamingo stays up after dark. The bars follow Mikel Jorgensen’s original music.

## Record a local take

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

## Path to a live channel

1. **Rehearse on Oracle.** Measure an available Always Free VM under sustained
   load. Add continuous playlist playback with track metadata, a stale-data
   indicator, reconnects and service restart. Keep the stream key on the host
   and redact it from logs. Test unlisted on YouTube over RTMPS. Check sync,
   text after YouTube compression, dropped frames and recovery after a restart.
   At 4 Mbps video plus 160 kbps audio, one 30-day uplink uses about 1.35 TB
   before overhead. Check current tenancy allowances and data provider terms
   before going public.
2. **Give phones a front door.** Host a static page on Cloudflare Pages or
   the same VM. Embed YouTube for playback and chat access via a channel link.
   Keep the forecast and track readable in portrait with a small now-playing
   JSON feed from the station. Share cached readings across viewers.
3. **Make it a ritual.** Try a sunset hour with a slower rotation and a short
   local weather break. Keep the rest of the hour easy to leave on.
