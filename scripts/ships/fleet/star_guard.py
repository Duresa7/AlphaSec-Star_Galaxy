"""FT-8 Star Guard. Ivory plates with yellow and red trim over brown machinery."""

import math

import numpy as np

from fleet.small import Finished
from kit import V, unit
from shapes import star_guard
from shapes.star_guard import ENGINE, FOREPLANE, GUN, HULL, deck, on_wing


class StarGuard(Finished):
    busy = 0.16

    def pod(self, at, y0, y1, r):
        self.cased(at, y0, y1, r, 6, n=24, coat="P3")
        for y in (y0 + 0.022, y0 + 0.052, y1 - 0.020):
            self.s.tube(at + V(0, y, 0), at + V(0, y + 0.011, 0), r * 1.07, n=20, tiles="S0", cap0=True, tint=0.6)
        self.clasp(at, (y0 + y1) / 2 - 0.004, r, 4, (0.008, 0.030, 0.0035), first=0.4, tile="P3")

    def drum(self, at):
        s = self.s
        # brown drum in long plates, white lip and spike in front, white collar behind
        self.cased(at, -0.335, -0.088, 0.0425, 10, n=40, coat="S0", tint=1.0)
        self.rings(at, (0, 1, 0), [(-0.100, -0.072, 0.0445, 0.0445, "P3", 1.0), (-0.072, -0.052, 0.0445, 0.0370, "P3", 0.92),
                                   (-0.250, -0.243, 0.0440, 0.0440, "METAL", 0.8), (-0.300, -0.294, 0.0440, 0.0440, "METAL", 0.8), (-0.326, -0.319, 0.0445, 0.0445, "METAL", 0.6),
                                   (-0.352, -0.335, 0.0400, 0.0445, "P3", 1.0), (-0.396, -0.352, 0.0350, 0.0400, "P3", 0.9), (-0.440, -0.392, 0.0240, 0.0250, "RIBS", 0.6)], n=36)
        lip = at + V(0, -0.0518, 0)
        s.annulus(lip, (0, 1, 0), 0.0370, 0.0300, n=36, kind="METAL", tint=1.0)
        s.annulus(lip + V(0, 0.0002, 0), (0, 1, 0), 0.0300, 0.001, n=30, kind="RIBS", tint=0.13)
        self.rings(at, (0, 1, 0), [(-0.060, -0.044, 0.0180, 0.0135, "S0", 0.55), (-0.046, -0.016, 0.0120, 0.0010, "METAL", 0.95)], n=20)
        if not s.light:
            for i in range(9):  # intake vanes
                a = math.tau * i / 9
                e = V(math.sin(a), 0, math.cos(a))
                with s.at(lip + e * 0.022, x=(e[2], 0, -e[0]), z=e):
                    s.box((0, -0.004, -0.008), (0.0022, 0.008, 0.016), "METAL", tint=0.8, taper=0)
        self.clasp(at, -0.372, 0.0378, 8, (0.012, 0.030, 0.0050), tile="P3", tint=1.0)
        self.clasp(at, -0.170, 0.0425, 5, (0.0055, 0.120, 0.0040), first=0.2, tile="P3", tint=1.05)
        self.clasp(at, -0.215, 0.0425, 5, (0.015, 0.046, 0.0032), first=0.85, tile="S1", tint=0.75)
        self.clasp(at, -0.120, 0.0425, 8, (0.006, 0.010, 0.0030), first=0.5, tile="METAL", tint=0.5)
        self.clasp(at, -0.275, 0.0425, 10, (0.010, 0.016, 0.0028), first=0.1, tile="S0", tint=0.6)
        for a in (0.9, 2.6, 4.4):
            e, g = V(math.sin(a), 0, math.cos(a)), V(math.sin(a + 0.16), 0, math.cos(a + 0.16))
            self.hose([at + e * 0.044 + V(0, -0.300, 0), at + e * 0.047 + V(0, -0.330, 0), at + g * 0.042 + V(0, -0.392, 0), at + g * 0.027 + V(0, -0.420, 0)], 0.0024, 0.6)

    def bell(self, at):
        s = self.s
        self.drive(at + V(0, -0.505, 0), 0.0385, depth=0.074, rim=0.10)
        self.rings(at, (0, 1, 0), [(-0.446, -0.434, 0.0440, 0.0405, "S0", 0.55), (-0.506, -0.496, 0.0455, 0.0445, "S0", 0.62)], n=36)
        # eight heavy ribs hold the bell inside an open cage
        if s.light:
            return
        for i in range(8):
            a = math.tau * (i + 0.5) / 8
            e = V(math.sin(a), 0, math.cos(a))
            with s.at(at + e * 0.0400, x=(e[2], 0, -e[0]), z=e):
                s.box((0, -0.468, 0), (0.0110, 0.070, 0.0062), "S0", tint=0.62)


