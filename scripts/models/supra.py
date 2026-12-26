"""Sock's car: "Toyota Supra MK IV (1994)" by Martin Trafas. CC BY 4.0.

python3 -I scripts/models/supra.py <toyota-supra-mk-iv-1994.glb>

The file has the wheels apart from the body, its nose toward -Z and its tires on the ground, which is how the game
wants them. It was taken from github.com/Amr-Ma7moud/Race-Theory-Remake, where the model is complete.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import plates
import wheels as W

SOURCE = 'https://sketchfab.com/3d-models/toyota-supra-mk-iv-1994-eb9bb1eb41db431cb078088ae1ce45f8'
AXLE = 0.3337, -1.2993, 1.2387     # height, front, rear
TRACK = 0.7443
PLATE = 'SOCK'

TRIM, BLACK, HOUSING, STEEL = '#c9cdd2', '#141517', '#0b0c0d', '#8a8d92'
AMBER, RED, WHITE = '#c8620e', '#8c1216', '#dfe2e4'


def loose(m):
    """Its connected pieces, one by one, with the middle of each."""
    piece = m.pieces()
    for k in range(piece.max() + 1):
        p = m.only(piece == k)
        yield p, (p.box[0] + p.box[1]) / 2


def badge(oval):
    """A plain one in the place and the size of another."""
    middle = (oval.box[0] + oval.box[1]) / 2
    out = np.linalg.svd(oval.V - middle, full_matrices=False)[2][2]
    out *= np.sign(out[2] * middle[2])      # away from the car, at both ends
    across = np.array([1.0, 0, 0])
    up = np.cross(out, across)
    size = [np.abs((oval.V - middle) @ a).max() for a in (up, across)]
    M = np.eye(4)
    M[:3, :3] = np.c_[-out, up * size[0], across * size[1]]
    M[:3, 3] = middle - out * .001
    ring = [(-.0025, .78), (-.0055, .83), (-.0055, .94), (0, 1)]
    return [lathe([(-.0015, .001), (-.0025, .78)], 32, linear('#15171a')).moved(M), lathe(ring, 32, linear(TRIM), 60).moved(M)]


def sort(path):
    """The body's parts as (look, mesh, how rough it may get), the pieces of one wheel, and the badges."""
    parts, wheel, badges = [], {}, []
    add = lambda look, m, color=None, rough=1: parts.append((look, m.colored(color) if color else m, rough))
    for node, material, m in File(path).parts():
        what = material['name'].replace('TOYOTA_SUPRA_', '').split('.')[0]
        m.C = None
        if 'Spin' in node:
            if 'SpinFL' in node: wheel[what] = m.at(TRACK, -AXLE[0], -AXLE[1])
        elif 'Carrier' in node: continue      # calipers would turn with the wheels here
        elif what == 'CAR_PAINT': add('paint', m)
        elif what == 'WINDOWS': add('glass', m)
        elif what == 'LIGHT_GLASS': add('lens', m)
        elif what == 'BRAKE_LIGHT': add('tail', m)
        elif what == 'MIRROR': add('chrome', m, TRIM)
        elif what == 'HEADLIGHT_BASE_CHROME': add('chrome', m, TRIM, .7)
        elif what == 'HEADLIGHT_BASE_PLASTIC': add('gloss', m, HOUSING, 1.5)
        elif what == 'REVERSE_LIGHT': add('gloss', m, WHITE)
        elif what == 'SHADOW':
            for p, (x, y, z) in loose(m):
                # The game makes its own seats, doors and steering wheel, see src/data/seats.ts
                if y > .7 and abs(z) < 1: continue
                add('matte', p, HOUSING, 3)
        elif what == 'MAIN_LIGHT':
            for p, (x, y, z) in loose(m): add('head' if z < 0 else 'tail', p)
        elif what.startswith('TURNSIGNAL'):
            for p, (x, y, z) in loose(m):
                clear = z < -2 and abs(x) > .645      # the half of the lamp in the bumper that is not orange
                add('gloss', p, WHITE if clear else RED if z > 1.5 and y < .7 else AMBER)
        elif what == 'EMBLEM':
            for p, (x, y, z) in loose(m):
                if abs(x) < .01: badges += badge(p)
                else: add('chrome', p, TRIM, .3)
        else:
            for p, (x, y, z) in loose(m):
                pipe = y < .4 and z > .9
                lock = len(p) < 230 and .55 < y < .8 and abs(x) > .78 and np.ptp(p.V[:, 1]) < .025
                # The wipers have more corners than the hood
                add('metal' if pipe or lock else 'satin', p, STEEL if pipe or lock else BLACK, 2.5 if len(p) > 2300 else 1.2)
    return parts, wheel, badges


def main(path):
    car = Car('supra')
    parts, wheel, badges = sort(path)
    # The projector in the middle of each headlight is what lights the road
    for x in (-.533, .533): parts.append(('head', lathe([(.004, .001), (.001, .02), (.008, .031)], 24).moved(place(x, .618, -1.968) @ turn('y', -90)), .3))
    for look, mesh in finish(parts, 125000): car.add(look, mesh)
    car.add('chrome', *badges)
    car.look('tx_plate', base=plates.picture(PLATE), rough=.4)
    car.add('tx_plate', plates.plate(1).moved(place(0, .592, 2.196)))

    file = File(path)
    tire = next(m for _, m, _ in file.parts() if m['name'].endswith('TIRE'))
    picture = lambda t: file.picture(t['index']).convert('RGB')
    car.look('tx_tire', base=picture(tire['pbrMetallicRoughness']['baseColorTexture']), normal=picture(tire['normalTexture']), rough=.85, size=512)
    pieces = wheel['RIM'].pieces()
    rim = wheel['RIM'].only(pieces > 0).plainer(7000, .0006)      # without the maker's sign in the middle.colored('#b4b8bd')
    inside = join([W.brake(.150, -.045), W.shutter(.225, .02)])
    for name, x, z in (('wheel_fl', -TRACK, AXLE[1]), ('wheel_fr', TRACK, AXLE[1]), ('wheel_rl', -TRACK, AXLE[2]), ('wheel_rr', TRACK, AXLE[2])):
        car.wheel(name, (x, AXLE[0], z), tx_tire=wheel['TIRE'], alloy=rim, satin=inside)
    car.write(GARAGE + 'supra.glb', dict(source=SOURCE, author='Martin Trafas', license='CC BY 4.0'))


if __name__ == '__main__':
    main(sys.argv[1])
