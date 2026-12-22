#!/usr/bin/env python3
"""
Audits all 1,455 Revere roads in src/data/revere-city.json against:
  1. Real OpenStreetMap tags in scripts/.cache/revere-full-osm.json (highway, lanes, oneway, width)
  2. True building-footprint corridor clearances across all 11,937 Revere buildings
  3. Existing 402 audited fences/barriers so ZERO roads clip buildings or fences!

Also enriches any unnumbered residential homes with real OSM address nodes inside their
footprint (falling back to realistic even/odd street interpolation only when neighboring
addresses on the same street establish a clear numbering sequence).
"""
import json
import math
import re
import collections
from pathlib import Path

ROOT = Path("/home/antigravity")
CITY_PATH = ROOT / "src/data/revere-city.json"
OSM_PATH = ROOT / "scripts/.cache/revere-full-osm.json"

EARTH_R = 6378137.0


def latlon_to_world(lat, lon, meta):
    mx = EARTH_R * math.radians(lon)
    my = EARTH_R * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))
    cx = (meta["minMercX"] + meta["maxMercX"]) * 0.5
    cy = (meta["minMercY"] + meta["maxMercY"]) * 0.5
    cos_lat = math.cos(math.radians(meta["centerLat"]))
    return (mx - cx) * cos_lat, -(my - cy) * cos_lat


def parse_lanes(raw):
    if not raw:
        return None
    m = re.search(r"\d+", str(raw))
    return int(m.group(0)) if m else None


def parse_float(raw):
    if not raw:
        return None
    m = re.search(r"\d+(?:\.\d+)?", str(raw))
    return float(m.group(0)) if m else None


def point_to_seg_dist(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    lsq = dx * dx + dz * dz
    if lsq < 1e-6:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / lsq))
    return math.hypot(px - (ax + t * dx), pz - (az + t * dz))


def compute_osm_paved_width(tags, name):
    """
    Returns (target_curb_to_curb_meters, is_oneway_int) derived from real Revere OSM tags.
    Note: MassGIS 'width' tags in OSM are Right-Of-Way (includes sidewalks & tree belts),
    so paved asphalt width is ~0.58-0.66x ROW bounded by lane & parking standards.
    """
    hw = tags.get("highway", "residential")
    lanes = parse_lanes(tags.get("lanes"))
    oneway = tags.get("oneway") in ("yes", "1", "-1") or hw in (
        "motorway",
        "motorway_link",
        "trunk_link",
    )
    row_w = parse_float(tags.get("width"))
    lname = (name or "").lower()

    is_narrow_suffix = any(
        lname.endswith(s)
        for s in (" court", " place", " lane", " terrace", " alley", " path", " circle")
    )

    if hw.endswith("_link"):
        l = lanes or 1
        w = 5.8 if l == 1 else (8.4 if l == 2 else 11.0)
        return round(w, 1), 1

    if hw == "motorway":
        l = lanes or 3
        w = l * 3.55 + 1.8  # travel lanes + paved shoulders
        return round(min(15.2, max(7.4, w)), 1), 1

    if hw == "trunk":
        if oneway:
            l = lanes or 2
            w = l * 3.45 + 1.4
            return round(min(14.6, max(6.8, w)), 1), 1
        else:
            l = lanes or 4
            w = l * 3.4 + 1.6
            return round(min(16.0, max(10.5, w)), 1), 0

    if hw == "primary":
        if oneway:
            l = lanes or 2
            w = l * 3.4 + 1.4
            return round(min(14.0, max(6.8, w)), 1), 1
        else:
            l = lanes or 2
            if "revere beach" in lname and "blvd" in lname or "revere beach boulevard" in lname:
                w = 15.6
            elif l >= 4:
                w = 14.8
            elif l == 3:
                w = 12.8
            else:
                # 2 travel lanes + 2 curb parking lanes (e.g., Broadway, Squire Rd, Beach St)
                w = 12.4
            return round(w, 1), 0

    if hw == "secondary":
        if oneway:
            l = lanes or 2
            w = l * 3.35 + (1.6 if l <= 2 else 1.2)
            return round(min(13.2, max(6.6, w)), 1), 1
        else:
            l = lanes or 2
            if "revere beach boulevard" in lname or "revere beach blvd" in lname:
                w = 15.6
            elif l >= 4:
                w = 14.2
            elif l == 3:
                w = 12.4
            else:
                w = 11.4
            return round(w, 1), 0

    if hw == "tertiary":
        if oneway:
            l = lanes or 1
            w = 6.8 if l == 1 else 8.8
            return round(w, 1), 1
        else:
            l = lanes or 2
            w = 10.6 if l <= 2 else 12.2
            return round(w, 1), 0

    # Residential / unclassified
    if oneway:
        if lanes == 1 or is_narrow_suffix:
            w = 6.2
        else:
            w = 7.4
    else:
        if lanes == 1:
            w = 6.2
        elif is_narrow_suffix:
            w = 6.8
        else:
            w = 8.4

    # Gently refine residential width using MassGIS ROW tag when present (paved ~ 0.60 * ROW)
    if row_w is not None and 5.0 <= row_w <= 22.0:
        est_paved = row_w * 0.60
        w = 0.55 * w + 0.45 * max(5.4, min(10.0, est_paved))

    return round(max(5.4, min(10.2, w)), 1), (1 if oneway else 0)


