"""Valor-class cruiser, following the SWTOR broadside and the Sarapin and Maelstrom missions.

Form from shapes/valor.py. A shallow ivory bowl with dull red hems carries two arched
shells. Dark, lit buildings fill the gaps between them, chevron decks step down aft, and a
drive block with seven warm outlets hangs under the bow in white and red struts.
"""

import math

import numpy as np

from kit import COAT, MECH, PLATE, SECOND, Ship, V, curve, newell, unit
from plating import Skin, bay, edge, face, lightbar, loft, panel, plated, revolve, trench

DECK = "S1"
DARK = "S0"
GREY = "A1"
HALF = curve((0.508, 0.028), (0.490, 0.046), (0.45, 0.072), (0.36, 0.119), (0.24, 0.160), (0.10, 0.181), (-0.06, 0.183), (-0.20, 0.168), (-0.31, 0.136), (-0.39, 0.098), (-0.436, 0.070), (-0.478, 0.045), (-0.486, 0.040))
BOWL = curve((0.508, 0.008), (0.45, -0.002), (0.36, -0.030), (0.27, -0.060), (0.18, -0.084), (0.05, -0.100), (-0.10, -0.098), (-0.22, -0.074), (-0.36, -0.038), (-0.486, 0.004))
RIM = 0.012
LEDGE = 0.0215  # the open walkway round the hull
FLOOR = 0.0360  # the deck that everything above stands on
IN = 0.0160  # how far the dark belt sits back from the rim


def build():
    s = Ship("valor_cruiser", "valor", seed=71, engine=(1.0, 0.77, 0.36))
    s.cool, s.trim = 0.10, 0.25
    if s.light:
        s.plate_scale, s.bend_scale, s.glow_step = 2.6, 2.6, 3.6
    decks(s)
    shells_middle(s)
    spine(s)
    bridge(s)
    stair(s)
    pod(s)
    with s.mirrored():
        bowl(s)
        belt(s)
        shells(s)
        gap_buildings(s)
        chevrons(s)
        struts(s)
    return s


def out(q, want):
    q = np.array(q, float)
    return q if newell(q).dot(V(want)) > 0 else q[::-1]


def lerp(a, b, t):
    return a + (b - a) * t


