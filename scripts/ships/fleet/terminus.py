"""Terminus-class destroyer, following the SWTOR bow shot, Makem Te, Vaiken and Rabaan.

Form from shapes/terminus.py. A blunt gunmetal slab: a plain chamfered shelf below, tall
split cheeks above and a lit well between them. The bridge steps back between two pale
sloping walls, two raked stalks stand over the stern, and long wings droop from a deep keel.
"""

import math

import numpy as np

from kit import COAT, MECH, PLATE, SECOND, Ship, V, newell, unit
from plating import Patch, bay, coat_uv, face, lightbar, loft, panel, plated, revolve, trench

DARK = "S0"
DECK = "A1"


def build():
    s = Ship("terminus_destroyer", "terminus", seed=19, engine=(0.60, 0.82, 1.0))
    s.cool, s.trim = 0.22, 0.30
    if s.light:
        s.plate_scale, s.bend_scale, s.glow_step = 2.2, 2.4, 3.0
    crosspiece(s)
    doorway(s)
    bridge(s)
    with s.mirrored():
        shelf(s)
        well(s)
        cheek(s)
        channel(s)
        flank(s)
        citadel(s)
        stalk(s)
        wing(s)
        keel(s)
        stern(s)
    return s


def out(q, want):
    q = np.array(q, float)
    return q if newell(q).dot(V(want)) > 0 else q[::-1]


def lerp(a, b, t):
    return a + (b - a) * t


def at_z(ring, z):
    return np.array([(x, y, z(x, y) if callable(z) else z) for x, y in ring])


def rows(s, a, b, i, v0, v1, kind="WIN", up=0.0009, ends=(0.05, 0.95)):
    """A row of windows on wall i between two matching rings."""
    j = (i + 1) % len(a)
    q = np.array([lerp(a[i], b[i], v0), lerp(a[j], b[j], v0), lerp(a[j], b[j], v1), lerp(a[i], b[i], v1)])
    m = (a.mean(0) + b.mean(0)) / 2
    n = newell(q)
    n = n if n.dot(q.mean(0) - m) > 0 else -n
    q = q + n * up
    q = np.array([lerp(q[0], q[1], ends[0]), lerp(q[0], q[1], ends[1]), lerp(q[3], q[2], ends[1]), lerp(q[3], q[2], ends[0])])
    strip_on(s, q, n, kind)


def strip_on(s, q, n, kind):
    """A trim strip on a quad (top edge first) that faces n."""
    q = np.array(q, float)
    s.strip(*(q if newell(q).dot(V(n)) < 0 else q[[1, 0, 3, 2]]), kind)


# -- hull slab -------------------------------------------------------------------

SHELF = [(0, 0.496), (0.036, 0.496), (0.067, 0.457), (0.169, -0.338), (0.120, -0.362), (0, -0.362)]
WELL = [(0, 0.452), (0.024, 0.452), (0.049, 0.424), (0.149, -0.326), (0.112, -0.345), (0, -0.345)]
TOP, LOW = -0.0220, -0.0370


def shelf(s):
    """Plain flat lip that runs the whole length: broad chamfers and very few marks."""
    def grow(d):
        c = [(0, SHELF[0][1] - d), (0.036 - d * 0.4, 0.496 - d), (0.067 - d * 0.9, 0.457 - d * 0.5), (0.169 - d, -0.338 + d * 0.3), (0.120 - d * 0.4, -0.362 + d), (0, -0.362 + d)]
        return c

    R = [at_z(grow(0.0022), TOP), at_z(grow(0.0), TOP - 0.0022), at_z(grow(0.0), LOW + 0.0040), at_z(grow(0.0040), LOW)]
    loft(s, R, look=lambda i, j: None if i == 5 else dict(size=0.12, busy=0.15, tint=1.08 if j != 1 else 1.0), along=(0, 0, 1))
    a, b = at_z(grow(0.0022), TOP), at_z(WELL, TOP)
    for i in range(5):
        with s.painted(PLATE):
            face(s, out([a[i], a[i + 1], b[i + 1], b[i]], (0, 0, 1)), size=0.10, busy=0.4, tint=1.10)
    q = out(R[-1], (0, 0, -1))
    face(s, q, [((0.0, 0.20), (0.12, 0.20)), ((0.0, -0.10), (0.17, -0.10)), ((0.060, 0.40), (0.070, -0.362))], size=0.12, busy=0.5, tint=0.92)
    for y in (0.36, 0.20, 0.04, -0.12, -0.28):
        x = float(np.interp(y, (-0.338, 0.457), (0.169, 0.067)))
        s.lamp((x + 0.0006, y, -0.0290), up=(1, 0, 0), kind="marker", size=0.0010)


def well(s):
    """The dark lit gap between shelf and cheeks, round the bow and along both sides."""
    P = [V(x, y, 0) for x, y in WELL]
    for i, (p, q) in enumerate(zip(P, P[1:])):
        L = np.linalg.norm(q - p)
        n = max(1, int(round(L / (0.062 if s.full else 0.15))))
        d = unit(q - p)
        o = V(-d[1], d[0], 0)
        o = o if o.dot((p + q) / 2 - V(0, 0.05, 0)) > 0 else -o
        for k in range(n):
            a, b = lerp(p, q, k / n), lerp(p, q, (k + 1) / n)
            a, b = (b, a) if np.cross(b - a, V(0, 0, -1)).dot(o) > 0 else (a, b)
            z = lambda v, h: V(v[0], v[1], h)
            trench(s, z(a, 0.0040), z(b, 0.0040), z(b, TOP), z(a, TOP), o, 0.0125, windows=0.85 if i > 0 else 1.0, busy=1.1, buttress=0.045)
    if s.full:  # loading doors along the flank, as on the flagship
        for y in (0.215, -0.060):
            x = float(np.interp(y, (-0.326, 0.424), (0.149, 0.049)))
            o = unit(V(0.75, 0.10, 0))
            c = V(x, y, -0.0100) + o * 0.0110
            bay(s, c, np.cross((0, 0, 1), o), 0.036, 0.0120, 0.0100, frame=0.0026, corner=0.3)


