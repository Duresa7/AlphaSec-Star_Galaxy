"""Thranta-class corvette, following the SWTOR Esseles and the ships at Balmorra and Rishi.

Form from shapes/thranta.py. The bow is one rounded shell with the bridge slit cut across
it under a visor. Behind it come fat upright drums and a thick round wheel a side, a slim tube with
an orange saddle over a lit service trench, a tower drum crossed by two side hubs, and two
ring drives inside an X of four ribbed engine boxes.
"""

import math

import numpy as np

from kit import COAT, MECH, SECOND, Ship, V, curve, newell, poly_area, unit
from plating import Face, Patch, Skin, edge, face, lightbar, loft, panel, plated, revolve, slab, trench, wheel

WHITE = "A1"
# the bow by height: half width, foremost point, half width of the thin trailing fin
WIDE = curve((-0.147, 0.0085), (-0.120, 0.0120), (-0.098, 0.0180), (-0.076, 0.0270), (-0.050, 0.0360), (-0.012, 0.0410), (0.010, 0.0420), (0.036, 0.0395), (0.062, 0.0300), (0.084, 0.0185), (0.106, 0.0125), (0.136, 0.0085))
NOSE = curve((-0.147, 0.4170), (-0.110, 0.4400), (-0.070, 0.4630), (-0.030, 0.4810), (0.000, 0.4850), (0.030, 0.4820), (0.064, 0.4640), (0.100, 0.4410), (0.136, 0.4200))
FIN = curve((-0.147, 0.0055), (-0.100, 0.0085), (0.0, 0.0110), (0.090, 0.0085), (0.136, 0.0055))
TAIL = 0.350
SLIT = (-0.0125, 0.0090)
R = 0.0455  # the neck
TOWER = V(0, -0.108, 0)


def build():
    s = Ship("thranta_corvette", "thranta", seed=59, engine=(1.0, 0.92, 0.70))
    if s.light:
        s.plate_scale, s.bend_scale = 3.0, 3.6
    s.cool = 0.88
    bow(s)
    shoulders(s)
    neck(s)
    tower(s)
    core(s)
    with s.mirrored():
        cheek(s)
        ports(s)
        side_hub(s)
        beams(s)
        main_drive(s)
        for sg in (1, -1):
            box_drive(s, sg)
    return s


# -- bow -----------------------------------------------------------------------


def section(a, z, wide=None, nose=None, fin=None):
    """Point on the bow at height z. a runs from the starboard tail round the nose to port."""
    w, n, f = WIDE(z) if wide is None else wide(z), NOSE(z) if nose is None else nose(z), FIN(z) if fin is None else fin(z)
    side = 1 if a < 0.5 else -1
    t = min(a, 1 - a) * 2  # 0 at the tail, 1 at the nose
    deep = min(0.052, (n - TAIL) * 0.72)
    if t < 0.36:
        k = t / 0.36
        k = k * k * (3 - 2 * k) * 0.35 + k * 0.65
        return V(side * (f + (w - f) * k), TAIL + (n - deep - TAIL) * t / 0.36, z)
    e = (t - 0.36) / 0.64 * math.pi / 2
    return V(side * w * math.cos(e) ** 0.86, n - deep + deep * math.sin(e) ** 0.94, z)


# Paint lines on the blade as (place round the nose, height): 0 is the tail, 1 the nose. The outer
# stripe starts at the front corner of the tip and falls aft at about 41 degrees, as in the profile.
ABOVE = (((0, 0.076), (0.54, 0.111), (1, 0.1355)), ((0, 0.020), (0.54, 0.073), (1, 0.098)), ((0, -0.013), (0.275, 0.009), (0.54, 0.031), (1, 0.056)))
BELOW = (((0, -0.089), (0.54, -0.122), (1, -0.1465)), ((0, -0.030), (0.54, -0.083), (1, -0.108)), ((0, -0.047), (0.54, -0.047), (1, -0.047)))


