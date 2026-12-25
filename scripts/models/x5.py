"""The big SUV: BMW X5 (G05) by BMW Car IT, in the version of github.com/loveconnor/3d-vehicles. CC BY 4.0.

python3 -I scripts/models/x5.py <bmw-x5-v1.glb>
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import plates
import wheels as W

SOURCE = 'https://github.com/bmwcarit/digital-car-3d and https://github.com/loveconnor/3d-vehicles'
AXLE = 0.3749, -1.578, 1.418       # height, front, rear
TRACK = 0.811
PLATE = '7RV 151'
BENCH = -0.10                      # how far the bench moves, so that there is room for legs behind it
WHEEL_AT = -0.398, 1.111, -0.383
# What people sit on, front to back and left to right
SEATS = (-.40, .66, .02), (.40, .66, .02), (-.41, .67, .85), (0, .69, .85), (.41, .67, .85), (-.30, .64, 1.68), (.30, .64, 1.68)

TRIM, BLACK, PLASTIC, CARPET = '#c3c7cc', '#08090a', '#17181a', '#1c1c1e'
TAN, ROOF = '#7b5235', '#77736d'

# Parts nobody can see, and those that are made anew
SKIP = ('_Wheel_', 'Black rim', 'Hub', 'spoke', 'Sphere', 'Brake', 'Registration', 'license', 'ChargingFlap_P', 'ChargingFlap_A', 'Hood_interior', 'Hood_void', 'roundel', 'Roundel', 'Seats_B_none', 'Seats_F_none', 'U_plastic_matte')
# Part of the name -> look, color, how rough it may get. The first that fits counts.
KINDS = [
    ('Tailgate_U_glass_paint', 'gloss', '#050506', 2), ('SideMirrors_chrome', 'chrome', '#d8dde2', .5),
    ('Headlights_Lens', 'lens', None, 1), ('Headlights_plastic_black_grained', 'satin', '#2b2d30', 1.5), ('Headlights_body', 'chrome', '#8b9096', 1.5),
    ('Headlights_glass_glossy', 'head', None, 1), ('Headlights_plastic_black_glossy', 'gloss', BLACK, 1.5), ('Headlights_chrome', 'chrome', TRIM, 1.5), ('Headlights_alu', 'chrome', TRIM, 1.5),
    ('lens_red', 'tail', None, 1), ('glass_red', 'tail', None, 1), ('Taillights_Outer_glass_gray', 'lens', None, 1), ('Taillights_Inner_glass_gray', 'lens', None, 1),
    ('lightgray', 'satin', '#a9adb2', 1.5), ('Taillights_Outer_Chrome', 'chrome', TRIM, 2), ('Taillights', 'gloss', BLACK, 2),
    ('Tailgate_U_chrome', 'chrome', TRIM, .25), ('Exterior_chrome', 'chrome', TRIM, .5), ('_chrome', 'chrome', TRIM, .8), ('Chrome_Matte', 'chrome', TRIM, .8), ('aluminium_light', 'chrome', TRIM, 1),
    ('glass_2sided_dark', 'glass', None, 1), ('Gass_1sided', 'glass', None, 1), ('_glass', 'glass', None, 1),
    ('_paint', 'paint', None, 1),
    ('Dashboard', 'matte_int', '#1a1a1c', 2.5), ('SteeringWheel', 'matte_int', '#141416', 2), ('Interior_none', 'matte_int', CARPET, 3), ('Interior_common', 'matte_int', '#1d1d1f', 3), ('Tailgate_U_interior', 'matte_int', '#1d1d1f', 3),
    ('Interior_Color', 'matte_int', 'cabin', 3), ('interior', 'matte_int', 'door', 3), ('Seats', 'matte_int', TAN, 2),
    ('plastic_glossy', 'gloss', BLACK, 1), ('Aluminum_matte_black', 'gloss', BLACK, 1.5), ('plastic', 'matte', PLASTIC, 1.5),
]


def two_tone(m, height, above, below):
    """One color from a height up, another below it."""
    high = m.middles()[:, 1] > height
    return [m.only(high).colored(above), m.only(~high).colored(below)]


def make_room(m):
    """Takes the floor and the cover of the luggage space out, and the backs of the seats forward with the bench."""
    piece, parts = m.pieces(), []
    for k in range(piece.max() + 1):
        p = m.only(piece == k)
        (x, y, z), (_, high, end) = p.box
        if z > 1.15 and end > 2 and high - y < .1 and x < -.4: continue
        parts.append(p.at(z=BENCH) if 1.05 < z and end < 1.4 and y < .8 else p)
    return join(parts)


def third_row(bench):
    """Two small seats behind the bench, made from it."""
    M = np.diag([0.80, 0.86, 0.95, 1.0])
    M[1, 3], M[2, 3] = 0.555 - 0.61 * 0.86, 1.70 - 0.98 * 0.95
    return bench.moved(M)


def wheel():
    """Five split spokes, polished on the face and dark at the sides."""
    rim, front = 0.262, -0.118
    r = np.r_[np.linspace(.05, .085, 3), np.linspace(.11, .225, 5), np.linspace(.238, .2565, 3)]
    t = (r - r[0]) / np.ptp(r)
    x = -0.092 - 0.02 * t ** 2.2 + 0.012 * np.sin(np.pi * t)
    parts = W.barrel(rim, front, 0.11)
    for s in (-1, 1):
        a = s * np.interp(r, [.05, .10, .2565], np.radians([13, 12.5, 11.5]))
        parts.append(W.around(W.spoke(np.c_[x, r, a], W.flares(r, r[0], r[-1], .026 - .005 * t)), 5))
    parts.append(lathe([(-.096, .001), (-.098, .022), (-.0975, .031), (-.092, .034)], 28, linear('#15161a'), 30))
    parts.append(lathe([(-.092, .034), (-.086, .036), (-.084, .062), (-.070, .072)], 28, linear('#8d9095'), 30))
    parts += [W.brake(.176, 0), W.shutter(.235, .03)]
    return W.tire(AXLE[0], .275, rim, 48), join(parts)


def sort(path):
    """The model's parts as (look, mesh, how rough it may get), turned the way the game wants them."""
    turned = np.eye(4)
    turned[:3, :3] = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]]      # its nose points along +X
    # Left and right halves are one part, or a crack would open where they meet
    whole = {}
    for name, _, mesh in File(path).parts():
        whole.setdefault(name.split('/')[-1].replace('_opposite', ''), []).append(mesh.moved(turned))
    parts, steering = [], []
    for name, halves in whole.items():
        if any(s in name for s in SKIP): continue
        look, color, rough = next(k[1:] for k in KINDS if k[0] in name)
        m = join(halves)
        if 'SteeringWheel' in name:
            steering.append(m.colored(color))
            continue
        if 'Tailgate_U_chrome' in name: m = m.only(m.middles()[:, 0] < 0)      # its engine is not sold here
        if 'Seats_B' in name:
            parts.append((look, third_row(m).colored(color), rough * 1.3))
            m = m.at(z=BENCH)
        if name in ('011_Headlights_alu_glossy', '009_Headlights_plastic_black_glossy'):
            # The two round lamps in each headlight are loose pieces of these
            piece = m.pieces()
            for k in range(piece.max() + 1):
                p = m.only(piece == k)
                size = np.ptp(p.V, axis=0)
                lamp = size[0] < .075 and .035 < size[1] < .075
                parts.append(('head' if lamp else look, p.colored(color), rough))
        elif name == '003_Taillights_Outer_glass_red':
            low = m.middles()[:, 1] < .8      # the reflectors in the bumper do not light up
            parts += [('satin', m.only(low).colored('#8c1216'), rough), (look, m.only(~low), rough)]
        elif color == 'cabin':
            m = make_room(m)
            parts += [(look, h, rough) for h in two_tone(m, 1.12, ROOF, CARPET)]
        elif color == 'door': parts += [(look, h, rough) for h in two_tone(m, 1.06, '#1a1a1c', TAN)]
        else: parts.append((look, m.colored(color) if color else m, rough))
    return parts, join(steering)