IN = (0.0209, 0, -0.0113)
OUT = (0.0229, -0.05, -0.0113)
h_in = lambda x, y: IN[0] + IN[2] * y
h_out = lambda x, y: OUT[0] + OUT[1] * x + OUT[2] * y
CHEEK = [(0.0130, 0.480), (0.0300, 0.476), (0.0400, 0.4657), (0.0650, 0.440), (0.1600, -0.300), (0.0400, -0.300), (0.0130, -0.300)]


def cheek(s):
    """Tall armour either side of the channel, folded once along its length."""
    drop = 0.0165
    h = lambda x, y: h_in(x, y) if x <= 0.0401 else h_out(x, y)
    a = at_z(CHEEK, h)
    inner, outer = [a[0], a[1], a[2], a[5], a[6]], [a[2], a[3], a[4], a[5]]
    face(s, out(inner, (0, 0, 1)), [((0.0130, 0.335), (0.0400, 0.335)), ((0.0130, 0.155), (0.0400, 0.155)), ((0.0130, -0.02), (0.0400, -0.02))], size=0.14, busy=0.35)
    face(s, out(outer, (0, 0, 1)), [((0.04, 0.300), (0.12, 0.270)), ((0.04, 0.115), (0.14, 0.085)), ((0.04, -0.075), (0.16, -0.105)), ((0.066, 0.300), (0.066, 0.110))], size=0.13, busy=0.45, tint=1.02)
    # one thick slab: a plain upright edge, then a single deep bevel that leans back over the well
    rim = [a[k] for k in (0, 1, 3, 4)]
    m, Z, face_h, deep = V(0.06, 0.05, 0), V(0, 0, 1), 0.0064, 0.0135
    outs = []
    for p, q in zip(rim, rim[1:]):
        d = unit(V(*(q - p)[:2], 0))
        o = V(-d[1], d[0], 0)
        outs.append(o if o.dot((p + q) / 2 - m) > 0 else -o)
    # the bevel turns the corners without a gap
    lean = [outs[0], *((f + g) / (1 + f.dot(g)) for f, g in zip(outs, outs[1:])), outs[-1]]
    low = [p - Z * drop - o * deep * (1.0 if k < 3 else 0.75) for k, (p, o) in enumerate(zip(rim, lean))]
    for k, (p, q) in enumerate(zip(rim, rim[1:])):
        o, along = outs[k], tuple(unit(q - p))
        with s.painted(COAT):
            plated(s, Patch(s, out([p, q, q - Z * face_h, p - Z * face_h], o), along=along), size=0.40, busy=0.0, tint=0.92)
            plated(s, Patch(s, out([p - Z * face_h, q - Z * face_h, low[k + 1], low[k]], o - Z), along=along), size=0.40, busy=0.0, tint=0.52)
    back = [V(WELL[1][0] - 0.011, 0.440, 0), V(0.024, 0.440, 0), V(0.044, 0.418, 0), V(0.146, -0.300, 0)]
    for (p, q), (g, k) in zip(zip(low, low[1:]), zip(back, back[1:])):
        panel(s, out([p, q, V(k[0], k[1], q[2]), V(g[0], g[1], p[2])], (0, 0, -1)), tint=0.45, along=q - p)
    # pale vent slots in fours, round deck ports and paired guns
    for y, x, k in ((-0.045, 0.062, 4), (0.205, 0.024, 3)):
        for i in range(k):
            xx = x + i * 0.0085 * (1 if k == 4 else 0.7)
            z = (h_out if xx > 0.04 else h_in)(xx, y)
            with s.at((xx, y, z), x=unit(V(1, 0, -0.05 if xx > 0.04 else 0)), z=unit(V(0.05 if xx > 0.04 else 0, 0, 1))):
                s.box((0, 0, -0.0002), (0.0030, 0.0200, 0.0012), "METAL", taper=0.2, tint=1.05)
    for x, y in ((0.030, 0.440), (0.048, 0.425), (0.058, 0.392), (0.050, 0.335), (0.086, 0.215), (0.100, 0.098), (0.122, -0.068)):
        z = (h_out if x > 0.04 else h_in)(x, y)
        s.lathe((x, y, z - 0.0004), (0, 0, 1), [(0, 0.0050, "METAL"), (0.0018, 0.0044, "METAL"), (0.0018, 0.0028, "METAL"), (0.0004, 0.0026, "METAL"), (0.0004, 0.0, "METAL")], n=16 if s.full else 6, tint=0.9)
    for x, y in ((0.072, 0.330), (0.093, 0.155), (0.115, -0.015), (0.136, -0.180)):
        s.turret((x, y, h_out(x, y)), s=0.85)
    # low side boxes that step the outline, as in the head-on shot
    for y0, y1 in ((0.060, -0.010), (-0.030, -0.120)):
        x = lambda y: float(np.interp(y, (-0.300, 0.440), (0.1600, 0.0650)))
        r = lambda y: np.array([(x(y) - 0.0200, y, h_out(x(y) - 0.02, y) - 0.001), (x(y) - 0.0180, y, h_out(x(y) - 0.02, y) + 0.0050), (x(y) - 0.0060, y, h_out(x(y), y) + 0.0040), (x(y) - 0.0030, y, h_out(x(y), y) - 0.001)])
        loft(s, [r(y0), r(y1)], look=lambda i, j: dict(size=0.05, busy=0.6), along=(0, 1, 0))
        for y, w in ((y0, 1), (y1, -1)):
            panel(s, out(r(y), (0, w, 0)), tint=0.85, along=(1, 0, 0))


