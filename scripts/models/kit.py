"""Tools for turning a car model into a file for the garage: reading, cutting, simplifying and packing.

The layout of the files is described at the top of src/game/garageCars.ts. Meters, the nose toward -Z, left is -X.
Needs gcc and the Python packages numpy, scipy and pillow.
"""
import ctypes as C, io, json, os, struct, subprocess, tempfile
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
GARAGE = os.path.join(REPO, 'public/models/garage/')


def compiled(name, *sources):
    lib = os.path.join(tempfile.gettempdir(), f'revere-{name}-{os.getuid()}.so')
    if not os.path.exists(lib) or any(os.path.getmtime(s) > os.path.getmtime(lib) for s in sources):
        subprocess.run(['gcc', '-O3', '-march=native', '-ffast-math', '-shared', '-fPIC', *sources, '-o', lib, '-lm'], check=True)
    return C.CDLL(lib)


FAST = compiled('models-mesh', os.path.join(HERE, 'mesh.c'))
CODEC = compiled('models-codec', os.path.join(REPO, 'scripts/people/codec.c'))
FAST.simplify.argtypes = [C.c_void_p] * 3 + [C.c_int, C.c_double, C.c_int, C.c_void_p, C.c_int, C.c_int, C.c_double]
ptr = lambda a: a.ctypes.data_as(C.c_void_p)


# ---------------------------------------------------------------- meshes

