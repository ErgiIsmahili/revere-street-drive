#!/usr/bin/env python3
"""How many of the homes and shops of each street are matched to photos, the lowest first: python3 scripts/coverage.py [how many streets]

Counted are the buildings that get their look from houseSpecs.json or blockSpecs.json, or that have a model or a brand of their own
(verified-businesses.json, landmarks). Sheds and garages do not count. The last line says how many of the others at least have the roof
that the aerial photo shows (homeRoofs.json); their fronts are still a guess.
"""

import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(__file__).parent.parent / "src/data"


def load(name: str):
    return json.loads((DATA / name).read_text())


def centroids(node, found: list) -> list:
    """Where the buildings with a model of their own stand."""
    if isinstance(node, dict):
        match = node.get("match")
        if isinstance(match, dict) and "centroid" in match:
            found.append(match["centroid"])
        for value in node.values():
            centroids(value, found)
    elif isinstance(node, list):
        for value in node:
            centroids(value, found)
    return found


def coverage() -> tuple[Counter, Counter, int]:
    specs = defaultdict(list)
    for x, z in [s["at"] for s in load("houseSpecs.json")["houses"]] + [s["at"] for s in load("blockSpecs.json")["blocks"]]:
        specs[round(x / 10), round(z / 10)].append((x, z, 2.5))
    for x, z in centroids(load("verified-businesses.json"), []):
        specs[round(x / 10), round(z / 10)].append((x, z, 3))
    # Landmarks modeled by hand: heroLandmarks.ts lists where each stands
    for x, z in re.findall(r"key: '\w+', cx: (-?[\d.]+), cz: (-?[\d.]+)", (DATA.parent / "game" / "heroLandmarks.ts").read_text()):
        specs[round(float(x) / 10), round(float(z) / 10)].append((float(x), float(z), 3))
    # Torn down and left out of the game: by address (the trailer park), by a first corner that is a little off, and by exact first corner
    source = (DATA / "goneBuildings.ts").read_text()
    gone = set(re.findall(r"'(-?[\d.]+,-?[\d.]+)'", source))
    park = set(re.findall(r"'([^']+)'", re.search(r"TRAILER_PARK = \[(.*?)\]", source)[1]))
    corners = [(float(x), float(z)) for x, z in re.findall(r"\[(-?[\d.]+), (-?[\d.]+)\]", re.search(r"CORNERS: Pt\[\] = \[(.*)\];", source)[1])]

    def torn_down(b: dict) -> bool:
        x, z = b["p"][0]
        return "{:g},{:g}".format(x, z) in gone or b.get("ad") in park or any(abs(x - cx) < 0.2 and abs(z - cz) < 0.2 for cx, cz in corners)

    seen = {k for k, v in load("homeRoofs.json")["at"].items() if v[0] != "?"}
    everything, matched, roofs = Counter(), Counter(), 0
    for b in load("revere-city.json")["buildings"]:
        street = re.sub(r"^(?:[\d\-/ ]+[A-Za-z]?;?\s*)+\s(?=[A-Z])", "", b.get("ad") or "").strip()
        if not street or "ob" not in b or b.get("a") == 6 or torn_down(b):
            continue
        x, z = b["ob"][:2]
        cx, cz = (sum(p[i] for p in b["p"]) / len(b["p"]) for i in (0, 1))
        near = [s for i in (-1, 0, 1) for j in (-1, 0, 1) for s in specs.get((round(x / 10) + i, round(z / 10) + j), ())]
        everything[street] += 1
        if b.get("br") or any(min(math.dist(s[:2], (x, z)), math.dist(s[:2], (cx, cz))) < s[2] for s in near):
            matched[street] += 1
        elif f"{math.floor(x + 0.5)},{math.floor(z + 0.5)}" in seen:
            roofs += 1
    return everything, matched, roofs


if __name__ == "__main__":
    everything, matched, roofs = coverage()
    order = sorted(everything, key=lambda s: (round(100 * matched[s] / everything[s]), -everything[s]))
    for street in order[: int(sys.argv[1]) if len(sys.argv) > 1 else None]:
        print(f"{100 * matched[street] / everything[street]:4.0f}%  {matched[street]:4d} of {everything[street]:4d}  {street}")
    total, done = sum(everything.values()), sum(matched.values())
    none = [s for s in everything if not matched[s]]
    print(f"\n{done} of {total} buildings ({100 * done / total:.1f}%) on {len(everything)} streets; {len(none)} streets have none yet, with {sum(everything[s] for s in none)} buildings")
    print(f"{roofs} others ({100 * roofs / total:.1f}%) have the roof seen in the aerial photo")
