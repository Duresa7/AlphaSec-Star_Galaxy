"""Republic Frigate (Hammerhead-class), following the KOTOR and KOTOR II hull.

Form from shapes/hammerhead.py: an upright folded blade on a round hub, then a chain of
hard-edged barrels that grow wider and flatter towards the stern, red-topped fairings
standing clear of the back, and two flat open-mouthed pods carried on swept arms.
"""

import math

import numpy as np

from kit import COAT, MECH, PLATE, SECOND, Ship, V, newell, poly_area, unit
from plating import Face, Patch, dress, drum, edge, face, inside, ledge, loft, panel, plated, rails, shrink, slab, trench, wheel

CREAM = "A1"
HUB = V(0, 0.342, 0)
# plan of the blade as (x, y): the fold, the widest corner and the trailing corner
MID = ((0.0, 0.480), (0.086, 0.430), (0.050, 0.322))
TOP, TOP_Z = ((0.034, 0.412), (0.022, 0.386)), 0.250
LOW, LOW_Z = ((0.036, 0.414), (0.024, 0.378)), -0.240
# the glazed slot across the blade: distance out from the fold, then the height of its middle
SLOT = ((0.0, -0.0040), (0.30, -0.0040), (0.58, 0.0070), (1.0, 0.0070))
SLOT_H = 0.0062
PALE = (0.87, 0.965)  # where the red stops above the lower tip, and the cream foot below it
# barrels from the neck aft: front, back, half width there, top and bottom
BARRELS = ((0.312, 0.256, 0.047, 0.045, 0.045, -0.040), (0.264, 0.126, 0.061, 0.056, 0.0620, -0.043), (0.138, -0.016, 0.0675, 0.0615, 0.0650, -0.045),
           (-0.002, -0.176, 0.0725, 0.0670, 0.0645, -0.045), (-0.162, -0.412, 0.0780, 0.0770, 0.0600, -0.040))
SAG = 0.0060  # how far each barrel falls away before the next one starts
# fairings along the back: front, back, half width, crest at front and back, underside
FAIRINGS = ((0.264, 0.036, 0.040, 0.0995, 0.0920, 0.0690), (0.058, -0.098, 0.038, 0.0960, 0.0870, 0.0700), (-0.066, -0.424, 0.048, 0.1035, 0.0840, 0.0670))


def build():
    s = Ship("republic_frigate", "hammerhead", seed=43, engine=(1.0, 0.95, 0.68))
    if s.light:
        s.plate_scale = 1.9
    with s.mirrored():
        blade(s)
        hub(s)
        rail(s)
        pod(s)
        inner_drive(s)
    guns(s)
    body(s)
    fairings(s)
    belly(s)
    transom(s)
    return s


# -- blade ---------------------------------------------------------------------


def corner(edge2d, z):
    return V(edge2d[0], edge2d[1], z)