def channel(s):
    """The deep cut down the middle, with lit walls and rails that step up to the bridge."""
    ys = (0.4765, 0.404, 0.250, 0.100, -0.060, -0.215)
    for k, (f, b) in enumerate(zip(ys, ys[1:])):
        x = 0.0130
        n = max(1, int((f - b) / 0.05)) if s.full else 1
        for i in range(n):
            y0, y1 = lerp(f, b, i / n), lerp(f, b, (i + 1) / n)
            strip_on(s, [(x, y0, h_in(x, y0)), (x, y1, h_in(x, y1)), (x, y1, 0.0010), (x, y0, 0.0010)], (-1, 0, 0), "WIN" if i % 2 == 0 and k else "PIPES")
        q = out([(0, f, 0.0010), (x, f, 0.0010), (x, b, 0.0010), (0, b, 0.0010)], (0, 0, 1))
        with s.painted(DARK):
            face(s, q, size=0.05, busy=1.6, tint=0.9)
    # raised kerbs either side of the cut
    A = lambda y, b, z: np.array([(0.0130, y, z), (b - 0.0035, y, z), (b, y, h_in(b, y) - 0.001)])
    look = lambda i, j: dict(size=0.09, busy=0.2, coat=COAT, tint=0.92)
    for rail in ([A(0.352, 0.0215, h_in(0, 0.352) + 0.0030), A(0.060, 0.0270, h_in(0, 0.06) + 0.0060)], [A(0.062, 0.0270, h_in(0, 0.062) + 0.0060), A(0.034, 0.0285, h_in(0, 0.034) + 0.0125), A(-0.205, 0.0295, 0.0420)]):
        loft(s, rail, look=look, along=(0, 1, 0))
        for p, q in zip(rail, rail[1:]):
            strip_on(s, [p[0], q[0], V(0.0130, q[0][1], h_in(0, q[0][1]) - 0.0005), V(0.0130, p[0][1], h_in(0, p[0][1]) - 0.0005)], (-1, 0, 0), "WINB")
        r = rail[0]
        panel(s, out([*r, (0.0130, r[0][1], h_in(0, r[0][1]) - 0.001)], (0, 1, 0)), tint=0.9)
    if s.full:  # ribs across the floor
        for y in np.linspace(0.44, -0.18, 14):
            s.box((0.0065, y, 0.0010), (0.0130, 0.0050, 0.0030), "METAL", taper=0.0, tint=0.7)
    for y in (0.30, 0.16, 0.02) if s.full else ():  # too thin to hold still from far away
        lightbar(s, (0.0085, y, 0.0018), (0, 1, 0), (1, 0, 0), 0.030, 0.0010, 0)


def crosspiece(s):
    """Hexagonal bridge over the channel: a dark face with a row of rooms between two white lamps."""
    z = h_in(0, 0.385) + 0.0060
    R = lambda y, k=1.0: np.array([(-0.0215 * k, y, z - 0.0075 * k), (0.0215 * k, y, z - 0.0075 * k), (0.0265 * k, y, z), (0.0205 * k, y, z + 0.0075 * k), (-0.0205 * k, y, z + 0.0075 * k), (-0.0265 * k, y, z)])
    loft(s, [R(0.408), R(0.360)], closed=True, look=lambda i, j: dict(size=0.06, busy=0.3, coat=COAT, tint=0.95), along=(0, 1, 0))
    for y, w in ((0.408, 1), (0.360, -1)):
        a, b, c = R(y), R(y, 0.80), R(y - 0.0040 * w, 0.78)
        for i in range(6):
            j = (i + 1) % 6
            with s.painted(COAT):
                panel(s, out([a[i], a[j], b[j], b[i]], (0, w, 0)), tint=1.0, along=a[j] - a[i])
            m = (b[i] + b[j]) / 2 - V(0, y, z)
            panel(s, out([b[i], b[j], c[j], c[i]], -m), tint=0.35, along=b[j] - b[i])
        s.add(out(c, (0, w, 0)), s.patch_uv("G0", 0.045, 0.014, np.clip(np.stack([c[:, 0] / 0.05 + 0.5, (c[:, 2] - z) / 0.016 + 0.5], 1), 0, 1)), tint=0.6)
        yy = y - 0.0036 * w
        for zz in (-0.0030, 0.0, 0.0030):
            for x in np.linspace(-0.0120, 0.0120, 9 if s.full else 4):
                if s.rng.random() < 0.62:
                    q = np.array([(x - 0.0009, yy, z + zz + 0.0007), (x + 0.0009, yy, z + zz + 0.0007), (x + 0.0009, yy, z + zz - 0.0007), (x - 0.0009, yy, z + zz - 0.0007)])
                    s.panes.append((q if -newell(q).dot(V(0, w, 0)) > 0 else q[[1, 0, 3, 2]], 0, 0.95))
        for sx in (-1, 1):  # the two lamps that mark this ship from ahead
            p = V(sx * 0.0162, yy, z)
            s.lathe(p, (0, w, 0), [(0, 0.0036, "METAL"), (0.0022, 0.0034, "METAL"), (0.0022, 0.0027, "METAL")], n=14 if s.full else 7, tint=0.9)
            if w > 0:
                t = np.linspace(0, 2 * math.pi, 9)[:-1]
                for k in range(0, 8, 2):  # round lens from small panes
                    e = [V(math.cos(t[k + d]) if k + d < 8 else 1.0, 0, math.sin(t[k + d]) if k + d < 8 else 0.0) * 0.0026 for d in (0, 1, 2)]
                    q = np.array([p, p + e[0], p + e[1], p + e[2]]) + V(0, 0.0012, 0)
                    q = q if -newell(q).dot(V(0, w, 0)) > 0 else q[[0, 3, 2, 1]]
                    s.panes.append((q, 0, 1.0))
    for x in (-0.012, 0.012):
        s.turret((x, 0.386, z + 0.0075), s=0.55)


