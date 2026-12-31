"""FT-8 Star Guard: proportions measured from three SWTOR pictures.

Long drooping nose with a dark channel, framed canopy, small drooped foreplanes, two tall
engine drums beside the spine and broad drooped wings that end in a cannon each.
"""

from kit import Ship, V, unit
from shapes.small import Form, half

ENGINE = V(0.148, 0, -0.022)
GUN = V(0.553, 0, -0.247)
# leading root, leading tip, trailing tip, trailing root
WING = [V(0.150, -0.088, -0.022), V(0.536, -0.106, -0.244), V(0.542, -0.262, -0.247), V(0.172, -0.345, -0.034)]
FOREPLANE = [V(0.062, 0.300, 0.000), V(0.140, 0.202, -0.062), V(0.146, 0.142, -0.066), V(0.066, 0.010, 0.004)]
# sill, roof edge, for each hoop of the canopy from the bow aft
CANOPY = [((0.0475, 0.0425), (0.0320, 0.0545), 0.304), ((0.058, 0.053), (0.026, 0.089), 0.208),
          ((0.060, 0.056), (0.025, 0.095), 0.135), ((0.061, 0.066), (0.032, 0.078), 0.020)]

# y, then deck edge, shoulder, waist, flank and keel edge as (x, z)
HULL = [
    (-0.335, (0.047, 0.054), (0.071, 0.034), (0.076, 0.012), (0.070, -0.034), (0.040, -0.050)),
    (-0.040, (0.047, 0.068), (0.076, 0.047), (0.081, 0.021), (0.076, -0.018), (0.045, -0.030)),
    (0.020, (0.045, 0.072), (0.063, 0.063), (0.080, 0.025), (0.075, -0.014), (0.045, -0.026)),
    (0.135, (0.040, 0.062), (0.062, 0.054), (0.079, 0.020), (0.073, -0.012), (0.045, -0.024)),
    (0.208, (0.040, 0.056), (0.060, 0.051), (0.076, 0.016), (0.071, -0.012), (0.045, -0.024)),
    (0.306, (0.031, 0.053), (0.047, 0.041), (0.063, 0.010), (0.069, -0.016), (0.045, -0.028)),
    (0.326, (0.029, 0.048), (0.043, 0.036), (0.058, 0.002), (0.069, -0.045), (0.048, -0.066)),
    (0.400, (0.024, 0.017), (0.034, 0.007), (0.046, -0.020), (0.052, -0.050), (0.036, -0.069)),
    (0.450, (0.019, -0.012), (0.026, -0.019), (0.033, -0.036), (0.035, -0.057), (0.026, -0.070)),
    (0.485, (0.014, -0.036), (0.017, -0.040), (0.019, -0.050), (0.019, -0.062), (0.015, -0.069)),
]


def deck(y):
    """Edge of the upper deck at a station: half width and height."""
    rows = [(h[0], *h[1]) for h in HULL]
    for a, b in zip(rows, rows[1:]):
        if y <= b[0]:
            f = max(0, (y - a[0]) / (b[0] - a[0]))
            return a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f
    return rows[-1][1:]


def on_wing(u, v, up=0.0):
    """Point on the starboard wing: u from root to tip, v from the leading edge aft."""
    a, b, c, d = WING
    n = unit(V(WING[2] - WING[0])[[2, 1, 0]] * V(-1, 0, 1))
    return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v + n * up