def blade(s):
    for (e1, a1), z1, sg in ((TOP, TOP_Z, 1), (LOW, LOW_Z, -1)):
        r0, e0, a0 = (corner(p, 0.0) for p in MID)
        e1, a1 = corner(e1, z1), corner(a1, z1)
        # the fold leans so that each front side is truly flat
        n = np.cross(e0 - r0, e1 - r0)
        r1 = V(0, r0[1] - n[2] * z1 / n[1], z1)

        def front(t, f):
            return (r0 * (1 - t) + e0 * t) * (1 - f) + (r1 * (1 - t) + e1 * t) * f

        sill = [front(t, abs(h + sg * SLOT_H) / abs(z1) * (1 if (h + sg * SLOT_H) * sg > 0 else -1)) for t, h in SLOT]
        q = [*sill, e1, r1]
        q = q if newell(np.array(q))[1] > 0 else q[::-1]
        with s.painted():  # red front, three great plates with a narrow recess beside the fold
            f = Face(s, q, along=(0, 0, 1))
            marks = (0.36, 0.68) if sg > 0 else (0.42, PALE[0])
            f.cut(*[(front(-0.1, m), front(1.1, m + 0.015)) for m in marks])
            f.cut((front(0.36, 0.0), front(0.36, marks[0] + 0.004)), (front(0.40, marks[1] + 0.006), front(0.40, 1.02)))
            if sg < 0:
                f.cut((front(-0.1, PALE[1]), front(1.1, PALE[1])))
            f.divide(0.17, (0,))
            f.base()
            for c in f.pieces:
                m = f.lift(c.mean(0))[0][2] / z1
                with s.painted(COAT if sg > 0 or m < PALE[0] else PLATE if m < PALE[1] else CREAM):
                    red_plate(s, f, c)
        # cream panels, taken from another ship's stores
        if not s.light:
            with s.painted(CREAM):
                for t, m, w, h in (((0.70, 0.55, 0.0045, 0.010), (0.66, 0.60, 0.0035, 0.007)) if sg > 0 else ((0.72, 0.30, 0.0050, 0.008),)):
                    c = f.flat(front(t, m))[0]
                    slab(s, f, c + np.array([(-w, -h), (w, -h), (w, h), (-w, h)]), 0.0022, low=0.0, gap=0)
        # grey side between the widest corner and the trailing edge
        side = np.array([e0 + V(0, 0, sg * 0.013), a0, a1, e1])
        side = side if newell(side)[0] > 0 else side[::-1]
        g = Patch(s, side, along=(0, 0, 1))
        at = lambda t, z: (e0 * (1 - t) + a0 * t) * (1 - z / z1) + (e1 * (1 - t) + a1 * t) * (z / z1)
        # the red runs on round the corner, meets the hub and ends on this line: (share of the side, height)
        line = ((0.60, 0.012), (0.60, 0.063), (0.56, 0.250)) if sg > 0 else ((0.50, -0.012), (0.50, -0.050), (0.36, -0.066), (0.75, PALE[0] * LOW_Z), (0.75, LOW_Z))
        for z in ((0.063,) if sg > 0 else (-0.050, -0.066, PALE[0] * LOW_Z, PALE[1] * LOW_Z)):
            g.cut((at(0.0, z), at(1.0, z)))
        for (t0, h0), (t1, h1) in zip(line, line[1:]):
            g.cut((at(t0, h0), at(t1, h1)))
        for m in (0.56, 0.80) if sg > 0 else (0.52,):
            g.cut((e0 + (e1 - e0) * m, a0 + (a1 - a0) * m))
        g.divide(0.10)
        g.base()
        for c in g.pieces:
            p = g.lift(c.mean(0))[0]
            e, a, m = e0[1] + (e1 - e0)[1] * p[2] / z1, a0[1] + (a1 - a0)[1] * p[2] / z1, p[2] / z1
            hs, ts = zip(*sorted((abs(h), t) for t, h in line))
            red = (e - p[1]) / (e - a) < np.interp(abs(p[2]), hs, ts) and (sg > 0 or m < PALE[0])
            with s.painted(COAT if red else CREAM if sg < 0 and m > PALE[1] else s.coat):
                red_plate(s, g, c) if red else dress(s, g, c, 0.0, 1.0, 1.4)
        # and one red band laid round the front of the hub, broken only by the slot
        span = 0.175, 1.16 if sg > 0 else 0.82
        with s.painted():
            ts = np.linspace(*span, 13 if s.full else 5) * sg
            q = g.flat([HUB + V(0.07, math.cos(t) * r, math.sin(t) * r) for r, order in ((0.0855, 1), (0.0665, -1)) for t in ts[::order]])
            slab(s, g, q if poly_area(q) > 0 else q[::-1], 0.0030, low=-0.001)
        if not s.light:
            with s.painted(CREAM):
                for t, m, w, h in ((0.74, 0.47, 0.0042, 0.013), (0.76, 0.36, 0.0060, 0.0050), (0.80, 0.70, 0.0035, 0.012), (0.70, 0.86, 0.0040, 0.007)):
                    if sg < 0 and m > 0.8:
                        continue
                    p = (e0 * (1 - t) + a0 * t) * (1 - m) + (e1 * (1 - t) + a1 * t) * m
                    slab(s, g, g.flat(p)[0] + np.array([(-w, -h), (w, -h), (w, h), (-w, h)]), 0.0021, low=0.0, gap=0)
        # trailing side: a sunken channel of machinery between two lips
        trailing(s, a0, a1, sg)
        # end caps
        cap = np.array([V(0, r1[1], z1), e1, a1, V(0, a1[1], z1)])
        face(s, cap if newell(cap)[2] * sg > 0 else cap[::-1], size=0.05, busy=0.5)
    slot(s)
    # small brass lamps down the outer corner
    for z in (0.200, 0.110, -0.095, -0.190):
        (p, _), h = (TOP, TOP_Z) if z > 0 else (LOW, LOW_Z)
        k = z / h
        s.lamp((MID[1][0] * (1 - k) + p[0] * k + 0.0008, MID[1][1] * (1 - k) + p[1] * k, z), up=(1, 0.2, 0), kind="marker", size=0.0010)


def red_plate(s, f, c):
    """Large calm plate. Tall ones carry the sunken strip seen beside the fold."""
    lo, hi = c.min(0), c.max(0)
    w, h = hi - lo
    i = slab(s, f, c, tint=1 + s.rng.normal(0, 0.025), gap=0.0006, bevel=0.0010)
    if s.light:
        return
    if h > 0.05 and w > 0.012:
        m = (lo + hi) / 2
        k = np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)]) * V(min(w * 0.17, 0.0050), h * 0.29) + m
        frame_strip(s, f, k)
    for _ in range(int(w * h / 1.6e-4)):  # a scatter of thin cover strips
        p = lo + (hi - lo) * s.rng.random(2)
        l, t = s.rng.uniform(0.003, 0.011), s.rng.uniform(0.0008, 0.0016)
        q = p + np.array([(-t, -l), (t, -l), (t, l), (-t, l)]) / 2
        if all(inside(i, x) for x in p + (q - p) * 1.7):
            ledge(s, f, q, 0.0, s.rng.uniform(0.0005, 0.0011), s.rng.uniform(0.85, 1.05))


def frame_strip(s, f, c, z=0.0, deep=0.0):
    """Raised border round a darker inlaid panel."""
    rails(s, f, c, d=0.0, w=0.0013, h=0.0011, z=z)
    slab(s, f, shrink(c, 0.0019), z + 0.0004, low=z - 0.0002, tint=0.72, gap=0, soft=False)