def bow(s):
    trim, s.trim, s.patches = s.trim, 0.10, False  # broad calm shells
    for z0, z1, lines in ((SLIT[1], 0.136, ABOVE), (SLIT[0], -0.147, BELOW)):
        f = Skin(s, lambda a, b: section(a, z0 + (z1 - z0) * b), (0.0125, 0.0105), (0, 0.40, (z0 + z1) / 2), res=(72, 48))
        height = lambda z: (z - z0) / (z1 - z0)
        cuts = [((q, -0.01), (q, 1.01)) for q in (0.27, 0.73)] + [((0.5, -0.01), (0.5, 1.01))]
        for line in lines:
            for (t0, h0), (t1, h1) in zip(line, line[1:]):
                cuts += [((t0 / 2, height(h0)), (t1 / 2, height(h1))), ((1 - t0 / 2, height(h0)), (1 - t1 / 2, height(h1)))]

        def coat(a, b):
            t = min(a, 1 - a) * 2
            z = abs(z0 + (z1 - z0) * b)
            tip, foot, brow = (abs(float(np.interp(t, *zip(*line)))) if line[0][1] * z1 > 0 or t > 0.275 else 0.0 for line in lines)
            return COAT if z < brow or foot < z < tip else s.coat

        plated(s, f, cuts=cuts, size=0.115, busy=0.12, coat=coat)
        # tip plate with its own panels, and the thin back of the fin
        rim = np.array([section(a, z1) for a in np.linspace(0, 1, 15 if s.full else 9)])
        sg = 1 if z1 > 0 else -1
        s.trim, s.patches = 1.0, True
        face(s, rim if newell(rim)[2] * sg > 0 else rim[::-1], [((-0.05, 0.385), (0.05, 0.385))], size=0.030, busy=1.6, tint=0.95)
        with s.at((0, 0.372, z1), z=(0, 0, sg)):
            s.box((0, 0, -0.0002), (0.0070, 0.0160, 0.0016), "GRILLE", taper=0.1, tint=0.6)
        with s.at((0, 0.400, z1), z=(0, 0, sg)):
            s.box((0, 0, -0.0002), (0.0080, 0.0120, 0.0018), SECOND, taper=0.12)
        s.trim, s.patches = 0.10, False
        for z in ((z0, z1),):
            q = np.array([(FIN(z[0]), TAIL, z[0]), (-FIN(z[0]), TAIL, z[0]), (-FIN(z[1]), TAIL, z[1]), (FIN(z[1]), TAIL, z[1])])
            face(s, q if newell(q)[1] < 0 else q[::-1], size=0.08, along=(0, 0, 1), busy=0.4)
        # heavy lips round the slit: the upper one is a brow that hangs out over it
        ring(s, z0, 0.0034 if z0 > 0 else 0.0006, -0.0125, 1 if z0 > 0 else -1)
    s.trim, s.patches = trim, True
    # the bridge band, sunk deep behind the brow
    inset = lambda d: (lambda z: WIDE(z) - d, lambda z: NOSE(z) - d)
    m = (SLIT[0] + SLIT[1]) / 2
    n = 40 if s.full else 14

    def band(za, zb, d, lo, hi, tile, tint):
        for i in range(n):
            a0, a1 = lo + (hi - lo) * i / n, lo + (hi - lo) * (i + 1) / n
            q = np.array([section(a0, za, *inset(d)), section(a1, za, *inset(d)), section(a1, zb, *inset(d)), section(a0, zb, *inset(d))])
            q = q if newell(q).dot(q.mean(0) - V(0, 0.40, m)) > 0 else q[::-1]
            s.add(q, s.patch_uv(tile, 0.006, abs(zb - za), ((0, 0), (1, 0), (1, 1), (0, 1))), tint=tint)

    band(*SLIT, 0.0115, 0.0, 1.0, "S0", 0.42)
    if s.full:  # grey ribs above and below the glass
        for z, h, d in ((0.0062, 0.0022, 0.0098), (-0.0062, 0.0030, 0.0088), (-0.0103, 0.0026, 0.0076)):
            band(z - h / 2, z + h / 2, d, 0.14, 0.86, "METAL", 0.62)
            for e in (-h / 2, h / 2):
                for i in range(n):
                    a0, a1 = 0.14 + 0.72 * i / n, 0.14 + 0.72 * (i + 1) / n
                    q = np.array([section(a0, z + e, *inset(d)), section(a1, z + e, *inset(d)), section(a1, z + e, *inset(0.0115)), section(a0, z + e, *inset(0.0115))])
                    panel(s, q if newell(q)[2] * e > 0 else q[::-1], tint=0.45)
    # one thin amber line, broken into a few long panes
    cells = ((0.290, 0.352), (0.360, 0.440), (0.448, 0.552), (0.560, 0.640), (0.648, 0.710))
    for a0, a1 in cells:
        bits = 5 if s.full else 2  # follow the curve of the bow
        for j in range(bits):
            g0, g1 = a0 + (a1 - a0) * j / bits, a0 + (a1 - a0) * (j + 1) / bits
            q = np.array([section(a, zz, *inset(0.0100)) for a, zz in ((g1, 0.0016), (g0, 0.0016), (g0, -0.0012), (g1, -0.0012))])
            q = q if -newell(q).dot(q.mean(0) - V(0, 0.40, m)) > 0 else q[[1, 0, 3, 2]]
            s.panes.append((q, 0, 1.0))
    s.lamp((0, NOSE(0) - 0.004, -0.0095), up=(0, 1, 0), kind="guide", size=0.0011)


def ring(s, z, out, inn, sg):
    """Edge of the slit: a bright lip and the dark return behind it."""
    n = 36 if s.full else 14
    g = lambda a, d, zz: section(a, z, lambda q: WIDE(q) + d, lambda q: NOSE(q) + d) + V(0, 0, zz)
    for i in range(n):
        a0, a1 = 0.10 + 0.8 * i / n, 0.10 + 0.8 * (i + 1) / n
        for (d0, z0), (d1, z1), tint in (((0, 0.0062 * sg), (out, 0.0046 * sg), 1.0), ((out, 0.0046 * sg), (out, 0.0), 0.80), ((out, 0.0), (inn, 0.0), 0.38)):
            q = np.array([g(a0, d0, z0), g(a1, d0, z0), g(a1, d1, z1), g(a0, d1, z1)])
            want = V(0, 0, -sg) if d1 == inn else q.mean(0) - V(0, 0.40, z)
            panel(s, q if newell(q).dot(want) > 0 else q[::-1], tint=tint, along=q[1] - q[0])


GUNMETAL = 0.76  # bare metal, a shade greyer than the painted shells


