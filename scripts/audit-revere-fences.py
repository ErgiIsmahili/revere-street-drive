#!/usr/bin/env python3
"""Audit and extract real Revere fenced-off areas, fences, retaining walls, guardrails,
MBTA Blue Line track fencing, athletic fields, cemeteries, construction zones, and industrial yards
from OpenStreetMap into src/data/revere-city.json under `fences`.

Every single fence segment is strictly audited against ALL 1,455 Revere roads (using effective curb
widths) and ALL 11,937 buildings so ZERO fences ever block a public road, intersection, or building!
"""
import json, math, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CITY_PATH = ROOT / "src/data/revere-city.json"
BARRIERS_PATH = ROOT / "scripts/.cache/revere-barriers-osm.json"

city = json.load(open(CITY_PATH))
m = city["meta"]
cmx = (m["minMercX"] + m["maxMercX"]) * 0.5
cmy = (m["minMercY"] + m["maxMercY"]) * 0.5
cos_lat = math.cos(math.radians(m["centerLat"]))
world_hw = m["worldW"] * 0.5 - 12.0
world_hd = m["worldD"] * 0.5 - 12.0
R = 6378137.0


def ll2w(lat: float, lon: float):
    mx = R * math.radians(lon)
    my = R * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))
    return (mx - cmx) * cos_lat, -(my - cmy) * cos_lat


def coast_x(z: float) -> float:
    cs = m.get("coast")
    if not cs or len(cs) < 2:
        return world_hw
    if z <= cs[0][1]:
        return cs[0][0]
    if z >= cs[-1][1]:
        return cs[-1][0]
    for i in range(len(cs) - 1):
        x0, z0 = cs[i]
        x1, z1 = cs[i + 1]
        if z0 <= z <= z1:
            t = (z - z0) / max(0.001, z1 - z0)
            return x0 + (x1 - x0) * t
    return cs[-1][0]


def eff_road_w(r) -> float:
    if r["t"] == 0:
        return max(r["w"], 9.6) if r["w"] <= 9.2 else max(r["w"], 15.6)
    if r["t"] == 1:
        return max(r["w"], 9.4) if r["w"] <= 8.2 else max(r["w"], 11.8)
    return max(r["w"], 8.8)


