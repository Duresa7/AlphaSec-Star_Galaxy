"""Interdictor-class cruiser, following the Leviathan in KOTOR.

Form from shapes/interdictor.py. A smooth crown of dark brushed steel with very few seams
rides over a deep open gap. Pale segmented rims run along both lips, the core sits far back
inside with dense lights, and a slab tower that leans aft carries two thin blades under its cab.
"""

import math

import numpy as np

from kit import COAT, MECH, SECOND, Ship, V, newell, smooth_interp, unit
from plating import Patch, Skin, edge, face, lightbar, loft, panel, plated, revolve, trench


def path(*rows):
    """Smooth value along the ship through (y, value) rows, held at both ends."""
    ys, vs = (np.array(x, float) for x in zip(*sorted(rows)))
    return lambda y: float(smooth_interp(np.array([np.clip(y, ys[0], ys[-1])]), ys, vs)[0])


# upper hull: half width, crown height and rim height along the ship
W = path((0.500, 0.0015), (0.485, 0.012), (0.44, 0.036), (0.36, 0.067), (0.24, 0.102), (0.08, 0.132), (-0.10, 0.149), (-0.27, 0.155), (-0.40, 0.148), (-0.465, 0.130), (-0.495, 0.090))
CROWN = path((0.500, -0.029), (0.45, -0.012), (0.40, 0.003), (0.365, 0.011), (0.33, 0.012), (0.27, 0.016), (0.16, 0.026), (0.04, 0.036), (-0.10, 0.042), (-0.26, 0.040), (-0.40, 0.026), (-0.495, 0.004))
EDGE = path((0.500, -0.031), (0.40, -0.022), (0.25, -0.008), (0.08, 0.002), (-0.10, 0.004), (-0.28, -0.002), (-0.42, -0.012), (-0.495, -0.020))
# lower jaw: a shallower, shorter spoon
JW = path((0.310, 0.001), (0.302, 0.012), (0.27, 0.038), (0.22, 0.064), (0.12, 0.094), (-0.02, 0.118), (-0.20, 0.134), (-0.36, 0.134), (-0.46, 0.112), (-0.495, 0.080))
JE = path((0.310, -0.062), (0.28, -0.071), (0.20, -0.082), (0.05, -0.084), (-0.12, -0.070), (-0.28, -0.050), (-0.42, -0.033), (-0.495, -0.024))
JB = path((0.310, -0.0635), (0.28, -0.077), (0.18, -0.098), (0.02, -0.101), (-0.16, -0.086), (-0.32, -0.062), (-0.44, -0.046), (-0.495, -0.032))
STERN = -0.468  # the hull stops short of the drives, so nothing crosses their mouths
DARK = "S0"


def build():
    s = Ship("interdictor_cruiser", "interdictor", seed=31, engine=(0.90, 0.96, 1.0))
    s.cool, s.trim = 0.30, 0.25
    if s.light:
        s.plate_scale, s.bend_scale = 2.2, 2.4
    crown_spine(s)
    foredeck(s)
    tower(s)
    cab(s)
    core(s)
    drives(s)
    with s.mirrored():
        crown(s)
        rim(s)
        nose_bevel(s)
        jaw(s)
        crossbar(s)
    return s


def out(q, want):
    q = np.array(q, float)
    return q if newell(q).dot(V(want)) > 0 else q[::-1]


def lerp(a, b, t):
    return a + (b - a) * t


# -- upper hull ----------------------------------------------------------------


def top(u, y):
    """The crown. u runs from the starboard rim over the ridge to port, 0 to 1."""
    a = u * math.pi
    return V(W(y) * math.copysign(abs(math.cos(a)) ** 0.85, math.cos(a)), y, EDGE(y) + 0.0035 + (CROWN(y) - EDGE(y) - 0.0035) * math.sin(a) ** 1.35)


BANDS = (0.490, 0.363, 0.150, -0.075, -0.285, STERN)


