# Sound effects

weatherDash plays two short sound effects through the macOS `afplay` tool:

| File | When it plays | Played from |
|------|---------------|-------------|
| `startup.wav` | Once at startup — a 90s dial-up "system online" boot (dial tone → touch-tone dialing → handshake → connect chime) | [`app.js`](../app.js) |
| `alert.wav` | A short attention tone right before a spoken broadcast | [`ui/weatherVoiceModule.js`](../ui/weatherVoiceModule.js) |

## These are original sounds

Both files are **100% original, procedurally generated** — synthesized from
scratch in a deliberately retro (MS-DOS / dial-up / Weather Channel) style by
[`scripts/generate_sfx.py`](../scripts/generate_sfx.py). They contain no
third-party audio, so they ship freely with the project.

To regenerate or tweak them:

```bash
python3 scripts/generate_sfx.py   # needs numpy; rewrites both .wav files
```

The app also runs fine if a file is missing — that sound is simply skipped (no
crash, no error popup).

## Want your own sounds instead?

Replace `startup.wav` / `alert.wav` with your own audio (keep the filenames) and
they'll play automatically — no code change needed. Use anything you have the
rights to: a sound you made, a royalty-free / CC0 clip, etc.
