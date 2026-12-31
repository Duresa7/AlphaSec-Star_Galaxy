"""B28 Extinction-class bomber. Heavy slate plates, a slatted drive and open launch tubes."""

import math

import numpy as np

from fleet.small import Finished
from kit import V, unit
from shapes import extinction
from shapes.extinction import BLOCK, DRIVE_Z, HUB, LOWER, UPPER
from shapes.small import octagon


class Extinction(Finished):
    plates = 0.150
    busy = 0.12
    rails = 0.35

    def posts_on(self, rings):
        """Heavy window frames of the cabin."""
        s = self.s
        roof, face, bow = rings
        for r in rings[1:]:
            top = [r[i] for i in (7, 8, 9, 0, 1, 2)]
            s.pipe(top, 0.0036, n=8, tiles="P3", tint=0.95)
        s.pipe([roof[i] for i in (9, 0)], 0.0036, n=8, tiles="P3", tint=0.95)
        for i in (0, 9, 2, 7):
            s.pipe([roof[i], face[i], bow[i]], 0.0036, n=8, tiles="P3", tint=0.95)
        for a, b in ((roof[0], face[1]), (roof[9], face[8])):
            s.pipe([a, b], 0.0030, n=8, tiles="P3", tint=0.95)
        s.pipe([bow[2], bow[3], bow[4], bow[5], bow[6], bow[7]], 0.0036, n=8, tiles="P3", tint=0.95)

    def shroud(self, c):
        s = self.s
        # the collar is an open ring: a clad outside, a slatted throat and a drive shaft
        n = 40
        self.cased(c, -0.300, -0.158, 0.1085, 10, n=n, coat="P3", gap=0.04)
        self.rings(c, (0, 1, 0), [(-0.306, -0.294, 0.1050, 0.1100, "METAL", 0.6)], n=n)
        face = c + V(0, -0.1545, 0)
        s.annulus(face, (0, 1, 0), 0.1100, 0.0840, n=n, kind="LIP", tint=1.0)
        s.tube(c + V(0, -0.164, 0), face, 0.1100, n=n, tiles="P3", cap1=False)
        s.tube(face + V(0, -0.0002, 0), face + V(0, 0.0004, 0), 0.0850, n=30, tiles="METAL", tint=0.14)
        for i in range(24):  # red working light behind the slats of the throat
            a = math.radians(-78 + 156 * i / 23)
            e, g = V(math.sin(a), 0, math.cos(a)), V(math.cos(a), 0, -math.sin(a))
            if abs(math.degrees(a)) in range(40, 47):
                continue
            q = [face + V(0, 0.0012, 0) + e * r + g * w for r, w in ((0.060, -0.0016), (0.060, 0.0016), (0.078, 0.0022), (0.078, -0.0022))]
            self.ember(q if np.cross(q[1] - q[0], q[2] - q[0])[1] > 0 else q[::-1], 0.9)
        s.annulus(face + V(0, 0.0010, 0), (0, 1, 0), 0.0570, 0.0480, n=28, kind="METAL", tint=0.8)
        self.rings(c, (0, 1, 0), [(-0.156, -0.110, 0.0340, 0.0300, "S0", 0.8), (-0.112, -0.020, 0.0200, 0.0200, "METAL", 0.75), (-0.060, -0.050, 0.0230, 0.0230, "S0", 0.7), (-0.022, 0.000, 0.0260, 0.0180, "P3", 0.9)], n=22)
        for a in (-0.72, 0.72):  # struts of the shaft
            e = V(math.sin(a), 0, math.cos(a))
            self.bar(face + e * 0.030 + V(0, 0.004, 0), face + e * 0.088 + V(0, 0.004, 0), 0.013, 0.010, up=(0, 1, 0), paint="base")
            with s.at(c + V(0, -0.200, 0) + e * 0.1080, x=(e[2], 0, -e[0]), z=e):
                s.box((0, 0, 0), (0.024, 0.060, 0.012), "P3", taper=0.25)
        for a in (0, 1.35, -1.35):
            e = V(math.sin(a), 0, math.cos(a))
            with s.at(c + V(0, -0.235, 0) + e * 0.1080, x=(e[2], 0, -e[0]), z=e):
                s.box((0, 0, 0), (0.030, 0.100, 0.006), "S1", taper=0.2, tint=0.9)
        # long tapering cone in slats, then a many ringed nozzle
        self.rings(c, (0, 1, 0), [(-0.352, -0.300, 0.0960, 0.1040, "S0", 0.70), (-0.362, -0.350, 0.0985, 0.0985, "METAL", 0.8), (-0.476, -0.360, 0.0700, 0.0955, "S1", 0.85), (-0.490, -0.474, 0.0690, 0.0715, "METAL", 0.8)], n=n)
        if not s.light:
            for i in range(20):
                a = math.tau * i / 20
                e = V(math.sin(a), 0, math.cos(a))
                self.bar(c + V(0, -0.474, 0) + e * 0.0705, c + V(0, -0.364, 0) + e * 0.0955, 0.0075, 0.005, up=e, paint="base")
        self.drive(c + V(0, -0.528, 0), 0.0560, depth=0.058, hole=0.42, rim=0.10)

    def deck(self, plan, top, low):
        """Slab wing: plated both sides, with a tall leading face."""
        a, b = [V(x, y, top(x)) for x, y in plan], [V(x, y, low(x)) for x, y in plan]
        self.surface(a[::-1])
        self.surface(b, "shadow")
        for i in range(len(plan)):
            slot = 3 <= i <= 8
            self.surface([b[i], b[i - 1], a[i - 1], a[i]], "mech" if slot else "base")

    def tube(self, c):
        self.shell([octagon(c + V(0, y, 0), r) for y, r in ((-0.185, 0.040), (-0.160, 0.052), (0.120, 0.053), (0.215, 0.054), (0.256, 0.054), (0.286, 0.043))], ends=(None, None))
        for y, back in ((0.286, False), (-0.185, True)):
            r0, r1 = (0.043, 0.030) if not back else (0.040, 0.026)
            outer, mid = octagon(c + V(0, y, 0), r0), octagon(c + V(0, y + (-0.004 if not back else 0.004), 0), r1)
            deep = octagon(c + V(0, y + (-0.060 if not back else 0.035), 0), r1 * 0.92)
            for i in range(8):
                want = V(0, 1 if not back else -1, 0)
                q = V([outer[i - 1], outer[i], mid[i], mid[i - 1]])
                self.surface(q if np.cross(q[1] - q[0], q[2] - q[0]).dot(want) > 0 else q[::-1], "frame")
                q = V([mid[i - 1], mid[i], deep[i], deep[i - 1]])
                inward = c - q.mean(0)
                self.surface(q if np.cross(q[1] - q[0], q[2] - q[0]).dot(inward * V(1, 0, 1)) > 0 else q[::-1], "steel")
            floor = V(deep)
            self.surface(floor if np.cross(floor[1] - floor[0], floor[2] - floor[0])[1] * (1 if not back else -1) > 0 else floor[::-1], "dark")
        for x in (-1, 1):  # clamps that hold the load at the mouth
            self.bar(c + V(x * 0.048, 0.230, 0), c + V(x * 0.048, 0.300, 0), 0.020, 0.018)
            self.bar(c + V(x * 0.048, 0.296, 0), c + V(x * 0.020, 0.302, 0), 0.016, 0.016, 0.012, 0.012)
        self.surface_strips(c)

    def surface_strips(self, c):
        for x in (-1, 1):  # dark side channel with covers
            q = [c + V(x * 0.0545, y, z) for y, z in ((-0.130, -0.017), (0.180, -0.017), (0.180, 0.017), (-0.130, 0.017))]
            q = q if x > 0 else q[::-1]
            self.inlay(q if np.cross(q[1] - q[0], q[2] - q[0])[0] * x > 0 else q[::-1], rim=0.0035, h=0.0026, floor="G1", fill=0.7)
        for y in (-0.090, 0.000, 0.090):
            self.lid(c + V(0, y, 0.0530), 0.036, 0.050, 0.003, tile="P3")
            self.lid(c + V(0, y, -0.0530), 0.036, 0.050, 0.003, (0, 0, -1), tile="S1", tint=0.7)

    def muzzle(self, c):
        ring = [octagon(c + V(0, y, 0), r) for y, r in ((0.334, 0.026), (0.340, 0.025))]
        inner = octagon(c + V(0, 0.340, 0), 0.0185)
        for i in range(8):
            q = V([ring[1][i - 1], ring[1][i], inner[i], inner[i - 1]])
            self.surface(q if np.cross(q[1] - q[0], q[2] - q[0])[1] > 0 else q[::-1], "frame")
        self.barrel(c, 0.300, 0.380, 0.0085)
        for x in (-0.013, 0.013):
            self.lid(c + V(x, 0.260, 0.0258), 0.007, 0.060, 0.0024, tile="S1", tint=0.8)

    def torpedo(self, c):
        s = self.s
        self.rings(c, (0, 1, 0), [(-0.150, 0.080, 0.0105, 0.0105, "S1", 0.75), (-0.030, -0.018, 0.0130, 0.0130, "METAL", 0.8), (0.040, 0.052, 0.0130, 0.0130, "METAL", 0.8), (0.076, 0.140, 0.0148, 0.0148, "P3", 0.95),
                                  (0.140, 0.162, 0.0148, 0.0195, "S0", 0.85), (0.162, 0.232, 0.0195, 0.0080, "P3", 1.0), (0.230, 0.236, 0.0085, 0.0085, "METAL", 0.7)], n=20)
        for a in (0.9, -0.9, 2.3, -2.3):  # red strips along the warhead
            e, g = V(math.sin(a), 0, math.cos(a)), V(math.cos(a), 0, -math.sin(a))
            q = [c + e * 0.0154 + V(0, y, 0) + g * w for y, w in ((0.086, -0.0026), (0.086, 0.0026), (0.134, 0.0026), (0.134, -0.0026))]
            self.ember(q if np.cross(q[1] - q[0], q[2] - q[0]).dot(e) > 0 else q[::-1])
        tip = c + V(0, 0.2362, 0)
        s.tube(tip, tip + V(0, 0.0014, 0), 0.0050, 0.0040, n=12, tiles="HOT", captint=1.0)


