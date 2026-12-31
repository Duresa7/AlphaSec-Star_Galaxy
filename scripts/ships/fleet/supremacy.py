"""Mark VI Supremacy-class starfighter. Pale grey frames round near black panels."""


import numpy as np

from fleet.small import Finished
from kit import V, unit
from shapes import supremacy
from shapes.supremacy import LOWER, RAIL, THRUST, UPPER, flatten


def sides(corners, h):
    """The same flat outline on both faces of a panel, each seen from its own side."""
    p = V(corners)
    n = unit(np.cross(p[1] - p[0], p[2] - p[0]))
    return ([q + n * h for q in p], n), ([q - n * h for q in p][::-1], -n)


class Supremacy(Finished):
    plates = 0.120
    busy = 0.22

    def window(self, rings):
        """Glazed face: panes round a flat one, under a brow and over an armoured chin."""
        s = self.s
        a, b = rings
        k = len(a)
        for i in range(k):
            side = min(i, k - i) if i else 0
            pane = side in (0, 1, 2, 3)
            self.facing([a[i - 1], b[i - 1], b[i], a[i]], (0, -0.12, 0), "glass" if pane else "base")
        self.facing(b, (0, -0.12, 0), "glass")
        for ring, r in ((a, 0.0042), (b, 0.0032)):
            s.pipe([*ring, ring[0]], r, n=8, tiles="P3", tint=0.95)
        for i in range(k):
            s.pipe([a[i], b[i]], 0.0032, n=8, tiles="P3", tint=0.95)
        for sign in (-1, 1):  # red strip each side of the face
            self.bar((sign * 0.0805, -0.084, 0.022), (sign * 0.0790, -0.058, 0.022), 0.012, 0.050)
            self.ember([V(sign * x, -0.0574, z) for x, z in ((0.0762, 0.036), (0.0818, 0.036), (0.0818, 0.008), (0.0762, 0.008))], out=(0, 1, 0))

    def thruster(self, at):
        self.cased(at, -0.345, -0.246, 0.0300, 8, n=32, coat="S0", tint=0.95)
        self.rings(at, (0, 1, 0), [(-0.246, -0.232, 0.0310, 0.0300, "P3", 1.0), (-0.232, -0.205, 0.0280, 0.0170, "P3", 0.92), (-0.209, -0.196, 0.0140, 0.0115, "METAL", 0.6),
                                   (-0.290, -0.284, 0.0312, 0.0312, "METAL", 0.7), (-0.352, -0.340, 0.0280, 0.0312, "P3", 0.95)], n=28)
        self.clasp(at, -0.265, 0.0300, 6, (0.007, 0.022, 0.0035), first=0.3, tile="P3")
        self.clasp(at, -0.315, 0.0300, 8, (0.005, 0.034, 0.0030), tile="METAL", tint=0.55)
        self.drive(at + V(0, -0.386, 0), 0.0235, depth=0.052)
        # feed lines down into the pod
        for x in (-0.012, 0.012):
            self.hose([at + V(x, -0.222, -0.012), at + V(x, -0.205, -0.030), at + V(x * 0.6, -0.190, -0.040)], 0.0032, 0.7)

    def recess(self, corners):
        """The sunken inner bay of the lower panel: machinery between two pale struts."""
        s = self.s
        self.board(corners, 0.0030, paint="dark", rim="shadow")
        for (q, n), sign in zip(sides(corners, 0.0032), (1, -1)):
            a, b, c, d = (q if sign > 0 else q[::-1])  # rail bow, notch, step, rail stern
            at = lambda u, v: (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
            order = lambda pts: pts if sign > 0 else pts[::-1]
            with s.painted("S1"):
                for u0, u1, v0, v1, t in ((0.0, 0.42, 0.0, 0.22, 0.42), (0.0, 0.34, 0.66, 1.0, 0.42), (0.80, 0.90, 0.0, 1.0, 0.60), (0.91, 1.0, 0.0, 1.0, 0.45)):
                    self.surface(order([at(u0, v0) + n * 0.0012, at(u1, v0) + n * 0.0012, at(u1, v1) + n * 0.0012, at(u0, v1) + n * 0.0012]), "shadow" if u0 > 0.7 else "mech")
            if not s.light:
                s.greeble(order([at(0.40, 0.03), at(0.78, 0.03), at(0.78, 0.36), at(0.40, 0.36)]), 26, size=(0.010, 0.030), height=(0.001, 0.0030), tiles=("S0", "G0", "METAL"), margin=0)
                s.greeble(order([at(0.34, 0.62), at(0.78, 0.62), at(0.78, 0.96), at(0.34, 0.96)]), 26, size=(0.010, 0.030), height=(0.001, 0.0030), tiles=("S0", "G0", "METAL"), margin=0)
                for u, v in ((0.60, 0.20), (0.52, 0.80)):
                    self.ember(order([at(u, v) + n * 0.0034, at(u + 0.03, v) + n * 0.0034, at(u + 0.03, v + 0.03) + n * 0.0034, at(u, v + 0.03) + n * 0.0034]))
            for v in (0.42, 0.52):  # the two pale struts
                self.bar(at(0.02, v) + n * 0.002, at(0.80, v + 0.02) + n * 0.002, 0.011, 0.007, up=n)

    def socket(self, c, a, b, n):
        s = self.s
        ring = [(-0.4, 1), (0.4, 1), (1, 0.45), (1, -0.45), (0.4, -1), (-0.4, -1), (-1, -0.45), (-1, 0.45)]
        q = [c + a * x * 0.040 + b * y * 0.050 for x, y in ring]
        self.surface([p - n * 0.004 for p in (q if np.cross(q[1] - q[0], q[2] - q[1]).dot(n) > 0 else q[::-1])], "mech")
        for i in range(8):
            self.bar(q[i - 1], q[i], 0.012, 0.018, up=n)
        self.bar(c + a * 0.040, c + a * 0.082, 0.018, 0.016, 0.013, 0.009, up=n)
        s.tube(c - n * 0.006, c + n * 0.010, 0.016, 0.013, n=16, tiles="METAL", capuv="HATCH", tint=0.8)
        if not s.light:
            for x, y in ((-0.45, 0.45), (0.45, -0.45), (-0.45, -0.45), (0.45, 0.45)):
                self.lid(c + a * x * 0.040 + b * y * 0.050 - n * 0.004, 0.010, 0.016, 0.007, n, b, tile="S0", tint=0.6)


def panels(f):
    """Creases, ribs and covers of the large panels, on both of their faces."""
    upper, lower = flatten(UPPER), flatten(LOWER)
    for q, n in sides(upper, 0.0032):
        a, b, c, d = q if n[2] > 0 else (q[::-1])
        at = lambda u, v: (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
        f.trace([at(0.12, 0.42), at(0.42, 0.40), at(0.62, 0.62), at(0.88, 0.62)], 0.0030, 0.0018, n, tint=0.75)
        f.trace([at(0.42, 0.40), at(0.66, 0.16)], 0.0030, 0.0018, n, tint=0.75)
        f.lid(at(0.72, 0.68), 0.014, 0.018, 0.0024, n, tile="S1", tint=0.6)
    for q, n in sides(lower, 0.0040):
        tip, of, oa, st, no, ro = q if np.linalg.norm(V(q[0]) - V(lower[0])) < 0.05 else q[::-1]
        mix = lambda p, r, t: V(p) * (1 - t) + V(r) * t
        f.trace([mix(tip, ro, 0.42), mix(mix(tip, of, 0.40), mix(ro, no, 0.5), 0.42)], 0.0030, 0.0018, n, tint=0.75)
        f.trace([mix(tip, ro, 0.70), mix(ro, no, 0.30) + (tip - ro) * 0.10, mix(ro, no, 0.66) + (tip - ro) * 0.10], 0.0030, 0.0018, n, tint=0.75)
        f.trace([mix(ro, no, 0.66) + (tip - ro) * 0.10, mix(tip, of, 0.62) + (ro - tip) * 0.05], 0.0030, 0.0018, n, tint=0.75)
        f.lid(mix(ro, no, 0.80) + (tip - ro) * 0.12, 0.022, 0.040, 0.0026, n, tile="S1", tint=0.55)
        # ribbed outer band behind the notch
        x0, x1 = mix(no, of, 0.36), mix(st, oa, 0.26)
        y0, y1 = mix(no, of, 0.80), mix(st, oa, 0.76)
        band = [x0 + (x1 - x0) * 0.02, x1 + (x0 - x1) * 0.13, y1 + (y0 - y1) * 0.16, y0]
        side = np.cross(band[1] - band[0], band[3] - band[0]).dot(n)
        f.slats(*(band if side > 0 else (band[1], band[0], band[3], band[2])), 13, h=0.0030, tint=0.42)
        # slim covers let into the frame
        for u, v in ((0.16, 0.07), (0.80, 0.07)):
            p, d = mix(tip, of, u), unit(of - tip)
            inward = unit(np.cross(n, d))
            inward = inward if inward.dot(ro - tip) > 0 else -inward
            f.lid(p + inward * 0.0085 + n * 0.0046, 0.0050, 0.052, 0.0020, n, d, tile="S1", tint=0.8)


def pod(f):
    s = f.s
    f.lid((0, -0.205, 0.1015), 0.020, 0.030, 0.004, (0, -0.1, 1), tile="S1", tint=0.7)
    f.rings((0, -0.125, 0.110), (0, 0.18, 1), [(0, 0.0085, 0.0125, 0.0115, "METAL", 0.8)], n=18)
    s.lamp((0, -0.123, 0.1195), size=0.0036, kind="beacon")
    f.hatch((0, -0.150, -0.0665), 0.020, (0, 0, -1))
    with s.mirrored():
        f.lid((0.060, -0.150, 0.0800), 0.022, 0.034, 0.0030, (0.80, 0, 0.9), tile="P3")
        f.lid((0.0865, -0.150, 0.030), 0.012, 0.030, 0.0026, (1, 0, 0.12), tile="S1", tint=0.7)
        f.barrel((0.039, 0, -0.064), -0.030, 0.008, 0.0058)
        # gap between pod and struts full of lines
        for z in (-0.004, -0.016, -0.028):
            f.hose([(0.080, -0.120, z), (0.120, -0.125, z - 0.012), (0.172, -0.135, -0.048)], 0.0030, 0.6)
        f.lid((0.132, -0.085, 0.0115), 0.026, 0.052, 0.0035, (0.52, 0, 1), (1, 0, -0.52), tile="P3")
        f.hose([(0.086, -0.070, 0.044), (0.130, -0.062, 0.022), (0.176, -0.052, -0.012)], 0.0026, 0.9)


def rail(f):
    c = RAIL + V(-0.004, 0, 0.004)
    f.rings(c, (0, 1, 0), [(0.030, 0.052, 0.0178, 0.0178, "S0", 0.6), (0.092, 0.112, 0.0178, 0.0178, "S0", 0.6), (-0.322, -0.304, 0.0178, 0.0178, "S0", 0.6), (-0.262, -0.244, 0.0178, 0.0178, "S0", 0.6),
                           (0.118, 0.186, 0.0110, 0.0060, "P3", 0.95)], n=16)
    f.clasp(c, 0.072, 0.0165, 6, (0.006, 0.030, 0.0030), tile="METAL", tint=0.6)
    f.clasp(c, -0.283, 0.0165, 6, (0.006, 0.030, 0.0030), tile="METAL", tint=0.6)
    for y in (-0.400, -0.360, -0.180, -0.050):
        f.lid(RAIL + V(0, y, 0.0125), 0.014, 0.026, 0.0030, tile="S1", tint=0.8)
    tip = flatten(LOWER)[0] + V(-0.006, 0, 0.004)
    f.rings(tip, (0, 1, 0), [(-0.100, -0.058, 0.0075, 0.0100, "P3", 0.95), (-0.046, -0.038, 0.0108, 0.0108, "S0", 0.6), (-0.022, -0.014, 0.0108, 0.0108, "S0", 0.6)], n=16)
    f.barrel(tip, 0.006, 0.052, 0.0052)


def build():
    s = supremacy.build(Supremacy)
    f = Supremacy(s)
    pod(f)
    with s.mirrored():
        panels(f)
        rail(f)
        for corners in (UPPER,):
            s.lamp(flatten(corners)[2] + V(0.002, 0.004, 0.006), size=0.0020)
        s.lamp(flatten(LOWER)[1] + V(0.004, 0, -0.004), (1, 0, -0.5), size=0.0020)
        s.lamp(THRUST + V(0, -0.240, 0.034), kind="strobe", size=0.0022)
    return s
