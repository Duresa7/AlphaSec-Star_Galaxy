"""Sith Dreadnought (Harrower-class), following the SWTOR fleet hull.

The hull is defined by the outlines and planes at the top. Plates, trenches,
batteries and lights are all placed from those, so a corrected outline carries
its detail with it. Starboard half only: the port half is mirrored.
"""

import math

import numpy as np

from kit import SECOND, Ship, V, newell, unit
from plating import Face, bay, dress, edge, face, lightbar, panel, plane, trench, wall

FOLD = 0.082  # where the prongs meet the body
PRONG = [(0.057, FOLD), (0.289, FOLD), (0.098, 0.468), (0.074, 0.462)]
BODY = [(0.0, FOLD), (0.0, -0.470), (0.120, -0.462), (0.449, -0.350), (0.412, -0.226), (0.300, -0.078), (0.292, -0.066), (0.258, 0.044), (0.286, 0.058), (0.289, FOLD), (0.057, FOLD)]
TAB = [(0.372, -0.214), (0.412, -0.226), (0.505, -0.186), (0.462, -0.094), (0.345, -0.066), (0.296, -0.066)]
# deck heights as (z, slope across, slope along); prong and body share the fold line
PRONG_TOP, PRONG_LOW = (0.05325, -0.085, -0.1128), (-0.0570, 0.075, 0.0312)
BODY_TOP, BODY_LOW = (0.0449, -0.085, -0.011), (-0.05444, 0.075, 0.0)
TAB_TOP, TAB_LOW = (0.0415, -0.085, -0.011), (-0.0250, 0.029, 0.0)
TERRACE = [(0.0, 0.056), (0.0, -0.448), (0.110, -0.440), (0.196, -0.372), (0.196, -0.300), (0.026, 0.050)]
TERRACE_2 = [(0.0, 0.010), (0.0, -0.442), (0.100, -0.434), (0.166, -0.366), (0.166, -0.300), (0.030, -0.010)]
TRUNK = [(0.0, 0.110), (0.0, -0.446), (0.112, -0.440), (0.112, -0.180), (0.074, 0.085), (0.052, 0.104)]
TRUNK_LOW = (-0.0650, 0.030, 0.0473)
VENTRAL_Y = (-0.245, -0.165)
RIDGE_FOOT, RIDGE_TOP, RIDGE_FRONT = (0.092, -0.250, 0.060), (0.022, -0.250, 0.106), (0.004, 0.050, 0.060)


# seams run along the keel, across it, or with the swept outer edge
GRAIN = ((0, 1), (1, 0), (-0.443, 0.896))


def raised(p, dz):
    return (p[0] + dz, p[1], p[2])


def build():
    s = Ship("sith_dreadnought", "sith", seed=7, engine=(0.86, 0.95, 1.0))
    top = plane(BODY_TOP)
    s.guns = [V(p) for p in DECK_GUNS + DECK_MOUNTS]

    with s.mirrored():
        prongs(s)
        body(s)
        tab(s)
        terraces(s)
        trunk(s)
        arms(s)
        drive(s)
        batteries(s, top)
    ridge(s)
    fork(s)
    bridge(s)
    stern(s)
    ventral(s)
    return s


def prongs(s):
    t, b = edge(s, PRONG, PRONG_TOP, PRONG_LOW, lips=0.0070, inset=0.011, open_edges=(0,), windows=0.8, buttress=0.042)
    # long strips beside the slot and the outer edge, oblique plates between
    cuts = [((0.0745, 0.075), (0.0885, 0.452)), ((0.2745, 0.075), (0.0960, 0.436)),
            ((0.085, 0.380), (0.130, 0.380)), ((0.080, 0.305), (0.170, 0.305)), ((0.078, 0.205), (0.210, 0.205)), ((0.150, 0.300), (0.199, 0.205)), ((0.165, 0.205), (0.165, 0.075)), ((0.170, 0.140), (0.240, 0.140))]
    face(s, t, cuts, size=0.135, grain=GRAIN)
    face(s, b, [((0.080, 0.075), (0.0915, 0.440)), ((0.2640, 0.075), (0.0935, 0.420)), ((0.085, 0.320), (0.160, 0.320)), ((0.080, 0.200), (0.220, 0.200))], size=0.18, grain=GRAIN, busy=0.7)