def crown(s):
    """Two broad sweeps of steel a side, broken only where the game ship shows a seam."""
    for n, (f, b) in enumerate(zip(BANDS, BANDS[1:])):
        skin = Skin(s, lambda a, v: top(0.40 * a, lerp(f, b, v)), (0.016, 0.026), (0, (f + b) / 2, -0.1), res=(40, 20))
        cuts = [((0.0, 0.52), (0.55, 0.45)), ((0.55, 0.0), (0.55, 1.0))] if 0 < n < 4 else [((0.5, 0.0), (0.5, 1.0))]
        plated(s, skin, cuts, size=0.15 if n else 0.10, busy=0.10 if n else 0.25, tint=0.98 if n else 1.05)
    if s.full:  # vents in short rows behind the nose, as in the pursuit shot
        for k in range(5):
            y = 0.330 - 0.012 * k
            p = top(0.27, y)
            z = unit(np.cross(top(0.27, y + 0.01) - p, top(0.26, y) - p))
            z = z if z[2] > 0 else -z
            with s.at(p, x=np.cross((0, 1, 0), z), z=z):
                s.box((0, 0, -0.0003), (0.0100, 0.0052, 0.0013), "GRILLE", taper=0.1, tint=0.5)
    for y, u in ((0.255, 0.20), (0.095, 0.16), (-0.030, 0.15), (-0.165, 0.15), (-0.300, 0.15), (-0.400, 0.20)):
        p = top(u, y)
        z = unit(np.cross(top(u, y + 0.01) - p, top(u - 0.01, y) - p))
        s.turret(p, up=z if z[2] > 0 else -z, s=0.70)


def crown_spine(s):
    for n, (f, b) in enumerate(zip(BANDS, BANDS[1:])):
        skin = Skin(s, lambda a, v: top(0.40 + 0.20 * a, lerp(f, b, v)), (0.016, 0.026), (0, (f + b) / 2, -0.1), res=(24, 20))
        plated(s, skin, size=0.17, busy=0.15, tint=1.04)
    # solid tip
    ring = lambda y, k: np.array([top(u, y) * V(k, 1, 1) for u in np.linspace(0, 1, 9)] + [(-W(y) * k * 0.6, y, EDGE(y) - 0.0015), (W(y) * k * 0.6, y, EDGE(y) - 0.0015)])
    r0, r1 = ring(0.490, 1.0), ring(0.4995, 1.0)
    for i in range(len(r0)):
        j = (i + 1) % len(r0)
        q = np.array([r0[i], r0[j], r1[j], r1[i]])
        panel(s, out(q, q.mean(0) - V(0, q.mean(0)[1], EDGE(0.49) - 0.001)), tint=1.0, along=(0, 1, 0))
    panel(s, out(r1, (0, 1, 0)), tint=1.0, along=(1, 0, 0))


def outward(f, y):
    """Direction out of the side of an outline."""
    return unit(V(1, -(f(y + 0.004) - f(y - 0.004)) / 0.008, 0))


def rim(s):
    """Upper lip: a lit seam under the crown, a pale segmented band, then the dark return."""
    n = 17 if s.full else 10
    ys = np.concatenate([[0.492, 0.465], np.linspace(0.425, STERN, n - 1)])
    band = lambda y: 0.0165 * min(1.0, W(y) / 0.05)
    for i, (f, b) in enumerate(zip(ys, ys[1:])):
        P = lambda y, d, z: V(W(y), y, EDGE(y) + z) - outward(W, y) * V(1, 1, 0) * d
        hf, hb = band(f), band(b)
        side = unit(outward(W, f) + outward(W, b))
        lit = f < 0.30 and s.rng.random() < 0.55
        if W(b) > 0.02:
            trench(s, P(b, 0.0045, 0.0032), P(f, 0.0045, 0.0032), P(f, 0.0045, -0.0014), P(b, 0.0045, -0.0014), side, 0.0045, windows=1.0 if lit else 0.0, busy=0.8, buttress=0.03)
        panel(s, out([P(f, -0.0014, -0.0014), P(b, -0.0014, -0.0014), P(b, 0.0045, -0.0014), P(f, 0.0045, -0.0014)], (0, 0, 1)), tint=0.9, along=(0, 1, 0))
        with s.painted():
            q = out([P(f, -0.0014, -0.0014), P(b, -0.0014, -0.0014), P(b, 0.0022, -hb), P(f, 0.0022, -hf)], side)
            plated(s, Patch(s, q, along=(0, 1, 0)), size=0.09, busy=0.0, tint=1.0 + s.rng.normal(0, 0.03))
        # return under the lip, then a wall of machinery up into the cavity
        d = lambda y: min(0.42 * W(y), 0.024)
        panel(s, out([P(f, 0.0022, -hf), P(b, 0.0022, -hb), P(b, d(b), -hb * 1.02), P(f, d(f), -hf * 1.02)], (0, 0, -1)), tint=0.6, along=(0, 1, 0))
        if W(b) > 0.05:
            q = out([P(f, d(f), -hf * 1.02), P(b, d(b), -hb * 1.02), P(b, d(b), -0.001), P(f, d(f), -0.001)], -side)
            s.add(q, s.patch_uv("G0", 0.03, 0.016, ((0, 1), (1, 1), (1, 0), (0, 0))), tint=0.7)
    for y in (0.30, 0.16, 0.02, -0.12, -0.26, -0.39):
        s.lamp(V(W(y), y, EDGE(y) - 0.009) + outward(W, y) * 0.0016, up=tuple(outward(W, y)), kind="marker", size=0.0010)


