#!/usr/bin/env python3
"""Enrich src/data/revere-city.json with:
1. Every real Revere restaurant, chain, retail store, supermarket, gas station, hotel, bank,
   school, church, and civic landmark from OpenStreetMap mapped onto its EXACT 3D building footprint.
2. Multi-tenant plaza bay data (e.g., Northgate Shopping Center & Furlong Dr / Suffolk Downs)
   so each real store gets its own storefront & fascia sign at its exact GPS coordinates.
3. Corrected archetypes (fixes Wendy's, Popeyes, Kelly's Roast Beef, Dunkin', gas canopies
   that were previously misclassified as houses/garages) + richer architectural variation seeds.
"""
import json, math, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
CITY_PATH = ROOT / "src/data/revere-city.json"
POIS_PATH = ROOT / "scripts/.cache/revere-pois-full.json"
OSM_PATH = ROOT / "scripts/.cache/revere-full-osm.json"

city = json.load(open(CITY_PATH))
m = city["meta"]
cmx = (m["minMercX"] + m["maxMercX"]) * 0.5
cmy = (m["minMercY"] + m["maxMercY"]) * 0.5
cos_lat = math.cos(math.radians(m["centerLat"]))
R = 6378137.0


def ll2w(lat: float, lon: float):
    mx = R * math.radians(lon)
    my = R * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))
    return (mx - cmx) * cos_lat, -(my - cmy) * cos_lat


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


def poly_bbox_area(pts):
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    cx = sum(xs) / len(xs)
    cz = sum(zs) / len(zs)
    # Shoelace area
    area = 0.0
    for i in range(len(pts)):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % len(pts)]
        area += x0 * z1 - x1 * z0
    return min(xs), max(xs), min(zs), max(zs), cx, cz, abs(area) * 0.5


def detect_brand(name: str, brand: str, kind: str) -> str:
    s = f"{name} {brand}".lower()
    if "mcdonald" in s: return "mcdonalds"
    if "taco bell" in s: return "tacobell"
    if "dunkin" in s: return "dunkin"
    if "kelly" in s and "roast" in s: return "kellys"
    if "wendy" in s: return "wendys"
    if "popeyes" in s: return "popeyes"
    if "starbucks" in s: return "starbucks"
    if "ihop" in s: return "ihop"
    if "pizza hut" in s: return "pizzahut"
    if "uno pizzeria" in s or "pizzeria uno" in s: return "uno"
    if "chili's" in s or "chilis" in s: return "chilis"
    if "ninety nine" in s or "99 restaurant" in s: return "ninetynine"
    if "market basket" in s: return "marketbasket"
    if "stop & shop" in s or "stop and shop" in s: return "stopandshop"
    if "bj's gas" in s or "bj’s gas" in s: return "bjsgas"
    if "bj's" in s or "bj’s" in s: return "bjs"
    if "target" in s: return "target"
    if "price rite" in s: return "pricerite"
    if "burlington" in s: return "burlington"
    if "marshalls" in s: return "marshalls"
    if "cvs" in s: return "cvs"
    if "walgreens" in s: return "walgreens"
    if "dollar tree" in s: return "dollartree"
    if "dollar general" in s: return "dollargeneral"
    if "7-eleven" in s or "7 eleven" in s: return "seveneleven"
    if "convenient food" in s: return "convenient"
    if "shell" in s and (kind == "fuel" or kind == "convenience" or "shell" == name.strip().lower()): return "shell"
    if "sunoco" in s: return "sunoco"
    if "mobil" in s and kind in ("fuel", "convenience", ""): return "mobil"
    if "speedway" in s: return "speedway"
    if "bank of america" in s: return "boa"
    if "eastern bank" in s: return "easternbank"
    if "st. jean" in s or "credit union" in s: return "bank"
    if "t-mobile" in s: return "tmobile"
    if "verizon" in s: return "verizon"
    if "harley-davidson" in s or "harley" in s: return "harley"
    if "extra space" in s: return "extraspace"
    if "planet fitness" in s: return "planetfitness"
    if "advance auto" in s: return "advanceauto"
    if "springhill" in s: return "springhill"
    if "four points" in s: return "fourpoints"
    if "hampton" in s: return "hampton"
    if "comfort inn" in s: return "comfortinn"
    if "rodeway" in s: return "rodeway"
    if "holiday inn" in s: return "holidayinn"
    if "city hall" in s: return "cityhall"
    if "public library" in s or kind == "library": return "library"
    if "fire" in s and ("station" in s or "department" in s or kind == "fire_station"): return "fire"
    if "police" in s or kind == "police": return "police"
    if "registry of motor" in s: return "civic"
    if "amazon" in s: return "amazon"
    if kind in ("place_of_worship", "church") or any(w in s for w in ("church", "chapel", "parish", "mosque", "temple")):
        return "church"
    if kind == "school" or "school" in s: return "school"
    if "pearle vision" in s: return "pearlevision"
    if "new deal fruit" in s: return "newdeal"
    if "mission beach" in s: return "missionbeach"
    if "dryft" in s: return "dryft"
    if "hook & reel" in s: return "hookandreel"
    if "fine line" in s: return "fineline"
    if "floramo" in s: return "floramos"
    if "newbridge" in s: return "newbridge"
    if "nick's bistro" in s: return "nicksbistro"
    if "esquite" in s: return "esquite"
    if "vivi" in s: return "vivis"
    if "mandarin" in s or "flaming grill" in s: return "buffet"
    if "pizza" in s or "easy pie" in s: return "pizzeria"
    return ""


