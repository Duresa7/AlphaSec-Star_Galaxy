"""Imperial assault shuttle, the Sith Empire's troop shuttle: measured from five SWTOR pictures.

A low glazed nose, two sloping troop bays that lean on a spine, one long engine lying on top
of the spine, and two bent louvred wings that spring from the engine.
"""

import numpy as np

from kit import Ship, V
from shapes.small import Form, half

ENGINE_Z = 0.076
RIDGE, EAVE, SILL = (0.062, 0.082), (0.276, -0.052), (0.284, -0.088)  # cross section of a troop bay
BAY = (-0.452, 0.186)  # stern and bow of the bays

# sections of the nose from the spine to the chin: roof, shoulder, waist, cheek and keel
NOSE = [
    (0.080, (0.050, 0.078), (0.078, 0.056), (0.088, -0.020), (0.084, -0.066), (0.050, -0.092)),
    (0.170, (0.047, 0.086), (0.077, 0.060), (0.088, -0.020), (0.084, -0.062), (0.050, -0.088)),
    (0.310, (0.043, 0.062), (0.074, 0.044), (0.086, -0.020), (0.080, -0.056), (0.050, -0.080)),
    (0.376, (0.038, 0.043), (0.072, 0.031), (0.078, -0.030), (0.071, -0.058), (0.046, -0.074)),
    (0.480, (0.028, 0.003), (0.035, -0.002), (0.039, -0.026), (0.037, -0.042), (0.028, -0.052)),
]

# wing in its own sheet: distance out from the hinge, and place along the ship
ANGLE = np.radians(21)
HINGE = V(0.036, 0, 0.116)
PLAN = [(0.142, -0.104), (0.500, -0.268), (0.500, -0.462), (0.180, -0.462), (0.180, -0.330), (0.142, -0.268)]
ARM = [(0.0, -0.335), (0.185, -0.335), (0.185, -0.455), (0.0, -0.455)]


def on_wing(r, y, up=0.0):
    d, n = V(np.cos(ANGLE), 0, np.sin(ANGLE)), V(-np.sin(ANGLE), 0, np.cos(ANGLE))
    return HINGE + d * r + n * up + V(0, y, 0)


def on_roof(a, y, up=0.0):
    """Point on the sloping roof of a troop bay: a from the ridge down to the eave."""
    x0, z0 = RIDGE
    x1, z1 = EAVE
    n = V(z0 - z1, 0, x1 - x0) / np.hypot(z0 - z1, x1 - x0)
    return V(x0 + (x1 - x0) * a, y, z0 + (z1 - z0) * a) + n * up