def body(s):
    t, b = edge(s, BODY, BODY_TOP, BODY_LOW, lips=0.0080, inset=0.015, open_edges=(9, 10), windows=0.8, buttress=0.048, bare=(2, 6))
    cuts = [((0.0745, 0.081), (0.0400, 0.030)), ((0.044, 0.070), (0.214, -0.290)), ((0.214, -0.290), (0.214, -0.400)), ((0.110, -0.440), (0.447, -0.327)),
            ((0.080, 0.030), (0.262, 0.030)), ((0.110, -0.070), (0.296, -0.070)), ((0.160, -0.190), (0.396, -0.190)), ((0.216, -0.275), (0.424, -0.275)),
            ((0.190, 0.030), (0.190, -0.070)), ((0.236, -0.070), (0.236, -0.190)), ((0.300, -0.190), (0.300, -0.385)), ((0.372, -0.275), (0.372, -0.360))]
    face(s, t, cuts, size=0.135, grain=GRAIN, hidden=TERRACE)
    cuts = [((0.112, -0.180), (0.074, 0.085)), ((0.112, -0.175), (0.112, -0.450)), ((0.110, -0.428), (0.447, -0.315)), ((0.090, -0.040), (0.290, -0.040)),
            ((0.110, -0.205), (0.400, -0.205)), ((0.200, 0.080), (0.200, -0.040)), ((0.250, -0.040), (0.250, -0.205)), ((0.280, -0.205), (0.280, -0.380))]
    face(s, b, cuts, size=0.18, grain=GRAIN, hidden=TRUNK, busy=0.7)
    # flank hangar in the notch between step and wing tab: a bright row of three bays
    a, c = V(*BODY[7], 0), V(*BODY[6], 0)
    d = unit(c - a)
    out = V(-d[1], d[0], 0)
    hi, lo = plane(BODY_TOP), plane(BODY_LOW)
    a, c = a - out * 0.013 - d * 0.013, c - out * 0.013 + d * 0.013
    corner = [V(p[0], p[1], h(p[0], p[1]) + e) for p, h, e in ((c, hi, -0.008), (a, hi, -0.008), (a, lo, 0.008), (c, lo, 0.008))]
    L, H = np.linalg.norm(c - a), corner[0][2] - corner[3][2]
    spots = ((0.27, 0.014), (0.50, 0.036), (0.73, 0.014))
    high = 0.0125
    holes = [(1 - f - (w / 2 + 0.002) / L, 1 - f + (w / 2 + 0.002) / L, 0.5 - (high / 2 + 0.002) / H, 0.5 + (high / 2 + 0.002) / H) for f, w in spots]
    wall(s, corner, holes, high=0.005, busy=1.2)
    for f, w in spots:
        p = a + (c - a) * f + out * 0.0022
        bay(s, (p[0], p[1], (corner[0][2] + corner[3][2]) / 2), -d, w, high, 0.020, frame=0.0024)

def tab(s):
    t, b = edge(s, TAB, TAB_TOP, TAB_LOW, lips=0.0042, inset=0.0075, open_edges=(0, 5), windows=0.9, buttress=0.034, busy=0.8)
    face(s, t, [((0.330, -0.076), (0.395, -0.216)), ((0.340, -0.110), (0.480, -0.146)), ((0.450, -0.100), (0.488, -0.190))], size=0.12)
    face(s, b, [((0.330, -0.090), (0.480, -0.120)), ((0.395, -0.090), (0.440, -0.210))], size=0.10, busy=0.6)


DECK_GUNS = ((0.215, 0.010), (0.180, -0.120), (0.270, -0.215))
DECK_MOUNTS = ((0.300, -0.130), (0.318, -0.250), (0.250, -0.330), (0.390, -0.300), (0.236, -0.020))