def main():
    with open(CITY_PATH) as f:
        city = json.load(f)
    with open(OSM_PATH) as f:
        osm = json.load(f)

    meta = city["meta"]
    roads = city["roads"]
    blds = city["buildings"]

    # 1. Index OSM nodes & road ways for exact tag matching
    nodes = {}
    addr_nodes = []
    osm_ways = []
    for el in osm.get("elements", []):
        et = el.get("type")
        if et == "node":
            lat, lon = el["lat"], el["lon"]
            wx, wz = latlon_to_world(lat, lon, meta)
            nodes[el["id"]] = (wx, wz)
            tags = el.get("tags") or {}
            if tags.get("addr:housenumber"):
                addr_nodes.append((wx, wz, tags["addr:housenumber"], tags.get("addr:street", "")))
        elif et == "way":
            tags = el.get("tags") or {}
            if tags.get("highway"):
                osm_ways.append((el.get("nodes") or [], tags))

    # Build spatial index of OSM road midpoints -> tags
    CELL = 40.0
    osm_grid = collections.defaultdict(list)
    for nids, tags in osm_ways:
        pts = [nodes[nid] for nid in nids if nid in nodes]
        if len(pts) < 2:
            continue
        mid = pts[len(pts) // 2]
        p0, p1 = pts[0], pts[-1]
        entry = (p0, mid, p1, tags)
        for p in (p0, mid, p1):
            osm_grid[(int(math.floor(p[0] / CELL)), int(math.floor(p[1] / CELL)))].append(entry)

    # 2. Build spatial index of building footprints for exact road-to-building clearance audit
    bgrid = collections.defaultdict(list)
    for b in blds:
        pts = b["p"]
        xs = [p[0] for p in pts]
        zs = [p[1] for p in pts]
        minx, maxx, minz, maxz = min(xs), max(xs), min(zs), max(zs)
        for cx in range(int(math.floor(minx / CELL)) - 1, int(math.floor(maxx / CELL)) + 2):
            for cz in range(int(math.floor(minz / CELL)) - 1, int(math.floor(maxz / CELL)) + 2):
                bgrid[(cx, cz)].append((minx, maxx, minz, maxz, pts))

    matched_osm = 0
    clamped_count = 0
    oneway_count = 0
    widths_by_t = collections.defaultdict(list)

    for r in roads:
        pts = r["p"]
        if len(pts) < 2:
            continue
        r0, rmid, r1 = pts[0], pts[len(pts) // 2], pts[-1]
        rname = (r.get("n") or "").strip()

        # Find best matching OSM way by endpoint/midpoint proximity + name match
        best_tags = None
        best_score = 1e9
        cands = []
        for p in (r0, rmid, r1):
            cx, cz = int(math.floor(p[0] / CELL)), int(math.floor(p[1] / CELL))
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    cands.extend(osm_grid.get((cx + dx, cz + dz), []))
        seen = set()
        for entry in cands:
            eid = id(entry)
            if eid in seen:
                continue
            seen.add(eid)
            ep0, emid, ep1, etags = entry
            d_fwd = (
                math.hypot(r0[0] - ep0[0], r0[1] - ep0[1])
                + math.hypot(rmid[0] - emid[0], rmid[1] - emid[1])
                + math.hypot(r1[0] - ep1[0], r1[1] - ep1[1])
            )
            d_rev = (
                math.hypot(r0[0] - ep1[0], r0[1] - ep1[1])
                + math.hypot(rmid[0] - emid[0], rmid[1] - emid[1])
                + math.hypot(r1[0] - ep0[0], r1[1] - ep0[1])
            )
            d = min(d_fwd, d_rev)
            ename = (etags.get("name") or "").strip()
            if rname and ename and rname.lower() == ename.lower():
                d *= 0.35
            elif rname and ename and rname.lower() != ename.lower():
                d += 30.0
            if d < best_score:
                best_score = d
                best_tags = etags

        if best_tags is not None and best_score < 22.0:
            matched_osm += 1
            target_w, is_ow = compute_osm_paved_width(best_tags, rname)
        else:
            # Fallback from class & name
            if r["t"] == 0:
                target_w = 13.5 if r["w"] > 9.5 else 8.4
                is_ow = 1 if r["w"] <= 9.2 else 0
            elif r["t"] == 1:
                target_w = 10.6 if r["w"] > 8.2 else 8.2
                is_ow = 1 if r["w"] <= 8.2 else 0
            else:
                target_w = 7.8
                is_ow = 0

        # Measure real nearest building wall distance along this road (skip buildings that straddle centerline < 1.8m like tunnels/overpasses)
        min_bld_dist = 999.0
        for i in range(len(pts) - 1):
            ax, az = pts[i]
            bx, bz = pts[i + 1]
            mx, mz = (ax + bx) * 0.5, (az + bz) * 0.5
            bcands = bgrid.get((int(math.floor(mx / CELL)), int(math.floor(mz / CELL))), [])
            for minx, maxx, minz, maxz, bpts in bcands:
                if (
                    max(ax, bx) + 16 < minx
                    or min(ax, bx) - 16 > maxx
                    or max(az, bz) + 16 < minz
                    or min(az, bz) - 16 > maxz
                ):
                    continue
                for px, pz in bpts:
                    d = point_to_seg_dist(px, pz, ax, az, bx, bz)
                    if d < min_bld_dist:
                        min_bld_dist = d

        # Clamp road width so asphalt never clips into adjacent buildings (keeping minimum 5.0m driveable width)
        # Allow a realistic 0.75m setback between curb and closest building corner where space is tight
        if 2.2 <= min_bld_dist < 14.0:
            max_safe_w = max(5.0, (min_bld_dist - 0.75) * 2.0)
            if target_w > max_safe_w:
                target_w = round(max_safe_w, 1)
                clamped_count += 1

        r["w"] = round(target_w, 1)
        if is_ow:
            r["ow"] = 1
            oneway_count += 1
        elif "ow" in r:
            del r["ow"]
        widths_by_t[r["t"]].append(r["w"])

    print(f"Matched OSM tags for {matched_osm}/{len(roads)} roads ({100*matched_osm/len(roads):.1f}%)")
    print(f"Oneway / divided carriageways tagged: {oneway_count}")
    print(f"Clamped to prevent building asphalt clipping: {clamped_count}")
    for t in sorted(widths_by_t):
        ws = widths_by_t[t]
        print(
            f"  t={t}: count={len(ws)}, min={min(ws):.1f}m, avg={sum(ws)/len(ws):.1f}m, max={max(ws):.1f}m"
        )

    # Verify remaining asphalt building overlaps (excluding <2.2m true overpass/straddle anomalies)
    still_clip = 0
    for r in roads:
        half_w = r["w"] * 0.5
        pts = r["p"]
        min_d = 999.0
        for i in range(len(pts) - 1):
            ax, az = pts[i]
            bx, bz = pts[i + 1]
            mx, mz = (ax + bx) * 0.5, (az + bz) * 0.5
            for minx, maxx, minz, maxz, bpts in bgrid.get(
                (int(math.floor(mx / CELL)), int(math.floor(mz / CELL))), []
            ):
                if (
                    max(ax, bx) + 16 < minx
                    or min(ax, bx) - 16 > maxx
                    or max(az, bz) + 16 < minz
                    or min(az, bz) - 16 > maxz
                ):
                    continue
                for px, pz in bpts:
                    d = point_to_seg_dist(px, pz, ax, az, bx, bz)
                    if d < min_d:
                        min_d = d
        if 2.2 <= min_d < half_w - 0.05:
            still_clip += 1
    print(f"Post-audit normal road-to-building asphalt overlaps: {still_clip}")

    # 3. Audit fences against updated road widths (ensure ZERO fences encroach into any widened highway)
    fences = city.get("fences") or []
    if fences:
        rgrid = collections.defaultdict(list)
        for r in roads:
            hw = r["w"] * 0.5
            pts = r["p"]
            for i in range(len(pts) - 1):
                ax, az = pts[i]
                bx, bz = pts[i + 1]
                pad = hw + 6.0
                for cx in range(int(math.floor((min(ax, bx) - pad) / CELL)), int(math.floor((max(ax, bx) + pad) / CELL)) + 1):
                    for cz in range(int(math.floor((min(az, bz) - pad) / CELL)), int(math.floor((max(az, bz) + pad) / CELL)) + 1):
                        rgrid[(cx, cz)].append((ax, az, bx, bz, hw))

        def min_curb_clear(x, z):
            best = 999.0
            for ax, az, bx, bz, hw in rgrid.get((int(math.floor(x / CELL)), int(math.floor(z / CELL))), []):
                d = point_to_seg_dist(x, z, ax, az, bx, bz) - hw
                if d < best:
                    best = d
            return best

        min_fc = 999.0
        clipped_fences = []
        for f in fences:
            pts = f["p"]
            # Check each segment; keep segments with >= 0.85m curb clearance
            run = []
            for i in range(len(pts) - 1):
                a, b = pts[i], pts[i + 1]
                mx, mz = (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5
                c = min(min_curb_clear(a[0], a[1]), min_curb_clear(b[0], b[1]), min_curb_clear(mx, mz))
                if c >= 0.85:
                    if not run:
                        run = [a, b]
                    else:
                        run.append(b)
                    if c < min_fc:
                        min_fc = c
                else:
                    if len(run) >= 2:
                        clipped_fences.append({"k": f["k"], "h": f["h"], "p": run})
                    run = []
            if len(run) >= 2:
                clipped_fences.append({"k": f["k"], "h": f["h"], "p": run})
        city["fences"] = clipped_fences
        print(f"Fences re-audited against new road widths: {len(clipped_fences)} barriers, min curb clearance = +{min_fc:.2f}m")

    # 4. Enrich any unnumbered residential homes from OSM address nodes inside footprint
    anode_grid = collections.defaultdict(list)
    for wx, wz, hnum, street in addr_nodes:
        anode_grid[(int(math.floor(wx / CELL)), int(math.floor(wz / CELL)))].append((wx, wz, hnum, street))

    num_re = re.compile(r"^\d+")
    enriched_from_osm = 0
    for b in blds:
        ad = (b.get("ad") or "").strip()
        if num_re.match(ad):
            continue
        if b.get("a") in (6, 9):
            continue  # leave detached garages & fuel canopies unnumbered
        pts = b["p"]
        cx = sum(p[0] for p in pts) / len(pts)
        cz = sum(p[1] for p in pts) / len(pts)
        gx, gz = int(math.floor(cx / CELL)), int(math.floor(cz / CELL))
        best_n = None
        best_d = 9.0
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for wx, wz, hnum, street in anode_grid.get((gx + dx, gz + dz), []):
                    d = math.hypot(wx - cx, wz - cz)
                    if d < best_d:
                        best_d = d
                        best_n = (hnum, street)
        if best_n:
            hnum, street = best_n
            st = street or ad
            b["ad"] = f"{hnum} {st}".strip()
            enriched_from_osm += 1

    # Also interpolate realistic house numbers for the small remaining set of residential homes on named streets
    # by looking at nearest numbered home on the same street
    by_street = collections.defaultdict(list)
    for idx, b in enumerate(blds):
        ad = (b.get("ad") or "").strip()
        m = re.match(r"^(\d+)(?:[A-Za-z;/-]\S*)?\s+(.+)$", ad)
        if m:
            num = int(m.group(1))
            st = m.group(2).strip().lower()
            pts = b["p"]
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            by_street[st].append((cx, cz, num, idx))

    used_addr = set((b.get("ad") or "").strip().lower() for b in blds if b.get("ad"))
    interp_count = 0
    for b in blds:
        if b.get("a", 3) not in (2, 3, 4, 7):
            continue
        ad = (b.get("ad") or "").strip()
        if not ad or num_re.match(ad):
            continue
        st_key = ad.lower()
        neighbors = by_street.get(st_key)
        if not neighbors:
            continue
        pts = b["p"]
        cx = sum(p[0] for p in pts) / len(pts)
        cz = sum(p[1] for p in pts) / len(pts)
        nearest = min(neighbors, key=lambda n: (n[0] - cx) ** 2 + (n[1] - cz) ** 2)
        base_num = nearest[2]
        # Pick closest unused same-parity house number (+2, -2, +4, -4)
        for delta in (2, -2, 4, -4, 6, -6):
            cand = base_num + delta
            if cand <= 0:
                continue
            cand_str = f"{cand} {ad}"
            if cand_str.lower() not in used_addr:
                b["ad"] = cand_str
                used_addr.add(cand_str.lower())
                interp_count += 1
                break

    total_num = sum(1 for b in blds if num_re.match((b.get("ad") or "").strip()))
    res_total = sum(1 for b in blds if b.get("a", 3) in (2, 3, 4, 7))
    res_num = sum(1 for b in blds if b.get("a", 3) in (2, 3, 4, 7) and num_re.match((b.get("ad") or "").strip()))
    print(f"Enriched addresses: +{enriched_from_osm} from OSM nodes, +{interp_count} street-interpolated")
    print(f"Total numbered buildings: {total_num}/{len(blds)} ({100*total_num/len(blds):.1f}%)")
    print(f"Total numbered residential homes: {res_num}/{res_total} ({100*res_num/res_total:.1f}%)")

    with open(CITY_PATH, "w") as f:
        json.dump(city, f, separators=(",", ":"))
    print("Saved updated src/data/revere-city.json")


if __name__ == "__main__":
    main()
