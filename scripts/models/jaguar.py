"""The roadster: "Jaguar F-type" by Munawar-Khan. CC BY 4.0.

python3 -I scripts/models/jaguar.py <folder of the download>/scene.gltf

The copy used is in github.com/adeebjamil/LovocarZ. It is the convertible with its top up, and has nothing inside: the
game makes seats and a dashboard for it, see src/data/seats.ts. More than half of its triangles are the honeycomb of the
grilles and the maker's emblems, which are left out or made anew. It has the two pipes of the six-cylinder; here it
gets the four of the R, two on each side.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import grille
import plates
import wheels as W

SOURCE = 'https://sketchfab.com/3d-models/jaguar-f-type-548f9180774c4bc6852adbfd409f0796'
SCALE = 1.0125                     # to 4.48 m
MIDDLE = -0.0037, 0.0175, 0.0075   # what is the middle of the road under the car in the model. Its tires are too tall
AXLE = 0.3524, -1.2904, 1.3203     # height, front, rear
TRACK = 0.797
TIRE = 0.3524, 0.272, 0.2745       # radius, width, and the radius of the rim
PLATE = '6JA 575'
GRILLE = 2.0, 100                  # the honeycomb: meters across, and cells
PIPES = (.495, 2.124), (.592, 2.106)      # how far from the middle, and where they end
PIPE_AT, PIPE = .350, .043         # height and radius

BLACK, HOUSING, TRIM, CLOTH = '#0c0d0e', '#0a0b0c', '#cfd3d8', '#0e0f11'
RIM, DISC, CALIPER = '#8f9399', '#8b8d91', '#d9b100'
AMBER, RED, DEEP_RED = '#c8620e', '#8c1216', '#3c0709'

SKIP = 'polySurface116', 'logo_001', 'logo_003', 'Exsaust', 'pDisc1', 'pSphere1', 'Tyre'
# Part of "node material" -> look, color, how rough it may get. The first that fits counts.
KINDS = [
    ('typeMesh1', 'satin', '#c3c7cc', .1),
    ('polySurface188', 'gloss', DEEP_RED, 1.5), ('breaklight', 'tail', None, .8), ('polySurface185', 'gloss', RED, .8), ('polySurface191', 'chrome', '#3a3c40', 1),
    ('PlastickHeadInterior', 'gloss', '#17181a', 1), (' Light', 'head', None, .5), ('Signal', 'gloss', AMBER, .8), (' Chrome', 'chrome', TRIM, 1),
    ('aiStandardSurface35', 'lens', None, 1), ('aiStandardSurface30', 'lens', None, 1), ('Wind_Shield', 'glass', None, 1),
    ('Hood1', 'matte', CLOTH, .7), ('Rear_Bottom', 'satin', BLACK, 1), ('Chasis', 'matte', HOUSING, 4), ('Grill1', 'grille', None, 1),
    ('aiStandardSurface38', 'paint', None, 1), ('aiStandardSurface39', 'gloss', BLACK, 1),
]


def sort(path):
    """The parts as (look, mesh, how rough it may get), the pieces of one wheel with the calipers, and the grilles."""
    M = turn('y', 180)
    M[:3, :3] *= SCALE
    M[:3, 3] = np.array([MIDDLE[0], -MIDDLE[1], MIDDLE[2]]) * SCALE
    parts, wheel, meshes = [], {}, []
    for path_, material, m in File(path).parts():
        name = f"{path_.split('/')[-2]} {material['name']}"
        m = m.moved(M)
        m.C = m.T = None
        middle = (m.box[0] + m.box[1]) / 2
        part = next((p for p in ('DiskCaliper', 'polySurface120') if p in name), None)
        if part == 'DiskCaliper': wheel.setdefault('calipers', []).append(m)
        elif part:
            # The front wheels are turned a little
            if middle[0] < 0 < middle[2]: wheel[part] = m
        elif 'logo_002' in name:
            if middle[2] > 1: parts.append(('satin', m.plainer(1800, .0006).colored('#c3c7cc'), .1))      # JAGUAR, on the tail
        elif any(s in name for s in SKIP): continue
        else:
            look, color, rough = next(k[1:] for k in KINDS if k[0] in name)
            if look == 'grille': meshes.append(m)
            else: parts.append((look, m.colored(color) if color else m, rough))
    return parts, wheel, meshes


def honeycomb(m):
    """A smooth surface in place of a modeled honeycomb: as wide, as tall and as far back."""
    out = []
    of = m.pieces()
    for k in range(of.max() + 1):
        p = m.only(of == k)
        if len(p) < 100: continue
        (x0, y0, z0), (x1, y1, z1) = p.box
        if x1 - x0 < .05:      # the vents behind the front wheels look sideways
            s = np.sign(x0)
            x = (x0 if s > 0 else x1) + s * .001
            side = grid([[(x, y, z) for z in (z0, z1)] for y in (y0, y1)])
            out.append(('matte', side.colored(HOUSING)))
            continue
        # Its outline, and how it curves
        rows = np.linspace(y0 + .001, y1 - .001, 14)
        near = [p.V[np.abs(p.V[:, 1] - y) < (y1 - y0) / 13] for y in rows]
        left, right = [n[:, 0].min() for n in near], [n[:, 0].max() for n in near]
        X, Y, Q = p.V.T
        terms = lambda x, y: np.stack([np.ones_like(x), x, y, x * x, x * y, y * y, x ** 3, x ** 4], -1)
        fit = np.linalg.lstsq(terms(X, Y), Q, rcond=None)[0]
        t = np.linspace(0, 1, 24)
        gx = np.array(left)[:, None] * (1 - t) + np.array(right)[:, None] * t
        gy = np.repeat(rows[:, None], 24, 1)
        g = grid(np.stack([gx, gy, terms(gx, gy) @ fit], -1))
        g.N = np.where(g.N[:, 2:] > 0, -g.N, g.N)
        out.append(('tx_grille', grille.lay(g.right_side_out(), GRILLE[0], 0)))
    return out


def tail():
    """The R's four pipes, and what fills the place where the two of the six-cylinder were."""
    parts = []
    for x, end in PIPES:
        for s in (-1, 1):
            # Drawn around X with the outside toward -X, then turned so that it looks back
            out = turn('y', 90)
            wall = lathe([(.13, PIPE - .002), (.006, PIPE), (.0, PIPE - .002), (.004, PIPE - .005), (.05, PIPE - .008)], 40, linear('#a6a9ae'), 40)
            deep = lathe([(.05, PIPE - .008), (.11, PIPE - .012), (.11, .001)], 40, linear('#060607'), 30)
            at = place(s * x, PIPE_AT, end) @ out
            parts += [('metal', wall.moved(at)), ('matte', deep.moved(at))]
    y = np.linspace(.272, .43, 9)
    z = np.interp(y, [.28, .3, .32, .35, .38, .41, .44], [2.048, 2.064, 2.079, 2.099, 2.124, 2.148, 2.176]) - .004
    parts.append(('satin', grid([[(x, a, b) for x in np.linspace(-.25, .25, 9)] for a, b in zip(y, z)]).colored(BLACK)))
    for x in (-.18, -.06, .06, .18):
        fin = np.array([[(x + s * .004, a, b + d) for d in (0, .022 * np.sin(np.pi * k / 8) ** .5)] for s in (-1, 1) for k, (a, b) in enumerate(zip(y, z))])
        half = len(y)
        parts += [('satin', grid(fin[:half]).colored(BLACK)), ('satin', grid(fin[half:]).colored(BLACK)), ('satin', grid(np.stack([fin[:half, 1], fin[half:, 1]], 1)).colored(BLACK))]
    return parts


