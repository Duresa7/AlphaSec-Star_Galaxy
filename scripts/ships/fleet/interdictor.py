"""Interdictor-class cruiser, following the Leviathan in KOTOR.

Form from shapes/interdictor.py. A smooth crown of dark brushed steel with very few seams
rides over a deep open gap. Pale segmented rims run along both lips, the core sits far back
inside with dense lights, and a raked, banded tower carries a wide crossbar under its cab.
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


def core(s):
    """The block set far back in the gap, its flanks crowded with lit decks."""
    rows = ((0.205, 0.036, -0.018, -0.008, -0.024), (0.150, 0.056, -0.034, -0.006, -0.068), (-0.050, 0.090, -0.046, 0.0, -0.066), (-0.300, 0.116, -0.040, 0.0, -0.058), (-0.440, 0.110, -0.034, 0.0, -0.052))
    ring = lambda y, w, a, b, c: np.array([(-w, y, a), (-w * 0.8, y, b), (w * 0.8, y, b), (w, y, a), (w * 0.7, y, c), (-w * 0.7, y, c)])
    rings = [ring(*r) for r in rows]
    with s.painted(DARK):
        loft(s, rings, closed=True, look=lambda i, j: dict(size=0.045, busy=1.6, tint=0.95) if i in (0, 2) else None if i == 1 else dict(size=0.06, busy=1.5, tint=0.85), along=(0, 1, 0))
    r = rings[0]
    face(s, out(r, (0, 1, 0)), size=0.04, along=(1, 0, 0), busy=0.8, tint=0.8)
    with s.mirrored():
        # deck line round the widest part, with windows above and below
        for (y0, w0, a0, _, c0), (y1, w1, a1, _, c1) in zip(rows, rows[1:]):
            L = y0 - y1
            k = max(1, int(L / 0.05)) if s.full else 1
            for i in range(k):
                f, b = i / k, (i + 1) / k
                P = lambda t, d, z: V(lerp(w0, w1, t) + d, lerp(y0, y1, t), lerp(a0, a1, t) + z)
                side = unit(V(L, (w1 - w0), 0))
                with s.painted():
                    panel(s, out([P(f, 0.0042, 0.0016), P(b, 0.0042, 0.0016), P(b, 0.0042, -0.0016), P(f, 0.0042, -0.0016)], side), along=(0, 1, 0))
                panel(s, out([P(f, 0.0042, 0.0016), P(b, 0.0042, 0.0016), P(b, -0.006, 0.0016), P(f, -0.006, 0.0016)], (0, 0, 1)), tint=0.9, along=(0, 1, 0))
                panel(s, out([P(f, 0.0042, -0.0016), P(b, 0.0042, -0.0016), P(b, -0.006, -0.0016), P(f, -0.006, -0.0016)], (0, 0, -1)), tint=0.4, along=(0, 1, 0))
                # lower flank: rows of rooms
                D = lambda t, v, d=0.0008: V(lerp(lerp(w0, w1, t), lerp(w0, w1, t) * 0.7, v) + d, lerp(y0, y1, t), lerp(lerp(a0, a1, t), lerp(c0, c1, t), v))
                if y1 < 0.10:
                    for v0, v1 in ((0.14, 0.36), (0.46, 0.66)) if s.full else ((0.2, 0.45),):
                        if s.rng.random() < 0.82:
                            s.strip(D(b, v0), D(f, v0), D(f, v1), D(b, v1), "WIN")
        # girders from the core out to the lips, seen only when you look into the gap
        for y in (0.06, -0.07, -0.20, -0.33):
            t = [r for r in rows if r[0] >= y][-1]
            x0 = float(np.interp(y, [r[0] for r in rows[::-1]], [r[1] for r in rows[::-1]]))
            z0 = float(np.interp(y, [r[0] for r in rows[::-1]], [r[2] for r in rows[::-1]]))
            a, b = V(x0 - 0.004, y, z0 - 0.004), V(JW(y) - 0.022, y - 0.02, JE(y) + 0.003)
            s.tube(a, b, 0.0042, 0.0034, n=8, tint=0.6)
            a, b = V(x0 - 0.010, y, z0 + 0.010), V(W(y) - 0.024, y + 0.012, EDGE(y) - 0.010)
            s.tube(a, b, 0.0036, 0.0030, n=8, tint=0.6)
        for y in (0.02, -0.14, -0.30, -0.42):  # steady lamps in the aft cavity
            x = float(np.interp(y, [r[0] for r in rows[::-1]], [r[1] for r in rows[::-1]]))
            lightbar(s, (x * 0.93, y, float(np.interp(y, [r[0] for r in rows[::-1]], [r[2] for r in rows[::-1]])) + 0.0060), (0, 1, 0), (0.3, 0, 1), 0.030, 0.0014, 0)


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
        for x, y in ((0.030, -0.060), (0.052, -0.150), (0.062, -0.262)):
            z = slope_a[0] + slope_a[2] * y
            s.box((x + 0.012, y, z - 0.0004), (0.0060, 0.0130, 0.0046), SECOND, taper=0.2)
        for x, y in ((0.040, -0.200), (0.045, -0.292)):
            s.turret((x, y, slope_b[0] + slope_b[2] * y), s=0.62)
        for y in (-0.120, -0.250):  # white running lights at the foot of the tower
            lightbar(s, (0.0290 + (0.0 if y > -0.2 else 0.010), y, slope_b[0] + slope_b[2] * y + 0.0008), (0, 1, 0), (1, 0, 0), 0.020, 0.0012, 0)


def ccw(p):
    p = np.asarray(p, float)
    q = np.roll(p, -1, 0)
    return p if (p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum() > 0 else p[::-1]


LEVELS = ((0.040, 0.0150, 0.0430, -0.066, -0.312), (0.060, 0.0125, 0.0360, -0.126, -0.308), (0.110, 0.0120, 0.0265, -0.215, -0.314), (0.136, 0.0120, 0.0240, -0.246, -0.322))


def level(z, grow=0.0):
    """Four corners of the tower at a height: fore starboard, aft starboard, aft port, fore port."""
    w0, w1, y0, y1 = (float(np.interp(z, [r[0] for r in LEVELS], [r[k] for r in LEVELS])) for k in (1, 2, 3, 4))
    g = grow
    return np.array([(w0 + g, y0 + g * 1.6, z), (w1 + g, y1 - g, z), (-w1 - g, y1 - g, z), (-w0 - g, y0 + g * 1.6, z)])


def tower(s):
    """Raked tower in stacked armour bands, with dark lit slots between them."""
    cuts = [(0.044, 0.0560), (0.0590, 0.0720), (0.0750, 0.0860), (0.0890, 0.1010), (0.1040, 0.1180)]
    for k, (z0, z1) in enumerate(cuts):
        g = 0.0022 if k else 0.0060
        a, b = level(z0, g), level(z1, g if k else 0.0030)

        def look(i, j):
            if i == 3:  # the raked leading edge catches the light
                return dict(coat=COAT, size=0.06, busy=0.3)
            return dict(size=0.055, busy=0.7, tint=1.0)

        loft(s, [a, b], closed=True, look=look, along=(0, 1, 0))
        for r, up in ((b, 1), (a, -1)):  # ledges over the slots
            core = level(r[0][2], -0.0015)
            for i in range(4):
                j = (i + 1) % 4
                panel(s, out([r[i], r[j], core[j], core[i]], (0, 0, up)), tint=1.05 if up > 0 else 0.4, along=r[j] - r[i])
        if k + 1 < len(cuts):
            a, b = level(cuts[k + 1][0], -0.0015), level(z1, -0.0015)
            for i in range(4):
                j = (i + 1) % 4
                d = unit(b[j] - b[i])
                n = unit(np.cross((0, 0, 1), d))
                n = n if n.dot((b[i] + b[j]) / 2 - V(0, (b[0][1] + b[1][1]) / 2, b[0][2])) > 0 else -n
                p, q, qa, pa = b[i], b[j], a[j], a[i]
                if newell(np.array([p, q, qa, pa])).dot(n) > 0:  # strips face away from their own winding
                    p, q, qa, pa = q, p, pa, qa
                s.strip(p, q, qa, pa, "WINB" if i != 3 and k != 1 else "TRENCH")
    # splayed foot and buttresses on the deck
    with s.mirrored():
        for y in (-0.150, -0.205, -0.260):
            w = float(np.interp(y, (-0.312, -0.066), (0.043, 0.015)))
            s.box((w + 0.0080, y, 0.0520), (0.0090, 0.0170, 0.0110), SECOND, taper=0.35)
            s.box((w + 0.0060, y, 0.0620), (0.0050, 0.0110, 0.0060), "METAL", taper=0.3, tint=0.85)
        if s.full:
            for k, (y, z, a, b, h) in enumerate(((-0.262, 0.0655, 0.034, 0.0070, 0.0016), (-0.285, 0.0805, 0.026, 0.0050, 0.0018), (-0.272, 0.0950, 0.034, 0.0060, 0.0016), (-0.245, 0.0790, 0.012, 0.0060, 0.0020), (-0.292, 0.1110, 0.020, 0.0060, 0.0016))):
                L = level(z, 0.0022)
                p, q = L[0], L[1]
                t = (y - p[1]) / (q[1] - p[1])
                n = unit(np.cross(q - p, level(z + 0.005, 0.0022)[1] - q))
                n = n if n[0] > 0 else -n
                with s.at(p + (q - p) * t, x=unit(q - p), z=n):
                    s.box((0, 0, -0.0002), (a, b, h), SECOND if k % 2 else "METAL", taper=0.12, tint=0.95)


def crossbar(s):
    """Straight arms under the cab: a dark lit slot between two lips, and square end blocks."""
    o = [(0.010, -0.250), (0.080, -0.262), (0.080, -0.304), (0.010, -0.310)]
    z0, z1 = 0.1195, 0.1335
    t, b = edge(s, ccw(o), z1, z0, lips=0.0036, inset=0.0052, open_edges=(), windows=0.7, busy=0.8, buttress=0.022)
    face(s, t, size=0.05, busy=0.8)
    face(s, b, size=0.05, busy=0.6, tint=0.9)
    # end block with a pale frame and a dark face
    c = V(0.0905, -0.284, 0.1265)
    r = lambda x, k: np.array([(c[0] + x, c[1] + a * 0.0295 * k, c[2] + b * 0.0105 * k) for a, b in ((1, 0.55), (0.8, 1), (-0.8, 1), (-1, 0.55), (-1, -0.55), (-0.8, -1), (0.8, -1), (1, -0.55))])
    with s.painted():
        loft(s, [r(-0.0110, 0.86), r(-0.0085, 1.0), r(0.0085, 1.0), r(0.0110, 0.90)], closed=True, look=lambda i, j: dict(size=0.03, busy=0.2), along=(1, 0, 0))
    f, i = r(0.0110, 0.90), r(0.0085, 0.72)
    for k in range(8):
        m = (k + 1) % 8
        q = np.array([f[k], f[m], i[m], i[k]])
        panel(s, out(q, (1, 0, 0)), tint=0.6, along=q[1] - q[0])
    s.add(out(i, (1, 0, 0)), s.patch_uv("G1", 0.05, 0.02, np.clip(np.stack([(i[:, 1] - c[1]) / 0.05 + 0.5, (i[:, 2] - c[2]) / 0.02 + 0.5], 1), 0, 1)), tint=0.6)
    s.add(out(r(-0.0110, 0.86), (-1, 0, 0)), s.patch_uv("S0", 0.05, 0.02, np.zeros((8, 2))), tint=0.8)
    lightbar(s, c + V(0.0090, 0, 0), (0, 1, 0), (0, 0, 1), 0.026, 0.0018, 0)
    s.mast((0.0905, -0.304, 0.1366), 0.016)


def cab(s):
    """Taller centre cab: a band of cool glass under a heavy visor, and masts above."""
    R = lambda z, w, y0, y1, k=0.006: np.array([(w - k, y0, z), (w, y0 - k * 1.4, z), (w, y1 + k, z), (w - k, y1, z), (-w + k, y1, z), (-w, y1 + k, z), (-w, y0 - k * 1.4, z), (-w + k, y0, z)])
    rings = [R(0.1180, 0.0235, -0.232, -0.326), R(0.1340, 0.0250, -0.243, -0.331), R(0.1440, 0.0275, -0.246, -0.335), R(0.1465, 0.0275, -0.246, -0.335)]
    loft(s, rings, closed=True, look=lambda i, j: dict(size=0.035, busy=0.5, tint=1.0 if j < 2 else 1.1), along=(0, 0, 1))
    lo, hi = R(0.1465, 0.0245, -0.250, -0.331), R(0.1545, 0.0245, -0.254, -0.331)
    a, b = rings[-1], R(0.1545, 0.0285, -0.247, -0.336)
    for i in range(8):
        j = (i + 1) % 8
        panel(s, out([a[i], a[j], lo[j], lo[i]], (0, 0, 1)), tint=1.0, along=a[j] - a[i])
        panel(s, out([b[i], b[j], hi[j], hi[i]], (0, 0, -1)), tint=0.35, along=b[j] - b[i])
        q = np.array([lo[i], lo[j], hi[j], hi[i]])
        m = q.mean(0) - V(0, -0.29, q.mean(0)[2])
        panel(s, out(q, m), tint=0.22, along=lo[j] - lo[i])
        L = np.linalg.norm(lo[j] - lo[i])
        k = max(1, int(L / 0.0062))
        o = unit(np.cross(lo[j] - lo[i], hi[i] - lo[i]))
        o = o if o.dot(m) > 0 else -o
        for n in range(k):
            t0, t1 = (n + 0.10) / k, (n + 0.90) / k
            P = lambda t, v: lerp(lerp(lo[i], lo[j], t), lerp(hi[i], hi[j], t), v) + o * 0.0005
            q = np.array([P(t0, 0.86), P(t1, 0.86), P(t1, 0.22), P(t0, 0.22)])
            q = q if -newell(q).dot(o) > 0 else q[[1, 0, 3, 2]]
            front = abs(q.mean(0)[0]) < 0.024 and q.mean(0)[1] > -0.29
            s.panes.append((q, 1 if front else 0, 1.0 if front else 0.9))
    with s.painted():
        loft(s, [b, R(0.1590, 0.0285, -0.247, -0.336), R(0.1665, 0.0215, -0.266, -0.326)], closed=True, look=lambda i, j: dict(size=0.04, busy=0.3, coat=COAT if j == 0 else 4), along=(0, 0, 1))
    t = R(0.1665, 0.0215, -0.266, -0.326)
    face(s, out(t, (0, 0, 1)), size=0.04, busy=1.0)
    s.lathe((0, -0.296, 0.1660), (0, 0, 1), [(0, 0.0120, "METAL"), (0.0030, 0.0115, "RIBS"), (0.0040, 0.0090, "METAL"), (0.0050, 0.0, "METAL")], n=20 if s.full else 9, tint=0.9)
    for x, y, h in ((0.0140, -0.316, 0.034), (-0.0150, -0.312, 0.024), (0.0050, -0.320, 0.018), (-0.0060, -0.274, 0.012)):
        s.mast((x, y, 0.1662), h, r=0.0007)


# -- drives --------------------------------------------------------------------


def drives(s):
    """Three round drives in one straight line, sunk in heavy plain cowls."""
    w, y = 0.1160, STERN + 0.002
    wall = np.array([(w, y, -0.026), (w, y, -0.008), (w * 0.86, y, 0.006), (-w * 0.86, y, 0.006), (-w, y, -0.008), (-w, y, -0.026), (-w * 0.8, y, -0.046), (w * 0.8, y, -0.046)])
    ahead = wall * V(1.02, 1, 1) + V(0, 0.050, 0)
    with s.painted(DARK):
        loft(s, [ahead, wall], closed=True, look=lambda i, j: dict(size=0.05, busy=1.2, tint=0.9), along=(0, 1, 0))
    q = out(wall, (0, -1, 0))
    s.add(q, s.patch_uv("G1", 0.23, 0.05, np.clip(np.stack([q[:, 0] / 0.24 + 0.5, (q[:, 2] + 0.046) / 0.052], 1), 0, 1)), tint=0.6)
    if s.full:
        s.greeble(q, 90, size=(0.004, 0.014), height=(0.002, 0.008), tiles=MECH + SECOND, margin=0.002)
    for x, r in ((0.0, 0.0300), (0.094, 0.0245), (-0.094, 0.0245)):
        a, d = V(x, -0.436, -0.022), V(0, -1, 0)
        n = 40 if s.full else 18
        R = r * 1.20
        revolve(s, a, d, [(0.0, R * 0.94), (0.012, R), (0.044, R)], n=n, size=0.055, busy=0.4, bend=1)
        with s.painted():
            revolve(s, a, d, [(0.0465, R * 1.0), (0.0480, R * 1.055), (0.0600, R * 1.055), (0.0625, R * 1.01)], n=n, size=0.05, busy=0.0, bend=1)
        s.lathe(a + d * 0.0625, d, [(0, R * 1.01, "METAL"), (0.0002, R * 0.90, "METAL"), (-0.0100, R * 0.88, "RIBS")], n=n, tint=0.5)
        s.annulus(a + d * 0.0530, d, r * 0.95, R * 0.90, n, "RIBS", tint=0.35)
        s.engine((x, -0.500, -0.022), r, r * 1.25, n=30, plume=0.7, power=1.1 if x == 0 else 0.95)
        if s.full:
            for k in range(8):
                t = 2 * math.pi * (k + 0.5) / 8
                e = V(math.cos(t), 0, math.sin(t))
                with s.at(a + d * 0.030 + e * (R + 0.0002), x=np.cross(d, e), y=d, z=e):
                    s.box((0, 0, 0), (0.0060, 0.0220, 0.0022), SECOND, taper=0.12)
    with s.mirrored():
        for z in (-0.006, -0.038):
            lightbar(s, (0.050, y - 0.0012, z), (1, 0, 0), (0, 0, 1), 0.018, 0.0014, 0)