def nose_bevel(s):
    """Two flat facets under the nose that kick up sharply to the point."""
    rows = []
    for y, f, d, k in ((0.494, 0.55, 0.0020, 0.1), (0.440, 0.45, 0.0190, 0.9), (0.385, 0.40, 0.0290, 1.0), (0.300, 0.55, 0.0240, 1.0)):
        z = EDGE(y) - 0.0165 * min(1.0, W(y) / 0.05)
        rows.append([(W(y) - 0.002, y, z + 0.0005), (W(y) * f, y, EDGE(y) - d * (1.0 if y > 0.3 else 0.9)), (0, y, EDGE(y) - d * (1.0 if y > 0.3 else 0.9) - 0.0006)])
    loft(s, rows, look=lambda i, j: dict(size=0.09, busy=0.4, tint=0.92, cuts=()), along=(0, 1, 0))
    r = rows[-1]
    q = [r[0], r[1], r[2], (0, r[2][1], EDGE(0.30) - 0.004), (r[0][0], r[0][1], EDGE(0.30) - 0.004)]
    q = out(q, (0, -1, 0))
    s.add(q, s.patch_uv("G0", 0.09, 0.03, np.clip(np.stack([q[:, 0] / 0.09, (q[:, 2] - q[:, 2].min()) / 0.03], 1), 0, 1)), tint=0.5)
    # roof of the open gap
    for f, b in ((0.300, 0.110), (0.110, -0.120), (-0.120, STERN)):
        x = lambda y: W(y) - min(0.42 * W(y), 0.024)
        skin = Skin(s, lambda a, v: V(x(lerp(f, b, v)) * (1 - a), lerp(f, b, v), EDGE(lerp(f, b, v)) - 0.0030 + 0.006 * math.sin(a * math.pi / 2)), (0.05, 0.05), (0, (f + b) / 2, 1.0), res=(20, 20))
        with s.painted(DARK):
            plated(s, skin, size=0.075, busy=0.8, tint=0.75)


# -- lower jaw -----------------------------------------------------------------