def block(f):
    """Upper face of the wing: raised ribs, a vent and the wing root lamp."""
    z = lambda x: 0.072 - (x - 0.106) * 0.075
    n = unit((0.075, 0, 1))
    at = lambda x, y, h=0.0006: V(x, y, z(x) + h)
    f.inlay([at(0.212, 0.052), at(0.262, 0.036), at(0.256, 0.066), at(0.222, 0.078)][::1], rim=0.004, h=0.003, floor="G0")
    for a, b in (((0.120, 0.176), (0.370, 0.054)), ((0.120, -0.180), (0.386, -0.142)), ((0.120, -0.234), (0.386, -0.166))):
        f.trace([at(*a), at(*b)], 0.0060, 0.0036, n, tile="P3", tint=1.05)
    f.trace([at(0.128, 0.150), at(0.128, -0.250)], 0.0100, 0.0040, n, tile="P3", tint=1.05)
    f.lid(at(0.375, -0.158), 0.030, 0.022, 0.0032, n, tile="P3", tint=1.15)
    # recessed frames on the tall leading and trailing faces
    for (x0, y0), (x1, y1), out in ((BLOCK[0], BLOCK[1], 1), (BLOCK[-1], BLOCK[-2], -1)):
        p = lambda t, k: V(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0) + V(0, 0, (0.004 + (x0 + (x1 - x0) * t - 0.106) * 0.030) * (1 - k) + z(x0 + (x1 - x0) * t) * k)
        d = unit((y1 - y0, x0 - x1, 0)) * -out
        for t0, t1, k0, k1 in ((0.10, 0.42, 0.24, 0.80), (0.70, 0.82, 0.0, 0.62)):
            q = [p(t0, k0), p(t1, k0), p(t1 - 0.03, k1), p(t0, k1)]
            q = [v + d * 0.0006 for v in q]
            f.border(q if np.cross(q[1] - q[0], q[2] - q[0]).dot(d) > 0 else q[::-1], 0.0035, 0.0028)