def terraces(s):
    t, _ = edge(s, TERRACE, raised(BODY_TOP, 0.0095), raised(BODY_TOP, -0.004), lips=0.0036, inset=0.0065, windows=0.75, buttress=0.040, busy=0.8)
    face(s, t, [((0.080, -0.130), (0.150, -0.130)), ((0.120, -0.220), (0.190, -0.220)), ((0.150, -0.330), (0.196, -0.330))], size=0.12, grain=GRAIN[:2], hidden=TERRACE_2)
    t, _ = edge(s, TERRACE_2, raised(BODY_TOP, 0.0190), raised(BODY_TOP, 0.0075), lips=0.0034, inset=0.0060, windows=0.85, buttress=0.036, busy=0.8)
    foot = [(0.0, 0.06), (0.0, -0.44), (0.096, -0.432), (0.112, -0.40), (0.092, -0.25), (0.006, 0.05)]
    face(s, t, [((0.060, -0.115), (0.100, -0.115)), ((0.090, -0.230), (0.150, -0.230)), ((0.104, -0.330), (0.166, -0.330))], size=0.10, grain=GRAIN[:2], hidden=foot)


def trunk(s):
    _, b = edge(s, TRUNK, (-0.040, 0.0, 0.0), TRUNK_LOW, lips=0.0060, inset=0.0095, windows=0.85, buttress=0.040)
    # opening for the ventral hangar, set into the flat underside
    (y0, y1), w = VENTRAL_Y, 0.030
    cuts = [((0.0, y0 - 0.004), (0.112, y0 - 0.004)), ((0.0, y1 + 0.004), (0.110, y1 + 0.004)), ((w + 0.004, y0), (w + 0.004, y1)), ((0.055, -0.090), (0.080, 0.080)), ((0.060, -0.260), (0.064, -0.440)), ((0.020, 0.020), (0.095, -0.010))]
    f = _plated(s, b, cuts, size=0.16, skew=(0, 14), hole=lambda m: m[0] < w and y0 < m[1] < y1)
    return f


def ventral(s):
    y = VENTRAL_Y
    m = V(0, sum(y) / 2, plane(TRUNK_LOW)(0, sum(y) / 2) - 0.0004)
    up = unit(V(0, 1, TRUNK_LOW[2]))
    bay(s, m, (-1, 0, 0), 0.060, y[1] - y[0], 0.026, up=up, frame=0.0045)


def _plated(s, poly, cuts, size, skew, hole):
    f = Face(s, poly)
    f.cut(*cuts)
    f.pieces = [c for c in f.pieces if not hole(f.lift(c.mean(0))[0])]
    f.divide(size, skew)
    f.base()
    for c in f.pieces:
        dress(s, f, c, busy=0.7)
    return f


def quadface(s, a, b, c, d=None, **k):
    """Plate a flat side given by corners, outward by the right hand rule."""
    q = [V(p) for p in (a, b, c, d) if p is not None]
    return face(s, q, **k)