def badge(radius=.041):
    """A plain round badge."""
    return [lathe([(-.004, .001), (-.004, radius * .74)], 24, linear('#14233f')), lathe([(-.003, radius * .74), (-.007, radius * .8), (-.006, radius * .96), (0, radius)], 24, linear(TRIM), 60)]


def main(path):
    car = Car('x5')
    parts, steering = sort(path)
    parts.append(('matte', underbody(.24, AXLE[1:], AXLE[0] + .05, .60, .90, -2.25, 2.2), 1))
    for look, mesh in finish(parts, 61000): car.add(look, mesh)

    car.look('tx_plate', base=plates.picture(PLATE), rough=.4)
    car.add('tx_plate', plates.plate(-1).moved(place(0, .545, -2.478) @ turn('x', 4)), plates.plate(1).moved(place(0, .945, 2.400) @ turn('x', -6)))
    out = turn('y', -90)      # from facing left to facing the front
    car.add('chrome', *[b.moved(place(0, .968, -2.362) @ turn('x', 55) @ out) for b in badge()], *[b.moved(place(0, 1.130, 2.402) @ turn('x', -10) @ turn('y', 90)) for b in badge()])

    tire, rim = wheel()
    base, bumps = W.tread_pictures()
    car.look('tx_tire', base=base, normal=bumps, rough=.85, size=256, repeat=(24, 1))
    for name, x, z in (('wheel_fl', -TRACK, AXLE[1]), ('wheel_fr', TRACK, AXLE[1]), ('wheel_rl', -TRACK, AXLE[2]), ('wheel_rr', TRACK, AXLE[2])):
        car.wheel(name, (x, AXLE[0], z), tx_tire=tire, metal=rim)
    car.node('steering_wheel', WHEEL_AT)
    car.add('satin_int', steering.plainer(1400, .003), node='steering_wheel')
    for i, at in enumerate(SEATS): car.point(f'seat_{i}', *at)
    car.write(GARAGE + 'x5.glb', dict(source=SOURCE, license='CC BY 4.0'))


if __name__ == '__main__':
    main(sys.argv[1])
