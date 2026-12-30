"""Interdictor-class Cruiser: curved beak hull, parted jaws, tall raked command fin."""

import math

import numpy as np

from kit import ACCENT, FINE, MECH, PLATES, SECOND, SMOOTH, Ship, V, curve


def build():
    s = Ship("interdictor_cruiser", "sith", seed=31)

    # upper jaw: half width, rim height and crown by station
    w = curve((-0.46, 0.120), (-0.42, 0.150), (-0.30, 0.192), (-0.15, 0.208), (0.0, 0.196), (0.15, 0.156), (0.30, 0.100), (0.42, 0.048), (0.5, 0.010))
    rim = curve((-0.46, 0.010), (-0.2, 0.014), (0.0, 0.010), (0.2, -0.006), (0.35, -0.026), (0.5, -0.056))
    crown = curve((-0.46, 0.036), (-0.3, 0.050), (-0.1, 0.057), (0.1, 0.053), (0.3, 0.038), (0.42, 0.023), (0.5, 0.006))
    sag = curve((-0.46, 0.0), (0.0, 0.004), (0.2, 0.018), (0.35, 0.014), (0.5, 0.003))
    th = 0.021

    def top(u, y):
        k = abs(u)
        return V(u * w(y), y, rim(y) + th / 2 + crown(y) * (1 - k ** 2.3) ** 0.85)

    def under(u, y):
        return V(u * (w(y) - 0.002), y, rim(y) - th / 2 + sag(y) * (1 - u * u))

    def warp(n):
        t = np.linspace(0, 1, n + 1)
        return 0.5 - 0.96 * t

    ys = warp(56)
    us = np.sin(np.linspace(-1, 1, 25) * math.pi / 2 * 0.999)

    g = np.array([[top(u, y) for u in us] for y in ys])
    # fewer, wider tiles where the hull narrows, so plating is never squeezed
    s.skin(g[7:], lambda i, j: FINE if (i in (0, 5)) else PLATES, tu=4, tv=7, flip=True)
    s.skin(g[:8], lambda i, j: PLATES, tu=12, tv=7, flip=True)
    g = np.array([[under(u, y) for u in np.linspace(-1, 1, 13)] for y in warp(28)])
    s.skin(g, lambda i, j: MECH if 1 <= j <= 3 and i in (1, 2) else SECOND, tu=3, tv=4)

    def rail(width, z, t, inset, rows, hi, fr):
        """Rim: armour lip, recessed deck lights, armour lip."""
        rows = sorted(rows)  # aft to fore, so the wall faces outward
        for y0, y1 in zip(rows, rows[1:]):
            for zz0, zz1, i0, i1, kind in ((0.5, 0.22, 0, 0, "LIP"), (0.22, 0.20, 0, inset, None), (0.20, -0.22, inset, inset, hi), (-0.22, -0.24, inset, 0, None), (-0.24, -0.5, 0, 0, "LIP")):
                p = lambda y, f, i: V(width(y) - i, y, z(y) + f * t)
                a0, a1, b1, b0 = p(y0, zz0, i0), p(y1, zz0, i0), p(y1, zz1, i1), p(y0, zz1, i1)
                s.strip(a0, a1, b1, b0, kind or "RIBS", tint=None if kind else 0.6)
                if kind == hi and fr:
                    s.greeble([b0, b1, a1, a0], fr, size=(t * 0.15, t * 0.36), height=(0.002, inset * 0.9), tiles=MECH, stack=0)

    with s.mirrored():
        rail(w, rim, th, 0.007, warp(26), "WIN", 1)

    # lower jaw
    w2 = curve((-0.46, 0.105), (-0.40, 0.128), (-0.25, 0.154), (-0.08, 0.146), (0.05, 0.112), (0.16, 0.066), (0.24, 0.026), (0.275, 0.007))
    rim2 = curve((-0.46, -0.052), (-0.25, -0.060), (-0.05, -0.062), (0.10, -0.060), (0.2, -0.052), (0.275, -0.040))
    keel = curve((-0.46, 0.026), (-0.3, 0.036), (-0.1, 0.036), (0.1, 0.024), (0.2, 0.012), (0.275, 0.003))
    y2 = np.linspace(0.275, -0.46, 37)

    def belly(u, y):
        return V(u * w2(y), y, rim2(y) - 0.007 - keel(y) * (1 - abs(u) ** 2.2) ** 0.8)

    g = np.array([[belly(u, y) for u in np.sin(np.linspace(-1, 1, 21) * math.pi / 2 * 0.999)] for y in y2])
    s.skin(g, lambda i, j: PLATES, tu=4, tv=6)
    g = np.array([[V(u * w2(y), y, rim2(y) + 0.007 + 0.004 * (1 - u * u)) for u in np.linspace(-1, 1, 9)] for y in y2[:22]])
    s.skin(g, lambda i, j: SECOND if i in (0, 3) else MECH, tu=2, tv=5, flip=True)
    with s.mirrored():
        rail(w2, rim2, 0.014, 0.004, np.linspace(0.275, -0.46, 20), "WINB", 0)

    # stern bulkheads behind the drives
    arc = [top(u, -0.4585) for u in np.linspace(1, -1, 17)]
    s.plate(arc + [V(-w(-0.46), -0.4585, rim(-0.46) - th / 2), V(w(-0.46), -0.4585, rim(-0.46) - th / 2)], MECH, along=(0, 0, 1))
    arc = [belly(u, -0.4585) for u in np.linspace(-1, 1, 17)]
    s.plate(arc + [V(w2(-0.46), -0.4585, 0.006), V(-w2(-0.46), -0.4585, 0.006)], MECH, along=(0, 0, 1))
    with s.mirrored():
        s.greeble([(0, -0.4585, 0.020), (0.100, -0.4585, 0.016), (0.080, -0.4585, 0.034), (0, -0.4585, 0.052)], 26, size=(0.006, 0.016), height=(0.004, 0.014), tiles=MECH + SECOND)

    # cast prow caps close the tips of both jaws
    s.horn([(0, 0.488, -0.0530), (0, 0.500, -0.0545), (0, 0.511, -0.0560), (0, 0.516, -0.0566)], [0.0135, 0.0125, 0.0085, 0.0015], n=14, pick=lambda i, j: "METAL", tu=7, tv=6)
    s.horn([(0, 0.262, -0.0430), (0, 0.276, -0.0410), (0, 0.285, -0.0400), (0, 0.289, -0.0398)], [0.0100, 0.0088, 0.0060, 0.0010], n=12, pick=lambda i, j: "METAL", tu=6, tv=6)

    # throat between the jaws, with the main bay looking out of the mouth
    with s.mirrored():
        thr = [(0, -0.450), (0.100, -0.450), (0.142, -0.330), (0.148, -0.160), (0.112, -0.020), (0.060, 0.030), (0, 0.036)]
        s.slab(thr, 0.006, -0.056, bands=[(0.30, 0.0, "TRENCH"), (0.36, 0.004, "WIN"), (0.34, 0.0, "PIPES")], tiles=MECH, cap_top=False, cap_bot=False, fringe=130)
        for a, b in (((0.056, 0.031), (0.004, 0.0365)),):
            s.decal([(b[0], b[1], -0.046), (a[0], a[1], -0.046), (a[0], a[1], -0.010), (b[0], b[1], -0.010)][::-1], "HANGAR", up=0.002, st=((1, 0), (0, 0), (0, 1), (1, 1)))
        s.box((0.060, 0.030, -0.052), (0.008, 0.010, 0.050), "METAL", tint=0.6)
        for x in (0.075, 0.095, 0.115):
            s.tube((x, 0.0 - (x - 0.075) * 0.9, -0.050), (x - 0.004, -0.004 - (x - 0.075) * 0.9, 0.008), 0.0035, n=8, tiles="RIBS", tint=0.8)
        for x, y in ((0.030, 0.10), (0.052, 0.07), (0.018, 0.15)):
            s.box((x, y, rim2(y) + 0.008), (0.012, 0.024, 0.006), MECH)

    # crimson bands painted along the curve of the back
    with s.mirrored():
        s.ribbon(top, 0.80, 0.92, 0.34, -0.10, nu=2, nv=14, tiles=ACCENT, flip=True)
        s.ribbon(top, 0.80, 0.92, -0.13, -0.36, nu=2, nv=8, tiles=ACCENT, flip=True)
        s.ribbon(top, 0.26, 0.40, 0.17, -0.03, nu=2, nv=8, tiles=PLATES, flip=True, up=0.0022)
        s.ribbon(top, 0.48, 0.74, 0.02, -0.17, nu=3, nv=8, tiles=FINE, flip=True, up=0.0026)
        s.ribbon(top, 0.42, 0.72, -0.21, -0.39, nu=3, nv=7, tiles=SECOND, flip=True, up=0.0026)
        s.ribbon(belly, 0.45, 0.70, 0.05, -0.30, nu=2, nv=10, tiles=ACCENT, up=0.0016)
        s.studs(top, 0.12, 0.95, -0.42, 0.40, 230, size=(0.004, 0.016), height=(0.001, 0.003), tiles=FINE, flip=True)
        s.studs(belly, 0.05, 0.92, -0.42, 0.20, 120, size=(0.005, 0.020), height=(0.0015, 0.004), tiles=SECOND + PLATES)

        # gravity well projectors, sunk into the shoulders
        for u, y, r in ((0.60, -0.075, 0.021), (0.56, -0.300, 0.021)):
            p = top(u, y)
            e = 1e-3
            n = -np.cross(top(u + e, y) - p, top(u, y + e) - p)
            n = n / np.linalg.norm(n)
            n = n if n[2] > 0 else -n
            s.lathe(p - n * 0.003, n, [(0.0, r * 1.30, "RIBS"), (0.0075, r * 1.24, "RIBS"), (0.0075, r * 0.98, "METAL")], n=24, tint=0.75)
            s.dome(p + n * 0.0020, r * 0.96, up=n, h=r * 0.62, n=24, m=5, tiles="METAL", tint=0.95)
            s.tube(p + n * (r * 0.60), p + n * (r * 0.60 + 0.005), r * 0.22, r * 0.16, n=10, tint=0.6)
            for k in range(8):
                a = k * math.pi / 4
                t0 = np.cross(n, (0, 1, 0))
                t0 = t0 / np.linalg.norm(t0)
                t1 = np.cross(n, t0)
                d = t0 * math.cos(a) + t1 * math.sin(a)
                with s.at(p + d * r * 1.12 + n * 0.004, x=np.cross(d, n), z=n):
                    s.box((0, 0, 0), (0.0055, 0.0060, 0.0050), MECH)

        # guns follow the rim
        for y in (0.26, 0.20, 0.13, 0.05, -0.03, -0.12, -0.21, -0.30):
            p = top(0.965, y)
            s.turret(p + V(0, 0, -0.0010), up=(0.45, 0, 0.9), fwd=(0.15, 0.98, 0), s=1.0)
        for y in (0.30, 0.10, 0.0):
            s.turret(top(0.20, y) - V(0, 0, 0.0006), s=1.15)

    # spine: a long ridge of deckhouses up to the fin
    def ridge(y, up=0.0):
        return top(0.0, y)[2] + up

    with s.mirrored():
        for y0, y1, hw, h, wn in ((0.090, -0.090, 0.018, 0.009, "WIN"), (-0.070, -0.270, 0.028, 0.017, "WIN"), (-0.190, -0.420, 0.040, 0.027, "WIN")):
            z = ridge((y0 + y1) / 2)
            t, _ = s.slab([(0, y1), (hw, y1), (hw, y0 - 0.05), (hw * 0.4, y0), (0, y0)], (z + h, -0.10, -0.03), z - 0.014, bands=[(0.18, 0, "LIP"), (0.40, 0.003, wn), (0.42, 0.004, "TRENCH")], tiles=FINE, cap_bot=False, chamfer=0.0018, fringe=140)
            s.greeble(t, 22, size=(0.004, 0.013), height=(0.001, 0.004), tiles=FINE)

        # command fin
        zb = 0.078
        secs = [(zb, -0.205, -0.415, 0.0210), (zb + 0.022, -0.262, -0.425, 0.0165), (zb + 0.066, -0.330, -0.445, 0.0130), (zb + 0.098, -0.368, -0.462, 0.0125)]
        for k, ((z0, f0, a0, t0), (z1, f1, a1, t1)) in enumerate(zip(secs, secs[1:])):
            c0, c1 = f0 - (f0 - a0) * 0.22, f1 - (f1 - a1) * 0.22
            s.panel((t1, c1, z1), (0.0015, f1, z1), (0.0015, f0, z0), (t0, c0, z0), ACCENT if k else PLATES)
            s.panel((t1, a1, z1), (t1, c1, z1), (t0, c0, z0), (t0, a0, z0), PLATES)
            s.panel((0, a1, z1), (t1, a1, z1), (t0, a0, z0), (0, a0, z0), MECH)
            m = 0.55
            q = [V(t0 + (t1 - t0) * m, c0 + (c1 - c0) * m - 0.010, z0 + (z1 - z0) * m), V(t0 + (t1 - t0) * m, a0 + (a1 - a0) * m + 0.010, z0 + (z1 - z0) * m)]
            s.strip(q[1] + V(0.0008, 0, 0.004), q[0] + V(0.0008, 0, 0.004), q[0] + V(0.0008, 0, -0.004), q[1] + V(0.0008, 0, -0.004), "WIN")
            s.greeble([(t0, a0, z0), (t0, c0, z0), (t1, c1, z1), (t1, a1, z1)][::1], 16, size=(0.004, 0.012), height=(0.001, 0.003), tiles=FINE)
        # cross bridge
        zt = zb + 0.092
        cb = [(0, -0.470), (0.030, -0.470), (0.066, -0.452), (0.072, -0.436), (0.068, -0.418), (0.026, -0.380), (0.014, -0.352), (0, -0.348)]
        t, b = s.slab(cb, (zt + 0.020, -0.05, 0), (zt, 0.03, 0), bands=[(0.24, 0, "LIP"), (0.46, 0.0035, "GLASS"), (0.30, 0.0, "LIP")], tiles=FINE, chamfer=0.002)
        s.greeble(t, 22, size=(0.004, 0.011), height=(0.001, 0.003), tiles=FINE)
        s.slab([(0, -0.462), (0.022, -0.462), (0.030, -0.440), (0.014, -0.392), (0, -0.388)], zt + 0.0300, zt + 0.0185, bands=[(0.3, 0, "LIPA"), (0.7, 0.002, "WINB")], tiles=FINE, cap_bot=False, chamfer=0.0015)
        s.box((0.052, -0.440, zt + 0.0165), (0.016, 0.016, 0.007), SECOND)
        s.box((0.052, -0.438, zt - 0.007), (0.018, 0.020, 0.009), MECH, taper=-0.15)
        for x, h in ((0.010, 0.040), (0.017, 0.026), (0.052, 0.030), (0.057, 0.018)):
            s.mast((x, -0.448, zt + 0.022), h, r=0.0007)
        # fin buttress
        for y in (-0.40, -0.36, -0.32):
            s.tube((0.036, y, 0.074), (0.0145, y - 0.012, 0.108), 0.0030, n=6, tint=0.7)

        # drives
        s.slab([(0, -0.474), (0.096, -0.474), (0.120, -0.452), (0.120, -0.430), (0, -0.430)], (0.044, -0.20, 0), (-0.074, 0.18, 0), bands=[(0.08, 0, "LIP"), (0.84, 0.003, "=G"), (0.08, 0, "LIP")], tiles=SECOND)
        s.engine((0.083, -0.507, -0.018), 0.0285, 0.040, n=26)
        for z in (0.022, -0.056):
            s.tube((0.045, -0.470, z), (0.045, -0.486, z), 0.0055, n=10, tiles="RIBS", capuv="GRILLE")
        for k in range(3):
            s.pipe([(0.050, -0.470, 0.014 - 0.014 * k), (0.053, -0.484, 0.010 - 0.012 * k)], 0.002)
    s.engine((0, -0.515, -0.016), 0.0390, 0.050, n=30)
    return s
