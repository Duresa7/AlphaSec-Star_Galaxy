"""Republic Frigate (Hammerhead-class): proportions measured from the KOTOR frames."""

from kit import Ship, V
from shapes.form import bar, oval, shell, solid


def build():
    s = Ship("republic_frigate", "republic", seed=43, engine=(1.0, 0.95, 0.68))

    # -- blade: two tapering halves, folded along the front ridge
    def plan(z, ridge, edge, aft):
        (ex, ey), (ax, ay) = edge, aft
        return [V(0, ridge, z), V(ex, ey, z), V(ax, ay, z), V(-ax, ay, z), V(-ex, ey, z)]

    mid = (0.480, (0.086, 0.430), (0.050, 0.322))
    solid(s, [plan(0.004, *mid), plan(0.250, 0.430, (0.034, 0.412), (0.022, 0.386))])
    solid(s, [plan(-0.004, *mid), plan(-0.240, 0.433, (0.036, 0.414), (0.024, 0.378)), plan(-0.258, 0.424, (0.022, 0.408), (0.018, 0.384))])
    solid(s, [plan(-0.004, 0.473, (0.081, 0.426), (0.05, 0.33)), plan(0.004, 0.473, (0.081, 0.426), (0.05, 0.33))], tint=0.35)

    # -- round hub behind the blade, cheek discs and their twin barrels
    for a, b, r0, r1 in ((0, 0.066, 0.068, 0.068), (0.066, 0.077, 0.068, 0.056), (0.077, 0.082, 0.050, 0.048), (0.082, 0.092, 0.032, 0.028)):
        for sx in (-1, 1):
            s.tube((sx * a, 0.342, 0), (sx * b, 0.342, 0), r0, r1, n=36, tiles="P0")
    with s.mirrored():
        for z in (-0.008, 0.008):
            s.tube((0.096, 0.330, z), (0.096, 0.462, z), 0.0032, n=8)
        bar(s, (0.096, 0.325, 0), (0.096, 0.372, 0), 0.016, 0.028)
        # lower battery: two stacked pairs of long guns, clearly the stronger one
        for x, z, y in ((0.010, -0.270, 0.528), (0.020, -0.284, 0.520)):
            s.tube((x, 0.352, z), (x, 0.410, z), 0.0055, n=8, cap0=True)
            s.tube((x, 0.410, z), (x, y, z), 0.0034, n=8)
    bar(s, (0, 0.372, -0.268), (0, 0.418, -0.268), 0.040, 0.026)
    # slim single gun on top
    bar(s, (0, 0.386, 0.256), (0, 0.410, 0.256), 0.020, 0.012)
    s.tube((0, 0.400, 0.262), (0, 0.482, 0.268), 0.0024, n=8)

    # -- one long low body: overlapping rounded shells with a dark collar under each edge
    for y0, y1, w, z0, z1 in ((0.318, 0.262, 0.050, -0.044, 0.046), (0.270, 0.130, 0.060, -0.044, 0.060), (0.130, -0.010, 0.063, -0.045, 0.063),
                              (-0.010, -0.180, 0.064, -0.046, 0.062), (-0.180, -0.405, 0.061, -0.042, 0.058)):
        c, h = (z0 + z1) / 2, (z1 - z0) / 2
        shell(s, [oval((0, y0 - 0.002, c), w * 0.88, h * 0.88), oval((0, y0 - 0.010, c), w * 0.98, h * 0.98), oval((0, y0 - 0.028, c), w * 1.02, h * 1.03), oval((0, y1 + 0.012, c), w * 1.02, h * 1.03), oval((0, y1, c), w * 0.97, h * 0.97)])
    shell(s, [oval((0, 0.30, 0.006), 0.050, 0.042), oval((0, -0.36, 0.006), 0.052, 0.044)], tint=0.45)
    shell(s, [oval((0, -0.398, 0.010), 0.052, 0.040), oval((0, -0.440, 0.012), 0.040, 0.030)], tint=0.6)
    # raised fairings along the back, each tucked behind the one ahead
    for y0, y1, w, a, b in ((0.262, 0.030, 0.036, 0.096, 0.092), (0.066, -0.106, 0.037, 0.099, 0.090), (-0.066, -0.430, 0.041, 0.106, 0.084)):
        shell(s, [oval((0, y0, a - 0.044), w * 0.55, 0.010, p=3), oval((0, y0 - 0.014, a - 0.034), w * 0.92, 0.024, p=3), oval((0, y0 - 0.046, a - 0.028), w, 0.028, p=3),
                  oval((0, y1 + 0.040, b - 0.026), w, 0.026, p=3), oval((0, y1, b - 0.036), w * 0.88, 0.016, p=3)], tint=1.05)
    # belly pod
    shell(s, [oval((0, 0.110, -0.060), 0.018, 0.012), oval((0, 0.092, -0.064), 0.032, 0.024), oval((0, -0.090, -0.064), 0.032, 0.024), oval((0, -0.150, -0.050), 0.020, 0.010)], tint=0.8)

    with s.mirrored():
        # side rail from the cheek to the engine arms
        bar(s, (0.064, 0.310, -0.010), (0.070, -0.060, -0.010), 0.016, 0.016, tint=1.0)
        # swept arm, open between hull and nacelle
        solid(s, [[(0.056, 0.080, -0.018), (0.056, -0.110, -0.018), (0.056, -0.110, -0.002), (0.056, 0.080, -0.002)],
                  [(0.138, -0.130, -0.034), (0.138, -0.300, -0.034), (0.138, -0.300, -0.016), (0.138, -0.130, -0.016)]])
        # flattened nacelle dropping away outboard; its intake is raked, top edge first
        T = -22

        def rake(c, rx, rz, k):
            r = oval(c, rx, rz, T, n=28, p=2.8)
            r[:, 1] += k * (r[:, 2] - c[2])
            return r

        mouth = (0.143, -0.090, -0.033)
        shell(s, [rake(mouth, 0.045, 0.030, 0.9), rake((0.146, -0.140, -0.037), 0.054, 0.036, 0.6), rake((0.147, -0.250, -0.041), 0.055, 0.037, 0), rake((0.143, -0.400, -0.038), 0.052, 0.033, 0), rake((0.137, -0.455, -0.034), 0.042, 0.024, 0)], caps=(False, False))
        rim = rake(mouth, 0.045, 0.030, 0.9)
        inner = [rake(mouth, 0.037, 0.022, 0.9), rake((0.146, -0.180, -0.037), 0.036, 0.021, 0.3)]
        for i in range(len(rim)):
            j = (i + 1) % len(rim)
            for q, t in (([rim[i], rim[j], inner[0][j], inner[0][i]], 1.0), ([inner[0][i], inner[0][j], inner[1][j], inner[1][i]], 0.35)):
                s.add(q, s.patch_uv("P0", 0.01, 0.01, [(0, 0)] * 4), tint=t)
        q = inner[1]
        s.add(q[::-1], s.patch_uv("P0", 0.01, 0.01, [(0, 0)] * len(q)), tint=0.15)
        # the arm carries on into the intake as a swept strut
        bar(s, (0.066, 0.030, -0.012), (0.152, -0.170, -0.034), 0.034, 0.014, 0.024, 0.012)
        s.engine((0.136, -0.476, -0.032), 0.0130, 0.034, outlet=("slot", 3.0), up=(0.38, 0, 1), plume=0.8)
        # round inner drive on the shoulder between hull and nacelle
        s.tube((0.077, -0.240, 0.002), (0.077, -0.440, -0.004), 0.022, 0.024, n=20, tiles="P0", cap0=True, cap1=False)
        s.engine((0.077, -0.474, -0.006), 0.0165, 0.036, n=20, plume=0.8)
    return s
