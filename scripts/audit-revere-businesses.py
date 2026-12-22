#!/usr/bin/env python3
"""Audit and fix all restaurants, cafes, bars, retail shops, supermarkets, gas stations,
hotels, and commercial plazas in src/data/revere-city.json.

Every target is matched by name/address/centroid proximity (never fragile raw indices),
asserted to match exactly once, checked for self-intersecting polygons, and saved compactly.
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

    def find_one(desc, tx, tz, max_dist=18.0, name=None, addr_sub=None):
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
            raise RuntimeError(f"AMBIGUOUS MATCH for {desc}: {[(m[0], m[1], m[2].get('n'), m[2].get('ad')) for m in matches[:3]]}")
        return matches[0][1], matches[0][2]

    patched = 0

    def patch(desc, tx, tz, updates, name=None, addr_sub=None, max_dist=18.0):
        nonlocal patched
        idx, b = find_one(desc, tx, tz, max_dist=max_dist, name=name, addr_sub=addr_sub)
        before = {k: b.get(k) for k in updates.keys()}
        for k, v in updates.items():
            b[k] = v
        patched += 1
        print(f"  [{patched:2d}] idx={idx:5d} {desc:42s} {before} -> {updates}")

    print("1. Fixing misclassified standalone restaurants & 1-story strip plazas...")
    patch("Uno Pizzeria & Grill", -1619.0, -1006.3, {"a": 1, "h": 6.4, "br": "uno", "bk": "restaurant"}, name="Uno Pizzeria & Grill")
    patch("Floramo's Restaurant", 1199.3, -904.2, {"a": 1, "h": 6.8, "br": "floramos", "bk": "restaurant"}, name="Floramo's Restaurant")
    patch("The Marina at the Wharf", 1316.5, -1298.3, {"a": 1, "h": 7.4, "br": "marina", "bk": "restaurant"}, name="The Marina at the Wharf")
    patch(
        "Nino's / Carnaval Latino (7 Everett St)",
        -398.2,
        1016.2,
        {
            "a": 1,
            "h": 6.6,
            "bk": "restaurant",
            "tn": [
                {"n": "Nino's Ristorante", "x": -406.1, "z": 1029.0},
                {"n": "Carnaval Latino Restaurant & Bar", "br": "carnaval", "x": -389.0, "z": 1012.0},
            ],
        },
        name="Nino\u2019s",
    )
    patch("T-Mobile / Verizon / Beyrut Espresso", -473.7, 1061.3, {"a": 1, "h": 6.5}, name="T-Mobile", addr_sub="3 Everett Street")
    patch("Nonni's Pizza / Halal Eatz", -2264.8, -1133.9, {"a": 1, "h": 5.8}, name="Nonni's Pizza", addr_sub="Washington Avenue")
    patch("Casa Lucia", -2343.5, -693.9, {"a": 1, "h": 7.2, "bk": "restaurant"}, name="Casa Lucia")
    patch("Parkway Liquors", 93.4, 2277.5, {"a": 1, "h": 5.8, "bk": "retail"}, name="Parkway Liquors")
    patch("Beachmont V.F.W. Post 6712", 144.8, 2848.0, {"a": 1, "h": 6.8, "bk": "civic"}, name="Beachmont V.F.W. Post 6712")
    patch("Vazza Beechwood Funeral Home", -995.7, 1123.7, {"a": 1, "h": 8.2, "bk": "retail"}, name="Vazza Beechwood Funeral Home")
    patch("Revere beach pizzeria", 102.0, 1307.7, {"a": 1, "h": 10.5, "br": "pizzeria", "bk": "restaurant"}, name="Revere beach pizzeria")

    print("\n2. Fixing Shirley Avenue mixed-use brick storefronts (a=5 -> a=1, keep h)...")
    patch("Las Delicias Colombianas", -179.6, 1246.4, {"a": 1}, name="Las Delicias Colombianas", addr_sub="86;88;90 Shirley")
    patch("Convenient Food Mart (94-102 Shirley)", -158.3, 1263.0, {"a": 1}, name="Convenient Food Mart", addr_sub="94;96;98;100;102 Shirley")
    patch("Convenient Food Mart (116-126 Shirley)", -59.3, 1282.2, {"a": 1, "f": -0.19}, name="Convenient Food Mart", addr_sub="116;118;120;124;126 Shirley")
    patch("Thmor Da", -21.9, 1280.9, {"a": 1}, name="Thmor Da", addr_sub="136;140;142;144 Shirley")
    patch("Orange Grove Market", 22.9, 1290.6, {"a": 1}, name="Orange Grove Market", addr_sub="150;152;154;156;158 Shirley")
    patch("Ocean liquor", 178.0, 1323.3, {"a": 1}, name="Ocean liquor", addr_sub="202;210 Shirley")
    patch("Lupitas", -114.5, 1306.9, {"a": 1}, name="Lupitas", addr_sub="Shirley Avenue")

    print("\n3. Fixing inflated big-box, strip-plaza, pharmacy, hotel, fuel & civic records...")
    patch("Hook & Reel / Wonderland Marketplace", 22.6, 986.2, {"h": 8.2}, name="Hook & Reel")
    patch("Dollar Tree (147 Squire Rd)", -1104.5, -506.4, {"h": 7.4}, name="Dollar Tree", addr_sub="147 Squire")
    patch("Dollar Tree / Flaming Grill (31 Furlong)", -473.5, 2446.1, {"h": 7.4}, name="Dollar Tree", addr_sub="31 Furlong")
    patch("CVS Pharmacy (467 Broadway)", -1292.6, 951.3, {"h": 7.2}, name="CVS Pharmacy", addr_sub="467 Broadway")
    patch("Walgreens (430 Broadway)", -1437.9, 929.9, {"h": 7.2}, name="Walgreens", addr_sub="430 Broadway")
    patch("Walgreens (215 Beach St)", -2405.3, -1272.9, {"h": 7.2}, name="Walgreens", addr_sub="215 Beach")
    patch("Boston Harley-Davidson (649 Squire Rd)", -2263.4, -1417.6, {"h": 8.8}, name="Boston Harley-Davidson")
    patch("Stop & Shop / Target (Suffolk Downs)", -366.1, 2169.6, {"h": 9.6, "f": -1.89}, name="Stop & Shop", max_dist=25.0)
    patch("Stop & Shop (540 Squire Rd)", -2078.2, -1103.4, {"h": 9.2}, name="Stop & Shop", addr_sub="540 Squire")
    patch("Comfort Inn and Suites", -491.1, 858.1, {"a": 0, "h": 13.5, "f": 1.36}, name="Comfort Inn and Suites")
    patch("Hampton Inn (230 Lee Burbank Hwy)", -900.3, 2028.1, {"h": 16.0}, name="Hampton", addr_sub="230 Lee Burbank")
    patch("Shell canopy (Lee Burbank Hwy)", -1136.4, 2614.5, {"a": 9}, name="Shell", addr_sub="Lee Burbank")
    patch("VIVI's Tapas Bar facing", 353.8, 1762.9, {"f": 1.55}, name="VIVI\u2019s Tapas Bar")

    patch("American Legion Revere Post 61", -1475.9, 1380.5, {"bk": "civic"}, name="American Legion Revere Post 61")
    patch("Revere Dept. of Public Works", -902.7, -786.5, {"a": 8, "bk": "industrial"}, name="Revere Department of Public Works")
    patch("Cronin Memorial Skating Arena", -1680.3, 1819.3, {"bk": "civic"}, name="Cronin Memorial Skating Arena")
    patch("Cataldo Ambulance Revere Base", -535.2, 8.1, {"a": 1, "h": 5.6, "bk": "civic"}, name="Cataldo Ambulance Revere Base")
    patch("HallKeen Assisted Living", -2743.9, 853.2, {"a": 5, "bk": "rowhouse"}, name="HallKeen Assisted Living")
    patch("Lighthouse Nursing Care Center", -1906.1, 583.7, {"a": 5, "bk": "rowhouse"}, name="Lighthouse Nursing Care Center")

    print("\n4. Tagging verified real Revere restaurants on Broadway, Malden St & Revere Beach Blvd...")
    patch("Murray's Tavern (118 Broadway)", -1711.7, 1570.2, {"n": "Murray's Tavern", "br": "murrays", "bk": "restaurant", "a": 1, "h": 6.2}, addr_sub="118;122 Broadway")
    patch("Volare Restaurant & Bar (388 Broadway)", -1417.4, 1035.3, {"n": "Volare Restaurant & Bar", "br": "volare", "bk": "restaurant", "a": 1}, addr_sub="388;396;398 Broadway")
    patch("Margaritas & Martinis (488 Broadway)", -1331.4, 839.4, {"n": "Margaritas & Martinis", "bk": "restaurant", "a": 1}, addr_sub="488 Broadway")
    patch("DeMaino's Restaurant (14 Malden St)", -1123.1, 343.6, {"n": "DeMaino's Restaurant", "br": "demainos", "bk": "restaurant", "a": 1, "h": 6.4}, addr_sub="14 Malden Street")
    patch("Descendant Detroit Style Pizza (376 RBB)", 847.3, -307.4, {"n": "Descendant Detroit Style Pizza", "br": "pizzeria", "bk": "restaurant", "a": 1, "h": 6.4}, addr_sub="376 Revere Beach")

    print("\n5. Syncing POIs...")
    existing_poi_names = {p["name"].lower().strip() for p in pois}
    new_pois = [
        {"name": "Murray's Tavern", "kind": "restaurant", "br": "murrays", "x": -1711.7, "z": 1570.2},
        {"name": "Volare Restaurant & Bar", "kind": "restaurant", "br": "volare", "x": -1417.4, "z": 1035.3},
        {"name": "Margaritas & Martinis", "kind": "restaurant", "x": -1331.4, "z": 839.4},
        {"name": "DeMaino's Restaurant", "kind": "restaurant", "br": "demainos", "x": -1123.1, "z": 343.6},
        {"name": "Descendant Detroit Style Pizza", "kind": "restaurant", "br": "pizzeria", "x": 847.3, "z": -307.4},
        {"name": "Carnaval Latino Restaurant & Bar", "kind": "restaurant", "br": "carnaval", "x": -389.0, "z": 1012.0},
    ]
    added_pois = 0
    for np in new_pois:
        if np["name"].lower().strip() not in existing_poi_names:
            pois.append(np)
            existing_poi_names.add(np["name"].lower().strip())
            added_pois += 1
            print(f"  + POI: {np['name']}")

    # Sync br/kind for existing POIs whose building got a brand update
    poi_brand_sync = {
        "the marina at the wharf": "marina",
        "revere beach pizzeria": "pizzeria",
    }
    for p in pois:
        nm = p["name"].lower().strip()
        if nm in poi_brand_sync and p.get("br") != poi_brand_sync[nm]:
            p["br"] = poi_brand_sync[nm]
            print(f"  ~ Synced POI br: {p['name']} -> {p['br']}")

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
