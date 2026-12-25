"""The big SUV: BMW X5 (G05) by BMW Car IT, in the version of github.com/loveconnor/3d-vehicles. CC BY 4.0.

python3 -I scripts/models/x5.py <bmw-x5-v1.glb>
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import wheels as W

SOURCE = 'https://github.com/bmwcarit/digital-car-3d and https://github.com/loveconnor/3d-vehicles'
AXLE = 0.3749, -1.578, 1.418       # height, front, rear
TRACK = 0.811

TRIM, BLACK, PLASTIC, CARPET = '#c3c7cc', '#08090a', '#17181a', '#1c1c1e'
TAN, ROOF = '#7b5235', '#77736d'

# Parts nobody can see, and those that are made anew
SKIP = ('Wheel', 'rim', 'Hub', 'spoke', 'Sphere', 'Brake', 'Registration', 'license', 'ChargingFlap_P', 'ChargingFlap_A', 'Hood_interior', 'Hood_void', 'roundel', 'Roundel', 'Seats_B_none', 'Seats_F_none')
# Part of the name -> look, color, how rough it may get. The first that fits counts.
KINDS = [
    ('Tailgate_U_glass_paint', 'gloss', '#050506', 2), ('SideMirrors_chrome', 'chrome', '#d8dde2', 2),
    ('Headlights_Lens', 'lens', None, 1), ('Headlights_plastic_black_grained', 'satin', '#2b2d30', 1.5), ('Headlights_body', 'chrome', '#8b9096', 1.5),
    ('Headlights_glass_glossy', 'head', None, 1), ('Headlights_plastic_black_glossy', 'gloss', BLACK, 1.5), ('Headlights_chrome', 'chrome', TRIM, 1.5), ('Headlights_alu', 'chrome', TRIM, 1.5),
    ('lens_red', 'tail', None, 1), ('glass_red', 'tail', None, 1), ('Taillights_Outer_glass_gray', 'lens', None, 1), ('Taillights_Inner_glass_gray', 'lens', None, 1),
    ('lightgray', 'satin', '#a9adb2', 1.5), ('Taillights_Outer_Chrome', 'chrome', TRIM, 2), ('Taillights', 'gloss', BLACK, 2),
    ('Exterior_Chrome_Matte', 'chrome', TRIM, 1), ('chrome_mat', 'chrome', TRIM, 1), ('_chrome', 'chrome', TRIM, 1), ('aluminium_light', 'chrome', TRIM, 1),
    ('glass_2sided_dark', 'glass', None, 1), ('Gass_1sided', 'glass', None, 1), ('_glass', 'glass', None, 1),
    ('_paint', 'paint', None, 1),
    ('Dashboard', 'matte_int', '#1a1a1c', 2.5), ('SteeringWheel', 'matte_int', '#141416', 2), ('Interior_none', 'matte_int', CARPET, 3), ('Interior_common', 'matte_int', '#1d1d1f', 3), ('Tailgate_U_interior', 'matte_int', '#1d1d1f', 3),
    ('Interior_Color', 'matte_int', 'cabin', 3), ('interior', 'matte_int', 'door', 3), ('Seats', 'matte_int', TAN, 2),
    ('plastic_glossy', 'gloss', BLACK, 1.2), ('Aluminum_matte_black', 'gloss', BLACK, 1.5), ('plastic', 'matte', PLASTIC, 1.5),
]


def two_tone(m, above, high, low):
    """One color from a height up, another below it."""
    top, bottom = m.only(m.middles()[:, 1] > above), m.only(m.middles()[:, 1] <= above)
    return join([top.colored(high), bottom.colored(low)])


def third_row(bench):
    """Two small seats behind the bench, made from it."""
    M = np.diag([0.80, 0.86, 0.95, 1.0])
    M[1, 3], M[2, 3] = 0.50 - 0.61 * 0.86, 1.70 - 0.98 * 0.95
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
    return W.tire(AXLE[0], .275, rim), join(parts)


def main(path):
    turned = np.eye(4)
    turned[:3, :3] = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]]      # its nose points along +X
    parts = []
    for name, material, mesh in File(path).parts():
        name = name.split('/')[-1]
        if any(s in name for s in SKIP): continue
        kind = next((k for k in KINDS if k[0] in name), None)
        assert kind, name
        _, look, color, rough = kind
        m = mesh.moved(turned)
        if 'Seats_B' in name:
            parts.append([look, third_row(m).colored(color), rough * 1.3])
            m = m.at(z=-0.10)
        if name == '011_Headlights_alu_glossy' or name == '009_Headlights_plastic_black_glossy':
            # The two round lamps in each headlight are loose pieces of these
            piece = m.pieces()
            for k in range(piece.max() + 1):
                p = m.only(piece == k)
                size = np.ptp(p.V, axis=0)
                lamp = size[0] < .075 and size[1] > .035 and size[1] < .075
                parts.append(['head' if lamp else look, p.colored(color), rough])
            continue
        if color == 'cabin': m = two_tone(m, 1.12, ROOF, CARPET)
        elif color == 'door': m = two_tone(m, 1.06, '#1a1a1c', TAN)
        elif color: m = m.colored(color)
        parts.append([look, m, rough])
    return parts


if __name__ == '__main__':
    main(sys.argv[1])