def jaw(s):
    """Thin lower lip: smooth outside, pale rim, and a plated dish that you can see into."""
    ys = (0.306, 0.200, 0.060, -0.090, -0.250, STERN)
    low = lambda a, y: V(JW(y) * math.cos(a) ** 0.8 if a < math.pi / 2 - 1e-6 else 0.0, y, JE(y) - (JE(y) - JB(y)) * math.sin(a) ** 1.1)
    lipw = lambda y: min(0.40 * JW(y), 0.0200)
    rise = lambda y: 0.0100 * min(1.0, JW(y) / 0.06)
    inx = lambda y: JW(y) - lipw(y)
    dish = lambda a, y: V(inx(y) * math.cos(a) ** 0.7 if a < math.pi / 2 - 1e-6 else 0.0, y, JE(y) + rise(y) * 0.45 - (JE(y) + rise(y) * 0.45 - JB(y) - 0.0055) * math.sin(a) ** 0.9)
    for n, (f, b) in enumerate(zip(ys, ys[1:])):
        skin = Skin(s, lambda a, v: low(math.pi / 2 * a, lerp(f, b, v)), (0.018, 0.028), (0, (f + b) / 2, 0.1), res=(40, 20))
        plated(s, skin, [((0.62, 0.0), (0.62, 1.0))], size=0.15, busy=0.15, tint=0.95)
        skin = Skin(s, lambda a, v: dish(math.pi / 2 * a, lerp(f, b, v)), (0.026, 0.04), (0, (f + b) / 2, -1.0), res=(30, 16))
        with s.painted(DARK if n % 2 else s.coat):
            plated(s, skin, size=0.060, busy=1.6, tint=0.72)
    n = 17 if s.full else 10
    ys = np.concatenate([[0.3085, 0.298], np.linspace(0.278, STERN, n - 1)])
    for i, (f, b) in enumerate(zip(ys, ys[1:])):
        o = lambda y: outward(JW, y) if y < 0.30 else unit(V(1, 1, 0))
        P = lambda y, t, z: V(JW(y), y, JE(y) + z) - V(o(y)[0], o(y)[1], 0) * min(t, 0.9) * lipw(y)
        side = unit(o(f) + o(b))
        h = lambda y, k: rise(y) * k
        with s.painted():  # outer pale bevel, a dark lit groove, then a second lip
            q = out([P(f, -0.03, 0.0004), P(b, -0.03, 0.0004), P(b, 0.42, h(b, 0.75)), P(f, 0.42, h(f, 0.75))], side + V(0, 0, 0.6))
            plated(s, Patch(s, q, along=(0, 1, 0)), size=0.09, busy=0.0, tint=1.02 + s.rng.normal(0, 0.03))
            panel(s, out([P(f, 0.66, h(f, 1.0)), P(b, 0.66, h(b, 1.0)), P(b, 1.0, h(b, 0.95)), P(f, 1.0, h(f, 0.95))], (0, 0, 1)), tint=0.95, along=(0, 1, 0))
        panel(s, out([P(f, 0.42, h(f, 0.75)), P(b, 0.42, h(b, 0.75)), P(b, 0.42, h(b, 0.35)), P(f, 0.42, h(f, 0.35))], -side), tint=0.35, along=(0, 1, 0))
        panel(s, out([P(f, 0.42, h(f, 0.35)), P(b, 0.42, h(b, 0.35)), P(b, 0.66, h(b, 0.35)), P(f, 0.66, h(f, 0.35))], (0, 0, 1)), tint=0.35, along=(0, 1, 0))
        if JW(b) > 0.03:
            lit = s.rng.random() < 0.5
            s.strip(P(b, 0.66, h(b, 1.0)), P(f, 0.66, h(f, 1.0)), P(f, 0.66, h(f, 0.35)), P(b, 0.66, h(b, 0.35)), "WINB" if lit else "TRENCH")
            # wall down into the dish
            q = out([P(f, 1.0, h(f, 0.95)), P(b, 1.0, h(b, 0.95)), P(b, 1.0, h(b, 0.42)), P(f, 1.0, h(f, 0.42))], -side)
            s.add(q, s.patch_uv("G1", 0.03, 0.01, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.6)
    for y in (0.22, 0.10, -0.03, -0.16, -0.29):
        p = V(JW(y) - lipw(y) * 0.86, y, JE(y) + rise(y) * 0.96)
        s.ballgun(p, up=(0, 0, 1), fwd=(1, 0.4, 0), s=0.7)


CW = path((0.246, 0.001), (0.240, 0.026), (0.215, 0.050), (0.150, 0.077), (0.050, 0.100), (-0.050, 0.114), (-0.300, 0.127), (STERN, 0.112))
CM = path((0.246, -0.0150), (0.150, -0.0170), (-0.050, -0.0190), (-0.300, -0.0210), (STERN, -0.0240))
CB = path((0.246, -0.0165), (0.200, -0.0330), (0.150, -0.0470), (0.050, -0.0630), (-0.100, -0.0660), (-0.300, -0.0560), (STERN, -0.0400))


def belly(a, y):
    """The inner hull: round from its waterline down to the keel, and up out of sight. a in radians."""
    z = CM(y) - (CM(y) - CB(y)) * math.sin(a) if a > 0 else CM(y) - (0.004 - CM(y)) * math.sin(a)
    return V(CW(y) * abs(math.cos(a)) ** 0.85 if a < math.pi / 2 - 1e-6 else 0.0, y, z)


def core(s):
    """A smooth, dark, rounded inner hull far back in the gap, with lit decks along its waist."""
    ys = (0.246, 0.130, 0.000, -0.150, -0.310, STERN)
    with s.mirrored():
        for f, b in zip(ys, ys[1:]):
            skin = Skin(s, lambda a, v: belly(lerp(-0.9, math.pi / 2, a), lerp(f, b, v)), (0.020, 0.030), (0, (f + b) / 2, CM((f + b) / 2)), res=(40, 20))
            plated(s, skin, size=0.14, busy=0.15, tint=0.62)
        rows = ((0.10, 0.22), (0.34, 0.44)) if s.full else ((0.10, 0.34),)
        k = 16 if s.full else 7
        for i in range(k):
            f, b = lerp(0.130, STERN + 0.01, i / k), lerp(0.130, STERN + 0.01, (i + 1) / k)
            for a0, a1 in rows:
                if s.rng.random() < 0.15:
                    continue
                n = unit(V(1, 0, 0) - V(0, 1, 0) * (CW(f) - CW(b)) / (f - b))
                P = lambda a, y: belly(a, y) + n * 0.0012
                s.strip(P(a0, b), P(a0, f), P(a1, f), P(a1, b), "WIN")


# -- decks and tower -----------------------------------------------------------


def foredeck(s):
    """Two low arrowhead terraces that lead up to the tower, with a few lit steps."""
    A = [(0.0, 0.130), (0.062, -0.085), (0.082, -0.220), (0.076, -0.300), (0.052, -0.332), (-0.052, -0.332), (-0.076, -0.300), (-0.082, -0.220), (-0.062, -0.085)]
    B = [(0.0, 0.030), (0.040, -0.110), (0.054, -0.225), (0.052, -0.296), (0.044, -0.318), (-0.044, -0.318), (-0.052, -0.296), (-0.054, -0.225), (-0.040, -0.110)]
    slope_a = (0.0412, 0, -0.030)
    slope_b = (0.0492, 0, -0.012)
    t, _ = edge(s, ccw(A), slope_a, 0.0100, lips=0.0030, inset=0.0065, windows=0.40, busy=0.7, buttress=0.035)
    face(s, t, [((0.0, 0.13), (0.0, -0.4))], size=0.12, busy=0.25, tint=0.98)
    t, _ = edge(s, ccw(B), slope_b, 0.0360, lips=0.0026, inset=0.0055, windows=0.60, busy=0.7, buttress=0.03)
    face(s, t, [((0.0, 0.03), (0.0, -0.35))], size=0.10, busy=0.4, tint=1.04)
    with s.mirrored():
        for x, y in ((0.040, -0.215), (0.045, -0.245)):
            s.turret((x, y, slope_b[0] + slope_b[2] * y), s=0.62)


def ccw(p):
    p = np.asarray(p, float)
    q = np.roll(p, -1, 0)
    return p if (p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum() > 0 else p[::-1]


# The tower is a slab of one width that leans aft. Its shape in profile was read off the
# cockpit and Taris frames: one straight front, and a rear edge that hangs out over its foot.
SIDE = 0.0235
FOOT, ROOF = 0.0600, 0.1430
KINK = 0.0900


def fore(z):
    return -0.122 - 1.54 * (z - FOOT)


def aft(z):
    return float(np.interp(z, (0.044, 0.052, KINK), (-0.252, -0.262, -0.314)))


def tower(s):
    """Leaning slab with a pale front, flush plated sides and a few long lit slots."""
    slots = [(0.0655, 0.0688, 0.034, 0.016), (0.0722, 0.0757, 0.030, 0.014), (0.0965, 0.1010, 0.040, 0.010)]
    S = lambda y, z, d=0.0: V(SIDE - d, y, z)
    with s.mirrored():
        marks = [FOOT] + [z for a in slots for z in a[:2]] + [ROOF]
        for z0, z1 in zip(marks[::2], marks[1::2]):  # the solid bands
            q = [S(fore(z0), z0), S(aft(z0), z0)] + ([S(aft(KINK), KINK)] if z0 < KINK < z1 else []) + [S(aft(z1), z1), S(fore(z1), z1)]
            tall = z1 - z0 > 0.012
            cuts = [(S(-0.205, 0.0), S(-0.205, 0.2)), (S(-0.262, 0.0), S(-0.262, 0.2))] if tall else []
            face(s, out(q, (1, 0, 0)), cuts, size=0.16, busy=0.35 if tall else 0.0, tint=1.22)
        for z0, z1, m, n in slots:
            y0, y1 = lambda z: fore(z) - m, lambda z: aft(z) + n
            for q in ([S(fore(z0), z0), S(y0(z0), z0), S(y0(z1), z1), S(fore(z1), z1)], [S(y1(z0), z0), S(aft(z0), z0), S(aft(z1), z1), S(y1(z1), z1)]):
                face(s, out(q, (1, 0, 0)), size=0.2, busy=0.0, tint=1.22)
            d = 0.0042
            trench(s, S(y1(z1), z1, d), S(y0(z1), z1, d), S(y0(z0), z0, d), S(y1(z0), z0, d), V(1, 0, 0), d, windows=1.0, busy=0.5, buttress=0.05)
            for z, up in ((z0, 1), (z1, -1)):
                panel(s, out([S(y0(z), z), S(y1(z), z), S(y1(z), z, d), S(y0(z), z, d)], (0, 0, up)), tint=0.8 if up > 0 else 0.4, along=(0, 1, 0))
            for y, w in ((y0, -1), (y1, 1)):
                panel(s, out([S(y(z0), z0), S(y(z1), z1), S(y(z1), z1, d), S(y(z0), z0, d)], (0, w, 0)), tint=0.6, along=(0, 0, 1))
        # a set-back lit storey between the slab and the deck
        d = 0.0022
        z0, z1 = 0.0470, FOOT
        trench(s, S(aft(z1) + d, z1, d), S(fore(z1) - 0.004, z1, d), S(fore(z1) - 0.004, z0, d), S(aft(z0) + d, z0, d), V(1, 0, 0), d, windows=1.0, busy=0.6, buttress=0.03)
        # shoulder where the rear edge reaches furthest out
        s.box((0.0125, -0.3150, 0.0970), (0.0215, 0.0050, 0.0130), "METAL", taper=0.15, tint=1.0)
        s.box((0.0320, -0.300, 0.0515), (0.0100, 0.0360, 0.0050), "METAL", taper=0.3)
    A, B = lambda z, k=1.0: V(-SIDE * k, fore(z), z), lambda z, k=1.0: V(SIDE * k, fore(z), z)
    seam = 0.1130
    with s.painted():  # the front catches the light: one long pale plate, then a darker panelled one
        face(s, out([A(FOOT), B(FOOT), B(seam), A(seam)], (0, 1, 1)), size=0.4, along=(0, -1, 1), busy=0.0)
    f = face(s, out([A(seam), B(seam), B(ROOF), A(ROOF)], (0, 1, 1)), size=0.4, along=(0, -1, 1), busy=0.0, tint=0.95)
    for z0, z1 in ((0.1165, 0.1235), (0.1265, 0.1325), (0.1350, 0.1395)):
        for k in range(4):
            x0, x1 = -0.0185 + 0.0095 * k, -0.0185 + 0.0095 * k + 0.0080
            q = np.array([(x0, fore(z1), z1), (x1, fore(z1), z1), (x1, fore(z0), z0), (x0, fore(z0), z0)]) + f.n * 0.0012
            q = q if newell(q).dot(f.n) < 0 else q[[1, 0, 3, 2]]
            s.strip(*q, "WINB" if s.rng.random() < 0.3 else "TRENCH")
    q = [(-SIDE + 0.002, fore(FOOT) - 0.004, 0.0470), (SIDE - 0.002, fore(FOOT) - 0.004, 0.0470), (SIDE - 0.002, fore(FOOT) - 0.004, FOOT), (-SIDE + 0.002, fore(FOOT) - 0.004, FOOT)]
    s.strip(q[2], q[3], q[0], q[1], "WINB")
    panel(s, out([(-SIDE, fore(FOOT), FOOT), (SIDE, fore(FOOT), FOOT), (SIDE, aft(FOOT), FOOT), (-SIDE, aft(FOOT), FOOT)], (0, 0, -1)), tint=0.35, along=(1, 0, 0))
    for z0, z1 in ((0.0470, KINK), (KINK, ROOF)):
        face(s, out([(-SIDE, aft(z0), z0), (SIDE, aft(z0), z0), (SIDE, aft(z1), z1), (-SIDE, aft(z1), z1)], (0, -1, -0.5)), size=0.05, along=(0, 0, 1), busy=0.6, tint=0.95)
    face(s, out([(-SIDE, fore(ROOF), ROOF), (SIDE, fore(ROOF), ROOF), (SIDE, aft(ROOF), ROOF), (-SIDE, aft(ROOF), ROOF)], (0, 0, 1)), size=0.2, busy=0.0, tint=0.8)
    # low house on the deck behind the slab
    r = lambda k, z: np.array([(0.020 * k, -0.276 + 0.004 * (1 - k) * 8, z), (0.020 * k, -0.322 - 0.004 * (k - 1) * 8, z), (-0.020 * k, -0.322 - 0.004 * (k - 1) * 8, z), (-0.020 * k, -0.276 + 0.004 * (1 - k) * 8, z)])
    loft(s, [r(1.0, 0.0480), r(1.0, 0.0555), r(0.75, 0.0610)], closed=True, look=lambda i, j: dict(size=0.05, busy=0.3), along=(0, 1, 0))
    face(s, out(r(0.75, 0.0610), (0, 0, 1)), size=0.05, busy=0.3)


def crossbar(s):
    """One thin blade a side, wide at the slab and narrow at the tip, with a slot in its edge."""
    o = [(SIDE - 0.004, -0.239), (0.0940, -0.270), (0.0940, -0.300), (SIDE - 0.004, -0.311)]
    x0, x1 = SIDE, 0.0940
    g = lambda a, b: (a - x0 * (b - a) / (x1 - x0), (b - a) / (x1 - x0), 0)
    t, b = edge(s, ccw(o), g(0.1310, 0.1292), g(0.1180, 0.1216), lips=0.0026, inset=0.0036, open_edges=(), windows=0.35, busy=0.5, buttress=0.03)
    face(s, t, size=0.09, busy=0.3)
    face(s, b, size=0.09, busy=0.2, tint=0.95)


def cab(s):
    """The slab's head: a dark slit of glass, a plain sloped cap no wider than the slab, and masts."""
    R = lambda z, w, y0, y1, k=0.005: np.array([(w - k, y0, z), (w, y0 - k * 1.4, z), (w, y1 + k, z), (w - k, y1, z), (-w + k, y1, z), (-w, y1 + k, z), (-w, y0 - k * 1.4, z), (-w + k, y0, z)])
    y0, y1 = fore(ROOF) + 0.002, aft(ROOF) + 0.002
    z0, z1 = ROOF, 0.1490
    lo, hi = R(z0, 0.0205, y0 - 0.005, y1 + 0.003), R(z1, 0.0205, y0 - 0.005, y1 + 0.003)
    for i in range(8):
        j = (i + 1) % 8
        q = np.array([lo[i], lo[j], hi[j], hi[i]])
        m = q.mean(0) - V(0, (y0 + y1) / 2, q.mean(0)[2])
        panel(s, out(q, m), tint=0.22, along=lo[j] - lo[i])
        k = max(1, int(np.linalg.norm(lo[j] - lo[i]) / 0.0055))
        o = unit(np.cross(lo[j] - lo[i], hi[i] - lo[i]))
        o = o if o.dot(m) > 0 else -o
        for n in range(k):
            t0, t1 = (n + 0.10) / k, (n + 0.90) / k
            P = lambda t, v: lerp(lerp(lo[i], lo[j], t), lerp(hi[i], hi[j], t), v) + o * 0.0005
            q = np.array([P(t0, 0.88), P(t1, 0.88), P(t1, 0.24), P(t0, 0.24)])
            q = q if -newell(q).dot(o) > 0 else q[[1, 0, 3, 2]]
            front = q.mean(0)[1] > y0 - 0.02
            s.panes.append((q, 1 if front else 0, 1.0 if front else 0.9 if s.rng.random() < 0.7 else 0.2))
    a, b, c = R(z1, 0.0240, y0 + 0.004, y1 - 0.001), R(0.1530, 0.0240, y0 + 0.003, y1 - 0.001), R(0.1620, 0.0195, y0 - 0.016, y1 + 0.007)
    panel(s, out(a, (0, 0, -1)), tint=0.35, along=(1, 0, 0))
    loft(s, [a, b, c], closed=True, look=lambda i, j: dict(size=0.06, busy=0.1, coat=COAT if j == 0 else s.coat), along=(0, 0, 1))
    face(s, out(c, (0, 0, 1)), size=0.05, busy=0.6)
    for x, y, h in ((0.0110, -0.292, 0.018), (-0.0120, -0.288, 0.014), (0.0050, -0.298, 0.011), (-0.0060, -0.276, 0.009)):
        s.mast((x, y, 0.1616), h, r=0.0007)


# -- drives --------------------------------------------------------------------


def drives(s):
    """Three round drives in one straight line, sunk in heavy plain cowls."""
    y = STERN + 0.002
    half = [(0.0, 0.006), (0.100, 0.006), (0.112, -0.006), (0.110, -0.018)]
    half += [(0.94 * JW(STERN) * math.cos(a) ** 0.8, JE(STERN) - 0.80 * (JE(STERN) - JB(STERN)) * math.sin(a) ** 1.1) for a in np.linspace(0, math.pi / 2, 6)[:-1]]
    keel = JE(STERN) - 0.80 * (JE(STERN) - JB(STERN))
    wall = np.array([(x, y, z) for x, z in half[1:]] + [(0, y, keel)] + [(-x, y, z) for x, z in half[:0:-1]])
    ahead = wall * V(0.97, 1, 0.9) + V(0, 0.050, 0)
    with s.painted(DARK):
        loft(s, [ahead, wall], closed=True, look=lambda i, j: dict(size=0.05, busy=1.2, tint=0.9), along=(0, 1, 0))
    q = out(wall, (0, -1, 0))
    s.add(q, s.patch_uv("G1", 0.23, 0.05, np.clip(np.stack([q[:, 0] / 0.24 + 0.5, (q[:, 2] - keel) / 0.052], 1), 0, 1)), tint=0.6)
    if s.full:
        s.greeble(q, 90, size=(0.004, 0.014), height=(0.002, 0.008), tiles=MECH + SECOND, margin=0.002)
    for x, r in ((0.0, 0.0300), (0.094, 0.0245), (-0.094, 0.0245)):
        a, d = V(x, -0.436, -0.022), V(0, -1, 0)
        n = 40 if s.full else 46
        R = r * 1.20
        revolve(s, a, d, [(0.0, R * 0.94), (0.012, R), (0.044, R)], n=n, size=0.055, busy=0.4, bend=1)
        with s.painted():
            revolve(s, a, d, [(0.0465, R * 1.0), (0.0480, R * 1.055), (0.0600, R * 1.055), (0.0625, R * 1.01)], n=n, size=0.05, busy=0.0, bend=1)
        s.lathe(a + d * 0.0625, d, [(0, R * 1.01, "METAL"), (0.0002, R * 0.90, "METAL"), (-0.0100, R * 0.88, "RIBS")], n=min(n, 40) if s.full else 20, tint=0.5)
        s.annulus(a + d * 0.0530, d, r * 0.95, R * 0.90, 40 if s.full else 20, "RIBS", tint=0.35)
        s.engine((x, -0.500, -0.022), r, r * 1.25, n=30, plume=0.7, power=1.1 if x == 0 else 0.95)
        if s.full:
            for k in range(8):
                t = 2 * math.pi * (k + 0.5) / 8
                e = V(math.cos(t), 0, math.sin(t))
                with s.at(a + d * 0.030 + e * (R + 0.0002), x=np.cross(d, e), y=d, z=e):
                    s.box((0, 0, 0), (0.0060, 0.0220, 0.0022), SECOND, taper=0.12)
    with s.mirrored():
        for z in (-0.006, -0.029):
            lightbar(s, (0.050, y - 0.0012, z), (1, 0, 0), (0, 0, 1), 0.018, 0.0014, 0)
