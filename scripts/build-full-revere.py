#!/usr/bin/env python3
"""Build full-Revere 3D city data (including Point of Pines, Oak Island, Beachmont,
West Revere, North Revere, Shirley Ave, Broadway, Revere Beach, Rumney Marsh).

Build-time only (zero runtime API calls). Uses:
  - OpenStreetMap (Overpass API) for roads, building footprints, beaches, parks, railways, POIs
  - USGS / MassGIS 2023 aerial orthophotos for ground imagery & per-building roof color sampling
  - Existing Mapillary street-photo siding colors carried over by geographic proximity
"""
import json, math, os, pathlib, time, urllib.request, urllib.parse
from PIL import Image
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / 'scripts' / '.cache'
CACHE.mkdir(parents=True, exist_ok=True)
CITY_PATH = ROOT / 'src/data/revere-city.json'
AERIAL_PATH = ROOT / 'src/assets/revere-aerial.jpg'

# Full Revere, Massachusetts bounding box:
# South: Beachmont / Suffolk Downs / Short Beach (42.3905)
# North: Point of Pines peninsula / Pines River / North Revere (42.4485)
# West:  West Revere / Route 1 / Squire Rd / Northgate (-71.0325)
# East:  Point of Pines eastern shoreline & Massachusetts Bay (-70.9580)
LAT_MIN, LAT_MAX = 42.3905, 42.4485
LON_MIN, LON_MAX = -71.0325, -70.9580

R = 6378137.0
def latlon_to_merc(lat, lon):
    x = R * math.radians(lon)
    y = R * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))
    return x, y

min_mx, min_my = latlon_to_merc(LAT_MIN, LON_MIN)
max_mx, max_my = latlon_to_merc(LAT_MAX, LON_MAX)
center_mx = (min_mx + max_mx) * 0.5
center_my = (min_my + max_my) * 0.5
center_lat = (LAT_MIN + LAT_MAX) * 0.5
cos_lat = math.cos(math.radians(center_lat))
world_w = (max_mx - min_mx) * cos_lat
world_d = (max_my - min_my) * cos_lat
print(f"Full Revere world: {world_w:.1f}m (E-W) x {world_d:.1f}m (N-S)")

def latlon_to_world(lat, lon):
    mx, my = latlon_to_merc(lat, lon)
    return round((mx - center_mx) * cos_lat, 1), round(-(my - center_my) * cos_lat, 1)

# 0. Load previous audited wall colors (indexed by lat/lon so we preserve them across coordinate shift)
prev_wc = []
if CITY_PATH.exists():
    old = json.load(open(CITY_PATH))
    om = old['meta']
    ocmx = (om['minMercX'] + om['maxMercX']) * 0.5
    ocmy = (om['minMercY'] + om['maxMercY']) * 0.5
    ocos = math.cos(math.radians(om['centerLat']))
    for b in old.get('buildings', []):
        if 'wc' not in b:
            continue
        pts = b['p']
        cx = sum(p[0] for p in pts) / len(pts)
        cz = sum(p[1] for p in pts) / len(pts)
        mx = ocmx + cx / ocos
        my = ocmy - cz / ocos
        # Project directly into NEW world coords!
        nx = (mx - center_mx) * cos_lat
        nz = -(my - center_my) * cos_lat
        prev_wc.append((nx, nz, b['wc']))
    print(f"Loaded {len(prev_wc)} existing Mapillary-audited siding colors to preserve")

