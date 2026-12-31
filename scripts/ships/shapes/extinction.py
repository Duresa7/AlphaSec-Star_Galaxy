"""B28 Extinction-class bomber: proportions measured from four SWTOR pictures.

A deep cabin hung under two slab wings, a great shrouded drive behind it, two eight sided
launch tubes under the wings, and an outrigger each side that holds a long torpedo and
two dark framed panels, one raised and one lowered.
"""

from kit import Ship, V
from shapes.small import Form, half, octagon

UPPER = [V(0.452, 0.392, 0.135), V(0.630, 0.160, 0.252), V(0.638, -0.318, 0.230), V(0.458, -0.546, 0.103)]
LOWER = [V(0.452, 0.398, -0.040), V(0.636, 0.214, -0.160), V(0.638, -0.286, -0.186), V(0.452, -0.548, -0.076)]
TUBE = V(0.192, 0, -0.064)
HUB = V(0.404, 0, 0.038)
DRIVE_Z = 0.020
# wing block in plan, with the slot that opens behind its middle
BLOCK = [(0.106, 0.208), (0.392, 0.068), (0.408, 0.020), (0.392, 0.004), (0.286, 0.004), (0.270, -0.030), (0.270, -0.090), (0.286, -0.106), (0.392, -0.106),
         (0.404, -0.130), (0.398, -0.192), (0.106, -0.306)]

# sections of the hull from stern to bow: crown, shoulder, flank, bilge and keel edge
HULL = [
    (-0.330, (0.050, 0.030), (0.080, 0.010), (0.086, -0.070), (0.084, -0.118), (0.018, -0.150)),
    (-0.050, (0.050, 0.034), (0.080, 0.014), (0.088, -0.070), (0.084, -0.122), (0.022, -0.156)),
    (0.120, (0.050, 0.030), (0.078, 0.010), (0.088, -0.066), (0.084, -0.122), (0.024, -0.158)),
    (0.216, (0.031, 0.020), (0.072, -0.006), (0.085, -0.066), (0.076, -0.122), (0.024, -0.158)),
    (0.288, (0.027, -0.033), (0.052, -0.055), (0.078, -0.079), (0.066, -0.126), (0.022, -0.152)),
    (0.346, (0.023, -0.077), (0.0245, -0.079), (0.026, -0.082), (0.024, -0.130), (0.020, -0.147)),
]


