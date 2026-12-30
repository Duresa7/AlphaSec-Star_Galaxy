"""Hutt Cartel Cruiser, our own design.

A swollen back of beaten copper scales in heavy bronze hoops, overhanging a pillared
gallery that runs the length of the ship. A palace terrace rides on top with a throne dome,
an awning and four odd-sized minarets. Banded tusks guard a lit cargo mouth.
"""

import math

import numpy as np

from kit import COAT, MECH, PLATE, SECOND, Ship, V, curve, newell, poly_area, smooth_interp, unit
from plating import DEEP, Skin, bay, coat_uv, edge, face, lightbar, loft, panel, plated, revolve, rim_tile, shrink, slab

RED = "A1"
BRONZE = "S1"
W = curve((0.42, 0.104), (0.30, 0.160), (0.16, 0.200), (0.0, 0.214), (-0.15, 0.198), (-0.30, 0.150), (-0.42, 0.102), (-0.49, 0.076))
H = curve((0.42, 0.046), (0.30, 0.084), (0.16, 0.112), (0.0, 0.122), (-0.15, 0.112), (-0.30, 0.086), (-0.42, 0.055), (-0.49, 0.042))
B = curve((0.42, 0.026), (0.28, 0.064), (0.10, 0.098), (-0.05, 0.102), (-0.22, 0.082), (-0.38, 0.050), (-0.49, 0.034))
ZT, ZB = 0.024, -0.020  # roof and floor of the gallery
SEAMS = (0.422, 0.318, 0.205, 0.092, -0.026, -0.142, -0.252, -0.356, -0.462)
GUNS = ((0.108, 1.0), (-0.100, 0.88))  # flank guns: place along the ship, size
FIELD = 0.395  # the scales end here and the spine begins


def build():
    s = Ship("hutt_cartel_cruiser", "hutt", seed=83, engine=(1.0, 0.84, 0.28))
    if s.light:
        s.plate_scale, s.bend_scale = 2.4, 2.6
    s.cool, s.trim = 0.0, 0.2
    spine(s)
    palace(s)
    bridge(s)
    mouth(s)
    stern(s)
    with s.mirrored():
        scales(s)
        belly(s)
        gallery(s)
        tusk(s)
        for y, k in GUNS:
            flank_gun(s, y, k)
        tanks(s)
    return s


# -- form ----------------------------------------------------------------------


def back(u, y, k=1.0, up=0.0):
    """Point on the back. u runs from the starboard gallery roof over the top to port."""
    a = u * math.pi
    c, q = math.cos(a), math.sin(a)
    r = (abs(c) ** 2.35 + abs(q) ** 2.35) ** (-1 / 2.35)
    p = V((W(y) + 0.004) * k * c * r, y, ZT + H(y) * k * q * r)
    return p + unit(p - V(0, y, ZT - 0.04)) * up


def under(u, y, up=0.0):
    a = u * math.pi
    c, q = math.cos(a), math.sin(a)
    r = (abs(c) ** 2.2 + abs(q) ** 2.2) ** (-1 / 2.2)
    p = V((W(y) + 0.002) * c * r, y, ZB - 0.008 - B(y) * q * r)
    return p + unit(p - V(0, y, 0.03)) * up


def out(q, want):
    q = np.array(q, float)
    return q if newell(q).dot(V(want)) > 0 else q[::-1]


def band(f, b, u0, u1):
    """One segment of the back. It flares aft, over the start of the next."""
    return lambda a, v: back(u0 + (u1 - u0) * a, f + (b - f) * v, 0.972 + 0.050 * v**1.7)


def hoop(s, f, b, u0, u1):
    """Heavy bronze band over the end of a segment, with a deep shadow behind it."""
    prof = [(0.0150, -0.0015), (0.0135, 0.0050), (0.0040, 0.0068), (-0.0010, 0.0050), (-0.0020, 0.0010), (-0.0020, -0.0105)]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])

    def at(a, v):
        dy, up = (np.interp(v * L[-1], L, [p[k] for p in prof]) for k in (0, 1))
        return back(u0 + (u1 - u0) * a, b + dy, 1.018, up)

    m = back((u0 + u1) / 2, b)
    f_ = Skin(s, at, (0.030, 0.0095), m + (V(0, b, ZT - 0.06) - m) * 0.5, res=(40, 30))
    with s.painted(BRONZE):
        plated(s, f_, size=0.075, busy=0.0, tint=0.85)
    if s.full:  # square nail heads
        n = int(math.dist(back(u0, b), back(u1, b)) * 1.15 / 0.0230)
        for i in range(n):
            u = u0 + (u1 - u0) * (i + 0.5) / n
            p = back(u, b + 0.0088, 1.018, 0.0060)
            z = unit(p - V(0, p[1], ZT - 0.04))
            with s.at(p, x=np.cross((0, 1, 0), z), z=z):
                s.box((0, 0, -0.0004), (0.0050, 0.0050, 0.0022), "METAL", taper=0.4, tint=1.25)


def leaf(s, f, q, rise, tint, trim=False):
    """One scale: its rounded end stands proud of the row behind."""
    q = f.sheet(q)
    q = q if poly_area(q) > 0 else q[::-1]
    lo, hi = q[:, 1].min(), q[:, 1].max()
    high = lambda p, up=0.0: (0.0003 + rise * (np.asarray(p)[:, 1] - lo) / (hi - lo) + up)[:, None]

    dim = lambda p: 0.34 + 0.74 * np.clip((np.asarray(p)[:, 1] - lo) / (hi - lo) * 1.25, 0, 1)  # shadow under the row in front

    def layer(c, up, low, tint):
        o = f.fit(c) if s.full else c
        i = shrink(o, 0.0010)
        a, t = f.lift(o, low), f.lift(i, high(i, up))
        off, turn = s.rng.random(2), float(s.rng.choice([-1.0, 1.0]))
        k = len(o)
        for j in range(k):
            m = (j + 1) % k
            w = float(np.linalg.norm(o[m] - o[j]))
            if s.light and min(o[j][1], o[m][1]) < lo + (hi - lo) * 0.5:  # only the free edge shows
                continue
            s.add([a[j], a[m], t[m], t[j]], s.patch_uv(rim_tile(s), w, 0.0022, ((0, 1), (1, 1), (1, 0), (0, 0))), tint=tint * 1.05)
        core = i
        if s.full:  # worn rim, darker towards the overlap
            core = shrink(i, 0.0030)
            r = f.lift(core, high(core, up))
            for j in range(k):
                m = (j + 1) % k
                e = np.array([i[j], i[m], core[m], core[j]])
                s.add([t[j], t[m], r[m], r[j]], **coat_uv(s, e, off, turn), nrm=tilt(f, e, rise / (hi - lo)), tint=np.array([1.18, 1.18, 1.0, 1.0]) * tint * dim(e), ao=2)
        for e in f.pieces_of(core) if s.full else [core]:
            s.add(f.lift(e, high(e, up)), **coat_uv(s, e, off, turn), nrm=tilt(f, e, rise / (hi - lo)), tint=tint * dim(e), ao=2)
        return i

    o = layer(shrink(q, 0.0005), 0.0, DEEP, tint)
    if trim and s.full:  # chased inner panel
        layer(shrink(o, 0.0052), 0.0009, 0.0, tint * 1.04)