# Build spatial grid for prev_wc lookup
prev_wc_grid = {}
for nx, nz, wc in prev_wc:
    prev_wc_grid.setdefault((int(nx // 20), int(nz // 20)), []).append((nx, nz, wc))

def lookup_prev_wc(cx, cz):
    gx, gz = int(cx // 20), int(cz // 20)
    best_d2 = 8.5 ** 2
    best_wc = None
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            for px, pz, wc in prev_wc_grid.get((gx + dx, gz + dz), ()):
                d2 = (cx - px) ** 2 + (cz - pz) ** 2
                if d2 < best_d2:
                    best_d2 = d2
                    best_wc = wc
    return best_wc

# 1. Load Revere municipal boundary polygon
poly_file = pathlib.Path('/tmp/revere_poly.json')
if not poly_file.exists():
    req = urllib.request.Request(
        'https://nominatim.openstreetmap.org/search?q=Revere,Massachusetts,USA&format=json&polygon_geojson=1&limit=1',
        headers={'User-Agent': 'RevereDriveGame/1.0'}
    )
    poly_file.write_bytes(urllib.request.urlopen(req, timeout=30).read())
gj = json.load(open(poly_file))[0]['geojson']
raw_rings = [gj['coordinates'][0]] if gj['type'] == 'Polygon' else [p[0] for p in gj['coordinates']]
revere_rings = [[latlon_to_world(lat, lon) for lon, lat in ring] for ring in raw_rings]

def point_in_ring(x, z, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside

def in_revere(x, z, margin=90.0):
    # Check point or 4 compass offsets within margin meters
    for ox, oz in ((0, 0), (margin, 0), (-margin, 0), (0, margin), (0, -margin)):
        px, pz = x + ox, z + oz
        for ring in revere_rings:
            if point_in_ring(px, pz, ring):
                return True
    return False

# 2. Fetch OSM data for all of Revere via Overpass (cached locally)
osm_cache = CACHE / 'revere-full-osm.json'
if osm_cache.exists() and osm_cache.stat().st_size > 500_000:
    print("Using cached OSM data:", osm_cache)
    osm = json.load(open(osm_cache))
else:
    overpass_q = f"""
[out:json][timeout:180];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|motorway_link|trunk_link|primary_link|secondary_link)$"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  way["building"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  way["natural"="beach"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  way["natural"="water"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  way["leisure"~"^(park|pitch|playground)$"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  way["landuse"="recreation_ground"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  way["railway"~"^(subway|light_rail|rail)$"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  node["name"]["railway"="station"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  node["name"]["amenity"~"^(townhall|library|restaurant|fast_food|fire_station|police|cinema)$"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
  node["name"]["tourism"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
);
out body;
>;
out skel qt;
"""
    endpoints = [
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
        "https://overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
    ]
    osm = None
    for ep in endpoints:
        try:
            print("Querying Overpass:", ep)
            req = urllib.request.Request(
                ep,
                data=urllib.parse.urlencode({"data": overpass_q}).encode(),
                headers={"User-Agent": "RevereDriveGame/1.0"}
            )
            with urllib.request.urlopen(req, timeout=180) as r:
                raw = r.read()
                osm = json.loads(raw)
            if len(osm.get('elements', [])) > 10000:
                osm_cache.write_bytes(raw)
                print("Fetched", len(osm['elements']), "elements from", ep)
                break
        except Exception as e:
            print("Failed", ep, e)
            time.sleep(2)
    assert osm is not None, "All Overpass endpoints failed"

nodes = {}
ways = []
poi_nodes = []
for el in osm.get('elements', []):
    t = el.get('type')
    if t == 'node':
        nodes[el['id']] = (el['lat'], el['lon'])
        if el.get('tags') and el['tags'].get('name'):
            poi_nodes.append(el)
    elif t == 'way':
        ways.append(el)
print(f"OSM parsed: {len(nodes)} nodes, {len(ways)} ways, {len(poi_nodes)} named nodes")

# 3. Fetch crisp 3072x3072 USGS/MassGIS aerial imagery for full Revere
aerial_cache = CACHE / 'revere-full-aerial.jpg'
img_w = 3072
img_h = int(round(img_w * (max_my - min_my) / (max_mx - min_mx)))
if aerial_cache.exists() and aerial_cache.stat().st_size > 200_000:
    print("Using cached full aerial image")
else:
    # Fetch in 2x2 tiles at 1536px each for sharper orthos & reliable server response
    full_img = Image.new('RGB', (img_w, img_h))
    tw = img_w // 2
    th = img_h // 2
    mid_mx = (min_mx + max_mx) * 0.5
    mid_my = (min_my + max_my) * 0.5
    tiles = [
        (0, 0, min_mx, mid_my, mid_mx, max_my, tw, th),
        (tw, 0, mid_mx, mid_my, max_mx, max_my, img_w - tw, th),
        (0, th, min_mx, min_my, mid_mx, mid_my, tw, img_h - th),
        (tw, th, mid_mx, min_my, max_mx, mid_my, img_w - tw, img_h - th),
    ]
    for px, py, x0, y0, x1, y1, w, h in tiles:
        url = (
            "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export"
            f"?bbox={x0:.2f},{y0:.2f},{x1:.2f},{y1:.2f}&bboxSR=3857&imageSR=3857&size={w},{h}&format=jpg&f=image"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "RevereDriveGame/1.0"})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    import io
                    tile_im = Image.open(io.BytesIO(r.read())).convert('RGB')
                    full_img.paste(tile_im, (px, py))
                print(f"Aerial tile ({px},{py}) OK")
                break
            except Exception as e:
                print(f"Aerial tile retry {attempt+1}:", e)
                time.sleep(2)
    full_img.save(aerial_cache, quality=80, optimize=True)
    print("Saved aerial:", aerial_cache.stat().st_size, "bytes")

aerial_img = Image.open(aerial_cache).convert('RGB')
aerial_arr = np.asarray(aerial_img)
AH, AW, _ = aerial_arr.shape

def sample_roof_color(cx, cz):
    u = (cx / world_w) + 0.5
    v = (cz / world_d) + 0.5
    px = int(max(2, min(AW - 3, u * AW)))
    py = int(max(2, min(AH - 3, v * AH)))
    patch = aerial_arr[py - 2:py + 3, px - 2:px + 3].reshape(-1, 3)
    med = np.median(patch, axis=0)
    # Clamp extremes so roofs read realistically as asphalt shingles / membranes
    r, g, b = [int(max(45, min(210, c))) for c in med]
    return (r << 16) | (g << 8) | b

# 4. Extract roads, buildings, parks, beaches, railways, POIs inside Revere
ROAD_WIDTHS = {
    "motorway": 14, "trunk": 13, "primary": 11.5, "secondary": 10,
    "tertiary": 8.5, "residential": 6.8, "unclassified": 6.5,
    "living_street": 5.5, "primary_link": 8, "secondary_link": 7.5,
    "trunk_link": 8.5, "motorway_link": 8.5
}

roads = []
raw_buildings = []
parks = []
beaches = []
railways = []
named_pois = []

def poly_area(pts):
    a = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        a += x1 * y2 - x2 * y1
    return abs(a) * 0.5

def simplify_poly(pts, max_pts=10):
    if len(pts) <= max_pts:
        return pts
    # Keep corners with strongest turn angle
    scored = []
    n = len(pts)
    for i in range(n):
        a = pts[(i - 1) % n]
        b = pts[i]
        c = pts[(i + 1) % n]
        v1x, v1z = b[0] - a[0], b[1] - a[1]
        v2x, v2z = c[0] - b[0], c[1] - b[1]
        l1 = math.hypot(v1x, v1z) + 1e-6
        l2 = math.hypot(v2x, v2z) + 1e-6
        dot = (v1x * v2x + v1z * v2z) / (l1 * l2)
        turn = 1.0 - max(-1.0, min(1.0, dot))
        scored.append((turn * min(l1, l2), i))
    keep = sorted(i for _, i in sorted(scored, reverse=True)[:max_pts])
    return [pts[i] for i in keep]

def oriented_bbox(pts):
    # Align to longest edge of polygon
    n = len(pts)
    best_len = -1.0
    ux, uz = 1.0, 0.0
    for i in range(n):
        dx = pts[(i + 1) % n][0] - pts[i][0]
        dz = pts[(i + 1) % n][1] - pts[i][1]
        l = math.hypot(dx, dz)
        if l > best_len:
            best_len = l
            ux, uz = dx / (l + 1e-6), dz / (l + 1e-6)
    vx, vz = -uz, ux
    min_u = min(p[0] * ux + p[1] * uz for p in pts)
    max_u = max(p[0] * ux + p[1] * uz for p in pts)
    min_v = min(p[0] * vx + p[1] * vz for p in pts)
    max_v = max(p[0] * vx + p[1] * vz for p in pts)
    cu = (min_u + max_u) * 0.5
    cv = (min_v + max_v) * 0.5
    hl = (max_u - min_u) * 0.5
    hw = (max_v - min_v) * 0.5
    if hw > hl:
        ux, uz, vx, vz = vx, vz, -ux, -uz
        hl, hw = hw, hl
        cu, cv = (min_v + max_v) * 0.5, -(min_u + max_u) * 0.5
    cx = cu * ux + cv * vx
    cz = cu * uz + cv * vz
    # Check rectangularity — only attach ob if footprint fits reasonably well
    rect_area = 4.0 * hl * hw
    if rect_area < 1 or poly_area(pts) / rect_area < 0.62:
        return None
    return [round(cx, 1), round(cz, 1), round(ux, 3), round(uz, 3), round(hl, 1), round(hw, 1)]

for way in ways:
    tags = way.get('tags', {})
    nids = way.get('nodes', [])
    coords = [latlon_to_world(*nodes[nid]) for nid in nids if nid in nodes]
    if len(coords) < 2:
        continue

    hw = tags.get('highway')
    if hw in ROAD_WIDTHS:
        # Keep road if any point lies in Revere (+220m margin so border roads connect)
        if any(in_revere(x, z, 220.0) for x, z in coords):
            tier = 0 if hw in ("motorway", "trunk", "primary", "trunk_link", "primary_link", "motorway_link") else (
                1 if hw in ("secondary", "tertiary", "secondary_link") else 2
            )
            # Decimate very dense road polylines lightly
            if len(coords) > 2:
                simp = [coords[0]]
                for p in coords[1:-1]:
                    if math.hypot(p[0] - simp[-1][0], p[1] - simp[-1][1]) >= 4.0:
                        simp.append(p)
                simp.append(coords[-1])
                coords = simp
            roads.append({
                "n": tags.get("name", ""),
                "t": tier,
                "w": ROAD_WIDTHS[hw],
                "p": [[x, z] for x, z in coords]
            })
    elif 'building' in tags and len(coords) >= 4:
        if coords[0] == coords[-1]:
            coords = coords[:-1]
        if len(coords) < 3:
            continue
        cx = sum(p[0] for p in coords) / len(coords)
        cz = sum(p[1] for p in coords) / len(coords)
        if not (-world_w * 0.5 + 10 <= cx <= world_w * 0.5 - 10 and -world_d * 0.5 + 10 <= cz <= world_d * 0.5 - 10):
            continue
        if not in_revere(cx, cz, 45.0):
            continue
        area = poly_area(coords)
        if area < 22:
            continue
        coords = simplify_poly(coords, 10 if area < 450 else 14)
        raw_buildings.append((coords, cx, cz, area, tags))
    elif tags.get('natural') == 'beach' and len(coords) >= 3:
        cx = sum(p[0] for p in coords) / len(coords)
        cz = sum(p[1] for p in coords) / len(coords)
        if in_revere(cx, cz, 350.0):
            beaches.append([[x, z] for x, z in simplify_poly(coords, 32)])
    elif (tags.get('leisure') in ('park', 'pitch', 'playground') or tags.get('landuse') == 'recreation_ground') and len(coords) >= 3:
        cx = sum(p[0] for p in coords) / len(coords)
        cz = sum(p[1] for p in coords) / len(coords)
        if in_revere(cx, cz, 120.0):
            parks.append([[x, z] for x, z in simplify_poly(coords, 18)])
    elif tags.get('railway') in ('subway', 'light_rail', 'rail') and len(coords) >= 2:
        if any(in_revere(x, z, 200.0) for x, z in coords):
            railways.append([[x, z] for x, z in coords])

# Spatial grid of road segments for fast street-facing angle & address lookup
road_grid = {}
for road in roads:
    pts = road['p']
    rname = road['n']
    for i in range(len(pts) - 1):
        ax, az = pts[i]
        bx, bz = pts[i + 1]
        mx, mz = (ax + bx) * 0.5, (az + bz) * 0.5
        gx, gz = int(mx // 60), int(mz // 60)
        road_grid.setdefault((gx, gz), []).append((ax, az, bx, bz, rname))

def nearest_road_info(cx, cz):
    gx, gz = int(cx // 60), int(cz // 60)
    best_d2 = 1e12
    best_px, best_pz, best_name = cx, cz + 10, ''
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            for ax, az, bx, bz, rname in road_grid.get((gx + dx, gz + dz), ()):
                vx, vz = bx - ax, bz - az
                l2 = vx * vx + vz * vz
                if l2 < 0.01:
                    continue
                t = max(0.0, min(1.0, ((cx - ax) * vx + (cz - az) * vz) / l2))
                px, pz = ax + t * vx, az + t * vz
                d2 = (cx - px) ** 2 + (cz - pz) ** 2
                if d2 < best_d2:
                    best_d2 = d2
                    best_px, best_pz, best_name = px, pz, rname
    angle = round(math.atan2(best_px - cx, best_pz - cz), 2)
    return angle, best_name

def classify_revere_building(tags, area, cx, cz, ob):
    btype = tags.get('building', 'yes')
    h = None
    if 'height' in tags:
        try:
            hv = float(str(tags['height']).split()[0].replace('m', '').replace("'", ''))
            if 2.5 <= hv <= 120:
                h = round(hv, 1)
        except Exception:
            pass
    if h is None and 'building:levels' in tags:
        try:
            lv = float(str(tags['building:levels']).split(';')[0])
            if 1 <= lv <= 35:
                h = round(lv * 3.2 + 1.0, 1)
        except Exception:
            pass

    seed = abs(int(cx * 37.3 + cz * 53.7))
    # Geographic neighborhood hints (world coords relative to center ~42.4195, -70.99525)
    # Point of Pines is far NE (x > 1300, z < -1200)
    is_point_of_pines = cx > 1100 and cz < -1000
    # West / North Revere (ranch & cape suburban zones)
    is_suburban_west = cx < -900 or (cz < -900 and cx < 500)
    # Revere Beach Blvd high-rise strip
    is_beach_strip = 100 < cx < 1350 and -1100 < cz < 1600

    # Archetype:
    # 0=beachfront tower, 1=brick commercial/storefront, 2=triple-decker,
    # 3=colonial/2-fam, 4=cape cod/beach cottage, 5=brick apt, 6=garage/shed, 7=ranch/split-level
    if btype in ('garage', 'garages', 'shed', 'hut', 'kiosk', 'roof') or area < 48:
        arch = 6
        h = h or 3.5
    elif (h and h >= 16) or (btype in ('apartments', 'hotel') and area > 750 and is_beach_strip) or (is_beach_strip and area > 1100 and btype not in ('retail', 'commercial', 'industrial', 'warehouse', 'school')):
        arch = 0
        h = h or round(20.0 + (seed % 16), 1)
    elif btype in ('commercial', 'retail', 'industrial', 'warehouse', 'civic', 'public', 'school', 'church', 'supermarket') or tags.get('shop') or tags.get('amenity'):
        arch = 1
        h = h or round(5.5 + min(area / 320.0, 7.0), 1)
    elif area > 750:
        arch = 1 if (btype == 'yes' and (cx < -1100 or area > 1600)) else 5
        h = h or round(10.5 + (seed % 6), 1)
    elif area > 340:
        arch = 5
        h = h or round(9.8 + (seed % 4), 1)
    else:
        # Residential house! Match authentic Northeast Revere mix by neighborhood & footprint shape
        aspect = (ob[4] / max(1.0, ob[5])) if ob else 1.3
        if is_point_of_pines:
            # Point of Pines: coastal beach cottages, capes, raised colonials, ranch homes
            r = seed % 10
            if r < 4:
                arch, def_h = 4, round(5.0 + (seed % 2) * 0.8, 1)  # Beach cottage / Cape
            elif r < 7:
                arch, def_h = 3, round(6.8 + (seed % 2) * 0.8, 1)  # Coastal 2-story colonial
            else:
                arch, def_h = 7, round(4.2 + (seed % 2) * 0.5, 1)  # Coastal ranch
        elif is_suburban_west:
            # West & North Revere: lots of post-war ranches, split-levels, capes & colonials
            r = seed % 10
            if r < 4:
                arch, def_h = 7, round(4.0 + (seed % 2) * 0.6, 1)  # Ranch / split-level
            elif r < 7:
                arch, def_h = 4, round(5.0 + (seed % 2) * 0.7, 1)  # Cape Cod
            else:
                arch, def_h = 3, round(6.8 + (seed % 2) * 0.7, 1)  # Colonial / 2-fam
        else:
            # Classic Revere (Shirley Ave, Beach St, Broadway, Beachmont, Oak Island):
            # Triple-deckers, 2-families, Colonials, Capes, some ranches
            if (130 <= area <= 290 and aspect >= 1.25 and seed % 5 < 2):
                arch, def_h = 2, round(9.4 + (seed % 3) * 0.6, 1)  # Classic Revere triple-decker
            elif area < 115 or seed % 7 < 2:
                arch, def_h = 4, round(5.0 + (seed % 2) * 0.7, 1)  # Cape Cod
            elif seed % 7 == 2:
                arch, def_h = 7, round(4.1 + (seed % 2) * 0.5, 1)  # Ranch
            else:
                arch, def_h = 3, round(6.8 + (seed % 3) * 0.6, 1)  # Colonial / 2-family
        h = h or def_h

    return arch, h, seed % 16

buildings = []
preserved_wc = 0
for coords, cx, cz, area, tags in raw_buildings:
    ob = oriented_bbox(coords)
    arch, h, col = classify_revere_building(tags, area, cx, cz, ob)
    face_ang, near_road = nearest_road_info(cx, cz)
    rc = sample_roof_color(cx, cz)

    hn = tags.get('addr:housenumber', '').strip()
    st = tags.get('addr:street', '').strip()
    ad = f"{hn} {st}".strip() if (hn and st) else (st or near_road)

    b = {
        "h": h,
        "a": arch,
        "c": col,
        "f": face_ang,
        "rc": rc,
        "p": [[x, z] for x, z in coords],
    }
    if ad:
        b["ad"] = ad
    if ob:
        b["ob"] = ob
    if tags.get("name"):
        b["n"] = tags["name"]
        if area > 120:
            named_pois.append({
                "name": tags["name"],
                "kind": tags.get("amenity") or tags.get("tourism") or tags.get("building") or "landmark",
                "x": round(cx, 1),
                "z": round(cz, 1)
            })
    # Preserve audited Mapillary color for residential homes
    if arch in (2, 3, 4, 7):
        wc = lookup_prev_wc(cx, cz)
        if wc is not None:
            b["wc"] = wc
            preserved_wc += 1

    buildings.append(b)

for el in poi_nodes:
    wx, wz = latlon_to_world(el['lat'], el['lon'])
    if in_revere(wx, wz, 100.0):
        tags = el['tags']
        named_pois.append({
            "name": tags['name'],
            "kind": tags.get('railway') or tags.get('amenity') or tags.get('tourism') or 'poi',
            "x": wx,
            "z": wz
        })

seen_poi = set()
dedup_pois = []
for p in named_pois:
    k = p['name'].lower().strip()
    if k not in seen_poi:
        seen_poi.add(k)
        dedup_pois.append(p)

# Real Revere eastern Atlantic coastline polyline (lat, lon) from Beachmont south -> Point of Pines north
COAST_LATLON = [
    (42.3880, -70.9850), # Winthrop / Short Beach south
    (42.3945, -70.9845), # Beachmont / Short Beach
    (42.3995, -70.9905), # Crescent Beach / Revere Beach south end
    (42.4060, -70.9902), # South Revere Beach
    (42.4115, -70.9896), # Revere Beach Blvd pavilion
    (42.4170, -70.9875), # Wonderland / North Beach
    (42.4235, -70.9840), # Oak Island Beach
    (42.4305, -70.9785), # Revere Beach north curve
    (42.4360, -70.9705), # Point of Pines south neck
    (42.4410, -70.9635), # Point of Pines Beach
    (42.4455, -70.9615), # Point of Pines eastern tip
    (42.4495, -70.9640), # Pines River mouth / Lynnway
]
coastline_world = [list(latlon_to_world(lat, lon)) for lat, lon in COAST_LATLON]
# Sort by z ascending (north -> south) for fast interpolation
coastline_world.sort(key=lambda pt: pt[1])

print(f"Full Revere extracted: {len(roads)} roads, {len(buildings)} buildings ({preserved_wc} w/ Mapillary colors), "
      f"{len(parks)} parks, {len(beaches)} beaches, {len(railways)} railways, {len(dedup_pois)} POIs")
from collections import Counter
print("Archetypes:", Counter(b['a'] for b in buildings).most_common())

city = {
    "meta": {
        "name": "Revere, Massachusetts",
        "latMin": LAT_MIN, "latMax": LAT_MAX,
        "lonMin": LON_MIN, "lonMax": LON_MAX,
        "centerLat": round(center_lat, 6),
        "centerLon": round((LON_MIN + LON_MAX) * 0.5, 6),
        "worldW": round(world_w, 1),
        "worldD": round(world_d, 1),
        "minMercX": round(min_mx, 2), "minMercY": round(min_my, 2),
        "maxMercX": round(max_mx, 2), "maxMercY": round(max_my, 2),
        "coast": coastline_world,
    },
    "roads": roads,
    "buildings": buildings,
    "parks": parks,
    "beaches": beaches,
    "railways": railways,
    "pois": dedup_pois,
}

json.dump(city, open(CITY_PATH, 'w'), separators=(',', ':'))
import shutil
shutil.copy2(aerial_cache, AERIAL_PATH)
print("Wrote", CITY_PATH, CITY_PATH.stat().st_size, "bytes &", AERIAL_PATH, AERIAL_PATH.stat().st_size, "bytes")
