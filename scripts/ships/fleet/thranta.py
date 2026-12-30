"""Thranta-class Corvette: swept hammer bow with disc hubs, banded neck, four drive blocks in an X."""

import math

import numpy as np

from kit import ACCENT, FINE, MECH, PLATES, SECOND, Ship, V


def build():
    s = Ship("thranta_corvette", "republic", seed=59)

    # -- bow blade, swept back above and below: (z, front, back, half thickness)
    head = [(0.0, 0.500, 0.320, 0.044), (0.022, 0.496, 0.318, 0.044), (0.060, 0.470, 0.322, 0.037), (0.105, 0.418, 0.318, 0.026), (0.150, 0.358, 0.290, 0.016), (0.168, 0.326, 0.272, 0.012)]

    def ring(z, f, b, t):
        return [(0.0, f), (t * 0.55, f - 0.010), (t * 0.95, f - 0.042), (t, f - 0.056 + 0.02 * (z > 0.12)), (t, b + 0.014), (t * 0.60, b), (0.0, b)]

    zs = [h[0] for h in head]

    def half(z):
        return float(np.interp(abs(z), zs, [h[3] for h in head]))

    for up in (1, -1):
        with s.mirrored():
            for n, (a, b) in enumerate(zip(head, head[1:])):
                r0, r1 = ring(*a), ring(*b)
                for k in range(6):
                    q = [(*r1[k], up * b[0]), (*r1[k + 1], up * b[0]), (*r0[k + 1], up * a[0]), (*r0[k], up * a[0])]
                    if up > 0:
                        q = [q[1], q[0], q[3], q[2]]
                    if abs(q[0][0]) + abs(q[1][0]) < 1e-9:
                        continue
                    red = (n in (1, 4) and k < 5) or (n == 2 and k < 2)
                    s.panel(*q, ACCENT if red else MECH if k == 5 else PLATES)
                    if k == 3:
                        s.greeble(q[::-1], 22, size=(0.004, 0.015), height=(0.001, 0.003), tiles=PLATES if not red else SECOND)
            z, f, b, t = head[-1]
            p = [(x, y, up * z) for x, y in ring(z, f, b, t)]
            s.plate(p if up < 0 else p[::-1], SECOND)
            # engraved trailing machinery
            for k in range(6):
                zz = 0.030 + 0.020 * k
                yb = float(np.interp(zz, zs, [h[2] for h in head]))
                s.box((0.0, yb + 0.004, up * zz), (half(zz) * 1.5, 0.016, up * 0.012), MECH)
            # heavy twin guns beside the bridge
            x0, z0 = 0.031, up * 0.050
            s.box((x0, 0.418, z0 - 0.007), (0.018, 0.046, 0.014), SECOND, taper=0.15)
            for dz in (-0.0042, 0.0042):
                s.tube((x0 + 0.004, 0.436, z0 + dz), (x0 + 0.004, 0.466, z0 + dz), 0.0030, n=8, tint=0.75)
                s.tube((x0 + 0.004, 0.466, z0 + dz), (x0 + 0.004, 0.522, z0 + dz), 0.0015, n=6, tint=0.6)
        s.mast((0, 0.292, up * 0.166), 0.020, up=(0, 0, up))
    with s.mirrored():
        # amber bridge slit round the prow
        z = 0.0060
        r = ring(*head[0])
        pts = [V(x * 1.02 + (0.0006 if x else 0), y + 0.0012, 0) for x, y in r[:4]]
        for a, b in zip(pts, pts[1:]):
            s.viewport(b + V(0, 0, z), a + V(0, 0, z), 2 * z)
            for sz in (1, -1):
                m, d = (a + b) / 2, b - a
                with s.at(m + V(0, 0, sz * 0.0068), x=(d[1], -d[0], 0), z=(0, 0, sz)):
                    s.box((0, 0, 0), (0.0055, np.linalg.norm(d) * 1.03, 0.0026), "METAL", tint=0.85)
        # great disc hubs
        s.lathe((0.036, 0.372, 0), (1, 0, 0), [(0, 0.0460, "RIBS"), (0.0165, 0.0450, "RIBS"), (0.0200, 0.0415, "METAL"), (0.0200, 0.0330, "METAL"), (0.0165, 0.0310, "RIBS"), (0.0165, 0.0200, "TRENCH"), (0.0215, 0.0185, "METAL")], n=30)
        s.tube((0.036, 0.372, 0), (0.0580, 0.372, 0), 0.0180, n=22, capuv="HATCH")
        for k in range(10):
            a = 2 * math.pi * k / 10
            s.tube((0.054, 0.372 + 0.0372 * math.cos(a), 0.0372 * math.sin(a)), (0.0580, 0.372 + 0.0372 * math.cos(a), 0.0372 * math.sin(a)), 0.0022, n=6, tint=0.6)

    # -- neck
    neck = [(0.325, 0, 0, 0.043, 0.050, 2.5), (0.317, 0, 0, 0.048, 0.056, 2.5), (0.200, 0, 0, 0.050, 0.058, 2.5), (0.194, 0, 0, 0.046, 0.054, 2.5), (0.182, 0, 0, 0.046, 0.054, 2.5), (0.176, 0, 0, 0.052, 0.060, 2.5),
            (0.030, 0, 0, 0.055, 0.063, 2.5), (0.024, 0, 0, 0.049, 0.057, 2.5), (0.006, 0, 0, 0.049, 0.057, 2.5), (0.000, 0, 0, 0.060, 0.066, 2.3), (-0.045, 0, 0, 0.066, 0.070, 2.2), (-0.055, 0, 0, 0.056, 0.060, 2.2)]

    def pick(i, j, a, b):
        if j in (1, 5):
            return ACCENT if a in range(8, 13) or a in range(24, 29) else PLATES
        if j == 9:
            return PLATES
        return MECH if j in (3, 7) else "METAL"

    # paint edge follows the columns, so use one tile per four columns
    s.body(neck, n=32, pick=pick, tu=4, crease_v=range(1, 11), cap0=MECH, cap1=MECH)

    def surf(u, y):
        ys = [h[0] for h in neck][::-1]
        rx, rz, p = (np.interp(y, ys, [h[k] for h in neck][::-1]) for k in (3, 4, 5))
        a = u * 2 * math.pi
        c, q = math.cos(a), math.sin(a)
        r = (abs(c) ** p + abs(q) ** p) ** (-1 / p)
        return V(rx * c * r, y, rz * q * r)

    for y0, y1, c in ((0.312, 0.204, 120), (0.172, 0.034, 170), (-0.004, -0.043, 50)):
        s.studs(surf, 0, 1, y1, y0, c, size=(0.004, 0.015), height=(0.001, 0.0035), tiles=FINE, flip=True)
    # raised red dorsal casing
    s.ribbon(surf, 0.155, 0.345, 0.306, 0.040, nu=10, nv=12, tiles=ACCENT, tu=5, tv=6, up=0.0045)
    s.ribbon(surf, 0.200, 0.300, 0.280, 0.070, nu=4, nv=10, tiles=PLATES, up=0.0070)
    s.ribbon(surf, 0.670, 0.830, 0.300, 0.040, nu=8, nv=10, tiles=SECOND, tu=4, up=0.0030)
    for y in (0.245, 0.120):
        s.turret(surf(0.25, y) + V(0, 0, 0.0062), s=1.15)
        s.turret(surf(0.75, y) - V(0, 0, 0.0025), up=(0, 0, -1), s=1.05)
    with s.mirrored():
        # round escape ports along the flank, deck lights beneath
        for k in range(6):
            y = 0.300 - 0.019 * k - (0.030 if k > 4 else 0)
            p = surf(0.0, y)
            s.lathe(p - V(0.002, 0, 0), (1, 0, 0), [(0, 0.0086, "METAL"), (0.0050, 0.0080, "METAL"), (0.0050, 0.0056, "METAL"), (0.0022, 0.0054, "RIBS")], n=14)
            s.decal([p + V(0.0006, -0.0055, -0.0055), p + V(0.0006, 0.0055, -0.0055), p + V(0.0006, 0.0055, 0.0055), p + V(0.0006, -0.0055, 0.0055)], "GLASS" if k % 3 else "GRILLE", st=((0, 1), (0.25, 1), (0.25, 0), (0, 0)), tint=0.9)
        for y0, y1 in ((0.168, 0.038),):
            for zz, kind in ((0.0, "WIN"), (-0.017, "WINB")):
                a, b = surf(0.0, y0), surf(0.0, y1)
                dx = 0.0012 - (0.0015 if zz else 0)
                s.strip(b + V(dx, 0, zz + 0.006), a + V(dx, 0, zz + 0.006), a + V(dx, 0, zz - 0.006), b + V(dx, 0, zz - 0.006), kind)
                s.box(((a[0] + b[0]) / 2 - 0.0015, (y0 + y1) / 2, zz + 0.006), (0.009, y0 - y1, 0.0025), "METAL", taper=0.05, tint=0.85)
        # flank fighter bay
        p = surf(0.0, -0.022)
        s.decal([p + V(0.0010, -0.016, -0.013), p + V(0.0010, 0.016, -0.013), p + V(0.0010, 0.016, 0.013), p + V(0.0010, -0.016, 0.013)], "HANGAR", st=((0, 1), (1, 1), (1, 0), (0, 0)))
        for sz in (1, -1):
            s.box((p[0] - 0.002, p[1], sz * 0.0135), (0.010, 0.038, sz * 0.004), "METAL", taper=0.05, tint=0.8)

    # -- hub: four stub drums on a ribbed collar
    s.body([(-0.050, 0, 0, 0.056, 0.060), (-0.150, 0, 0, 0.050, 0.054)], n=24, pick=lambda i, j: MECH, tu=6, tv=1)
    for ang in (0, 90, 180, 270):
        a = math.radians(ang)
        d = V(math.cos(a), 0, math.sin(a))
        L = 0.092 if ang % 180 == 0 else 0.104
        c = V(0, -0.098, 0)
        s.tube(c + d * 0.038, c + d * (L - 0.020), 0.036, n=22, tiles="RIBS", cap1=False)
        s.lathe(c, d, [(L - 0.022, 0.0385, "METAL"), (L - 0.004, 0.0385, PLATES[0]), (L, 0.0340, "METAL"), (L, 0.0230, "RIBS"), (L - 0.004, 0.0215, "METAL")], n=22)
        s.tube(c + d * (L - 0.010), c + d * (L - 0.003), 0.0215, n=18, capuv="HATCH")
        s.annulus(c + d * (L - 0.022), -d, 0.0385, 0.0360, 22, "METAL", 0.6)
        if ang % 180:
            for sx in (-1, 1):
                s.ballgun(c + d * L + V(sx * 0.0285, 0, 0), up=d, s=0.8)

    # -- four armoured drive blocks splayed in an X
    for sx in (1, -1):
        for sz in (1, -1):
            out = V(sx * 0.74, 0, sz * 0.67)
            out = out / np.linalg.norm(out)
            fwd = V(-out[0] * 0.10, 0.995, -out[2] * 0.10)
            side = np.cross(fwd, out)
            with s.at(out * 0.090 + V(0, -0.300, 0), x=side, z=out):
                hw = 0.041
                prof = [(-hw, -0.150), (hw, -0.150), (hw, 0.085), (hw * 0.62, 0.142), (-hw * 0.62, 0.142), (-hw, 0.085)]
                t, b = s.slab(prof, (0.030, 0, -0.035), -0.026, bands=[(0.18, 0, "LIP"), (0.40, 0.0035, "TRENCH"), (0.42, 0, "=P")], tiles=PLATES, under=MECH, chamfer=0.003, fringe=200)
                s.greeble(b, 40, size=(0.006, 0.020), height=(0.002, 0.007), tiles=MECH + SECOND)
                s.greeble(t, 70, size=(0.005, 0.018), height=(0.001, 0.0035), tiles=PLATES)
                pl = lambda up: (0.030 + up, 0, -0.035)
                s.slab([(-hw * 0.80, -0.020), (hw * 0.80, -0.020), (hw * 0.80, 0.075), (hw * 0.52, 0.122), (-hw * 0.52, 0.122), (-hw * 0.80, 0.075)], pl(0.0045), pl(-0.001), tiles=ACCENT, cap_bot=False, chamfer=0.0015)
                s.slab([(-hw * 0.38, -0.010), (hw * 0.38, -0.010), (hw * 0.38, 0.095), (-hw * 0.38, 0.095)], pl(0.0085), pl(0.003), tiles=PLATES, cap_bot=False, chamfer=0.0015)
                s.slab([(-hw * 0.86, -0.132), (hw * 0.86, -0.132), (hw * 0.86, -0.040), (-hw * 0.86, -0.040)], pl(0.0040), pl(-0.001), tiles=SECOND, cap_bot=False, chamfer=0.0015)
                for k in range(3):
                    s.box((0, -0.060 - 0.026 * k, 0.0355), (hw * 1.2, 0.014, 0.0035), "GRILLE", taper=0.05)
                s.turret((0, 0.042, 0.0365), s=1.15)
                # exhaust housing with a stacked pair of drives
                s.box((0, -0.150, 0.002), (hw * 1.75, 0.020, 0.028), MECH, taper=0.05)
                for ex in (-0.0205, 0.0205):
                    s.engine((ex, -0.193, 0.0025), 0.0165, 0.036, n=20)
                # truss back to the hub
                for ex in (-0.02, 0.02):
                    s.pipe([(ex, 0.128, 0.006), (ex * 0.8, 0.190, -0.028)], 0.0045, n=8)
                s.box((0, 0.140, -0.012), (0.042, 0.040, 0.024), MECH, taper=0.2)

    # -- central core with the larger pair of drives
    s.body([(-0.140, 0, 0, 0.052, 0.050, 3), (-0.160, 0, 0, 0.060, 0.046, 3), (-0.330, 0, 0, 0.056, 0.040, 3), (-0.400, 0, 0, 0.050, 0.030, 3)], n=28, pick=lambda i, j: MECH if j != 1 else SECOND, tu=7, crease_v=(1, 2), cap1=MECH)
    with s.mirrored():
        s.engine((0.0265, -0.440, 0), 0.0235, 0.046, n=24)
        s.pipe([(0.050, -0.150, 0.020), (0.058, -0.250, 0.014), (0.050, -0.380, 0.010)], 0.0040, n=8)
    # roundel on the dorsal drum
    s.decal([(-0.015, -0.113, 0.1012), (0.015, -0.113, 0.1012), (0.015, -0.083, 0.1012), (-0.015, -0.083, 0.1012)], "INSIGNIA", up=0.0012, st=((0, 1), (1, 1), (1, 0), (0, 0)))
    return s