def layout(f):
    s = f.s

    def paint(i, j):
        side = min(i, 10 - i)
        if j == 3 and side in (0, 1, 2):
            return "red" if side == 0 else "glass"
        return "shadow" if side >= 4 else "base"

    rings = [half(y, *p) for y, *p in NOSE]
    f.shell(rings, paint, ends=("dark", "base"))
    f.glazing(rings[3:])
    # keel between the bays
    f.shell([half(y, (0.052, 0.030), (0.080, 0.0), (0.100, -0.090), (0.060, -0.100)) for y in (-0.424, 0.120)], lambda i, j: "dark" if i == 0 else "shadow", ends=("dark", "dark"))
    f.spine()
    f.engine(V(0, 0, ENGINE_Z))
    f.stern()

    with s.mirrored():
        # troop bay: a thick sloping roof over a dark wall, open at both ends
        y0, y1 = BAY
        (rx, rz), (ex, ez), (sx, sz) = RIDGE, EAVE, SILL
        roof = [[V(rx, y, rz), V(ex, y, ez), V(sx, y, ez - 0.010), V(ex - 0.012, y, ez - 0.018), V(rx, y, rz - 0.030)] for y in (y0, y1)]
        f.shell(roof, lambda i, j: {1: "roof", 4: "shadow"}.get(i, "base"), ends=("base", "base"))
        wall = [[V(rx + 0.002, y, rz - 0.028), V(ex - 0.016, y, ez - 0.012), V(sx - 0.014, y, sz), V(0.078, y, -0.098), V(rx, y, -0.030)] for y in (y0 + 0.022, y1 - 0.034)]
        f.shell(wall, lambda i, j: "mech" if i == 2 else "shadow", ends=(None, "dark"))
        f.bar((sx - 0.006, y0, sz), (sx - 0.006, y1 - 0.020, sz), 0.026, 0.014)
        # pontoon between the nose and the bay
        f.shell([[V(a, y, b), V(c, y, d), V(c, y, e), V(a, y, e)] for y, a, b, c, d, e in ((0.140, 0.080, -0.026, 0.172, -0.040, -0.092), (0.225, 0.080, -0.030, 0.158, -0.044, -0.090), (0.330, 0.074, -0.048, 0.098, -0.058, -0.084))],
                lambda i, j: "base" if i in (1, 2) else "shadow", ends=(None, "base"))
        # missile pair and the corner gun
        for x in (0.196, 0.224):
            s.tube((x, 0.100, -0.082), (x, 0.206, -0.082), 0.0125, cap0=True, n=12)
            s.tube((x, 0.205, -0.082), (x, 0.226, -0.082), 0.0085, 0.0035, n=10)
        f.bar((0.288, 0.125, -0.070), (0.288, 0.192, -0.070), 0.022, 0.032)
        for z in (-0.062, -0.078):
            s.tube((0.291, 0.190, z), (0.291, 0.252, z), 0.0030, n=8, cap0=True)
        f.wing()
    f.crests()


class Study(Form):
    def glazing(self, rings):
        for r in rings:
            self.s.pipe([*r, r[0]], 0.003)
        for i in range(6):
            self.s.pipe([rings[0][i - 3], rings[1][i - 3]], 0.003)

    def spine(self):
        self.bar((0, -0.140, 0.048), (0, 0.085, 0.048), 0.104, 0.016, paint="mech")

    def engine(self, c):
        s = self.s
        for y0, y1, r in ((-0.150, -0.128, 0.064), (-0.200, -0.150, 0.056), (-0.215, -0.200, 0.063), (-0.285, -0.215, 0.058), (-0.300, -0.285, 0.062), (-0.460, -0.300, 0.045), (-0.130, -0.060, 0.038)):
            s.tube(c + V(0, y0, 0), c + V(0, y1, 0), r, cap0=True, n=20)
        self.drive(c + V(0, -0.530, 0), 0.050, depth=0.075)

    def stern(self):
        for x in (-1, 1):
            self.s.engine(V(x * 0.150, -0.462, -0.038), 0.014, depth=0.03, n=12, plume=0)

    def wing(self):
        out = [on_wing(r, y) for r, y in PLAN]
        self.framed(out, 0.013, [0.022, 0.030, 0.020, 0.018, 0.018, 0.020], spars=[(on_wing(0.16, -0.330), on_wing(0.40, -0.330), 0.014), (on_wing(0.40, -0.330), on_wing(0.40, -0.45), 0.014)])
        self.board([on_wing(r, y) for r, y in ARM], 0.016)
        # gun box at the tip
        self.shell([[on_wing(r, y, z) for y, z in ((-0.262, -0.018), (-0.262, 0.018), (-0.468, 0.018), (-0.468, -0.018))] for r in (0.492, 0.528)])
        for r in (0.500, 0.518):
            for z in (-0.008, 0.008):
                self.s.tube(on_wing(r, -0.270, z), on_wing(r, -0.205, z), 0.0048, 0.0036, n=8)

    def crests(self):
        pass


def build(form=Study):
    s = Ship("imperial_shuttle", "shuttle", seed=331, engine=(0.35, 0.62, 1.0))
    layout(form(s))
    return s