def trailing(s, a0, a1, sg):
    """Back of the blade, seen past the hull: stepped spine box, sunken ladder of slots."""
    w0, w1 = a0[0], a1[0]
    q = lambda m, t: V((w0 * (1 - m) + w1 * m) * t, a0[1] * (1 - m) + a1[1] * m, a1[2] * m)
    # outer lip
    lip = np.array([q(0.0, 1.0), q(0.0, 0.66), q(1.0, 0.66), q(1.0, 1.0)])
    face(s, lip if newell(lip)[1] < 0 else lip[::-1], size=0.09, along=(0, 0, 1), busy=0.6)
    back = V(0, 0.0065, 0)
    inner = [q(1.0, 0.66), q(1.0, 0.0), q(0.0, 0.0), q(0.0, 0.66)]
    wallq = np.array([p + back for p in inner])
    wallq = wallq if newell(wallq)[1] < 0 else wallq[::-1]
    face(s, wallq, cuts=[(q(m, 0) + back, q(m, 0.66) + back) for m in np.linspace(0.36, 0.94, 7)], size=0.10, along=(0, 0, 1), busy=0.8, tint=0.86)
    cheek = np.array([q(0.0, 0.66), q(1.0, 0.66), q(1.0, 0.66) + back, q(0.0, 0.66) + back])
    panel(s, cheek if newell(cheek)[0] < 0 else cheek[::-1], tint=0.6, along=(0, 0, 1))
    # stepped box standing on the hub
    for m0, m1, t, y in ((0.20, 0.46, 0.60, 0.016), (0.46, 0.60, 0.50, 0.009)):
        b = [q(m0, t), q(m0, 0.0), q(m1, 0.0), q(m1, t * 0.97)]
        o = [p - V(0, y, 0) * (1.0 if k < 2 else 0.72) for k, p in enumerate(b)]
        for w, want in ((o, (0, -1, 0)), ([b[0], b[3], o[3], o[0]], (1, 0, 0)), ([b[2], b[3], o[3], o[2]], (0, 0, sg)), ([b[0], b[1], o[1], o[0]], (0, 0, -sg))):
            w = np.array(w)
            face(s, w if newell(w).dot(V(want)) > 0 else w[::-1], size=0.06, along=(0, 0, 1), busy=0.8)
    if not s.light:
        for m in (0.70, 0.78, 0.86):  # ladder of framed slots
            p = q(m, 0.0) + V(0.0, 0.0055, 0)
            with s.at(p, x=(1, 0, 0), z=(0, -1, 0)):
                s.box((0, 0, 0), (w1 * 0.9, 0.0060, 0.0022), SECOND, taper=0.1)
                s.box((0, 0, 0.0018), (w1 * 0.66, 0.0026, 0.0006), "GRILLE", taper=0.0, tint=0.35)


