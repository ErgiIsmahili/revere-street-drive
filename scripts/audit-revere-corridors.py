#!/usr/bin/env python3
"""Second-pass city-wide audit of misclassified stores, commercial buildings,
multi-unit condos, churches, and unique civic/industrial structures across Revere
(Broadway, American Legion Hwy, Lee Burbank Hwy, Furlong Dr, North Shore Rd, Beach St).

Every entry was verified against Mapillary street-level panoramas and real Revere records.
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

    def find_one(desc, tx, tz, max_dist=20.0, name=None, addr_sub=None):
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

    def patch(desc, tx, tz, updates, name=None, addr_sub=None, max_dist=20.0):
        nonlocal patched
        idx, b = find_one(desc, tx, tz, max_dist=max_dist, name=name, addr_sub=addr_sub)
        before = {k: b.get(k) for k in updates.keys()}
        for k, v in updates.items():
            b[k] = v
        patched += 1
        print(f"  [{patched:2d}] idx={idx:5d} {desc:44s} {before} -> {updates}")

    print("1. Fixing misclassified Broadway stores, restaurants & banks (houses -> commercial)...")
    patch("Santander Bank (330 Broadway)", -1479.0, 1167.9, {"a": 1, "h": 6.4, "bk": "bank", "br": "santander", "n": "Santander Bank"}, addr_sub="330 Broadway")
    patch("Broadway Dental Studio (144 Broadway)", -1686.4, 1527.7, {"a": 1, "h": 7.2, "bk": "retail", "n": "Broadway Dental Studio"}, addr_sub="144 Broadway")
    patch("Upper Echelon Barbershop (549 Broadway)", -1231.7, 736.1, {"a": 1, "h": 5.6, "bk": "retail", "n": "Upper Echelon Barbershop"}, addr_sub="549 Broadway")
    patch("76 Clips / Cooper Insurance (732 Broadway)", -1087.1, 347.6, {"a": 1, "h": 5.8, "bk": "retail", "n": "76 Clips & Cooper Insurance"}, addr_sub="732 Broadway")
    patch("747-765 Broadway Retail Strip", -1013.8, 297.8, {"a": 1, "h": 5.8, "bk": "retail", "n": "Broadway Retail Strip"}, addr_sub="747;765 Broadway")
    patch("B & M Grill & Bar (843 Broadway)", -921.9, 142.8, {"a": 1, "h": 6.6, "bk": "restaurant", "n": "B & M Grill & Bar"}, addr_sub="843 Broadway")
    patch("876 Broadway Commercial Building", -933.8, 43.4, {"a": 1, "h": 7.2, "bk": "retail"}, addr_sub="876 Broadway")
    patch("Gulino's Auto Body (1062 Broadway)", -728.0, -318.9, {"a": 8, "h": 6.8, "bk": "industrial", "n": "Gulino's Auto Body"}, addr_sub="1062 Broadway")
    patch("127 Broadway Commercial Building", -1671.9, 1587.3, {"a": 1, "h": 6.4, "bk": "retail"}, addr_sub="127 Broadway")

    print("\n2. Fixing misclassified Highway & Route 1A stores / fuel / logistics...")
    patch("Revere Upholstery & Electronic (425 Am Legion)", -601.6, -134.0, {"a": 1, "h": 5.8, "bk": "retail", "n": "Revere Upholstery & Electronic"}, addr_sub="425 American Legion")
    patch("Sunoco Gas Station (251 Lee Burbank Hwy)", -775.6, 2036.7, {"a": 1, "h": 5.4, "bk": "fuel", "br": "sunoco", "n": "Sunoco"}, addr_sub="251 Lee Burbank")
    patch("36 Lee Burbank Hwy Commercial", -1170.4, 2565.7, {"a": 1, "h": 5.8, "bk": "retail"}, addr_sub="36 Lee Burbank")
    patch("FedEx Hub (3 Furlong Drive)", -650.9, 2185.2, {"a": 8, "h": 8.0, "bk": "industrial", "br": "fedex", "n": "FedEx Hub"}, addr_sub="3 Furlong Drive")
    patch("1040 North Shore Rd Office (Kenyon Law)", 453.5, -68.1, {"a": 1, "h": 7.2, "bk": "retail", "n": "1040 North Shore Office"}, addr_sub="1040 North Shore")

    print("\n3. Fixing multi-unit condos misclassified as 1-story beach cottages...")
    patch("Pleasant Apartments Condos (509 Broadway)", -1253.5, 813.6, {"a": 5, "h": 9.5}, addr_sub="509 Broadway")
    patch("Broadway East Condos (589 Broadway)", -1187.8, 648.4, {"a": 5, "h": 9.5}, addr_sub="589 Broadway")
    patch("1064 North Shore Rd Apartments", 426.8, -18.0, {"a": 5, "h": 9.2}, addr_sub="1064 North Shore")

    print("\n4. Fixing unique civic, hospitality, school & church buildings...")
    patch("Rodeway Inn (309 American Legion Hwy)", -592.5, 229.9, {"a": 1, "h": 8.5, "bk": "hotel", "br": "rodeway"}, name="Rodeway Inn")
    patch("Action Emergency Management (1087 Broadway)", -657.7, -330.0, {"a": 1, "h": 7.2, "bk": "civic"}, name="Action Emergency Management")
    patch("Bennington St Pumping Station", 51.7, 2885.5, {"a": 8, "h": 7.5, "bk": "industrial"}, name="Pumping Station")
    patch("Revere Youth Center (150 Beach St)", -1243.0, 1318.7, {"a": 1, "h": 8.8, "bk": "civic"}, name="Revere Youth Center")
    patch("First Baptist Church of Revere", -1186.1, 1258.1, {"a": 1, "h": 8.5}, name="First Baptist Church of Revere")
    patch("First Congregational Church", -1125.4, 1134.3, {"a": 1, "h": 8.2}, name="First Congregational Church")
    patch("Full Gospel Community Church", -1291.0, 596.0, {"a": 1, "h": 6.8}, name="Full Gospel Community Church")
    patch("Pasteur School (102 Dolphin Ave)", 682.2, 2222.7, {"a": 5, "h": 9.6}, name="Pasteur School")

    print("\n5. Syncing new corridor POIs...")
    existing_poi_names = {p["name"].lower().strip() for p in pois}
    new_pois = [
        {"name": "Santander Bank", "kind": "bank", "br": "santander", "x": -1479.0, "z": 1167.9},
        {"name": "B & M Grill & Bar", "kind": "restaurant", "x": -921.9, "z": 142.8},
        {"name": "FedEx Hub", "kind": "industrial", "br": "fedex", "x": -650.9, "z": 2185.2},
    ]
    added_pois = 0
    for np in new_pois:
        if np["name"].lower().strip() not in existing_poi_names:
            pois.append(np)
            existing_poi_names.add(np["name"].lower().strip())
            added_pois += 1
            print(f"  + POI: {np['name']}")

    print(f"\n6. Verifying zero self-intersecting building polygons across {len(blds)} buildings...")
    bad = [i for i, b in enumerate(blds) if is_self_intersecting(b["p"])]
    if bad:
        raise RuntimeError(f"Self-intersecting polygons found: {bad}")
    print("  OK: 0 self-intersecting polygons.")

    with open(CITY_PATH, "w", encoding="utf-8") as f:
        json.dump(city, f, separators=(",", ":"))
    print(f"\nDONE: patched {patched} buildings, added {added_pois} POIs -> {CITY_PATH}")


if __name__ == "__main__":
    main()