def spine(f):
    """Machinery let into the deck behind the canopy, with the ion gun on top."""
    s = f.s
    f.inlay([V(-0.0445, -0.330, 0.0547), V(0.0445, -0.330, 0.0547), V(0.0445, -0.066, 0.0670), V(-0.0445, -0.066, 0.0670)], rim=0.004, h=0.0045, floor="G1", fill=1.3)
    for x in (-0.018, 0.018):
        f.lid((x, -0.110, 0.069), 0.005, 0.060, 0.005, (0, -0.045, 1), tile="P3")
        f.lid((x, -0.262, 0.0625), 0.005, 0.070, 0.004, (0, -0.045, 1), tile="P3")
        for y in (-0.170, -0.186, -0.202):
            f.lid((x * 1.1, y, 0.066), 0.018, 0.010, 0.012, tile="S0", tint=0.6)
    gun = V(0, 0, 0.0860)
    f.rings(gun, (0, 1, 0), [(-0.272, -0.262, 0.0085, 0.0115, "METAL", 0.6), (-0.262, -0.190, 0.0118, 0.0118, "P3", 0.92), (-0.240, -0.232, 0.0128, 0.0128, "S0", 0.6),
                             (-0.205, -0.198, 0.0128, 0.0128, "S0", 0.6), (-0.190, -0.176, 0.0098, 0.0098, "METAL", 0.6), (-0.176, -0.140, 0.0078, 0.0082, "P3", 0.95)], n=18)
    s.tube(gun + V(0, -0.140, 0), gun + V(0, -0.1396, 0), 0.0055, n=14, tint=0.08)
    f.bar((0, -0.245, 0.060), (0, -0.205, 0.062), 0.012, 0.034, paint="mech")
    # machinery in the stern wall, under a pair of covers
    f.inlay([V(-0.036, -0.3352, -0.034), V(0.036, -0.3352, -0.034), V(0.036, -0.3352, 0.014), V(-0.036, -0.3352, 0.014)], rim=0.005, h=0.004, floor="G1", fill=1.2)
    for x in (-0.020, 0.020):
        f.lid((x, -0.3352, 0.034), 0.034, 0.022, 0.004, (0, -1, 0), (0, 0, 1), tile="S0", tint=0.8)
    # vents between canopy and machinery
    f.slats((-0.026, 0.004, 0.0706), (0.026, 0.004, 0.0706), (0.026, -0.060, 0.0685), (-0.026, -0.060, 0.0685), 9, h=0.0030, tint=1.1)


def nose(f):
    """The dark channel that runs down the nose, with its sensor window."""
    s = f.s
    rows = [(y, d[0], d[1]) for y, d, *_ in HULL[5:]]
    for (y0, x0, z0), (y1, x1, z1) in zip(rows, rows[1:]):
        a, b = max(0.004, x0 - 0.010), max(0.003, x1 - 0.010)
        q = [V(-a, y0, z0), V(a, y0, z0), V(b, y1, z1), V(-b, y1, z1)]
        with s.painted("G1"):
            f.surface([p + V(0, 0, 0.0004) for p in q], "mech")
        s.greeble([p + V(0, 0, 0.0006) for p in q], 9, size=(0.003, 0.010), height=(0.001, 0.0035), tiles=("S0", "G0", "METAL"), margin=0)
    for x in (-0.008, 0.008):  # two pale slots ahead of the windscreen
        f.lid((x, 0.300, 0.054), 0.010, 0.022, 0.0030, (0, 0.30, 1), tile="P3")
    n = unit(V(0, 0.70, 1))
    f.ember([V(-0.006, 0.408, 0.0150), V(0.006, 0.408, 0.0150), V(0.005, 0.424, 0.0052), V(-0.005, 0.424, 0.0052)] + n * 0.0035)
    f.lid((0, 0.484, -0.036), 0.018, 0.012, 0.003, (0, 0.9, 1), tile="S0", tint=0.7)