def doorway(s):
    """Heavy squared surround in the middle of the bow well, with lit decks inside."""
    y0, y1 = 0.4790, 0.4400
    # one solid frame: the same outline drawn four times, from the wall behind to the opening
    U = lambda w, top, y: [V(-w, y, TOP), V(-w, y, top), V(w, y, top), V(w, y, TOP)]
    R = [U(0.0265, 0.0090, y1), U(0.0265, 0.0090, y0 - 0.0014), U(0.0251, 0.0076, y0), U(0.0152, 0.0002, y0), U(0.0140, -0.0010, y0 - 0.0014), U(0.0140, -0.0010, 0.4560)]
    off = s.rng.random(2)
    for j, (r0, r1) in enumerate(zip(R, R[1:])):
        for i in range(3):
            q = np.array([r0[i], r0[i + 1], r1[i + 1], r1[i]])
            m = q.mean(0) - V(0, 0, -0.0100)
            want = (0, 1, 0) if j == 2 else V(m[0], 0, m[2]) * (1 if j < 2 else -1) + V(0, 0.02 if j in (1, 3) else 0, 0)
            q = out(q, want)
            uv = np.stack([q[:, 0], q[:, 2]], 1) if j == 2 else np.stack([q[:, 0] + q[:, 2], q[:, 1]], 1)
            with s.painted(COAT):
                s.add(q, **coat_uv(s, uv, off), tint=(0.95, 1.08, 0.98, 0.9, 0.5)[j])
    y = 0.4560
    for k in range(4):
        z1, z0 = 0.0010 - 0.0058 * k, 0.0010 - 0.0058 * (k + 1)
        strip_on(s, [(-0.0150, y, z1), (0.0150, y, z1), (0.0150, y, z0), (-0.0150, y, z0)], (0, 1, 0), "WIN" if k != 1 else "PIPES")
        with s.painted(DECK):
            panel(s, out([(-0.0150, y + 0.0060, z0 + 0.0004), (0.0150, y + 0.0060, z0 + 0.0004), (0.0150, y, z0 + 0.0004), (-0.0150, y, z0 + 0.0004)], (0, 0, 1)), tint=0.8)
    for x in (-0.0095, 0.0095):
        lightbar(s, (x, y + 0.0030, -0.0125), (0, 0, 1), (1, 0, 0), 0.0070, 0.0022, 0)
    panel(s, out([(-0.0150, y0 - 0.002, TOP + 0.0004), (0.0150, y0 - 0.002, TOP + 0.0004), (0.0150, y, TOP + 0.0004), (-0.0150, y, TOP + 0.0004)], (0, 0, 1)), tint=0.6)


# -- superstructure ----------------------------------------------------------------


def flank(s):
    """Long wedge plates that lead up to the citadel walls."""
    w = lambda y: float(np.interp(y, (-0.338, 0.457), (0.169, 0.067)))
    R = [np.array([(w(y) - 0.050, y, h_out(w(y) - 0.05, y) - 0.001), (w(y) - 0.046, y, z), (w(y) - 0.016, y, h_out(w(y) - 0.016, y) + (z - 0.019) * 0.22 + 0.0015), (w(y) - 0.010, y, h_out(w(y) - 0.01, y) - 0.001)]) for y, z in ((0.075, 0.0195), (0.036, 0.0330), (-0.152, 0.0440))]
    loft(s, R, look=lambda i, j: dict(size=0.12, busy=0.25, coat=COAT if i == 1 else PLATE, tint=1.0), along=(0, 1, 0))
    for j, (v0, v1) in ((1, (0.25, 0.60)),):
        q = np.array([lerp(R[1][0], R[1][1], v1), lerp(R[2][0], R[2][1], v1), lerp(R[2][0], R[2][1], v0), lerp(R[1][0], R[1][1], v0)]) - V(0.0009, 0, 0)
        for k in range(3 if s.full else 1):
            n = 3 if s.full else 1
            a, b = (k + 0.06) / n, (k + 0.94) / n
            strip_on(s, [lerp(q[0], q[1], a), lerp(q[0], q[1], b), lerp(q[3], q[2], b), lerp(q[3], q[2], a)], (-1, 0, 0), "WIN")


BASE = [(0.048, -0.165), (0.144, -0.142), (0.156, -0.300), (0.138, -0.366), (0, -0.372), (0, -0.215)]
MID = [(0.046, -0.206), (0.086, -0.222), (0.092, -0.330), (0.080, -0.372), (0, -0.376), (0, -0.240)]