def slot(s):
    """The command deck: one strip of blue glass, level at the fold and stepping up to the cheeks."""
    r, e = corner(MID[0], 0), corner(MID[1], 0)
    d = unit(e - r)
    n = V(-d[1], d[0], 0) if d[0] < 0 else V(d[1], -d[0], 0) * -1
    n = n if n[1] > 0 else -n
    pts = [r + (e - r) * t + V(0, 0, h) for t, h in SLOT]
    back = -n * 0.0068
    up = V(0, 0, SLOT_H)
    for a, b in zip(pts, pts[1:]):
        # floor, ceiling and rear wall of the slot
        for q, want, tint in (([a + up + back, b + up + back, b - up + back, a - up + back], n, 0.5), ([a - up, b - up, b - up + back, a - up + back], up, 0.7), ([a + up, b + up, b + up + back, a + up + back], -up, 0.4)):
            q = np.array(q)
            q = q if newell(q).dot(want) > 0 else q[::-1]
            s.add(q, s.patch_uv("S0", 0.03, 0.008, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=tint)
        L = np.linalg.norm(b - a)
        for v0, v1, wide in ((0.10, 0.62, (0.0042, 0.0085)), (0.72, 0.90, (0.0022, 0.0110))):
            x = 0.0010
            while x < L - 0.002:
                w = min(s.rng.uniform(*wide) * (1.6 if s.light else 1), L - x - 0.0008)
                if w < 0.0012:
                    break
                z0, z1 = SLOT_H * (1 - 2 * v0), SLOT_H * (1 - 2 * v1)
                o = back * 0.86
                p = [a + (b - a) * (g / L) + V(0, 0, z) + o for g, z in ((x, z0), (x + w, z0), (x + w, z1), (x, z1))]
                p = np.array(p)
                p = p if -newell(p).dot(n) > 0 else p[[1, 0, 3, 2]]
                s.panes.append((p, 1, 1.0 if s.rng.random() < 0.16 else float(s.rng.uniform(0.62, 0.95))))
                x += w + 0.0007
        if not s.light:  # mullions standing in front of the glass
            for g in np.arange(0.5, max(1, int(L / 0.013)) + 0.4) / max(1, int(L / 0.013)):
                if g > 1:
                    continue
                p = a + (b - a) * g + back * 0.45
                with s.at(p, x=d, y=n):
                    s.box((0, 0, -SLOT_H), (0.0011, 0.0036, SLOT_H * 2), "METAL", taper=0.0, tint=0.55)
    # the slot runs on round the corner as a dark band, as far as the hub
    c = corner(MID[2], 0)
    side = unit(np.cross(c - e, (0, 0, 1)))
    side = side if side[0] > 0 else -side
    p0, p1, h = e - side * 0.0030, c - side * 0.0030, V(0, 0, 0.0132)
    q = np.array([p0 - h, p1 - h, p1 + h, p0 + h])
    s.add(q if newell(q).dot(side) > 0 else q[::-1], s.patch_uv("G1", 0.10, 0.02, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.55)
    for m, w in ((0.06, 0.10), (0.18, 0.13)):
        x0, x1 = e + (c - e) * m, e + (c - e) * (m + w)
        q = np.array([x0 + V(0, 0, 0.0115), x1 + V(0, 0, 0.0115), x1 + V(0, 0, 0.0040), x0 + V(0, 0, 0.0040)]) - side * 0.0026
        s.panes.append((q if -newell(q).dot(side) > 0 else q[[1, 0, 3, 2]], 1, 0.9))
    # cheek end of the slot
    q = np.array([pts[-1] + up, pts[-1] - up, pts[-1] - up + back * 1.6, pts[-1] + up + back * 1.6])
    panel(s, q if newell(q)[0] < 0 else q[::-1], tint=0.5, along=(0, 0, 1))


# -- hub, cheeks and guns ------------------------------------------------------


def hub(s):
    drum(s, HUB + V(0, 0, 0), HUB + V(0.0775, 0, 0), 0.068, n=30)
    # stepped cheek: outer ring of wedges, a raised inner ring, then the gun drum
    s.annulus(HUB + V(0.0755, 0, 0), (1, 0, 0), 0.020, 0.068, 28, "RIBS", tint=0.3)
    wheel(s, HUB + V(0.0790, 0, 0), (1, 0, 0), 0.0445, 0.0678, 12)
    s.lathe(HUB + V(0.0750, 0, 0), (1, 0, 0), [(0, 0.0435, "METAL"), (0.0100, 0.0420, "METAL")], n=30, tint=0.8)
    wheel(s, HUB + V(0.0853, 0, 0), (1, 0, 0), 0.0270, 0.0420, 8, first=0.2, tint=0.94)
    s.lathe(HUB + V(0.0800, 0, 0), (1, 0, 0), [(0, 0.0265, "RIBS"), (0.0070, 0.0265, "METAL"), (0.0085, 0.0240, "METAL")], n=26, tint=0.75)
    wheel(s, HUB + V(0.0895, 0, 0), (1, 0, 0), 0.0120, 0.0240, 6, first=0.5)
    s.lathe(HUB + V(0.0825, 0, 0), (1, 0, 0), [(0, 0.0118, "METAL"), (0.0120, 0.0112, "METAL"), (0.0135, 0.0085, "METAL"), (0.0135, 0.0, "METAL")], n=18, tint=0.9)
    # twin guns through the cheek, with heavy square shrouds towards the muzzle
    for z in (-0.0082, 0.0082):
        y = HUB[1]
        x = 0.0960
        s.box((x - 0.002, y - 0.006, z - 0.0055), (0.012, 0.034, 0.011), "METAL", taper=0.12, tint=0.9)
        s.tube((x, y, z), (x, y + 0.048, z), 0.0026, n=10, cap0=True, tint=0.75)
        s.tube((x, y + 0.004, z), (x, y + 0.030, z), 0.0040, 0.0034, n=10, tint=0.9)
        with s.at((x, y + 0.048, z), x=(1, 0, 0), z=(0, 1, 0)):
            s.box((0, 0, 0), (0.0082, 0.0082, 0.0270), "METAL", taper=0.10, tint=0.8, base=True)
            s.box((0, 0, 0.0268), (0.0040, 0.0040, 0.0010), "METAL", taper=0.0, tint=0.1)
        if not s.light:
            for k in range(3):
                s.box((x, y + 0.053 + 0.007 * k, z + (0.0040 if z > 0 else -0.0052)), (0.0050, 0.0042, 0.0012), "GRILLE", tint=0.5)
    s.box((0.0935, HUB[1] - 0.014, -0.0125), (0.010, 0.018, 0.025), SECOND, taper=0.1)


def guns(s):
    # lower battery: two stacked pairs of long sleeved guns, clearly the stronger one
    s.box((0, 0.394, -0.262), (0.034, 0.046, 0.022), SECOND, taper=0.08, base=True)
    with s.at((0, 0.394, -0.262), x=(1, 0, 0), z=(0, 0, -1)):
        s.box((0, 0, 0), (0.044, 0.030, 0.0080), "METAL", taper=0.15, tint=0.8)
        s.box((0, -0.002, 0.0080), (0.012, 0.024, 0.0200), "METAL", taper=0.15, tint=0.7)
    for x, z, y in ((0.0130, -0.2675, 0.466), (0.0215, -0.2835, 0.458)):
        for sx in (-1, 1):
            s.box((sx * x * 0.6, 0.388, z - 0.0030), (x * 1.1, 0.016, 0.006), "METAL", taper=0.05, tint=0.7, base=True)
            s.tube((sx * x, 0.346, z), (sx * x, 0.404, z), 0.0056, 0.0052, n=12, cap0=True, tint=0.95)
            s.tube((sx * x, 0.350, z), (sx * x, 0.356, z), 0.0064, n=12, cap0=True, tint=0.7)
            s.tube((sx * x, 0.404, z), (sx * x, 0.424, z), 0.0040, n=10, tint=0.8)
            s.tube((sx * x, 0.424, z), (sx * x, y - 0.012, z), 0.0026, n=8, tint=0.7)
            s.tube((sx * x, y - 0.014, z), (sx * x, y, z), 0.0036, n=8, cap0=True, captint=0.2, tint=0.75)
    # slim single gun on top
    s.tube((0, 0.396, 0.249), (0, 0.396, 0.256), 0.012, 0.010, n=14, tint=0.8)
    s.box((0, 0.394, 0.255), (0.013, 0.022, 0.0085), SECOND, taper=0.18)
    s.tube((0, 0.402, 0.2600), (0, 0.430, 0.2620), 0.0032, n=8, tint=0.85)
    s.tube((0, 0.430, 0.2620), (0, 0.468, 0.2650), 0.0019, n=8, tint=0.7)
    s.mast((0.005, 0.386, 0.2620), 0.022)


# -- body ----------------------------------------------------------------------


SIDES = ((0.50, 0.0), (0.76, 0.045), (0.93, 0.155), (1.0, 0.325), (1.0, 0.68), (0.90, 0.850), (0.72, 0.955), (0.42, 1.0))


def ring(y, w, top, low, flat=0.60):
    """Cross section of a barrel: a drum of flat plates with upright sides and a flat keel."""
    h, k = top - low, (flat - 0.60) * 0.8
    half = [(w * (x + k * (1 - v) if v < 0.1 else x), top - h * v) for x, v in SIDES]
    return np.array([(x, y, z) for x, z in half] + [(-x, y, z) for x, z in half[::-1]])


def body(s):
    # dark core that shows in the gaps between barrels
    core = [ring(y, w - 0.010, top - 0.010, low + 0.010) for y, w, top, low in ((0.310, 0.050, 0.044, -0.040), (-0.405, 0.074, 0.054, -0.040))]
    count = 2 * len(SIDES)
    for i in range(count):
        j = (i + 1) % count
        q = np.array([core[0][i], core[1][i], core[1][j], core[0][j]])
        q = q if newell(q).dot(q.mean(0) - (core[0].mean(0) + core[1].mean(0)) / 2) > 0 else q[::-1]
        s.add(q, s.patch_uv("G1", 0.1, 0.02, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.3)
    for k, (y0, y1, w0, w1, top, low) in enumerate(BARRELS):
        flat = 0.56 + 0.04 * k
        # a turned-down grey sleeve, the long flat sides, then a lip that hangs over the next barrel
        rings = [ring(y0 + 0.005, w0 * 0.82, top - 0.0165, low + 0.010, flat), ring(y0 - 0.012, w0 * 0.930, top - 0.0068, low + 0.004, flat), *([ring(y0 - 0.026, w0 * 0.985, top - 0.0016, low + 0.001, flat)] if s.full else []), ring(y0 - 0.038, w0 * 1.012, top, low, flat), ring(y1, w1, top - SAG, low, flat)]
        L = y0 - y1

        def look(i, j):
            i = min(i, count - 2 - i) if i < count - 1 else count - 1
            if j < (3 if s.full else 2):  # plain grey sleeve that slides under the barrel in front
                return dict(coat="METAL", size=0.5, busy=0, tint=0.80 + 0.06 * j)
            if i in (3, 4) and k < 4:  # behind the side rail
                return dict(size=0.2, busy=0.2, tint=0.8)
            if i == 2:
                return dict(size=0.12, busy=1.0)
            return dict(size=0.11, busy=0.8)

        loft(s, rings, closed=True, look=look, along=(0, 1, 0))
        # back lip: a thin edge and a dark return
        a, b = rings[-1], ring(y1, w1 - 0.0065, top - SAG - 0.0065, low + 0.0065, flat)
        for i in range(count):
            j = (i + 1) % count
            q = np.array([a[i], a[j], b[j], b[i]])
            panel(s, q if newell(q)[1] < 0 else q[::-1], tint=0.62, along=a[j] - a[i])
        if s.light:
            continue
        # clusters of raised fittings on the upper shoulder, as on the Harbinger
        for sx in (-1, 1):
            for _ in range(2 if k else 1):
                y = s.rng.uniform(y1 + L * 0.2, y0 - L * 0.25)
                f = (y0 - y) / L
                w = w0 + (w1 - w0) * f
                h = top - low
                p0, p1 = V(w * 0.93, y, top - h * 0.155), V(w, y, top - h * 0.325)
                m, n = (p0 + p1) / 2, unit(V((p0 - p1)[2], 0, (p1 - p0)[0]))
                with s.at(m * V(sx, 1, 1), x=(0, 1, 0), z=n * V(sx, 1, 1)):
                    for _ in range(9):
                        a_, b_ = s.rng.uniform(-0.013, 0.013), s.rng.uniform(-0.0055, 0.0055)
                        s.box((a_, b_, 0), (s.rng.uniform(0.002, 0.008), s.rng.uniform(0.0012, 0.0030), s.rng.uniform(0.0010, 0.0022)), SECOND, tint=0.9)


def fairings(s):
    """Raised back plates, red over grey, standing on struts above a deep shadow."""
    for k, (y0, y1, w, z0, z1, under) in enumerate(FAIRINGS):
        def cut(y, wide, crest, base, flat=0.62):
            h = crest - base
            half = [(wide * flat, crest), (wide * 0.93, crest - h * 0.34), (wide, base + h * 0.16), (wide * 0.96, base)]
            return np.array([(x, y, z) for x, z in half] + [(-x, y, z) for x, z in half[::-1]])

        # nose drops in two flat steps; the tail is cut off square
        L = y0 - y1
        rings = [cut(y0, w * 0.62, under + 0.0060, under - 0.0030), cut(y0 - 0.012, w * 0.84, z0 - 0.0140, under - 0.001), cut(y0 - 0.030, w * 0.96, z0 - 0.0040, under), cut(y0 - 0.054, w, z0, under), cut(y0 - L * 0.60, w, z0 * 0.5 + z1 * 0.5 + 0.002, under), cut(y1 + 0.012, w * 0.99, z1 + 0.001, under), cut(y1, w * 0.93, z1 - 0.006, under + 0.002)]

        def look(i, j):
            side = min(i, 6 - i)
            red = j < 3 or (j == 3 and side >= 2) or (side == 3 and (k == 2 or j == 5))
            if side == 0:
                return dict(size=0.09, busy=0.3, tint=0.85)
            return dict(coat=COAT if red else s.coat, size=0.12 if j > 2 else 0.20, busy=0.9 if j > 2 else 0.2)

        # columns run over the top, so walk them from port base to starboard base
        R = [r[[4, 5, 6, 7, 0, 1, 2, 3]] for r in rings]
        loft(s, R, look=look, along=(0, 1, 0))
        for r, sg in ((R[0], 1), (R[-1], -1)):
            face(s, r if newell(r)[1] * sg > 0 else r[::-1], size=0.09, along=(1, 0, 0), busy=0.8, tint=0.8)
        low = np.array([p for r in R for p in (r[0],)] + [r[-1] for r in R[::-1]])
        low[:, 2] = under - 0.0002
        s.add(low if newell(low)[2] < 0 else low[::-1], s.patch_uv("G0", 0.1, 0.1, np.stack([np.clip(0.5 + low[:, 0] / 0.1, 0, 1), (low[:, 1] - low[:, 1].min()) / np.ptp(low[:, 1])], 1)), tint=0.35)
        # struts and conduits in the gap
        for sx in (-1, 1):
            for y in np.linspace(y0 - 0.03, y1 + 0.02, max(2, int(L / 0.035))):
                s.box((sx * w * 0.70, y, under - 0.012), (0.0075, 0.0055, 0.0125), "METAL", taper=0.0, tint=0.55)
            if not s.light:
                s.pipe([(sx * w * 0.86, y0 - 0.02, under - 0.0025), (sx * w * 0.86, y1 + 0.01, under - 0.0025)], 0.0012, n=6, tint=0.6)
        if not s.light:
            for y in (y0 - L * 0.42, y0 - L * 0.80):  # cream repair panels and twin louvres
                z = z0 + (z1 - z0) * (y0 - y) / L
                with s.at((0.008 * (1 if k % 2 else -1), y, z + 0.0006)):
                    s.box((0, 0, 0), (0.0130, 0.0085, 0.0014), CREAM, taper=0.06)
                    s.box((0.020 * (-1 if k % 2 else 1), 0.004, 0), (0.0075, 0.0140, 0.0016), SECOND, taper=0.08)
    s.dish((0.0, -0.150, 0.1035), 0.0085, aim=(0.4, 0.5, 0.7))
    s.mast((0.014, -0.395, 0.0850), 0.030)
    s.ballgun((0.0, 0.150, 0.0975), s=0.8)
    s.ballgun((0.0, -0.300, 0.0935), s=0.8, fwd=(0, -1, 0))


def rail(s):
    """Slotted rail from the cheek to the arms, two lips over a run of machinery."""
    o = [(0.048, 0.316), (0.048, -0.020), (0.0770, -0.020), (0.0745, 0.120), (0.0700, 0.300), (0.0660, 0.316)]
    t, b = edge(s, o, 0.0045, -0.0145, lips=0.0052, inset=0.0065, open_edges=(0,), windows=0.45, buttress=0.050, busy=1.0)
    face(s, t, size=0.10, busy=1.0)
    face(s, b, size=0.12, busy=0.5)
    # swept arm, a flat slotted beam reaching into the mouth of the pod
    o = [(0.050, 0.060), (0.050, -0.120), (0.150, -0.262), (0.156, -0.150), (0.133, -0.062), (0.080, 0.056)]
    t, b = edge(s, o, (0.0190, -0.300, 0), (0.0040, -0.300, 0), lips=0.0040, inset=0.0062, open_edges=(0,), windows=0.3, buttress=0.04, busy=1.2)
    face(s, t, [((0.062, 0.062), (0.128, -0.120)), ((0.050, -0.030), (0.150, -0.140))], size=0.08, busy=1.0)
    face(s, b, [((0.066, 0.060), (0.130, -0.150))], size=0.10, busy=0.4)


def inner_drive(s):
    """Round drive tucked under the shoulder, between hull and pod."""
    a, b = V(0.080, -0.215, 0.000), V(0.080, -0.448, -0.005)
    d = unit(b - a)
    s.tube(a + V(0, 0.030, 0), a, 0.010, 0.0232, n=18, tiles="METAL", tint=0.85)
    drum(s, a, a + d * 0.090, 0.0238, n=20)
    s.lathe(a + d * 0.090, d, [(0, 0.0238, "METAL"), (0.002, 0.0205, "RIBS"), (0.012, 0.0205, "RIBS"), (0.014, 0.0245, "METAL")], n=22, tint=0.6)
    drum(s, a + d * 0.104, a + d * 0.196, 0.0250, n=20)
    s.lathe(a + d * 0.196, d, [(0, 0.0250, "METAL"), (0.003, 0.0225, "METAL"), (0.040, 0.0205, "RIBS")], n=22, tint=0.7)
    s.engine((0.080, -0.476, -0.006), 0.0165, 0.036, n=20, plume=0.8)
    # saddle that ties it to the hull
    for y in (-0.262, -0.352):
        s.box((0.074, y, 0.016), (0.030, 0.020, 0.012), SECOND, taper=0.12)
        s.box((0.080, y, 0.0275), (0.014, 0.012, 0.0030), "METAL", taper=0.15, tint=0.7)


# -- side pods -----------------------------------------------------------------


TILT = -22


def hexagon(c, rx, rz, rake=0.0, k=0.60):
    """Flat eight sided section, wide and low, dropping away outboard."""
    a = math.radians(TILT)
    q = [(1, 0.28), (k, 1), (-k, 1), (-1, 0.28), (-1, -0.28), (-k, -1), (k, -1), (1, -0.28)]
    out = []
    for x, z in q:
        x, z = x * rx, z * rz
        p = V(c[0] + x * math.cos(a) - z * math.sin(a), c[1], c[2] + x * math.sin(a) + z * math.cos(a))
        p[1] += rake * (p[2] - c[2])
        out.append(p)
    return np.array(out)


def pod(s):
    sec = [((0.146, -0.082, -0.0345), 0.049, 0.0285, 1.0), ((0.147, -0.100, -0.0350), 0.056, 0.0345, 0.95), ((0.148, -0.128, -0.0365), 0.0575, 0.0360, 0.8),
           ((0.148, -0.158, -0.0375), 0.0575, 0.0365, 0.55), ((0.148, -0.270, -0.0400), 0.0575, 0.0370, 0.10), ((0.146, -0.372, -0.0395), 0.0560, 0.0350, 0.0)]
    R = [hexagon(c, rx, rz, rk) for c, rx, rz, rk in sec]

    def look(i, j):
        if j < 2:
            return dict(coat=COAT, size=0.09, busy=0.4)
        if j == 2:
            return dict(coat=CREAM if i in (0, 1, 2, 7, 3) else COAT, size=0.2, busy=0.0)
        broad = i in (1, 5)
        return dict(size=0.115, busy=1.3 if broad else 0.8)

    loft(s, R, closed=True, look=look, along=(0, 1, 0))
    # mouth: a thick lip, then a dark throat full of machinery round the arm
    (c, rx, rz, rk) = sec[0]
    lip, back = hexagon(c, rx - 0.009, rz - 0.009, rk), hexagon((c[0], c[1] - 0.085, c[2]), rx - 0.012, rz - 0.011, 0.3)
    for i in range(8):
        j = (i + 1) % 8
        q = np.array([R[0][i], R[0][j], lip[j], lip[i]])
        with s.painted():
            panel(s, q if newell(q)[1] > 0 else q[::-1], along=R[0][j] - R[0][i])
        q = np.array([lip[i], lip[j], back[j], back[i]])
        m = (lip.mean(0) + back.mean(0)) / 2
        q = q if newell(q).dot(m - q.mean(0)) > 0 else q[::-1]
        s.add(q, s.patch_uv("G1", 0.03, 0.08, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.6)
        if not s.light:
            s.greeble(q, 14, size=(0.003, 0.012), height=(0.001, 0.0035), tiles=MECH, margin=0)
    s.add(back if newell(back)[1] > 0 else back[::-1], s.patch_uv("G0", 0.08, 0.05, np.clip((back[:, [0, 2]] - back[:, [0, 2]].min(0)) / np.ptp(back[:, [0, 2]], axis=0), 0, 1)), tint=0.6)
    # the two arms of the mount, clear to see in the open mouth
    a = math.radians(TILT)
    u, up = V(math.cos(a), 0, math.sin(a)), V(-math.sin(a), 0, math.cos(a))
    for e, h in ((-0.012, 0.003), (0.016, 0.000)):
        p = V(c) + u * e + up * h
        s.tube(p + V(0, 0.030, 0) - u * 0.010, p + V(0, -0.085, 0), 0.0062, n=12, cap0=True, tint=0.85)
        s.tube(p + V(0, 0.014, 0) - u * 0.0045, p + V(0, 0.004, 0) - u * 0.0015, 0.0080, n=12, cap0=True, tint=0.6)
    for x in (-0.030, 0.034):  # lamps just inside the lip
        s.lamp(V(c) + u * x + up * 0.010 + V(0, -0.006, 0), up=(0, 1, 0), kind="guide", size=0.0011)
    # dark ribbed tail, stepping down to the slot of the drive
    tail = [hexagon((0.146, -0.372, -0.0395), 0.0510, 0.0305), hexagon((0.143, -0.420, -0.0370), 0.0490, 0.0275), hexagon((0.139, -0.462, -0.0340), 0.0440, 0.0205)]
    q = np.array(R[-1])
    for i in range(8):
        j = (i + 1) % 8
        w = np.array([R[-1][i], R[-1][j], tail[0][j], tail[0][i]])
        panel(s, w if newell(w)[1] < 0 else w[::-1], tint=0.6, along=w[1] - w[0])
        for r0, r1 in zip(tail, tail[1:]):
            w = np.array([r0[i], r0[j], r1[j], r1[i]])
            w = w if newell(w).dot(w.mean(0) - r0.mean(0)) > 0 else w[::-1]
            s.add(w, s.patch_uv("G1", 0.04, 0.04, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.5)
    n = 9 if not s.light else 4
    for k in range(n):  # hoops
        f = (k + 0.5) / n
        r0 = tail[0] * (1 - f) + tail[-1] * f if f > 1 else (tail[0] * (1 - 2 * f) + tail[1] * 2 * f if f < 0.5 else tail[1] * (2 - 2 * f) + tail[2] * (2 * f - 1))
        hoop(s, r0, 0.0022, 0.0030)
    s.engine((0.138, -0.478, -0.0325), 0.0130, 0.034, outlet=("slot", 3.0), up=(0.38, 0, 1), plume=0.8)
    # deck gear on the pod's back
    roof = lambda x, y: V(0.148, y, -0.040) + u * x + up * 0.0368
    for x, y, sc in ((-0.012, -0.205, 0.9), (0.016, -0.290, 0.8)):
        s.ballgun(roof(x, y), up=up, fwd=(0, 1, 0), s=sc)


def hoop(s, r, out, wide):
    """Rib that follows a closed section."""
    c = r.mean(0)
    big = np.array([p + unit(p - c) * out for p in r])
    y = V(0, wide / 2, 0)
    for i in range(len(r)):
        j = (i + 1) % len(r)
        for q in ([big[i] + y, big[j] + y, big[j] - y, big[i] - y], [r[i] + y, r[j] + y, big[j] + y, big[i] + y], [r[i] - y, r[j] - y, big[j] - y, big[i] - y]):
            q = np.array(q)
            n = newell(q)
            ref = q.mean(0) - (r[i] + r[j]) / 2 if abs(n[1]) > 0.7 else q.mean(0) - c
            q = q if n.dot(ref) > 0 else q[::-1]
            s.add(q, s.patch_uv("METAL", 0.02, wide, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.7)


# -- belly and stern -----------------------------------------------------------


def belly(s):
    """Slung cargo pod with a red mouth, open to the front."""
    def cut(y, w, top, low):
        h = top - low
        half = [(w * 0.72, top), (w, top - h * 0.30), (w, low + h * 0.34), (w * 0.62, low)]
        return np.array([(x, y, z) for x, z in half] + [(-x, y, z) for x, z in half[::-1]])

    R = [cut(0.118, 0.034, -0.040, -0.0740), cut(0.104, 0.0375, -0.036, -0.0790), cut(0.076, 0.0385, -0.034, -0.0805), cut(-0.080, 0.0385, -0.034, -0.0790), cut(-0.150, 0.0300, -0.034, -0.0560)]
    loft(s, R, closed=True, look=lambda i, j: None if i == 7 else dict(coat=COAT if j < 2 else s.coat, size=0.08, busy=0.4 if j < 2 else 1.1), along=(0, 1, 0))
    lip, back = cut(0.117, 0.0275, -0.046, -0.0685), cut(0.060, 0.0265, -0.047, -0.0670)
    for i in range(8):
        j = (i + 1) % 8
        q = np.array([R[0][i], R[0][j], lip[j], lip[i]])
        with s.painted():
            panel(s, q if newell(q)[1] > 0 else q[::-1], along=q[1] - q[0])
        q = np.array([lip[i], lip[j], back[j], back[i]])
        q = q if newell(q).dot((lip.mean(0) + back.mean(0)) / 2 - q.mean(0)) > 0 else q[::-1]
        s.add(q, s.patch_uv("G1", 0.03, 0.05, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.6)
    s.add(back if newell(back)[1] > 0 else back[::-1], s.region_uv("HANGAR", np.clip(np.stack([0.5 + back[:, 0] / 0.056, 0.5 - (back[:, 2] + 0.057) / 0.024], 1), 0, 1)), tint=0.8)
    s.bay_point(np.array([(0.0265, 0.117, -0.0675), (-0.0265, 0.117, -0.0675), (-0.0265, 0.117, -0.0475), (0.0265, 0.117, -0.0475)]), V(0, 1, 0))
    r = R[-1]
    face(s, r if newell(r)[1] < 0 else r[::-1], size=0.05, along=(1, 0, 0), tint=0.7)
    with s.mirrored():
        s.ballgun((0.030, 0.205, -0.0415), up=(0, 0, -1), s=0.8)
        s.ballgun((0.026, -0.230, -0.0440), up=(0, 0, -1), s=0.8)
    s.dock((0, 0.010, -0.0803), 0.0100, (0, 0, -1))


def transom(s):
    """Wide flat stern between the drives: a deep framed recess with lit machinery decks."""
    y0, y1, w0, w1, top, low = BARRELS[-1]
    outer = ring(y1, w1 - 0.0065, top - SAG - 0.0065, low + 0.0065, 0.72)
    back = outer.copy()
    back[:, 1] += 0.020
    n = 2 * len(SIDES)
    for i in range(n):
        j = (i + 1) % n
        q = np.array([outer[i], outer[j], back[j], back[i]])
        q = q if newell(q).dot(outer.mean(0) - q.mean(0)) > 0 else q[::-1]
        s.add(q, s.patch_uv("S0", 0.04, 0.02, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.45)
    s.add(back if newell(back)[1] < 0 else back[::-1], s.patch_uv("G1", 0.12, 0.08, np.clip((back[:, [0, 2]] - back[:, [0, 2]].min(0)) / np.ptp(back[:, [0, 2]], axis=0), 0, 1)), tint=0.55)
    y = y1 + 0.020
    for z0, z1, w in ((0.0360, 0.0215, 0.052), (0.0140, -0.0010, 0.058), (-0.0085, -0.0235, 0.050)):
        a0, a1, b1, b0 = V(-w, y - 0.002, z0), V(w, y - 0.002, z0), V(w, y - 0.002, z1), V(-w, y - 0.002, z1)
        trench(s, a0, a1, b1, b0, V(0, -1, 0), 0.009, windows=0.9, busy=1.0, buttress=0.022)
    for z in (0.0180, -0.0050):  # two full width beams
        q = [(-0.064, y, z + 0.002), (0.064, y, z + 0.002), (0.064, y, z - 0.002), (-0.064, y, z - 0.002)]
        s.box((0, y - 0.006, z - 0.0020), (0.128, 0.015, 0.0040), SECOND, taper=0.02, base=True)
    s.dock((0, y1 + 0.006, 0.0065), 0.0085, (0, -1, 0), along=(0, 0, 1))
    for sx in (-1, 1):
        s.lamp((sx * 0.052, y1 - 0.0005, 0.041), up=(0, -1, 0), kind="beacon", size=0.0014)
