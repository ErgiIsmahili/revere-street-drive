"""Honeycomb grilles as a picture. Modeled ones have more triangles than the rest of a car."""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from kit import unit


def pictures(size=256, bar=0.17, metal='#2b2e32', hole='#020203'):
    """What a honeycomb looks like: its color, and which way it faces. One piece of it, two cells wide and two tall."""
    n = size * 2
    y, x = np.mgrid[0:n, 0:n] / n
    # The picture is as wide as it is tall, so cells are stretched by a little: 2 x 0.866 rows make 1.73, not 2
    u, v = x * 2, y * 2 * 0.8660254
    far = np.full((n, n), 9.0)
    for j in range(-1, 4):
        for i in range(-1, 4):
            dx, dy = np.abs(u - i - (j % 2) * 0.5), np.abs(v - j * 0.8660254)
            far = np.minimum(far, np.maximum(dx, dx * 0.5 + dy * 0.8660254))
    # 0.5 is the middle of a bar
    h = np.clip((far - (0.5 - bar)) / 0.07, 0, 1)
    soft = lambda k: gaussian_filter(np.tile(h, (3, 3)), k)[n:2 * n, n:2 * n]
    k = soft(3)
    normal = unit(np.dstack([(np.roll(k, 1, 1) - np.roll(k, -1, 1)) * 5, (np.roll(k, -1, 0) - np.roll(k, 1, 0)) * 5, np.ones_like(k)]))
    a, b = (np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], float) for c in (hole, metal))
    base = a + (b - a) * soft(1.5)[..., None]
    make = lambda p: Image.fromarray(np.clip(p, 0, 255).astype(np.uint8)).resize((size, size), Image.LANCZOS)
    return make(base), make((normal * 0.5 + 0.5) * 255)


def look(cells):
    """For Car.look(): `cells` side by side over the width that is given to `lay`."""
    base, normal = pictures()
    return dict(base=base, normal=normal, rough=.45, metal=.3, size=256, repeat=(cells / 2, cells / 2))


def lay(m, wide, low):
    """Lays the picture over a surface as seen from the front: `wide` meters from side to side around the middle of the
    car, and as many up from `low`. Cells are as wide as they are tall."""
    m = m.copy()
    m.T = np.c_[0.5 + m.V[:, 0] / wide, 1 - (m.V[:, 1] - low) / wide]
    return m