def ridge(s):
    """The long roof that climbs from the fork to the bridge."""
    foot, high, front = V(RIDGE_FOOT), V(RIDGE_TOP), V(RIDGE_FRONT)
    zb = lambda x, y: BODY_TOP[0] + 0.0190 + BODY_TOP[1] * x + BODY_TOP[2] * y
    with s.mirrored():
        base_f, base_a = V(front[0], front[1], zb(front[0], front[1]) - 0.002), V(foot[0], foot[1], zb(*foot[:2]) - 0.002)
        rear_low, rear_high = V(0.110, -0.425, zb(0.110, -0.425) - 0.002), V(0.027, -0.425, 0.106)
        # broad clean flank, plated in long oblique sheets
        n = newell(np.array([base_f, base_a, high]))
        side = (base_f, base_a, high) if n[0] > 0 else (base_f, high, base_a)
        mid = lambda a, b, f: a + (b - a) * f
        cuts = [(mid(front, high, 0.42), mid(base_f, base_a, 0.52)), (mid(front, high, 0.70), mid(base_f, base_a, 0.80)), (mid(base_f, base_a, 0.30) * 1.0, mid(high, base_a, 0.62))]
        quadface(s, *side, cuts=cuts, size=0.12, skew=(0, 20), busy=0.5)
        a, b, c, d = base_a, rear_low, rear_high, high
        for q in ((a, b, c), (a, c, d)):
            q = q if newell(np.array(q))[0] > 0 else q[::-1]
            quadface(s, *q, size=0.10, skew=(0, 15), busy=0.7)
        # spine cap: a rail with a sunken slot and lamps
        f0, f1 = V(0, front[1], front[2] + 0.001), V(0, high[1], high[2] + 0.003)
        quadface(s, f0, f1, high + V(0, 0, 0.0004), size=0.09, busy=0.4) if newell(np.array([f0, f1, high]))[2] > 0 else quadface(s, f0, high + V(0, 0, 0.0004), f1, size=0.09, busy=0.4)
        q = [f1, V(0, -0.425, f1[2]), rear_high + V(0, 0, 0.0004), high + V(0, 0, 0.0004)]
        quadface(s, *(q if newell(np.array(q))[2] > 0 else q[::-1]), size=0.06, busy=0.8)
        # after end of the roof, under the bridge
        q = [V(0, -0.425, rear_low[2]), rear_low, rear_high, V(0, -0.425, f1[2])]
        quadface(s, *(q if newell(np.array(q))[1] < 0 else q[::-1]), size=0.05, along=(1, 0, 0), busy=1.2)
        # hip rail where flank and roof meet
        for a, b in ((front, high), (high, rear_high)):
            d = unit(b - a)
            out = unit(np.cross(d, (0, 0, 1)))
            out = out if out[0] > 0 else -out
            w = 0.0024
            ring = lambda p: np.array([p - out * w, p + out * w, p + out * w * 0.6 + V(0, 0, w), p - out * w * 0.6 + V(0, 0, w)])
            A, B = ring(a), ring(b)
            for i, j in ((1, 2), (2, 3), (3, 0)):
                f = np.array([A[i], A[j], B[j], B[i]])
                f = f if newell(f).dot(f.mean(0) - (a + b) / 2) > 0 else f[::-1]
                panel(s, f, tint=1.08, along=d)
        # galleries let into the foot of the flank
        for f0, f1 in ((0.42, 0.62), (0.70, 0.92)):
            p, q = mid(base_f, base_a, f0), mid(base_f, base_a, f1)
            up = V(0, 0, 1)
            o = unit(np.cross(up, q - p))
            o = o if o[0] > 0 else -o
            p, q = p + o * 0.004 + up * 0.0032, q + o * 0.004 + up * 0.0032
            h = up * 0.0075
            r = [p + h, q + h, q, p] if newell(np.array([p + h, q + h, q, p])).dot(o) < 0 else [q + h, p + h, p, q]
            trench(s, r[0], r[1], r[2], r[3], o, 0.005, windows=1.0, busy=0.7, buttress=0.02)
            in_ = -o * 0.009
            c = np.array([p + h, q + h, q + h + in_, p + h + in_])
            panel(s, c if newell(c)[2] > 0 else c[::-1], along=q - p)
            for e in (p, q):
                c = np.array([e, e + h, e + h + in_])
                c = c if newell(c).dot(e - (p + q) / 2) > 0 else c[::-1]
                panel(s, c, tint=0.8, along=(0, 0, 1))


def arms(s):
    """Low swept command arms, reaching out over the shoulders."""
    outline = [(0.018, -0.275), (0.018, -0.410), (0.200, -0.334), (0.306, -0.310), (0.306, -0.276), (0.200, -0.274)]
    t, b = edge(s, outline, (0.1150, -0.1667, 0), (0.1000, -0.1450, 0), lips=0.0030, inset=0.0055, open_edges=(0,), windows=1.0, buttress=0.03, busy=0.7)
    face(s, t, [((0.050, -0.300), (0.300, -0.288)), ((0.100, -0.275), (0.110, -0.380)), ((0.200, -0.270), (0.205, -0.340))], size=0.09, skew=(0, 20), busy=0.7)
    face(s, b, [((0.110, -0.270), (0.110, -0.390)), ((0.205, -0.270), (0.205, -0.345))], size=0.10, busy=0.6)
    s.lamp((0.3070, -0.293, 0.061), up=(1, 0, 0), kind="beacon", size=0.0016)


