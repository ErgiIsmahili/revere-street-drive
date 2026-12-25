"""Wheels made in code, for models whose own are missing or too plain. All turn around X, with the face toward -X.

Everything is drawn from both sides, so which way a surface faces does not matter here.
"""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from kit import Mesh, grid, join, lathe, linear, turn, unit

RUBBER = '#1c1d1f'
# Which part of the tire's picture, from one bead over to the other, is the tread
TREAD = 0.31, 0.69


def tire(radius, width, rim, segments=56):
    """A tire around a rim of radius `rim`, with places in the picture from `tread_pictures`."""
    side = [(0, 0), (0.17, 0.004), (0.33, 0.012), (0.405, 0.035), (0.448, 0.10), (0.478, 0.24), (0.497, 0.42), (0.5, 0.56), (0.488, 0.74), (0.455, 0.90), (0.42, 0.985), (0.40, 1.02)]
    half = np.array([(x * width, radius - d * (radius - rim)) for x, d in side])
    line = np.vstack([half[:0:-1], half * [-1, 1]])
    walk = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    edge = len(half) - 1 - 3, len(half) - 1 + 3
    return ring(line, segments, np.interp(walk, [0, walk[edge[0]], walk[edge[1]], walk[-1]], [0, *TREAD, 1]))


def ring(line, segments, v, crease=50):
    """`lathe`, with places in a picture: once around is 0 to 1 across it, `v` says where each point of the line is."""
    line = np.asarray(line, float)
    a = np.linspace(0, 2 * np.pi, segments + 1)
    d = np.diff(line, axis=0)
    n = unit(np.c_[-d[:, 1], d[:, 0]])
    cos = np.cos(np.radians(crease))
    parts = []
    for i in range(len(line) - 1):
        first = unit(n[i] + n[i - 1]) if i and n[i] @ n[i - 1] > cos else n[i]
        last = unit(n[i] + n[i + 1]) if i + 1 < len(n) and n[i] @ n[i + 1] > cos else n[i]
        spin = lambda x, r: np.stack([np.full(len(a), x), r * np.cos(a), r * np.sin(a)], 1)
        g = grid([spin(*line[i]), spin(*line[i + 1])], [spin(*first), spin(*last)])
        g.T = np.vstack([np.c_[a / (2 * np.pi), np.full(len(a), v[k])] for k in (i, i + 1)])
        parts.append(g.right_side_out())
    return join(parts)


def tread_pictures(size=256):
    """What a tire's surface looks like: its color, and which way it faces. One piece of it, repeated all around."""
    y, x = np.mgrid[0:size, 0:size] / size
    a, b = TREAD
    t = (y - a) / (b - a)      # 0 to 1 across the tread
    on = (t > 0) & (t < 1)
    h = np.ones((size, size))
    for c, w in ((0.24, 0.022), (0.42, 0.018), (0.58, 0.018), (0.76, 0.022)):
        h[on & (np.abs(t - c) < w)] = 0
    # Cuts across the blocks: slanted in the middle, straighter at the shoulders
    cut = lambda count, slant, shift: np.abs((x * count + slant * t + shift) % 1 - 0.5)
    outer = on & ((t < 0.22) | (t > 0.78))
    h[outer & (cut(2, 0.6, 0) < 0.06)] = 0
    h[outer & (cut(4, 0.6, 0.25) < 0.03)] = 0.4
    h[on & (t > 0.26) & (t < 0.74) & (cut(2, 2.2, 0.2) < 0.05)] = 0.15
    # Fine rings on the sidewalls
    s = np.where(y < a, y / a, (1 - y) / (1 - b))
    h[~on & (np.abs((s * 9) % 1 - 0.5) < 0.12) & (s > 0.25) & (s < 0.75)] = 0.82
    soft = lambda k: gaussian_filter(np.tile(h, (1, 3)), k)[:, size:2 * size]
    k = soft(1.1)
    n = unit(np.dstack([(np.roll(k, 1, 1) - np.roll(k, -1, 1)) * 1.6, np.gradient(k, axis=0) * 3.2, np.ones_like(k)]))
    rubber = np.array([int(RUBBER[i:i + 2], 16) for i in (1, 3, 5)])
    base = rubber * (0.25 + 0.75 * soft(1.6))[..., None] ** 0.6 * np.where(on, 1.12, 1)[..., None]
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)), Image.fromarray(np.round((n * 0.5 + 0.5) * 255).astype(np.uint8))