def cabin(f):
    s = f.s
    f.lid((0, 0.170, 0.0265), 0.044, 0.060, 0.003, (0, 0.07, 1), tile="P3")
    # ribbed roof between the wings, ahead of the drive
    f.slats((-0.088, 0.116, 0.0405), (0.088, 0.116, 0.0405), (0.095, -0.076, 0.0515), (-0.095, -0.076, 0.0515), 15, h=0.0055, tint=0.62)
    for x in (-0.050, 0.050):
        f.bar((x, 0.120, 0.044), (x, -0.078, 0.055), 0.014, 0.010, paint="frame")
    with s.mirrored():
        # slatted cheek between the roof and the wing
        f.slats((0.056, 0.150, 0.022), (0.092, 0.120, 0.012), (0.092, 0.040, 0.012), (0.056, 0.060, 0.026), 6, h=0.004, tint=0.8)
        f.slats((0.0880, 0.150, -0.040), (0.0880, 0.150, -0.022), (0.0880, 0.060, -0.022), (0.0880, 0.060, -0.040), 7, h=0.003, tint=0.8)
        f.lid((0.0868, 0.030, -0.075), 0.040, 0.070, 0.0034, (1, 0, 0.02), tile="P3")
        f.lid((0.0862, -0.120, -0.080), 0.046, 0.120, 0.0034, (1, 0, 0.02), tile="S1", tint=0.75)
        f.lid((0.0862, -0.260, -0.080), 0.036, 0.060, 0.0034, (1, 0, 0.02), tile="P3", tint=0.8)
        # bomb doors
        for y in (-0.230, -0.080, 0.070):
            f.lid((0.052, y, -0.1405), 0.052, 0.130, 0.0036, (0.52, 0, -1), tile="P3", tint=0.75)
        for x, y in ((0.030, 0.190), (0.064, -0.290)):
            f.hatch((x, y, -0.158 if x < 0.05 else -0.1300), 0.011, (0.3, 0, -1))
        f.hose([(0.098, -0.170, 0.066), (0.100, -0.140, 0.080), (0.100, -0.060, 0.080), (0.104, 0.000, 0.074)], 0.0036, 0.8)