class Mesh:
    """Triangles I over corners with a place V, a normal N, a color C (linear, 0 to 1) and a texture place T."""

    def __init__(self, V, I, N=None, C=None, T=None, name=''):
        self.V = np.asarray(V, float).reshape(-1, 3)
        self.I = np.asarray(I, np.int64).reshape(-1, 3)
        self.N = np.asarray(N, float).reshape(-1, 3) if N is not None else None
        self.C = np.broadcast_to(np.asarray(C, float), (len(self.V), 3)).copy() if C is not None else None
        self.T = np.asarray(T, float).reshape(-1, 2) if T is not None else None
        self.name = name
        if self.N is None:
            self.shade()

    def __len__(self):
        return len(self.I)

    def copy(self):
        return Mesh(self.V.copy(), self.I.copy(), self.N.copy(), None if self.C is None else self.C.copy(), None if self.T is None else self.T.copy(), self.name)

    @property
    def box(self):
        return self.V.min(0), self.V.max(0)

    def corners(self):
        """The places of each triangle's three corners."""
        return self.V[self.I]

    def flat(self):
        """The normal of each triangle, as long as its area."""
        p = self.corners()
        return np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]) / 2

    def colored(self, color):
        """The same in one color, given as '#rrggbb' or linear numbers."""
        m = self.copy()
        m.C = np.broadcast_to(linear(color), (len(m.V), 3)).copy()
        return m

    def moved(self, M):
        """Turned, scaled and moved by a 4 x 4 matrix. Mirrored ones stay right side out."""
        m = self.copy()
        M = np.asarray(M, float)
        m.V = m.V @ M[:3, :3].T + M[:3, 3]
        n = m.N @ np.linalg.inv(M[:3, :3])
        m.N = unit(n)
        if np.linalg.det(M[:3, :3]) < 0:
            m.I = m.I[:, ::-1].copy()
        return m

    def at(self, x=0, y=0, z=0):
        return self.moved(place(x, y, z))

    def only(self, keep):
        """The triangles for which `keep` is true, without the corners nobody needs any more."""
        I = self.I[np.asarray(keep)]
        used, I = np.unique(I, return_inverse=True)
        pick = lambda a: None if a is None else a[used]
        return Mesh(self.V[used], I.reshape(-1, 3), self.N[used], pick(self.C), pick(self.T), self.name)

    def middles(self):
        return self.corners().mean(1)

    def shade(self, crease=40):
        """Works the normals out again: smooth, but for edges sharper than `crease` degrees. Large triangles count for
        more, so that a flat panel stays flat up to its rounded edge."""
        self.I = self.I[np.linalg.norm(self.flat(), axis=1) > 1e-14]
        n = len(self.I)
        spot = same_place(self.V)[self.I]
        flat = self.flat()
        dirs = unit(flat)
        p = self.corners()
        angle = np.stack([np.arccos(np.clip((unit(p[:, (k + 1) % 3] - p[:, k]) * unit(p[:, (k + 2) % 3] - p[:, k])).sum(1), -1, 1)) for k in range(3)], 1)
        # Corners count as one where the triangles on both sides of an edge are nearly level
        first = np.concatenate([np.arange(n) * 3 + k for k in range(3)])
        second = np.concatenate([np.arange(n) * 3 + (k + 1) % 3 for k in range(3)])
        a, b = spot.reshape(-1)[first], spot.reshape(-1)[second]
        swap = a > b
        first, second = np.where(swap, second, first), np.where(swap, first, second)
        order = np.lexsort((np.maximum(a, b), np.minimum(a, b)))
        first, second, low, high = first[order], second[order], np.minimum(a, b)[order], np.maximum(a, b)[order]
        level = (low[1:] == low[:-1]) & (high[1:] == high[:-1]) & ((dirs[first[1:] // 3] * dirs[first[:-1] // 3]).sum(1) > np.cos(np.radians(crease)))
        u, v = np.r_[first[1:][level], second[1:][level]], np.r_[first[:-1][level], second[:-1][level]]
        group = connected_components(coo_matrix((np.ones(len(u)), (u, v)), (n * 3, n * 3)), directed=False)[1]
        total = np.zeros((group.max() + 1 if n else 0, 3))
        np.add.at(total, group, np.repeat(flat, 3, 0) * angle.reshape(-1, 1))
        keep = self.I.reshape(-1)
        self.V, self.N = self.V[keep], unit(total[group])
        self.C = None if self.C is None else self.C[keep]
        self.T = None if self.T is None else self.T[keep]
        self.I = np.arange(len(keep)).reshape(-1, 3)
        return self.welded()

    def welded(self, eps=1e-5):
        """Corners that are the same in every way become one. Triangles that lose their area or lie on another go."""
        rows = [np.round(self.V / eps), np.round(self.N * 200)]
        if self.C is not None: rows.append(np.round(self.C * 512))
        if self.T is not None: rows.append(np.round(self.T * 8192))
        _, first, to = np.unique(np.hstack(rows), axis=0, return_index=True, return_inverse=True)
        self.I = to.reshape(-1)[self.I]
        self.V, self.N = self.V[first], self.N[first]
        self.C = None if self.C is None else self.C[first]
        self.T = None if self.T is None else self.T[first]
        spot = np.sort(same_place(self.V)[self.I], 1)
        once = np.zeros(len(spot), bool)
        if len(spot): once[np.unique(spot, axis=0, return_index=True)[1]] = True
        self.I = self.I[once & (spot[:, 0] != spot[:, 1]) & (spot[:, 1] != spot[:, 2])]
        return self

    def snapped(self, size=0.0007):
        """Without details smaller than `size`: corners that close become one. Normals have to be worked out again after this."""
        m = self.copy()
        for shift in (0, 0.5):
            to = np.unique(np.floor(m.V / size + shift).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)
            sums = np.zeros((to.max() + 1, 3))
            np.add.at(sums, to, m.V)
            m.V = (sums / np.bincount(to)[:, None])[to]
        return m.welded()

    def pieces(self):
        """Which connected piece each triangle belongs to."""
        s = same_place(self.V)[self.I]
        n = s.max() + 1 if len(s) else 0
        g = coo_matrix((np.ones(len(s) * 2), (np.r_[s[:, 0], s[:, 1]], np.r_[s[:, 1], s[:, 2]])), (n, n))
        return connected_components(g, directed=False)[1][s[:, 0]]

    def simpler(self, target, limit=0.004, shade=0.012):
        """At most `target` triangles, if that can be had without moving the surface by more than `limit` meters.
        `shade` says how many meters a normal that points one whole unit elsewhere is as bad as."""
        if len(self.I) <= target:
            return self
        m = self.copy().welded()
        attr = [m.N * shade] + [a * shade * k for a, k in ((m.C, 1), (m.T, 4)) if a is not None]
        return m._simpler(np.hstack(attr), target, limit, shade)

    def plainer(self, target, limit=0.004, crease=45):
        """Like `simpler`, but only the shape counts, and normals are worked out from the result. For parts in one color
        whose own normals are poor or cut into pieces."""
        if len(self.I) <= target:
            return self
        m = Mesh(self.V, self.I, np.tile([0, 0, 1.0], (len(self.V), 1)), name=self.name).welded()
        m = m._simpler(np.zeros((len(m.V), 0)), target, limit).shade(crease)
        if self.C is not None: m.C = np.tile(self.C[0], (len(m.V), 1))
        return m

    def _simpler(self, attr, target, limit, shade=0):
        V, attr = np.ascontiguousarray(self.V, np.float32), np.ascontiguousarray(attr, np.float32)
        I, spot = np.ascontiguousarray(self.I, np.uint32).copy(), same_place(self.V).astype(np.int32)
        n = FAST.simplify(ptr(V), ptr(spot), ptr(attr), attr.shape[1], shade * 2, len(V), ptr(I), len(I), int(target), limit)
        self.I = I[:n].astype(np.int64)
        self.welded()
        return self.only(np.ones(len(self.I), bool))

    def split(self, normal, offset):
        """The same surface, with the triangles across a plane divided along it."""
        d = self.V @ np.asarray(normal, float) - offset
        d[np.abs(d) < 1e-6] = 0
        s = d[self.I]
        across = (s > 0).any(1) & (s < 0).any(1)
        if not across.any(): return self
        rows, I = [], []      # each new corner lies between two old ones
        for tri, dist in zip(self.I[across], s[across]):
            above, below = [], []
            for k in range(3):
                a, b, da, db = tri[k], tri[(k + 1) % 3], dist[k], dist[(k + 1) % 3]
                if da >= 0: above.append((a, a, 0.0))
                if da <= 0: below.append((a, a, 0.0))
                if da * db < 0:
                    # Worked out the same way from both sides of an edge
                    c = (a, b, da / (da - db)) if a < b else (b, a, db / (db - da))
                    above.append(c)
                    below.append(c)
            for poly in (above, below):
                n = len(rows)
                rows += poly
                I += [(n, n + k, n + k + 1) for k in range(1, len(poly) - 1)]
        a, b, t = np.array([r[0] for r in rows]), np.array([r[1] for r in rows]), np.array([r[2] for r in rows])[:, None]
        mix = lambda v: None if v is None else v[a] * (1 - t) + v[b] * t
        return join([self.only(~across), Mesh(mix(self.V), I, unit(mix(self.N)), mix(self.C), mix(self.T), self.name)]).welded(1e-6)

    def cut(self, normal, offset):
        """What lies on the side of a plane its normal points to."""
        m = self.split(normal, offset)
        return m.only(m.middles() @ np.asarray(normal, float) > offset)

    def cut_out(self, outline, axes):
        """Cuts a hole through it: what is left, and what was in the hole. `outline` is convex, in the two `axes`, seen
        along the third."""
        P = np.asarray(outline, float)
        turn = np.roll(P, -1, 0) - P
        if (P[:, 0] * np.roll(P[:, 1], -1) - P[:, 1] * np.roll(P[:, 0], -1)).sum() < 0: turn = -turn
        # Only what is near needs dividing
        c = self.corners()[..., list(axes)]
        near = ((c.max(1) > P.min(0)) & (c.min(1) < P.max(0))).all(1)
        m, rest = self.only(near), self.only(~near)
        inside = np.ones(len(m.I), bool)
        planes = []
        for p, t in zip(P, turn):
            n = np.zeros(3)
            n[axes[0]], n[axes[1]] = -t[1], t[0]
            n = unit(n)
            planes.append((n, n[axes[0]] * p[0] + n[axes[1]] * p[1]))
            m = m.split(*planes[-1])
        mid = m.middles()
        inside = np.all([mid @ n > d for n, d in planes], 0) if len(m.I) else np.zeros(0, bool)
        return join([rest, m.only(~inside)]).welded(1e-6), m.only(inside)

    def depth(self, x, y, facing=-1):
        """Where the outermost surface is at (x, y), as seen from the front (-1) or the back (1): z, or nan next to it."""
        p = self.corners()
        a, b, c = p[:, 0], p[:, 1], p[:, 2]
        area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
        area = np.where(np.abs(area) < 1e-12, np.nan, area)
        out = []
        for px, py in np.stack(np.broadcast_arrays(x, y), -1).reshape(-1, 2):
            u = ((px - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (py - a[:, 1])) / area
            v = ((b[:, 0] - a[:, 0]) * (py - a[:, 1]) - (px - a[:, 0]) * (b[:, 1] - a[:, 1])) / area
            z = (a[:, 2] + u * (b[:, 2] - a[:, 2]) + v * (c[:, 2] - a[:, 2]))[(u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9)]
            out.append(np.nan if not len(z) else z.max() if facing > 0 else z.min())
        return np.array(out).reshape(np.broadcast(x, y).shape)

    def colors_in(self, picture):
        """The average color of each triangle in a picture (rows x columns x channels)."""
        h, w = picture.shape[:2]
        spots = np.array([[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]]) / np.array([[3], [6], [6], [6]])
        uv = np.einsum('sk,tkc->tsc', spots, self.T[self.I])
        return picture[np.clip((uv[..., 1] % 1 * h).astype(int), 0, h - 1), np.clip((uv[..., 0] % 1 * w).astype(int), 0, w - 1)].mean(1)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-20)


def same_place(V, eps=1e-5):
    if not len(V): return np.zeros(0, int)
    return np.unique(np.round(V / eps).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)


def place(x=0, y=0, z=0, scale=1):
    M = np.eye(4)
    M[:3, :3] *= scale
    M[:3, 3] = x, y, z
    return M


def turn(axis, degrees):
    a = np.radians(degrees)
    c, s = np.cos(a), np.sin(a)
    M = np.eye(4)
    i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axis]
    M[i, i] = M[j, j] = c
    M[i, j], M[j, i] = -s, s
    return M


MIRROR = np.diag([-1.0, 1, 1, 1])


def join(meshes):
    """One mesh out of several. Those without a color become white, if others have one."""
    meshes = [m for m in meshes if len(m.I)]
    if not meshes: return Mesh(np.zeros((0, 3)), np.zeros((0, 3), int), np.zeros((0, 3)))
    at = np.cumsum([0] + [len(m.V) for m in meshes])
    some = lambda name, blank: None if all(getattr(m, name) is None for m in meshes) else np.vstack([getattr(m, name) if getattr(m, name) is not None else blank(len(m.V)) for m in meshes])
    return Mesh(np.vstack([m.V for m in meshes]), np.vstack([m.I + o for m, o in zip(meshes, at)]), np.vstack([m.N for m in meshes]),
                some('C', lambda n: np.ones((n, 3))), some('T', lambda n: np.zeros((n, 2))), meshes[0].name)


def linear(color):
    """A color as light adds up, from '#rrggbb' as a screen shows it. Numbers pass through."""
    if not isinstance(color, str): return np.asarray(color, float)
    c = np.array([int(color[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# ---------------------------------------------------------------- shapes

def rounded(corners, radius, steps=5):
    """The outline of a convex shape with its corners rounded off."""
    P, out = np.asarray(corners, float), []
    for before, p, after in zip(np.roll(P, 1, 0), P, np.roll(P, -1, 0)):
        a, b = unit(before - p), unit(after - p)
        half = np.arccos(np.clip(a @ b, -1, 1)) / 2
        middle = p + unit(a + b) * radius / np.sin(half)
        from_, to = p + a * radius / np.tan(half) - middle, p + b * radius / np.tan(half) - middle
        for t in np.linspace(0, 1, steps + 1):
            out.append(middle + unit(from_ * (1 - t) + to * t) * radius)
    return np.array(out)


def grid(points, normals=None, closed=False, color=None):
    """A surface over rows and columns of points."""
    P = np.asarray(points, float)
    r, c = P.shape[:2]
    a = np.arange(r * c).reshape(r, c)
    if closed: a = np.c_[a, a[:, :1]]
    q = np.stack([a[:-1, :-1], a[:-1, 1:], a[1:, 1:], a[1:, :-1]], -1).reshape(-1, 4)
    return Mesh(P.reshape(-1, 3), np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]), None if normals is None else np.asarray(normals).reshape(-1, 3), color)


def lathe(profile, segments=48, color=None, crease=35):
    """Turns a line of (x, radius) around the X axis, as for a wheel. The outside is to the left of the line."""
    a = np.linspace(0, 2 * np.pi, segments, endpoint=False)
    P = np.array([[(x, r * np.cos(t), r * np.sin(t)) for t in a] for x, r in profile])
    m = grid(P, closed=True, color=color)
    return m.shade(crease)


def tube(path, radius, sides=8, closed=False, color=None, flat=1.0):
    """A round bar along a line of points. `flat` below 1 squashes it along its first cross direction."""
    P = np.asarray(path, float)
    d = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)) if closed else unit(np.gradient(P, axis=0))
    up = np.array([0, 1, 0.0]) if abs(d[0][1]) < 0.9 else np.array([1, 0, 0.0])
    rows, norms = [], []
    side = unit(np.cross(d[0], up))
    for p, t in zip(P, d):
        side = unit(side - t * (side @ t))
        other = np.cross(t, side)
        a = np.linspace(0, 2 * np.pi, sides, endpoint=False)[:, None]
        n = np.cos(a) * other * flat + np.sin(a) * side
        rows.append(p + n * radius)
        norms.append(unit(np.cos(a) * other / flat + np.sin(a) * side))
    if closed: rows.append(rows[0]); norms.append(norms[0])
    return grid(np.array(rows), np.array(norms), closed=True, color=color).right_side_out()


def _right_side_out(self):
    """Turns triangles over whose side does not match their normals."""
    n = self.N[self.I].sum(1)
    wrong = (self.flat() * n).sum(1) < 0
    self.I[wrong] = self.I[wrong][:, ::-1]
    return self


Mesh.right_side_out = _right_side_out


def block(size, center=(0, 0, 0), round=0.0, steps=2, color=None):
    """A box with rounded edges."""
    h = np.asarray(size, float) / 2
    r = min(round, *(h * 0.999)) if round else 0
    n = 2 * (steps + 1) if r else 2
    parts = []
    line = lambda k: np.r_[-h[k] + r * (1 - np.cos(np.linspace(0, np.pi / 2, steps + 1))), h[k] - r * (1 - np.cos(np.linspace(np.pi / 2, 0, steps + 1)))] if r else np.array([-h[k], h[k]])
    for k in range(3):
        i, j = (k + 1) % 3, (k + 2) % 3
        for s in (-1, 1):
            u, v = np.meshgrid(line(i), line(j), indexing='ij')
            P = np.zeros(u.shape + (3,))
            P[..., i], P[..., j], P[..., k] = u, v, s * h[k]
            core = np.clip(P, -h + r, h - r)
            d = P - core
            N = unit(d) if r else np.zeros_like(P)
            if r: P = core + N * r
            else: N[..., k] = s
            parts.append(grid(P, N, color=color).right_side_out())
    return join(parts).welded().at(*center)


def underbody(y, axles, wheel, narrow, wide, front, rear, color='#0c0d0e'):
    """What closes a car from below, or the sun would shine through it onto the road: `wide` between the wheels, and
    `narrow` where they are. Half widths, in meters."""
    lines = [front, axles[0] - wheel, axles[0] - wheel, axles[0] + wheel, axles[0] + wheel, axles[1] - wheel, axles[1] - wheel, axles[1] + wheel, axles[1] + wheel, rear]
    halves = [wide, wide, narrow, narrow, wide, wide, narrow, narrow, wide, wide]
    return grid([[(-h, y, z), (h, y, z)] for z, h in zip(lines, halves)], color=linear(color))


# ---------------------------------------------------------------- reading

TYPES = {5126: np.float32, 5123: np.uint16, 5122: np.int16, 5121: np.uint8, 5120: np.int8, 5125: np.uint32}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class File:
    """A .glb or .gltf file."""

    def __init__(self, path):
        raw = open(path, 'rb').read()
        if raw[:4] == b'glTF':
            n = struct.unpack('<I', raw[12:16])[0]
            self.j, self.buffers = json.loads(raw[20:20 + n]), [raw[28 + n:]]
        else:
            self.j = json.loads(raw)
            self.buffers = [open(os.path.join(os.path.dirname(path), b['uri']), 'rb').read() for b in self.j['buffers']]
        self.dir = os.path.dirname(path)
        self.views = {}

    def view(self, i):
        if i not in self.views:
            v = self.j['bufferViews'][i]
            m = v.get('extensions', {}).get('EXT_meshopt_compression')
            if m:
                src = self.buffers[m['buffer']][m.get('byteOffset', 0):][:m['byteLength']]
                out = self.unpack(m, src)
                self.views[i] = out, m['byteStride']
            else:
                self.views[i] = self.buffers[v['buffer']][v.get('byteOffset', 0):][:v['byteLength']], v.get('byteStride')
        return self.views[i]

    @staticmethod
    def unpack(m, src):
        size, count = m['byteStride'], m['count']
        if m['mode'] == 'TRIANGLES':
            o = (C.c_uint32 * count)()
            assert CODEC.dec_index(o, count, src, len(src)) == 0
            a = np.frombuffer(o, np.uint32)
            return (a.astype(np.uint16) if size == 2 else a).tobytes()
        o = (C.c_uint8 * (size * count))()
        assert m['mode'] == 'ATTRIBUTES' and CODEC.dec_vertex(o, count, size, src, len(src)) == 0
        kind = m.get('filter', 'NONE')
        if kind == 'NONE': return bytes(o)
        if kind == 'OCTAHEDRAL':
            t = np.int8 if size == 4 else np.int16
            a = np.frombuffer(o, t).reshape(-1, 4).astype(np.float32)
            z = a[:, 2] - abs(a[:, 0]) - abs(a[:, 1])
            f = np.minimum(z, 0)
            q = unit(np.stack([a[:, 0] + np.where(a[:, 0] >= 0, f, -f), a[:, 1] + np.where(a[:, 1] >= 0, f, -f), z], 1))
            return np.c_[np.round(q * np.iinfo(t).max), a[:, 3]].astype(t).tobytes()
        assert kind == 'EXPONENTIAL', kind
        a = np.frombuffer(o, np.int32)
        return np.ldexp(((a << 8) >> 8).astype(np.float32), a >> 24).astype(np.float32).tobytes()

    def numbers(self, i):
        a = self.j['accessors'][i]
        t, n = np.dtype(TYPES[a['componentType']]), WIDTH[a['type']]
        data, stride = self.view(a['bufferView'])
        r = np.ndarray((a['count'], n), t, data, a.get('byteOffset', 0), (stride or t.itemsize * n, t.itemsize)).copy()
        return np.maximum(r.astype(np.float64) / np.iinfo(t).max, -1) if a.get('normalized') else r

    def picture(self, texture):
        """The image of a texture, by its number in the file."""
        t = self.j['textures'][texture]
        i = t.get('extensions', {}).get('EXT_texture_webp', t).get('source', t.get('source'))
        im = self.j['images'][i]
        return Image.open(io.BytesIO(self.view(im['bufferView'])[0]) if 'bufferView' in im else os.path.join(self.dir, im['uri']))

    def parts(self):
        """Every piece as (name, material, Mesh), in the file's own space. The name holds those of the nodes above it."""
        nodes, out = self.j['nodes'], []

        def visit(i, M, path):
            n = nodes[i]
            L = np.eye(4)
            if 'matrix' in n: L = np.array(n['matrix'], float).reshape(4, 4).T
            else:
                x, y, z, w = n.get('rotation', [0, 0, 0, 1])
                R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
                L[:3, :3] = R * np.array(n.get('scale', [1, 1, 1]))
                L[:3, 3] = n.get('translation', [0, 0, 0])
            M = M @ L
            path = f"{path}/{n.get('name', i)}"
            if 'mesh' in n:
                for p in self.j['meshes'][n['mesh']]['primitives']:
                    a = p['attributes']
                    V = self.numbers(a['POSITION'])
                    I = self.numbers(p['indices']) if 'indices' in p else np.arange(len(V))
                    mat = self.j['materials'][p['material']] if 'material' in p else {'name': ''}
                    T = self.numbers(a['TEXCOORD_0']) if 'TEXCOORD_0' in a else None
                    tx = mat.get('pbrMetallicRoughness', {}).get('baseColorTexture', {}).get('extensions', {}).get('KHR_texture_transform')
                    if T is not None and tx: T = T * tx.get('scale', [1, 1]) + tx.get('offset', [0, 0])
                    col = self.numbers(a['COLOR_0'])[:, :3] if 'COLOR_0' in a else None
                    out.append((path, mat, Mesh(V, I, self.numbers(a['NORMAL']) if 'NORMAL' in a else None, col, T, path).moved(M)))
            for c in n.get('children', []): visit(c, M, path)

        for r in self.j['scenes'][self.j.get('scene', 0)]['nodes']: visit(r, np.eye(4), '')
        return out


def read_obj(path):
    """An .obj file as (object name, material name, Mesh)."""
    V, T, N, out = [], [], [], []
    corners, name, mat = [], '', ''

    def flush():
        if not corners: return
        c = np.array(corners)
        rows, I = np.unique(c, axis=0, return_inverse=True)
        out.append((name, mat, Mesh(np.array(V)[rows[:, 0]], I.reshape(-1, 3), np.array(N)[rows[:, 2]], None, np.array(T)[rows[:, 1]] * [1, -1] + [0, 1], name)))
        corners.clear()

    for line in open(path):
        w = line.split()
        if not w: continue
        if w[0] == 'v': V.append([float(x) for x in w[1:4]])
        elif w[0] == 'vt': T.append([float(x) for x in w[1:3]])
        elif w[0] == 'vn': N.append([float(x) for x in w[1:4]])
        elif w[0] == 'o': flush(); name = w[1]
        elif w[0] == 'usemtl': flush(); mat = w[1]
        elif w[0] == 'f':
            c = [tuple(int(x) - 1 for x in v.split('/')) for v in w[1:]]
            for k in range(1, len(c) - 1): corners += [c[0], c[k], c[k + 1]]
    flush()
    return out


# ---------------------------------------------------------------- looking

def sides(n, low=-0.35):
    """Directions to look from, spread evenly, none from further below than `low`."""
    out, i = [], 0
    while len(out) < n:
        k = (i + 0.5) / (n * 2 / (1 - low) / 1.0)
        y = 1 - 2 * k
        if y < low: break
        a = i * 2.399963
        r = np.sqrt(max(0, 1 - y * y))
        out.append((r * np.cos(a), y, r * np.sin(a)))
        i += 1
    return np.array(out)


def view(d, middle, radius, size):
    """A camera far off in direction d, as the numbers mesh.c wants."""
    f = -np.asarray(d, float)
    r = unit(np.cross(f, [0, 1, 0] if abs(f[1]) < 0.99 else [1, 0, 0]))
    u = np.cross(r, f)
    k = size / 2 / radius
    return np.array([[*(r * k), size / 2 - r @ middle * k], [*(u * k), size / 2 - u @ middle * k], [*f, -f @ middle]], np.float32).reshape(-1)


def seen(meshes, clear, views=160, size=900, low=-0.35, least=1):
    """For each mesh, which triangles somebody outside can see. `clear` names the ones that can be looked through."""
    V = np.vstack([m.V for m in meshes]).astype(np.float32)
    at = np.cumsum([0] + [len(m.V) for m in meshes])
    I = np.vstack([m.I + o for m, o in zip(meshes, at)]).astype(np.uint32)
    see = np.concatenate([np.full(len(m.I), c, np.uint8) for m, c in zip(meshes, clear)])
    lo, hi = V.min(0), V.max(0)
    count = np.zeros(len(I), np.uint32)
    for d in sides(views, low):
        FAST.look(ptr(V), ptr(I), ptr(see), len(I), ptr(view(d, (lo + hi) / 2, np.linalg.norm(hi - lo) / 2 * 1.02, size)), size, ptr(count))
    cuts = np.cumsum([0] + [len(m.I) for m in meshes])
    return [count[a:b] >= least for a, b in zip(cuts, cuts[1:])]


def spread(mesh, keep, reach=0.02, rounds=2):
    """Adds the triangles next to those kept, a few rounds over and no bigger than `reach`, so that no edge is left bare."""
    keep = np.asarray(keep).copy()
    s = same_place(mesh.V)[mesh.I]
    p = mesh.corners()
    small = np.linalg.norm(p.max(1) - p.min(1), axis=1) < reach
    for _ in range(rounds):
        touched = np.zeros(s.max() + 1, bool)
        touched[s[keep].reshape(-1)] = True
        keep |= small & touched[s].any(1)
    return keep


def slim(meshes, weights, target, smooth=(), least=0.0002, most=0.02):
    """Simplifies all meshes alike until together they have `target` triangles. One with weight 2 may be twice as rough.
    `smooth` lists those whose own normals are kept: they matter most in paint, which reflects the sky."""
    todo = [m.welded() for m in meshes]
    if sum(len(m) for m in todo) <= target: return todo
    done, lo, hi = todo, np.log(least), np.log(most)
    for _ in range(7):
        mid = (lo + hi) / 2
        got = [(m.simpler if i in smooth else m.plainer)(0, np.exp(mid) * w) for i, (m, w) in enumerate(zip(todo, weights))]
        if sum(len(m) for m in got) > target: lo = mid
        else: hi, done = mid, got
    print(f'  off by about {np.exp(hi) * 1000:.1f} mm, {sum(len(m) for m in done)} triangles')
    return done


def shadows(targets, blockers, clear, views=120, size=512, low=-0.9, ground=True):
    """How much light from all around reaches each corner of `targets`, 0 to 1."""
    lo = np.min([m.V.min(0) for m in blockers], 0)
    hi = np.max([m.V.max(0) for m in blockers], 0)
    blockers, clear = list(blockers), list(clear)
    if ground:
        g = np.array([[-3, 0, 0], [3, 0, 0], [3, 0, 1], [-3, 0, 1]], float) * [1, 1, hi[2] - lo[2] + 2] + [0, 0, lo[2] - 1]
        blockers.append(Mesh(g, [[0, 1, 2], [0, 2, 3]]))
        clear.append(False)
    V = np.vstack([m.V for m in blockers]).astype(np.float32)
    at = np.cumsum([0] + [len(m.V) for m in blockers])
    I = np.vstack([m.I + o for m, o in zip(blockers, at)]).astype(np.uint32)
    see = np.concatenate([np.full(len(m.I), c, np.uint8) for m, c in zip(blockers, clear)])
    P = np.vstack([m.V + m.N * 0.004 for m in targets]).astype(np.float32)
    N = np.vstack([m.N for m in targets]).astype(np.float32)
    lit, all_ = np.zeros(len(P), np.float32), np.zeros(len(P), np.float32)
    for d in sides(views, low):
        FAST.openness(ptr(V), ptr(I), ptr(see), len(I), ptr(P), ptr(N), len(P), ptr(view(d, (lo + hi) / 2, np.linalg.norm(hi - lo) / 2 * 1.15, size)), ptr(np.array(-d, np.float32)), size, ptr(lit), ptr(all_))
    part = lit / np.maximum(all_, 1e-6)
    cuts = np.cumsum([0] + [len(m.V) for m in targets])
    return [part[a:b] for a, b in zip(cuts, cuts[1:])]


def finish(parts, target, smooth=('paint', 'glass'), depth=0.7):
    """From all that a model has to what the game needs. `parts` are (look, mesh, how rough it may get). Leaves out what
    nobody can see from outside, simplifies the rest until `target` triangles are left, and darkens corners that light
    hardly reaches, by up to `depth`."""
    clear = lambda look: look in ('glass', 'lens')
    kept = seen([m for _, m, _ in parts], [clear(look) for look, _, _ in parts], views=220, size=1500, low=-0.3)
    parts = [(look, m.only(spread(m, k)), rough) for (look, m, rough), k in zip(parts, kept)]
    parts = [p for p in parts if len(p[1])]
    print(f'  {sum(len(m) for _, m, _ in parts)} triangles can be seen')
    looks = [look for look, _, _ in parts]
    meshes = slim([m for _, m, _ in parts], [rough for _, _, rough in parts], target, [i for i, look in enumerate(looks) if look in smooth])
    dark = [i for i, look in enumerate(looks) if look not in LIT]
    for i, light in zip(dark, shadows([meshes[i] for i in dark], meshes, [clear(look) for look in looks])):
        m = meshes[i]
        d = depth * 0.7 if looks[i].endswith('_int') else depth
        m.C = (np.ones((len(m.V), 3)) if m.C is None else m.C) * (1 - d + d * np.clip(light * 1.3, 0, 1))[:, None]
    return list(zip(looks, meshes))


# ---------------------------------------------------------------- writing

def pbr(color='#ffffff', metal=0.0, rough=0.5, alpha=None):
    r = dict(metallicFactor=metal, roughnessFactor=rough)
    c = [round(float(x), 5) for x in linear(color)]
    if c != [1, 1, 1] or alpha is not None: r['baseColorFactor'] = [*c, 1 if alpha is None else alpha]
    return r


# These are the game's own: it puts them in place of what the file says. The others are as in the file, in the color
# of each corner.
LIT = 'paint', 'glass', 'lens', 'tail', 'head'
LOOKS = {
    'paint': pbr('#9aa0a8', 0.5, 0.25), 'glass': pbr('#0a0f14', 0.1, 0.1, 0.6), 'lens': pbr('#ffffff', 0.1, 0.1, 0.22),
    'tail': pbr('#a0110f', 0.1, 0.1), 'head': pbr('#fff6e2', 0.1, 0.1),
    'matte': pbr(rough=0.78), 'satin': pbr(metal=0.12, rough=0.42), 'gloss': pbr(metal=0.1, rough=0.12),
    'stripe': pbr(metal=0.2, rough=0.16),
    'metal': pbr(metal=0.9, rough=0.42), 'alloy': pbr(metal=0.95, rough=0.24), 'chrome': pbr(metal=1.0, rough=0.1),
}


def webp(picture, quality=82, size=1024):
    k = min(1, size / max(picture.size))
    if k < 1: picture = picture.resize((round(picture.width * k), round(picture.height * k)), Image.LANCZOS)
    b = io.BytesIO()
    picture.save(b, 'WEBP', quality=quality, method=6)
    return b.getvalue()


class Car:
    """Collects the parts of a car and writes them as one file."""

    def __init__(self, name):
        self.name = name
        self.nodes = {}      # node name -> {'parts': {look: [Mesh]}, 'at': (x, y, z)}
        self.points = {}
        self.textures = {}   # look -> dict of base, normal, orm pictures and pbr settings
        self.node('body')

    def node(self, name, at=(0, 0, 0)):
        return self.nodes.setdefault(name, dict(parts={}, at=np.asarray(at, float)))

    def add(self, look, *meshes, node='body'):
        """Puts meshes into a node, in the car's own space. All with the same look in one node are drawn at once."""
        self.nodes[node]['parts'].setdefault(look, []).extend(m for m in meshes if len(m.I))
        return self

    def look(self, name, **how):
        """A look with pictures: base, normal, orm (as glTF packs them), quality, size, metal, rough, color, alpha, and how
        often they repeat."""
        self.textures[name] = how

    def wheel(self, name, at, **parts):
        """A wheel, given for the left side with its middle at the origin. All of a car's wheels are the same shape."""
        like = next((n for n in self.nodes if n.startswith('wheel_')), None)
        self.node(name, at)
        if like: self.nodes[name]['like'] = like
        else:
            for look, mesh in parts.items(): self.add(look, mesh.at(*at), node=name)

    def point(self, name, x, y, z):
        self.points[name] = (x, y, z)

    def triangles(self):
        whole = lambda n: self.nodes[n['like']] if 'like' in n else n
        return sum(len(m) for n in self.nodes.values() for parts in whole(n)['parts'].values() for m in parts)

    def write(self, path, credit):
        out, views, accessors, meshes, nodes = bytearray(), [], [], [], []
        plain = 0

        def store(data, **extra):
            while len(out) % 4: out.append(0)
            views.append(dict(buffer=0, byteOffset=len(out), byteLength=len(data), **extra))
            out.extend(data)
            return len(views) - 1

        def pack(a, triangles=False, how='NONE'):
            """Into the file, packed, with a note on where it would be if it were not."""
            nonlocal plain
            a = np.ascontiguousarray(a)
            count, size = (a.size, a.dtype.itemsize) if triangles else (len(a), a.dtype.itemsize * a.shape[1])
            room = (C.c_uint8 * (a.nbytes * 2 + 4096))()
            n = FAST.pack_triangles(ptr(a.astype(np.uint32)), count, room) if triangles else FAST.pack_vertices(ptr(a), count, size, room)
            while len(out) % 4: out.append(0)
            m = dict(buffer=0, byteOffset=len(out), byteLength=n, byteStride=size, count=count, mode='TRIANGLES' if triangles else 'ATTRIBUTES')
            if how != 'NONE': m['filter'] = how
            v = dict(buffer=1, byteOffset=plain, byteLength=a.nbytes, target=34963 if triangles else 34962, extensions=dict(EXT_meshopt_compression=m))
            if not triangles: v['byteStride'] = size
            out.extend(bytes(room[:n]))
            plain += a.nbytes + (-a.nbytes % 4)
            views.append(v)
            return len(views) - 1

        def access(a, view, kind, code, **extra):
            accessors.append(dict(bufferView=view, componentType=code, count=len(a), type=kind, **extra))
            return len(accessors) - 1

        looks, used, images, textures = [], {}, [], []

        def picture(im, quality, size, repeat=None):
            images.append(dict(bufferView=store(webp(im, quality, size)), mimeType='image/webp'))
            textures.append(dict(sampler=0, extensions=dict(EXT_texture_webp=dict(source=len(images) - 1))))
            return dict(index=len(textures) - 1, **(dict(extensions=dict(KHR_texture_transform=dict(scale=list(repeat)))) if repeat else {}))

        def material(look):
            if look not in used:
                h = self.textures.get(look)
                if h is None:
                    base = LOOKS[look[:-4] if look.endswith('_int') else look]
                    m = dict(name=look, pbrMetallicRoughness=base, doubleSided=True)
                    if base.get('baseColorFactor', [1] * 4)[3] < 1: m['alphaMode'] = 'BLEND'
                else:
                    r = dict(metallicFactor=h.get('metal', 0), roughnessFactor=h.get('rough', 0.6))
                    q, s, again = h.get('quality', 82), h.get('size', 1024), h.get('repeat')
                    if 'base' in h: r['baseColorTexture'] = picture(h['base'], q, s, again)
                    if 'orm' in h: r['metallicRoughnessTexture'] = picture(h['orm'], q, h.get('orm_size', s // 2), again)
                    if 'alpha' in h or 'color' in h: r['baseColorFactor'] = [*(round(float(x), 5) for x in linear(h.get('color', '#ffffff'))), h.get('alpha', 1)]
                    m = dict(name=look, pbrMetallicRoughness=r, doubleSided=True)
                    if 'normal' in h: m['normalTexture'] = dict(picture(h['normal'], q, s, again), scale=h.get('bump', 1))
                    if h.get('blend'): m['alphaMode'] = 'BLEND'
                    if h.get('cutout'): m.update(alphaMode='MASK', alphaCutoff=0.5)
                looks.append(m)
                used[look] = len(looks) - 1
            return used[look]

        every = np.vstack([m.V for n in self.nodes.values() for p in n['parts'].values() for m in p])
        reach = [np.vstack([m.V for p in n['parts'].values() for m in p]) for n in self.nodes.values() if n['parts']]
        step = max(float(np.ptp(v, axis=0).max()) for v in reach) / 65535
        tops, made = [], {}
        for name, n in self.nodes.items():
            kids = []
            if 'like' in n:
                # The same wheel again. On the other side of the car it is turned around, so that its face looks out
                other = (n['at'][0] > 0) != (self.nodes[n['like']]['at'][0] > 0)
                for look, mesh, (x, y, z) in made[n['like']]:
                    nodes.append(dict(name=f'{name}__{look}', mesh=mesh, translation=[-x, y, -z] if other else [x, y, z], scale=[step] * 3, **(dict(rotation=[0, 1, 0, 0]) if other else {})))
                    kids.append(len(nodes) - 1)
            for look, parts in n['parts'].items():
                m = join(parts).welded(2e-5)
                m.V = m.V - n['at']
                I = np.ascontiguousarray(m.I, np.uint32).copy()
                FAST.order_triangles(ptr(I), len(I), len(m.V))
                first, order = np.unique(I.reshape(-1), return_index=True)[0:2]
                order = first[np.argsort(order)]
                new = np.empty(len(m.V), np.uint32)
                new[order] = np.arange(len(order))
                I = new[I]
                lo = m.V.min(0)
                P = np.round((m.V[order] - lo) / step).astype(np.uint16)
                at = dict(POSITION=access(P, pack(np.c_[P, np.zeros(len(P), np.uint16)]), 'VEC3', 5123, min=P.min(0).tolist(), max=P.max(0).tolist()))
                N = m.N[order]
                o = N / np.abs(N).sum(1, keepdims=True)
                fold = np.where(o[:, 2:3] < 0, (1 - np.abs(o[:, 1::-1])) * np.where(o[:, :2] >= 0, 1, -1), o[:, :2])
                O = np.c_[np.round(fold * 1023), np.full(len(o), 1023), np.zeros(len(o))].astype(np.int16)
                at['NORMAL'] = access(O, pack(O, how='OCTAHEDRAL'), 'VEC3', 5122, normalized=True)
                h = self.textures.get(look, {})
                if m.C is not None and look not in LIT[1:] and (np.abs(m.C - 1) > 0.004).any():
                    K = np.c_[np.round(np.clip(m.C[order], 0, 1) * 255), np.full(len(order), 255)].astype(np.uint8)
                    at['COLOR_0'] = access(K, pack(K), 'VEC4', 5121, normalized=True)
                if any(k in h for k in ('base', 'normal', 'orm')):
                    T = m.T[order]
                    assert T.min() > -0.001 and T.max() < 1.001, (look, T.min(0), T.max(0))
                    T = np.round(np.clip(T, 0, 1) * 65535).astype(np.uint16)
                    at['TEXCOORD_0'] = access(T, pack(T), 'VEC2', 5123, normalized=True)
                small = len(order) < 65535
                ix = I.astype(np.uint16 if small else np.uint32).reshape(-1)
                meshes.append(dict(primitives=[dict(attributes=at, indices=access(ix, pack(ix, True), 'SCALAR', 5123 if small else 5125), material=material(look))]))
                nodes.append(dict(name=f'{name}__{look}', mesh=len(meshes) - 1, translation=[float(x) for x in lo], scale=[step] * 3))
                kids.append(len(nodes) - 1)
                made.setdefault(name, []).append((look, len(meshes) - 1, [float(x) for x in lo]))
            nodes.append(dict(name=name, children=kids, **({} if not n['at'].any() else dict(translation=[float(x) for x in n['at']]))))
            tops.append(len(nodes) - 1)
        for name, p in self.points.items():
            nodes.append(dict(name=name, translation=[round(float(x), 4) for x in p]))
            tops.append(len(nodes) - 1)
        nodes.append(dict(name=self.name, children=tops))
        extensions = ['EXT_meshopt_compression', 'KHR_mesh_quantization'] + (['EXT_texture_webp'] if images else []) + (['KHR_texture_transform'] if any('repeat' in h for h in self.textures.values()) else [])
        j = dict(asset=dict(version='2.0', generator='revere-street-drive scripts/models', extras=credit), extensionsUsed=extensions, extensionsRequired=extensions, scene=0, scenes=[dict(nodes=[len(nodes) - 1])],
                 nodes=nodes, meshes=meshes, materials=looks, accessors=accessors, bufferViews=views)
        if images: j.update(images=images, textures=textures, samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)])
        while len(out) % 4: out.append(0)
        j['buffers'] = [dict(byteLength=len(out)), dict(byteLength=plain, extensions=dict(EXT_meshopt_compression=dict(fallback=True)))]
        t = json.dumps(j, separators=(',', ':')).encode()
        t += b' ' * (-len(t) % 4)
        whole = struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(out)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(out), 0x004E4942) + bytes(out)
        open(path, 'wb').write(whole)
        lo, hi = every.min(0), every.max(0)
        print(f'{os.path.basename(path)}: {self.triangles()} triangles, {len(whole) / 1e6:.2f} MB, {sum('mesh' in n for n in nodes)} draws, {hi[0] - lo[0]:.2f} x {hi[1] - lo[1]:.2f} x {hi[2] - lo[2]:.2f} m')