def citadel(s):
    """Two pale planes lean in towards the bridge. Behind them the decks are dark and busy."""
    a, b = at_z(BASE, lambda x, y: min(h_out(x, y), 0.021) - 0.004 if x > 0.1 else 0.004), at_z(MID, 0.0630)

    def look(i, j):
        if i == 0:
            return dict(size=0.09, busy=0.2, coat=COAT, tint=1.0)
        if i == 1:
            return dict(size=0.095, busy=0.3, coat=COAT, tint=0.97)
        return None if i == 4 else dict(size=0.05, busy=1.0, coat=DARK if i == 5 else PLATE)

    loft(s, [a, b], look=look, along=(0, 1, 0))
    for v0, v1 in ((0.30, 0.42), (0.62, 0.74)):
        rows(s, a, b, 2, v0, v1, "WIN")
        rows(s, a, b, 3, v0, v1, "WIN")
    if s.full:  # raised armour, hatches and a stepped cut on the big sloping wall
        m = lambda u, v: lerp(lerp(a[1], a[2], u), lerp(b[1], b[2], u), v)
        n = newell(np.array([a[1], a[2], b[2], b[1]]))
        n = n if n[0] > 0 else -n
        for u, v, l, w, h, tile in ((0.30, 0.30, 0.040, 0.016, 0.0018, "P3"), (0.72, 0.62, 0.030, 0.014, 0.0016, "P3"), (0.55, 0.20, 0.012, 0.009, 0.0022, SECOND), (0.40, 0.72, 0.016, 0.008, 0.0020, SECOND), (0.84, 0.28, 0.018, 0.012, 0.0024, SECOND), (0.18, 0.62, 0.010, 0.010, 0.0016, "HATCH")):
            with s.at(m(u, v), x=unit(np.cross((0, 1, 0), n)), z=n):
                s.box((0, 0, -0.0002), (w, l, h), tile, taper=0.08)
    with s.painted(DARK):
        face(s, out(b, (0, 0, 1)), size=0.05, busy=1.2, tint=0.95)
    c = at_z([(0.046, -0.228), (0.068, -0.240), (0.074, -0.350), (0.062, -0.372), (0, -0.376), (0, -0.245)], 0.0630)
    d = at_z([(0.040, -0.246), (0.052, -0.254), (0.054, -0.340), (0.044, -0.362), (0, -0.366), (0, -0.262)], 0.0740)
    loft(s, [c, d], look=lambda i, j: None if i == 4 else dict(size=0.05, busy=0.6), along=(0, 0, 1))
    for i in (0, 1, 2, 3):
        rows(s, c, d, i, 0.35, 0.70, "WINB")
    with s.painted(DECK):
        face(s, out(d, (0, 0, 1)), size=0.05, busy=0.8)
    for x, y, r in ((0.022, -0.334, 0.0055), (0.040, -0.300, 0.0045)):
        s.box((x, y, 0.0738), (r * 2.4, r * 3.2, r * 0.9), SECOND, taper=0.15)
    s.turret((0.076, -0.290, 0.0630), s=0.8)


def bridge(s):
    """Wide recessed front: pale louvres over bands of lit glass, stepping back as they climb."""
    for a, b, k in ((0.0420, 0.0220, "WIN"), (0.0220, 0.0010, "PIPES")):  # the channel ends under the bridge
        strip_on(s, [(-0.0140, -0.2100, a), (0.0140, -0.2100, a), (0.0140, -0.2100, b), (-0.0140, -0.2100, b)], (0, 1, 0), k)
    q = out([(-0.052, -0.2100, 0.0290), (0.052, -0.2100, 0.0290), (0.052, -0.2100, 0.0180), (-0.052, -0.2100, 0.0180)], (0, 1, 0))
    panel(s, q, tint=0.5, along=(1, 0, 0))
    n = 4
    z = np.linspace(0.0270, 0.0735, n + 1)
    y = lambda k: -0.2060 - 0.0105 * k
    for k in range(n):
        w = 0.0500
        # glass between two louvres
        a, b = z[k] + 0.0040, z[k + 1]
        strip_on(s, [(-w, y(k) - 0.0060, b), (w, y(k) - 0.0060, b), (w, y(k) - 0.0060, a), (-w, y(k) - 0.0060, a)], (0, 1, 0), "WIN")
        r = lambda yy, h: np.array([(-w, yy, z[k] - 0.0004), (w, yy, z[k] - 0.0004), (w, yy, z[k] + h), (-w, yy, z[k] + h)])
        R = [r(y(k) + 0.0050, 0.0030), r(y(k) + 0.0020, 0.0040), r(y(k) - 0.0070, 0.0040)]
        with s.painted(COAT):
            loft(s, R, closed=True, look=lambda i, j: dict(size=0.10, busy=0.0, tint=1.0), along=(1, 0, 0))
            face(s, out(R[0], (0, 1, 0)), size=0.12, busy=0.0, along=(1, 0, 0))
        if s.full:
            for x in (-0.034, -0.012, 0.012, 0.034):
                s.box((x, y(k) - 0.0045, (a + b) / 2 - (b - a) / 2), (0.0022, 0.0030, b - a), "METAL", taper=0.0, tint=0.7)
    # command deck glass in the top step
    for x in np.linspace(-0.0420, 0.0420, 15 if s.full else 7):
        h = 0.0052 if s.full else 0.0110
        q = np.array([(x - h / 2, -0.2372, 0.0715), (x + h / 2, -0.2372, 0.0715), (x + h / 2, -0.2372, 0.0672), (x - h / 2, -0.2372, 0.0672)])
        s.panes.append((q if -newell(q).dot(V(0, 1, 0)) > 0 else q[[1, 0, 3, 2]], 1, 1.0))
    q = [(-0.050, -0.236, 0.0738), (0.050, -0.236, 0.0738), (0.050, -0.268, 0.0738), (-0.050, -0.268, 0.0738)]
    with s.painted(COAT):
        face(s, out(q, (0, 0, 1)), size=0.06, busy=0.4)
    q = np.array(q)
    panel(s, out([q[0], q[1], q[1] - V(0, 0, 0.0022), q[0] - V(0, 0, 0.0022)], (0, 1, 0)), tint=1.0)
    # sensor domes: one tall, four small
    m = 26 if s.full else 11
    for x, yy, r, h in ((0.0, -0.290, 0.0125, 0.0880), (-0.0270, -0.284, 0.0074, 0.0790), (0.0270, -0.284, 0.0074, 0.0790), (-0.0410, -0.276, 0.0052, 0.0775), (0.0410, -0.276, 0.0052, 0.0775)):
        s.lathe((x, yy, 0.0735), (0, 0, 1), [(0, r * 1.20, "METAL"), (0.0022, r * 1.15, "RIBS"), (0.0030, r * 0.92, "METAL"), (h - 0.0750, r * 0.92, "RIBS"), (h - 0.0745, r * 1.02, "METAL"), (h - 0.0735, r * 1.02, "METAL")], n=m, tint=0.8)
        prof = [(r * math.sin(e), r * math.cos(e)) for e in np.linspace(0, 1.45, 6 if s.full else 5)]
        with s.painted(COAT):
            revolve(s, (x, yy, h), (0, 0, 1), prof, n=m if s.full else 24, size=0.3, parts=4 if r > 0.01 and s.full else 2, up=(1, 0, 0), busy=0.0, bend=1 if s.full else 3)
    s.mast((0.016, -0.345, 0.0740), 0.030)
    s.mast((-0.019, -0.350, 0.0740), 0.022)


