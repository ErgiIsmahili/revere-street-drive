#!/usr/bin/env python3
"""Set up the photo comparison page (?compare=1) for one or more streets.

    python3 scripts/build-photo-stops.py "Shawmut Street"

For every house on the street this writes:
  - a camera position in src/data/photoStops.json, and
  - an "unreviewed" entry in src/data/facadeRecipes.json (existing entries are kept).

Without a token the camera is estimated: on the road, facing the front wall. That is
close enough to compare a house, but not to line two pictures up exactly.

With MAPILLARY_TOKEN set, it also asks Mapillary where each photo was really taken, so
the game camera can stand in the same spot. Free tokens: mapillary.com/dashboard/developers
Photos stay on Mapillary (CC BY-SA 4.0). Only positions, dates and credits are saved.
"""
import json, math, os, pathlib, sys, time, urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
CITY = ROOT / 'src/data/revere-city.json'
REPORT = ROOT / 'scripts/mapillary-audit-report.json'
STOPS = ROOT / 'src/data/photoStops.json'
RECIPES = ROOT / 'src/data/facadeRecipes.json'

EARTH_R = 6378137.0
EYE_M = 2.3          # typical car-mounted camera height
MIN_DIST_M = 9.0     # keep the whole front wall in view
GARAGE, CANOPY = 6, 9
FIELDS = ('id,computed_geometry,geometry,computed_compass_angle,compass_angle,captured_at,'
          'is_pano,camera_type,camera_parameters,width,height,creator')


def r1(v):
    """One decimal, written as 459 rather than 459.0 so the browser's export matches."""
    v = round(v, 1)
    return int(v) if v == int(v) else v


def center(b):
    return b['ob'][:2] if 'ob' in b else b['p'][0]