def shoulders(s):
    """Fat upright drums of bare metal that widen towards their ends, above and below the wheel."""
    c = V(0, 0.3955, 0)
    n = 34 if s.full else 56
    for sg in (1, -1):
        d = (0, 0, sg)
        k = dict(n=n, parts=2, up=(0, 1, 0), busy=0.35, tint=GUNMETAL)
        revolve(s, c, d, [(0.012, 0.0375), (0.0580, 0.0395)], size=0.06, **k)
        revolve(s, c, d, [(0.0595, 0.0405), (0.0830, 0.0425)], size=0.06, **k)
        s.annulus(c + V(0, 0, 0.0593 * sg), (0, 0, -sg), 0.0370, 0.0405, 34 if s.full else 16, "RIBS", tint=0.4)
        s.lathe(c, d, [(h, q, "METAL") for h, q in ((0.0842, 0.0432), (0.0955, 0.0434), (0.0988, 0.0424), (0.1010, 0.0398), (0.1022, 0.0350), (0.1025, 0.0255))], n=44 if s.full else 18, tint=1.18)
        s.annulus(c + V(0, 0, 0.0838 * sg), (0, 0, -sg), 0.0400, 0.0432, 34 if s.full else 16, "RIBS", tint=0.4)
        s.lathe(c + V(0, 0, 0.1020 * sg), d, [(0, 0.0260, "METAL"), (0.0022, 0.0240, "METAL"), (0.0050, 0.0190, "METAL"), (0.0085, 0.0165, "METAL"), (0.0100, 0.0130, "METAL"), (0.0100, 0.0, "METAL")], n=30 if s.full else 14, tint=0.95)
        for sx in (-1, 1):  # covers and vents on the outer faces
            if s.full:
                with s.at((sx * 0.0395, 0.3955, 0.0480 * sg), x=(0, 1, 0), z=(sx, 0, 0)):
                    s.box((-0.007, 0, 0), (0.0100, 0.0200, 0.0014), "METAL", taper=0.08, tint=0.85)
                    for k_ in range(3):
                        s.box((0.008, 0.0044 * (k_ - 1), -0.0003), (0.0090, 0.0020, 0.0014), "METAL", taper=0.1, tint=0.5)
            with s.painted():
                f = Face(s, np.array([(sx * 0.0405, 0.4035, 0.0330 * sg), (sx * 0.0405, 0.4145, 0.0330 * sg), (sx * 0.0405, 0.4145, 0.0365 * sg), (sx * 0.0405, 0.4035, 0.0365 * sg)])[:: sx * sg])
                slab(s, f, f.poly, 0.0, low=-0.004)


def cheek(s):
    """Thick wheel of bare metal: a drum, a fat rounded rim, an orange line and a domed hub with twin guns."""
    c = V(0, 0.408, -0.001)
    x = (1, 0, 0)
    s.lathe(c, x, [(0.0280, 0.0378, "METAL"), (0.0490, 0.0386, "METAL"), (0.0492, 0.0368, "METAL"), (0.0503, 0.0368, "RIBS")], n=44 if s.full else 18, tint=1.05)
    rim = curve((0.0, 0.0368), (0.18, 0.0398), (0.38, 0.0406), (0.60, 0.0388), (0.80, 0.0345), (0.92, 0.0300), (1.0, 0.0250))
    out = curve((0.0, 0.0503), (0.18, 0.0530), (0.38, 0.0590), (0.60, 0.0655), (0.80, 0.0694), (0.92, 0.0702), (1.0, 0.0704))  # must keep rising, or the face turns inside out
    s.lathe(c, x, [(float(out(k)), float(rim(k)), "METAL") for k in np.linspace(0, 1, 13 if s.full else 5)], n=44 if s.full else 18, tint=1.18)
    n = 40 if s.full else 16
    s.lathe(c + V(0.0704, 0, 0), x, [(0, 0.0250, "METAL"), (-0.0110, 0.0240, "RIBS")], n=n, tint=0.35)
    s.annulus(c + V(0.0600, 0, 0), x, 0.0180, 0.0245, n, "RIBS", tint=0.3)
    with s.painted():
        wheel(s, c + V(0.0645, 0, 0), x, 0.0222, 0.0243, 12, light_n=8)
    s.lathe(c + V(0.0600, 0, 0), x, [(0, 0.0212, "METAL"), (0.0060, 0.0208, "METAL"), (0.0105, 0.0185, "METAL"), (0.0140, 0.0140, "METAL"), (0.0158, 0.0080, "METAL"), (0.0163, 0.0, "METAL")], n=30 if s.full else 14, tint=0.78)
    # gun cradle and long sleeved barrels
    s.box((0.0785, c[1] - 0.004, c[2] - 0.0085), (0.0070, 0.0200, 0.0170), SECOND, taper=0.1)
    for z in (-0.0062, 0.0062):
        a = V(0.0800, c[1] - 0.010, c[2] + z)
        s.box(a + V(0, -0.002, -0.0036), (0.0066, 0.0110, 0.0072), "METAL", taper=0.12, tint=0.8)
        s.tube(a, a + V(0, 0.034, 0), 0.0030, 0.0027, n=12, cap0=True, tint=0.95)
        s.tube(a + V(0, 0.034, 0), a + V(0, 0.072, 0), 0.0021, n=10, tint=0.75)
        s.tube(a + V(0, 0.072, 0), a + V(0, 0.098, 0), 0.0015, n=8, tint=0.7)
        s.tube(a + V(0, 0.094, 0), a + V(0, 0.103, 0), 0.0023, n=10, cap0=True, captint=0.2, tint=0.6)
        if s.full:
            for k in range(4):
                s.tube(a + V(0, 0.037 + 0.006 * k, 0), a + V(0, 0.0395 + 0.006 * k, 0), 0.0027, n=10, cap0=True, tint=0.6)


# -- neck ----------------------------------------------------------------------


def tube_skin(s, y0, y1, r, t0, t1, z=0.0, lift=0.0, cuts=(), steps=30, **k):
    """Length of the neck. Angles in turns from starboard, over the top. r may be a profile."""
    rad = r if callable(r) else (lambda y: r)
    long = 0 if not callable(r) else 0.018

    def at(a, b):
        y, t = y0 + (y1 - y0) * b, 2 * math.pi * (t0 + (t1 - t0) * a)
        return V(rad(y) * math.cos(t), y, z + (rad(y) + lift) * math.sin(t))

    f = Skin(s, at, (2 * math.pi * 0.046 / steps, long), (0, (y0 + y1) / 2, z), res=(40, 24 if long else 4))
    return plated(s, f, cuts=cuts, **k)


