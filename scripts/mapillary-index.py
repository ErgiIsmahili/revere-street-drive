#!/usr/bin/env python3
"""Index Mapillary street-level images covering the Revere play area.

Build-time only. Results are cached to scripts/.cache/mapillary-index.json.
Requires MAPILLARY_TOKEN in the environment.
"""
import json, os, time, urllib.request, urllib.parse, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / 'scripts' / '.cache'
CACHE.mkdir(parents=True, exist_ok=True)
OUT = CACHE / 'mapillary-index.json'

meta = json.load(open(ROOT / 'src/data/revere-city.json'))['meta']
TOKEN = os.environ['MAPILLARY_TOKEN']
FIELDS = 'id,thumb_1024_url,computed_geometry,geometry,compass_angle,computed_compass_angle,captured_at,is_pano,camera_type'
STEP = 0.0025

def fetch(bbox):
    q = urllib.parse.urlencode({'fields': FIELDS, 'bbox': ','.join(f'{v:.6f}' for v in bbox), 'limit': 2000})
    req = urllib.request.Request(f'https://graph.mapillary.com/images?{q}', headers={'Authorization': f'Bearer {TOKEN}'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r).get('data', [])
        except Exception as e:  # noqa
            print('retry', bbox, e)
            time.sleep(2 + attempt * 3)
    return []

def collect(bbox, depth=0):
    data = fetch(bbox)
    if len(data) >= 2000 and depth < 4:
        x0, y0, x1, y1 = bbox
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        out = []
        for b in ((x0, y0, mx, my), (mx, y0, x1, my), (x0, my, mx, y1), (mx, my, x1, y1)):
            out += collect(b, depth + 1)
        return out
    return data

images = {}
lon = meta['lonMin']
while lon < meta['lonMax']:
    lat = meta['latMin']
    while lat < meta['latMax']:
        for im in collect((lon, lat, min(lon + STEP, meta['lonMax']), min(lat + STEP, meta['latMax']))):
            images[im['id']] = im
        lat += STEP
        time.sleep(0.2)
    lon += STEP
    print(f'lon {lon:.4f}: {len(images)} images')

json.dump(list(images.values()), open(OUT, 'w'))
print('total', len(images), '->', OUT)
