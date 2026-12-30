"""Terminus-class destroyer: proportions measured from the SWTOR frames."""

from kit import Ship, V
from shapes.form import bar, deck, slope, solid


def build():
    s = Ship("terminus_destroyer", "sith", seed=19, engine=(0.86, 0.94, 1.0))
    # half width of the lower lip, nose to stern
    lip = slope((0.496, 0.036), (0.457, 0.067), (-0.338, 0.169))
    w = lambda y: lip(0, y)
    with s.mirrored():
        # flat chamfered lower shelf that runs the whole length
        deck(s, [(0, 0.496), (0.036, 0.496), (0.067, 0.457), (0.169, -0.338), (0.120, -0.362), (0, -0.362)], -0.022, -0.036)
        # dark well between the shelf and the armour above it
        deck(s, [(0, 0.462), (0.024, 0.462), (0.050, 0.432), (0.150, -0.330), (0, -0.340)], 0.003, -0.022, tint=0.35)
        # tall armoured cheeks as wide as the shelf, split by a deep channel
        cheek = slope((0.48, 0.015), (0.30, 0.018), (-0.14, 0.022))
        deck(s, [(0.013, 0.480), (0.030, 0.476), (0.065, 0.440), (0.160, -0.300), (0.013, -0.300)], lambda x, y: cheek(x, y) - 0.05 * max(0.0, x - 0.04), lambda x, y: cheek(x, y) - (0.012 if y > 0.4 else 0.022))
        bar(s, (0.0, 0.474, -0.010), (0.0, 0.440, -0.010), 0.030, 0.026)  # surround standing proud of the well
        # low rails along the channel, stepping up towards the bridge
        solid(s, [[(0.013, y, 0.0), (b, y, 0.0), (b - 0.004, y, z), (0.013, y, z)] for y, b, z in ((0.400, 0.024, 0.022), (0.060, 0.030, 0.028))])
        solid(s, [[(0.013, y, 0.0), (b, y, 0.0), (b - 0.005, y, z), (0.013, y, z)] for y, b, z in ((0.062, 0.030, 0.028), (0.034, 0.030, 0.036), (-0.200, 0.030, 0.040))])
        # long flank plates ahead of the citadel
        solid(s, [[(w(y) - 0.050, y, 0.018), (w(y) - 0.012, y, -0.004), (w(y) - 0.016, y, 0.016), (w(y) - 0.046, y, z)] for y, z in ((0.060, 0.020), (0.030, 0.034), (-0.150, 0.042))])

        # citadel: sloping planar sides, leaning in towards the bridge
        base = [(0.048, -0.165), (0.144, -0.142), (0.156, -0.300), (0.138, -0.366), (0, -0.372), (0, -0.215)]
        solid(s, [[(x, y, z) for x, y in ring] for z, ring in (
            (0.004, base),
            (0.063, [(0.046, -0.206), (0.086, -0.222), (0.092, -0.330), (0.080, -0.372), (0, -0.376), (0, -0.240)]))])
        solid(s, [[(x, y, z) for x, y in ring] for z, ring in (
            (0.063, [(0.046, -0.228), (0.068, -0.240), (0.074, -0.350), (0.062, -0.372), (0, -0.376), (0, -0.245)]),
            (0.074, [(0.040, -0.246), (0.052, -0.254), (0.054, -0.340), (0.044, -0.362), (0, -0.366), (0, -0.262)]))])
        # stern block that carries the drives
        solid(s, [[(0, y, a), (hw, y, a), (hw, y, b), (0, y, b)] for y, hw, a, b in ((-0.340, 0.104, -0.074, 0.060), (-0.386, 0.084, -0.066, 0.052))], tint=0.6)
        # raked stalks with flat cross heads
        solid(s, [[(0.074, -0.330, 0.062), (0.108, -0.340, 0.050), (0.108, -0.392, 0.046), (0.074, -0.392, 0.062)],
                  [(0.094, -0.350, 0.086), (0.118, -0.358, 0.072), (0.120, -0.408, 0.070), (0.096, -0.408, 0.086)]])
        bar(s, (0.104, -0.360, 0.074), (0.142, -0.384, 0.108), 0.022, 0.010, 0.011, 0.007, up=(-0.6, 0, 0.8))
        solid(s, [[(0.136 + a, y, 0.106 + b) for a, b in ((-0.007, -0.003), (0.012, 0.007), (0.008, 0.013), (-0.011, 0.003))] for y in (-0.352, -0.408)])
        # tail spikes under the stalks
        solid(s, [[(0.130, -0.330, 0.030), (0.158, -0.300, 0.012), (0.150, -0.340, 0.004), (0.120, -0.350, 0.010)], [(0.122, -0.418, 0.014), (0.126, -0.420, 0.012), (0.125, -0.420, 0.010), (0.121, -0.418, 0.011)]])
        # swept stabilisers, drooping towards the tips
        def rib(x, z, y0, y1, t):
            return [(x, y0, z), (x, y1, z), (x, y1, z - t), (x, y0, z - t)]

        solid(s, [rib(0.130, -0.004, -0.170, -0.330, 0.018), rib(0.172, -0.016, -0.268, -0.390, 0.016), rib(0.216, -0.045, -0.380, -0.478, 0.013)])
        # a step, then a narrower blade out to the tip
        solid(s, [rib(0.214, -0.0455, -0.402, -0.466, 0.0105), rib(0.286, -0.0935, -0.546, -0.592, 0.0075)])
        # deep angular keel, one plane each side down to a narrow foot
        solid(s, [[(0, y, a), (hw, y, a), (f, y, b), (0, y, b)] for y, hw, a, f, b in
                  ((0.262, 0.006, -0.034, 0.002, -0.038), (-0.060, 0.082, -0.034, 0.010, -0.114), (-0.196, 0.112, -0.034, 0.014, -0.148), (-0.225, 0.112, -0.034, 0.014, -0.144), (-0.345, 0.092, -0.034, 0.030, -0.046))], tint=0.9)
        # six drives: a shallow arch of four over two large ones
        for (x, y, z), r, p in (((0.069, -0.424, 0.012), 0.0165, 0.8), ((0.024, -0.430, 0.030), 0.0165, 0.8), ((0.048, -0.436, -0.050), 0.0265, 1.15)):
            s.tube((x, -0.350, z), (x, y + r * 0.7, z), r * 1.20, r * 1.12, n=20, tiles="P0", cap1=False)
            s.engine((x, y, z), r, r * 1.5, n=24, power=p)
    # crosspiece that bridges the channel near the bow, with two lamps
    solid(s, [[(-0.018, y, 0.022), (0.018, y, 0.022), (0.023, y, 0.030), (0.017, y, 0.037), (-0.017, y, 0.037), (-0.023, y, 0.030)] for y in (0.404, 0.364)])
    # recessed, stepped bridge front between the citadel walls
    for k in range(4):
        bar(s, (-0.050, -0.212 - 0.010 * k, 0.036 + 0.0115 * k), (0.050, -0.212 - 0.010 * k, 0.036 + 0.0115 * k), 0.030, 0.008)
    deck(s, [(-0.052, -0.222), (0.052, -0.222), (0.052, -0.30), (-0.052, -0.30)], 0.0735, 0.020, tint=0.35)
    for x, r in ((0, 0.012), (-0.026, 0.008), (0.026, 0.008)):
        h = 0.088 if x == 0 else 0.077
        s.tube((x, -0.290, 0.070), (x, -0.290, h), r, n=16, tiles="P0", cap1=False)
        s.dome((x, -0.290, h), r, n=16, m=5, tiles="P0")
    return s
