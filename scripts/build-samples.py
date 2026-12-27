#!/usr/bin/env python3
"""
Build the bundled piano samples from the Salamander Grand Piano V3 (44.1 kHz/16-bit) WAVs.

  Source:  https://freepats.zenvoid.org/Piano/SalamanderGrandPiano/
           SalamanderGrandPianoV3+20161209_44khz16bit.tar.xz
  Licence: CC-BY 3.0, Alexander Holm (attribution in assets/samples/salamander/LICENSE.txt)

Usage:  python3 scripts/build-samples.py <path to .../44.1khz16bit> [--max-seconds 12]

For each chosen velocity layer and each sampled note (minor thirds from A0), it:
  1. trims leading silence (keeps 1 ms before the first sample above -54 dBFS) to cut latency,
  2. caps the length at --max-seconds with a 2 s linear fade-out (high notes are shorter anyway),
  3. encodes to FLAC with macOS `afconvert` (Chromium decodes FLAC natively).
Writes assets/samples/salamander/<layer>/<Note>.flac and manifest.json.
"""
import argparse
import array
import json
import os
import subprocess
import sys
import tempfile
import wave

# Salamander layer -> the MIDI velocity band we assign to it. Bands are contiguous 1..127.
LAYERS = [
    ("v2", 1, 40),
    ("v6", 41, 62),
    ("v10", 63, 88),
    ("v13", 89, 110),
    ("v16", 111, 127),
]
NOTE_NAMES = ["C", "D#", "F#", "A"]
THRESHOLD = int(32767 * 0.002)  # about -54 dBFS
FADE_SECONDS = 2.0


def sampled_notes():
    """A0, C1, D#1, F#1, A1, ... C8 (the Salamander minor-third grid)."""
    notes = [("A", 0)]
    for octave in range(1, 8):
        notes += [(n, octave) for n in NOTE_NAMES]
    notes.append(("C", 8))
    return [f"{n}{o}" for n, o in notes]


def midi_of(name):
    pcs = {"C": 0, "D#": 3, "F#": 6, "A": 9}
    return 12 * (int(name[-1]) + 1) + pcs[name[:-1]]


def process(src, dst, max_seconds):
    with wave.open(src, "rb") as w:
        ch, width, rate, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        if width != 2:
            raise SystemExit(f"{src}: expected 16-bit audio")
        data = array.array("h", w.readframes(n))
    if sys.byteorder == "big":
        data.byteswap()

    first = next((i // ch for i, s in enumerate(data) if abs(s) > THRESHOLD), 0)
    start = max(0, first - rate // 1000)
    end = min(n, start + int(max_seconds * rate))
    frames = data[start * ch:end * ch]

    total = end - start
    fade = min(int(FADE_SECONDS * rate), total)
    if total >= int(max_seconds * rate) - 1:  # only fade notes we actually cut short
        for f in range(total - fade, total):
            g = (total - f) / fade
            for c in range(ch):
                frames[f * ch + c] = int(frames[f * ch + c] * g)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_path = tmp.name
    try:
        if sys.byteorder == "big":
            frames.byteswap()
        with wave.open(tmp_path, "wb") as out:
            out.setnchannels(ch)
            out.setsampwidth(2)
            out.setframerate(rate)
            out.writeframes(frames.tobytes())
        subprocess.run(["afconvert", "-f", "flac", "-d", "flac", tmp_path, dst], check=True)
    finally:
        os.unlink(tmp_path)
    return start / rate


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source_dir")
    ap.add_argument("--max-seconds", type=float, default=12.0)
    args = ap.parse_args()

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_root = os.path.join(root, "assets", "samples", "salamander")
    manifest = {"source": "Salamander Grand Piano V3 (Alexander Holm), CC-BY 3.0",
                "maxSeconds": args.max_seconds, "layers": [], "notes": []}
    notes = sampled_notes()
    for name in notes:
        manifest["notes"].append({"name": name, "file": name.replace("#", "s") + ".flac",
                                  "midi": midi_of(name)})
    for layer, lo, hi in LAYERS:
        os.makedirs(os.path.join(out_root, layer), exist_ok=True)
        manifest["layers"].append({"id": layer, "minVelocity": lo, "maxVelocity": hi})
        for name in notes:
            src = os.path.join(args.source_dir, f"{name}{layer}.wav")
            dst = os.path.join(out_root, layer, name.replace("#", "s") + ".flac")
            trimmed = process(src, dst, args.max_seconds)
            print(f"{layer} {name:4} trimmed {trimmed * 1000:5.1f} ms lead")
    with open(os.path.join(out_root, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
