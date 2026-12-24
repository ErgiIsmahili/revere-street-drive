"""Compares the pictures of the new version with ones the current version makes on the same machine."""
import json, sys
from pathlib import Path
sys.argv = sys.argv[:1] + sys.argv[1:]
root = Path(sys.argv[1]); sys.path.insert(0, str(root / "scripts"))
import importlib.util
spec = importlib.util.spec_from_file_location("gc", root / "scripts/golden-check.py"); gc = importlib.util.module_from_spec(spec); spec.loader.exec_module(gc)
a, b, noise = map(Path, sys.argv[2:5]); d = json.loads((root / "tests/streetview-anchors.json").read_text())["defaults"]; bad = 0
for f in sorted(a.glob("*.png")):
    m, c, img = gc.compare_images(f, b / f.name, d["pixelChannelThreshold"]); nm, nc, _ = gc.compare_images(f, noise / f.name, d["pixelChannelThreshold"])
    ok = m <= d["maxMeanDiff"] and c <= d["maxChangedPct"]; bad += not ok; img.save(b / f"diff-{f.name}")
    print(f"COMPARE {'PASS' if ok else 'FAIL'} {f.stem:22s} new-vs-current mean={m:.2f} changed={c:.2f}% | current-vs-itself mean={nm:.2f} changed={nc:.2f}%", flush=True)
sys.exit(1 if bad else 0)