def layout(f):
    s = f.s

    def paint(i, j):
        side = min(i, 10 - i)
        if side == 0 and j in (3, 4):
            return "glass"  # roof light and windscreen
        if side in (1,) and j == 4:
            return "glass"
        if side == 2 and j in (3,):
            return "glass"
        return "dark" if i == 5 and j == 4 else "shadow" if side >= 4 else "base"

    rings = [half(y, *p) for y, *p in HULL]
    f.shell(rings, paint, ends=("dark", "glass"))
    f.posts_on(rings[3:])
    # drive: collar, shroud that opens to the front, long cone and nozzle
    f.shroud(V(0, 0, DRIVE_Z))
    # step between the cabin roof and the shroud, with slatted cheeks
    f.bar((0, -0.080, 0.036), (0, 0.120, 0.028), 0.190, 0.030, 0.170, 0.024, paint="shadow")

    with s.mirrored():
        top = lambda x: 0.072 - (x - 0.106) * 0.075
        low = lambda x: 0.004 + (x - 0.106) * 0.030
        f.deck(BLOCK, top, low)
        # launch tube with a clamp each side of its mouth
        f.tube(TUBE)
        f.bar(TUBE + V(0.030, -0.110, 0.070), TUBE + V(0.030, 0.120, 0.070), 0.050, 0.034, paint="shadow")
        f.bar(TUBE + V(0.095, -0.080, 0.058), TUBE + V(0.095, 0.090, 0.058), 0.052, 0.034, 0.044, 0.030)
        # chin gun beside the cabin
        c = V(0.084, 0, -0.106)
        f.shell([octagon(c + V(0, y, 0), a, b) for y, a, b in ((0.150, 0.016, 0.020), (0.200, 0.026, 0.026), (0.336, 0.026, 0.026))], lambda i, j: "base", ends=("dark", "dark"))
        f.muzzle(c)
        # outrigger: drum, torpedo and a lighter gun below it
        f.shell([octagon(HUB + V(0.020, y, 0.012), a, b) for y, a, b in ((-0.232, 0.024, 0.026), (-0.212, 0.032, 0.036), (-0.150, 0.032, 0.036))], ends=("dark", "dark"))
        f.bar(HUB + V(0.010, -0.155, 0.006), HUB + V(0.006, 0.030, 0.006), 0.036, 0.042, 0.026, 0.030, paint="mech")
        f.torpedo(HUB + V(0.002, 0, 0.032))
        s.tube(HUB + V(0.018, -0.180, -0.010), HUB + V(0.018, 0.020, -0.010), 0.0075, n=10)
        s.tube(HUB + V(0.018, 0.018, -0.010), HUB + V(0.018, 0.070, -0.010), 0.0095, 0.0040, cap0=True, n=10)
        for corners, z in ((UPPER, 0.034), (LOWER, -0.020)):
            a, b, c, d = corners
            root, edge = (a * 0.51 + d * 0.49), (b * 0.52 + c * 0.48)
            f.framed(corners, 0.0085, [0.020, 0.018, 0.020, 0.020],
                     spars=[(root, edge, 0.024), (a * 0.27 + b * 0.73, d * 0.27 + c * 0.73, 0.013)])
            hub = HUB + V(-0.004, -0.085, z)
            up = (0, 0, 1)
            f.bar(hub, root + (edge - root) * 0.10, 0.052, 0.024, 0.030, 0.022, up=up)
            for y in (-0.055, 0.055):
                f.bar(hub + V(0, y * 0.4, 0), root + V(0, y, 0), 0.014, 0.014, up=up, paint="shadow")


class Study(Form):
    def posts_on(self, rings):
        for r in rings:
            self.s.pipe([*r, r[0]], 0.003)

    def shroud(self, c):
        s = self.s
        for y0, y1, a, b in ((-0.165, -0.150, 0.110, 0.108), (-0.300, -0.165, 0.108, 0.110), (-0.350, -0.300, 0.098, 0.108), (-0.500, -0.350, 0.066, 0.096)):
            s.tube(c + V(0, y0, 0), c + V(0, y1, 0), a, b, cap0=True, n=24)
        self.drive(c + V(0, -0.528, 0), 0.044, depth=0.05, hole=0.4)

    def deck(self, plan, top, low):
        a, b = [V(x, y, top(x)) for x, y in plan], [V(x, y, low(x)) for x, y in plan]
        self.surface(a[::-1])
        self.surface(b, "shadow")
        for i in range(len(plan)):
            self.surface([b[i], b[i - 1], a[i - 1], a[i]])

    def tube(self, c):
        self.shell([octagon(c + V(0, y, 0), r) for y, r in ((-0.185, 0.042), (-0.160, 0.052), (0.215, 0.054), (0.255, 0.054), (0.290, 0.040))], ends=("dark", "dark"))
        for x in (-1, 1):
            self.bar(c + V(x * 0.036, 0.250, 0), c + V(x * 0.036, 0.310, 0), 0.026, 0.014)

    def muzzle(self, c):
        self.s.tube(c + V(0, 0.300, 0), c + V(0, 0.378, 0), 0.0095, 0.0080, n=10)

    def torpedo(self, c):
        s = self.s
        for y0, y1, a, b in ((-0.150, 0.080, 0.0105, 0.0105), (0.080, 0.140, 0.0145, 0.0145), (0.140, 0.162, 0.0145, 0.0195), (0.162, 0.236, 0.0195, 0.0075)):
            s.tube(c + V(0, y0, 0), c + V(0, y1, 0), a, b, cap0=True, n=12)


def build(form=Study):
    s = Ship("extinction_bomber", "extinction", seed=317, engine=(1.0, 0.40, 0.12))
    layout(form(s))
    return s