def neck(s):
    z = -0.0060
    n = 34 if s.full else 16
    # dark core, seen in the trench and between the shells
    s.lathe((0, 0.352, z), (0, -1, 0), [(0, 0.0390, "RIBS"), (0.405, 0.0390, "RIBS")], n=20, tint=0.3)
    # forward length: orange down the back, ending in a slant, silver flanks
    slant = lambda a: 0.36 + 0.34 * (1 - abs(a - 0.5) * 2)

    def paint(a, b):
        return COAT if abs(a - 0.5) < 0.30 and b > 0.62 - 1.55 * (0.30 - abs(a - 0.5)) * 0.62 else s.coat

    tube_skin(s, 0.356, 0.166, R, 0.001, 0.499, z, steps=n, cuts=[((0.20, 0.62), (0.20, 1.01)), ((0.80, 0.62), (0.80, 1.01)), ((0.20, 0.62), (0.5, 0.31)), ((0.80, 0.62), (0.5, 0.31)), ((0.5, -0.01), (0.5, 1.01))], size=0.085, busy=0.5, coat=paint)
    tube_skin(s, 0.356, 0.166, R * 0.985, 0.501, 0.999, z, steps=n, cuts=[((0.17, -0.01), (0.17, 1.01)), ((0.83, -0.01), (0.83, 1.01)), ((0.26, -0.01), (0.26, 1.01)), ((0.74, -0.01), (0.74, 1.01))], size=0.10, busy=0.5, coat=lambda a, b: COAT if 0.17 < min(a, 1 - a) < 0.26 else s.coat)
    # under the saddle the lower shell sits deeper, leaving a trench of lights along each side
    tube_skin(s, 0.164, -0.052, R * 0.985, 0.545, 0.955, z, steps=n, cuts=[((0.10, -0.01), (0.10, 1.01)), ((0.90, -0.01), (0.90, 1.01)), ((0.20, -0.01), (0.20, 1.01)), ((0.80, -0.01), (0.80, 1.01))], size=0.10, busy=0.6, coat=lambda a, b: COAT if 0.10 < min(a, 1 - a) < 0.20 else s.coat)
    for sx in (-1, 1):
        q = [V(sx * 0.0405, -0.044, z + 0.0040), V(sx * 0.0405, 0.160, z + 0.0040), V(sx * 0.0405, 0.160, z - 0.0115), V(sx * 0.0405, -0.044, z - 0.0115)]
        q = q if sx > 0 else [q[1], q[0], q[3], q[2]]
        trench(s, *q, V(sx, 0, 0), 0.0050, windows=0.8, busy=1.3, buttress=0.030)
    # the raised saddle, one long blister with a silver collar aft
    rad = curve((0.170, 0.0462), (0.160, 0.0478), (0.140, 0.0515), (0.110, 0.0535), (0.060, 0.0540), (0.010, 0.0518), (-0.014, 0.0500))
    tube_skin(s, 0.170, -0.014, rad, 0.000, 0.500, z + 0.004, steps=n, size=0.085, busy=0.45,
              cuts=[((-0.01, 0.80), (1.01, 0.80)), ((-0.01, 0.875), (1.01, 0.875)), ((0.16, 0.30), (0.16, 0.81)), ((0.84, 0.30), (0.84, 0.81)), ((-0.01, 0.16), (0.16, 0.30)), ((1.01, 0.16), (0.84, 0.30)), ((0.5, -0.01), (0.5, 0.80))],
              coat=lambda a, b: s.coat if 0.80 < b < 0.875 else s.coat if min(a, 1 - a) < 0.16 and b > 0.24 and b < 0.8 else COAT)
    # fine white line that follows the paint edge
    lip_ring(s, -0.014, 0.0500, 0.0395, z + 0.004, (0.0, 0.5), -1)
    lip_ring(s, 0.170, 0.0462, 0.0440, z + 0.004, (0.0, 0.5), 1)
    for sx in (-1, 1):  # underside of the overhang
        ys = np.linspace(0.168, -0.014, 14 if s.full else 7)
        for y0, y1 in zip(ys, ys[1:]):
            q = np.array([(sx * rad(y0), y0, z + 0.004), (sx * rad(y1), y1, z + 0.004), (sx * 0.0395, y1, z + 0.004), (sx * 0.0395, y0, z + 0.004)])
            panel(s, q if newell(q)[2] < 0 else q[::-1], tint=0.6, along=(0, 1, 0))
    # collar into the tower
    tube_skin(s, -0.018, -0.050, 0.0478, 0.0, 0.5, z + 0.003, steps=n, size=0.06, busy=0.2)
    s.lathe((0, -0.050, z), (0, -1, 0), [(0, 0.0445, "METAL"), (0.004, 0.0400, "RIBS"), (0.014, 0.0400, "RIBS"), (0.016, 0.0430, "METAL"), (0.022, 0.0425, "METAL")], n=n, tint=0.75)
    keel(s, z)
    gussets(s)
    s.ballgun((0, 0.268, z + R), s=0.8)
    s.mast((0.010, 0.095, z + 0.0565), 0.022)
    if s.full:  # service hatches along the spine
        for y in (0.206, 0.040, 0.004):
            with s.at((0, y, z + (R if y > 0.17 else rad(y) + 0.0040))):
                s.box((0, 0, 0), (0.0120, 0.0100, 0.0014), SECOND, taper=0.08)
                s.tube((0, 0, 0.0012), (0, 0, 0.0021), 0.0036, 0.0033, n=12, capuv="HATCH")


def lip_ring(s, y, r0, r1, z, span, sg):
    """End of a curved shell: the thickness you see from ahead or behind."""
    n = 20 if s.full else 8
    ts = [2 * math.pi * (span[0] + (span[1] - span[0]) * i / n) for i in range(n + 1)]
    at = lambda t, r: V(r * math.cos(t), y, z + r * math.sin(t))
    for a, b in zip(ts, ts[1:]):
        q = np.array([at(a, r0), at(b, r0), at(b, r1), at(a, r1)])
        panel(s, q if newell(q)[1] * sg > 0 else q[::-1], tint=0.75, along=q[1] - q[0])


