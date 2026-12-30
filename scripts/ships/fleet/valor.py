"""Valor-class Cruiser: twin armour shells over a long bowl hull, hooked bridge, ventral drive pylon."""

import math

import numpy as np

from kit import ACCENT, FINE, MECH, PLATES, SECOND, SMOOTH, Ship, V, curve


def build():
    s = Ship("valor_cruiser", "republic", seed=71)

    def w(y):
        return 0.205 * max(1e-4, 1 - abs(y / 0.5) ** 2.2) ** 0.62

    def flat(_):
        return 0.0

    ys = np.sin(np.linspace(1, -1, 49) * math.pi / 2 * 0.985) * 0.5
    us = np.sin(np.linspace(-1, 1, 25) * math.pi / 2 * 0.999)

    # -- bowl
    def bowl(u, y):
        d = 0.086 * max(0.0, 1 - abs(y / 0.505) ** 2.1) ** 0.85
        return V(u * w(y), y, -0.004 - d * max(0.0, 1 - abs(u) ** 2.3) ** 0.75)

    g = np.array([[bowl(u, y) for u in us] for y in ys])
    s.skin(g, lambda i, j: MECH if (i in (0, 5) and j in (2, 5)) else PLATES, tu=4, tv=6)
    with s.mirrored():
        s.studs(bowl, 0.05, 0.96, -0.44, 0.44, 190, size=(0.005, 0.020), height=(0.001, 0.003), tiles=PLATES, flip=True)
        # red lower edge, notched like the paint on the shells
        for a, b in ((0.40, 0.20), (0.02, -0.13), (-0.30, -0.42)):
            s.ribbon(bowl, 0.90, 0.985, a, b, nu=2, nv=9, tiles=ACCENT, up=0.0014)
        s.ribbon(bowl, 0.50, 0.72, 0.12, -0.12, nu=2, nv=8, tiles=SECOND, up=0.0024)
        s.ribbon(bowl, 0.30, 0.55, -0.20, -0.36, nu=2, nv=6, tiles=PLATES, up=0.0024)

        # -- rim: red armour lip, lit gallery, upper lip
        rows = np.sin(np.linspace(1, -1, 41) * math.pi / 2 * 0.999) * 0.5
        s.rail(w, flat, rows, [(0.0355, 0.0310, 0.008, 0.002, "LIP"), (0.0310, 0.0275, 0.002, 0.002, "LIP"), (0.0275, 0.0265, 0.002, 0.009, "RIBS"), (0.0265, 0.0130, 0.009, 0.009, "WIN"),
                               (0.0130, 0.0120, 0.009, -0.002, "RIBS"), (0.0120, 0.0010, -0.002, -0.0035, "LIPA"), (0.0010, -0.0040, -0.0035, 0.0, "LIPA")])
        for y in np.linspace(0.36, -0.36, 13):
            s.ballgun((w(y) - 0.006, y, 0.0350), fwd=(0.55, 0.83, 0), s=0.85)

    # inner deck, seen between and behind the shells
    g = np.array([[V(u * (w(y) - 0.007), y, 0.0350) for u in np.linspace(-1, 1, 13)] for y in ys[::2]])
    s.skin(g, lambda i, j: MECH, tu=3, tv=3, flip=True)

    def terrace(k, ya, yf, z0, z1, wn, n=12, tiles=SECOND, cnt=30):
        pts = [(0, ya)] + [(w(y) * k, y) for y in np.linspace(ya, yf, n)] + [(0, yf)]
        t, _ = s.slab(pts, z1, z0, bands=[(0.22, 0, "LIP"), (0.48, 0.004, wn), (0.30, 0.0015, "TRENCH")], tiles=tiles, cap_bot=False, chamfer=0.0015, fringe=60)
        s.greeble(t, cnt, size=(0.005, 0.018), height=(0.002, 0.006), tiles=MECH + SECOND, stack=0.5)

    with s.mirrored():
        terrace(0.86, -0.44, 0.42, 0.034, 0.050, "WIN", 18)
        terrace(0.70, -0.405, 0.34, 0.049, 0.064, "WINB", 14, cnt=50)
        terrace(0.52, -0.355, 0.26, 0.063, 0.078, "WIN", 12, cnt=50)
        terrace(0.34, -0.300, 0.20, 0.077, 0.090, "WIN", 8, cnt=40)

    # -- armour shells: two pieces of one long dome
    def dome(u, y, lift=0.0):
        h = 0.092 * max(0.0, 1 - abs(y / 0.5) ** 2.3) ** 0.8
        return V(u * (w(y) - 0.004), y, 0.0345 + lift + h * max(0.0, 1 - abs(u) ** 2.5) ** 0.62)

    def shell(front, back, red, nv, tv):
        def S(u, v):
            return dome(u, front(u) * (1 - v) + back(u) * v)

        gg = np.array([[S(u, v) for u in us] for v in np.linspace(0, 1, nv + 1)])
        s.skin(gg, lambda i, j: ACCENT if red(i, j) else PLATES, tu=3, tv=tv, flip=True)
        inner = gg - V(0, 0, 0.0065)
        s.skin(inner, lambda i, j: MECH, tu=6, tv=tv)
        for row, sgn in ((0, 1), (-1, -1)):
            for i in range(len(us) - 1):
                a0, a1, b1, b0 = gg[row][i], gg[row][i + 1], inner[row][i + 1], inner[row][i]
                if sgn > 0:
                    a0, a1, b1, b0 = a1, a0, b0, b1
                s.strip(a0, a1, b1, b0, "LIP")
        return S

    fore = shell(lambda u: 0.490, lambda u: 0.182 - 0.085 * u * u, lambda i, j: i in (0, 7) and j >= 1 or (i in (1, 6) and j == 3), 24, 6)
    mid = shell(lambda u: 0.020 + 0.050 * u * u, lambda u: -0.235 + 0.030 * u * u, lambda i, j: i in (0, 7) or (i in (1, 6) and j == 0), 20, 5)
    with s.mirrored():
        for S, c in ((fore, 90), (mid, 80)):
            s.studs(S, 0.03, 0.93, 0.05, 0.95, c, size=(0.004, 0.018), height=(0.001, 0.003), tiles=PLATES)
        s.ribbon(fore, 0.10, 0.34, 0.30, 0.86, nu=2, nv=9, tiles=PLATES, up=0.0024)
        s.ribbon(fore, 0.44, 0.60, 0.42, 0.80, nu=2, nv=7, tiles=SECOND, up=0.0020)
        s.ribbon(mid, 0.36, 0.66, 0.22, 0.78, nu=3, nv=7, tiles=PLATES, up=0.0024)
        # the shells stand on braced ribs over the open decks
        for S, v in ((fore, 0.985), (mid, 0.015)):
            for u in (0.18, 0.42, 0.64, 0.82):
                p = S(u, v)
                s.tube(p - V(0, 0, 0.004), (p[0] * 0.94, p[1], 0.040), 0.0030, n=6, tint=0.8)
        for u, v in ((0.22, 0.60), (0.40, 0.72), (0.58, 0.60)):
            s.turret(fore(u, v) - V(0, 0, 0.0008), up=(0.25 * u, 0, 1), s=1.2)
        for u, v in ((0.30, 0.35), (0.30, 0.70)):
            s.turret(mid(u, v) - V(0, 0, 0.0008), up=(0.25 * u, 0, 1), s=1.2)

    # crossing decks in the gap between the shells
    for y, zz, ww in ((0.150, 0.092, 0.110), (0.105, 0.094, 0.130), (0.060, 0.092, 0.110)):
        s.box((0, y, zz - 0.018), (ww, 0.022, 0.022), MECH, taper=0.1)
        for sx in (-1, 1):
            s.box((sx * ww * 0.30, y, zz + 0.004), (0.020, 0.014, 0.007), SECOND)
    for y in (0.128, 0.082):
        s.box((0, y, 0.072), (0.030, 0.026, 0.040), SECOND, taper=0.15)

    # -- hooked bridge rising from the mid shell
    zt = dome(0, 0.0)[2]
    s.box((0, -0.028, zt - 0.006), (0.052, 0.070, 0.014), PLATES, taper=0.25)
    s.box((0, -0.050, zt + 0.004), (0.034, 0.034, 0.012), SECOND, taper=0.25)
    s.beam([(-0.050, zt + 0.004), (-0.034, zt + 0.024), (-0.012, zt + 0.041), (0.016, zt + 0.049)], (0.014, 0.012, 0.012, 0.014), (0.020, 0.015, 0.011, 0.010))
    with s.mirrored():
        hz = zt + 0.044
        hd = [(0, -0.020), (0.014, -0.020), (0.026, 0.004), (0.029, 0.030), (0.022, 0.052), (0.010, 0.062), (0, 0.063)]
        s.slab(hd, (hz + 0.013, -0.12, -0.05), (hz, 0.12, -0.02), bands=[(0.26, 0, "LIPA"), (0.46, 0.003, "GLASS"), (0.28, 0.0, "LIP")], tiles=PLATES, chamfer=0.003)
        s.slab([(0, -0.012), (0.010, -0.012), (0.015, 0.018), (0.008, 0.040), (0, 0.042)], (hz + 0.017, -0.10, -0.05), (hz + 0.012, -0.10, -0.05), tiles=ACCENT, cap_bot=False, chamfer=0.0015)
        s.mast((0.012, -0.010, hz + 0.012), 0.022, r=0.0007)

    # sensor forests
    for y, n, h in ((0.168, 5, 0.052), (-0.150, 5, 0.060), (-0.262, 3, 0.034)):
        z = 0.088 if y < -0.25 else dome(0, y)[2] if y < 0 else 0.092
        s.box((0, y, z - 0.004), (0.030, 0.026, 0.012), SECOND, taper=0.2)
        for k in range(n):
            s.mast((0.0052 * (k - (n - 1) / 2), y + 0.006 * ((k % 2) - 0.5), z + 0.006), h * (1 - 0.13 * abs(k - (n - 1) / 2)), r=0.0011)

    # -- stepped stern modules
    with s.mirrored():
        for (y0, y1, hw, z0, z1, wn) in ((-0.345, -0.262, 0.046, 0.076, 0.108, "WIN"), (-0.402, -0.350, 0.050, 0.060, 0.094, "WIN"), (-0.446, -0.408, 0.040, 0.046, 0.078, "WINB")):
            t, _ = s.slab([(0, y0), (hw, y0), (hw * 1.05, (y0 + y1) / 2), (hw * 0.7, y1), (0, y1)], (z1, -0.1, 0.05), z0, bands=[(0.14, 0, "LIP"), (0.36, 0.004, wn), (0.18, 0.001, "=S"), (0.32, 0.005, "TRENCH")], tiles=SECOND, cap_bot=False, chamfer=0.0018, fringe=110)
            s.greeble(t, 22, size=(0.004, 0.014), height=(0.0015, 0.006), tiles=MECH + SECOND)
        s.slab([(0, -0.330), (0.020, -0.330), (0.026, -0.300), (0.014, -0.276), (0, -0.276)], 0.120, 0.084, bands=[(0.25, 0, "LIPA"), (0.75, 0.003, "GLASS")], tiles=PLATES, cap_bot=False, chamfer=0.0018)
        for x, y in ((0.075, -0.300), (0.090, -0.255), (0.070, -0.360)):
            s.turret((x, y, 0.0775 if y > -0.35 else 0.0635), fwd=(0.3, 0.95, 0), s=1.15)
        for k in range(5):
            s.tube((0.012 + 0.016 * k, -0.425 + 0.010 * k, 0.050), (0.012 + 0.016 * k, -0.462 + 0.012 * k, 0.050), 0.0050, n=8, tiles="RIBS", capuv="GRILLE")

    # -- ventral pylon and drive cluster
    with s.mirrored():
        for (sc, z1, z0, bands) in ((1.0, -0.066, -0.104, [(0.30, 0.0, "WIN"), (0.20, -0.002, "LIP"), (0.50, 0.004, "TRENCH")]), (0.80, -0.103, -0.136, [(0.45, 0.0, "WINB"), (0.15, -0.002, "LIP"), (0.40, 0.003, "PIPES")])):
            pts = [(x * sc, 0.145 + (y - 0.145) * sc) for x, y in ((0, 0.010), (0.050, 0.010), (0.066, 0.070), (0.060, 0.190), (0.028, 0.272), (0, 0.285))]
            s.slab(pts, z1, z0, bands=bands, tiles=SECOND, under=MECH, cap_top=False, fringe=120)
        # white and red blade on each side
        with s.at((0.052, 0, 0), x=(0, 1, 0), y=(0, 0, 1)):
            blade = [(0.142, -0.088), (0.120, -0.150), (0.082, -0.215), (0.028, -0.292), (0.036, -0.306), (0.082, -0.306), (0.122, -0.268), (0.178, -0.170), (0.222, -0.100), (0.222, -0.088)][::1]
            t, b = s.slab(blade, 0.030, 0.012, bands=[(0.25, 0, "LIP"), (0.50, 0.003, "TRENCH"), (0.25, 0, "LIP")], tiles=PLATES, under=MECH, chamfer=0.002, fringe=50)
            s.greeble(t, 34, size=(0.004, 0.015), height=(0.001, 0.003), tiles=PLATES)
            s.slab([(0.095, -0.215), (0.046, -0.286), (0.050, -0.299), (0.080, -0.299), (0.114, -0.264), (0.136, -0.224)], 0.0325, 0.028, tiles=ACCENT, cap_bot=False, chamfer=0.0012)
            s.slab([(0.150, -0.098), (0.134, -0.140), (0.150, -0.152), (0.196, -0.098)], 0.0325, 0.028, tiles=SECOND, cap_bot=False, chamfer=0.0012)
            s.decal([(0.106, -0.206, 0.0305), (0.106, -0.176, 0.0305), (0.136, -0.176, 0.0305), (0.136, -0.206, 0.0305)][::-1], "INSIGNIA", up=0.0008, st=((1, 1), (1, 0), (0, 0), (0, 1)))
        for y, z, l in ((0.215, -0.132, 0.070), (0.200, -0.160, 0.062), (0.182, -0.190, 0.056), (0.160, -0.220, 0.050)):
            s.box((0.036, y, z), (0.040, 0.050, 0.020), MECH, taper=0.1)
            s.tube((0.042, y + 0.020, z + 0.010), (0.042, y + 0.020 + l * 0.6, z + 0.010), 0.0062, 0.0048, n=9, tiles="RIBS")
            s.tube((0.042, y + 0.020 + l * 0.6, z + 0.010), (0.042, y + 0.020 + l, z + 0.010), 0.0022, n=6, tint=0.65)
        s.engine((0.0385, -0.028, -0.172), 0.0300, 0.060, n=26)
        s.engine((0.0700, 0.000, -0.137), 0.0125, 0.034, n=16, plume=0.8)
        s.engine((0.0420, -0.004, -0.222), 0.0125, 0.034, n=16, plume=0.8)
        s.pipe([(0.050, 0.030, -0.128), (0.062, 0.040, -0.180), (0.040, 0.036, -0.230)], 0.0045, n=8)
        s.pipe([(0.020, 0.010, -0.125), (0.024, 0.006, -0.150)], 0.0050, n=8)
    core = [(0.215, 0, -0.165, 0.030, 0.034, 3), (0.180, 0, -0.178, 0.050, 0.052, 3), (0.070, 0, -0.190, 0.060, 0.070, 3), (0.022, 0, -0.192, 0.052, 0.064, 3)]
    s.body(core, n=28, pick=lambda i, j: MECH, tu=4, crease_v=(1, 2), cap0=MECH, cap1=MECH)
    s.engine((0, -0.022, -0.232), 0.0290, 0.056, n=26)
    s.box((0, 0.105, -0.256), (0.050, 0.110, -0.030), SECOND, taper=0.2)
    s.engine((0, 0.006, -0.1335), 0.0110, 0.030, n=14, plume=0.7)
    for k in range(4):
        s.box((0, 0.150 - 0.026 * k, -0.284), (0.034, 0.016, -0.007), MECH)
    return s
