"""Republic Frigate (Hammerhead-class): tall hammer bow, segmented spine, three drive pods."""

import math

import numpy as np

from kit import ACCENT, FINE, MECH, PLATES, SECOND, SMOOTH, Ship, V


def build():
    s = Ship("republic_frigate", "republic", seed=43)

    # -- hammer bow: (height, front, back, half thickness)
    head = [(0.012, 0.500, 0.372, 0.040), (0.060, 0.492, 0.375, 0.040), (0.120, 0.474, 0.380, 0.034), (0.178, 0.452, 0.384, 0.026), (0.206, 0.434, 0.387, 0.019)]

    def ring(z, f, b, t):
        # front edge, painted cheek, side wall, back wall: one half
        return [(0.0, f), (t * 0.52, f - 0.004), (t * 0.92, f - 0.030), (t, f - 0.036), (t, b + 0.012), (t * 0.62, b), (0.0, b)]

    for up in (1, -1):
        with s.mirrored():
            for (a, b) in zip(head, head[1:]):
                r0, r1 = ring(*a), ring(*b)
                for k in range(6):
                    tl = (ACCENT, ACCENT, SECOND, PLATES, MECH, MECH)[k]
                    q = [(*r1[k], up * b[0]), (*r1[k + 1], up * b[0]), (*r0[k + 1], up * a[0]), (*r0[k], up * a[0])]
                    if up > 0:
                        q = [q[1], q[0], q[3], q[2]]
                    if abs(q[0][0]) + abs(q[1][0]) < 1e-9:
                        continue
                    s.panel(*q, tl)
                    if k == 3:
                        s.greeble(q[::-1], 26, size=(0.004, 0.016), height=(0.001, 0.0035), tiles=PLATES)
            z, f, b, t = head[-1]
            p = [(x, y, up * z) for x, y in ring(z, f, b, t)]
            s.plate(p if up < 0 else p[::-1], SECOND)
            # raised cheek armour and red flash on the side wall
            for z0, z1, tl, d in ((0.030, 0.092, PLATES, 0.0028), (0.128, 0.170, PLATES, 0.0024), (0.098, 0.123, ACCENT, 0.0046)):
                def side(z, y):
                    zs = [h[0] for h in head]
                    return float(np.interp(z, zs, [h[3] for h in head])), y
                q = []
                for zz, yy in ((z0, 0.394), (z0, 0.448), (z1, 0.440 - 0.05 * (z1 - 0.09)), (z1, 0.398)):
                    q.append((side(zz, yy)[0] + d, yy, up * zz))
                lo = [(x - d - 0.0015, y, z) for x, y, z in q]
                order = range(4) if up > 0 else range(3, -1, -1)
                qq, ll = [q[i] for i in order], [lo[i] for i in order]
                if np.cross(V(qq[1]) - V(qq[0]), V(qq[2]) - V(qq[0]))[0] < 0:
                    qq, ll = qq[::-1], ll[::-1]
                s.plate(qq, tl, along=(0, 0, 1))
                for i in range(4):
                    j = (i + 1) % 4
                    s.strip(qq[j], qq[i], ll[i], ll[j], "LIP", tint=0.7)
        # back spine machinery and tip batteries
        for k in range(8):
            z = 0.026 + 0.022 * k
            s.box((0, 0.378 + 0.0008 * k, up * z), (0.034 - 0.002 * k, 0.018, up * 0.013), MECH)
        for sx in (-1, 1):
            for dz in (0.0, 0.0125):
                z = up * (0.2115 + dz)
                x = sx * 0.0095
                s.tube((x, 0.395, z), (x, 0.440, z), 0.0050, 0.0042, n=8, tiles="METAL", cap0=True, tint=0.8)
                s.tube((x, 0.440, z), (x, 0.498, z), 0.0017, n=6, tint=0.65)
                s.tube((x, 0.492, z), (x, 0.506, z), 0.0026, n=6, cap0=True, tint=0.55)
        s.box((0, 0.412, up * 0.205), (0.030, 0.034, up * 0.024), SECOND, taper=0.25)
        s.mast((0, 0.390, up * 0.226), 0.024, up=(0, 0, up))
    # bridge band across the middle of the hammer
    with s.mirrored():
        z = 0.0125
        for (a, b) in (((0, 0.4985), (0.0205, 0.4945)), ((0.0205, 0.4945), (0.0365, 0.469))):
            s.viewport((b[0], b[1], z), (a[0], a[1], z), 2 * z)
        s.strip((0.0405, 0.384, z), (0.0405, 0.464, z), (0.0405, 0.464, -z), (0.0405, 0.384, -z), "WIN")
        s.panel((0.0365, 0.469, z), (0.0405, 0.464, z), (0.0405, 0.464, -z), (0.0365, 0.469, -z), MECH)
        for sz in (1, -1):
            s.box((0.019, 0.484, sz * 0.0125), (0.034, 0.020, sz * 0.0035), "METAL", tint=0.8)

        # hub joint where the hammer pivots on the neck
        s.lathe((0.030, 0.410, 0), (1, 0, 0), [(0, 0.040, "RIBS"), (0.0185, 0.038, "RIBS"), (0.0185, 0.031, "METAL"), (0.0225, 0.029, "METAL"), (0.0225, 0.0225, "RIBS"), (0.0190, 0.0215, "METAL")], n=24)
        s.tube((0.030, 0.410, 0), (0.0495, 0.410, 0), 0.0215, n=20, capuv="HATCH")

    # -- neck and spine
    s.body([(0.385, 0, 0, 0.030, 0.034), (0.300, 0, 0, 0.030, 0.032)], n=20, pick=lambda i, j: "RIBS", tu=20)
    s.body([(0.352, 0, 0, 0.040, 0.042), (0.340, 0, 0, 0.043, 0.045), (0.326, 0, 0, 0.043, 0.045), (0.320, 0, 0, 0.040, 0.042)], n=24, pick=lambda i, j: "METAL", tu=6, crease_v=(1, 2))
    hull = [(0.300, 0, 0, 0.040, 0.043, 2.3), (0.292, 0, 0, 0.046, 0.049, 2.3), (0.180, 0, 0, 0.049, 0.052, 2.3), (0.172, 0, 0, 0.044, 0.047, 2.3),
            (0.150, 0, 0, 0.044, 0.047, 2.3), (0.142, 0, 0, 0.052, 0.054, 2.3), (0.040, 0, 0, 0.055, 0.056, 2.3), (0.032, 0, 0, 0.047, 0.049, 2.3),
            (0.008, 0, 0, 0.047, 0.049, 2.3), (0.000, 0, 0, 0.058, 0.058, 2.4), (-0.110, 0, 0, 0.060, 0.060, 2.4), (-0.118, 0, 0, 0.052, 0.052, 2.4),
            (-0.140, 0, 0, 0.052, 0.052, 2.4), (-0.148, 0, 0, 0.062, 0.062, 2.6), (-0.262, 0, 0, 0.058, 0.058, 2.6), (-0.275, 0, 0, 0.044, 0.044, 2.4)]
    rows = {1: PLATES, 3: MECH, 5: PLATES, 7: MECH, 9: PLATES, 11: MECH, 13: PLATES}
    s.body(hull, n=32, pick=lambda i, j: rows.get(j, "RIBS" if j not in (14,) else SECOND), tu=8, crease_v=range(1, 15), cap0=MECH, cap1=MECH)

    def spine(u, y):  # u in turns, 0 = +X, 0.25 = top
        ys = [h[0] for h in hull][::-1]
        rx, rz, p = (np.interp(y, ys, [h[k] for h in hull][::-1]) for k in (3, 4, 5))
        a = u * 2 * math.pi
        c, q = math.cos(a), math.sin(a)
        r = (abs(c) ** p + abs(q) ** p) ** (-1 / p)
        return V(rx * c * r, y, rz * q * r)

    for y0, y1 in ((0.285, 0.187), (0.136, 0.046), (-0.006, -0.104), (-0.154, -0.255)):
        s.studs(spine, 0, 1, y1, y0, 95, size=(0.004, 0.015), height=(0.001, 0.0035), tiles=FINE, flip=True)
        with s.mirrored():
            a, b = spine(0.0, y0 - 0.006), spine(0.0, y1 + 0.006)
            s.strip(b + V(0.0012, 0, 0.0065), a + V(0.0012, 0, 0.0065), a + V(0.0012, 0, -0.0065), b + V(0.0012, 0, -0.0065), "WIN")
            for sz in (1, -1):
                s.box((a[0] - 0.003, (y0 + y1) / 2, sz * 0.0095 - 0.002), (0.012, y0 - y1 - 0.004, 0.004), "METAL", taper=0.05, tint=0.8)
    # red belts around the collars
    for y in (0.236, 0.092, -0.056):
        s.ribbon(spine, 0.55, 0.95, y + 0.012, y - 0.012, nu=10, nv=1, tiles=ACCENT, tu=5, up=0.0046)

    # -- dorsal armour shells with red caps
    def shell(y0, y1, cz, rx, rz, w=0):
        n = 14
        t = np.linspace(0, 1, n + 1)
        prof = []
        for q in t:
            e = min(q, 1 - q) * (y0 - y1) / 0.034
            k = math.sqrt(max(0.0, 1 - max(0.0, 1 - e) ** 2))
            prof.append((y0 + (y1 - y0) * q, w, cz, max(rx * (0.35 + 0.65 * k), 1e-3), max(rz * (0.25 + 0.75 * k), 1e-3), 2.6))
        g = s.body(prof, n=28, pick=lambda i, j, a, b: ACCENT if 5 <= a <= 8 else PLATES if a < 14 else MECH, tu=4, tv=7)

        def surf(u, v):
            yy = y0 + (y1 - y0) * v
            ys = [p[0] for p in prof][::-1]
            a = u * 2 * math.pi
            c, q = math.cos(a), math.sin(a)
            r = (abs(c) ** 2.6 + abs(q) ** 2.6) ** (-1 / 2.6)
            return V(w + np.interp(yy, ys, [p[3] for p in prof][::-1]) * c * r, yy, cz + np.interp(yy, ys, [p[4] for p in prof][::-1]) * q * r)

        s.studs(surf, 0.02, 0.48, 0.12, 0.88, int(300 * (y0 - y1)), size=(0.004, 0.015), height=(0.001, 0.003), tiles=PLATES)
        return surf

    a = shell(0.262, 0.060, 0.052, 0.034, 0.034)
    b = shell(0.034, -0.120, 0.060, 0.041, 0.036)
    shell(0.170, -0.040, -0.052, 0.036, 0.034)
    for sf, vs in ((a, (0.28, 0.72)), (b, (0.30, 0.70))):
        for v in vs:
            s.turret(sf(0.25, v) - V(0, 0, 0.0005), s=1.15)
    for y, v in ((0.115, 0), (0.030, 0)):
        s.turret((0, y, -0.0855), up=(0, 0, -1), s=1.05)
    s.box((0, 0.047, 0.050), (0.030, 0.024, 0.040), SECOND, taper=0.2)
    for k in range(3):
        s.mast((0.006 * (k - 1), 0.047, 0.089), 0.030 - 0.007 * abs(k - 1))

    # flank conduits and docking ring
    with s.mirrored():
        for k, r in ((0, 0.0032), (1, 0.0024), (2, 0.0024)):
            s.pipe([(0.046, 0.300, 0.030 - 0.007 * k), (0.054, 0.140, 0.033 - 0.007 * k), (0.060, 0.000, 0.036 - 0.007 * k), (0.062, -0.150, 0.038 - 0.007 * k)], r, n=7)
        s.lathe((0.050, 0.105, -0.022), (0.94, 0, -0.34), [(0, 0.017, "RIBS"), (0.010, 0.016, "RIBS"), (0.010, 0.011, "METAL")], n=18)
        s.tube((0.050, 0.105, -0.022), V(0.050, 0.105, -0.022) + V(0.94, 0, -0.34) * 0.009, 0.0112, n=16, capuv="HATCH")

    # -- drive section: two flank pods and one dorsal pod
    def pod(cx, cz, k, roll):
        """Ringed intake, armoured cowl, exposed core and a single large drive."""
        c, z = math.cos(roll), math.sin(roll)
        prof = [(-0.128, 0.026), (-0.138, 0.040), (-0.158, 0.049), (-0.176, 0.052), (-0.180, 0.0465), (-0.192, 0.0465), (-0.196, 0.054), (-0.310, 0.057), (-0.316, 0.050), (-0.330, 0.050), (-0.334, 0.056), (-0.408, 0.051), (-0.428, 0.046)]
        look = {0: ACCENT, 1: ACCENT, 2: ACCENT, 4: MECH, 6: None, 8: MECH, 10: PLATES, 11: "RIBS"}

        def pick(i, j, a, b):
            if j == 6:
                return ACCENT if a in range(2, 6) else PLATES
            return look.get(j, "METAL")

        secs = [(y, cx, cz, r * k, r * k * 0.94, 2.5) for y, r in prof]
        s.body(secs, n=28, pick=pick, tu=7, crease_v=range(2, 12), cap0=MECH, cap1=MECH)

        def surf(u, v):
            a = u * 2 * math.pi
            q, w = math.cos(a), math.sin(a)
            r = (abs(q) ** 2.5 + abs(w) ** 2.5) ** (-1 / 2.5)
            rr = np.interp(v, [p[0] for p in prof][::-1], [p[1] for p in prof][::-1]) * k
            return V(cx + rr * q * r, v, cz + rr * 0.94 * w * r)

        s.studs(surf, 0, 1, -0.306, -0.200, 70, size=(0.004, 0.017), height=(0.001, 0.004), tiles=PLATES, flip=True)
        s.studs(surf, 0, 1, -0.400, -0.338, 60, size=(0.004, 0.014), height=(0.001, 0.0035), tiles=PLATES + SECOND, flip=True)
        s.lathe((cx, -0.134, cz), (0, 1, 0), [(0, 0.027 * k, "METAL"), (0.010, 0.024 * k, "METAL"), (0.010, 0.017 * k, "RIBS"), (0.004, 0.015 * k, "METAL")], n=20)
        s.tube((cx, -0.134, cz), (cx, -0.131, cz), 0.016 * k, n=16, capuv="GRILLE")
        for j in range(6):
            a = roll + j * math.pi / 3 + 0.5
            d = V(math.cos(a), 0, math.sin(a) * 0.94)
            base = V(cx, 0, cz) + d * 0.053 * k * 1.02
            with s.at(base + V(0, -0.365, 0), x=np.cross((0, 1, 0), d), z=d):
                s.box((0, 0, -0.002), (0.013, 0.074, 0.007), SECOND, taper=0.25)
        s.engine((cx, -0.470, cz), 0.0405 * k, 0.050, n=28)

    pod(0.112, -0.020, 1.0, 0.0)
    pod(-0.112, -0.020, 1.0, math.pi)
    pod(0.0, 0.092, 0.90, math.pi / 2)
    with s.mirrored():
        # swept struts carry the flank pods
        for y0, y1, z in ((-0.150, -0.262, 0.0),):
            top = [(0.045, y1, 0.018), (0.100, y1 - 0.030, 0.004), (0.100, y0 - 0.050, 0.004), (0.045, y0, 0.018)]
            bot = [(x, y, zz - 0.030) for x, y, zz in top]
            s.plate(top, PLATES)
            s.plate(bot[::-1], SECOND)
            for i in range(4):
                j = (i + 1) % 4
                s.strip(top[j], top[i], bot[i], bot[j], "TRENCH")
            s.greeble(top, 24, size=(0.004, 0.014), height=(0.001, 0.0035), tiles=PLATES)
        s.pipe([(0.040, -0.200, 0.045), (0.070, -0.235, 0.030), (0.100, -0.250, 0.022)], 0.0045, n=8)
        s.pipe([(0.040, -0.225, 0.040), (0.070, -0.260, 0.024), (0.100, -0.275, 0.016)], 0.0035, n=8)
        s.box((0.020, -0.205, 0.052), (0.014, 0.080, 0.016), MECH)
        s.engine((0.024, -0.335, -0.018), 0.0125, 0.026, n=16, plume=0.8)
    s.body([(-0.262, 0, 0.010, 0.044, 0.046, 2.6), (-0.318, 0, 0.004, 0.036, 0.040, 2.6)], n=24, pick=lambda i, j: MECH, tu=6, cap1=MECH)

    # roundels on the drive cowls
    for sx in (-1, 1):
        q = [(sx * 0.1705, -0.235, -0.036), (sx * 0.1705, -0.271, -0.036), (sx * 0.1705, -0.271, 0.000), (sx * 0.1705, -0.235, 0.000)]
        s.decal(q if sx < 0 else q[::-1], "INSIGNIA", up=0.0004, st=((0, 1), (1, 1), (1, 0), (0, 0)) if sx < 0 else ((0, 0), (1, 0), (1, 1), (0, 1)))
    return s