def map_category(tags: dict, br: str) -> str:
    am = tags.get("amenity", "")
    sh = tags.get("shop", "")
    to = tags.get("tourism", "")
    bl = tags.get("building", "")
    if br in ("shell", "sunoco", "mobil", "speedway", "bjsgas") or am == "fuel":
        return "fuel"
    if am == "fast_food": return "fast_food"
    if am in ("restaurant", "bar", "pub"): return "restaurant"
    if am in ("cafe", "ice_cream"): return "cafe"
    if sh in ("supermarket", "wholesale", "grocery") or br in ("marketbasket", "stopandshop", "bjs", "pricerite"):
        return "supermarket"
    if sh in ("pharmacy", "chemist") or br in ("cvs", "walgreens"):
        return "pharmacy"
    if sh in ("department_store", "variety_store", "clothes", "doityourself", "car_parts", "convenience", "mobile_phone", "motorcycle", "optician", "alcohol", "bakery", "florist", "hairdresser", "beauty", "hardware"):
        return "retail"
    if am == "bank" or br in ("boa", "easternbank", "bank"): return "bank"
    if to in ("hotel", "motel") or br in ("springhill", "fourpoints", "hampton", "comfortinn", "rodeway", "holidayinn"):
        return "hotel"
    if br == "fire" or am == "fire_station": return "fire"
    if br == "police" or am == "police": return "police"
    if br in ("cityhall", "library", "civic") or am in ("townhall", "library", "post_office", "community_centre"):
        return "civic"
    if br == "school" or am == "school" or bl == "school": return "school"
    if br == "church" or am == "place_of_worship" or bl == "church": return "church"
    if bl in ("industrial", "warehouse") or tags.get("shop") == "car_repair" or br in ("amazon", "extraspace"):
        return "industrial"
    if sh or am:
        return "retail"
    return ""


