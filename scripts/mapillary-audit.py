#!/usr/bin/env python3
"""Audit Revere house siding colors from Mapillary street-level photos.

Build-time only (zero runtime API calls). For every residential building:
  1. find nearby Mapillary photos that look at its street-facing wall,
  2. project the wall into the photo (pinhole for perspective, equirect for panos),
  3. sample the wall band 1.8 m .. 6 m above ground, reject sky / foliage / shadow /
     road pixels, and take the dominant color cluster,
  4. combine up to 3 photos per house (median) and bake `wc` (wall color hex)
     and `ms` (Mapillary image id used, for credit/audit) into revere-city.json.

Photo thumbnails are cached in scripts/.cache/img/ so reruns never re-download.
Image thumbnails come from the Mapillary CDN (CC BY-SA 4.0, © Mapillary contributors).
"""
import json, math, os, pathlib, sys, time, urllib.request, colorsys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / 'scripts' / '.cache'
IMG_DIR = CACHE / 'img'
IMG_DIR.mkdir(parents=True, exist_ok=True)
CITY_PATH = ROOT / 'src/data/revere-city.json'

city = json.load(open(CITY_PATH))
meta = city['meta']
R = 6378137.0
CMX = (meta['minMercX'] + meta['maxMercX']) / 2
CMY = (meta['minMercY'] + meta['maxMercY']) / 2
COS = math.cos(math.radians(meta['centerLat']))

def to_world(lon, lat):
    mx = math.radians(lon) * R
    my = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R
    return (mx - CMX) * COS, -(my - CMY) * COS

# ---------- images ----------
raw = json.load(open(CACHE / 'mapillary-index.json'))
imgs = []
for im in raw:
    g = im.get('computed_geometry') or im.get('geometry')
    ang = im.get('computed_compass_angle', im.get('compass_angle'))
    if not g or ang is None or not im.get('thumb_1024_url'):
        continue
    x, z = to_world(*g['coordinates'][:2])
    pano = bool(im.get('is_pano')) or im.get('camera_type') in ('spherical', 'equirectangular')
    imgs.append({'id': im['id'], 'x': x, 'z': z, 'ang': float(ang), 'pano': pano,
                 'url': im['thumb_1024_url'], 't': im.get('captured_at', 0)})
print('usable images', len(imgs))
IX = np.array([i['x'] for i in imgs]); IZ = np.array([i['z'] for i in imgs])

CAM_H = 2.3          # typical car-mounted / handheld camera height (m)
HFOV = math.radians(66)  # typical dash/phone horizontal FOV when focal unknown
TINT_ARCH = {2, 3, 4}    # triple-deckers, colonials/2-fams, capes/ranches

def bearing(dx, dz):
    return math.degrees(math.atan2(dx, -dz)) % 360

def rel_angle(a, b):
    return (a - b + 540) % 360 - 180

def front_edge(b):
    pts = b['p']; n = len(pts)
    area = sum(pts[i][0] * pts[(i+1) % n][1] - pts[(i+1) % n][0] * pts[i][1] for i in range(n))
    if area < 0: pts = pts[::-1]
    fx, fz = (math.sin(b['f']), math.cos(b['f'])) if 'f' in b else (0, 1)
    best, bs = None, -1e9
    for i in range(n):
        a, c = pts[i], pts[(i+1) % n]
        dx, dz = c[0]-a[0], c[1]-a[1]; L = math.hypot(dx, dz)
        if L < 3.2: continue
        nx, nz = dz/L, -dx/L
        s = (nx*fx + nz*fz) * 10 + min(L, 14) * .25
        if s > bs: bs, best = s, (a, c, nx, nz, L)
    return best

# ---------- plan: which image views which house ----------
plan = {}   # image id -> list of (building index, sampling spec)
house_imgs = {}
for bi, b in enumerate(city['buildings']):
    if b.get('a', 3) not in TINT_ARCH:
        continue
    fe = front_edge(b)
    if not fe: continue
    a, c, nx, nz, L = fe
    mx, mz = (a[0]+c[0])/2, (a[1]+c[1])/2
    d2 = (IX-mx)**2 + (IZ-mz)**2
    cand = np.where(d2 < 34**2)[0]
    scored = []
    for k in cand:
        im = imgs[k]
        vx, vz = im['x']-mx, im['z']-mz
        d = math.hypot(vx, vz)
        if d < 5 or d > 34: continue
        if (vx*nx + vz*nz) / d < 0.35: continue          # camera must be in front of the facade
        # wall endpoints shrunk 18% to avoid neighbors
        e0 = (a[0] + (c[0]-a[0])*.18, a[1] + (c[1]-a[1])*.18)
        e1 = (a[0] + (c[0]-a[0])*.82, a[1] + (c[1]-a[1])*.82)
        b0 = rel_angle(bearing(e0[0]-im['x'], e0[1]-im['z']), im['ang'])
        b1 = rel_angle(bearing(e1[0]-im['x'], e1[1]-im['z']), im['ang'])
        bm = rel_angle(bearing(mx-im['x'], mz-im['z']), im['ang'])
        lim = 179 if im['pano'] else math.degrees(HFOV/2) - 4
        if abs(b0) > lim or abs(b1) > lim or abs(b1-b0) > 300: continue
        span = abs(b1-b0)
        if span < 4: continue
        head_on = (vx*nx + vz*nz) / d
        score = head_on * 2 - d / 15 + (0.4 if not im['pano'] else 0) + (im['t'] or 0) / 1e13 * 0.2
        scored.append((score, k, {'b0': b0, 'b1': b1, 'd': max(d*head_on, 4), 'h': b['h'], 'pano': im['pano']}))
    scored.sort(key=lambda s: -s[0])
    for _, k, spec in scored[:3]:
        plan.setdefault(k, []).append((bi, spec))
        house_imgs.setdefault(bi, []).append(k)