def tilt(f, q, slope):
    q = np.asarray(q, float)
    d = f.lift(q + V(0, 1e-3)) - f.lift(q)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    n = f.normals(q) - d * slope
    return n / np.linalg.norm(n, axis=1, keepdims=True)


def scales(s):
    """Rows of beaten copper scales between the hoops, no two quite alike."""
    for n, (f, b) in enumerate(zip(SEAMS, SEAMS[1:])):
        at = band(f, b, 0.0, FIELD)
        skin = Skin(s, at, (0.026, 0), (0, (f + b) / 2, 0), res=(40, 12))
        skin.base()
        rows = 3 if s.full else 2
        wide = skin.size[0] / (0.0350 if s.full else 0.044)
        cols = max(3, int(round(wide)))
        for r in range(rows + 1):
            b0, b1 = max(0.0, (r - 0.42) / rows), min(1.0, (r + 0.93) / rows)
            if r == rows:
                b0, b1 = (r - 0.42) / rows, 1.0
            bm = b0 + (b1 - b0) * 0.55
            for c in range(cols + 1):
                x0, x1 = (c - 0.5 * (r % 2)) / cols, (c + 1 - 0.5 * (r % 2)) / cols
                m, hw = (x0 + x1) / 2, (x1 - x0) / 2
                x0, x1 = max(x0, 0.0), min(x1, 1.0)
                if x1 - x0 < 0.2 / cols:
                    continue
                k = 6 if s.full else 4
                xs = np.linspace(x1, x0, k)
                round_ = lambda x: bm + (b1 - bm) * math.sqrt(max(0.0, 1 - ((x - m) / hw) ** 2)) ** 0.8
                q = [(x0, b0), (x1, b0)] + [(x, max(round_(x), b0 + 0.02)) for x in xs]
                roll = s.rng.random()
                if s.full and roll < 0.022 and r and n > 1 and 0.1 < m < 0.8:  # lost, with pipes behind
                    e = skin.lift(skin.sheet([(x0, b0 + 0.05), (x1, b0 + 0.05), (x1, bm), (x0, bm)]), DEEP + 0.0002)
                    s.greeble(out(e, e.mean(0) - V(0, e[0][1], 0)), 40, size=(0.002, 0.009), height=(0.0008, 0.0026), tiles=MECH, margin=0)
                    continue
                green = roll > (0.955 if n not in (2, 5) else 0.80)
                with s.painted(COAT if green else PLATE):
                    leaf(s, skin, q, 0.0036, (1 + s.rng.normal(0, 0.09)) * float(s.rng.choice([1, 1, 1, 0.82, 1.12])), trim=s.rng.random() < 0.28)
        hoop(s, f, b, 0.0, FIELD + 0.02)
        # hooked spines on every other hoop
        if n in (1, 2, 3, 4, 5, 6):
            for u in (0.17, 0.30) if s.full else (0.26,):
                k = 0.75 + 0.25 * math.sin((n + 0.5) / 7 * math.pi)
                p = back(u, b + 0.006, 1.018, 0.004)
                z = unit(p - V(0, p[1], ZT - 0.04))
                s.horn([p - z * 0.004, p + z * 0.0115 * k - V(0, 0.010 * k, 0), p + z * 0.0165 * k - V(0, 0.032 * k, 0)], [0.0066 * k, 0.0046 * k, 0.0009], n=7 if s.full else 4, pick=lambda i, j: "METAL", tu=7, tv=4, sub=3 if s.full else 1)
        # moulding between the scales and the spine
        g = [at(1.0, v) + V(0, 0, 0.001) for v in np.linspace(0, 1, 5 if s.full else 2)]
        s.pipe(g, 0.0042, n=8, tint=0.95)
    for y, u in ((0.262, 0.245), (0.034, 0.250), (-0.198, 0.245), (-0.310, 0.250)):
        p = back(u, y, 1.0, 0.0015)
        z = unit(p - V(0, y, ZT - 0.05))
        s.lathe(p - z * 0.003, z, [(0, 0.0170, "METAL"), (0.0055, 0.0160, "METAL"), (0.0070, 0.0140, "RIBS"), (0.0070, 0.0, "METAL")], n=22 if s.full else 10, tint=0.8)
        s.turret(p + z * 0.0040, up=z, s=1.15)


def spine(s):
    """The ridge of the back, plated in dark bronze courses."""
    for n, (f, b) in enumerate(zip(SEAMS, SEAMS[1:])):
        if n == 5:  # the palace covers the middle
            hoop(s, f, b, FIELD - 0.001, 1 - FIELD + 0.001)
        if 2 <= n <= 5:
            continue
        skin = Skin(s, band(f, b, FIELD, 1 - FIELD), (0.036, 0), (0, (f + b) / 2, 0), res=(20, 12))
        with s.painted(BRONZE):
            plated(s, skin, [((0.30, 0), (0.30, 1)), ((0.70, 0), (0.70, 1)), ((0.0, 0.5), (0.3, 0.5)), ((0.7, 0.5), (1.0, 0.5))], size=0.075, busy=0.5, tint=0.95)
        hoop(s, f, b, FIELD - 0.001, 1 - FIELD + 0.001)


# -- belly and gallery ---------------------------------------------------------