def fork(s):
    """End of the slot: two stacked hangars in a wall of machinery."""
    x, y = 0.0690, FOLD - 0.004  # wider than the slot, to close it against the side trenches
    z1, z0 = plane(PRONG_TOP)(x, FOLD) + 0.001, plane(PRONG_LOW)(x, FOLD) - 0.001
    H = z1 - z0
    u = lambda v: 0.5 - v / (2 * x)
    vv = lambda z: (z1 - z) / H
    top, low = (0.0220, 0.0120, 0.0195), (0.0430, 0.0220, -0.0190)
    holes = [(u(w + 0.003), u(-w - 0.003), vv(z + h / 2 + 0.003), vv(z - h / 2 - 0.003)) for w, h, z in (top, low)]
    # seen from ahead, starboard is on the left
    wall(s, [(x, y, z1), (-x, y, z1), (-x, y, z0), (x, y, z0)], holes, high=0.0045, busy=1.1)
    for (w, h, z), craft, deep in ((top, 1, 0.034), (low, 3, 0.052)):
        bay(s, (0, y + 0.0030, z), (-1, 0, 0), 2 * w, h, deep, frame=0.0042, craft=craft)
    # thick lintels and small service lights between the bays
    for z, t in ((z1 - 0.0025, 0.0050), (0.0045, 0.0040), (-0.0360, 0.0036), (z0 + 0.0020, 0.0040)):
        a = np.array([(x, y, z + t / 2), (-x, y, z + t / 2), (-x, y + 0.006, z + t / 2 - 0.001), (x, y + 0.006, z + t / 2 - 0.001)])
        panel(s, a if newell(a)[2] > 0 else a[::-1], along=(1, 0, 0))
        a = np.array([(x, y + 0.006, z + t / 2 - 0.001), (-x, y + 0.006, z + t / 2 - 0.001), (-x, y + 0.006, z - t / 2), (x, y + 0.006, z - t / 2)])
        panel(s, a if newell(a)[1] > 0 else a[::-1], along=(1, 0, 0))
        a = np.array([(x, y + 0.006, z - t / 2), (-x, y + 0.006, z - t / 2), (-x, y, z - t / 2), (x, y, z - t / 2)])
        panel(s, a if newell(a)[2] < 0 else a[::-1], along=(1, 0, 0), tint=0.4)
    for sx in (-1, 1):
        for z in (0.0325, 0.0070):
            lightbar(s, (sx * 0.030, y + 0.0050, z), (1, 0, 0), (0, 0, 1), 0.009, 0.0016, 1)
        for z in (0.0195, -0.0190):
            s.lamp((sx * 0.050, y + 0.0065, z), up=(0, 1, 0), kind="guide", size=0.0011)
    # sloping sill in front of the lower hangar
    a = np.array([(-0.052, FOLD + 0.028, -0.0600), (0.052, FOLD + 0.028, -0.0600), (x, y, z0 + 0.004), (-x, y, z0 + 0.004)])
    face(s, a if newell(a)[2] > 0 else a[::-1], size=0.05, along=(1, 0, 0), busy=1.2)


def chevron(w, front, back, sweep, nose=0.009, clip=0.012):
    """Half of a bridge deck from above: a broad V with clipped ends and a square back."""
    return [(0.0, front), (0.0, back), (w - clip, back), (w, back + clip), (w, front - sweep), (nose, front)]


# height, half width, front, back and how far the front sides sweep aft: base first, then
# the wide deck, the widest one with the horns, and three more set back on top
DECKS = ((0.0930, 0.1055, 0.070, -0.330, -0.444, 0.046), (0.1055, 0.1165, 0.083, -0.332, -0.454, 0.060), (0.1165, 0.1285, 0.095, -0.340, -0.458, 0.066),
         (0.1285, 0.1370, 0.068, -0.362, -0.450, 0.044), (0.1370, 0.1445, 0.053, -0.371, -0.446, 0.034), (0.1445, 0.1510, 0.036, -0.381, -0.440, 0.022))


