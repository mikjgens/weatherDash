#!/usr/bin/env python3
"""
generate_sfx.py — synthesize weatherDash's original system sounds.

These are 100% original, procedurally-generated bleeps in a deliberately retro
(MS-DOS / dial-up / Weather Channel) style. They contain no third-party audio,
so they ship freely with the project under the same license as the code.

Run:  python3 scripts/generate_sfx.py
Out:  sfx/startup.wav   (90s dial-up "system online" boot)
      sfx/alert.wav     (broadcast attention tone)

Requires: numpy (stdlib `wave` handles the file writing).
"""

import os
import wave
import struct
import numpy as np

SR = 22050  # 90s-authentic SoundBlaster-era sample rate; tiny files
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "sfx")


def tone(freq, dur, wave_kind="sine", amp=0.6, detune=0.0):
    """One tone. wave_kind: sine | square | (defaults sine)."""
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    if wave_kind == "square":
        # band-limited-ish square via summed odd harmonics (warm, not harsh)
        sig = np.zeros(n)
        for k in (1, 3, 5, 7):
            sig += np.sin(2 * np.pi * freq * k * t) / k
        sig *= 0.8
    else:
        sig = np.sin(2 * np.pi * freq * t)
        if detune:
            sig += 0.5 * np.sin(2 * np.pi * (freq * (1 + detune)) * t)
    return amp * sig


def dual(f1, f2, dur, amp=0.5):
    """Two simultaneous tones (dial tone / DTMF / handshake warble)."""
    return tone(f1, dur, amp=amp) + tone(f2, dur, amp=amp)


def env(sig, fade=0.006):
    """Click-free: short raised-cosine fade in/out on a segment."""
    n = len(sig)
    f = max(1, int(SR * fade))
    f = min(f, n // 2)
    if f > 0:
        ramp = 0.5 * (1 - np.cos(np.linspace(0, np.pi, f)))
        sig[:f] *= ramp
        sig[-f:] *= ramp[::-1]
    return sig


def silence(dur):
    return np.zeros(int(SR * dur))


def noise_screech(dur, f_lo=900, f_hi=2600, amp=0.35):
    """A short, tasteful modem-handshake hiss: bandpassed noise, warbled."""
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    raw = np.random.default_rng(1990).standard_normal(n)
    # cheap bandpass: difference-of-lowpasses via cumulative smoothing
    def lp(x, a):
        y = np.empty_like(x)
        acc = 0.0
        for i in range(len(x)):
            acc = a * x[i] + (1 - a) * acc
            y[i] = acc
        return y
    band = lp(raw, f_hi / SR) - lp(raw, f_lo / SR)
    # warble it with a couple of carriers so it reads as "modem", not "static"
    band *= (1 + 0.6 * np.sin(2 * np.pi * 12 * t))
    band += 0.4 * np.sin(2 * np.pi * 1200 * t) * np.sin(2 * np.pi * 7 * t)
    band /= np.max(np.abs(band)) + 1e-9
    return amp * band


def build_startup():
    """Dial tone -> touch-tone dialing 1-9-9-0 -> handshake -> 'connected' chime."""
    DTMF = {  # standard low/high pairs (telephony constants, not copyrightable)
        "1": (697, 1209), "9": (852, 1477), "0": (941, 1336),
    }
    parts = []
    # 1) US dial tone (350 + 440 Hz)
    parts.append(env(dual(350, 440, 0.45, amp=0.32)))
    parts.append(silence(0.06))
    # 2) dial "1990"
    for d in "1990":
        lo, hi = DTMF[d]
        parts.append(env(dual(lo, hi, 0.12, amp=0.40)))
        parts.append(silence(0.045))
    parts.append(silence(0.06))
    # 3) handshake: two carrier warbles + a short screech
    parts.append(env(tone(1200, 0.14, amp=0.32)))
    parts.append(env(tone(2400, 0.14, amp=0.32)))
    parts.append(env(noise_screech(0.42), fade=0.02))
    parts.append(silence(0.05))
    # 4) "connected!" — bright ascending arpeggio resolving up an octave
    for f in (523.25, 659.25, 783.99):  # C5 E5 G5
        parts.append(env(tone(f, 0.11, amp=0.5, detune=0.004)))
    # final shimmering C6 with a 5th on top
    chord = tone(1046.5, 0.55, amp=0.5, detune=0.004) + tone(1568.0, 0.55, amp=0.22)
    t = np.linspace(0, 0.55, len(chord), endpoint=False)
    chord *= (1 + 0.15 * np.sin(2 * np.pi * 6 * t))  # gentle shimmer
    parts.append(env(chord, fade=0.04))
    return np.concatenate(parts)


def build_alert():
    """Tactical attention tone: two rising pulses x2, then a confirming low tone."""
    parts = []
    for _ in range(2):
        parts.append(env(tone(660, 0.16, wave_kind="square", amp=0.42)))
        parts.append(silence(0.05))
        parts.append(env(tone(990, 0.16, wave_kind="square", amp=0.42)))
        parts.append(silence(0.07))
    # resolving confirmation: a clean descending sine pair
    parts.append(env(tone(880, 0.18, amp=0.5)))
    parts.append(env(tone(587.33, 0.34, amp=0.5, detune=0.003), fade=0.03))
    return np.concatenate(parts)


def write_wav(path, sig):
    sig = sig / (np.max(np.abs(sig)) + 1e-9) * 0.89  # normalize to ~ -1 dBFS
    pcm = np.int16(np.clip(sig, -1, 1) * 32767)
    with wave.open(path, "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", s) for s in pcm))
    print(f"wrote {path}  ({len(pcm)/SR:.2f}s, {os.path.getsize(path)//1024} KB)")


if __name__ == "__main__":
    os.makedirs(OUT_DIR, exist_ok=True)
    write_wav(os.path.join(OUT_DIR, "startup.wav"), build_startup())
    write_wav(os.path.join(OUT_DIR, "alert.wav"), build_alert())
