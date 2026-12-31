"""Mark VI Supremacy-class starfighter: proportions measured from four SWTOR pictures.

A small faceted pod between two rails. Each rail carries a kite shaped panel above and a
far larger one below, whose long point reaches ahead of the cockpit and ends in a cannon.
"""

import numpy as np

from kit import Ship, V, unit
from shapes.small import Form, half

# outer panel corners. Each panel lies in one plane through its rail.
UPPER = [V(0.196, 0.076, -0.030), V(0.372, 0.084, 0.172), V(0.388, -0.191, 0.190), V(0.204, -0.403, -0.021)]
LOWER = [V(0.180, 0.567, -0.056), V(0.512, 0.190, -0.293), V(0.538, -0.154, -0.312), V(0.445, -0.251, -0.245), V(0.442, 0.064, -0.243), V(0.190, 0.068, -0.063)]
RECESS = [LOWER[5], LOWER[4], LOWER[3], V(0.192, -0.468, -0.066)]
RAIL = V(0.188, 0, -0.050)
THRUST = V(0.070, 0, 0.062)

# sections of the pod from the stern to the brow: crown, shoulder, waist, hip and keel
POD = [
    (-0.262, (0.030, 0.060), (0.056, 0.044), (0.062, 0.006), (0.044, -0.026), (0.022, -0.036)),
    (-0.215, (0.034, 0.088), (0.074, 0.058), (0.080, 0.008), (0.058, -0.040), (0.030, -0.052)),
    (-0.100, (0.036, 0.100), (0.086, 0.054), (0.088, 0.004), (0.064, -0.050), (0.040, -0.066)),
    (-0.072, (0.034, 0.096), (0.074, 0.052), (0.078, 0.000), (0.060, -0.050), (0.040, -0.068)),
]
# the glazed face, from the brow ring to the flat pane at the front
FACE = [(0.034, 0.096), (0.074, 0.052), (0.078, 0.000), (0.060, -0.050), (0.030, -0.064)]
PANE_Y = -0.026
PANE = [(0.013, 0.052), (0.030, 0.036), (0.034, -0.002), (0.026, -0.036), (0.011, -0.046)]


def on_panel(corners, a, b):
    """Point of a four cornered panel: a from its rail outward, b from its leading edge aft."""
    p, q, r, t = corners
    return (p * (1 - a) + q * a) * (1 - b) + (t * (1 - a) + r * a) * b


def flatten(points):
    """Corners read from pictures are never quite in one plane. This puts them there."""
    p = V(points)
    m = p.mean(0)
    n = np.linalg.svd(p - m)[2][2]
    return [q - n * (q - m).dot(n) for q in p]


def layout(f):
    s = f.s
    f.shell([half(y, *p) for y, *p in POD], lambda i, j: "shadow" if i in (4, 5, 6) else "base", ends=("dark", None))
    f.window([half(POD[-1][0], *FACE), half(PANE_Y, *PANE)])
    # cowl over the brow
    f.bar((0, -0.215, 0.092), (0, -0.090, 0.107), 0.036, 0.018, 0.034, 0.020)
    f.bar((0, -0.092, 0.107), (0, -0.040, 0.082), 0.030, 0.016, 0.020, 0.010, paint="dark")
    # beam that carries both engines
    f.bar((-0.085, -0.255, 0.058), (0.085, -0.255, 0.058), 0.050, 0.030, up=(0, 0, 1))

    upper, lower, recess = flatten(UPPER), flatten(LOWER), flatten(RECESS)
    with s.mirrored():
        f.shell([[V(x, y, z) for x, z in ((0.026, -0.046), (0.052, -0.046), (0.046, -0.080), (0.030, -0.080))]
                 for y in (-0.120, -0.024)], ends=("shadow", "base"))
        s.tube((0.039, -0.030, -0.064), (0.039, -0.008, -0.064), 0.0095, n=12)
        s.tube((0.039, -0.010, -0.064), (0.039, 0.002, -0.064), 0.0055, n=10, tint=0.6)
        f.thruster(THRUST)
        # struts from the pod down to the rail
        f.bar((0.078, -0.095, 0.034), (0.186, -0.075, -0.030), 0.050, 0.024, 0.040, 0.018)
        f.bar((0.074, -0.175, 0.024), (0.186, -0.190, -0.034), 0.046, 0.022, 0.040, 0.018)
        f.bar((0.060, -0.140, -0.030), (0.180, -0.130, -0.054), 0.090, 0.012, 0.070, 0.010, paint="dark")
        # rail
        f.bar(RAIL + V(0, -0.445, 0), RAIL + V(0, 0.165, 0), 0.026, 0.026, 0.024, 0.024, paint="base")
        for y0, y1, r in ((-0.330, -0.235, 0.0165), (0.020, 0.120, 0.0165)):
            s.tube(RAIL + V(-0.004, y0, 0.004), RAIL + V(-0.004, y1, 0.004), r, cap0=True, n=12)
        f.framed(upper, 0.0065, 0.019)
        f.framed(lower, 0.0085, [0.017, 0.017, 0.017, 0.022, 0.022, 0.017], spars=[(lower[4], (lower[1] + lower[2]) / 2, 0.006)])
        f.recess(recess)
        # cannon at the point of the lower panel
        tip = lower[0]
        s.tube(tip + V(-0.006, -0.060, 0.004), tip + V(-0.006, 0.012, 0.004), 0.0095, cap0=True, n=12)
        s.tube(tip + V(-0.006, 0.010, 0.004), tip + V(-0.006, 0.048, 0.004), 0.0045, n=10)
        # eight sided socket and its prong on the inner face of the upper panel
        n = unit(np.cross(upper[1] - upper[0], upper[2] - upper[0]))
        n = n if n[0] < 0 else -n
        c = on_panel(upper, 0.17, 0.30) + n * 0.014
        a, b = unit(upper[1] - upper[0]), V(0, 1, 0)
        f.socket(c, a, b, n)


class Study(Form):
    def window(self, rings):
        a, b = rings
        for i in range(len(a)):
            self.facing([a[i - 1], b[i - 1], b[i], a[i]], (0, -0.12, 0), "glass")
        self.surface(b if (b[0] - b[2])[0] < 0 else b[::-1], "glass")
        for r in rings:
            self.s.pipe([*r, r[0]], 0.0035)

    def thruster(self, at):
        s = self.s
        s.tube(at + V(0, -0.345, 0), at + V(0, -0.238, 0), 0.0300, cap0=True, n=20)
        s.tube(at + V(0, -0.238, 0), at + V(0, -0.205, 0), 0.0270, 0.0165, n=20)
        self.drive(at + V(0, -0.382, 0), 0.0235, depth=0.05)

    def recess(self, corners):
        self.board(corners, 0.0035, paint="dark", rim="shadow")

    def socket(self, c, a, b, n):
        ring = [(-0.4, 1), (0.4, 1), (1, 0.45), (1, -0.45), (0.4, -1), (-0.4, -1), (-1, -0.45), (-1, 0.45)]
        q = [c + a * x * 0.040 + b * y * 0.050 for x, y in ring]
        for i in range(8):
            self.bar(q[i - 1], q[i], 0.012, 0.016, up=n)
        self.bar(c + a * 0.040, c + a * 0.082, 0.016, 0.014, 0.012, 0.008, up=n)


def build(form=Study):
    s = Ship("supremacy_fighter", "supremacy", seed=313, engine=(1.0, 0.36, 0.10))
    layout(form(s))
    return s
