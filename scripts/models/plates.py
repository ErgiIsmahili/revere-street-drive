"""Massachusetts number plates: the red ones of today, and the green ones that cars of the eighties still wear."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from kit import Mesh, grid, join

SIZE = 0.305, 0.152
FONTS = '/usr/share/fonts/opentype/inter/Inter-{}.otf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def words(text, height, color, weight='Bold', wide=1.0):
    """The text on its own, `height` pixels tall, squeezed to `wide` of its width."""
    path = next(p for p in (f.format(weight) for f in FONTS) if os.path.exists(p))
    font = ImageFont.truetype(path, height * 2)
    box = font.getbbox(text)
    im = Image.new('RGBA', (box[2] - box[0] + 8, box[3] - box[1] + 8), color + '00')
    ImageDraw.Draw(im).text((4 - box[0], 4 - box[1]), text, color, font)
    k = height / (font.getbbox('H')[3] - font.getbbox('H')[1])
    return im.resize((round(im.width * k * wide), round(im.height * k)), Image.LANCZOS)


def picture(text, old=False):
    """What is printed on the plate."""
    w, h = 512, 256
    im = Image.new('RGB', (w, h), '#eef0ec' if old else '#f3f4f4')
    draw = ImageDraw.Draw(im)
    main, small = ('#1f5a45', '#1f5a45') if old else ('#b3202c', '#2c4f9e')
    draw.rounded_rectangle((7, 7, w - 8, h - 8), 22, outline=main if old else '#c9cccf', width=4)
    put = lambda part, x, y: im.paste(part, (round(x - part.width / 2), round(y - part.height / 2)), part)
    for x in (92, w - 92):
        for y in (24, h - 24): draw.ellipse((x - 7, y - 7, x + 7, y + 7), fill='#5b5f63')
    big = words(text, 112, main, 'SemiBold', 0.80)
    if big.width > w - 56: big = big.resize((w - 56, big.height), Image.LANCZOS)
    if old:
        put(big, w / 2, h * 0.44)
        put(words('MASSACHUSETTS', 23, small, 'Bold', 1.05), w / 2, h * 0.83)
    else:
        put(big, w / 2, h * 0.53)
        put(words('Massachusetts', 25, small, 'SemiBoldItalic'), w / 2, h * 0.145)
        put(words('The Spirit of America', 17, small, 'SemiBold'), w / 2, h * 0.875)
    return im


def plate(facing=-1):
    """A plate around the origin that faces the front (-1) or the back (1) of the car."""
    w, h = SIZE[0] / 2, SIZE[1] / 2
    r, a = 0.012, np.linspace(0, np.pi / 2, 4)
    rim = np.vstack([np.c_[sx * (w - r) + r * np.cos(a + t), sy * (h - r) + r * np.sin(a + t)] for sx, sy, t in ((1, 1, 0), (-1, 1, np.pi / 2), (-1, -1, np.pi), (1, -1, 3 * np.pi / 2))])
    n = len(rim)
    V = np.c_[np.vstack([[0, 0], rim]), np.full(n + 1, 0.0)]
    front = Mesh(V, [(0, k + 1, (k + 1) % n + 1) for k in range(n)], np.tile([0, 0, 1.0], (n + 1, 1)))
    front.T = np.c_[0.5 + V[:, 0] / SIZE[0], 0.5 - V[:, 1] / SIZE[1]]
    edge = grid([np.c_[rim, np.zeros(n)], np.c_[rim, np.full(n, -0.004)]], closed=True).shade(30)
    edge.T = np.full((len(edge.V), 2), 0.05)
    m = join([front, edge])
    return m if facing > 0 else m.moved(np.diag([-1.0, 1, -1, 1]))