def bridge(s):
    """Stepped command blocks over the after end of the ridge, flat sided and swept like an arrow."""
    plans = [chevron(w, front, back, sweep) for _, _, w, front, back, sweep in DECKS]
    with s.mirrored():
        for k, (z0, z1, w, front, back, sweep) in enumerate(DECKS):
            heavy = 1 <= k <= 2
            t, b = edge(s, plans[k], (z1, -0.02 if heavy else 0.0, 0), (z0, 0.0, 0), lips=0.0036 if heavy else 0.0022, inset=0.0085 if heavy else 0.0050, windows=1.0, buttress=0.024, busy=0.6)
            roof = None
            if k < 5:
                roof = [(-1, plans[k + 1][0][1]), (-1, plans[k + 1][1][1])] + plans[k + 1][2:]
            # seams follow the arrow: one down the middle of each side, the rest across it
            face(s, t, [((w * 0.55, front), (w * 0.55, back)), ((w * 0.3, front - sweep * 0.3 - 0.012), (w, front - sweep - 0.012))], size=0.06, busy=0.7, hidden=roof)
            face(s, b, size=0.07, busy=0.3)
        # long horns trailing aft and outboard from the widest deck
        h = [(0.068, -0.452), (0.0870, -0.522), (0.0948, -0.519), (0.0950, -0.440)]
        t, b = edge(s, h, (0.1275, -0.02, 0), (0.1180, 0.0, 0), lips=0.0026, inset=0.0036, open_edges=(3,), windows=1.0, buttress=0.03, busy=0.5)
        face(s, t, [((0.0815, -0.440), (0.0910, -0.521))], size=0.05, busy=0.3)
        face(s, b, size=0.06, busy=0.2)
        s.lamp((0.0910, -0.5220, 0.1218), up=(0, -1, 0), kind="nav", size=0.0014)
        s.mast((0.020, -0.430, 0.1506), 0.024)
        s.mast((0.024, -0.427, 0.1506), 0.014)
        s.ballgun((0.078, -0.432, 0.1272), s=0.6)
        # command deck glazing across both swept fronts
        for z0, z1, w, front, back, sweep in DECKS[3:5]:
            a, b = V(0.009, front, 0), V(w, front - sweep, 0)
            d = unit(b - a)
            out = V(-d[1], d[0], 0)
            for k in range(6):
                p = a + (b - a) * (k + 0.5) / 6.4 - out * 0.0024
                lightbar(s, (p[0], p[1], (z0 + z1) / 2), d, (0, 0, 1), math.dist(a, b) / 7.6, 0.0018, 0)
    # sensor block on the roof, squared off like the decks below it
    s.box((0, -0.418, 0.1508), (0.030, 0.022, 0.0030), SECOND, taper=0.12)
    s.box((0, -0.420, 0.1537), (0.017, 0.013, 0.0022), SECOND, taper=0.15)
    s.dish((0.012, -0.433, 0.1508), 0.0048, aim=(0.3, -0.5, 0.7))