def layout(f):
    s = f.s
    rings = [half(y, *p) for y, *p in HULL]

    def paint(i, j):
        side = min(i, 10 - i)
        if side == 0 and i == 0:  # the open deck behind the canopy, and the channel in the nose
            return "dark" if j in (0, 6, 7, 8) else None if j in (2, 3, 4) else "base"
        if side == 1 and j in (2, 3):
            return None  # under the canopy
        return "shadow" if side == 5 else "base"

    f.shell(rings, paint, ends=("dark", "base"))
    f.canopy([[V(a, y, b), V(c, y, d), V(-c, y, d), V(-a, y, b)] for (a, b), (c, d), y in CANOPY])
    for sign in (-1, 1):  # white borders of the nose channel
        for (y0, *a), (y1, *b) in zip(HULL[6:], HULL[7:]):
            (xa, za), (xb, zb) = a[0], b[0]
            f.bar((sign * (xa - 0.004), y0, za), (sign * (xb - 0.004), y1, zb), 0.010, 0.007)
    f.bar((0, 0.484, -0.038), (0, 0.468, -0.024), 0.024, 0.008)

    with s.mirrored():
        f.board(FOREPLANE, 0.0045, inset=0.003, up=(1, 0, 1))
        # wing: thick at the root, thin at the tip
        t0, t1 = 0.0125, 0.0085
        rings = [[on_wing(u, 0.0, 0), on_wing(u, 0.07, t), on_wing(u, 0.90, t), on_wing(u, 1.0, 0.002),
                  on_wing(u, 1.0, -0.002), on_wing(u, 0.90, -t), on_wing(u, 0.07, -t)] for u, t in ((0, t0), (0.33, 0.0115), (1.0, t1))]
        f.shell(rings, lambda i, j: "trim" if i in (3, 4) else "shadow" if i in (5, 6) else "base", ends=("dark", "base"))
        # launcher shelter over the wing root, open in front, with its twin below
        for sign, h in ((1, 0.046), (-1, 0.038)):
            roof = [on_wing(u, v, sign * z) for u, v, z in ((0.13, 0.10, h), (0.33, 0.12, h * 0.72), (0.34, 0.62, h * 0.72), (0.13, 0.62, h))]
            foot = [on_wing(u, v, sign * 0.010) for u, v in ((0.12, 0.10), (0.40, 0.16), (0.40, 0.68), (0.12, 0.68))]
            f.shell([foot, roof], lambda i, j: "dark" if i == 1 else "base", ends=(None, "base"))
        # cannon
        f.pod(GUN, -0.248, -0.106, 0.0165)
        s.tube(GUN + V(0, -0.110, 0), GUN + V(0, -0.070, 0), 0.0085, 0.0080, tint=0.7)
        s.tube(GUN + V(0, -0.075, 0), GUN + V(0, 0.012, 0), 0.0045, 0.0040)
        s.tube(GUN + V(0, -0.012, 0), GUN + V(0, 0.018, 0), 0.0058)
        # engine: intake with a spike, drum, collar, neck, flared bell with two fins
        f.drum(ENGINE)
        f.bell(ENGINE)
        for up in (1, -1):
            z = ENGINE[2] + up * 0.044
            r = up * (0.064 if up > 0 else 0.030)
            fin = [ENGINE * V(1, 0, 0) + V(0, y, k) for y, k in ((-0.392, z - up * 0.012), (-0.418, z + r * 0.60), (-0.440, z + r), (-0.500, z + r), (-0.508, z + r * 0.8), (-0.508, z - up * 0.006))]
            f.board(fin, 0.0035, paint="frame", rim="base", inset=0.0025)
        for y0, y1, z in ((-0.150, -0.070, 0.012), (-0.300, -0.190, 0.016)):  # mounts between hull and drum
            f.bar((0.100, y0, z - 0.012), (0.100, y1, z - 0.012), 0.062, 0.038, paint="mech")
    # gun on the spine
    s.box((0, -0.150, 0.063), (0.052, 0.150, 0.012), "S1")
    s.tube((0, -0.265, 0.086), (0, -0.165, 0.086), 0.0115, cap0=True, n=14)
    s.tube((0, -0.170, 0.086), (0, -0.140, 0.086), 0.0075, cap0=True, n=12)


class Study(Form):
    def pod(self, at, y0, y1, r):
        self.s.tube(at + V(0, y0, 0), at + V(0, y1, 0), r, cap0=True, n=16)

    def drum(self, at):
        s = self.s
        for y0, y1, a, b in ((-0.335, -0.075, 0.043, 0.043), (-0.075, -0.052, 0.043, 0.036), (-0.062, -0.018, 0.022, 0.001),
                             (-0.392, -0.335, 0.036, 0.043), (-0.432, -0.392, 0.024, 0.024)):
            s.tube(at + V(0, y0, 0), at + V(0, y1, 0), a, b, cap0=True, n=20)

    def bell(self, at):
        self.drive(at + V(0, -0.522, 0), 0.036, depth=0.09)


def build(form=Study):
    s = Ship("star_guard_fighter", "starguard", seed=311, engine=(1.0, 0.66, 0.19))
    layout(form(s))
    return s
