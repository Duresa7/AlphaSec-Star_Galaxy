"""Sith Dreadnought (Harrower-class): proportions measured from the SWTOR frames."""

import math

from kit import Ship, V
from shapes.form import bar, deck, slope, solid

# starboard half of the plan, nose to stern
BLADE = [(0.074, 0.462), (0.098, 0.468), (0.290, 0.080), (0.286, 0.058), (0.258, 0.044), (0.292, -0.066),
         (0.345, -0.066), (0.462, -0.094), (0.505, -0.186), (0.412, -0.226), (0.449, -0.350), (0.120, -0.462), (0.0, -0.470), (0.0, 0.082), (0.057, 0.082)]


def crest(x, y):
    """Upper deck height: highest on the centre line, falling to the outer lip."""
    ridge = slope((0.468, -0.006), (0.082, 0.044), (-0.20, 0.052), (-0.47, 0.050))(0, y)
    edge = {0.468: -0.006}
    reach = max(0.10, 0.099 + (0.468 - y) * 0.49)
    f = min(1.0, abs(x) / min(reach, 0.46))
    lip = slope((0.468, -0.008), (0.08, 0.010), (-0.35, 0.014), (-0.47, 0.016))(0, y)
    return ridge * (1 - f) + lip * f


def build():
    s = Ship("sith_dreadnought", "sith", seed=7, engine=(0.86, 0.95, 1.0))
    with s.mirrored():
        # two thick plates with a dark recess between them
        deck(s, BLADE, crest, lambda x, y: crest(x, y) - 0.010, inset=0.003)
        core = [(x - 0.010 if x > 0.08 else x, y - 0.004) for x, y in BLADE]
        core[0], core[-1], core[-3], core[-2] = (0.078, 0.452), (0.061, 0.078), (0.116, -0.452), (0.0, -0.460)
        deck(s, core, lambda x, y: crest(x, y) - 0.010, lambda x, y: -0.030 + 0.1 * max(0, y - 0.2) * 0.1, tint=0.45)
        low = [(0.074, 0.462), (0.096, 0.466), (0.284, 0.084), (0.252, 0.050), (0.284, -0.080), (0.410, -0.130), (0.430, -0.190), (0.390, -0.230), (0.418, -0.340),
               (0.120, -0.446), (0.0, -0.452), (0.0, 0.140), (0.061, 0.140)]
        deck(s, low, lambda x, y: slope((0.468, -0.024), (0.10, -0.026), (-0.47, -0.026))(0, y),
             lambda x, y: slope((0.468, -0.036), (0.14, -0.050 + 0.06 * min(x, 0.2)), (-0.47, -0.050 + 0.055 * min(x, 0.4)))(0, y), bottom_inset=0.004)
        # long trunk under the middle, from the fork to the stern
        deck(s, [(0.0, 0.110), (0.052, 0.104), (0.074, 0.085), (0.112, -0.180), (0.112, -0.440), (0.0, -0.446)], -0.044, slope((0.11, -0.060), (-0.44, -0.086)), tint=0.85, bottom_inset=0.004)
        # one broad terrace steps the hull up beside the ridge
        deck(s, [(0.0, 0.056), (0.026, 0.050), (0.196, -0.300), (0.196, -0.372), (0.110, -0.440), (0.0, -0.448)],
             lambda x, y: crest(x, y) + 0.016, lambda x, y: crest(x, y) - 0.004, inset=0.002)
        # continuous centre ridge, a long roof climbing from the fork to the bridge
        solid(s, [[(0, y, a), (b, y, a), (f, y, z), (0, y, z)] for y, b, a, f, z in ((0.056, 0.010, 0.050, 0.003, 0.054), (-0.250, 0.092, 0.050, 0.022, 0.108), (-0.400, 0.112, 0.050, 0.030, 0.110), (-0.432, 0.096, 0.050, 0.026, 0.104))])
        # long low arms, broad at the bridge foot, out over the shoulders
        solid(s, [[(0.018, -0.275, 0.112), (0.018, -0.410, 0.112), (0.018, -0.410, 0.096), (0.018, -0.275, 0.096)],
                  [(0.200, -0.274, 0.081), (0.200, -0.334, 0.081), (0.200, -0.334, 0.070), (0.200, -0.274, 0.070)],
                  [(0.306, -0.276, 0.064), (0.306, -0.310, 0.064), (0.306, -0.310, 0.055), (0.306, -0.276, 0.055)]])
        # compact stepped bridge
        for z0, z1, w, y0, y1 in ((0.108, 0.120, 0.074, -0.330, -0.456), (0.124, 0.135, 0.092, -0.352, -0.470), (0.138, 0.149, 0.080, -0.364, -0.468), (0.152, 0.161, 0.058, -0.378, -0.462), (0.162, 0.171, 0.034, -0.392, -0.456)):
            deck(s, [(0.0, y0), (w * 0.45, y0 - 0.012), (w, (y0 + y1) / 2 - 0.018), (w * 0.86, y1), (0.0, y1)], z1, z0, inset=0.003)
        deck(s, [(0.0, -0.362), (0.060, -0.384), (0.060, -0.450), (0.0, -0.450)], 0.160, 0.100, tint=0.4)

        # triangular drive in each outboard stern corner
        a, b = V(0.449, -0.350, 0), V(0.120, -0.462, 0)
        along = (a - b) / math.dist(a, b)
        aft = V(along[1], -along[0], 0)
        o = b + along * 0.02
        corners = [(0.215, -0.008), (0.0, 0.030), (0.0, -0.044)]
        with s.at((0, 0, 0)):
            s.engine(o + aft * 0.024, depth=0.028, d=aft, outlet=("tri", corners, 0.16), plume=0.6, rim=0.22)
        bar(s, o - along * 0.012 - aft * 0.03, o - along * 0.012 + aft * 0.026, 0.018, 0.092, up=(0, 0, 1))
    # stacked hangars at the end of the fork
    for z0, z1, w, t in ((0.004, 0.020, 0.036, 1), (-0.030, -0.010, 0.048, 1)):
        s.decal([(w, 0.084, z0), (-w, 0.084, z0), (-w, 0.084, z1), (w, 0.084, z1)], "HANGAR", up=0.0015, st=((0, 1), (1, 1), (1, 0), (0, 0)))
    return s
