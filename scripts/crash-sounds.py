"""Makes the sounds of crashes (src/assets/crashes.wav, src/data/crashClips.ts) out of recordings that others have cut already.

  python3 scripts/crash-sounds.py FOLDER

FOLDER holds clones of these public repositories, each under its own name. What was recorded, by whom, and under which
license is in public/sounds/CREDITS.md. src/game/crashVoice.ts puts a crash together from them.

  matthewthedude/rallybench, devvinish/vinish-games-assets

Needs numpy, scipy and ffmpeg.
"""
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import signal

SOURCES = Path(sys.argv[1]) if len(sys.argv) > 1 else sys.exit(__doc__)
ROOT = Path(__file__).resolve().parent.parent
FULL = 48000
RATE = 24000
# Silence between two of them, so that none runs into the next
GAP = 64

# What is taken from the first one: its name there, and which of its versions. Three of a kind are a nudge, a hit and a hard hit
TAKES = {
    "crumple": [("crumple_soft", (2, 3, 4)), ("crumple_mid", (1, 2, 4)), ("crumple_hard", (0, 1, 3, 4))],
    "metal": [("hit_asphalt_soft", (1, 4)), ("hit_asphalt_mid", (0, 4)), ("hit_asphalt_hard", (1, 4))],
    "stone": [("hit_stone_soft", (2, 4)), ("hit_stone_mid", (0, 4)), ("hit_stone_hard", (3, 4))],
    "wood": [("hit_post", (1, 3)), ("hit_tree_mid", (2, 3)), ("hit_tree_hard", (2, 4))],
    "sheet": [("hit_sign", (1, 2, 4))],
    "loose": [("part_loose", (0, 2, 4))],
    "torn": [("tear_bumper", (0, 2, 4))],
    "lands": [("bounce_bumper", (0, 3))],
    "clatter": [("bounce_small", (0, 1, 3))],
    "lamp": [("glass_lamp", (0, 2, 3))],
    "shards": [("glass_fall_road", (0, 3, 4))],
}
# From the second one: where in its file (s)
WHOLE = [(0.121, 1.55), (2.340, 0.98)]
# What goes on for as long as something is dragged along: what to cut out of it (s), which then runs round without a seam
LOOPS = {"grinds": ("loop_scrape_stone", 0.5, 2.4), "rubs": ("loop_scrape_wood", 1.0, 2.2)}
SEAM = 0.3


def decode(what, sound=None):
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", what, "-f", "f32le", "-ar", str(FULL), "-ac", "1", "-"], input=sound, stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(out, "<f4").astype(float)


def pack():
    """All sounds of the first one in a row, and where each of them is."""
    file = (SOURCES / "rallybench/public/assets/audio/crash.pack").read_bytes()
    size = struct.unpack("<I", file[4:8])[0]
    head = json.loads(file[8 : 8 + size])
    part = head["arrays"]["ogg"]
    tape = decode("-", file[8 + size + part["offset"] :][: part["bytes"]])
    # A click near the start tells how much silence the decoder has put in front
    off = int(np.argmax(np.abs(tape[: 3 * head["meta"]["mark"]]))) - head["meta"]["mark"]
    return tape[max(0, off) :], head["meta"]["at"]


