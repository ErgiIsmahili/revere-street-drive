#!/usr/bin/env python3
"""Fixes self-intersecting complex building polygons (especially Northgate Shopping Center idx=2805)
by re-extracting their clean, topology-preserving OSM footprints from scripts/.cache/revere-full-osm.json,
and refines Northgate ATM booth heights to match real exterior photos."""

import json
import math
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CITY_PATH = ROOT / "src/data/revere-city.json"
OSM_PATH = ROOT / "scripts/.cache/revere-full-osm.json"

with open(CITY_PATH) as f:
    city = json.load(f)
with open(OSM_PATH) as f:
    osm = json.load(f)

meta = city["meta"]
R = 6378137.0
center_mx = (meta["minMercX"] + meta["maxMercX"]) * 0.5
center_my = (meta["minMercY"] + meta["maxMercY"]) * 0.5
cos_lat = math.cos(math.radians(meta["centerLat"]))


def latlon_to_world(lat: float, lon: float):
    mx = R * math.radians(lon)
    my = R * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))
    return [round((mx - center_mx) * cos_lat, 1), round(-(my - center_my) * cos_lat, 1)]


def seg_inter(a, b, c, d):
    def orient(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    o1, o2 = orient(a, b, c), orient(a, b, d)
    o3, o4 = orient(c, d, a), orient(c, d, b)
    return (o1 * o2 < -1e-6) and (o3 * o4 < -1e-6)


def is_self_intersecting(pts):
    n = len(pts)
    if n < 4:
        return False
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            c, d = pts[j], pts[(j + 1) % n]
            if seg_inter(a, b, c, d):
                return True
    return False


def dedup_pts(pts):
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.35:
            out.append(p)
    if len(out) > 2 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < 0.35:
        out.pop()
    return out


def rdp_open(pts, eps):
    if len(pts) <= 2:
        return pts
    ax, az = pts[0]
    bx, bz = pts[-1]
    dx, dz = bx - ax, bz - az
    l2 = dx * dx + dz * dz
    max_d = -1.0
    idx = 0
    for i in range(1, len(pts) - 1):
        px, pz = pts[i]
        if l2 < 1e-8:
            d = math.hypot(px - ax, pz - az)
        else:
            t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / l2))
            d = math.hypot(px - (ax + t * dx), pz - (az + t * dz))
        if d > max_d:
            max_d = d
            idx = i
    if max_d > eps:
        left = rdp_open(pts[: idx + 1], eps)
        right = rdp_open(pts[idx:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def simplify_ring_safe(pts, max_pts=40):
    pts = dedup_pts(pts)
    if len(pts) <= max_pts and not is_self_intersecting(pts):
        return pts
    # Split ring at farthest vertex from pts[0] and apply RDP with increasing epsilon
    far_i = max(range(1, len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
    best = pts
    for eps in (0.4, 0.7, 1.0, 1.4, 2.0, 2.8, 4.0, 6.0):
        a = rdp_open(pts[: far_i + 1], eps)
        b = rdp_open(pts[far_i:] + [pts[0]], eps)
        cand = dedup_pts(a[:-1] + b[:-1])
        if len(cand) >= 4 and not is_self_intersecting(cand):
            best = cand
            if len(cand) <= max_pts:
                return cand
    return best


# Index OSM nodes and building ways
nodes = {}
ways = {}
for el in osm["elements"]:
    if el["type"] == "node":
        nodes[el["id"]] = (el["lat"], el["lon"])
    elif el["type"] == "way" and el.get("tags", {}).get("building"):
        ways[el["id"]] = el

# Known broken building index -> raw OSM way ID
WAY_FIXES = {
    2805: 29662182,    # Northgate Shopping Center (Bank of America / Burlington / CVS)
    7829: 29893316,    # Garfield Elementary / Middle School
    11068: 215849607,  # 21 Overlook Ridge Terrace Apartments
    11890: 1241981265, # Residential complex
}

bs = city["buildings"]
for idx, wid in WAY_FIXES.items():
    w = ways[wid]
    raw = [latlon_to_world(*nodes[nid]) for nid in w["nodes"] if nid in nodes]
    if raw and raw[0] == raw[-1]:
        raw = raw[:-1]
    # Ensure CCW winding
    area = 0.0
    for i in range(len(raw)):
        a, b = raw[i], raw[(i + 1) % len(raw)]
        area += a[0] * b[1] - b[0] * a[1]
    if area < 0:
        raw.reverse()
    clean = simplify_ring_safe(raw, max_pts=48)
    assert not is_self_intersecting(clean), f"Still self-intersecting for idx={idx}!"
    bs[idx]["p"] = clean
    print(f"Fixed idx={idx} ({bs[idx].get('n', 'unnamed')}): raw={len(raw)} -> clean={len(clean)} pts (self-intersect=False)")

# Refine Northgate standalone ATM booth heights to match real exterior photos (3.6m compact brick/canopy booths)
if bs[10879].get("br") == "boa":
    bs[10879]["h"] = 3.6
if bs[1349].get("br") == "easternbank":
    bs[1349]["h"] = 3.6

# Verify ZERO self-intersecting buildings across the entire city!
bad = [i for i, b in enumerate(bs) if is_self_intersecting(b["p"])]
print(f"Total self-intersecting buildings remaining across {len(bs)} buildings: {len(bad)}")
if bad:
    raise RuntimeError(f"Remaining self-intersecting buildings: {bad}")

with open(CITY_PATH, "w") as f:
    json.dump(city, f, separators=(",", ":"))
print("Saved clean src/data/revere-city.json successfully.")