def outrigger(f):
    s = f.s
    f.barrel(HUB + V(0.018, 0, -0.010), 0.010, 0.080, 0.0050)
    f.clasp(HUB + V(0.020, 0, 0.012), -0.180, 0.034, 8, (0.012, 0.040, 0.0040), first=0.39, tile="S1", tint=0.8)
    for z in (0.034, -0.020):
        s.tube(HUB + V(-0.020, -0.085, z), HUB + V(0.016, -0.085, z), 0.018, n=18, tiles="S0", cap0=True, tint=0.75)
    for corners, up in ((UPPER, 1), (LOWER, -1)):
        a, b, c, d = (V(p) for p in corners)
        n = unit(np.cross(b - a, d - a))
        for sg in (1, -1):
            at = lambda u, v: (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v + n * sg * 0.0036
            m = n * sg
            f.trace([at(0.16, 0.10), at(0.52, 0.26), at(0.16, 0.42)], 0.0028, 0.0018, m, tint=0.75)
            f.trace([at(0.16, 0.58), at(0.52, 0.72), at(0.16, 0.88)], 0.0028, 0.0018, m, tint=0.75)
            f.lid(at(0.56, 0.36), 0.014, 0.020, 0.0026, m, tile="S1", tint=0.6)
            f.lid(at(0.56, 0.62), 0.014, 0.020, 0.0026, m, tile="S1", tint=0.6)
            for v0, v1 in ((0.10, 0.46), (0.54, 0.90)):  # ribbed outer band
                q = [at(0.785, v0), at(0.785, v1), at(0.895, v1 - 0.01), at(0.895, v0 + 0.01)]
                f.slats(*(q if np.cross(q[1] - q[0], q[2] - q[0]).dot(m) > 0 else (q[1], q[0], q[3], q[2])), 4, h=0.0030, tint=0.5)
            # slim cylinder let into the long inner rim
            p0, p1 = a + (d - a) * 0.08 + m * 0.0088 + (b - a) * 0.050, a + (d - a) * 0.36 + m * 0.0088 + (b - a) * 0.050
            s.tube(p0, p1, 0.0030, n=8, cap0=True, tiles="P3")
            s.tube(p0 + (p1 - p0) * 0.12, p0 + (p1 - p0) * 0.45, 0.0044, n=8, cap0=True, tiles="P3")


def build():
    s = extinction.build(Extinction)
    f = Extinction(s)
    cabin(f)
    with s.mirrored():
        block(f)
        outrigger(f)
        s.lamp((0.386, -0.198, 0.056), size=0.0024)
        s.lamp(HUB + V(0.036, -0.190, 0.012), (1, 0, 0), size=0.0026, kind="strobe")
        s.lamp(V(UPPER[3]) + V(0, 0, 0.010), size=0.0022)
        s.lamp(V(LOWER[0]) + V(0, 0.002, -0.006), (0, 0, -1), size=0.0020)
    s.lamp((0, -0.200, DRIVE_Z + 0.116), size=0.0034, kind="beacon")
    return s
