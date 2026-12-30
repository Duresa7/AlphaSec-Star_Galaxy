"""Hutt Cartel Cruiser, an original design.

A swollen, segmented carapace like an armoured grub, curling tusks around a lit
cargo maw, palace minarets along the back, and heavy guns slung on the flanks.
"""

import math

import numpy as np

from kit import ACCENT, FINE, MECH, PLATES, SECOND, SMOOTH, Ship, V, curve


def build():
    s = Ship("hutt_cartel_cruiser", "hutt", seed=83)

    W = curve((0.40, 0.112), (0.30, 0.160), (0.16, 0.200), (0.0, 0.214), (-0.15, 0.198), (-0.30, 0.150), (-0.42, 0.100), (-0.49, 0.074))
    H = curve((0.40, 0.050), (0.30, 0.086), (0.16, 0.116), (0.0, 0.126), (-0.15, 0.116), (-0.30, 0.088), (-0.42, 0.056), (-0.49, 0.042))
    B = curve((0.40, 0.030), (0.28, 0.066), (0.10, 0.102), (-0.05, 0.106), (-0.22, 0.084), (-0.38, 0.050), (-0.49, 0.034))
    zt, zb = 0.016, -0.018

    def back(u, y, k=1.0):  # u: 0 at +X rim, 1 at -X rim, over the top
        a = u * math.pi
        c, q = math.cos(a), math.sin(a)
        r = (abs(c) ** 2.35 + abs(q) ** 2.35) ** (-1 / 2.35)
        return V(W(y) * k * c * r, y, zt + H(y) * k * q * r)

    def belly(u, y, k=1.0):  # u: 0 at +X rim, 1 at -X rim, under the keel
        a = u * math.pi
        c, q = math.cos(a), math.sin(a)
        r = (abs(c) ** 2.2 + abs(q) ** 2.2) ** (-1 / 2.2)
        return V(W(y) * 0.985 * k * c * r, y, zb - B(y) * k * q * r)

    # -- overlapping back plates, each flaring over the next
    seams = [0.425, 0.305, 0.190, 0.075, -0.045, -0.160, -0.270, -0.370, -0.470]
    us = np.linspace(0, 1, 37)
    for n, (f, b) in enumerate(zip(seams, seams[1:])):
        def S(u, v, f=f, b=b):
            y = f * (1 - v) + (b - 0.010) * v
            return back(u, y, 0.975 + 0.045 * v ** 1.6 + 0.012 * math.exp(-((v - 0.06) / 0.05) ** 2))

        g = np.array([[S(u, v) for u in us] for v in np.linspace(0, 1, 7)])
        olive = n in (1, 4, 6)
        s.skin(g, lambda i, j: ACCENT if olive and i in (0, 5) else PLATES, tu=6, tv=6)
        # rolled rear lip and the shadow gap beneath it
        for i in range(len(us) - 1):
            p0, p1 = g[-1][i], g[-1][i + 1]
            c = V(0, p0[1], zt)
            q0, q1 = c + (p0 - c) * 0.955 + V(0, 0.004, 0), c + (p1 - c) * 0.955 + V(0, 0.004, 0)
            s.strip(p1, p0, q0, q1, "LIP", tint=0.9)
        for a, b, tl, c in ((0.18, 0.82, FINE, 44), (0.02, 0.15, ACCENT if olive else FINE, 9), (0.85, 0.98, ACCENT if olive else FINE, 9)):
            s.studs(S, a, b, 0.12, 0.90, c, size=(0.005, 0.020), height=(0.0012, 0.0032), tiles=tl)
        s.ribbon(S, 0.40, 0.60, 0.14, 0.84, nu=6, nv=5, tiles=SECOND, tu=3, up=0.0032)
        # hooked spines along the rear edge
        if 0 < n < 7:
            for u in (0.18, 0.31, 0.69, 0.82):
                p = S(u, 0.86)
                nn = p - V(0, p[1], zt)
                nn = nn / np.linalg.norm(nn)
                k = 0.75 + 0.25 * math.sin((n + 0.5) / 7 * math.pi)
                s.horn([p - nn * 0.004, p + nn * 0.013 * k - V(0, 0.010 * k, 0), p + nn * 0.019 * k - V(0, 0.034 * k, 0)], [0.0068 * k, 0.0048 * k, 0.0010], n=7, pick=lambda i, j: "METAL", tu=7, tv=4, sub=3)

    # -- belly
    ys = np.linspace(0.40, -0.49, 41)
    g = np.array([[belly(u, y) for u in us] for y in ys])
    s.skin(g, lambda i, j: SECOND if i in (2, 3) else ACCENT if j % 3 != 2 else PLATES, tu=6, tv=5, flip=True)
    s.studs(belly, 0.04, 0.96, -0.46, 0.38, 230, size=(0.005, 0.022), height=(0.0015, 0.0045), tiles=SECOND + ACCENT)
    for y in np.linspace(0.33, -0.43, 9):
        s.ribbon(belly, 0.03, 0.97, y + 0.0055, y - 0.0055, nu=22, nv=1, tiles=PLATES, tu=4, up=0.0042, flip=True)

    # -- waist gallery between back and belly
    with s.mirrored():
        rows = np.linspace(0.40, -0.49, 27)
        s.rail(lambda y: W(y) * 0.985, lambda y: 0.0, rows, [(zt + 0.001, zt - 0.003, 0.0, 0.0, "LIP"), (zt - 0.003, zt - 0.004, 0.0, 0.012, "RIBS"), (zt - 0.004, 0.0, 0.012, 0.012, "WIN"), (0.0, zb + 0.004, 0.012, 0.010, "VENTS"), (zb + 0.004, zb + 0.003, 0.010, -0.001, "RIBS"), (zb + 0.003, zb - 0.001, -0.001, 0.0, "LIP")])
        for y in np.linspace(0.36, -0.44, 21):
            x = W(y) * 0.985
            s.box((x - 0.006, y, zb), (0.010, 0.0055, zt - zb), "METAL", taper=0.02, tint=0.8)

    # -- maw: lit cargo bay under a heavy brow
    yf = 0.402
    s.plate([(W(0.40) * 0.96, yf, 0.0), (W(0.40) * 0.90, yf, 0.038), (0.05, yf, 0.060), (-0.05, yf, 0.060), (-W(0.40) * 0.90, yf, 0.038), (-W(0.40) * 0.96, yf, 0.0), (-0.085, yf, -0.040), (0.085, yf, -0.040)][::-1], MECH, along=(0, 0, 1))
    s.decal([(0.074, yf, -0.028), (-0.074, yf, -0.028), (-0.074, yf, 0.026), (0.074, yf, 0.026)], "HANGAR", up=0.0025, st=((0, 1), (1, 1), (1, 0), (0, 0)))
    s.greeble([(0.105, yf, 0.0), (0.078, yf, -0.034), (0.078, yf, 0.040), (0.098, yf, 0.034)], 16, size=(0.005, 0.012), height=(0.003, 0.008), tiles=MECH)
    s.greeble([(-0.105, yf, 0.0), (-0.098, yf, 0.034), (-0.078, yf, 0.040), (-0.078, yf, -0.034)], 16, size=(0.005, 0.012), height=(0.003, 0.008), tiles=MECH)
    for z, h in ((0.026, 0.009), (-0.037, 0.009)):
        s.box((0, yf + 0.004, z), (0.166, 0.020, h), "METAL", taper=0.1, tint=0.8, base=True)
    for x in (-0.050, -0.025, 0.0, 0.025, 0.050):  # portcullis teeth
        s.horn([(x, yf + 0.010, 0.029), (x, yf + 0.013, 0.019), (x, yf + 0.011, 0.010)], [0.0046, 0.0036, 0.0008], n=7, pick=lambda i, j: "METAL", tu=7, tv=4, sub=2)
        s.horn([(x + 0.0125, yf + 0.010, -0.031), (x + 0.0125, yf + 0.013, -0.024), (x + 0.0125, yf + 0.011, -0.017)], [0.0040, 0.0030, 0.0008], n=7, pick=lambda i, j: "METAL", tu=7, tv=4, sub=2)
    # brow
    brow = np.array([[back(u, 0.425 - 0.030 * (1 - v), 0.99) + V(0, 0.052 * v * math.sin(u * math.pi) ** 0.7, 0.002 - 0.018 * v * math.sin(u * math.pi)) for u in np.linspace(0.12, 0.88, 21)] for v in np.linspace(1, 0, 4)])
    s.skin(brow, lambda i, j: PLATES, tu=4, tv=3, flip=False)
    low = brow - V(0, 0, 0.010)
    s.skin(low, lambda i, j: MECH, tu=4, tv=3, flip=True)
    for i in range(20):
        s.strip(brow[0][i + 1], brow[0][i], low[0][i], low[0][i + 1], "LIPA")

    with s.mirrored():
        # tusks
        s.horn([(0.118, 0.300, -0.012), (0.158, 0.385, -0.014), (0.150, 0.470, -0.018), (0.100, 0.535, -0.024), (0.052, 0.556, -0.028)], [0.040, 0.036, 0.027, 0.0155, 0.0035], n=18, sub=6,
               pick=lambda i, j: ACCENT if j in (3,) else "METAL" if j >= 5 else PLATES, tu=6, tv=4, squash=0.82)
        for k, (p, r) in enumerate((((0.158, 0.385, -0.014), 0.0385), ((0.157, 0.440, -0.0165), 0.0325), ((0.136, 0.497, -0.0205), 0.0240))):
            d = ((0.12, 0.99, 0), (-0.22, 0.97, 0), (-0.62, 0.78, 0))[k]
            s.lathe(V(p) - V(d) * 0.005, d, [(0, r * 0.95, "METAL"), (0.0015, r * 1.03, "RIBS"), (0.0085, r * 0.985, "METAL"), (0.0100, r * 0.88, "METAL")], n=20)
        s.ballgun((0.160, 0.410, 0.0135), s=1.3)
        s.ballgun((0.146, 0.465, 0.0020), s=1.1)

        # flank guns on armoured shoulders
        for y, sc, L in ((0.105, 1.0, 0.150), (-0.095, 0.86, 0.120)):
            x = W(y) * 0.985
            c = V(x + 0.030 * sc, y, -0.002)
            s.horn([(x - 0.030, y - 0.012, -0.002), (x + 0.006, y - 0.004, -0.002), tuple(c)], [0.030 * sc, 0.024 * sc, 0.021 * sc], n=14, pick=lambda i, j: SECOND, tu=7, tv=4, squash=0.8)
            s.dome(c, 0.0285 * sc, n=20, m=5, tiles="A0")
            s.dome(c, 0.0285 * sc, up=(0, 0, -1), n=20, m=5, tiles="A1")
            s.lathe(c - V(0, 0, 0.004), (0, 0, 1), [(0, 0.0285 * sc, "METAL"), (0.0005, 0.0315 * sc, "RIBS"), (0.0075, 0.0315 * sc, "METAL"), (0.0080, 0.0285 * sc, "METAL")], n=20)
            s.tube(c + V(0, 0.018 * sc, 0), c + V(0, 0.050 * sc, 0), 0.0130 * sc, 0.0100 * sc, n=12, tiles="RIBS")
            for dz in (-0.0052, 0.0052):
                a = c + V(0, 0.045 * sc, dz * sc)
                s.tube(a, a + V(0, L * 0.72, 0), 0.0036 * sc, 0.0030 * sc, n=8, tint=0.8)
                s.tube(a + V(0, L * 0.66, 0), a + V(0, L * 0.78, 0), 0.0052 * sc, n=8, cap0=True, tint=0.6)
        # slung cargo tanks
        for k in range(5):
            y = 0.215 - 0.105 * k
            p = belly(0.23, y)
            c = p + V(0.004, 0, -0.006)
            s.horn([c + V(0, 0.042, 0), c + V(0, 0.036, 0), c + V(0, 0, 0), c + V(0, -0.036, 0), c + V(0, -0.042, 0)], [0.004, 0.0125, 0.0145, 0.0125, 0.004], n=12, pick=lambda i, j: "METAL" if j % 2 else SECOND, tu=6, tv=3, sub=3)
            for yy in (-0.020, 0.020):
                s.tube(c + V(-0.004, yy, 0.016), c + V(0.002, yy, -0.002), 0.0040, n=6, tint=0.6)
        for u, y in ((0.30, 0.245), (0.30, 0.020), (0.30, -0.215), (0.22, 0.130), (0.22, -0.105)):
            p = back(u, y, 1.0)
            n = p - V(0, p[1], zt - 0.05)
            s.turret(p - n / np.linalg.norm(n) * 0.0005, up=n / np.linalg.norm(n), s=1.35, tiles=ACCENT)

    # -- palace on the back: throne dome and minarets
    def deck(y):
        return back(0.5, y, 0.99)[2]

    y = 0.045
    z = deck(y) - 0.004
    s.lathe((0, y, z), (0, 0, 1), [(0, 0.064, "TRENCH"), (0.0085, 0.062, "RIBS"), (0.0105, 0.066, "METAL"), (0.0150, 0.064, "METAL"), (0.0155, 0.050, "RIBS"), (0.0265, 0.048, "GLASS"), (0.0270, 0.053, "METAL"), (0.0305, 0.050, "METAL")], n=32)
    s.dome((0, y, z + 0.0300), 0.0490, h=0.030, n=32, m=6, tiles="P3")
    for k in range(8):
        a = k * math.pi / 4 + 0.2
        pts = [(0.0495 * math.cos(a) * math.cos(e), y + 0.0495 * math.sin(a) * math.cos(e), z + 0.0300 + 0.0308 * math.sin(e)) for e in np.linspace(0.05, 1.35, 5)]
        s.pipe(pts, 0.0016, n=5)
    s.lathe((0, y, z + 0.058), (0, 0, 1), [(0, 0.011, "METAL"), (0.006, 0.009, "METAL"), (0.007, 0.012, "LIPA"), (0.010, 0.006, "METAL")], n=14)
    s.mast((0, y, z + 0.066), 0.034, r=0.0014)

    def minaret(x, y, r, h, sides=18):
        z = back(0.5 - x * 1.4, y, 0.99)[2] - 0.006
        s.lathe((x, y, z), (0, 0, 1), [(0, r * 1.35, "RIBS"), (0.010, r * 1.25, "METAL"), (0.011, r * 1.02, "P0"), (h * 0.52, r * 0.94, "METAL"), (h * 0.53, r * 1.10, "LIPA"), (h * 0.58, r * 1.10, "METAL"), (h * 0.585, r * 0.92, "METAL"), (h * 0.74, r * 0.90, "GLASS"), (h * 0.75, r * 1.20, "METAL"), (h * 0.80, r * 1.16, "METAL"), (h * 0.81, r * 1.0, "METAL")], n=sides)
        s.dome((x, y, z + h * 0.80), r * 1.04, h=r * 0.95, n=sides, m=4, tiles="A0")
        s.mast((x, y, z + h * 0.80 + r * 0.9), h * 0.42, r=0.0012)

    minaret(0.0, -0.105, 0.0235, 0.092, 22)
    minaret(0.040, -0.150, 0.0140, 0.064)
    minaret(-0.044, -0.128, 0.0115, 0.050)
    minaret(-0.022, -0.185, 0.0100, 0.044)
    s.box((0.0, -0.225, deck(-0.225) - 0.004), (0.050, 0.060, 0.014), SECOND, taper=0.2)
    for x in (-0.012, 0.012):
        s.tube((x, -0.225, deck(-0.225) + 0.008), (x, -0.245, deck(-0.225) + 0.024), 0.0062, n=10, tiles="RIBS", capuv="GRILLE")
    # cartel mark on the brow plate
    q = [back(0.5 + 0.062 * a, 0.360 + 0.034 * b, 1.004) + V(0, 0, 0.0036) for a, b in ((1, -1), (-1, -1), (-1, 1), (1, 1))]
    s.decal(q, "INSIGNIA", up=0.0012, st=((0, 1), (1, 1), (1, 0), (0, 0)))

    # stern bulkhead
    yb = -0.474
    s.plate([back(u, yb, 0.97) for u in np.linspace(0, 1, 17)] + [belly(u, yb, 0.97) for u in np.linspace(1, 0, 17)], MECH, along=(0, 0, 1))

    # -- drives: one great furnace and a ring of four
    s.body([(-0.462, 0, -0.002, 0.082, 0.046, 2.3), (-0.492, 0, -0.002, 0.078, 0.044, 2.3), (-0.500, 0, -0.002, 0.066, 0.038, 2.3)], n=28, pick=lambda i, j: "RIBS" if j == 0 else MECH, tu=7, crease_v=(1,), cap1=MECH)
    s.engine((0, -0.545, -0.002), 0.0330, 0.056, n=28)
    with s.mirrored():
        s.engine((0.0535, -0.532, 0.0150), 0.0165, 0.042, n=20)
        s.engine((0.0535, -0.532, -0.0215), 0.0165, 0.042, n=20)
        s.pipe([(0.070, -0.455, 0.030), (0.074, -0.490, 0.026), (0.060, -0.510, 0.018)], 0.0045, n=8)
        s.pipe([(0.076, -0.455, -0.006), (0.084, -0.492, -0.004), (0.066, -0.506, -0.004)], 0.0050, n=8)
    return s
