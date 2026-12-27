#!/usr/bin/env python3
"""Prints files into the log of a GitHub run, for scripts/read-pictures.py to turn them back into files: python3 scripts/print-files.py FILE..."""

import base64
import sys
from pathlib import Path

for path in map(Path, sys.argv[1:]):
    data = base64.b64encode(path.read_bytes()).decode()
    for i in range(0, len(data), 30_000):
        print(f"PICTURE {path.name} {i // 30_000:03d} {data[i:i + 30_000]}", flush=True)