def keel(s, z):
    """Faceted fairing under the throat, striped like the blade."""
    def cut(y, w, d):
        top, low = z - 0.030, z - R - d
        half = [(w * 1.15, top), (w, low + d * 0.55), (w * 0.62, low)]
        return np.array([(x, y, zz) for x, zz in half] + [(-x, y, zz) for x, zz in half[::-1]])

    rings = [cut(0.352, 0.0245, 0.0150), cut(0.300, 0.0250, 0.0165), cut(0.232, 0.0225, 0.0130), cut(0.200, 0.0160, 0.0040)]
    loft(s, rings, look=lambda i, j: None if i == 5 else dict(coat=COAT if j == 0 and i != 2 else s.coat, size=0.075, busy=0.8), along=(0, 1, 0))
    r = rings[-1]
    face(s, r if newell(r)[1] < 0 else r[::-1], size=0.06, along=(1, 0, 0))


def gussets(s):
    """Thin swept webs between the neck and the fin."""
    for sg in (1, -1):
        a, b, c = V(0, 0.236, -0.006 + 0.044 * sg), V(0, TAIL, 0.066 * sg), V(0, TAIL, 0.030 * sg)
        for sx in (-1, 1):
            q = np.array([p + V(sx * (0.0045 if k == 0 else 0.0060), 0, 0) for k, p in enumerate((a, b, c))])
            with s.painted():
                face(s, q if newell(q)[0] * sx > 0 else q[::-1], size=0.10, busy=0.3)
        q = np.array([a + V(0.0045, 0, 0), a - V(0.0045, 0, 0), b - V(0.0060, 0, 0), b + V(0.0060, 0, 0)])
        panel(s, q if newell(q)[2] * sg > 0 else q[::-1], along=(0, 1, 0), tint=1.05)


def ports(s):
    """Four equal round ports with projecting rims, just behind the cheek."""
    n = 26 if s.full else 11
    for k in range(4):
        c = V(0.0400, 0.2330 + 0.0400 * k, -0.0010)
        s.lathe(c, (1, 0, 0), [(0, 0.0172, "METAL"), (0.0060, 0.0168, "METAL"), (0.0098, 0.0140, "METAL"), (0.0110, 0.0118, "METAL")], n=n, tint=1.0)
        s.lathe(c + V(0.0110, 0, 0), (1, 0, 0), [(0, 0.0118, "METAL"), (-0.0030, 0.0112, "RIBS")], n=n, tint=0.4)
        s.annulus(c + V(0.0080, 0, 0), (1, 0, 0), 0.0, 0.0114, n, "METAL", tint=0.18)
        if s.full:
            for j in range(4):
                s.box((c[0] + 0.0080, c[1] - 0.0066 + 0.0044 * j, c[2] - 0.0088), (0.0022, 0.0015, 0.0176), "METAL", taper=0.0, tint=0.5)
        s.tube(c + V(0.0080, 0, 0), c + V(0.0118, 0, 0), 0.0038, 0.0032, n=12, tint=0.6)


# -- tower ---------------------------------------------------------------------


def tower(s):
    n = 38 if s.full else 18
    for sg in (1, -1):
        d = (0, 0, sg)
        revolve(s, TOWER, d, [(0.036, 0.0420), (0.0745, 0.0420)], n=n, size=0.05, up=(1, 0, 0), busy=0.9, tint=1.02)
        s.annulus(TOWER + V(0, 0, 0.0755 * sg), d, 0.0390, 0.0440, n, "METAL", tint=0.8)
        with s.painted():  # orange band below the cap
            revolve(s, TOWER, d, [(0.0765, 0.0435), (0.0825, 0.0430)], n=n, size=0.09, up=(1, 0, 0), busy=0)
        revolve(s, TOWER, d, [(0.0840, 0.0415), (0.0895, 0.0385), (0.0930, 0.0310), (0.0945, 0.0210)], n=n, size=0.05, up=(1, 0, 0), busy=0.0, bend=1)
        s.annulus(TOWER + V(0, 0, 0.0830 * sg), d, 0.0400, 0.0435, n, "RIBS", tint=0.5)
        s.lathe(TOWER + V(0, 0, 0.0935 * sg), d, [(0, 0.0205, "METAL"), (0.0035, 0.0170, "METAL"), (0.0050, 0.0120, "METAL"), (0.0050, 0.0, "METAL")], n=20, tint=0.8)
        for k in range(8 if s.full else 0):  # upright ribs and vents round the drum
            t = 2 * math.pi * (k + 0.5) / 8
            e = V(math.cos(t), math.sin(t), 0)
            with s.at(TOWER + e * 0.0422 + V(0, 0, 0.0560 * sg), x=(-e[1], e[0], 0), z=e):
                if k % 2:
                    s.box((0, 0, 0), (0.0085, 0.0220, 0.0018), SECOND, taper=0.06)
                    for j in range(3):
                        s.box((0, 0.0055 * (j - 1), 0.0016), (0.0060, 0.0026, 0.0007), "GRILLE", taper=0, tint=0.4)
                else:
                    s.box((0, 0, 0), (0.0030, 0.0300, 0.0022), "METAL", taper=0.1, tint=0.8)
    s.dish(TOWER + V(0, 0, 0.0980), 0.0130, aim=(0.2, 0.7, 0.45))
    s.mast(TOWER + V(0.012, -0.008, 0.0960), 0.030)
    # turret slung under the tower, its guns pointing ahead
    s.tube(TOWER + V(0, 0, -0.0985), TOWER + V(0, 0, -0.1100), 0.0110, 0.0090, n=16, tint=0.8)
    s.box(TOWER + V(0, 0, -0.1190), (0.0150, 0.0240, 0.0100), SECOND, taper=0.12, base=True)
    for x in (-0.0042, 0.0042):
        s.tube(TOWER + V(x, 0.008, -0.1150), TOWER + V(x, 0.045, -0.1150), 0.0020, n=8, tint=0.8)
        s.tube(TOWER + V(x, 0.045, -0.1150), TOWER + V(x, 0.082, -0.1150), 0.0013, n=8, cap0=True, tint=0.65)
    # flat braces ahead of the drum, down to the neck
    for sg in (1, -1):
        for x in (-0.020, 0.020):
            q = np.array([(x, TOWER[1] + 0.036, 0.066 * sg), (x, TOWER[1] + 0.036, 0.036 * sg), (x, -0.012, 0.0435 * sg - 0.004), (x, -0.026, 0.0480 * sg - 0.004)])
            for side in (-1, 1):
                w = q + V(side * 0.0035, 0, 0)
                face(s, w if newell(w)[0] * side > 0 else w[::-1], size=0.08, busy=0.6)
            a, b = q[0], q[3]
            w = np.array([a - V(0.0035, 0, 0), a + V(0.0035, 0, 0), b + V(0.0035, 0, 0), b - V(0.0035, 0, 0)])
            panel(s, w if newell(w)[2] * sg > 0 else w[::-1], along=(0, 1, 0), tint=1.05)