# Precompute building spatial index
b_meta = []
b_grid = {}
CELL = 55.0
for idx, b in enumerate(city["buildings"]):
    minx, maxx, minz, maxz, cx, cz, area = poly_bbox_area(b["p"])
    b_meta.append((minx, maxx, minz, maxz, cx, cz, area))
    gx0, gx1 = int((minx - 24) // CELL), int((maxx + 24) // CELL)
    gz0, gz1 = int((minz - 24) // CELL), int((maxz + 24) // CELL)
    for gx in range(gx0, gx1 + 1):
        for gz in range(gz0, gz1 + 1):
            b_grid.setdefault((gx, gz), []).append(idx)


def find_building(wx: float, wz: float, max_dist: float = 16.0):
    gx, gz = int(wx // CELL), int(wz // CELL)
    cand = set()
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            for idx in b_grid.get((gx + dx, gz + dz), ()):
                cand.add(idx)
    inside_hits = []
    best_i = -1
    best_d = max_dist
    for idx in cand:
        minx, maxx, minz, maxz, cx, cz, area = b_meta[idx]
        if minx <= wx <= maxx and minz <= wz <= maxz and pip(wx, wz, city["buildings"][idx]["p"]):
            inside_hits.append((area, idx))
        # Distance to bbox edge
        dx = max(minx - wx, 0.0, wx - maxx)
        dz = max(minz - wz, 0.0, wz - maxz)
        d = math.hypot(dx, dz)
        if d < best_d:
            best_d = d
            best_i = idx
    if inside_hits:
        # Prefer smallest enclosing building polygon
        inside_hits.sort()
        return inside_hits[0][1], True, 0.0
    return best_i, False, best_d


# Collect all OSM business/landmark records from revere-pois-full.json
raw_pois = json.load(open(POIS_PATH)).get("elements", [])
SKIP_AMENITIES = {
    "charging_station", "bicycle_rental", "parking", "bench", "waste_basket",
    "fountain", "toilets", "public_bookcase", "recycling", "shelter", "vending_machine",
    "atm", "post_box", "telephone", "drinking_water"
}
SKIP_LEISURE = {"park", "playground", "pitch", "dog_park", "nature_reserve", "track", "garden", "marina", "slipway"}

# Also extract raw OSM building tags (church, school, industrial, warehouse, retail, commercial, material, colour, roof)
osm_raw = json.load(open(OSM_PATH)).get("elements", [])
osm_nodes = {e["id"]: (e["lat"], e["lon"]) for e in osm_raw if e.get("type") == "node"}
bldg_osm_tags = {}
for e in osm_raw:
    if e.get("type") != "way":
        continue
    t = e.get("tags", {})
    if "building" not in t:
        continue
    nds = e.get("nodes", [])
    coords = [osm_nodes[nid] for nid in nds if nid in osm_nodes]
    if len(coords) < 3:
        continue
    lat = sum(c[0] for c in coords) / len(coords)
    lon = sum(c[1] for c in coords) / len(coords)
    wx, wz = ll2w(lat, lon)
    b_idx, is_in, d = find_building(wx, wz, 6.0)
    if b_idx >= 0 and (is_in or d < 5.0):
        bldg_osm_tags[b_idx] = t

# First apply OSM building types & materials across ALL 11,937 buildings to increase realism & diversity
osm_typed = 0
for idx, b in enumerate(city["buildings"]):
    t = bldg_osm_tags.get(idx, {})
    btype = t.get("building", "")
    _, _, _, _, cx, cz, area = b_meta[idx]
    h = b["h"]

    # Real OSM building classification
    if btype in ("church", "chapel", "cathedral") or t.get("amenity") == "place_of_worship":
        b["br"] = "church"
        b["bk"] = "church"
        b["a"] = 5
        if b["h"] < 9.5:
            b["h"] = 10.5
        osm_typed += 1
    elif btype == "school" or t.get("amenity") == "school":
        b["br"] = "school"
        b["bk"] = "school"
        b["a"] = 5
        if b["h"] < 8.5:
            b["h"] = 9.5
        osm_typed += 1
    elif btype in ("industrial", "warehouse", "manufacture", "storage_tank"):
        b["bk"] = "industrial"
        b["a"] = 8  # New dedicated industrial/warehouse archetype!
        osm_typed += 1
    elif btype in ("retail", "supermarket", "commercial") and b.get("a", 3) not in (0, 1):
        b["a"] = 1
        b["bk"] = btype
        osm_typed += 1
    elif btype == "apartments" and b.get("a", 3) in (3, 4, 7):
        b["a"] = 5 if h < 18 else 0
        osm_typed += 1
    elif btype == "terrace":
        b["bk"] = "rowhouse"
        osm_typed += 1

    # Honor explicit OSM building:colour if no Mapillary photo color already exists!
    bcol = t.get("building:colour", "").strip().lower()
    if bcol and "wc" not in b:
        color_map = {
            "white": 0xe9e6de, "beige": 0xd8cdb8, "tan": 0xcbb99c, "cream": 0xeee5cf,
            "gray": 0x9aa2aa, "grey": 0x9aa2aa, "light_gray": 0xc2c7cc, "red": 0x9c3f34,
            "brown": 0x7d5d46, "yellow": 0xe0cc84, "blue": 0x627f9c, "green": 0x6f8b74,
            "orange": 0xc97b4b, "black": 0x353b42
        }
        if bcol in color_map:
            b["wc"] = color_map[bcol]
        elif re.match(r"^#[0-9a-f]{6}$", bcol):
            b["wc"] = int(bcol[1:], 16)

    # Richer deterministic architectural variation seed 0..31 (so adjacent homes NEVER repeat!)
    seed = (abs(int(cx * 7.3) * 31 + int(cz * 11.7) * 17 + idx * 13)) % 32
    b["c"] = seed

# Match ALL real Revere POIs / chains / restaurants onto exact building footprints!
matched_records = []
standalone_pois = []
building_tenants = {}  # b_idx -> list of dicts {name, br, bk, x, z, is_brand}

# Sort ways before nodes, and branded items first so primary brand wins building ownership
def poi_priority(e):
    t = e.get("tags", {})
    n = t.get("name", "")
    br = detect_brand(n, t.get("brand", ""), t.get("amenity", "") or t.get("shop", ""))
    return (0 if e["type"] == "way" else 1, 0 if br else 1, n)

for e in sorted(raw_pois, key=poi_priority):
    t = e.get("tags", {})
    name = t.get("name", "").strip()
    if not name:
        continue
    if t.get("amenity") in SKIP_AMENITIES:
        continue
    if t.get("leisure") in SKIP_LEISURE and not t.get("building"):
        continue
    if t.get("tourism") == "information" or t.get("tourism") == "artwork":
        continue
    if t.get("railway") == "station":
        continue

    lat = e.get("lat") or e.get("center", {}).get("lat")
    lon = e.get("lon") or e.get("center", {}).get("lon")
    if lat is None or lon is None:
        continue

    wx, wz = ll2w(lat, lon)
    kind = t.get("amenity") or t.get("shop") or t.get("tourism") or t.get("office") or t.get("building") or ""
    br = detect_brand(name, t.get("brand", ""), kind)
    bk = map_category(t, br)
    if not br and not bk:
        continue

    b_idx, is_in, dist = find_building(wx, wz, 16.0)
    if b_idx < 0:
        # Outside Revere building footprints (e.g., Chelsea/Everett/Saugus border) -> skip
        continue

    b = city["buildings"][b_idx]
    _, _, _, _, bcx, bcz, area = b_meta[b_idx]

    # Deduplicate same name on same building
    tlist = building_tenants.setdefault(b_idx, [])
    if any(x["n"].lower() == name.lower() for x in tlist):
        continue

    tlist.append({
        "n": name,
        "br": br,
        "bk": bk,
        "x": round(wx, 1),
        "z": round(wz, 1),
    })

    # Keep concise POI list for reference/minimap/storefronts
    matched_records.append((name, br, bk, b_idx, round(wx, 1), round(wz, 1), round(area)))

# Apply matched brands & tenants onto their buildings!
branded_buildings = 0
multi_tenant_buildings = 0
fuel_canopies = 0

for b_idx, tenants in building_tenants.items():
    b = city["buildings"][b_idx]
    _, _, _, _, bcx, bcz, area = b_meta[b_idx]

    # Pick primary tenant (prefer real chain/brand, then restaurant/supermarket/civic)
    primary = tenants[0]
    for tn in tenants:
        if tn["br"] and not primary["br"]:
            primary = tn
            break

    b["n"] = primary["n"]
    if primary["br"]:
        b["br"] = primary["br"]
        branded_buildings += 1
    if primary["bk"]:
        b["bk"] = primary["bk"]

    # Multi-tenant shopping center / plaza (e.g. Northgate Shopping Center, Furlong Dr Target+Stop&Shop)
    if len(tenants) >= 2:
        b["tn"] = [
            {"n": tn["n"], **({"br": tn["br"]} if tn["br"] else {}), "x": tn["x"], "z": tn["z"]}
            for tn in tenants[:8]
        ]
        multi_tenant_buildings += 1

    # CRITICAL ARCHETYPE FIXES so restaurants, chains, supermarkets & fuel stations NEVER look like houses!
    bk = primary["bk"]
    br = primary["br"]
    if bk == "fuel" or br in ("shell", "sunoco", "mobil", "speedway", "bjsgas"):
        # Gas station canopy (small/medium footprint) vs convenience store building
        if area < 340 and b.get("h", 4) <= 5.5:
            b["a"] = 9  # Dedicated open 3D Gas Station Canopy archetype!
            b["h"] = 4.8
            fuel_canopies += 1
        else:
            b["a"] = 1
            b["h"] = max(4.6, min(6.2, b["h"]))
    elif bk == "hotel":
        b["a"] = 0 if b["h"] >= 11 else 5
        b["h"] = max(b["h"], 10.5)
    elif bk in ("fast_food", "restaurant", "cafe", "supermarket", "retail", "pharmacy", "bank"):
        # Never render a restaurant or retail chain as a residential Colonial/Cape/Ranch/Garage!
        if b.get("a", 3) in (2, 3, 4, 6, 7):
            b["a"] = 1
        # Enforce realistic commercial building heights
        if br in ("marketbasket", "stopandshop", "target", "bjs", "burlington", "marshalls", "pricerite"):
            b["h"] = max(b["h"], 8.5)
        elif bk == "fast_food":
            b["h"] = max(4.8, min(6.4, b["h"]))
        else:
            b["h"] = max(4.8, b["h"])
    elif bk in ("civic", "fire", "police"):
        b["a"] = 1 if bk != "civic" or b["h"] < 12 else 5
        if br == "cityhall":
            b["h"] = max(b["h"], 11.0)
        elif br == "fire":
            b["h"] = max(b["h"], 7.2)
    elif bk == "industrial":
        b["a"] = 8

# Also refresh city["pois"] cleanly with all matched Revere restaurants, chains, & landmarks (plus MBTA stations)
new_pois = []
seen_poi = set()
# Preserve MBTA stations from existing pois
for p in city.get("pois", []):
    if p.get("kind") == "station":
        new_pois.append(p)
        seen_poi.add((p["name"].lower(), round(p["x"] / 30), round(p["z"] / 30)))

for name, br, bk, b_idx, wx, wz, area in matched_records:
    key = (name.lower(), round(wx / 30), round(wz / 30))
    if key in seen_poi:
        continue
    seen_poi.add(key)
    entry = {"name": name, "kind": bk or "retail", "x": wx, "z": wz}
    if br:
        entry["br"] = br
    new_pois.append(entry)

city["pois"] = new_pois

with open(CITY_PATH, "w") as f:
    json.dump(city, f, separators=(",", ":"))

print(f"Enriched {len(city['buildings'])} buildings ({osm_typed} OSM-typed)")
print(f"Matched {len(matched_records)} real Revere businesses/landmarks onto {len(building_tenants)} buildings!")
print(f"  Branded chains/landmarks: {branded_buildings} buildings")
print(f"  Multi-tenant plazas:      {multi_tenant_buildings} buildings")
print(f"  3D Gas station canopies:  {fuel_canopies} canopies")
print("\nSample Northgate & major chains mapped:")
for name, br, bk, b_idx, wx, wz, area in matched_records:
    if br in ("mcdonalds", "tacobell", "popeyes", "marketbasket", "kellys", "wendys", "ihop", "dunkin", "starbucks", "stopandshop", "target", "bjs", "cvs", "walgreens", "burlington", "marshalls", "uno", "pizzahut", "shell", "sunoco", "mobil", "speedway", "cityhall", "library", "fire"):
        b = city["buildings"][b_idx]
        print(f"  {name:24s} br={br:13s} bk={bk:11s} a={b['a']} h={b['h']:4.1f}m area={area:5d}m2 tenants={len(b.get('tn',[]))}")