def stalk(s):
    """Raked mast on a lit block, with a pale inlay and a flat cross head. Its tip stays dark."""
    a = np.array([(0.074, -0.326, 0.0600), (0.110, -0.338, 0.0480), (0.110, -0.394, 0.0440), (0.074, -0.394, 0.0600)])
    b = np.array([(0.090, -0.346, 0.0850), (0.116, -0.356, 0.0730), (0.118, -0.408, 0.0710), (0.092, -0.408, 0.0850)])
    loft(s, [a, b], closed=True, look=lambda i, j: dict(size=0.045, busy=0.6, coat=DARK if i in (0, 2) else PLATE), along=(0, 1, 0))
    face(s, out(b, (0, 0, 1)), size=0.05, busy=0.6)
    for i in (0, 1, 3):
        rows(s, a, b, i, 0.25, 0.48, "WIN")
        rows(s, a, b, i, 0.58, 0.80, "WINB")
    # foot that ties the block down to the citadel
    s.box((0.094, -0.352, 0.0400), (0.030, 0.050, 0.0160), SECOND, taper=0.05)
    p, q = V(0.1040, -0.364, 0.0740), V(0.1420, -0.386, 0.1090)
    d = unit(q - p)
    x = unit(np.cross(d, unit(V(-0.6, 0, 0.8))))
    z = np.cross(x, d)
    r = lambda c, w, h: np.array([c + x * i * w / 2 + z * k * h / 2 for i, k in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    R = [r(p, 0.0240, 0.0120), r(lerp(p, q, 0.45), 0.0165, 0.0100), r(q, 0.0120, 0.0080)]
    loft(s, R, closed=True, look=lambda i, j: dict(size=0.05, busy=0.3), along=tuple(d))
    for sg, i in ((1, 2), (-1, 0)):
        k = [lerp(R[0][i], R[2][i], t) for t in (0.10, 0.92)] + [lerp(R[0][(i + 1) % 4], R[2][(i + 1) % 4], t) for t in (0.92, 0.10)]
        m = np.mean(k, 0)
        w = [m + (v - m) * V(1, 1, 1) * 1.0 for v in k]
        w = [lerp(w[0], w[3], 0.28), lerp(w[1], w[2], 0.28), lerp(w[2], w[1], 0.28), lerp(w[3], w[0], 0.28)]
        with s.painted(COAT):
            panel(s, out(np.array(w) + z * sg * 0.0009, z * sg), along=tuple(d), tint=1.05)
    H = lambda y, k: np.array([(0.1375 + a_ * k, y, 0.1080 + b_ * k) for a_, b_ in ((-0.0090, -0.0045), (0.0130, 0.0070), (0.0085, 0.0135), (-0.0135, 0.0025))])
    R = [H(-0.346, 0.80), H(-0.352, 1.0), H(-0.406, 1.0), H(-0.412, 0.80)]
    loft(s, R, closed=True, look=lambda i, j: dict(size=0.05, busy=0.2, coat=COAT if i == 2 else PLATE), along=(0, 1, 0))
    for r_, w in ((R[0], 1), (R[-1], -1)):
        panel(s, out(r_, (0, w, 0)), tint=0.55, along=(1, 0, 0))
    # tail spikes under the stalks
    g = [np.array([(0.128, -0.326, 0.0290), (0.158, -0.298, 0.0110), (0.150, -0.338, 0.0030), (0.118, -0.348, 0.0090)]), np.array([(0.1220, -0.420, 0.0145), (0.1265, -0.422, 0.0120), (0.1255, -0.422, 0.0095), (0.1205, -0.420, 0.0105)])]
    h = [np.array([(0.100, -0.350, 0.0440), (0.132, -0.336, 0.0300), (0.126, -0.352, 0.0230), (0.096, -0.360, 0.0350)]), np.array([(0.1100, -0.414, 0.0330), (0.1140, -0.416, 0.0310), (0.1130, -0.416, 0.0290), (0.1090, -0.414, 0.0300)])]
    for g in (g, h):
        loft(s, g, closed=True, look=lambda i, j: dict(size=0.06, busy=0.3, coat=COAT if i == 0 else PLATE), along=(0, 1, 0))
        panel(s, out(g[1], (0, -1, 0)), tint=0.5)


# -- wings and keel -----------------------------------------------------------------


def wing(s):
    """Swept stabiliser: dark inlay above, lit leading edge, a step, then a narrow blade."""
    rib = lambda x, z, y0, y1, t: np.array([(x, y0, z), (x, y1, z), (x, y1, z - t), (x, y0, z - t)])
    # the root sits behind the end of the shelf, as at Rabaan, Vaiken and on the flagship
    A = [rib(0.112, -0.004, -0.290, -0.400, 0.0180), rib(0.160, -0.013, -0.338, -0.432, 0.0160), rib(0.216, -0.045, -0.430, -0.514, 0.0130)]
    B = [rib(0.2145, -0.0455, -0.448, -0.504, 0.0105), rib(0.286, -0.0935, -0.546, -0.592, 0.0075)]
    for R, big in ((A, True), (B, False)):
        loft(s, R, closed=True, look=lambda i, j: dict(size=0.08, busy=0.35, coat=COAT if i == 0 else PLATE, tint=0.90 if i == 0 else 0.95) if i in (0, 2) else dict(size=0.07, busy=0.3, coat=DARK), along=(0, 1, 0))
        for j, (a, b) in enumerate(zip(R, R[1:])):
            # leading and trailing edges: a slot of windows between two lips
            for i, w in ((3, 1), (1, -1)):
                p, q, r_, t_ = (a[0], b[0], b[3], a[3]) if i == 3 else (a[1], b[1], b[2], a[2])
                d = unit(q - p)
                n = unit(np.cross(d, V(0, 0, 1))) * V(1, 1, 0)
                n = n if n[1] * w > 0 else -n
                k = max(1, int(np.linalg.norm(q - p) / 0.045)) if s.full else 1
                for m in range(k):
                    f, g = (m + 0.05) / k, (m + 0.95) / k
                    e = np.array([lerp(p, q, f), lerp(p, q, g), lerp(t_, r_, g), lerp(t_, r_, f)])
                    e = np.array([lerp(e[0], e[3], 0.26), lerp(e[1], e[2], 0.26), lerp(e[1], e[2], 0.78), lerp(e[0], e[3], 0.78)]) + n * 0.0008
                    if i == 3 or m % 2 == 0:
                        strip_on(s, e, n, "WINB")
                for v in (0.0, 0.86) if s.full else ():
                    e = [lerp(p, t_, v), lerp(q, r_, v), lerp(q, r_, v + 0.14), lerp(p, t_, v + 0.14)]
                    e = np.array(e)
                    o = e + n * 0.0026
                    with s.painted(COAT):
                        panel(s, out(o, n), tint=0.9, along=d)
                    panel(s, out([e[0], e[1], o[1], o[0]], (0, 0, 1)), tint=0.95, along=d)
                    panel(s, out([e[3], e[2], o[2], o[3]], (0, 0, -1)), tint=0.4, along=d)
            # dark sunken field on top
            top = Patch(s, out([a[0], a[1], b[1], b[0]], (0, 0, 1)), along=(0, 1, 0))
            c = np.array([a[0], a[1], b[1], b[0]])
            m = c.mean(0)
            g = lambda u, v: lerp(lerp(c[0], c[1], v), lerp(c[3], c[2], v), u)
            u0, u1 = (0.22, 0.97) if j == 0 and big else (0.06, 0.80) if big else (0.12, 0.70)
            f = [g(u0, 0.24), g(u0, 0.70), g(u1, 0.76 if not big else 0.62), g(u1, 0.30)]
            with s.painted(DECK):
                q = Patch(s, out(np.array(f) + top.n * 0.0014, top.n), along=(0, 1, 0))
                plated(s, q, size=0.06, busy=0.6, tint=0.85)
    # step between the two lengths, and the tip
    panel(s, out(A[-1], (1, 0, 0)), tint=0.8)
    panel(s, out(B[-1], (1, 0, 0)), tint=0.8)
    # root fairing where the wing leaves the hull
    s.box((0.118, -0.352, -0.0030), (0.022, 0.066, 0.0060), SECOND, taper=0.25)
    s.lamp((0.2850, -0.560, -0.0920), up=(0.6, 0, 0.8), kind="marker", size=0.0012)


def keel(s):
    """Deep angular keel: one broad clean plane a side, with a sunken field of windows."""
    rows_ = ((0.262, 0.006, -0.0365, 0.002, -0.0400), (-0.060, 0.082, -0.0365, 0.010, -0.1140), (-0.196, 0.112, -0.0365, 0.014, -0.1480), (-0.225, 0.112, -0.0365, 0.014, -0.1440), (-0.345, 0.092, -0.0365, 0.030, -0.0460))
    R = [np.array([(hw, y, a), (f, y, b), (0, y, b)]) for y, hw, a, f, b in rows_]
    loft(s, R, look=lambda i, j: dict(size=0.13 if j < 2 else 0.06, busy=0.35, tint=0.95) if i == 0 else dict(size=0.08, busy=0.8, tint=0.85), along=(0, 1, 0))
    r = R[0]
    panel(s, out([*r, (0, r[0][1], r[0][2])], (0, 1, 0)), tint=0.8)
    # window field, as on the ship at Vaiken
    a, b = R[1], R[2]
    g = lambda u, v: lerp(lerp(a[0], b[0], u), lerp(a[1], b[1], u), v)
    c = np.array([g(0.02, 0.22), g(0.60, 0.22), g(0.60, 0.50), g(0.02, 0.50)])
    n = newell(c)
    n = n if n[0] > 0 else -n
    k = 5 if s.full else 2
    for i in range(k):
        q = np.array([lerp(c[0], c[3], (i + 0.08) / k), lerp(c[1], c[2], (i + 0.08) / k), lerp(c[1], c[2], (i + 0.92) / k), lerp(c[0], c[3], (i + 0.92) / k)]) + n * 0.0010
        strip_on(s, q, n, "WIN" if i % 3 != 1 else "PIPES")
    m = c.mean(0)
    for i in range(4):  # frame round it
        p, q = c[i], c[(i + 1) % 4]
        e = [p, q, m + (q - m) * 1.10, m + (p - m) * 1.10]
        f = [v + n * 0.0026 for v in e]
        with s.painted(COAT):
            panel(s, out(f, n), tint=0.85, along=q - p)
        panel(s, out([e[0], e[1], f[1], f[0]], m - (p + q) / 2), tint=0.4, along=q - p)
        panel(s, out([e[3], e[2], f[2], f[3]], (p + q) / 2 - m), tint=0.9, along=q - p)
    if s.full:
        for u, v, l, w in ((0.80, 0.34, 0.026, 0.016), (0.30, 0.74, 0.034, 0.014), (0.86, 0.72, 0.018, 0.012)):
            with s.at(g(u, v), x=unit(np.cross((0, 1, 0), n)), z=n):
                s.box((0, 0, -0.0002), (w, l, 0.0020), SECOND, taper=0.1)
    s.lamp((0.012, -0.200, -0.1470), up=(0, 0, -1), kind="marker", size=0.0013)


# -- drives ------------------------------------------------------------------------


def stern(s):
    """Dark machinery wall with a shallow arch of four small drives over two large ones."""
    A = np.array([(0, -0.340, -0.0740), (0.104, -0.340, -0.0740), (0.104, -0.340, 0.0560), (0, -0.340, 0.0600)])
    B = np.array([(0, -0.388, -0.0660), (0.084, -0.388, -0.0660), (0.084, -0.388, 0.0500), (0, -0.388, 0.0530)])
    with s.painted(DARK):
        loft(s, [A, B], look=lambda i, j: dict(size=0.045, busy=1.4) if i != 3 else None, along=(0, 1, 0))
    q = out(B, (0, -1, 0))
    s.add(q, s.patch_uv("G1", 0.084, 0.12, np.clip(np.stack([q[:, 0] / 0.084, (q[:, 2] + 0.066) / 0.12], 1), 0, 1)), tint=0.6)
    if s.full:
        s.greeble(q, 110, size=(0.004, 0.014), height=(0.002, 0.010), tiles=MECH + SECOND, margin=0.002)
    for z in (-0.0100, -0.0140, -0.0180):  # louvres over the big drives
        s.box((0.042, -0.392, z), (0.070, 0.018, 0.0020), "METAL", taper=0.0, tint=0.9)
    rows(s, A, B, 1, 0.2, 0.8, "PIPES")
    for (x, y, z), r, p in (((0.0690, -0.424, 0.0120), 0.0165, 0.75), ((0.0240, -0.430, 0.0300), 0.0165, 0.75), ((0.0480, -0.436, -0.0500), 0.0265, 1.2)):
        n = (34 if r > 0.02 else 24) if s.full else (15 if r > 0.02 else 10)
        a, d = V(x, -0.372, z), V(0, -1, 0)
        L = -0.372 - y - r * 0.42
        s.lathe(a, d, [(0, r * 1.05, "METAL"), (L * 0.35, r * 1.16, "RIBS"), (L * 0.38, r * 1.24, "METAL"), (L * 0.62, r * 1.24, "METAL"), (L * 0.65, r * 1.12, "METAL"), (L, r * 1.12, "RIBS")], n=n, tint=0.75)
        if s.full:  # square cooling blocks round the collar
            m = 12 if r > 0.02 else 8
            for k in range(m):
                t = 2 * math.pi * (k + 0.5) / m
                e = V(math.cos(t), 0, math.sin(t))
                with s.at(a + d * L * 0.5 + e * r * 1.235, x=np.cross(d, e), y=d, z=e):
                    s.box((0, 0, 0), (r * 0.30, L * 0.22, r * 0.10), SECOND, taper=0.1)
        s.engine((x, y, z), r, r * 1.6, n=n, hole=0.30, plume=0.7 if r < 0.02 else 1.0, power=p, collar="METAL")
        s.box((x, -0.380, z + r * 1.18 - 0.002), (r * 0.7, 0.026, r * 0.34), "METAL", taper=0.1, tint=0.7)
    for y, z in ((-0.366, -0.030), (-0.366, 0.044)):
        s.lamp((0.095, y, z), up=(1, 0, 0), kind="marker", size=0.0010)