def belly(s):
    ys = (0.405, 0.300, 0.180, 0.055, -0.075, -0.200, -0.320, -0.470)
    for n, (f, b) in enumerate(zip(ys, ys[1:])):
        skin = Skin(s, lambda a, v: under(0.5 * a, f + (b - f) * v), (0.044, 0), (0, (f + b) / 2, 0), res=(40, 12))
        with s.painted(BRONZE if n % 2 else PLATE):
            plated(s, skin, [((0.42, 0), (0.42, 1)), ((0.80, 0), (0.80, 1))], size=0.13, busy=0.2, tint=0.80)
        if n == 6:
            continue
        # keel ribs
        prof = [(0.0085, -0.002), (0.0065, 0.0052), (-0.0065, 0.0052), (-0.0085, -0.002)]
        rib = Skin(s, lambda a, v: under(0.5 * a, b + np.interp(v, (0, 0.3, 0.7, 1), [p[0] for p in prof]), np.interp(v, (0, 0.3, 0.7, 1), [p[1] for p in prof])), (0.032, 0.0075), (0, b, 0), res=(40, 20))
        with s.painted(BRONZE):
            plated(s, rib, size=0.09, busy=0.0, tint=1.05)
    for y, u in ((0.120, 0.40), (-0.140, 0.40)):
        p = under(u, y, 0.001)
        z = unit(p - V(0, y, 0.03))
        s.turret(p, up=z, s=1.0)
    # great cargo doors along the keel, each with a lamp at its corner
    if s.full:
        for y in (0.118, -0.010, -0.138):
            for x, w in ((0.016, 0.026),):
                p = V(x, y, under(0.5, y)[2] - 0.0008)
                with s.at(p, x=(1, 0, 0), z=(0, 0, -1)):
                    s.box((0, 0, 0), (w, 0.060, 0.0022), SECOND, taper=0.05, tint=0.9)
                    for k in range(5):
                        s.box((0, -0.022 + 0.011 * k, 0.0022), (w * 0.84, 0.0030, 0.0012), "METAL", taper=0.1, tint=0.75)
            s.lamp((0.033, y + 0.028, under(0.5, y)[2] - 0.0014), up=(0, 0, -1), kind="marker", size=0.0011)


