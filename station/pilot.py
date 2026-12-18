"""Record a bounded local weatherDash pilot. No desktop or stream key needed."""
import argparse
import json
import os
import subprocess
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FPS = 10
FONT = ImageFont.truetype("DejaVuSansMono.ttf", 16)
HEIGHTS = " ▁▂▃▄▅▆▇█"


@lru_cache(maxsize=4096)
def tile(ch, fg, bg):
    image = Image.new("RGB", (10, 20), bg)
    draw = ImageDraw.Draw(image)
    if ch in HEIGHTS and ch:
        height = round(HEIGHTS.index(ch) * 2.5)
        if height:
            draw.rectangle((0, 20-height, 9, 19), fill=fg)
    elif ch == "│":
        draw.line((5, 0, 5, 19), fg)
    elif ch == "▀":
        draw.rectangle((0, 0, 9, 9), fill=fg)
    elif ch and 0x2800 <= ord(ch[0]) <= 0x28ff:
        # Braille dots have a fixed 2x4 grid, independent of font coverage.
        for i, bit in enumerate((1, 8, 2, 16, 4, 32, 64, 128)):
            if ord(ch[0]) & bit:
                x, y = 1 + 5*(i % 2), 1 + 5*(i // 2)
                draw.rectangle((x, y, x+2, y+2), fill=fg)
    elif ch:
        draw.text((5, 10), ch, font=FONT, anchor="mm", fill=fg)
    return image


def render(board, pipe):
    palette = [tuple(rgb) for rgb in json.loads(board.readline())]
    image = Image.new("RGB", (1280, 720))
    previous = None
    for line in board:
        rows = json.loads(line)
        for y, row in enumerate(rows):
            if previous and row == previous[y]:
                continue
            for x, (attr, ch) in enumerate(row):
                if previous and row[x] == previous[y][x]:
                    continue
                fg, bg = (attr >> 9) & 511, attr & 511
                image.paste(tile(ch, palette[fg] if fg < 256 else (235, 235, 235),
                                 palette[bg] if bg < 256 else (0, 0, 0)), (10*x, 20*y))
        pipe.write(image.tobytes())
        previous = rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--seconds", type=int, default=30)
    parser.add_argument("--track", default="Azure Drift")
    args = parser.parse_args()
    music = ROOT / "music" / f"{args.track} - Mikel Jorgensen - weatherDash.mp3"
    if music not in (ROOT / "music").glob("*.mp3"):
        parser.error("Use a bundled title from music/CREDITS.md")
    if not 1 <= args.seconds <= 600 or args.output.suffix != ".mp4" or args.output.exists():
        parser.error("Use 1–600 seconds and a new .mp4 filename")
    # The spectrum is sampled from the same audio that goes into the AAC track.
    filters = (f"[1:a]showfreqs=s=52x40:r={FPS}:fscale=log:ascale=log:"
               "colors=0xa37aff|0xee74ce,scale=520:80:flags=neighbor,drawgrid=w=10:h=80:t=1:c=black[bars];"
               "[0:v][bars]overlay=740:600:shortest=1,tpad=stop_mode=clone:stop_duration=0.1,fps=30[out]")
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-n",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1280x720", "-r", str(FPS),
           "-i", "pipe:0", "-stream_loop", "-1", "-i", str(music),
           "-filter_complex", filters, "-map", "[out]", "-map", "1:a:0",
           "-t", str(args.seconds), "-c:v", "libx264", "-preset", "veryfast",
           "-pix_fmt", "yuv420p", "-g", "60", "-c:a", "aac", "-b:a", "160k",
           "-movflags", "+faststart", str(args.output.resolve())]
    env = dict(os.environ, TZ="America/New_York", NODE_USE_ENV_PROXY="1")
    with subprocess.Popen(["node", "station/board.js", args.track, str(FPS*args.seconds), str(FPS)],
                          cwd=ROOT, env=env, stdout=subprocess.PIPE) as board:
        try:
            with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
                render(board.stdout, encoder.stdin)
            if board.wait() or encoder.returncode:
                raise SystemExit("Pilot recording failed")
        finally:
            if board.poll() is None:
                board.terminate()


if __name__ == "__main__":
    main()