def side_hub(s):
    """Round side hub with an orange ring round a barred window."""
    c = TOWER + V(0, 0, 0.002)
    n = 40 if s.full else 19
    revolve(s, c, (1, 0, 0), [(0.020, 0.0440), (0.0540, 0.0440), (0.0600, 0.0420), (0.0640, 0.0375)], n=n, size=0.055, parts=4, up=(0, 1, 0), busy=0.4, bend=1)
    with s.painted():
        wheel(s, c + V(0.0652, 0, 0), (1, 0, 0), 0.0270, 0.0345, 8)
    s.lathe(c + V(0.0640, 0, 0), (1, 0, 0), [(0, 0.0375, "METAL"), (0.0010, 0.0345, "METAL")], n=n, tint=0.8)
    s.lathe(c + V(0.0655, 0, 0), (1, 0, 0), [(0, 0.0270, "METAL"), (-0.0075, 0.0255, "RIBS")], n=n, tint=0.4)
    s.annulus(c + V(0.0580, 0, 0), (1, 0, 0), 0.0, 0.0258, n, "G0", tint=0.55)
    for k in range(5):  # bars, with lit rooms between them
        z = 0.0100 * (k - 2)
        w = 2 * math.sqrt(max(0.0250**2 - z * z, 0))
        s.box(c + V(0.0600, 0, z - 0.0011), (0.0040, w, 0.0022), "METAL", taper=0.0, tint=0.7)
        if k < 4 and s.full:
            zz = z + 0.0050
            w = 2 * math.sqrt(max(0.0230**2 - zz * zz, 0))
            q = [c + V(0.0584, y, h) for y, h in ((-w / 2, zz + 0.0026), (w / 2, zz + 0.0026), (w / 2, zz - 0.0026), (-w / 2, zz - 0.0026))]
            q = np.array(q)
            q = q if newell(q)[0] < 0 else q[[1, 0, 3, 2]]
            s.windows(q, w, 0.0052, 1)
    for y in (-0.013, 0.013):  # clamp blocks above and below
        for sg in (1, -1):
            s.box(c + V(0.0560, y * 0.45, 0.0440 * sg - 0.003), (0.012, 0.0042, 0.0075), "METAL", taper=0.1, tint=0.9)
    # stub of the hull between hub and neck
    o = [(0.028, -0.020), (0.028, -0.082), (0.052, -0.082), (0.052, -0.050), (0.040, -0.020)]
    t, b = edge(s, o, 0.0150, -0.0130, lips=0.0050, inset=0.0060, open_edges=(0,), windows=0.8, buttress=0.02, busy=1.0)
    face(s, t, size=0.05, busy=0.6)
    face(s, b, size=0.05, busy=0.6)


# -- engine section ------------------------------------------------------------


def core(s):
    """Common body behind the tower that every engine hangs on."""
    ring_ = lambda y, w, h: np.array([(w, y, h * 0.55), (w * 0.62, y, h), (-w * 0.62, y, h), (-w, y, h * 0.55), (-w, y, -h * 0.55), (-w * 0.62, y, -h), (w * 0.62, y, -h), (w, y, -h * 0.55)])
    rings = [ring_(-0.128, 0.044, 0.040), ring_(-0.185, 0.058, 0.048), ring_(-0.360, 0.060, 0.048), ring_(-0.400, 0.050, 0.038)]
    loft(s, rings, closed=True, look=lambda i, j: None if i in (3, 7) else dict(size=0.06, busy=2.2, tint=0.75), along=(0, 1, 0))
    r = rings[-1]
    s.add(r if newell(r)[1] < 0 else r[::-1], s.patch_uv("G1", 0.12, 0.08, np.clip((r[:, [0, 2]] + V(0.05, 0.04)) / V(0.1, 0.08), 0, 1)), tint=0.6)
    # spine and keel conduits over the machinery
    for sg in (1, -1):
        for x in (-0.018, -0.006, 0.006, 0.018) if s.full else (-0.012, 0.012):
            s.pipe([(x, -0.140, 0.043 * sg), (x, -0.185, 0.0520 * sg), (x, -0.345, 0.0520 * sg), (x, -0.392, 0.041 * sg)], 0.0026, n=8, tint=0.7)
        for y in (-0.215, -0.265, -0.315):
            s.box((0, y, 0.0480 * sg - (0.0 if sg > 0 else 0.0080)), (0.052, 0.012, 0.0080), SECOND, taper=0.05)
    s.dock((0, -0.4035, 0.0), 0.0100, (0, -1, 0), along=(0, 0, 1))