def gallery(s):
    """Pillared arcade under the overhang: arches, lit rooms, shutters and a deck with a rail."""
    wall_in, col_in = 0.030, 0.0075
    n = 34 if s.full else 14
    ys = np.linspace(0.352, -0.440, n + 1)
    X = lambda y: W(y) + 0.004
    P = lambda y, d, z: V(X(y) - d, y, z)
    top, low = ZT - 0.0015, ZB + 0.0010
    busy = lambda y0, y1: any(y0 < g + 0.030 * k and y1 > g - 0.030 * k for g, k in GUNS)
    group = 0
    for i, (y0, y1) in enumerate(zip(ys, ys[1:])):
        y0, y1 = y1, y0  # aft to fore
        side = unit(np.cross(P(y1, 0, 0) - P(y0, 0, 0), (0, 0, 1)))
        # ceiling, deck and rear wall
        panel(s, out([P(y0, -0.0002, top), P(y1, -0.0002, top), P(y1, wall_in, top), P(y0, wall_in, top)], (0, 0, -1)), tint=0.42, along=(0, 1, 0))
        panel(s, out([P(y0, -0.010, low), P(y1, -0.010, low), P(y1, wall_in, low), P(y0, wall_in, low)], (0, 0, 1)), tint=0.62, along=(0, 1, 0))
        q = out([P(y0, wall_in, low), P(y1, wall_in, low), P(y1, wall_in, top), P(y0, wall_in, top)], side)
        s.add(q, s.patch_uv("S0", 0.022, 0.04, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.55)
        if busy(y0, y1):
            continue
        at = lambda t, z, d=0.0: P(y0 + (y1 - y0) * t, wall_in, z) + side * d
        group = group - 1 if group else int(s.rng.integers(3, 8))
        if group == 0:
            level = 0.0
        else:
            level = [0.95, 0.95, 0.80, 0.12][int(s.rng.integers(4))] if group % 3 else 0.95
        if level:  # tall round-headed windows, in lit suites with dark gaps
            for a, b in ((0.14, 0.46), (0.54, 0.86)) if s.full else ((0.12, 0.88),):
                m, h = (a + b) / 2, 0.0265
                q = np.array([at(a, low + h, 0.0006), at(b, low + h, 0.0006), at(b, low + 0.0060, 0.0006), at(a, low + 0.0060, 0.0006)])
                q = q if -newell(q).dot(side) > 0 else q[[1, 0, 3, 2]]
                s.panes.append((q, 0, level))
                q = np.array([at(m - 0.09, low + h + 0.0052, 0.0006), at(m + 0.09, low + h + 0.0052, 0.0006), at(b, low + h + 0.0006, 0.0006), at(a, low + h + 0.0006, 0.0006)])
                if s.full:
                    q = q if -newell(q).dot(side) > 0 else q[[1, 0, 3, 2]]
                    s.panes.append((q, 0, level))
                    for z in (low + 0.0130, low + 0.0200):  # glazing bars
                        e = np.array([at(a, z, 0.0012), at(b, z, 0.0012), at(b, z + 0.0008, 0.0012), at(a, z + 0.0008, 0.0012)])
                        panel(s, out(e, side), tint=0.4)
        # arch between two pillars
        c0, c1 = P(y0, col_in, 0), P(y1, col_in, 0)
        w = np.linalg.norm(c1 - c0)
        d = (c1 - c0) / w
        spring, r = top - 0.0165, 0.40
        k = 9 if s.full else 5
        arc = [((0.5 - r * math.cos(t)), spring + 0.0125 * math.sin(t) ** 0.8 if math.sin(t) > 0 else spring) for t in np.linspace(0, math.pi, k)]
        pt = lambda t, z, o=0.0: V(*(c0 + (c1 - c0) * t)[:2], z) + side * o
        face_ = 0.0016
        for (t0, z0), (t1, z1) in zip(arc, arc[1:]):
            panel(s, out([pt(t0, z0, face_), pt(t1, z1, face_), pt(t1, top, face_), pt(t0, top, face_)], side), tint=0.95, along=d)
            panel(s, out([pt(t0, z0, face_), pt(t1, z1, face_), pt(t1, z1, -0.004), pt(t0, z0, -0.004)], (0, 0, -1)), tint=0.55)
        for t0, t1 in ((0.0, arc[0][0]), (arc[-1][0], 1.0)):
            panel(s, out([pt(t0, spring, face_), pt(t1, spring, face_), pt(t1, top, face_), pt(t0, top, face_)], side), tint=0.95, along=d)
        if s.full:  # keystone
            with s.at(pt(0.5, top - 0.0045, 0.0014), x=d, y=(0, 0, 1), z=side):
                s.box((0, 0, 0), (0.0042, 0.0064, 0.0018), "METAL", taper=0.2)
            if s.rng.random() < 0.20:  # shutter let down on its stays
                a = [pt(0.14, top - 0.006, -0.002), pt(0.86, top - 0.006, -0.002), pt(0.86, top - 0.0205, 0.0085), pt(0.14, top - 0.0205, 0.0085)]
                with s.painted(RED if s.rng.random() < 0.6 else COAT):
                    panel(s, out(a, side + V(0, 0, 1)), along=d)
                    panel(s, out(a, -side - V(0, 0, 1)), along=d, tint=0.4)
        # pillar with base and capital
        c = P(y0, col_in, 0)
        z = lambda h: V(c[0], c[1], h)
        s.tube(z(low), z(low + 0.0040), 0.0040, 0.0036, n=8, tint=0.9)
        s.tube(z(low + 0.0040), z(spring), 0.0026, 0.0024, n=8, cap1=False, tint=1.0)
        s.tube(z(spring - 0.0010), z(spring + 0.0034), 0.0026, 0.0044, n=8, tint=1.0)
        if s.full:  # rail along the deck
            for t in (0.0, 0.33, 0.67):
                b = P(y0 + (y1 - y0) * t, -0.0055, low)
                s.box(b, (0.0012, 0.0012, 0.0062), "METAL", taper=0.0, tint=0.9)
            s.tube(P(y0, -0.0055, low + 0.0064), P(y1, -0.0055, low + 0.0064), 0.0009, n=5, cap1=False)
    # heavy rounded moulding on the edge of the deck
    ends = np.linspace(0.385, -0.462, 11 if s.full else 5)
    prof = [(-0.004, 0.0012), (0.0095, 0.0012), (0.0135, -0.0030), (0.0135, -0.0085), (0.0090, -0.0135), (-0.004, -0.0165)]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    for y0, y1 in zip(ends, ends[1:]):

        def at(a, v):
            y = y0 + (y1 - y0) * a
            dx, dz = (np.interp(v * L[-1], L, [p[k] for p in prof]) for k in (0, 1))
            return V(X(y) + dx, y, ZB + dz)

        with s.painted(BRONZE):
            plated(s, Skin(s, at, (0.045, 0.0075), (0, (y0 + y1) / 2, ZB), res=(12, 24)), size=0.1, busy=0.0, tint=1.05)
    for y in np.linspace(0.33, -0.42, 9):
        s.lamp((X(y) + 0.0140, y, ZB - 0.0058), up=(1, 0, 0), kind="marker", size=0.0011)


# -- flank guns, tanks and tusks -----------------------------------------------


def flank_gun(s, y, k):
    """Drum sponson that breaks the gallery, a green dome above and below, and long twin guns."""
    c = V(W(y) + 0.012, y, 0.002)
    z = V(0, 0, 1)
    n = 24 if s.full else 10
    revolve(s, c, z, [(-0.0215, 0.0300 * k), (0.0215, 0.0300 * k)], n=n, size=0.07, up=(1, 0, 0), busy=0.4, tint=0.85)
    for sg in (1, -1):
        a = c + z * sg * 0.0205
        s.lathe(a, z * sg, [(0, 0.0300 * k, "METAL"), (0.0010, 0.0340 * k, "METAL"), (0.0055, 0.0345 * k, "RIBS"), (0.0070, 0.0325 * k, "METAL"), (0.0070, 0.0270 * k, "METAL")], n=n, tint=1.0)
        prof = [(0.0060 + 0.0220 * k * math.sin(e), 0.0290 * k * math.cos(e)) for e in np.linspace(0, 1.30, 6)]
        with s.painted():
            revolve(s, a, z * sg, prof, n=n, size=0.2, parts=4 if s.full else 2, up=(1, 0, 0), busy=0.0, bend=1)
        top = a + z * sg * (0.0060 + 0.0212 * k)
        s.lathe(top, z * sg, [(-0.001, 0.0092 * k, "METAL"), (0.0030, 0.0082 * k, "METAL"), (0.0045, 0.0050 * k, "METAL"), (0.0070, 0.0022 * k, "METAL"), (0.0095, 0.0030 * k, "METAL"), (0.0115, 0.0, "METAL")], n=14 if s.full else 8, tint=1.0)
    # gun cradle and barrels, toed slightly out
    d = unit(V(0.045, 1, 0.0))
    x = unit(np.cross(d, z))
    with s.at(c + d * 0.026 * k, x=x, y=d, z=z):
        s.box((0, 0, -0.0145 * k), (0.030 * k, 0.020 * k, 0.029 * k), SECOND, taper=0.14)
        for dz in (-0.0072 * k, 0.0072 * k):
            m = lambda t: V(0, t * k, dz)
            if s.light:
                s.tube(m(0.004), m(0.080), 0.0060 * k, 0.0048 * k, n=11, tint=0.75)
                s.tube(m(0.080), m(0.136), 0.0034 * k, 0.0050 * k, n=11, tint=0.8)
                continue
            s.tube(m(0.004), m(0.030), 0.0062 * k, 0.0056 * k, n=12, cap0=True, tint=0.85)
            s.tube(m(0.030), m(0.036), 0.0068 * k, n=12, cap0=True, tint=1.0)
            s.tube(m(0.036), m(0.074), 0.0044 * k, 0.0040 * k, n=10, tint=0.7)
            s.tube(m(0.074), m(0.080), 0.0054 * k, n=12, cap0=True, tint=1.0)
            s.tube(m(0.080), m(0.124), 0.0033 * k, 0.0028 * k, n=8, tint=0.7)
            s.tube(m(0.118), m(0.136), 0.0050 * k, 0.0058 * k, n=12, cap0=True, captint=0.15, tint=0.95)
            for j in range(3):
                s.tube(m(0.043 + 0.0090 * j), m(0.0462 + 0.0090 * j), 0.0050 * k, n=8, cap0=True, tint=0.9)


def tanks(s):
    """Cargo tanks slung in straps under the belly."""
    for k in range(5):
        if s.light and k == 3:
            continue
        y = 0.222 - 0.104 * k
        c = under(0.235, y, 0.013)
        z = unit(c - V(0, y, 0.03))
        n = 14 if s.full else 6
        if k == 3 and s.full:  # one berth stands empty
            for yy in (-0.022, 0.022):
                s.box(c + V(0, yy, 0) - z * 0.013, (0.016, 0.005, 0.008), "METAL", taper=0.2, tint=0.7)
            continue
        with s.painted(COAT if k == 1 else RED if k == 4 else PLATE):
            revolve(s, c - V(0, 0.032, 0), (0, 1, 0), [(0.0, 0.0140), (0.064, 0.0140)], n=n, size=0.06, up=z, parts=2, busy=0.2)
        for sg in (1, -1):
            s.lathe(c + V(0, 0.032 * sg, 0), (0, sg, 0), [(0, 0.0140, "METAL"), (0.0050, 0.0120, "METAL"), (0.0085, 0.0070, "METAL"), (0.0095, 0.0, "METAL")], n=n, tint=0.85)
        for yy in (-0.021, 0.021):
            s.lathe(c + V(0, yy - 0.0024, 0), (0, 1, 0), [(0, 0.0138, "METAL"), (0.0002, 0.0156, "METAL"), (0.0046, 0.0156, "METAL"), (0.0048, 0.0138, "METAL")], n=n, tint=1.0)
            s.box(c + V(0, yy, 0) - z * 0.016, (0.010, 0.006, 0.010), "METAL", taper=0.1, tint=0.7)


def tusk(s):
    """Banded tusk beside the mouth, plated to its brass point."""
    path = V([(0.112, 0.285, -0.008), (0.152, 0.365, -0.012), (0.156, 0.438, -0.016), (0.128, 0.498, -0.021), (0.084, 0.528, -0.026)])
    radii = [0.043, 0.039, 0.0305, 0.0190, 0.0028]
    keys = np.arange(5)
    mid = lambda t: V([smooth_interp(np.array([t]), keys, path[:, i])[0] for i in range(3)])
    rad = lambda t: float(smooth_interp(np.array([t]), keys, radii)[0])

    def frame(t):
        d = unit(mid(min(t + 0.02, 4)) - mid(max(t - 0.02, 0)))
        x = unit(np.cross(d, (0, 0, 1)))
        return d, x, np.cross(x, d)

    def at(t, a, k=1.0):
        d, x, z = frame(t)
        return mid(t) + (x * math.cos(a) + z * 0.86 * math.sin(a)) * rad(t) * k

    cuts = (0.62, 1.42, 2.18, 2.82)
    for i, (t0, t1) in enumerate(zip(cuts, cuts[1:])):
        for h in (0, 1):
            skin = Skin(s, lambda a, b: at(t0 + (t1 - t0) * b, math.pi * (a + h)), (0.017, 0.022), mid((t0 + t1) / 2), res=(20, 14))
            with s.painted(COAT if i == 1 else PLATE):
                plated(s, skin, size=0.055, busy=0.4, tint=1.0 - 0.05 * i)
    n = 22 if s.full else 9
    ts = np.linspace(cuts[-1], 3.98, 9 if s.full else 4)
    ang = np.linspace(0, 2 * math.pi, n + 1)
    g = np.array([[at(t, a, 0.96) for a in ang] for t in ts])
    m = np.cross(g[0, 1] - g[0, 0], g[1, 0] - g[0, 0]).dot(g[0, 0] - mid(ts[0]))
    s.skin(g, lambda i, j: "METAL", tu=8, tv=4, closed=True, flip=m < 0, tint=1.1)
    for i, t in enumerate(cuts):  # heavy bands
        d, x, z = frame(t)
        r = rad(t)
        w = 0.0125 - 0.0018 * i
        s.lathe(mid(t) - d * w / 2, d, [(0, r * 0.93, "METAL"), (0.0002, r * 1.08, "METAL"), (w * 0.28, r * 1.10, "METAL"), (w * 0.30, r * 1.05, "METAL"), (w * 0.70, r * 1.05, "RIBS"), (w * 0.72, r * 1.09, "METAL"), (w, r * 1.05, "METAL"), (w + 0.0002, r * 0.90, "METAL")], n=n, tint=1.0)
    for t, k in ((1.02, 1.3), (1.80, 1.1)):
        d, x, z = frame(t)
        s.ballgun(mid(t) + z * rad(t) * 0.87, up=z, fwd=d, s=k)


# -- mouth ---------------------------------------------------------------------


def mouth(s):
    """Lit cargo mouth under a heavy brow, with a landing lip, teeth and warm lamps."""
    y = 0.4180
    hw, hh, zc = 0.071, 0.0235, 0.0040
    n = 14 if s.full else 8
    ring = [back(u, y, 1.0) for u in np.linspace(0, 1, n)] + [under(u, 0.405) + V(0, y - 0.405, 0) for u in np.linspace(1, 0, n)]
    ring = np.array(ring)

    def inner(p):
        d = V(p[0], p[2] - zc)
        k = min((hw + 0.0034) / max(abs(d[0]), 1e-6), (hh + 0.0034) / max(abs(d[1]), 1e-6))
        q = d * k
        lim = 0.0100  # clipped corners, like the frame
        over = (hw + 0.0034 - abs(q[0])) + (hh + 0.0034 - abs(q[1])) - lim
        if over < 0:
            q = q - np.sign(q) * lim * 0.30
        return V(q[0], y + 0.0010, q[1] + zc)

    loft(s, [ring, np.array([inner(p) for p in ring])], closed=True, look=lambda i, j: dict(size=0.09, busy=0.4, tint=0.7), along=(1, 0, 0))
    bay(s, (0, y + 0.0010, zc), (-1, 0, 0), 2 * hw, 2 * hh, 0.120, frame=0.0042, craft=3)
    # brow: the first segment carried forward as a visor
    reach = lambda u: 0.060 * max(math.sin(u * math.pi), 0.0) ** 0.7
    top = lambda u, v: back(u, 0.4190, 1.030) + V(0, reach(u) * v, -0.010 * v * v * math.sin(u * math.pi))
    a0, a1 = 0.07, 0.93
    f = Skin(s, lambda a, v: top(a0 + (a1 - a0) * a, v), (0.018, 0.02), (0, 0.44, 0), res=(48, 10))
    plated(s, f, [((k, 0), (k, 1)) for k in (0.16, 0.33, 0.5, 0.67, 0.84)], size=0.07, busy=0.5, tint=0.95)
    m = 26 if s.full else 10
    us = np.linspace(a0, a1, m + 1)
    drop = V(0, -0.0015, -0.0085)
    for u0, u1 in zip(us, us[1:]):
        p0, p1, q0, q1 = top(u0, 1), top(u1, 1), top(u0, 0) - V(0, 0, 0.0085), top(u1, 0) - V(0, 0, 0.0085)
        panel(s, out([p0, p1, p1 + drop, p0 + drop], (0, 1, 0.2)), tint=1.15, along=p1 - p0)
        panel(s, out([p0 + drop, p1 + drop, q1, q0], (0, 0, -1)), tint=0.4, along=(0, 1, 0))
    for u in np.linspace(0.24, 0.76, 7 if s.full else 5):  # lamps under the brow
        p = (top(u, 0.72) + top(u, 0)) / 2 + drop * 1.12
        lightbar(s, (p[0], p[1] + 0.008, p[2] - 0.0012), (1, 0, 0), (0, 1, 0), 0.0080, 0.0022, 0)
    # teeth of a raised portcullis
    for x in np.linspace(-0.057, 0.057, 9 if s.full else 5):
        s.horn([(x, y + 0.0035, zc + hh + 0.001), (x, y + 0.0060, zc + hh - 0.0075), (x, y + 0.0040, zc + hh - 0.0150)], [0.0046, 0.0034, 0.0006], n=7 if s.full else 4, pick=lambda i, j: "METAL", tu=7, tv=4, sub=2 if s.full else 1, cap=False)
    # landing lip
    o = [(0.094, 0.360), (0.099, 0.428), (0.082, 0.468), (0.050, 0.486), (-0.050, 0.486), (-0.082, 0.468), (-0.099, 0.428), (-0.094, 0.360)]
    z1, z0 = (-0.0245 - 0.06 * -0.418, 0, -0.06), (-0.0460 - 0.10 * -0.418 * -1, 0, 0.10)
    t, b = edge(s, o, z1, z0, lips=0.0050, inset=0.0080, open_edges=(7,), windows=0.45, buttress=0.03)
    face(s, t, [((-0.050, 0.36), (-0.050, 0.49)), ((0.050, 0.36), (0.050, 0.49))], size=0.06, busy=0.8, tint=0.85)
    face(s, b, size=0.07, tint=0.8)
    for x in (-0.050, -0.025, 0.0, 0.025, 0.050):  # guide lights up the landing lip
        lightbar(s, (x, 0.452, z1[0] + z1[2] * 0.452 + 0.0010), (0, 1, 0), (1, 0, 0), 0.030, 0.0016, 0)


# -- palace --------------------------------------------------------------------


def oval(cy, hw, hl, n, p=2.6):
    t = 2 * math.pi * (np.arange(n) + 0.5) / n
    c, q = np.cos(t), np.sin(t)
    r = (np.abs(c) ** p + np.abs(q) ** p) ** (-1 / p)
    return np.stack([hw * c * r, cy + hl * q * r], 1)


def arcade(s, c, r, h, n, level=1.0, colour=0):
    """Ring of lit openings between small pillars."""
    c = V(c)
    s.lathe(c, (0, 0, 1), [(0, r * 0.90, "METAL"), (h, r * 0.90, "METAL")], n=n, tint=0.35)
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        e0, e1 = V(math.cos(a0), math.sin(a0), 0), V(math.cos(a1), math.sin(a1), 0)
        g0, g1 = e0 * 0.88 + e1 * 0.12, e0 * 0.12 + e1 * 0.88
        q = np.array([c + g0 * r * 0.915 + V(0, 0, h * 0.90), c + g1 * r * 0.915 + V(0, 0, h * 0.90), c + g1 * r * 0.915 + V(0, 0, h * 0.12), c + g0 * r * 0.915 + V(0, 0, h * 0.12)])
        q = q if -newell(q).dot(e0 + e1) > 0 else q[[1, 0, 3, 2]]
        if s.rng.random() < 0.86:
            s.panes.append((q, colour, level))
        s.tube(c + e0 * r * 0.965, c + e0 * r * 0.965 + V(0, 0, h), r * 0.045, n=7, cap1=False, tint=1.0)


def dome(s, c, r, h, parts, n, coat=PLATE, onion=False, tint=1.0):
    """Dome in separate gores with raised ribs and a finial."""
    if onion:
        prof = [(0, 0.92), (0.16, 1.10), (0.36, 1.13), (0.58, 0.92), (0.76, 0.58), (0.90, 0.26), (1.0, 0.09)]
        prof = [(h * a, r * b) for a, b in prof]
    else:
        prof = [(h * math.sin(e), r * math.cos(e)) for e in np.linspace(0, 1.42, 7 if s.full else 5)]
    with s.painted(coat):
        revolve(s, c, (0, 0, 1), prof, n=n, size=0.4, parts=parts, up=(1, 0, 0), busy=0.0, bend=1, tint=tint)
    if s.full or parts > 5:
        for k in range(parts):
            a = 2 * math.pi * k / parts
            pts = [V(c) + V(math.cos(a) * (b + 0.0004), -math.sin(a) * (b + 0.0004), z) for z, b in prof]
            s.pipe(pts, max(r * 0.030, 0.0007), n=4, tint=1.1)
    t = V(c) + V(0, 0, prof[-1][0])
    k = r * 0.20
    s.lathe(t - V(0, 0, 0.001), (0, 0, 1), [(0, k * 1.5, "METAL"), (k * 0.6, k * 1.2, "METAL"), (k * 0.9, k * 0.5, "METAL"), (k * 1.4, k * 0.9, "METAL"), (k * 2.0, k * 0.9, "METAL"), (k * 2.6, k * 0.3, "METAL")], n=12 if s.full else 6, tint=1.1)
    return t + V(0, 0, k * 2.4)


def minaret(s, x, y, z, r, h, seed=0, cool=False):
    """Slim tower with a balcony, a lit lantern room and a green onion dome."""
    c, up = V(x, y, z), V(0, 0, 1)
    n = 16 if s.full else 8
    s.lathe(c, up, [(0, r * 1.45, "METAL"), (0.0035, r * 1.35, "METAL"), (0.0050, r * 1.10, "METAL")], n=n, tint=0.9)
    revolve(s, c, up, [(0.0040, r * 1.02), (h * 0.55, r * 0.90)], n=n, size=0.030, parts=3, up=(1, 0, 0), busy=0.5, tint=0.95)
    for f in (0.22, 0.40):  # slit windows
        for k in range(3 if s.full else 0):
            a = 0.7 + 2.1 * k + f * 9
            e = V(math.cos(a), math.sin(a), 0)
            lightbar(s, c + e * (r * 0.985) + up * h * f, up, np.cross(up, e), h * 0.10, r * 0.13, 0)
    b = c + up * h * 0.55
    s.lathe(b - up * 0.0030, up, [(0, r * 0.90, "METAL"), (0.0040, r * 1.38, "METAL"), (0.0056, r * 1.40, "RIBS"), (0.0066, r * 1.34, "METAL"), (0.0066, r * 0.80, "METAL")], n=n, tint=1.0)
    if s.full:
        for k in range(12):
            a = 2 * math.pi * k / 12
            e = V(math.cos(a), math.sin(a), 0) * r * 1.30
            s.tube(b + e + up * 0.0030, b + e + up * 0.0068, 0.0005, n=4, tint=1.0)
        s.lathe(b + up * 0.0066, up, [(0, r * 1.32, "METAL"), (0.0009, r * 1.33, "METAL"), (0.0010, r * 1.26, "METAL")], n=n, tint=1.0)
    arcade(s, b + up * 0.0034, r * 0.98, h * 0.20, 10 if s.full else 6, colour=1 if cool else 0)
    t = b + up * (0.0034 + h * 0.20)
    s.lathe(t, up, [(-0.0006, r * 0.9, "METAL"), (0.0000, r * 1.26, "METAL"), (0.0022, r * 1.22, "METAL"), (0.0030, r * 0.96, "METAL")], n=n, tint=1.0)
    tip = dome(s, t + up * 0.0026, r, r * 1.75, 6 if s.full else 3, n, COAT, onion=True)
    s.mast(tip - up * 0.001, h * 0.36, r=0.0010)


def palace(s):
    """Two raised terraces that carry every dome, so the towers stand on something."""
    n = 22 if s.full else 12
    t, _ = edge(s, oval(-0.030, 0.094, 0.232, n), 0.1500, 0.1120, lips=0.0062, inset=0.0110, windows=0.85, busy=0.55, buttress=0.022)
    with s.painted(BRONZE):
        face(s, t, size=0.06, busy=0.3, tint=1.0)
    t, _ = edge(s, oval(-0.158, 0.064, 0.090, n - 4), 0.1710, 0.1500, lips=0.0045, inset=0.0085, windows=0.95, busy=0.5, buttress=0.018)
    face(s, t, size=0.05, busy=0.3, tint=0.86)
    # throne dome on its rotunda
    c, up = V(0, 0.030, 0.1500), V(0, 0, 1)
    m = 36 if s.full else 18
    s.lathe(c, up, [(0, 0.0640, "METAL"), (0.0040, 0.0630, "RIBS"), (0.0050, 0.0585, "METAL"), (0.0085, 0.0575, "METAL"), (0.0090, 0.0400, "METAL")], n=m, tint=0.9)
    arcade(s, c + up * 0.0086, 0.0520, 0.0150, 26 if s.full else 13)
    revolve(s, c, up, [(0.0236, 0.0500), (0.0238, 0.0575), (0.0290, 0.0580), (0.0318, 0.0525)], n=m, size=0.05, up=(1, 0, 0), busy=0.0, bend=1, tint=0.95)
    tip = dome(s, c + up * 0.0312, 0.0510, 0.0360, 10 if s.full else 5, m, tint=1.12)
    s.mast(tip, 0.036, r=0.0013)
    # odd-sized minarets round the rear terrace, and one alone forward
    z = 0.1710
    minaret(s, 0.004, -0.150, z, 0.0195, 0.078, cool=False)
    minaret(s, 0.040, -0.192, z, 0.0122, 0.052)
    minaret(s, -0.041, -0.118, z, 0.0108, 0.044)
    minaret(s, -0.030, -0.205, z, 0.0092, 0.034)
    awning(s)
    # smoke stacks and stores aft
    for x in (-0.012, 0.004):
        s.tube((x, -0.226, z - 0.001), (x, -0.242, z + 0.017), 0.0056, n=12, tiles="RIBS", capuv="GRILLE")
    s.dish((-0.066, 0.052, 0.1505), 0.0125, aim=(-0.4, 0.5, 0.6))
    if s.full:
        for x, y, a, b, h in ((0.076, -0.040, 0.012, 0.020, 0.007), (0.078, -0.066, 0.009, 0.012, 0.005), (-0.077, -0.055, 0.010, 0.026, 0.006), (-0.074, -0.020, 0.012, 0.012, 0.009), (0.074, 0.030, 0.012, 0.016, 0.006)):
            s.box((x, y, 0.1500), (a, b, h), SECOND, taper=0.08)


def awning(s):
    """Rust red canopy of sagging ribbed panels over the forward terrace."""
    ys = np.linspace(0.094, 0.196, 5)
    crest = curve((0.094, 0.1840), (0.140, 0.1800), (0.196, 0.1700))
    wide = curve((0.094, 0.060), (0.140, 0.062), (0.196, 0.050))
    P = lambda a, y, z=0.0: V(math.sin(a) * wide(y), y, crest(y) - 0.0185 * (1 - math.cos(a * 1.25)) + z)
    n = 12 if s.full else 5
    for y0, y1 in zip(ys, ys[1:]):
        sub = 4 if s.full else 1
        A = np.linspace(-1.25, 1.25, n + 1)

        def at(a, v, dz=0.0):
            y = y0 + (y1 - y0) * v
            return P(a, y, dz - 0.0050 * 4 * v * (1 - v))

        g = np.array([[at(a, v) for a in A] for v in np.linspace(0, 1, sub + 1)])
        up = np.cross(g[0, 1] - g[0, 0], g[1, 0] - g[0, 0])[2]
        s.skin(g, lambda i, j: RED, tu=n, tv=sub, flip=up < 0, tint=1.0)
        s.skin(g - V(0, 0, 0.0008), lambda i, j: RED, tu=n, tv=sub, flip=up > 0, tint=0.45)
    for y in ys if s.full else ys[::2]:
        s.pipe([P(a, y, 0.0006) for a in np.linspace(-1.25, 1.25, 11 if s.full else 5)], 0.0013, n=5, tint=1.0)
        for sg in (-1, 1):
            p = P(1.25 * sg, y)
            s.tube((p[0], y, 0.1495), p, 0.0013, n=7, tint=0.95)
    lightbar(s, (0, 0.145, 0.1512), (0, 1, 0), (1, 0, 0), 0.070, 0.0030, 0)
    for x in (-0.030, 0.030):
        lightbar(s, (x, 0.145, 0.1512), (0, 1, 0), (1, 0, 0), 0.060, 0.0018, 0)


def bridge(s):
    """Stepped brow with cool glass under a visor: the one place that is not amber."""
    old, s.cool = s.cool, 1.0
    slope = (0.1560 + 0.262 * 0.235, 0, -0.262)
    o = [(0.052, 0.222), (0.047, 0.300), (0.026, 0.326), (-0.026, 0.326), (-0.047, 0.300), (-0.052, 0.222)]
    t, _ = edge(s, o, slope, 0.0900, lips=0.0052, inset=0.0095, open_edges=(5,), windows=0.0, buttress=0.022)
    face(s, t, size=0.06, busy=0.4, tint=0.95)
    # glass set back under the visor
    hz = lambda y: slope[0] + slope[2] * y
    for a, b in zip(o, o[1:]):
        a, b = V(*a, 0), V(*b, 0)
        d = unit(b - a)
        side = unit(np.cross(d, (0, 0, 1)))
        L = np.linalg.norm(b - a)
        k = max(2, int(L / 0.0088))
        for i in range(k):
            t0, t1 = (i + 0.10) / k, (i + 0.90) / k
            p0, p1 = a + (b - a) * t0 - side * 0.0062, a + (b - a) * t1 - side * 0.0062
            q = np.array([p0 + V(0, 0, hz(p0[1]) - 0.0062), p1 + V(0, 0, hz(p1[1]) - 0.0062), p1 + V(0, 0, hz(p1[1]) - 0.0125), p0 + V(0, 0, hz(p0[1]) - 0.0125)])
            q = q if -newell(q).dot(side) > 0 else q[[1, 0, 3, 2]]
            s.panes.append((q, 1, 0.95 if s.rng.random() < 0.85 else 0.15))
    s.cool = old
    up = [(0.034, 0.214), (0.030, 0.262), (0.014, 0.278), (-0.014, 0.278), (-0.030, 0.262), (-0.034, 0.214)]
    top = (slope[0] + 0.0120, 0, slope[2])
    t, _ = edge(s, up, top, slope, lips=0.0034, inset=0.0060, open_edges=(5,), windows=0.9, buttress=0.02)
    face(s, t, size=0.04, busy=0.4)
    s.mast((0.022, 0.236, top[0] + top[2] * 0.236), 0.030)
    s.mast((-0.024, 0.230, top[0] + top[2] * 0.230), 0.019)


# -- drives --------------------------------------------------------------------


def stern(s):
    """One great furnace in a finned bronze drum, and four small drives in paired sockets."""
    n = 10 if s.full else 6
    ring = lambda y, k: np.array([V(0, y, 0) + (back(u, -0.462) - V(0, -0.462, 0)) * k for u in np.linspace(0, 1, n)] + [V(0, y, 0) + (under(u, -0.462) - V(0, -0.462, 0)) * k for u in np.linspace(1, 0, n)])
    rings = [ring(-0.462, 1.0), ring(-0.476, 0.90), ring(-0.482, 0.62)]
    loft(s, rings, closed=True, look=lambda i, j: dict(size=0.07, busy=1.0, tint=0.75), along=(0, 1, 0))
    r = ring(-0.480, 0.66)
    s.add(out(r, (0, -1, 0)), s.patch_uv("G1", 0.12, 0.08, np.clip(np.stack([r[:, 0] / 0.12 + 0.5, r[:, 2] / 0.08 + 0.5], 1), 0, 1)), tint=0.6)
    a, d = V(0, -0.455, 0.002), V(0, -1, 0)
    m = 32 if s.full else 14
    with s.painted(BRONZE):
        revolve(s, a, d, [(0.0, 0.0480), (0.052, 0.0440)], n=m, size=0.05, busy=0.6, tint=1.0)
    s.lathe(a + d * 0.050, d, [(0, 0.0440, "METAL"), (0.0004, 0.0485, "METAL"), (0.0070, 0.0490, "RIBS"), (0.0090, 0.0455, "METAL"), (0.0200, 0.0425, "METAL"), (0.0204, 0.0455, "METAL"), (0.0260, 0.0450, "RIBS"), (0.0275, 0.0400, "METAL")], n=m, tint=0.95)
    for k in range(10 if s.full else 0):  # cooling fins along the drum
        t = 2 * math.pi * (k + 0.5) / 10
        e = V(math.cos(t), 0, math.sin(t))
        with s.at(a + d * 0.030 + e * 0.0455, x=np.cross(d, e), y=d, z=e):
            s.box((0, 0, -0.001), (0.0036, 0.036, 0.0078), "METAL", taper=0.25, tint=0.9)
    s.engine((0, -0.545, 0.002), 0.0345, 0.056, n=26 if s.full else 18, power=1.15)
    with s.mirrored():
        c, hw, hl = V(0.0690, 0, 0.0), 0.0215, 0.0215
        k = 5 if s.full else 2

        def pod(y, g):
            arc = [(math.cos(t) * (hw + g), hl * 0.94 + math.sin(t) * (hw + g)) for t in np.linspace(0, math.pi, k + 1)]
            return np.array([(c[0] + x, y, c[2] + z) for x, z in arc + [(-x, -z) for x, z in arc]])

        rings = [pod(-0.420, -0.004), pod(-0.470, 0.0), pod(-0.512, 0.0)]
        loft(s, rings, closed=True, size=0.09, busy=0.3, tint=0.9, along=(0, 1, 0))
        A, F, G, D, E = pod(-0.512, 0.0), pod(-0.512, 0.0036), pod(-0.526, 0.0036), pod(-0.526, -0.0022), pod(-0.505, -0.0026)
        for i in range(len(A)):
            j = (i + 1) % len(A)
            o = V(A[i][0] + A[j][0] - 2 * c[0], 0, A[i][2] + A[j][2] - 2 * c[2])
            o = V(o[0], 0, o[2] if abs(o[0]) < 0.03 else 0)
            for q, want, tint in (([A[i], A[j], F[j], F[i]], (0, 1, 0), 0.7), ([F[i], F[j], G[j], G[i]], o, 1.05), ([G[i], G[j], D[j], D[i]], (0, -1, 0), 1.1), ([D[i], D[j], E[j], E[i]], -V(o), 0.5)):
                panel(s, out(q, want), tint=tint, along=V(q[1]) - V(q[0]))
        s.add(out(E, (0, -1, 0)), s.patch_uv("G1", 0.05, 0.09, np.clip(np.stack([(E[:, 0] - c[0]) / 0.06 + 0.5, E[:, 2] / 0.1 + 0.5], 1), 0, 1)), tint=0.4)
        for sg in (1, -1):
            s.engine((c[0], -0.531, c[2] + sg * hl * 0.94), 0.0162, 0.030, n=20 if s.full else 12, hole=0.36, plume=0.8, power=0.8)
        for z in (0.030, -0.028):  # fuel lines from pod to furnace
            s.horn([(0.052, -0.470, z), (0.044, -0.496, z * 1.12), (0.026, -0.505, z * 1.30)], [0.0036, 0.0036, 0.0036], n=8 if s.full else 5, pick=lambda i, j: "METAL", tu=8, tv=6, sub=4 if s.full else 1, cap=False)