def badge():
    """A plain round one for the grille."""
    M = place(0, .5325, -2.206) @ turn('y', -90)
    return [lathe([(-.004, .001), (-.005, .030)], 36, linear('#101214')).moved(M), lathe([(-.005, .030), (-.009, .032), (-.008, .037), (.012, .0395)], 36, linear(TRIM), 60).moved(M)]


def main(path):
    car = Car('jaguar')
    parts, wheel, meshes = sort(path)
    parts += [(look, m, .3) for look, m in tail()]
    combs = [part for m in meshes for part in honeycomb(m)]
    parts += [(look, m, 1) for look, m in combs if look != 'tx_grille']
    parts.append(('matte', underbody(.255, AXLE[1:], AXLE[0] + .04, .58, .70, -1.95, 1.715), 1))
    for look, mesh in finish(parts, 115000): car.add(look, mesh)
    car.look('tx_grille', **grille.look(GRILLE[1]))
    car.add('tx_grille', *[m for look, m in combs if look == 'tx_grille'])
    car.add('chrome', *badge())
    car.look('tx_plate', base=plates.picture(PLATE), rough=.4)
    car.add('tx_plate', plates.plate(1).moved(place(0, .700, 2.185) @ turn('x', -8)))

    hub = lambda m: m.at(TRACK, -AXLE[0], -AXLE[2])
    rim = hub(wheel['polySurface120']).plainer(9000, .0005).colored(RIM)
    disc = W.brake(.193, -.044, .085, DISC, 56)
    base, bumps = W.tread_pictures()
    car.look('tx_tire', base=base, normal=bumps, rough=.85, size=256, repeat=(26, 1))
    for name, x, z in (('fl', -TRACK, AXLE[1]), ('fr', TRACK, AXLE[1]), ('rl', -TRACK, AXLE[2]), ('rr', TRACK, AXLE[2])):
        car.wheel(f'wheel_{name}', (x, AXLE[0], z), tx_tire=W.tire(*TIRE, 64), alloy=rim, metal=disc, satin=W.shutter(.262, .09))
        # Its caliper stands still while it turns. The ones in front are at an angle in the model, so all are like those in back
        own = next(c for c in wheel['calipers'] if (c.box[0] + c.box[1])[0] * x > 0 and (c.box[0] + c.box[1])[2] > 0).at(z=z - AXLE[2])
        car.node(f'caliper_{name}', (x, AXLE[0], z))
        car.add('gloss', own.plainer(900, .0015).colored(CALIPER), node=f'caliper_{name}')
    car.write(GARAGE + 'jaguar.glb', dict(source=SOURCE, author='Munawar-Khan', license='CC BY 4.0'))


if __name__ == '__main__':
    main(sys.argv[1])
