"""Valor-class cruiser: proportions measured from the official broadside and mission frames."""

import math

import numpy as np

from kit import Ship, V
from shapes.form import bar, deck, oval, path, sheet, shell, solid

HALF = path((0.508, 0.028), (0.490, 0.046), (0.45, 0.072), (0.36, 0.119), (0.24, 0.160), (0.10, 0.181), (-0.06, 0.183), (-0.20, 0.168), (-0.31, 0.136), (-0.39, 0.098), (-0.436, 0.070), (-0.478, 0.045), (-0.486, 0.040))
BOWL = path((0.508, 0.008), (0.45, -0.002), (0.36, -0.030), (0.27, -0.060), (0.18, -0.084), (0.05, -0.100), (-0.10, -0.098), (-0.22, -0.074), (-0.36, -0.038), (-0.486, 0.004))
RIM = 0.012


def build():
    s = Ship("valor_cruiser", "republic", seed=71, engine=(1.0, 0.80, 0.40))
    ys = np.concatenate([np.linspace(0.508, 0.44, 7), np.linspace(0.40, -0.42, 22), np.linspace(-0.45, -0.486, 4)])
    # -- one long lower hull, thin at both ends
    sheet(s, lambda u, y: V(HALF(y) * math.copysign(abs(math.cos(u)) ** 0.80, math.cos(u)), y, RIM - (RIM - BOWL(y)) * math.sin(u) ** (1.1 + 1.2 * max(0.0, abs(y) - 0.2))), np.linspace(0, math.pi, 25), ys)
    rim = [(HALF(y), y) for y in ys]
    with s.mirrored():
        # edge lip, dark belt and exposed deck
        deck(s, [(0, 0.508)] + rim + [(0, -0.486)], RIM + 0.010, RIM - 0.002, inset=0.002)
        belt = [(max(0, x - 0.016), y - 0.012 * math.copysign(1, y)) for x, y in rim]
        deck(s, [(0, belt[0][1])] + belt[1:] + [(0, belt[-1][1])], 0.038, 0.020, tint=0.35)

    # -- two white shells with a real gap between them; both stay open at the back
    def dome(y0, y1, lift, narrow):
        def f(u, t):
            y = y0 + (y1 - y0) * t
            w = max(HALF(y) - narrow - 0.022 * max(0.0, (y - 0.38) / 0.066), 0.0)
            z = 0.030 + lift(t) * math.sin(u) ** 0.85
            # the open edge sweeps back towards the rim
            sweep = 0.030 * (abs(math.cos(u)) ** 2) * t
            return V(w * math.cos(u), y - sweep, z)

        return f

    us = np.linspace(0.0, math.pi, 25)
    fore = dome(0.446, 0.128, path((0, 0.0), (0.12, 0.012), (0.4, 0.034), (0.75, 0.049), (1, 0.052)), 0.010)
    sheet(s, fore, us, np.linspace(0, 0.52, 8), thick=0.006)
    for a, b in ((0.0, 0.41), (0.59, 1.0)):
        sheet(s, fore, np.linspace(a * math.pi, b * math.pi, 11), np.linspace(0.52, 1, 8), thick=0.006)
    sheet(s, dome(-0.018, -0.188, path((0, 0.040), (0.35, 0.047), (0.8, 0.050), (1, 0.048)), 0.004), us, np.linspace(0, 1, 10), thick=0.006)

    # -- dark stepped buildings inside the gaps and on the after deck
    with s.mirrored():
        for y0, y1, w, z in ((0.250, 0.000, 0.150, 0.046), (0.215, 0.030, 0.120, 0.054), (0.190, 0.045, 0.080, 0.062), (0.170, 0.060, 0.045, 0.070)):
            deck(s, [(0, y0), (w * 0.7, y0), (w, y0 - 0.030), (w, y1 + 0.02), (w * 0.8, y1), (0, y1)], z, 0.030, inset=0.003, tint=0.55)
        # nested chevrons, pointing aft, falling away from a raised centre line
        for k in range(4):
            y = -0.232 - 0.034 * k
            z = 0.060 - 0.004 * k
            reach = 0.84 * HALF(y + 0.05) - 0.012 * k
            solid(s, [[(0.014, y, 0.034), (0.014, y - 0.018, 0.034), (0.014, y - 0.018, z), (0.014, y, z)],
                      [(0.050, y, 0.034), (0.050, y - 0.018, 0.034), (0.050, y - 0.018, z), (0.050, y, z)],
                      [(reach, y + 0.062, 0.034), (reach, y + 0.044, 0.034), (reach, y + 0.044, z - 0.012), (reach, y + 0.062, z - 0.012)]], tint=0.7)
        s.tube((0.088, -0.385, 0.036), (0.088, -0.385, 0.048), 0.016, n=8, tiles="P0", tint=0.8)
    for y0, y1, w, z in ((-0.020, -0.200, 0.016, 0.092), (-0.190, -0.420, 0.014, 0.060), (-0.215, -0.290, 0.028, 0.066), (-0.330, -0.360, 0.024, 0.056), (-0.392, -0.456, 0.036, 0.048), (-0.402, -0.450, 0.026, 0.060)):
        solid(s, [[(-w, y0, 0.03), (w, y0, 0.03), (w, y1, 0.03), (-w, y1, 0.03)], [(-w * 0.8, y0 - 0.008, z), (w * 0.8, y0 - 0.008, z), (w * 0.8, y1 + 0.004, z), (-w * 0.8, y1 + 0.004, z)]], tint=0.75)
    bar(s, (0, -0.255, 0.075), (0, -0.312, 0.075), 0.044, 0.010, tint=0.7)

    # -- hooked bridge leaning forward over the gap
    solid(s, [[(-w, y, z), (w, y, z), (w, y - d, z), (-w, y - d, z)] for w, y, d, z in ((0.020, -0.070, 0.060, 0.070), (0.014, -0.062, 0.040, 0.094), (0.016, -0.048, 0.044, 0.104))])
    solid(s, [[(-w, y, z0), (w, y, z0), (w, y, z1), (-w, y, z1)] for y, w, z0, z1 in ((-0.012, 0.010, 0.106, 0.110), (-0.036, 0.026, 0.101, 0.116), (-0.082, 0.028, 0.102, 0.119), (-0.112, 0.014, 0.106, 0.114))])
    bar(s, (0, -0.106, 0.110), (0, -0.142, 0.080), 0.012, 0.008)
    for x, y, h in ((0.010, 0.245, 0.050), (-0.010, 0.235, 0.040), (0.012, -0.222, 0.060), (-0.012, -0.215, 0.048), (0.0, -0.236, 0.040)):
        s.tube((x, y, 0.070), (x, y, 0.076 + h), 0.0016, 0.0006, n=6)

    # -- stair of plates under the hull, about a fifth of the beam wide
    lid = lambda y, h=0.0: min(BOWL(y) + 0.012 + h, RIM - 0.004)
    solid(s, [[(-w, y, lid(y)), (w, y, lid(y)), (w - 0.002, y, BOWL(y) - 0.005), (-w + 0.002, y, BOWL(y) - 0.005)] for y in np.linspace(-0.482, 0.04, 14) for w in (min(0.044, HALF(y) - 0.002),)], tint=0.85)
    for k in range(10):
        y = -0.478 + 0.052 * k
        solid(s, [[(-0.036, yy, lid(yy)), (0.036, yy, lid(yy)), (0.033, yy, BOWL(yy) - d), (-0.033, yy, BOWL(yy) - d)] for yy, d in ((y, 0.0065), (y + 0.045, 0.0145))], tint=0.7)

    # -- suspended drive block, forward of the middle
    solid(s, [[(-w, y0, z), (w, y0, z), (w, y1, z), (-w, y1, z)] for z, w, y0, y1 in ((-0.080, 0.085, 0.190, -0.090), (-0.112, 0.070, 0.168, -0.010))], tint=0.8)
    solid(s, [[(-w, y0, z), (w, y0, z), (w, y1, z), (-w, y1, z)] for z, w, y0, y1 in ((-0.108, 0.050, 0.150, 0.018), (-0.170, 0.058, 0.128, 0.004), (-0.215, 0.044, 0.110, 0.000), (-0.250, 0.026, 0.086, 0.010))], tint=0.55)
    # broad shoulders that carry the block up into the bowl
    solid(s, [[(-w, y0, z), (w, y0, z), (w, y1, z), (-w, y1, z)] for z, w, y0, y1 in ((-0.076, 0.108, 0.172, -0.060), (-0.108, 0.098, 0.160, 0.004), (-0.142, 0.078, 0.140, 0.024))], tint=0.75)
    with s.mirrored():
        # side struts that wrap under the lowest bell
        def leg(x, z, y0, y1, t):
            return [(x, y0, z), (x, y1, z), (x - t, y1, z + t * 0.4), (x - t, y0, z + t * 0.4)]

        solid(s, [leg(0.082, -0.100, 0.176, 0.094, 0.014), leg(0.080, -0.170, 0.134, 0.082, 0.013), leg(0.058, -0.212, 0.106, 0.050, 0.014), leg(0.029, -0.250, 0.066, 0.004, 0.014)])
        solid(s, [[(0.000, 0.062, -0.258), (0.000, 0.000, -0.258), (0.000, 0.000, -0.246), (0.000, 0.062, -0.246)], [(0.029, 0.066, -0.250), (0.029, 0.004, -0.250), (0.016, 0.004, -0.243), (0.016, 0.066, -0.243)]])
        # forward ledges beside the block
        for x, z, y1, l in ((0.052, -0.118, 0.232, 0.10), (0.060, -0.150, 0.196, 0.09), (0.050, -0.186, 0.160, 0.08), (0.038, -0.218, 0.140, 0.07)):
            bar(s, (x, y1 - l, z), (x, y1, z), 0.022, 0.012, 0.010, 0.005, tint=0.75)
        for (x, y, z), r, p in (((0.036, -0.048, -0.166), 0.0225, 1.1), ((0.050, 0.004, -0.129), 0.0095, 0.8), ((0.075, 0.008, -0.154), 0.0095, 0.8)):
            s.tube((x, 0.070, z), (x, y + r * 0.8, z), r * 1.1, r * 1.12, n=22, tiles="P0", tint=0.7, cap1=False)
            s.engine((x, y, z), r, r * 1.5, n=26 if r > 0.02 else 18, power=p)
    s.tube((0, 0.070, -0.216), (0, -0.020, -0.216), 0.025, n=22, tiles="P0", tint=0.7, cap1=False)
    s.engine((0, -0.038, -0.216), 0.0225, 0.034, n=26, power=1.1)
    return s