def beams(s):
    """Stepped side beams that run aft from the hub to the main drive, with cool lights."""
    for z0, z1, x, y0, y1 in ((0.0045, 0.0165, 0.0760, -0.145, -0.300), (-0.0160, 0.0035, 0.0835, -0.140, -0.395), (-0.0270, -0.0170, 0.0740, -0.150, -0.330)):
        o = [(0.050, y0), (0.050, y1), (x - 0.006, y1), (x, y1 + 0.010), (x, y0 - 0.020), (x - 0.012, y0)]
        t, b = edge(s, o, z1, z0, lips=0.0034, inset=0.0055, open_edges=(0,), windows=0.9, buttress=0.026, busy=1.0)
        mid = z0 < 0 < z1
        with s.painted(COAT if mid else s.coat):
            face(s, t, [((0.050, y1 + 0.055), (0.09, y1 + 0.055))], size=0.07, busy=0.5)
        face(s, b, size=0.08, busy=0.4)
    s.lamp((0.0838, -0.262, -0.0065), up=(1, 0, 0), kind="marker", size=0.0013)


def main_drive(s):
    """The larger inner drive: ribbed drum, heavy collar and a ring of light."""
    a, d = V(0.052, -0.250, 0.002), V(0, -1, 0)
    n = 34 if s.full else 16
    s.lathe(a, d, [(-0.030, 0.0240, "METAL"), (0.0, 0.0330, "METAL"), (0.055, 0.0330, "RIBS"), (0.058, 0.0365, "METAL"), (0.066, 0.0365, "METAL"), (0.068, 0.0340, "METAL")], n=n, tint=0.75)
    revolve(s, a + d * 0.068, d, [(0, 0.0350), (0.072, 0.0355)], n=n, size=0.06, up=(1, 0, 0), busy=0.5, tint=0.9)
    s.lathe(a + d * 0.140, d, [(0, 0.0350, "METAL"), (0.003, 0.0390, "METAL"), (0.016, 0.0392, "RIBS"), (0.022, 0.0370, "METAL")], n=n, tint=0.8)
    if s.full:  # clamps round the collar
        for k in range(12):
            t = 2 * math.pi * (k + 0.5) / 12
            e = V(math.cos(t), 0, math.sin(t))
            with s.at(a + d * 0.1495 + e * 0.0385, x=np.cross(d, e), z=e):
                s.box((0, 0, 0), (0.0080, 0.0150, 0.0030), "METAL", taper=0.15, tint=0.95)
    s.engine((0.052, -0.436, 0.002), 0.0285, 0.040, n=32, hole=0.42, power=1.2)


def ordered(f, pts):
    """Points on a side's drawing board, running the way plates expect."""
    q = f.flat(pts)
    return q if poly_area(q) > 0 else q[::-1]