def spoke(path, widths, face=0.72, back=1.1, chamfer=0.006, deep=0.04, color='#c8cbd0', dark='#26282b'):
    """A bar along points (x, radius, angle). Its flat face is `face` times as wide as the bar, its open back `back` times."""
    x, r, a = np.asarray(path, float).T
    w = np.asarray(widths, float)
    C = np.stack([x, r * np.cos(a), r * np.sin(a)], 1)
    side = unit(np.cross([1.0, 0, 0], unit(np.gradient(C, axis=0))))
    edges = [C + side * (k * w / 2)[:, None] + [e, 0, 0] for k, e in ((-back, deep), (-1, chamfer), (-face, 0), (face, 0), (1, chamfer), (back, deep))]
    return join([grid(np.stack([edges[i], edges[i + 1]], 1), color=linear(color if i == 2 else dark)).shade(30) for i in range(5)])


def flares(r, first, last, base, hub=0.9, rim=1.0, over=0.016):
    """A spoke's width along its length: wider where it grows out of the hub and into the rim."""
    return base * (1 + hub * np.exp((first - r) / over) + rim * np.exp((r - last) / over))


def around(mesh, count, first=0.0):
    return join([mesh.moved(turn('x', first + 360 * k / count)) for k in range(count)])


def bolts(count, radius, x, size=0.0095, color='#9a9da2'):
    """Six-sided nuts in a circle."""
    return around(lathe([(x, 0.0005), (x, size), (x + 0.014, size)], 6, linear(color), 20).at(0, radius, 0), count)


def barrel(rim, front, back, color='#3a3c40', lip='#c8cbd0', segments=56):
    """The rim's inside, from its outer lip at x = `front` to its back."""
    edge = [(front + 0.030, rim + 0.004), (front + 0.004, rim + 0.006), (front, rim + 0.002), (front, rim - 0.004), (front + 0.006, rim - 0.010)]
    well = [edge[-1], (front + 0.05, rim - 0.016), (front + 0.09, rim - 0.030), (back, rim - 0.030)]
    return [lathe(edge, segments, linear(lip), 40), lathe(well, segments, linear(color), 40)]


def rally(rim, front, slots=5, color='#aeb3b9', chrome='#d9dde1'):
    """The steel wheel of old vans and trucks: a bright ring and cap around a silver dish with slots."""
    dish = [(front + .020, rim - .026), (front + .036, rim - .034), (front + .028, rim - .080), (front + .016, .078), (front + .024, .058)]
    ring_ = [(front + .030, rim + .004), (front + .006, rim + .008), (front, rim + .003), (front + .003, rim - .010), (front + .020, rim - .026)]
    cap = [(front - .022, .001), (front - .021, .016), (front - .014, .030), (front - .010, .038), (front + .010, .044), (front + .024, .050)]
    middle, a = rim - .057, np.linspace(0, 2 * np.pi, 16, endpoint=False)
    lay = lambda r: np.interp(r, [p[1] for p in dish[::-1]], [p[0] for p in dish[::-1]]) - .002
    holes = []
    for wide, tall, tone in ((.034, .0165, '#d0d4d8'), (.029, .0125, '#060708')):
        # Their rim, pressed out a little, and the dark behind it
        r, t = middle + tall * np.sin(a), wide * np.cos(a) / middle
        rows = np.stack([lay(r) - (.001 if tone == '#060708' else 0), r * np.cos(t), r * np.sin(t)], 1)
        holes.append(around(Mesh(np.vstack([rows.mean(0), rows]), [(0, k + 1, (k + 1) % 16 + 1) for k in range(16)], color_of(tone, 17)[0], color_of(tone, 17)[1]), slots))
    return join([lathe(ring_, 48, linear(chrome), 50), lathe(dish, 40, linear(color), 50), lathe(cap, 24, linear(chrome), 40), bolts(slots, .064, front + .008, .009, '#c9cdd2'), *holes])


def color_of(tone, count):
    """Normals toward the outside and one color, for a flat patch."""
    return np.tile([-1.0, 0, 0], (count, 1)), linear(tone)


def brake(radius, x, hat=0.09, color='#85878b', segments=40):
    """A disc with its hat."""
    return lathe([(x + 0.02, radius), (x, radius), (x, hat + 0.012), (x - 0.03, hat), (x - 0.03, 0.02)], segments, linear(color), 30)


def shutter(radius, x, color='#0b0c0d', segments=32):
    """A dark plate that hides what lies behind the wheel."""
    return lathe([(x, 0.001), (x, radius)], segments, linear(color))
