"""The muscle car: "Ford Mustang Shelby GT500" (2020) by Jiaxing. CC BY 4.0.

python3 -I scripts/models/shelby.py <folder of the download>/scene.gltf

The copy used is in github.com/trivedikavya/MUSTANGpreviewbykavyatrivedi. It is complete down to the engine, most of
which nobody sees here. Its cage for the race track is left out, and so are the maker's emblems.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import grille
import plates
import wheels as W

SOURCE = 'https://sketchfab.com/3d-models/ford-mustang-shelby-gt500-0eaa7a16796540f29461ddae05ecdeb3'
SCALE = 0.996                      # to 4.81 m
MIDDLE, GROUND = 2.253, -0.0115    # where the model has the middle of its length, and the road
AXLE = 0.3477, -1.4457, 1.2914     # height, front, rear
TRACK = 0.8395, 0.804              # from the middle to a wheel, front and rear
TIRE = 0.3477, 0.302, 0.272        # radius, width, and the radius of the rim
PLATE = '5GT 500'
SEAT_DOWN = 0.085                  # its seats are too high for people to fit under the roof
WHEEL_AT = -0.3653, 0.8655, -0.236
STRIPE = 0.042, 0.268              # from the middle to where one of the two stripes begins and ends
GRILLE = 2.0, 82                   # the honeycomb: meters across, and cells

BLACK, HOUSING, TRIM = '#0c0d0e', '#0a0b0c', '#cfd3d8'
RIM, DISC, CALIPER = '#50545a', '#8b8d91', '#b0101a'
AMBER, RED, WHITE = '#c8620e', '#8c1216', '#eef0f1'
SEAT, LEATHER, CEILING, CARPET, SCREEN = '#4b4e54', '#222327', '#55575b', '#17181a', '#05070a'

# Out of sight, for racing, or made anew
SKIP = ('Lowerarm', 'Lowrarm', 'Upperarm', 'Subframe', 'Swaybar', 'Steeringbox', 'Strutbar', 'Transmission', 'Engine', 'Supercharger', 'Stut', 'Hub', 'Fueltank', 'Diff', 'Exhaust.L', 'Exhaust.R', 'Tierod', 'Halfshaft', 'Shock', 'Spring', 'Rollcage', 'Badge')
# Loose pieces of these parts, by their number: outer skin among the paint, and emblems
SKIN = {'Bumper.Ft': (4, 0, 79, 1, 84, 37), 'Bumper.Rr': (1, 0, 17), 'Body': (0,)}
REFLECTORS = 3, 16
COBRA = 5
NAME = .32, .1745, .1935           # half its width, and from which height to which
TIPS = .567, .627, .684, .314     # the exhaust: middle of the inner pipe, between the two, middle of the outer one, height


def pieces(m):
    of = m.pieces()
    return [m.only(of == k) for k in range(of.max() + 1)]


def roof(m):
    """The panel between the windshield and the rear window, and what is left: the black around the glass."""
    x, y, z = m.middles().T
    up = unit(m.flat())[:, 1]
    top = (y > 1.2) & (up > .8) & (z > -.18) & (z < .975 - .8 * np.clip(np.abs(x) - .28, 0, 1) ** 2)
    return m.only(top), m.only(~top)


def behind(m):
    """The flat black in the openings of the nose, where the real one has a honeycomb, and the rest."""
    x, y, z = m.middles().T
    ahead = -unit(m.flat())[:, 2]
    x = np.abs(x)
    middle = (x < .52) & (y > .2) & (y < .72)
    side = (x > .53) & (x < .87) & (y > .24) & (y < .42)
    flat = (np.abs(ahead) > .8) & (np.linalg.norm(m.flat(), axis=1) > 2e-4)
    pick = flat & (middle | side)
    return m.only(pick), m.only(~pick)


def sort(path):
    """The parts as (look, mesh, how rough it may get), and those that are not part of the body by name."""
    M = turn('y', 180)
    M[:3, :3] *= SCALE
    M[:3, 3] = 0, -GROUND * SCALE, MIDDLE * SCALE
    parts, apart = [], {}
    add = lambda look, m, color=None, rough=1: parts.append((look, m.colored(color) if color else m, rough))
    for path_, material, m in File(path).parts():
        name = path_.split('/')[-2].replace('GT500.', '')
        what = material['name']
        m.C = m.T = None
        loose = [p.moved(M) for p in pieces(m)]
        m = m.moved(M)
        if 'Wheel' in name:
            if 'Brake' in name: apart.setdefault('calipers', []).append(m)
            elif name == 'Wheel.Bk.L': apart[what] = m
        elif any(name.startswith(s) for s in SKIP) and not name.startswith('ExhaustTip'): continue
        elif name == 'Steer': apart['steering'] = m
        elif name.startswith('Seat'):
            m = m.at(y=-SEAT_DOWN) if name.startswith('Seat.') else m
            add('matte_int', m, SEAT, 2.5)
        elif what == 'leather':
            for p in loose if name == 'Body' else [m]:
                p = p.split((0, 1, 0), 1.09)
                high = p.middles()[:, 1] > 1.09
                add('matte_int', p.only(high), CEILING, 3)
                add('matte_int', p.only(~high), CARPET if name == 'Body' else LEATHER, 2)
        elif name in ('Dash', 'Gauges', 'Screen', 'Shifter', 'Mirror.Int', 'Stalk.Wiper', 'Stalk.Signal', 'Pedal.Gas', 'Pedal.Brake'):
            add('satin_int', m, SCREEN if name == 'Screen' else LEATHER, 2)
        elif name.startswith('Radiator'): add('matte', m, HOUSING, 4)
        elif name.startswith('HeadlightGlass'): add('lens', m)
        elif what == 'tinted_glass': add('glass', m)
        elif what == 'rearlight': add('tail', m, None, .6)
        elif what == 'light': add('head', m, None, .3)
        elif what == 'mirror': add('chrome', m, TRIM, .7)
        elif what == 'white_gloss': add('stripe', m, WHITE, .1)
        elif what == 'orange': add('gloss', m, AMBER, .7)
        elif name.startswith('ExhaustTip'):
            x, y, z = m.middles().T
            from_middle = np.c_[np.abs(x) - np.where(np.abs(x) < TIPS[1], TIPS[0], TIPS[2]), y - TIPS[3]]
            n = unit(m.flat())
            within = (n[:, 0] * np.sign(x) * from_middle[:, 0] + n[:, 1] * from_middle[:, 1] < 0) & (z < z.max() - .03) | (np.hypot(*from_middle.T) < .049)
            add('metal', m.only(~within), '#a6a9ae', .8)
            add('matte', m.only(within), HOUSING, 2)
        elif name.startswith('Headlight'): add('gloss', m, '#1b1c1f', .8)
        elif name == 'Bumper.Ft' and what == 'carpaint':
            for k, p in enumerate(loose):
                # Its name is cut out of the lip, but for the middles of E and B. It is painted on instead, see lettering()
                x, y, z = p.middles().T
                name_ = (y < .19) & (z < -2.2) & (np.abs(x) < .4)
                add('gloss', p.only(name_), BLACK, .1)
                apart.setdefault('lip', []).append(p.only(name_))
                add(*(('paint', p.only(~name_)) if k in SKIN[name] else ('matte', p.only(~name_), HOUSING, 4)))
        elif what == 'carpaint':
            for k, p in enumerate(loose):
                if name == 'Bumper.Rr' and k in REFLECTORS: add('gloss', p, RED, .7)
                elif k in SKIN.get(name, (k,)): add('paint', p)
                else: add('matte', p, HOUSING, 4)
        elif name == 'Body':
            top, rest = roof(m)
            add('paint', top)
            add('gloss', rest, BLACK)
        elif name == 'Bumper.Ft':
            front = join([p for k, p in enumerate(loose) if k != COBRA])
            apart['grille'], rest = behind(front)
            apart.setdefault('lip', []).append(rest)
            add('gloss', rest, BLACK, .8)
        else: add('gloss', m, BLACK, 1.5 if name == 'Wipers' else 1)
    return parts, apart


def inside(parts):
    """Paint and black that is only seen through the windows belongs to the cabin: it takes no color, and its light is
    that of the inside."""
    out = seen([m for _, m, _ in parts], [look == 'lens' for look, _, _ in parts], views=260, size=1500, low=-.3)
    done = []
    for (look, m, rough), outside in zip(parts, out):
        if look not in ('paint', 'gloss'):
            done.append((look, m, rough))
            continue
        x, y, z = m.middles().T
        # Small parts count as a whole: gaps next to the glass let a little of them show
        area, of = np.linalg.norm(m.flat(), axis=1), m.pieces()
        shown = np.bincount(of, area * outside) / np.maximum(np.bincount(of, area), 1e-12)
        cabin = (~spread(m, outside) | (shown < .3)[of]) & (y > .3) & (z > -1.0) & (z < 2.0)
        done += [(look, m.only(~cabin), rough), ('satin_int', m.only(cabin).colored(LEATHER), 2.5)]
    return [p for p in done if len(p[1])]


def arches(m):
    """Paint, and what of it is inside the wheel arches, which are black."""
    mid, n = m.middles(), unit(m.flat())
    inner = np.zeros(len(m), bool)
    for z in AXLE[1:]:
        d = np.c_[mid[:, 1] - AXLE[0], mid[:, 2] - z]
        far = np.linalg.norm(d, axis=1)
        facing = np.abs((n[:, 1:] * d).sum(1)) / np.maximum(far, 1e-6)
        inner |= (far < .47) & (np.abs(mid[:, 0]) < .97) & (mid[:, 1] < .80) & ((facing > .7) | (np.abs(mid[:, 0]) < .80))
    return m.only(~inner), m.only(inner)


def stripes(m):
    """The two stripes from the nose over the roof to the tail, and the rest of the paint."""
    for x in STRIPE: m = m.split((1, 0, 0), x).split((1, 0, 0), -x)
    x, y, z = m.middles().T
    n = unit(m.flat())
    out = np.maximum(n[:, 1], np.where(z < -1.9, -n[:, 2], np.where(z > 1.9, n[:, 2], 0)))
    on = (np.abs(x) > STRIPE[0]) & (np.abs(x) < STRIPE[1]) & (out > .2) & (y > .42)
    return m.only(on), m.only(~on)


def lettering(lip):
    """SHELBY on the lip under the nose, and what it looks like."""
    wide, low, high = NAME
    x, y = np.meshgrid(np.linspace(-wide, wide, 33), np.linspace(low, high, 6))
    m = grid(np.stack([x, y + .003, lip.depth(x, y) - .003], -1))      # clear of the lip, or it would flicker from afar
    m.N = np.where(m.N[:, 1:2] < 0, -m.N, m.N)
    m.right_side_out()
    m.T = np.c_[.5 - m.V[:, 0] / wide / 2, (high + .003 - m.V[:, 1]) / (high - low)]
    picture = Image.new('RGBA', (1024, 64), WHITE + '00')
    for letter, at in zip('SHELBY', (.265, .159, .053, -.053, -.155, -.262)):
        part = plates.words(letter, 60, WHITE, 'ExtraBold')
        part = part.crop(part.getbbox()).resize((104, 54), Image.LANCZOS)
        picture.alpha_composite(part, (round((.5 - at / wide / 2) * 1024) - 52, 5))
    return m, picture


def main(path):
    car = Car('shelby')
    parts, apart = sort(path)
    skins = []
    for look, m, rough in parts:
        if look != 'paint': skins.append((look, m, rough))
        else:
            skin, arch = arches(m)
            skins += [('paint', skin, rough), ('matte', arch.colored(HOUSING), 4)]
    parts = inside([p for p in skins if len(p[1])])
    parts.append(('matte', underbody(.175, AXLE[1:], AXLE[0] + .04, .60, .74, -2.05, 1.74), 1))
    done = finish(parts, 118000)
    paint = join([m for look, m in done if look == 'paint'])
    line, paint = stripes(paint)
    car.add('paint', paint)
    car.add('stripe', line.colored(WHITE))
    for look, m in done:
        if look != 'paint': car.add(look, m)

    wide, cells = GRILLE
    car.look('tx_grille', **grille.look(cells))
    car.add('tx_grille', grille.lay(apart['grille'].plainer(2500, .001), wide, 0))
    car.look('tx_plate', base=plates.picture(PLATE), rough=.4)
    car.add('tx_plate', plates.plate(1).moved(place(0, .600, 2.372) @ turn('x', 12)))

    name, picture = lettering(join(apart['lip']))
    car.look('decal', base=picture, rough=.2, cutout=True)
    car.add('decal', name)

    at_hub = lambda m: m.at(TRACK[1], -AXLE[0], -AXLE[2])
    rim = at_hub(join([apart['glossblack'], apart['lambert1']])).plainer(9000, .0005).colored(RIM)
    disc = at_hub(apart['plate']).plainer(900, .002).colored(DISC)
    base, bumps = W.tread_pictures()
    car.look('tx_tire', base=base, normal=bumps, rough=.85, size=256, repeat=(26, 1))
    for name, x, z in (('fl', -TRACK[0], AXLE[1]), ('fr', TRACK[0], AXLE[1]), ('rl', -TRACK[1], AXLE[2]), ('rr', TRACK[1], AXLE[2])):
        car.wheel(f'wheel_{name}', (x, AXLE[0], z), tx_tire=W.tire(*TIRE, 64), alloy=rim, metal=disc, satin=W.shutter(.262, .09))
        # Its caliper stands still while it turns
        own = next(c for c in apart['calipers'] if (c.box[0] + c.box[1])[0] * x > 0 and abs((c.box[0] + c.box[1])[2] / 2 - z) < .4)
        car.node(f'caliper_{name}', (x, AXLE[0], z))
        car.add('satin', own.plainer(700, .002).colored(CALIPER), node=f'caliper_{name}')
    car.node('steering_wheel', WHEEL_AT)
    car.add('satin_int', apart['steering'].plainer(2200, .002).colored(LEATHER), node='steering_wheel')
    car.write(GARAGE + 'shelby.glb', dict(source=SOURCE, author='Jiaxing', license='CC BY 4.0'))


if __name__ == '__main__':
    main(sys.argv[1])