def box_drive(s, sg):
    """Deep rectangular housing with two small ring drives, ribbed outside, on swept webs."""
    c, t = V(0.088, 0, 0.080 * sg - 0.002), math.radians(-30 * sg)
    u, n = V(math.cos(t), 0, math.sin(t)), V(-math.sin(t), 0, math.cos(t)) * sg
    hw, lo, hi = 0.045, -0.028, 0.026
    at = lambda x, y, z: c + u * x + n * z + V(0, y, 0)

    def ring_(y, w, a, b, k=0.0045):
        return np.array([at(x, y, z) for x, z in ((w, b - k), (w - k, b), (-w + k, b), (-w, b - k), (-w, a + k), (-w + k, a), (w - k, a), (w, a + k))])

    rings = [ring_(-0.214, 0.030, -0.018, 0.000), ring_(-0.252, hw, lo, 0.0180), ring_(-0.274, hw, lo, hi), ring_(-0.380, hw, lo, hi), ring_(-0.482, hw, lo, hi)]

    def look(i, j):
        if i in (0, 2, 4, 6):
            return dict(size=0.13, busy=0, tint=1.04)
        if i in (3, 7):  # the two flanks: an orange field inside a frame
            return dict(size=0.075 if j != 3 else 0.12, busy=0.8 if j != 3 else 0.2)
        return dict(size=0.07, busy=1.4)

    loft(s, rings, closed=True, look=look, along=(0, 1, 0))
    for x, m in ((hw, 1), (-hw, -1)):
        q = np.array([at(x, y, z) for y, z in ((-0.292, 0.0120), (-0.292, -0.0030), (-0.474, -0.0030), (-0.474, 0.0120))])
        f = Patch(s, q if newell(q).dot(u * m) > 0 else q[::-1], along=(0, 1, 0))
        with s.painted():
            for a, b in ((0.0, 0.30), (0.31, 1.0)):
                y0, y1 = -0.292 - 0.182 * a, -0.292 - 0.182 * b
                slab(s, f, ordered(f, [at(x, y0, 0.0120), at(x, y1, 0.0120), at(x, y1, -0.0030), at(x, y0, -0.0030)]), 0.0022, low=0.0)
    r = rings[0]
    face(s, r if newell(r)[1] > 0 else r[::-1], size=0.05, along=(1, 0, 0), busy=1.0)
    # flat lip, sunken mouth and dark back wall
    lip, inner = ring_(-0.4925, hw + 0.0022, lo - 0.0022, hi + 0.0022), ring_(-0.4925, hw - 0.0045, lo + 0.0040, hi - 0.0040, 0.003)
    root, back = ring_(-0.480, hw + 0.0022, lo - 0.0022, hi + 0.0022), ring_(-0.466, hw - 0.0055, lo + 0.0050, hi - 0.0050, 0.003)
    for i in range(8):
        j = (i + 1) % 8
        for q, want, tint in (([root[i], root[j], lip[j], lip[i]], None, 1.05), ([lip[i], lip[j], inner[j], inner[i]], V(0, -1, 0), 1.05), ([inner[i], inner[j], back[j], back[i]], "in", 0.5), ([rings[-1][i], rings[-1][j], root[j], root[i]], V(0, 1, 0), 0.6)):
            q = np.array(q)
            m = lip.mean(0)
            w = q.mean(0) - m if want is None else m - q.mean(0) if isinstance(want, str) else want
            w = w * V(1, 0, 1) if want is None or isinstance(want, str) else w
            panel(s, q if newell(q).dot(w) > 0 else q[::-1], tint=tint, along=q[1] - q[0])
    s.add(back if newell(back)[1] < 0 else back[::-1], s.patch_uv("G1", 0.08, 0.04, np.clip(np.stack([(back - c) @ u / 0.09 + 0.5, (back - c) @ n / 0.06 + 0.5], 1), 0, 1)), tint=0.35)
    for e in (-0.0205, 0.0205):
        p = at(e, -0.488, -0.001)
        s.lathe(p + V(0, 0.024, 0), (0, -1, 0), [(0, 0.0185, "RIBS"), (0.010, 0.0185, "METAL"), (0.0115, 0.0165, "METAL")], n=22 if s.full else 16, tint=0.6)
        s.engine(p, 0.0150, 0.026, n=24, hole=0.46, plume=0.8, power=0.85)
    # corrugated outer face over the drives
    k = 8 if s.full else 4
    for i in range(k):
        x = (i + 0.5) / k * 2 * hw * 0.94 - hw * 0.94
        with s.at(at(x, -0.4325, hi - 0.0004), x=u * sg, z=n):
            s.box((0, 0, 0), (2 * hw * 0.94 / k * 0.62, 0.0930, 0.0052), "P3", taper=0.12, tint=1.05)
    # stepped covers further forward, and a frame of trim on the inner face
    if s.full:
        for x, y, w, l, h in ((0.018, -0.345, 0.030, 0.040, 0.0040), (-0.020, -0.335, 0.026, 0.055, 0.0032), (0.020, -0.352, 0.014, 0.018, 0.0062), (-0.024, -0.352, 0.012, 0.010, 0.0055)):
            with s.at(at(x, y, hi - 0.0002), x=u * sg, z=n):
                s.box((0, 0, 0), (w, l, h), SECOND if h > 0.005 else "P3", taper=0.08)
        for y in (-0.300, -0.360, -0.440):
            with s.at(at(0, y, lo + 0.0002), x=u * -sg, z=-n):
                s.box((0, 0, 0), (hw * 1.7, 0.0060, 0.0024), "METAL", taper=0.05, tint=0.7)
    # gun drum lying across the front corner
    d, a = u, at(-0.030, -0.262, hi - 0.0035)
    s.lathe(a, d, [(-0.0030, 0.0120, "METAL"), (0, 0.0150, "METAL"), (0.020, 0.0150, "RIBS"), (0.022, 0.0175, "METAL"), (0.044, 0.0175, "METAL"), (0.046, 0.0150, "RIBS"), (0.062, 0.0150, "RIBS"), (0.064, 0.0185, "METAL"), (0.0840, 0.0185, "METAL"), (0.0865, 0.0160, "METAL")], n=26 if s.full else 15, tint=0.9)
    e = a + d * 0.0865
    s.annulus(e - d * 0.0030, d, 0.0, 0.0158, 22 if s.full else 11, "METAL", tint=0.22)
    s.annulus(a - d * 0.0030, -d, 0.0, 0.0120, 18 if s.full else 9, "METAL", tint=0.5)
    s.tube(e - d * 0.0030, e + d * 0.0035, 0.0072, 0.0060, n=14, tint=0.75)
    for z in (-0.0035, 0.0035):
        p = e + d * 0.0010 + n * z
        s.tube(p + V(0, -0.006, 0), p + V(0, 0.020, 0), 0.0021, n=8, cap0=True, tint=0.8)
        s.tube(p + V(0, 0.020, 0), p + V(0, 0.046, 0), 0.0012, n=7, cap0=True, tint=0.65)
    # broad web to the common body, and two struts back to the tower
    r0, r1 = V(0.020, 0, 0.040 * sg), V(0.056, 0, 0.026 * sg)
    p0, p1 = at(-0.034, 0, lo + 0.004), at(0.030, 0, lo + 0.004)
    A = [r0 + V(0, -0.150, 0), r1 + V(0, -0.175, 0), r1 + V(0, -0.372, 0), r0 + V(0, -0.368, 0)]
    B = [p0 + V(0, -0.226, 0), p1 + V(0, -0.240, 0), p1 + V(0, -0.405, 0), p0 + V(0, -0.405, 0)]
    loft(s, [A, B], closed=True, look=lambda i, j: dict(size=0.08, busy=1.4, tint=0.85), along=(0, 1, 0))
    for e_ in (-0.020, 0.022):
        a0 = V(0.030 + e_ * 0.35, TOWER[1] - 0.024, 0.060 * sg)
        b0 = at(e_, -0.236, 0.002)
        w = unit(np.cross(b0 - a0, n)) * 0.0050
        loft(s, [[a0 - w - n * 0.007, a0 + w - n * 0.007, a0 + w + n * 0.007, a0 - w + n * 0.007], [b0 - w - n * 0.007, b0 + w - n * 0.007, b0 + w + n * 0.007, b0 - w + n * 0.007]], closed=True, look=lambda i, j: dict(size=0.09, busy=0.4), along=tuple(b0 - a0))
    s.lamp(at(hw + 0.0024, -0.486, 0.0), up=tuple(u), kind="marker", size=0.0013)