print('houses with candidate photos', len(house_imgs), 'images needed', len(plan))

# ---------- download ----------
def download(k):
    p = IMG_DIR / f"{imgs[k]['id']}.jpg"
    if p.exists() and p.stat().st_size > 1000: return True
    for attempt in range(3):
        try:
            with urllib.request.urlopen(imgs[k]['url'], timeout=40) as r:
                p.write_bytes(r.read())
            return True
        except Exception:
            time.sleep(1 + attempt * 2)
    return False

t0 = time.time()
with ThreadPoolExecutor(12) as ex:
    ok = list(ex.map(download, plan.keys()))
print(f'downloaded {sum(ok)}/{len(ok)} in {time.time()-t0:.0f}s')

# ---------- sampling ----------
def sample(arr, spec):
    H, W, _ = arr.shape
    if spec['pano']:
        def col(rel): return (rel / 360 + 0.5) * W
        f_v = H / math.pi
        def row(Y, d): return H/2 - f_v * math.atan2(Y - CAM_H, d)
    else:
        f = (W / 2) / math.tan(HFOV / 2)
        def col(rel): return W/2 + f * math.tan(math.radians(rel))
        def row(Y, d): return H/2 - f * (Y - CAM_H) / d
    x0, x1 = sorted((col(spec['b0']), col(spec['b1'])))
    top = min(spec['h'] - 0.6, 6.5)
    if top < 2.4: top = min(spec['h'], 3.0)
    y0, y1 = row(top, spec['d']), row(1.8, spec['d'])
    x0, x1 = int(max(0, x0)), int(min(W, x1)); y0, y1 = int(max(0, y0)), int(min(H, y1))
    if x1 - x0 < 6 or y1 - y0 < 6: return None
    px = arr[y0:y1, x0:x1].reshape(-1, 3).astype(np.float32) / 255
    r, g, bl = px[:, 0], px[:, 1], px[:, 2]
    mx = px.max(1); mn = px.min(1); sat = (mx - mn) / (mx + 1e-4)
    veg = (g > r * 1.06) & (g > bl * 1.04) & (sat > 0.16)            # trees, lawns, hedges
    sky = (bl > r * 1.08) & (mx > 0.62) & (sat < 0.45)               # sky between houses
    dark = mx < 0.22                                                  # shadow, windows, tires
    keep = ~(veg | sky | dark)
    frac = keep.mean()
    if frac < 0.35: return None
    px = px[keep]
    # dominant cluster: coarse 3D histogram (8 bins/channel), take heaviest bin + neighbors
    q = np.clip((px * 8).astype(int), 0, 7)
    key = q[:, 0] * 64 + q[:, 1] * 8 + q[:, 2]
    counts = np.bincount(key, minlength=512)
    top_bin = counts.argmax()
    tb = np.array([top_bin // 64, (top_bin // 8) % 8, top_bin % 8])
    near = np.abs(q - tb).max(1) <= 1
    dom = px[near]
    share = len(dom) / len(px)
    if share < 0.3: return None
    return np.median(dom, axis=0), frac * share, (x0, y0, x1, y1)

def white_balance(arr, pano):
    """360 cameras often shoot with a strong blue cast. Use the neutral street band
    (asphalt / sidewalks just below the horizon) as a gray reference."""
    H, W, _ = arr.shape
    band = arr[int(H * (0.53 if pano else 0.72)):int(H * (0.63 if pano else 0.92)),
               int(W * (0.0 if pano else 0.2)):int(W * (1.0 if pano else 0.8))].reshape(-1, 3).astype(np.float32)
    bmx = band.max(1); bmn = band.min(1)
    neutral = band[((bmx - bmn) / (bmx + 1) < 0.3) & (bmx > 40) & (bmx < 235)]
    if len(neutral) > 200:
        ref = np.median(neutral, axis=0)
        gains = np.clip(ref.mean() / np.maximum(ref, 1), 0.6, 1.7)
        arr = np.clip(arr.astype(np.float32) * gains, 0, 255).astype(np.uint8)
    return arr

def load_balanced(k):
    return white_balance(np.asarray(Image.open(IMG_DIR / f"{imgs[k]['id']}.jpg").convert('RGB')), imgs[k]['pano'])

results = {}
for k, items in plan.items():
    try:
        arr = load_balanced(k)
    except Exception:
        continue
    for bi, spec in items:
        s = sample(arr, spec)
        if s: results.setdefault(bi, []).append((s[0], s[1], k, s[2]))

def finalize(rgb, cast, v_gain):
    # Remove the dataset-wide color cast (most 360 rigs shoot cool/blue), then lift exposure
    # so the median house reads as sunlit siding instead of shaded siding.
    rgb = np.clip(np.asarray(rgb) - cast, 0, 1)
    h, s, v = colorsys.rgb_to_hsv(*[float(x) for x in rgb])
    v = min(0.95, max(0.3, v * v_gain))
    s = min(s * 1.1, 0.6)
    if 0.52 < h < 0.72:  # residual sky-blue cast on pale siding: mostly white/gray houses
        s = min(s, 0.1 if v > 0.78 else 0.22)
    r, g, b = colorsys.hsv_to_rgb(h, s, v)
    return (int(r*255) << 16) | (int(g*255) << 8) | int(b*255)

audited = 0
report = []
for b in city['buildings']:
    b.pop('wc', None); b.pop('ms', None)
meds = {}
for bi, rs in results.items():
    rs.sort(key=lambda r: -r[1])
    cols = np.array([r[0] for r in rs[:3]])
    # if photos disagree a lot, keep only the best one
    meds[bi] = np.median(cols, axis=0) if len(cols) >= 2 and np.abs(cols - cols.mean(0)).max() < 0.18 else cols[0]
allc = np.array(list(meds.values()))
# Gray-world over the whole town: the median house's chroma offset is treated as camera cast.
cast = np.median(allc - allc.mean(1, keepdims=True), axis=0)
v_gain = 0.8 / max(0.2, float(np.median((allc - cast).max(1))))
print('cast', np.round(cast, 3), 'v_gain', round(v_gain, 2))
for bi, med in meds.items():
    b = city['buildings'][bi]
    b['wc'] = finalize(med, cast, v_gain)
    report.append({'ad': b.get('ad'), 'wc': f"#{b['wc']:06x}", 'photos': [imgs[r[2]]['id'] for r in results[bi][:3]]})
    audited += 1

residential = sum(1 for b in city['buildings'] if b.get('a', 3) in TINT_ARCH)
print(f'audited {audited} / {residential} residential houses ({audited*100/max(1,residential):.0f}%), '
      f'{residential-audited} keep MassGIS-based styling')
if '--debug' in sys.argv:
    from PIL import ImageDraw
    import random
    random.seed(7)
    picks = random.sample(list(results.keys()), 16)
    sheet = Image.new('RGB', (4 * 400, 4 * 330), 'white')
    for n, bi in enumerate(picks):
        best = max(results[bi], key=lambda r: r[1])
        im = Image.fromarray(load_balanced(best[2]))
        d = ImageDraw.Draw(im)
        d.rectangle(best[3], outline=(255, 0, 255), width=5)
        x0, y0, x1, y1 = best[3]; cxm, cym = (x0 + x1) / 2, (y0 + y1) / 2
        hw = max(x1 - x0, (y1 - y0) * 1.5) * 1.1; hh = hw / 1.48
        im = im.crop((int(cxm - hw), int(cym - hh), int(cxm + hw), int(cym + hh))).resize((400, 270))
        tile = Image.new('RGB', (400, 330), 'white'); tile.paste(im, (0, 0))
        wc = city['buildings'][bi]['wc']
        ImageDraw.Draw(tile).rectangle((0, 272, 400, 330), fill=((wc >> 16) & 255, (wc >> 8) & 255, wc & 255))
        ImageDraw.Draw(tile).text((6, 278), str(city['buildings'][bi].get('ad', '')), fill=(0, 0, 0))
        sheet.paste(tile, ((n % 4) * 400, (n // 4) * 330))
    sheet.save(CACHE / 'audit-sheet.jpg', quality=85)
    print('debug sheet', CACHE / 'audit-sheet.jpg')
if '--dry' not in sys.argv:
    json.dump(city, open(CITY_PATH, 'w'), separators=(',', ':'))
    print('wrote', CITY_PATH)
    json.dump(report, open(ROOT / 'scripts' / 'mapillary-audit-report.json', 'w'), indent=0)