def wing(f):
    s = f.s
    n = unit(np.cross(on_wing(0.5, 1) - on_wing(0.5, 0), on_wing(1, 0.5) - on_wing(0, 0.5)))
    n = n if n[2] > 0 else -n
    at = lambda u, v, z=0.0132: on_wing(u, v, 0) + n * z
    # openings in the skin, from the launchers out to the cannon
    f.inlay([at(0.36, 0.30, 0.0125), at(0.36, 0.84, 0.0125), at(0.50, 0.80, 0.0117), at(0.50, 0.44, 0.0117)], rim=0.004, h=0.003, floor="G1", fill=1.5)
    f.inlay([at(0.60, 0.44, 0.0112), at(0.60, 0.80, 0.0112), at(0.75, 0.74, 0.0104), at(0.75, 0.48, 0.0104)], rim=0.004, h=0.003, floor="G0", fill=1.2)
    f.inlay([at(0.87, 0.40, 0.0098), at(0.87, 0.66, 0.0098), at(0.93, 0.62, 0.0094), at(0.93, 0.44, 0.0094)], rim=0.003, h=0.0026, floor="G0", fill=1.0)
    for (u, v), (w, l) in zip(((0.545, 0.62), (0.545, 0.24), (0.80, 0.56), (0.20, 0.78)), ((0.016, 0.034), (0.020, 0.028), (0.010, 0.020), (0.030, 0.026))):
        f.lid(at(u, v, 0.0114 if u > 0.4 else 0.0122), w, l, 0.0026, n, tile="P3")
    for u in (0.47, 0.77):  # hinge fairings on the flap
        f.lid(at(u, 0.88, 0.0105), 0.010, 0.040, 0.0045, n, tile="P3")
    # red flash along the trailing half and a yellow band at the root
    with s.painted():
        f.board([at(0.40, 0.900, 0), at(0.985, 0.900, 0), at(0.985, 1.004, 0), at(0.40, 1.004, 0)], 0.0088, "trim", "trim")
        f.board([at(0.52, 0.80, 0), at(0.565, 0.80, 0), at(0.565, 0.91, 0), at(0.52, 0.91, 0)], 0.0122, "trim", "trim")
    f.board([at(0.345, 0.70, 0), at(0.385, 0.70, 0), at(0.385, 1.002, 0), at(0.345, 1.002, 0)], 0.0118, "stripe", "stripe")
    f.border([at(0.04, 0.12, 0.0124), at(0.98, 0.12, 0.0086), at(0.98, 0.17, 0.0088), at(0.04, 0.15, 0.0126)], 0.002, 0.0016)
    # launch tubes under both shelters, seen from ahead
    for sign, h in ((1, 0.034), (-1, 0.027)):
        for u in (0.180, 0.270):
            c = on_wing(u, 0.10) + n * sign * h * (0.95 if u < 0.2 else 0.72)
            f.rings(c, (0, 1, 0), [(-0.020, 0.010, 0.0085, 0.0085, "METAL", 0.85), (0.009, 0.013, 0.0095, 0.0095, "P3", 1.0)], n=16)
            s.tube(c + V(0, 0.0130, 0), c + V(0, 0.0134, 0), 0.0070, n=14, tint=0.08)
        if sign > 0:  # crossed ribs pressed into the roof of the shelter
            a, b, c, d = (on_wing(u, v, z) + n * 0.0010 for u, v, z in ((0.15, 0.14, 0.0452), (0.31, 0.16, 0.0348), (0.32, 0.58, 0.0342), (0.15, 0.58, 0.0452)))
            up = unit(np.cross(b - a, d - a))
            up = up if up[2] > 0 else -up
            f.trace([a, c], 0.003, 0.0016, up, tile="P3")
            f.trace([b, d], 0.003, 0.0016, up, tile="P3")
    # yellow tip of the foreplane
    p = [V(x) for x in FOREPLANE]
    mix = lambda a, b, t: a * (1 - t) + b * t
    f.board([mix(p[0], p[1], 0.86), p[1] + (p[1] - p[0]) * 0.012, p[2] + (p[2] - p[3]) * 0.012, mix(p[3], p[2], 0.86)], 0.0056, "stripe", "stripe")


def flank(f):
    """Yellow flash beside the spine, brown service bays between hull and engine."""
    s = f.s
    (y0, a0, b0), (y1, a1, b1) = ((y, V(p[0], y, p[1]), V(q[0], y, q[1])) for y, p, q, *_ in HULL[:2])
    mix = lambda t, k: (a0 * (1 - k) + b0 * k) * (1 - t) + (a1 * (1 - k) + b1 * k) * t
    f.board([mix(0.02, 0.16), mix(0.97, 0.16), mix(0.90, 0.56), mix(0.02, 0.56)], 0.0020, "stripe", "stripe")
    for y0, y1 in ((-0.305, -0.205), (-0.165, -0.075)):
        with s.at((0.0785, (y0 + y1) / 2, 0.028), x=(0, 1, 0), y=(-0.35, 0, 1)):
            f.inlay([(-(y1 - y0) / 2, -0.014, 0), ((y1 - y0) / 2, -0.014, 0), ((y1 - y0) / 2, 0.014, 0), (-(y1 - y0) / 2, 0.014, 0)], rim=0.003, h=0.0035, floor="G1", fill=1.4)
    f.hatch((0.0765, 0.060, 0.000), 0.010, (1, 0, -0.1))
    f.lid((0.0748, 0.120, 0.034), 0.014, 0.050, 0.0025, (1, 0, 0.35))
    f.hose([(0.080, -0.030, 0.030), (0.086, -0.045, 0.030), (0.088, -0.070, 0.026)], 0.0024, 0.7)


def build():
    s = star_guard.build(StarGuard)
    f = StarGuard(s)
    spine(f)
    nose(f)
    with s.mirrored():
        wing(f)
        flank(f)
        f.barrel(GUN, -0.108, 0.018, 0.0062)
        s.tube(GUN + V(0, -0.262, 0), GUN + V(0, -0.246, 0), 0.0110, 0.0155, cap0=True, n=18, tiles="METAL", tint=0.7)
        s.lamp(GUN + V(0.0175, -0.180, 0), (1, 0, 0), kind="strobe", size=0.0024)
        s.lamp(ENGINE + V(0, -0.470, 0.110), size=0.0020)
        x, z = deck(-0.30)
        s.lamp((x, -0.326, z + 0.002), size=0.0018)
    s.lamp((0, 0.470, -0.072), (0, 0, -1), size=0.0020)
    return s