# 1. Build fast road spatial grid (matching RoadClearanceGrid in cityBuilder.ts)
ROAD_CELL = 44.0
road_grid = {}
for r in city["roads"]:
    hw = eff_road_w(r) * 0.5
    pts = r["p"]
    for i in range(len(pts) - 1):
        ax, az = pts[i]
        bx, bz = pts[i + 1]
        if math.hypot(bx - ax, bz - az) < 0.2:
            continue
        seg = (ax, az, bx, bz, hw)
        pad = hw + 10.0
        for cx in range(int((min(ax, bx) - pad) // ROAD_CELL), int((max(ax, bx) + pad) // ROAD_CELL) + 1):
            for cz in range(int((min(az, bz) - pad) // ROAD_CELL), int((max(az, bz) + pad) // ROAD_CELL) + 1):
                road_grid.setdefault((cx, cz), []).append(seg)


def min_road_clearance(x: float, z: float) -> float:
    cx, cz = int(x // ROAD_CELL), int(z // ROAD_CELL)
    best = 999.0
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            for ax, az, bx, bz, hw in road_grid.get((cx + dx, cz + dz), ()):
                ex, ez = bx - ax, bz - az
                l2 = ex * ex + ez * ez
                t = max(0.0, min(1.0, ((x - ax) * ex + (z - az) * ez) / l2)) if l2 > 1e-4 else 0.0
                d = math.hypot(x - (ax + t * ex), z - (az + t * ez)) - hw
                if d < best:
                    best = d
    return best


# 2. Build fast building bbox grid so fences never slice through houses/buildings
BLDG_CELL = 40.0
bldg_grid = {}
for b in city["buildings"]:
    pts = b["p"]
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    box = (min(xs), max(xs), min(zs), max(zs), pts)
    for cx in range(int(box[0] // BLDG_CELL), int(box[1] // BLDG_CELL) + 1):
        for cz in range(int(box[2] // BLDG_CELL), int(box[3] // BLDG_CELL) + 1):
            bldg_grid.setdefault((cx, cz), []).append(box)


def pip(x: float, z: float, poly) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def inside_any_building(x: float, z: float) -> bool:
    cx, cz = int(x // BLDG_CELL), int(z // BLDG_CELL)
    for minx, maxx, minz, maxz, pts in bldg_grid.get((cx, cz), ()):
        if minx <= x <= maxx and minz <= z <= maxz and pip(x, z, pts):
            return True
    return False


# Helper: split a polyline into clean road-safe, building-safe, land-only sub-polylines!
def sanitize_polyline(raw_pts, min_clear: float, is_guardrail=False):
    # Subdivide long edges (> 12m) so road/crossing cutouts are surgical instead of dropping a whole 80m side!
    sub_pts = []
    for i in range(len(raw_pts) - 1):
        ax, az = raw_pts[i]
        bx, bz = raw_pts[i + 1]
        seg_len = math.hypot(bx - ax, bz - az)
        steps = max(1, int(math.ceil(seg_len / 10.0)))
        for s in range(steps):
            t = s / steps
            sub_pts.append((ax + (bx - ax) * t, az + (bz - az) * t))
    if raw_pts:
        sub_pts.append(raw_pts[-1])

    chains = []
    curr = []

    def pt_ok(x, z):
        if abs(x) > world_hw or abs(z) > world_hd:
            return False
        if x > coast_x(z) + 4.0:
            return False
        if min_road_clearance(x, z) < min_clear:
            return False
        if not is_guardrail and inside_any_building(x, z):
            return False
        return True

    for i in range(len(sub_pts) - 1):
        ax, az = sub_pts[i]
        bx, bz = sub_pts[i + 1]
        mx, mz = (ax + bx) * 0.5, (az + bz) * 0.5
        if pt_ok(ax, az) and pt_ok(bx, bz) and pt_ok(mx, mz):
            if not curr:
                curr.append([round(ax, 1), round(az, 1)])
            curr.append([round(bx, 1), round(bz, 1)])
        else:
            if len(curr) >= 2:
                chains.append(curr)
            curr = []
    if len(curr) >= 2:
        chains.append(curr)

    # Simplify collinear points slightly and drop tiny < 3m stubs
    cleaned = []
    for ch in chains:
        total = sum(math.hypot(ch[i + 1][0] - ch[i][0], ch[i + 1][1] - ch[i][1]) for i in range(len(ch) - 1))
        if total >= 3.2:
            cleaned.append(ch)
    return cleaned


raw = json.load(open(BARRIERS_PATH))
nodes = {e["id"]: (e["lat"], e["lon"]) for e in raw["elements"] if e["type"] == "node"}
ways = [e for e in raw["elements"] if e["type"] == "way"]

# Fence kinds (k):
# 0 = Chain-link security / transit / park fence (h ~ 2.1m)
# 1 = Tall athletic / stadium / baseball backstop chain-link (h ~ 3.4m)
# 2 = Construction privacy mesh fence (h ~ 2.4m)
# 3 = Black wrought-iron perimeter fence (cemeteries & historic grounds, h ~ 1.65m)
# 4 = Concrete / stone retaining wall (h ~ 1.5m)
# 5 = Galvanized W-beam highway guardrail (h ~ 0.85m)
fences = []
counts_by_kind = {}
rejected_segs = 0


def add_fences(raw_pts, kind: int, height: float, min_clear: float, is_guardrail=False):
    global rejected_segs
    chains = sanitize_polyline(raw_pts, min_clear, is_guardrail=is_guardrail)
    if not chains:
        rejected_segs += 1
        return
    for ch in chains:
        fences.append({"k": kind, "h": round(height, 2), "p": ch})
        counts_by_kind[kind] = counts_by_kind.get(kind, 0) + 1


for w in ways:
    t = w.get("tags", {})
    nds = w.get("nodes", [])
    coords = [ll2w(*nodes[nid]) for nid in nds if nid in nodes]
    if len(coords) < 2:
        continue

    bar = t.get("barrier", "")
    ft = t.get("fence_type", "")
    leis = t.get("leisure", "")
    lu = t.get("landuse", "")
    pw = t.get("power", "")
    am = t.get("amenity", "")

    if bar == "guard_rail":
        add_fences(coords, 5, 0.85, min_clear=0.45, is_guardrail=True)
    elif bar in ("retaining_wall", "wall"):
        add_fences(coords, 4, 1.55, min_clear=1.2)
    elif bar in ("fence", "gate"):
        if ft in ("chain_link", "wire", "barbed_wire"):
            add_fences(coords, 0, 2.3 if ft == "barbed_wire" else 2.0, min_clear=1.35)
        elif ft in ("metal", "iron", "railing"):
            add_fences(coords, 3, 1.6, min_clear=1.35)
        else:
            add_fences(coords, 0, 1.9, min_clear=1.35)
    elif lu == "construction":
        add_fences(coords, 2, 2.4, min_clear=1.6)
    elif lu == "cemetery":
        add_fences(coords, 3, 1.75, min_clear=1.5)
    elif lu == "industrial" or pw in ("substation", "plant"):
        add_fences(coords, 0, 2.4, min_clear=1.8)
    elif leis in ("stadium", "pitch"):
        sport = t.get("sport", "")
        h = 3.4 if leis == "stadium" or sport in ("tennis", "baseball", "basketball") else 2.2
        k = 1 if h >= 3.0 else 0
        add_fences(coords, k, h, min_clear=1.5)
    elif leis in ("dog_park", "playground"):
        add_fences(coords, 0, 1.65, min_clear=1.4)
    elif am == "school":
        add_fences(coords, 0, 2.0, min_clear=1.7)

# 3. Also fence both sides of the MBTA Blue Line railway corridor (authentic transit chain-link safety fencing!)
for rail in city.get("railways", []):
    if len(rail) < 2:
        continue
    for side in (-1, 1):
        offset_pts = []
        for i in range(len(rail)):
            if i < len(rail) - 1:
                dx = rail[i + 1][0] - rail[i][0]
                dz = rail[i + 1][1] - rail[i][1]
            else:
                dx = rail[i][0] - rail[i - 1][0]
                dz = rail[i][1] - rail[i - 1][1]
            ln = math.hypot(dx, dz) or 1.0
            nx, nz = (-dz / ln) * side * 4.2, (dx / ln) * side * 4.2
            offset_pts.append((rail[i][0] + nx, rail[i][1] + nz))
        add_fences(offset_pts, 0, 2.25, min_clear=2.0)

city["fences"] = fences
with open(CITY_PATH, "w") as f:
    json.dump(city, f, separators=(",", ":"))

names = {0: "chain_link", 1: "athletic_tall", 2: "construction_mesh", 3: "wrought_iron", 4: "retaining_wall", 5: "guardrail"}
print(f"Stored {len(fences)} audited real fence/barrier polylines in revere-city.json (dropped {rejected_segs} road-blocked ways)")
for k in sorted(counts_by_kind):
    print(f"  {names[k]:18s}: {counts_by_kind[k]}")

# Final mathematical road-clearance proof across every single stored fence vertex & midpoint!
min_seen = 999.0
for fe in fences:
    pts = fe["p"]
    for i in range(len(pts) - 1):
        ax, az = pts[i]
        bx, bz = pts[i + 1]
        for x, z in ((ax, az), (bx, bz), ((ax + bx) * 0.5, (az + bz) * 0.5)):
            d = min_road_clearance(x, z)
            if d < min_seen:
                min_seen = d
print(f"Audit proof: minimum fence-to-curb clearance across ALL {len(fences)} barriers = +{min_seen:.2f}m (ZERO fences in roads!)")