def thinner(wave):
    """At half the rate, without the rumble below what any speaker plays."""
    wave = signal.sosfilt(signal.butter(2, 38, "high", fs=FULL, output="sos"), wave)
    return signal.resample_poly(wave, 1, FULL // RATE)


def ends(wave, soft=0.12):
    """Up to where nothing is left of it, and out softly."""
    loud = np.maximum.accumulate(np.abs(wave[::-1]))[::-1]
    wave = wave[: max(1, int(np.argmax(loud < loud[0] * 0.006)) or len(wave))].copy()
    n = min(len(wave) // 3, int(soft * RATE))
    wave[-n:] *= np.linspace(1, 0, n) ** 2
    return wave


def begins(wave, soft=0.003):
    """From where it really starts: a blow has to be heard the moment it is seen."""
    n = int(soft * RATE)
    wave = wave[max(0, int(np.argmax(np.abs(wave) > np.abs(wave).max() * 0.4)) - n) :].copy()
    wave[:n] *= np.linspace(0, 1, n)
    return wave


def even(wave):
    """As loud as all the others where it is loudest, by what a phone can play of it. How loud each is heard is up to the game."""
    heard = signal.sosfilt(signal.butter(2, 250, "high", fs=RATE, output="sos"), wave)
    n = int(0.06 * RATE)
    most = np.sqrt(np.convolve(heard**2, np.ones(n) / n, "same").max())
    return wave * min(0.16 / most, 0.97 / np.abs(wave).max())


def to_mulaw(wave):
    """One byte for each sample, in the way of telephones: loud and quiet ones get the same share of noise."""
    s = np.clip(np.round(wave * 32767), -32635, 32635).astype(int)
    size = np.abs(s) + 132
    octave = np.floor(np.log2(size)).astype(int) - 7
    return (~(np.where(s < 0, 0x80, 0) | octave << 4 | (size >> (octave + 3)) & 0xF) & 0xFF).astype(np.uint8)


tape, at = pack()
row, length = [], 0
clips = {}


def put(wave):
    global length
    row.extend([wave, np.zeros(GAP)])
    spot = [length, len(wave)]
    length += len(wave) + GAP
    return spot


for name, kinds in TAKES.items():
    clips[name] = [[put(even(ends(begins(thinner(tape[at[kind][i][0] :][: at[kind][i][1]]))))) for i in which] for kind, which in kinds]

other = decode(str(SOURCES / "vinish-games-assets/lanewhip/snd/lw-sfx.mp3"))
clips["whole"] = [[put(even(ends(begins(thinner(other[int(a * FULL) :][: int(n * FULL)]))))) for a, n in WHOLE]]

for name, (kind, start, seconds) in LOOPS.items():
    [[first, count]] = at[kind]
    wave = thinner(tape[first : first + count])[int(start * RATE) :]
    n, seam = int(seconds * RATE), int(SEAM * RATE)
    loop = wave[:n].copy()
    fade = np.linspace(0, np.pi / 2, seam)
    # Its start comes in while what would come after its end goes out
    loop[:seam] = loop[:seam] * np.sin(fade) + wave[n : n + seam] * np.cos(fade)
    clips[name] = [[put(loop / np.sqrt(np.mean(loop**2)) * 0.12)]]

data = to_mulaw(np.concatenate(row)).tobytes()
data += b"\xff" * (len(data) % 2)
fmt = struct.pack("<HHIIHHH", 7, 1, RATE, RATE, 1, 8, 0)
body = b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"fact" + struct.pack("<II", 4, len(data)) + b"data" + struct.pack("<I", len(data)) + data
(ROOT / "src/assets/crashes.wav").write_bytes(b"RIFF" + struct.pack("<I", len(body)) + body)

names = " | ".join(f"'{name}'" for name in clips)
lines = "\n".join(f"  {name}: {json.dumps(kinds)}," for name, kinds in clips.items())
(ROOT / "src/data/crashClips.ts").write_text(f"""/**
 * Where each recording sits in src/assets/crashes.wav: its first sample and how many there are. Those in one list are the same
 * thing once more. Where there are three lists, they are a nudge, a hit and a hard hit. Written by scripts/crash-sounds.py.
 */
export type Clip = readonly [at: number, length: number];

export const CRASH_RATE = {RATE};

export type ClipName = {names};

export const CRASH_CLIPS: Readonly<Record<ClipName, readonly (readonly Clip[])[]>> = {{
{lines}
}};
""")
print(f"{length / RATE:.1f} s, {len(data) / 1e6:.2f} MB")
