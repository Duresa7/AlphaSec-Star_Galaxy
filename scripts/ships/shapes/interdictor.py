"""Interdictor-class cruiser (Leviathan): proportions measured from the KOTOR frames."""

import math

import numpy as np

from kit import Ship, V
from shapes.form import bar, path, sheet, solid

# upper hull: half width, crown height and rim height along the ship
W = path((0.500, 0.0015), (0.485, 0.012), (0.44, 0.036), (0.36, 0.067), (0.24, 0.102), (0.08, 0.132), (-0.10, 0.149), (-0.27, 0.155), (-0.40, 0.148), (-0.465, 0.130), (-0.495, 0.090))
CROWN = path((0.500, -0.027), (0.44, -0.012), (0.34, 0.004), (0.20, 0.022), (0.04, 0.036), (-0.10, 0.042), (-0.26, 0.040), (-0.40, 0.026), (-0.495, 0.004))
EDGE = path((0.500, -0.031), (0.40, -0.022), (0.25, -0.008), (0.08, 0.002), (-0.10, 0.004), (-0.28, -0.002), (-0.42, -0.012), (-0.495, -0.020))
# lower jaw: a shallower, shorter spoon
JW = path((0.345, 0.002), (0.33, 0.024), (0.27, 0.056), (0.15, 0.090), (-0.02, 0.118), (-0.20, 0.134), (-0.36, 0.134), (-0.46, 0.112), (-0.495, 0.080))
JE = path((0.345, -0.076), (0.20, -0.086), (0.05, -0.084), (-0.12, -0.070), (-0.28, -0.050), (-0.42, -0.033), (-0.495, -0.024))
JB = path((0.345, -0.077), (0.29, -0.091), (0.18, -0.101), (0.02, -0.101), (-0.16, -0.086), (-0.32, -0.062), (-0.44, -0.047), (-0.495, -0.032))


def build():
    s = Ship("interdictor_cruiser", "sith", seed=31, engine=(0.97, 0.98, 1.0))
    ys = np.concatenate([np.linspace(0.500, 0.44, 4), np.linspace(0.40, -0.44, 24), np.linspace(-0.465, -0.495, 3)])
    us = np.linspace(0, math.pi, 25)

    # smooth dark crown, then a folded inner rim, open underneath
    sheet(s, lambda u, y: V(W(y) * math.copysign(abs(math.cos(u)) ** 0.85, math.cos(u)), y, EDGE(y) + (CROWN(y) - EDGE(y)) * math.sin(u) ** 1.35), us, ys)
    for sx in (-1, 1):
        sheet(s, lambda t, y: V(sx * (W(y) - min(0.5 * W(y), 0.030) * t), y, EDGE(y) - 0.016 * t * min(1, W(y) / 0.05)), np.linspace(0, 1, 3), ys, tint=1.1)
        sheet(s, lambda t, y: V(sx * (W(y) - min(0.5 * W(y), 0.030)) * (1 - t), y, EDGE(y) - 0.016 * min(1, W(y) / 0.05) * (1 - 0.6 * t)), np.linspace(0, 1, 3), ys, tint=0.35)

    # thin lower jaw, tip lifted
    jy = np.concatenate([np.linspace(0.335, 0.30, 4), np.linspace(0.27, -0.46, 22), [-0.495]])
    sheet(s, lambda u, y: V(JW(y) * math.copysign(abs(math.cos(u)) ** 0.8, math.cos(u)), y, JE(y) - (JE(y) - JB(y)) * math.sin(u) ** 1.1), us, jy, thick=0.007)
    # luminous inner rim that runs round the jaw
    for sx in (-1, 1):
        sheet(s, lambda t, y: V(sx * (JW(y) - min(0.4 * JW(y), 0.024) * t), y, JE(y) + 0.012 * t * min(1, JW(y) / 0.06)), np.linspace(0, 1, 3), jy, tint=1.15)

    # recessed core, set back so the opening stays black in front of it
    solid(s, [[(-w, y, a), (-w * 0.8, y, b), (w * 0.8, y, b), (w, y, a), (w * 0.7, y, a - 0.02), (-w * 0.7, y, a - 0.02)] for y, w, a, b in
              ((0.200, 0.030, -0.046, -0.030), (0.150, 0.052, -0.048, -0.012), (-0.05, 0.090, -0.046, 0.0), (-0.30, 0.116, -0.040, 0.0), (-0.44, 0.110, -0.034, 0.0))], tint=0.5)

    # raked tower with a wide straight crossbar under a taller cab
    solid(s, [[(-w0, y0, z), (w0, y0, z), (w1, y1, z), (-w1, y1, z)] for z, w0, w1, y0, y1 in
              ((0.030, 0.014, 0.044, -0.075, -0.300), (0.056, 0.012, 0.036, -0.125, -0.300), (0.110, 0.012, 0.026, -0.215, -0.312), (0.134, 0.012, 0.024, -0.244, -0.322))])
    with s.mirrored():
        solid(s, [[(x, -0.260 - a, 0.120), (x, -0.306, 0.120), (x, -0.306, 0.133), (x, -0.260 - a, 0.133)] for x, a in ((0.0, -0.006), (0.084, 0.006))])
        bar(s, (0.090, -0.258, 0.1265), (0.090, -0.314, 0.1265), 0.018, 0.018)
    solid(s, [[(-w, y0, z), (w, y0, z), (w, y1, z), (-w, y1, z)] for z, w, y0, y1 in ((0.134, 0.020, -0.246, -0.322), (0.150, 0.024, -0.254, -0.330), (0.159, 0.024, -0.258, -0.330), (0.167, 0.018, -0.268, -0.322))])

    # stern wall and three round drives in one straight line
    solid(s, [[(-w, y, a), (w, y, a), (w, y, b), (-w, y, b)] for y, w, a, b in ((-0.430, 0.112, -0.050, 0.004), (-0.488, 0.110, -0.046, -0.004))], tint=0.6)
    for x, r in ((0, 0.0300), (0.094, 0.0245), (-0.094, 0.0245)):
        s.tube((x, -0.440, -0.026), (x, -0.496, -0.026), r * 1.18, n=26, tiles="P0", cap1=False)
        s.engine((x, -0.512, -0.026), r, r * 1.2, n=28, power=1.1 if x == 0 else 0.95)
    return s