def drive(s):
    """One broad triangular outlet in each outboard stern corner."""
    a, b = V(0.449, -0.350, 0), V(0.120, -0.462, 0)
    along = unit(a - b)
    aft = V(along[1], -along[0], 0)
    top, low = plane(BODY_TOP), plane(BODY_LOW)
    L = math.dist(a, b)
    z = lambda f, h: h(*(b + along * L * f)[:2])
    corners = [(L * 0.74, (z(0.8, top) + z(0.8, low)) / 2), (0.026, z(0.07, top) - 0.012), (0.026, z(0.07, low) + 0.012)]
    s.engine(b + aft * 0.010, depth=0.044, d=aft, outlet=("tri", corners, 0.10), plume=0.55, rim=0.10, housing=0.9)
    # nested frames: heavy armour above, below and inboard of the mouth
    c = np.array([along * x + V(0, 0, h) for x, h in corners])
    mid = c.mean(0)
    for grow, y0, y1, tint in ((0.0105, -0.020, 0.0145, 1.0), (0.0190, -0.020, 0.0075, 0.8)):
        def ring(g, y):
            r = []
            for i in range(3):
                e0, e1 = unit(c[i] - c[i - 1]), unit(c[(i + 1) % 3] - c[i])
                bis = unit(e0 - e1)
                r.append(b + c[i] + bis * min(g / max(math.sqrt(max((1 - e0.dot(-e1)) / 2, 1e-3)), 0.35), g * 2.6) + aft * y)
            return np.array(r)
        A, B, C = ring(grow, y0), ring(grow, y1), ring(grow - 0.0065, y1)
        for i in range(3):
            j = (i + 1) % 3
            for q, want in (([A[i], A[j], B[j], B[i]], None), ([B[i], B[j], C[j], C[i]], aft)):
                q = np.array(q)
                w = want if want is not None else q.mean(0) - (b + mid + aft * (y0 + y1) / 2)
                q = q if newell(q).dot(w) > 0 else q[::-1]
                if want is None:
                    panel(s, q, tint=tint, along=q[1] - q[0])
                else:
                    panel(s, q, tint=tint * 1.05, along=B[j] - B[i])
                    if not s.light:
                        s.greeble(q, 26, size=(0.002, 0.006), height=(0.0008, 0.0022), tiles=SECOND, margin=0)
    # closed dark bulkhead behind the outlet, and an end wall outboard of it
    e = [V(*(a + (b - a) * f - aft * 0.050)[:2], 0) for f in (-0.02, 1.0)]
    q = np.array([(p[0], p[1], h(p[0], p[1]) + k) for p, h, k in ((e[0], low, 0.004), (e[1], low, 0.004), (e[1], top, -0.004), (e[0], top, -0.004))])
    s.add(q if newell(q).dot(aft) > 0 else q[::-1], s.patch_uv("G1", 0.05, 0.02, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.2)
    # feed lines along the upper frame
    for k in range(4 if not s.light else 0):
        p = b + along * (0.03 + 0.045 * k) + V(0, 0, z(0.1 + 0.13 * k, top) - 0.004)
        s.pipe([p + aft * -0.004, p + aft * 0.007, p + aft * 0.008 + along * 0.030 - V(0, 0, 0.003), p + along * 0.036 - V(0, 0, 0.005)], 0.0012, n=7)


def stern(s):
    """Flat transom between the drives."""
    y = -0.4615
    for sx in (-1, 1):
        for k in range(3):
            x = sx * (0.022 + 0.030 * k)
            with s.at((x, y - 0.001, 0.012 - 0.002 * k), x=(1, 0, 0), y=(0, 0, 1)):
                s.box((0, 0, 0), (0.020, 0.050 - 0.006 * k, 0.0065), SECOND, taper=0.12)
                s.box((0, 0.004, 0.0060), (0.012, 0.026, 0.0030), "GRILLE", taper=0.06)
        s.pipe([(sx * 0.006, y, 0.034), (sx * 0.006, y - 0.009, 0.034), (sx * 0.006, y - 0.009, -0.026), (sx * 0.006, y, -0.026)], 0.0020, n=8)
    s.dock((0, y - 0.0040, -0.0400), 0.0090, (0, -1, 0), along=(0, 0, 1))
    for sx in (-1, 1):
        lightbar(s, (sx * 0.024, y - 0.0085, 0.0400), (1, 0, 0), (0, 0, 1), 0.016, 0.0016, 1)


def batteries(s, top):
    """Guns stand in rows at the breaks between plates, as in the game."""
    prong = plane(PRONG_TOP)
    out = unit(V(0.386, 0.191, 0))
    for k in range(5):  # beside the forward step
        p = V(0.262, 0.094, 0) + V(-0.191, 0.386, 0) / 0.4307 * 0.0150 * k
        s.turret((p[0], p[1], prong(p[0], p[1]) + 0.0006), fwd=out + V(0, 0.6, 0), s=0.62, barrels=2)
    for k in range(4):  # inner battery at the foot of the slot
        p = V(0.0815 + 0.0008 * k, 0.110 + 0.0165 * k, 0)
        s.turret((p[0], p[1], prong(p[0], p[1]) + 0.0006), fwd=(-0.15, 1, 0), s=0.55)
    for r in range(3):  # stacked rows against the ridge
        for k in range(5):
            x, y = 0.060 + 0.0150 * k + 0.014 * r, -0.084 - 0.0290 * k - 0.004 * r
            if x > 0.156:
                continue
            h = 0.0190 if r < 2 else 0.0095
            x2 = x + (0.012 if r == 2 else 0)
            s.turret((x2, y, top(x2, y) + h + 0.0006), fwd=(0.55, 0.84, 0), s=0.58 if r else 0.66)
    for x, y in ((0.360, -0.108), (0.405, -0.124), (0.440, -0.150)):
        s.ballgun((x, y, plane(TAB_TOP)(x, y) + 0.0006), fwd=(0.8, 0.6, 0), s=0.75)
    for x, y in DECK_MOUNTS:
        s.ballgun((x, y, top(x, y) + 0.0008), fwd=(0.7, 0.7, 0), s=0.8)
    for x, y in DECK_GUNS:
        s.turret((x, y, top(x, y) + 0.0008), fwd=(0.3, 0.95, 0), s=0.85)
    for x, y in ((0.170, 0.120), (0.130, 0.250), (0.180, -0.020), (0.250, -0.260), (0.080, -0.380)):  # under the hull
        h = plane(PRONG_LOW if y > FOLD else BODY_LOW if x > 0.112 else TRUNK_LOW)
        s.ballgun((x, y, h(x, y) - 0.0004), up=(0, 0, -1), s=0.9)
