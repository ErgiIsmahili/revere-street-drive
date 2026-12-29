#!/usr/bin/env python3
"""
Turns the PICTURE lines of a GitHub log back into pictures.

    gh api repos/OWNER/REPO/actions/jobs/JOB_ID/logs | python3 scripts/read-pictures.py some-folder
"""

import base64
import re
import sys
from collections import defaultdict
from pathlib import Path

parts: dict[str, dict[int, str]] = defaultdict(dict)
for line in sys.stdin:
    m = re.search(r"PICTURE (\S+) (\d+) (\S+)", line)
    if m:
        parts[m[1]][int(m[2])] = m[3]
folder = Path(sys.argv[1])
folder.mkdir(parents=True, exist_ok=True)
for name, rows in parts.items():
    path = folder / re.sub(r"[^A-Za-z0-9._-]", "_", name if name.endswith((".png", ".webp")) else f"{name}.jpg")
    path.write_bytes(base64.b64decode("".join(rows[k] for k in sorted(rows))))
    print(path)