def ccw(p):
    p = np.asarray(p, float)
    q = np.roll(p, -1, 0)
    return p if (p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum() > 0 else p[::-1]


def tier(s, outline, z1, z0, size=0.05, windows=0.9, lips=0.0024, inset=0.0050, busy=0.7, buttress=0.022, paint=DECK, tint=1.0, clutter=0.6, open_edges=()):
    """One storey of a building: plated roof, thin lips and a wall of lit rooms."""
    with s.painted(GREY):
        t, _ = edge(s, ccw(outline), z1, z0, lips=lips, inset=inset, windows=windows, busy=busy, buttress=buttress, open_edges=open_edges)
    with s.painted(paint):
        face(s, t, size=size, busy=clutter, tint=tint)
    return t


def side(y):
    """Outward direction of the rim, seen from above."""
    return unit(V(1, -(HALF(y + 0.004) - HALF(y - 0.004)) / 0.008, 0))


def rim(y, d, z):
    n = side(y)
    return V(max(HALF(y) - d * n[0], 0.0), y - d * n[1], z)


# -- bowl ----------------------------------------------------------------------

CUTS = (0.503, 0.345, 0.165, -0.030, -0.220, -0.380, -0.486)
# lit openings in the bowl: band -> corners as (across, along)
OPEN = {1: ((0.29, 0.34), (0.37, 0.44), (0.37, 1.0), (0.62, 1.0), (0.62, 0.22), (0.49, 0.22)), 2: ((0.37, 0.0), (0.37, 0.34), (0.47, 0.46), (0.62, 0.46), (0.62, 0.0)), 3: ((0.42, 0.06), (0.42, 0.78), (0.50, 0.92), (0.66, 0.92), (0.66, 0.06)), 4: ((0.36, 0.40), (0.36, 1.0), (0.58, 1.0), (0.58, 0.26), (0.48, 0.26))}


def hull(a, y, deep=0.0):
    """The bowl from the rim (0) to the keel (1)."""
    u = a * math.pi / 2
    k = 1.1 + 1.2 * max(0.0, abs(y) - 0.2)
    c = math.cos(u) ** 0.80 if a < 1 else 0.0
    p = V(HALF(y) * c, y, RIM - (RIM - BOWL(y)) * math.sin(u) ** k)
    return p - unit(V(p[0], 0, p[2] - 0.05)) * deep if deep else p


def inside(poly, p):
    r = False
    for k in range(len(poly)):
        a, b = poly[k - 1], poly[k]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            r = not r
    return r


def bowl(s):
    for n, (f, b) in enumerate(zip(CUTS, CUTS[1:])):
        skin = Skin(s, lambda a, v: hull(a, lerp(f, b, v)), (0.017, 0.030), (0, (f + b) / 2, 0.1), res=(44, 20))
        # red hem: a thin line forward that steps down to a broad field aft
        thin, wide = 0.075, 0.19
        cuts = [((thin, 0), (thin, 1))]
        if n == 3:
            cuts += [((wide, 0.22), (wide, 1.0)), ((thin, 0.10), (wide, 0.22))]
        if n == 4:
            cuts += [((wide, 0), (wide, 0.70)), ((wide, 0.70), (thin, 0.86))]
        if n == 1:
            cuts += [((0.13, 0.42), (0.13, 1.0)), ((thin, 0.34), (0.13, 0.42))]
        if n == 2:
            cuts += [((0.13, 0), (0.13, 0.30)), ((0.13, 0.30), (thin, 0.38))]
        o = OPEN.get(n)
        if o:
            for p, q in zip(o, o[1:] + o[:1]):
                if not (abs(p[1] - q[1]) < 1e-9 and p[1] in (0.0, 1.0)):
                    cuts.append((p, q))
        skin.cut(*cuts)
        if o:
            skin.pieces = [c for c in skin.pieces if not inside(o, skin.place(c.mean(0)))]
            opening(s, o, f, b)

        def red(a, v, n=n):
            if a < thin:
                return COAT
            if (n == 3 and a < wide and v > 0.10 + 0.12 * (a - thin) / (wide - thin)) or (n == 4 and a < wide and v < 0.70 + 0.16 * (wide - a) / (wide - thin)):
                return COAT
            if (n == 1 and a < 0.13 and v > 0.36) or (n == 2 and a < 0.13 and v < 0.36):
                return COAT
            return PLATE

        plated(s, skin, size=0.105, busy=0.30, skew=(0, 0, 18, -18), coat=red)
    # flat transom
    y = CUTS[-1]
    q = [hull(a, y) for a in np.linspace(0, 1, 7)] + [V(0, y, RIM)]
    s.add(out(q, (0, -1, 0)), s.patch_uv(DARK, 0.04, 0.01, np.zeros((8, 2))), tint=0.8)


def opening(s, o, f, b):
    """Lit decks set back behind a gap in the bowl."""
    a0, a1 = min(p[0] for p in o), max(p[0] for p in o)
    v0, v1 = min(p[1] for p in o), max(p[1] for p in o)
    rows = 5 if s.full else 3
    n = max(2, int((f - b) * (v1 - v0) / 0.040)) if s.full else 2
    for i in range(n):
        y0, y1 = (lerp(f, b, lerp(v0, v1, (i + k) / n)) for k in (0, 1))
        for j in range(rows):
            p0, p1 = lerp(a0 - 0.02, a1 + 0.02, j / rows), lerp(a0 - 0.02, a1 + 0.02, (j + 1) / rows)
            d0, d1 = 0.0105 - 0.0016 * (j % 2), 0.0105 - 0.0016 * (j % 2)
            q = np.array([hull(p0, y0, d0), hull(p0, y1, d0), hull(p1, y1, d1), hull(p1, y0, d1)])
            n_ = q.mean(0) - V(0, q.mean(0)[1], 0.06)
            if newell(q).dot(n_) > 0:
                q = q[[1, 0, 3, 2]]
            s.strip(*q, "WIN" if (j + i) % 3 != 1 else "PIPES")
            if s.full:
                w = out(q, n_)
                s.greeble(w, 4, size=(0.003, 0.009), height=(0.001, 0.0032), tiles=MECH + SECOND, margin=0)
                # shelf between the decks
                e = lambda y, d: hull(p1, y, d)
                with s.painted(DARK):
                    panel(s, out([e(y0, 0.0105), e(y1, 0.0105), e(y1, 0.0066), e(y0, 0.0066)], (0, 0, 1)), tint=0.8, along=(0, 1, 0))
                    panel(s, out([e(y0, 0.0066), e(y1, 0.0066), e(y1, 0.0066) - V(0, 0, 0.0008), e(y0, 0.0066) - V(0, 0, 0.0008)], n_), tint=0.9, along=(0, 1, 0))
        for k in range(3):  # glow of the bays inside
            y, a = lerp(y0, y1, (k + 0.5) / 3), lerp(a0, a1, float(s.rng.uniform(0.2, 0.8)))
            p = hull(a, y, 0.0072)
            z = unit(p - V(0, y, 0.06))
            lightbar(s, p, (0, 1, 0), np.cross(z, (0, 1, 0)), 0.0075, 0.0013, 0)
    skin = Skin(s, lambda a, v: hull(lerp(a0 - 0.03, a1 + 0.03, a), lerp(f, b, lerp(v0, v1, v)), 0.0112), (0.03, 0.04), (0, (f + b) / 2, 0.1), res=(20, 12))
    skin.base()


# -- rim, belt and floors --------------------------------------------------------


def belt(s):
    """Walkway, dark lip and the recessed belt of lit rooms, with two bright rounded ports."""
    n = 26 if s.full else 9
    ys = np.linspace(0.468, -0.462, n + 1)
    ports = (0.150, -0.112)
    for i, (f, b) in enumerate(zip(ys, ys[1:])):
        o = side((f + b) / 2)
        with s.painted(DECK):
            q = out([rim(f, 0.0010, LEDGE), rim(b, 0.0010, LEDGE), rim(b, IN + 0.001, LEDGE), rim(f, IN + 0.001, LEDGE)], (0, 0, 1))
            panel(s, q, along=(0, 1, 0), tint=1.05 + s.rng.normal(0, 0.03))
        panel(s, out([rim(f, 0.0010, LEDGE), rim(b, 0.0010, LEDGE), rim(b, 0, LEDGE - 0.0012), rim(f, 0, LEDGE - 0.0012)], o + V(0, 0, 1)), along=(0, 1, 0), tint=1.0)
        # two courses of armour with a shadow line
        for z0, z1, d, t in ((LEDGE - 0.0012, RIM + 0.0048, 0.0, 0.92), (RIM + 0.0048, RIM + 0.0030, 0.0022, 0.35), (RIM + 0.0030, RIM - 0.0004, 0.0, 1.0)):
            with s.painted(DARK if t > 0.9 else s.coat):
                panel(s, out([rim(f, d, z0), rim(b, d, z0), rim(b, d, z1), rim(f, d, z1)], o), along=(0, 1, 0), tint=t)
        c = [p for p in ports if b - 0.004 < p < f + 0.004]
        if not c:
            trench(s, rim(b, IN, FLOOR), rim(f, IN, FLOOR), rim(f, IN, LEDGE), rim(b, IN, LEDGE), o, 0.0075, windows=0.92, busy=0.9, buttress=0.030)
        else:
            q = [rim(f, IN + 0.012, FLOOR), rim(b, IN + 0.012, FLOOR), rim(b, IN + 0.012, LEDGE), rim(f, IN + 0.012, LEDGE)]
            s.add(out(q, o), s.patch_uv("G0", 0.04, 0.014, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.6)
    for p in ports:  # big rounded launch ports
        o = side(p)
        c = rim(p, IN - 0.0040, (FLOOR + LEDGE) / 2 + 0.0002)
        bay(s, c, np.cross((0, 0, 1), o), 0.032, 0.0098, 0.0120, frame=0.0022, corner=0.55)
        for z in (-0.0024, 0.0024):
            lightbar(s, c - o * 0.0112 + V(0, 0, z), np.cross((0, 0, 1), o), (0, 0, 1), 0.024, 0.0020, 2)
    # stern and bow ends of the belt
    y1 = rim(ys[-1], IN, 0)
    trench(s, V(0, y1[1], FLOOR), V(y1[0], y1[1], FLOOR), V(y1[0], y1[1], LEDGE), V(0, y1[1], LEDGE), V(0, -1, 0), 0.0075, windows=1.0, busy=0.8, buttress=0.03)
    y0 = rim(ys[0], IN, 0)
    trench(s, V(y0[0], y0[1], FLOOR), V(0, y0[1], FLOOR), V(0, y0[1], LEDGE), V(y0[0], y0[1], LEDGE), V(0, 1, 0), 0.0075, windows=1.0, busy=0.8, buttress=0.03)
    # cut-off shelf either side of the nose, with a deep slot between
    fr = [rim(y, 0.0010, LEDGE) for y in (0.468, 0.485, 0.498)] + [V(0.0270, 0.5065, LEDGE), V(0.0120, 0.5065, LEDGE), V(0.0120, y0[1] - 0.001, LEDGE), V(y0[0], y0[1] - 0.001, LEDGE)]
    with s.painted(DECK):
        face(s, out(fr, (0, 0, 1)), size=0.03, busy=0.6, tint=1.05)
    edge_ = [rim(y, 0.0, 0) for y in (0.468, 0.485, 0.498)] + [V(0.0275, 0.508, 0), V(0.0115, 0.508, 0)]
    for a, b in zip(edge_, edge_[1:]):
        m = (a + b) / 2 - V(0.01, 0.46, 0)
        for z0, z1, t in ((LEDGE, RIM + 0.0048, 0.92), (RIM + 0.0048, RIM - 0.004, 1.0)):
            with s.painted(DARK if t < 1 else COAT):
                panel(s, out([a + V(0, 0, z0), b + V(0, 0, z0), b + V(0, 0, z1), a + V(0, 0, z1)], m), tint=t)
    a, b = V(0.0120, 0.5075, 0), V(0.0120, y0[1], 0)
    panel(s, out([a + V(0, 0, LEDGE), b + V(0, 0, LEDGE), b + V(0, 0, 0.008), a + V(0, 0, 0.008)], (-1, 0, 0)), tint=0.45)
    panel(s, out([V(0, 0.500, 0.0100), V(0.012, 0.500, 0.0100), V(0.012, y0[1], 0.0100), V(0, y0[1], 0.0100)], (0, 0, 1)), tint=0.35)
    if s.full:
        for k in range(5):
            s.box((0.004, 0.468 + 0.0075 * k, 0.0100), (0.0075, 0.0016, 0.0050), "METAL", tint=0.8)
    # stern shelf
    st = [rim(ys[-1], 0.001, LEDGE), V(HALF(-0.478), -0.478, LEDGE), V(0.0395, -0.4855, LEDGE), V(0, -0.4855, LEDGE), V(0, y1[1] + 0.001, LEDGE), V(y1[0], y1[1] + 0.001, LEDGE)]
    with s.painted(DECK):
        face(s, out(st, (0, 0, 1)), size=0.04, busy=0.5)
    ed = [rim(ys[-1], 0, 0), V(HALF(-0.478), -0.478, 0), V(0.040, -0.486, 0), V(0, -0.486, 0)]
    for a, b in zip(ed, ed[1:]):
        panel(s, out([a + V(0, 0, LEDGE), b + V(0, 0, LEDGE), b + V(0, 0, RIM - 0.0004), a + V(0, 0, RIM - 0.0004)], (a + b) / 2 - V(0, -0.44, 0)), tint=0.9)
    # triple guns on ring bases, as in the close-up of the ledge
    for y in (0.446, 0.426, 0.406, 0.232, 0.212, 0.020, 0.000, -0.020, -0.262, -0.282, -0.302, -0.428):
        gun(s, rim(y, 0.0085, LEDGE), side(y), 0.62)
    for y in (0.33, 0.08, -0.06, -0.20, -0.36):
        s.lamp(rim(y, -0.0004, RIM + 0.0100), up=tuple(side(y)), kind="marker", size=0.0010)


def gun(s, p, d, k):
    """Twin barrels on rotating cheeks, over a white skirted base with a red band."""
    z = V(0, 0, 1)
    d = unit(V(d[0], d[1] + 0.25, 0))
    n = 14 if s.full else 5
    s.lathe(p, z, [(0, 0.0105 * k, "P3"), (0.0030 * k, 0.0088 * k, "A0"), (0.0044 * k, 0.0082 * k, "P3"), (0.0060 * k, 0.0070 * k, "METAL"), (0.0060 * k, 0.0, "METAL")] if s.full else [(0, 0.0105 * k, "P3"), (0.0060 * k, 0.0070 * k, "METAL"), (0.0060 * k, 0.0, "METAL")], n=n, tint=1.0)
    x = unit(np.cross(d, z))
    a = p + z * 0.0060 * k
    with s.at(a, x=x, y=d, z=z, scale=k):
        s.box((0, -0.001, 0), (0.0074, 0.0100, 0.0060), SECOND, taper=0.12)
        for sx in (-1, 1):
            if s.full:
                s.tube((sx * 0.0034, 0.0005, 0.0062), (sx * 0.0054, 0.0005, 0.0062), 0.0034, 0.0030, n=12, tint=1.0)
                s.tube((sx * 0.0034, -0.0060, 0.0046), (sx * 0.0050, -0.0060, 0.0046), 0.0021, n=10, tint=0.9)
            s.tube((sx * 0.0018, 0.002, 0.0074), (sx * 0.0018, 0.0170, 0.0106), 0.0011, 0.0009, n=7, tint=0.8)
            if s.full:
                s.tube((sx * 0.0018, 0.0150, 0.0102), (sx * 0.0018, 0.0215, 0.0116), 0.0014, n=7, cap0=True, tint=0.6)


def floor(y0, y1, n=9, d=IN - 0.0015):
    """Half of the main deck between two stations."""
    ys = np.linspace(y0, y1, n)
    r = [rim(y, d, FLOOR) for y in ys]
    return [V(0, r[0][1], FLOOR), *r, V(0, r[-1][1], FLOOR)]


def decks(s):
    with s.mirrored():
        for (y0, y1), shown in (((0.468, 0.150), False), ((0.150, -0.045), True), ((-0.045, -0.165), False), ((-0.165, -0.462), True)):
            q = out(floor(y0, y1), (0, 0, 1))
            if shown:
                with s.painted(DECK):
                    face(s, q, size=0.075, busy=0.8, tint=1.05, grain=((1, 0), (0, 1)))
            else:
                s.add(q, s.patch_uv(DARK, 0.1, 0.1, np.clip(q[:, :2] / 0.4 + 0.5, 0, 1)), tint=0.6)


# -- shells ----------------------------------------------------------------------


def arch(y0, y1, lift, narrow):
    """An arched shell. u runs from starboard over the top to port, t from front to back."""
    def f(u, t, drop=0.0):
        y = y0 + (y1 - y0) * t
        w = max(HALF(y) - narrow - 0.022 * max(0.0, (y - 0.38) / 0.066) - IN * 0.35, 0.0)
        c, q = math.cos(u * math.pi), max(math.sin(u * math.pi), 0.0)
        return V(max(w - drop, 0) * c, y - 0.030 * c * c * t, FLOOR - 0.0035 + max(lift(t) + 0.0005 - drop, 0.0) * q**0.85)

    return f


FORE = arch(0.450, 0.128, curve((0, 0.004), (0.12, 0.014), (0.4, 0.034), (0.75, 0.049), (1, 0.052)), 0.004)
MID = arch(-0.018, -0.188, curve((0, 0.040), (0.35, 0.047), (0.8, 0.050), (1, 0.048)), 0.000)
SLOT = (0.412, 0.500)  # half of the opening in the top of the fore shell, and where it starts
THICK = 0.0060


def shell_part(s, f, u0, u1, t0, t1, cuts=(), coat=None, bent=0.0):
    skin = Skin(s, lambda a, v: f(lerp(u0, u1, a), lerp(t0, t1, v)), (0.018, 0.030), (0, f(0.5, (t0 + t1) / 2)[1], -0.02), res=(30, 24))
    plated(s, skin, cuts, size=0.125, busy=0.25, skew=(0, 0, 22, -22), coat=coat)
    under = Skin(s, lambda a, v: f(lerp(u0, u1, a), lerp(t0, t1, v), THICK), (0.034, 0.05), (0, f(0.5, (t0 + t1) / 2)[1], 1.0), res=(20, 12))
    with s.painted(DARK):
        if s.full:
            plated(s, under, size=0.09, busy=0.9, tint=0.62)
        else:
            under.base()


def hem(s, f, pts, want, tint=1.0, coat=PLATE):
    """Thickness of a shell along an open edge."""
    for (u0, t0), (u1, t1) in zip(pts, pts[1:]):
        q = [f(u0, t0), f(u1, t1), f(u1, t1, THICK), f(u0, t0, THICK)]
        with s.painted(coat):
            panel(s, out(q, want), tint=tint, along=f(u1, t1) - f(u0, t0))


def shells(s):
    n = 16 if s.full else 7
    red = lambda a, v: COAT if a < 0.115 or (a < 0.24 and v > 0.80 - 0.4 * (0.24 - a)) else PLATE
    shell_part(s, FORE, 0.0, SLOT[0], 0.0, 1.0, [((0.115, 0), (0.115, 0.76)), ((0.115, 0.75), (0.24, 0.80)), ((0.24, 0.80), (0.24, 1.0)), ((0.24, SLOT[1]), (1.0, SLOT[1])), ((0.62, 0.12), (0.60, 1.0))], red)
    us = np.linspace(0, SLOT[0], n + 1)
    hem(s, FORE, [(u, 1.0) for u in us], (0, -1, 0), 1.05)
    hem(s, FORE, [(SLOT[0], t) for t in np.linspace(SLOT[1], 1, 7 if s.full else 3)], (-1, 0, 0), 0.9)
    red = lambda a, v: COAT if a < 0.13 or (a < 0.25 and v > 0.62 - 0.6 * (0.25 - a)) else PLATE
    shell_part(s, MID, 0.0, 0.40, 0.0, 1.0, [((0.13, 0), (0.13, 0.56)), ((0.13, 0.55), (0.25, 0.62)), ((0.25, 0.62), (0.25, 1.0)), ((0.13, 0.45), (1.0, 0.45))], red)
    us = np.linspace(0, 0.40, n + 1)
    hem(s, MID, [(u, 1.0) for u in us], (0, -1, 0), 1.05)
    hem(s, MID, [(u, 0.0) for u in us], (0, 1, 0), 1.05)
    # lower edge of both shells
    for f in (FORE, MID):
        ts = np.linspace(0, 1, 15 if s.full else 7)
        for a, b in zip(ts, ts[1:]):
            p, q = f(0, a), f(0, b)
            w = (p + q) / 2 - V(0, (p + q)[1] / 2 - 0.02 * (p[0] < 0.06), 0)
            with s.painted():
                panel(s, out([p, q, q - V(0, 0, 0.0030), p - V(0, 0, 0.0030)], w), tint=0.95, along=(0, 1, 0))
            g, h = p - V(0, 0, 0.0030), q - V(0, 0, 0.0030)
            panel(s, out([g, h, h - V(min(h[0], 0.012), 0, 0), g - V(min(g[0], 0.012), 0, 0)], (0, 0, -1)), tint=0.35)
    if s.full:  # ribs and lamps under the open arches
        for f, t in ((FORE, 0.90), (FORE, 0.70), (MID, 0.10), (MID, 0.90)):
            hi = 0.40
            s.pipe([f(u, t, THICK + 0.0016) for u in np.linspace(0.02, hi, 10)], 0.0015, n=6, tint=0.7)
        for f, t in ((FORE, 0.97), (MID, 0.03), (MID, 0.97)):
            for u in (0.10, 0.19, 0.28, 0.36):
                p = f(u, t, THICK + 0.0010)
                d = unit(f(u + 0.01, t) - f(u - 0.01, t))
                lightbar(s, p, d, (0, 1, 0), 0.014, 0.0013, 0)
    for u, t in ((0.24, 0.36), (0.27, 0.80)):
        turret_on(s, FORE, u, t)
    turret_on(s, MID, 0.25, 0.60)


def turret_on(s, f, u, t):
    p = f(u, t)
    z = unit(np.cross(f(u + 0.01, t) - p, f(u, t - 0.02) - p))
    s.turret(p + (z if z[2] > 0 else -z) * 0.0006, up=z if z[2] > 0 else -z, s=0.62)


def shells_middle(s):
    shell_part(s, FORE, SLOT[0], 1 - SLOT[0], 0.0, SLOT[1], [((0.0, 0.62), (1.0, 0.62))])
    hem(s, FORE, [(u, SLOT[1]) for u in np.linspace(SLOT[0], 1 - SLOT[0], 5)], (0, -1, 0), 0.9)
    shell_part(s, MID, 0.40, 0.60, 0.0, 1.0)
    for t, w in ((0.0, 1), (1.0, -1)):
        hem(s, MID, [(u, t) for u in np.linspace(0.40, 0.60, 5)], (0, w, 0), 1.05)
    # deck inside the slot, with two masts
    tier(s, [(0.030, 0.150), (0.030, 0.286), (-0.030, 0.286), (-0.030, 0.150)], 0.0640, FLOOR, size=0.03, windows=0.9)
    tier(s, [(0.018, 0.200), (0.018, 0.262), (-0.018, 0.262), (-0.018, 0.200)], 0.0720, 0.0640, size=0.03, windows=0.9)


# -- buildings ---------------------------------------------------------------------


def gap_buildings(s):
    """Stepped blocks in the open middle, rising towards the centre line."""
    for k, (y0, y1, x0, x1, z0, z1) in enumerate(((0.170, 0.006, 0.100, 0.146, FLOOR, 0.0440), (0.180, 0.024, 0.060, 0.112, FLOOR, 0.0520), (0.176, 0.050, 0.0, 0.074, FLOOR, 0.0600), (0.160, 0.070, 0.0, 0.050, 0.0600, 0.0670))):
        c = 0.012
        o = [(x0, y1), (x1 - c, y1), (x1, y1 + c), (x1, y0 - c), (x1 - c, y0), (x0, y0)]
        tier(s, o, z1, z0, size=0.045, windows=0.95, busy=0.9, clutter=1.0, tint=1.0 + 0.05 * (k % 2))
    for x, y, a, b, h, z in ((0.066, 0.014, 0.018, 0.012, 0.0110, FLOOR), (0.030, 0.028, 0.030, 0.014, 0.0090, FLOOR), (0.120, -0.010, 0.022, 0.014, 0.0060, FLOOR), (0.128, 0.090, 0.014, 0.030, 0.0060, 0.0440), (0.090, 0.110, 0.014, 0.022, 0.0060, 0.0520), (0.088, 0.060, 0.016, 0.014, 0.0045, 0.0520), (0.030, 0.092, 0.014, 0.018, 0.0050, 0.0670)):
        if s.light and h < 0.007:
            continue
        tier(s, [(x - a / 2, y - b / 2), (x + a / 2, y - b / 2), (x + a / 2, y + b / 2), (x - a / 2, y + b / 2)], z + h, z, size=0.03, windows=0.9, lips=0.0016, inset=0.0024, busy=0.3)
    if s.full:  # gantries across the well
        for y in (0.040, 0.126):
            s.pipe([(0.074, y, 0.0585), (0.098, y, 0.0560), (0.132, y, 0.0475)], 0.0016, n=6, tint=0.8)
    for x, y in ((0.136, 0.044), (0.104, 0.144)):
        s.turret((x, y, 0.0440 if x > 0.12 else 0.0520), s=0.6)


def chevrons(s):
    """Nested long houses that fold aft from the centre, each lower than the last."""
    for k in range(4):
        y = -0.228 - 0.036 * k
        z = 0.0600 - 0.0042 * k
        r = 0.83 * HALF(y + 0.05) - 0.012 * k
        o = [(0.012, y - 0.0195), (0.050, y - 0.0195), (r, y + 0.0420), (r, y + 0.0620), (0.050, y), (0.012, y)]
        drop = 0.0110 / (r - 0.05)
        tier(s, o, (z + 0.05 * drop, -drop, 0), FLOOR, size=0.05, windows=0.95, inset=0.0040, lips=0.0022, buttress=0.018, clutter=0.4, tint=1.08)
        s.box((r - 0.010, y + 0.049, z - 0.0112), (0.010, 0.012, 0.0036), SECOND, taper=0.15)
    # gun platforms on the open quarters
    c = V(0.082, -0.385, FLOOR)
    t = [(c[0] + 0.0185 * math.cos(a), c[1] + 0.0185 * math.sin(a)) for a in np.arange(8) * math.pi / 4 + math.pi / 8]
    if HALF(-0.385) - IN > 0.082 + 0.004:
        t = [(min(x, HALF(y) - IN - 0.002), y) for x, y in t]
    tier(s, t, FLOOR + 0.0075, FLOOR, size=0.03, windows=0.6, lips=0.0020, inset=0.0030, busy=0.4)
    s.turret(c + V(-0.002, 0, 0.0075), s=0.95)
    for x, y, a, b, h in ((0.052, -0.400, 0.016, 0.022, 0.0070), (0.060, -0.436, 0.014, 0.012, 0.0045), (0.100, -0.344, 0.012, 0.014, 0.0050)) if s.full else ():
        x = min(x, HALF(y) - IN - 0.010)
        tier(s, [(x - a / 2, y - b / 2), (x + a / 2, y - b / 2), (x + a / 2, y + b / 2), (x - a / 2, y + b / 2)], FLOOR + h, FLOOR, size=0.03, windows=0.7, lips=0.0016, inset=0.0024, busy=0.3)


def spine(s):
    """The raised centre line aft: blocks, a crosswise bridge and tall pointed masts."""
    B = lambda y0, y1, w, z1, z0=FLOOR, **k: tier(s, [(w, y1), (w, y0), (-w, y0), (-w, y1)], z1, z0, size=0.04, **{"clutter": 0.8, "busy": 0.6, **k})
    B(-0.182, -0.418, 0.0135, 0.0615, tint=1.1)
    B(-0.176, -0.236, 0.034, 0.0720)
    B(-0.186, -0.224, 0.022, 0.0860, 0.0720)
    B(-0.250, -0.300, 0.0240, 0.0690)
    B(-0.326, -0.362, 0.0240, 0.0590)
    B(-0.392, -0.456, 0.0360, 0.0500)
    B(-0.402, -0.450, 0.0260, 0.0640, 0.0500)
    B(-0.410, -0.436, 0.0180, 0.0720, 0.0640)
    # crosswise lookout on a neck
    B(-0.264, -0.292, 0.0100, 0.0790, 0.0690, windows=0.4)
    loft(s, [[(0.024, -0.258, 0.0790), (0.024, -0.306, 0.0790), (-0.024, -0.306, 0.0790), (-0.024, -0.258, 0.0790)], [(0.029, -0.254, 0.0835), (0.029, -0.311, 0.0835), (-0.029, -0.311, 0.0835), (-0.029, -0.254, 0.0835)]], closed=True, size=0.04, busy=0.2, tint=0.9, along=(0, 0, 1))
    B(-0.254, -0.311, 0.029, 0.0900, 0.0835, windows=1.0, lips=0.0014, inset=0.0030, busy=0.2)
    q = [(0.024, -0.258, 0.0790), (0.024, -0.306, 0.0790), (-0.024, -0.306, 0.0790), (-0.024, -0.258, 0.0790)]
    panel(s, out(q, (0, 0, -1)), tint=0.5)
    # fused masts: broad at the foot, needle sharp at the tip
    for x, y, z, h, r in ((0.012, -0.196, 0.0860, 0.058, 0.0034), (-0.011, -0.190, 0.0860, 0.044, 0.0030), (0.001, -0.216, 0.0860, 0.034, 0.0026), (0.0105, 0.236, 0.0720, 0.046, 0.0028), (-0.0105, 0.226, 0.0720, 0.036, 0.0024), (0.000, -0.428, 0.0720, 0.020, 0.0020)):
        s.tube((x, y, z - 0.001), (x, y, z + h * 0.30), r, r * 0.62, n=9, cap1=False, tint=0.8)
        if s.full:
            s.tube((x, y, z + h * 0.30), (x, y, z + h * 0.34), r * 0.80, n=9, cap0=True, tint=1.0)
        s.tube((x, y, z + h * 0.34), (x, y, z + h), r * 0.42, r * 0.10, n=7, tint=0.8)
        if h > 0.040:
            s.lamp((x, y, z + h * 1.01), up=(0, 0, 1), kind="strobe" if h > 0.05 else "beacon", size=0.0014)


def bridge(s):
    """Hooked bridge that leans out over the gap, white over a slit of amber glass."""
    R = lambda y, w, z0, z1, k=0.35: np.array([(w, y, z0 + (z1 - z0) * 0.34), (w * 0.86, y, z1 - (z1 - z0) * 0.25), (w * k, y, z1), (-w * k, y, z1), (-w * 0.86, y, z1 - (z1 - z0) * 0.25), (-w, y, z0 + (z1 - z0) * 0.34)])
    # neck, raked forward, in two armoured stages with a lit slot between
    neck = [[(-w, y, z), (w, y, z), (w, y - d, z), (-w, y - d, z)] for w, y, d, z in ((0.0220, -0.066, 0.070, 0.0740), (0.0165, -0.062, 0.046, 0.0880), (0.0150, -0.056, 0.042, 0.0905), (0.0150, -0.050, 0.044, 0.1040))]
    with s.painted(DECK):
        loft(s, neck, closed=True, look=lambda i, j: dict(size=0.03, busy=0.8, tint=0.5 if j == 1 else 1.0), along=(0, 0, 1))
    for sx in (-1, 1):
        for z in (0.0795, 0.0845, 0.0965):
            w = float(np.interp(z, (0.074, 0.088, 0.104), (0.0220, 0.0165, 0.0150))) + 0.0006
            lightbar(s, (sx * w, -0.080, z), (0, 1, 0), (0, 0, 1), 0.022, 0.0012, 0)
    # crescent head
    y = (-0.0060, -0.0200, -0.0420, -0.0780, -0.1060, -0.1220)
    top = [R(*r) for r in zip(y, (0.0120, 0.0225, 0.0290, 0.0300, 0.0210, 0.0110), (0.1055, 0.1045, 0.1035, 0.1040, 0.1055, 0.1060), (0.1095, 0.1140, 0.1180, 0.1195, 0.1165, 0.1125))]
    red = lambda i, j: dict(coat=COAT if (j == 0 or (i in (0, 4) and j < 3) or (i == 2 and j in (1, 2))) else PLATE, size=0.04, busy=0.2)
    loft(s, top, look=lambda i, j: red(i, j), along=(0, 1, 0))
    for k in (0, -1):
        panel(s, out(top[k], (0, 1 if k == 0 else -1, 0)), tint=1.0, along=(1, 0, 0))
    # glass band set back under the brim, then the chin
    for a, b in zip(top, top[1:]):
        for i, j in ((0, 0), (5, 5)):
            sg = 1 if i == 0 else -1
            p, q = a[i], b[i]
            g = lambda v, d, z: V(v[0] - sg * d, v[1], v[2] - z)
            panel(s, out([p, q, g(q, 0.0030, 0.0006), g(p, 0.0030, 0.0006)], (0, 0, -1)), tint=0.4)
            panel(s, out([g(p, 0.0030, 0.0006), g(q, 0.0030, 0.0006), g(q, 0.0040, 0.0042), g(p, 0.0040, 0.0042)], (sg, 0.3, 0)), tint=0.25)
            m = 3 if s.full else 1  # panes in each length of glass
            for n in range(m):
                c0, c1 = lerp(p, q, (n + 0.12) / m), lerp(p, q, (n + 0.88) / m)
                w = np.array([g(c0, 0.0026, 0.0012), g(c1, 0.0026, 0.0012), g(c1, 0.0034, 0.0036), g(c0, 0.0034, 0.0036)])
                w = w if -newell(w).dot(V(sg, 0.3, 0)) > 0 else w[[1, 0, 3, 2]]
                s.panes.append((w, 1, 1.0))
    low = [np.array([(r[0][0] - 0.0040, r[0][1], r[0][2] - 0.0042), (0.35 * r[0][0], r[0][1], 0.0985 if 0 < k < 5 else 0.1025), (-0.35 * r[0][0], r[0][1], 0.0985 if 0 < k < 5 else 0.1025), (-r[0][0] + 0.0040, r[0][1], r[0][2] - 0.0042)]) for k, r in enumerate(top)]
    with s.painted(DECK):
        loft(s, low, look=lambda i, j: dict(size=0.03, busy=0.8, tint=0.85), along=(0, 1, 0))
    f = top[0]
    for z0, z1, t in ((0.1062, 0.1020, 0.25),):
        panel(s, out([(0.0080, y[0] - 0.0012, z0), (-0.0080, y[0] - 0.0012, z0), (-0.0060, y[0] - 0.0012, z1), (0.0060, y[0] - 0.0012, z1)], (0, 1, 0)), tint=t)
    lightbar(s, (0, y[0] - 0.0008, 0.1045), (1, 0, 0), (0, 0, 1), 0.012, 0.0018, 1)
    # slanting brace behind
    a, b = V(0, -0.1080, 0.1080), V(0, -0.1460, 0.0800)
    d = unit(b - a)
    n = np.cross((1, 0, 0), d)
    loft(s, [[c + V(x, 0, 0) + n * h for x, h in ((0.0065, 0.003), (0.0065, -0.003), (-0.0065, -0.003), (-0.0065, 0.003))] for c in (a, b)], closed=True, size=0.03, busy=0.4, along=tuple(d))
    s.mast((0.006, -0.094, 0.1170), 0.018)


# -- underside ---------------------------------------------------------------------


def stair(s):
    """Broad stepped strip under the keel, from the stern rim to the drive block."""
    keel = lambda y: BOWL(y)
    n = 11
    ys = np.linspace(-0.480, 0.030, n + 1)
    for k, (a, b) in enumerate(zip(ys, ys[1:])):
        w = min(0.044, HALF(a) - 0.002)
        z0, z1 = min(keel(a) + 0.010, RIM - 0.004), min(keel(b) + 0.010, RIM - 0.004)
        low0, low1 = keel(a) - 0.0070, keel(b) - 0.0110
        # side walls with windows, then a stepped plate below
        for sx in (-1, 1):
            q = [V(sx * w, a, z0), V(sx * w, b, z1), V(sx * w, b, keel(b) - 0.0050), V(sx * w, a, keel(a) - 0.0050)]
            q = q if newell(np.array(q)).dot(V(sx, 0, 0)) < 0 else [q[1], q[0], q[3], q[2]]
            s.strip(*q, "WIN" if k % 3 else "PIPES")
        o = lambda y, g, z: np.array([(w - g, y, z), (-w + g, y, z)])
        q = np.array([*o(a, 0, keel(a) - 0.0050), *o(b, 0, keel(b) - 0.0050)[::-1]])
        panel(s, out(q, (0, 0, -1)), tint=0.45, along=(0, 1, 0))
        t = w - 0.007
        A, B = [(t, a + 0.003, keel(a) - 0.0040), (-t, a + 0.003, keel(a) - 0.0040)], [(t, b - 0.006, keel(b) - 0.0040), (-t, b - 0.006, keel(b) - 0.0040)]
        C, D = [(t - 0.002, a + 0.004, low0), (-t + 0.002, a + 0.004, low0)], [(t - 0.002, b - 0.007, low1), (-t + 0.002, b - 0.007, low1)]
        with s.painted(GREY):
            face(s, out([*C, *D[::-1]], (0, 0, -1)), size=0.05, busy=1.2, tint=1.0 - 0.14 * (k % 2))
        for p, q, r, u, want in ((B[0], B[1], D[1], D[0], (0, 1, 0)), (A[0], A[1], C[1], C[0], (0, -1, 0)), (A[0], B[0], D[0], C[0], (1, 0, 0)), (A[1], B[1], D[1], C[1], (-1, 0, 0))):
            e = [V(p), V(q), V(r), V(u)]
            e = e if newell(np.array(e)).dot(V(want)) < 0 else [e[1], e[0], e[3], e[2]]
            s.strip(*e, "WINB" if want[1] <= 0 else "TRENCH")
        if s.full:
            for x in (-0.018, 0.0, 0.018):
                if s.rng.random() < 0.7:
                    y = lerp(a, b, float(s.rng.uniform(0.3, 0.7)))
                    z = lerp(low0, low1, (y - a) / (b - a))
                    with s.at((x, y, z), x=(1, 0, 0), z=(0, 0, -1)):
                        s.box((0, 0, 0), (0.0100, 0.0160, 0.0022), SECOND, taper=0.12)
    for y in (-0.42, -0.24, -0.05):
        s.lamp((0, y, keel(y) - 0.0125), up=(0, 0, -1), kind="marker", size=0.0012)


def ring(z, w, y0, y1):
    return np.array([(w, y0, z), (w, y1, z), (-w, y1, z), (-w, y0, z)])


def rows(s, a, b, i, v0, v1, kind="WIN", up=0.0009):
    """A row of windows on wall i between two rings."""
    j = (i + 1) % 4
    q = np.array([lerp(a[i], b[i], v0), lerp(a[j], b[j], v0), lerp(a[j], b[j], v1), lerp(a[i], b[i], v1)])
    m = (a.mean(0) + b.mean(0)) / 2
    n = newell(q)
    n = n if n.dot(q.mean(0) - m) > 0 else -n
    q = q + n * up
    q = np.array([lerp(q[0], q[1], 0.06), lerp(q[0], q[1], 0.94), lerp(q[3], q[2], 0.94), lerp(q[3], q[2], 0.06)])
    s.strip(*(q if newell(q).dot(n) < 0 else q[[1, 0, 3, 2]]), kind)


def pod(s):
    """The hanging drive block: dark stepped works round seven warm outlets."""
    # broad shoulders that carry the block up into the bowl, ivory with a red foot
    sh = [ring(-0.0740, 0.1080, 0.176, -0.064), ring(-0.0960, 0.1020, 0.168, -0.030)]
    loft(s, sh, closed=True, look=lambda i, j: dict(size=0.07, busy=0.6), along=(0, 1, 0))
    panel(s, out(sh[1], (0, 0, -1)), tint=0.4)
    sh = [ring(-0.0950, 0.0940, 0.164, -0.016), ring(-0.1120, 0.0880, 0.158, 0.004), ring(-0.1420, 0.0720, 0.142, 0.024)]
    with s.painted(DARK):
        loft(s, sh, closed=True, look=lambda i, j: dict(size=0.04, busy=1.6), along=(0, 0, 1))
    for i in (0, 1, 2, 3):
        rows(s, sh[0], sh[1], i, 0.25, 0.65)
        rows(s, sh[1], sh[2], i, 0.10, 0.30)
        rows(s, sh[1], sh[2], i, 0.55, 0.75, "WINB")
    panel(s, out(sh[2], (0, 0, -1)), tint=0.4)
    core = [ring(-0.1400, 0.0560, 0.140, 0.012), ring(-0.1700, 0.0580, 0.130, 0.004), ring(-0.2150, 0.0440, 0.112, 0.000), ring(-0.2500, 0.0260, 0.088, 0.010)]
    with s.painted(DARK):
        loft(s, core, closed=True, look=lambda i, j: dict(size=0.036, busy=1.8), along=(0, 0, 1))
        face(s, out(core[-1], (0, 0, -1)), size=0.04, busy=1.0)
    for j, v in ((0, 0.45), (1, 0.18), (1, 0.62), (2, 0.35)):
        for i in (0, 2, 3):
            rows(s, core[j], core[j + 1], i, v, v + 0.16 * (1 if j else 1.4), "WIN" if j != 2 else "WINB")
    with s.mirrored():
        # forward ledges, like the prongs of a comb
        for x, z, y1, l, w in ((0.060, -0.1080, 0.250, 0.11, 0.026), (0.066, -0.1340, 0.222, 0.10, 0.024), (0.056, -0.1640, 0.186, 0.08, 0.022), (0.048, -0.1920, 0.160, 0.07, 0.020), (0.036, -0.2200, 0.140, 0.06, 0.017)):
            r = lambda y, k, h: np.array([(x + w / 2 * k, y, z + h), (x - w / 2 * k, y, z + h), (x - w / 2 * k, y, z - h), (x + w / 2 * k, y, z - h)])
            R = [r(y1 - l, 1.0, 0.0060), r(y1 - 0.030, 1.0, 0.0060), r(y1, 0.66, 0.0024)]
            with s.painted(DECK):
                loft(s, R, closed=True, look=lambda i, j: dict(size=0.05, busy=0.6), along=(0, 1, 0))
            panel(s, out(R[-1], (0, 1, 0)), tint=0.9)
            lightbar(s, (x + w / 2 + 0.0005, y1 - 0.045, z), (0, 1, 0), (0, 0, 1), 0.020, 0.0013, 0)
        drive(s, (0.0360, -0.048, -0.166), 0.0225, 1.1, 0.075)
        drive(s, (0.0480, 0.000, -0.1275), 0.0098, 0.8, 0.060)
        drive(s, (0.0760, 0.004, -0.1560), 0.0098, 0.8, 0.070)
        # block that holds the outer small drive, and a feed pipe
        c = V(0.0760, 0, -0.1560)
        g = lambda y, k: np.array([(c[0] + 0.0155 * k, y, c[2] + 0.0130 * k), (c[0] - 0.0155 * k, y, c[2] + 0.0130 * k), (c[0] - 0.0155 * k, y, c[2] - 0.0130 * k), (c[0] + 0.0155 * k, y, c[2] - 0.0130 * k)])
        with s.painted(DARK):
            loft(s, [g(0.112, 0.75), g(0.092, 1.0), g(0.042, 1.0), g(0.036, 0.85)], closed=True, look=lambda i, j: dict(size=0.04, busy=1.2), along=(0, 1, 0))
        panel(s, out(g(0.112, 0.75), (0, 1, 0)), tint=0.7)
        panel(s, out(g(0.036, 0.85), (0, -1, 0)), tint=0.4)
        if s.full:
            s.pipe([(0.060, 0.060, -0.182), (0.056, 0.020, -0.196), (0.036, -0.004, -0.206)], 0.0030, n=8, tint=0.7)
            s.pipe([(0.026, 0.040, -0.132), (0.024, -0.004, -0.136), (0.030, -0.020, -0.146)], 0.0026, n=8, tint=0.7)
    drive(s, (0, -0.038, -0.216), 0.0225, 1.1, 0.075)
    panel(s, out([(0.030, 0.0105, -0.142), (-0.030, 0.0105, -0.142), (-0.030, 0.0105, -0.120), (0.030, 0.0105, -0.120)], (0, -1, 0)), tint=0.4)


def drive(s, p, r, power, length):
    """One outlet: stepped dark barrel, ribbed collar and a deep amber-lit bell."""
    p, d = V(p), V(0, -1, 0)
    n = (30 if r > 0.02 else 20) if s.full else (12 if r > 0.02 else 8)
    a = p - d * length
    L = length - r * 0.55
    s.lathe(a, d, [(0, r * 0.86, "METAL"), (L * 0.20, r * 1.02, "RIBS"), (L * 0.42, r * 1.02, "METAL"), (L * 0.44, r * 1.14, "METAL"), (L * 0.62, r * 1.14, "RIBS"), (L * 0.64, r * 1.06, "METAL"), (L * 0.96, r * 1.10, "METAL"), (L, r * 1.18, "METAL")], n=n, tint=0.62)
    if s.full and r > 0.02:
        for k in range(8):
            t = 2 * math.pi * (k + 0.5) / 8
            e = V(math.cos(t), 0, math.sin(t))
            with s.at(a + d * L * 0.80 + e * r * 1.08, x=np.cross(d, e), y=d, z=e):
                s.box((0, 0, 0), (r * 0.22, L * 0.28, r * 0.10), SECOND, taper=0.12, tint=0.9)
    s.engine(p, r, r * 1.5, n=n, plume=0.8, power=power, collar="METAL")


def struts(s):
    """Side frames that sweep down and wrap under the lowest bell: ivory above, red below."""
    def leg(x, z, y0, y1, t):
        return np.array([(x, y0, z), (x, y1, z), (x - t, y1, z + t * 0.4), (x - t, y0, z + t * 0.4)])

    A = [leg(0.1010, -0.0960, 0.182, 0.094, 0.014), leg(0.0960, -0.1300, 0.158, 0.092, 0.014), leg(0.0860, -0.1740, 0.134, 0.084, 0.014), leg(0.0800, -0.1860, 0.127, 0.078, 0.014), leg(0.0580, -0.2160, 0.106, 0.050, 0.014), leg(0.0300, -0.2540, 0.066, 0.004, 0.014)]
    look = lambda i, j: dict(coat=COAT if j > 2 else PLATE, size=0.06, busy=0.3) if i in (0, 2) else dict(coat=COAT if j > 2 or i == 1 else PLATE, size=0.06, busy=0.0, tint=0.95)
    loft(s, A, closed=True, look=look, along=(0, 1, 0))
    B = [np.array([(0.0300, 0.066, -0.2540), (0.0300, 0.004, -0.2540), (0.0160, 0.004, -0.2470), (0.0160, 0.066, -0.2470)]), np.array([(0.0, 0.062, -0.2620), (0.0, 0.0, -0.2620), (0.0, 0.0, -0.2500), (0.0, 0.062, -0.2500)])]
    loft(s, B, closed=True, look=lambda i, j: dict(coat=COAT, size=0.05, busy=0.2), along=(0, 1, 0))
    # brackets between strut and block
    for x0, x1, y, z in ((0.0800, 0.0900, 0.120, -0.128), (0.0560, 0.0700, 0.100, -0.182), (0.0380, 0.0500, 0.074, -0.214)):
        s.box(((x0 + x1) / 2, y, z - 0.004), (x1 - x0 + 0.008, 0.016, 0.0090), SECOND, taper=0.05, tint=0.8, base=True)
    s.lamp((0.0705, 0.074, -0.2010), up=(1, 0, -0.4), kind="marker", size=0.0012)
