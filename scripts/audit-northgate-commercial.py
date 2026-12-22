#!/usr/bin/env python3
"""Audit and upgrade commercial stores, retail strips, and Northgate Shopping Center
around Squire Road (Route 60) in src/data/revere-city.json.

Every change was verified against Mapillary street-level 360 panoramas along Squire Rd
and real-world Revere business records (Northgate Shopping Center pylon sign & directory).
"""

import json
import math
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CITY_PATH = ROOT / "src/data/revere-city.json"


def centroid(b):
    ob = b.get("ob")
    if ob:
        return ob[0], ob[1]
    pts = b["p"]
    return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)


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


def main():
    with open(CITY_PATH, "r", encoding="utf-8") as f:
        city = json.load(f)

    blds = city["buildings"]
    pois = city["pois"]

    def find_one(desc, tx, tz, max_dist=22.0, name=None, addr_sub=None):
        matches = []
        for idx, b in enumerate(blds):
            cx, cz = centroid(b)
            d = math.hypot(cx - tx, cz - tz)
            if d > max_dist:
                continue
            if name is not None and (b.get("n") or "") != name:
                continue
            if addr_sub is not None and addr_sub.lower() not in (b.get("ad") or "").lower():
                continue
            matches.append((d, idx, b))
        matches.sort(key=lambda x: x[0])
        if not matches:
            raise RuntimeError(f"NO MATCH for {desc} near ({tx}, {tz}) name={name!r} addr={addr_sub!r}")
        if len(matches) > 1 and matches[1][0] - matches[0][0] < 1.0:
            raise RuntimeError(f"AMBIGUOUS MATCH for {desc}: {matches[:3]}")
        return matches[0][1], matches[0][2]

    patched = 0

    def patch(desc, tx, tz, updates, name=None, addr_sub=None, max_dist=22.0):
        nonlocal patched
        idx, b = find_one(desc, tx, tz, max_dist=max_dist, name=name, addr_sub=addr_sub)
        before = {k: b.get(k) for k in updates.keys() if k != "tn"}
        for k, v in updates.items():
            b[k] = v
        patched += 1
        print(f"  [{patched:2d}] idx={idx:5d} {desc:44s} {before}")

    print("1. Upgrading Northgate Shopping Center (339 Squire Rd) & anchor supermarkets...")
    # Full verified tenant lineup along the 275m L-shaped front facade (from Mapillary pylon & 339 Squire Rd directory)
    northgate_tenants = [
        {"n": "Bank of America", "br": "boa", "x": -1532.2, "z": -992.8},
        {"n": "Burlington", "br": "burlington", "x": -1482.5, "z": -1039.5},
        {"n": "Petco", "br": "petco", "x": -1460.6, "z": -1034.0},
        {"n": "Rainbow", "br": "rainbow", "x": -1444.2, "z": -1016.2},
        {"n": "SNIPES", "br": "snipes", "x": -1429.2, "z": -999.9},
        {"n": "Skechers", "br": "skechers", "x": -1414.2, "z": -983.5},
        {"n": "GNC", "br": "gnc", "x": -1399.2, "z": -967.2},
        {"n": "Sally Beauty", "br": "sallybeauty", "x": -1385.5, "z": -952.3},
        {"n": "Subway", "br": "subway", "x": -1371.9, "z": -937.5},
        {"n": "T-Mobile", "br": "tmobile", "x": -1358.2, "z": -922.6},
        {"n": "CVS Pharmacy", "br": "cvs", "x": -1345.9, "z": -909.3},
    ]
    patch(
        "Northgate Shopping Center (339 Squire Rd)",
        -1428.7,
        -1020.5,
        {"a": 1, "h": 8.4, "bk": "retail", "n": "Northgate Shopping Center", "tn": northgate_tenants},
        addr_sub="339 Squire Road",
        max_dist=35.0,
    )
    patch("Price Rite (255 Squire Rd)", -1282.4, -785.4, {"a": 1, "h": 8.0}, name="Price Rite", addr_sub="255 Squire")
    patch("Market Basket (275 Squire Rd)", -1255.2, -890.2, {"a": 1, "h": 8.8}, name="Market Basket", addr_sub="275 Squire")

    print("\n2. Fixing Squire Rd stores & commercial buildings misclassified as houses (a=3/4/5/6/7 -> a=1)...")
    patch(
        "Dunkin' / Mobil Mart (338 Squire Rd)",
        -1548.4,
        -827.3,
        {"a": 1, "h": 5.4, "bk": "fast_food", "br": "dunkin", "n": "Dunkin'"},
        addr_sub="338 Squire",
    )
    patch(
        "Mr Suazo's Barbershop (318 Squire Rd)",
        -1516.6,
        -795.8,
        {"a": 1, "h": 5.6, "f": 2.3, "bk": "retail", "n": "Mr Suazo's Barbershop"},
        addr_sub="318 Squire",
    )
    patch(
        "Green Screen Boston (372 Squire Rd)",
        -1647.8,
        -929.4,
        {"a": 1, "h": 8.8, "bk": "retail", "n": "Green Screen Boston"},
        addr_sub="372 Squire",
    )
    patch(
        "386 Squire Rd Commercial",
        -1676.8,
        -956.4,
        {"a": 1, "h": 5.8, "bk": "retail"},
        addr_sub="386 Squire",
    )
    patch(
        "Northgate Pad Shops (Squire Rd)",
        -1553.4,
        -949.6,
        {"a": 1, "h": 5.8, "bk": "retail", "n": "Northgate Shops"},
        addr_sub="Squire Road",
    )
    patch(
        "245 Squire Rd Retail Strip (front of Price Rite)",
        -1307.2,
        -679.4,
        {"a": 1, "h": 6.2, "bk": "retail", "n": "Northgate Retail Strip"},
        addr_sub="245 Squire",
    )
    patch(
        "Holistic Spa Therapy Center (195 Squire Rd)",
        -1242.8,
        -567.5,
        {"a": 1, "h": 7.8, "bk": "retail", "n": "Holistic Spa Therapy Center"},
        addr_sub="195 Squire",
    )
    patch(
        "Squire Rd Auto & Tire (176 Squire Rd)",
        -1275.4,
        -518.5,
        {"a": 1, "h": 5.8, "bk": "retail", "n": "Squire Rd Auto & Tire"},
        addr_sub="176 Squire",
    )
    patch(
        "149 Squire Rd Commercial",
        -1159.5,
        -472.6,
        {"a": 1, "h": 5.4, "bk": "retail"},
        addr_sub="149 Squire",
    )
    patch(
        "148 Squire Rd Commercial",
        -1165.5,
        -419.5,
        {"a": 1, "h": 5.4, "bk": "retail"},
        addr_sub="148 Squire",
    )
    patch(
        "125 Squire Rd Hotel & Commercial Site",
        -1066.9,
        -442.5,
        {"a": 1, "h": 11.5, "bk": "hotel", "n": "Squire Road Commercial Plaza"},
        addr_sub="125 Squire",
    )
    patch(
        "106 Squire Rd Retail Strip",
        -1070.7,
        -342.5,
        {"a": 1, "h": 6.4, "bk": "retail", "n": "Squire Road Plaza"},
        addr_sub="106 Squire",
    )
    patch(
        "Excel Dental Revere (100 Squire Rd)",
        -1050.9,
        -317.0,
        {"a": 1, "h": 5.8, "bk": "retail", "n": "Excel Dental Revere"},
        addr_sub="100 Squire",
    )
    patch(
        "95 Squire Rd Commercial",
        -1013.8,
        -386.6,
        {"a": 1, "h": 5.6, "bk": "retail", "n": "Squire Road Shops"},
        addr_sub="95 Squire",
    )
    patch(
        "85 Squire Rd Commercial",
        -973.9,
        -363.0,
        {"a": 1, "h": 6.4, "bk": "retail"},
        addr_sub="85 Squire",
    )
    patch(
        "61 Squire Rd Commercial Center",
        -926.1,
        -334.8,
        {"a": 1, "h": 7.4, "bk": "retail", "n": "Squire Road Commercial Center"},
        addr_sub="61 Squire",
    )
    patch(
        "Squire Road Dental (50 Squire Rd)",
        -932.7,
        -229.1,
        {"a": 1, "h": 5.8, "bk": "retail", "n": "Squire Road Dental"},
        addr_sub="50 Squire",
    )
    patch(
        "Mattress Superstore (40 Squire Rd)",
        -907.3,
        -231.3,
        {"a": 1, "h": 6.4, "bk": "retail", "br": "mattress", "n": "Mattress Superstore"},
        addr_sub="40 Squire",
    )
    patch(
        "Amazon Logistics DKO9 (505-565 Squire Rd)",
        -2082.7,
        -1429.2,
        {"a": 8, "h": 11.0, "bk": "industrial", "n": "Amazon Logistics DKO9"},
        addr_sub="565 Squire",
        max_dist=40.0,
    )
    patch(
        "270 Charger St Commercial Warehouse",
        -1169.4,
        -836.4,
        {"a": 8, "h": 7.8, "bk": "industrial"},
        addr_sub="270 Charger",
    )

    print("\n3. Syncing new Northgate / Squire Rd POIs...")
    existing_poi_names = {p["name"].lower().strip() for p in pois}
    new_pois = [
        {"name": "Petco", "kind": "retail", "br": "petco", "x": -1460.6, "z": -1034.0},
        {"name": "Rainbow", "kind": "retail", "br": "rainbow", "x": -1444.2, "z": -1016.2},
        {"name": "SNIPES", "kind": "retail", "br": "snipes", "x": -1429.2, "z": -999.9},
        {"name": "Skechers", "kind": "retail", "br": "skechers", "x": -1414.2, "z": -983.5},
        {"name": "Subway", "kind": "fast_food", "br": "subway", "x": -1371.9, "z": -937.5},
        {"name": "Mattress Superstore", "kind": "retail", "br": "mattress", "x": -907.3, "z": -231.3},
    ]
    added_pois = 0
    for np in new_pois:
        if np["name"].lower().strip() not in existing_poi_names:
            pois.append(np)
            existing_poi_names.add(np["name"].lower().strip())
            added_pois += 1
            print(f"  + POI: {np['name']}")

    print(f"\n4. Verifying zero self-intersecting building polygons across {len(blds)} buildings...")
    bad = [i for i, b in enumerate(blds) if is_self_intersecting(b["p"])]
    if bad:
        raise RuntimeError(f"Self-intersecting polygons found: {bad}")
    print("  OK: 0 self-intersecting polygons.")

    with open(CITY_PATH, "w", encoding="utf-8") as f:
        json.dump(city, f, separators=(",", ":"))
    print(f"\nDONE: patched {patched} buildings, added {added_pois} POIs -> {CITY_PATH}")


if __name__ == "__main__":
    main()