def front_wall(b):
    """Middle of the wall that faces the street (same scoring as cityBuilder.ts)."""
    pts = b['p']
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    if area < 0:
        pts = pts[::-1]
    fx, fz = math.sin(b.get('f', 0)), math.cos(b.get('f', 0))
    best, best_score = None, -1e9
    for i in range(n):
        a, c = pts[i], pts[(i + 1) % n]
        dx, dz = c[0] - a[0], c[1] - a[1]
        length = math.hypot(dx, dz)
        if length < 2.6:
            continue
        nx, nz = dz / length, -dx / length
        bonus = min(length, 14) * 0.32 + 2.5 if length >= 4.2 else length * 0.25
        score = (nx * fx + nz * fz) * 10 + bonus
        if score > best_score:
            best_score, best = score, ((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, nx, nz)
    return best


def nearest_on_street(x, z, roads):
    best, best_d = None, 1e9
    for road in roads:
        for a, c in zip(road['p'], road['p'][1:]):
            vx, vz = c[0] - a[0], c[1] - a[1]
            len2 = vx * vx + vz * vz or 1.0
            t = max(0.0, min(1.0, ((x - a[0]) * vx + (z - a[1]) * vz) / len2))
            px, pz = a[0] + vx * t, a[1] + vz * t
            d = math.hypot(px - x, pz - z)
            if d < best_d:
                best, best_d = (px, pz), d
    return best


def estimate_camera(b, roads):
    wx, wz, nx, nz = front_wall(b)
    px, pz = nearest_on_street(wx, wz, roads)
    d = math.hypot(px - wx, pz - wz)
    if d < MIN_DIST_M:  # shallow setback: step straight back from the wall
        px, pz = wx + nx * MIN_DIST_M, wz + nz * MIN_DIST_M
    return [r1(px), r1(pz)], [r1(wx), r1(wz)]


def make_projector(meta):
    cx = (meta['minMercX'] + meta['maxMercX']) / 2
    cy = (meta['minMercY'] + meta['maxMercY']) / 2
    cos_lat = math.cos(math.radians(meta['centerLat']))

    def to_world(lon, lat):
        mx = math.radians(lon) * EARTH_R
        my = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * EARTH_R
        return (mx - cx) * cos_lat, -(my - cy) * cos_lat
    return to_world


def parse_pose(im, to_world):
    """Turn a Mapillary API record into a game camera, or None if it has no position."""
    geo = im.get('computed_geometry') or im.get('geometry')
    ang = im.get('computed_compass_angle', im.get('compass_angle'))
    if not geo or ang is None:
        return None
    x, z = to_world(*geo['coordinates'][:2])
    pose = {'x': r1(x), 'z': r1(z), 'deg': r1(float(ang))}
    if im.get('is_pano') or im.get('camera_type') in ('spherical', 'equirectangular'):
        pose['pano'] = True
    params, w, h = im.get('camera_parameters') or [], im.get('width'), im.get('height')
    if not pose.get('pano') and params and params[0] and w and h:
        # OpenSfM focal length is a fraction of the longer image side
        pose['fov'] = round(math.degrees(2 * math.atan(h / max(w, h) / 2 / params[0])), 1)
    if im.get('captured_at'):
        pose['date'] = time.strftime('%Y-%m-%d', time.gmtime(im['captured_at'] / 1000))
    who = (im.get('creator') or {}).get('username')
    if who:
        pose['by'] = who
    return pose


def fetch_pose(image_id, token, to_world):
    url = f'https://graph.mapillary.com/{image_id}?' + urllib.parse.urlencode({'fields': FIELDS})
    req = urllib.request.Request(url, headers={'Authorization': f'Bearer {token}'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return parse_pose(json.load(r), to_world)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                sys.exit('Mapillary refused the token. Check MAPILLARY_TOKEN and try again.')
            if e.code == 404:
                return None  # photo was deleted
        except OSError:
            pass
        time.sleep(1 + attempt * 2)
    print(f'  could not reach Mapillary for photo {image_id}, keeping the estimate')
    return None


def main(streets):
    city = json.load(open(CITY))
    report = {r['ad']: r['photos'] for r in json.load(open(REPORT)) if r.get('ad')}
    recipes = json.load(open(RECIPES)) if RECIPES.exists() else {'recipes': {}}
    old_stops = json.load(open(STOPS))['stops'] if STOPS.exists() else []
    poses = {k: v for s in old_stops for k, v in s.get('poses', {}).items()}
    to_world = make_projector(city['meta'])
    token = os.environ.get('MAPILLARY_TOKEN')

    stops = [s for s in old_stops if s['street'] not in streets]
    for street in streets:
        roads = [r for r in city['roads'] if r['n'] == street]
        houses = [b for b in city['buildings']
                  if b.get('a') not in (GARAGE, CANOPY)
                  and b.get('ad', '').split(' ', 1)[-1] == street and b['ad'][0].isdigit()]
        if not roads or not houses:
            sys.exit(f'No numbered buildings or road found for "{street}". Use the full name, like "Shawmut Street".')
        houses.sort(key=lambda b: (int(''.join(c for c in b['ad'].split()[0] if c.isdigit())), b['ad']))

        exact = 0
        for b in houses:
            ad = b['ad']
            short = ad.replace(' Street', ' St').replace(' Avenue', ' Ave')
            photos = report.get(ad) or report.get(short) or []
            cam, look = estimate_camera(b, roads)
            stop = {'ad': ad, 'street': street, 'h': b['h'], 'photos': photos,
                    'cam': cam, 'look': look, 'eye': EYE_M}
            got = {}
            for pid in photos:
                pose = poses.get(pid) or (fetch_pose(pid, token, to_world) if token else None)
                if pose:
                    got[pid] = poses[pid] = pose
            if got:
                stop['poses'] = got
                exact += 1
            stops.append(stop)
            cx, cz = center(b)
            entry = recipes['recipes'].setdefault(
                ad, {'at': [r1(cx), r1(cz)], 'status': 'unreviewed', 'photos': photos})
            entry['photos'] = entry.get('photos') or photos
        print(f'{street}: {len(houses)} buildings, {sum(1 for b in stops if b["street"] == street and b["photos"])} '
              f'with photos, {exact} with exact camera positions')

    def dump(path, head, key, rows):
        """One entry per line, so a change to one house is a one-line diff."""
        body = ',\n'.join('    ' + r for r in rows)
        path.write_text('{\n' + head + f'  "{key}": ' + ('[' if key == 'stops' else '{') + '\n' + body
                        + '\n  ' + (']' if key == 'stops' else '}') + '\n}\n')

    dump(STOPS, '', 'stops', [json.dumps(s) for s in stops])
    dump(RECIPES, '', 'recipes', [f'{json.dumps(k)}: {json.dumps(v)}' for k, v in recipes['recipes'].items()])


if __name__ == '__main__':
    main(sys.argv[1:] or ['Shawmut Street'])
