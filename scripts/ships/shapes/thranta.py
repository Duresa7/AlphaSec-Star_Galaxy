"""Thranta-class corvette: proportions measured from the Esseles broadside."""

import math

from kit import Ship, V
from shapes.form import bar, oval, shell, solid


def build():
    s = Ship("thranta_corvette", "republic", seed=59, engine=(1.0, 0.92, 0.70))

    # -- bow blade: square tipped, with a filled, upright trailing edge
    def plan(z, nose, w, aft, k=0.62):
        return [V(w * 0.45, nose, z), V(w, nose - 0.026, z), V(w * k, aft, z), V(-w * k, aft, z), V(-w, nose - 0.026, z), V(-w * 0.45, nose, z)]

    up = [plan(-0.012, 0.482, 0.033, 0.352), plan(0.030, 0.480, 0.031, 0.352), plan(0.066, 0.460, 0.023, 0.352), plan(0.100, 0.440, 0.014, 0.351), plan(0.136, 0.420, 0.009, 0.350)]
    dn = [plan(-0.012, 0.482, 0.033, 0.352), plan(-0.028, 0.480, 0.031, 0.352), plan(-0.070, 0.460, 0.023, 0.351), plan(-0.108, 0.440, 0.014, 0.349), plan(-0.147, 0.418, 0.009, 0.348)]
    solid(s, up)
    solid(s, dn)
    # upright shoulder drum right behind the blade
    for a, b, r0, r1 in ((-0.070, 0.070, 0.043, 0.043), (0.070, 0.084, 0.041, 0.034), (0.084, 0.095, 0.018, 0.015), (-0.070, -0.090, 0.043, 0.036), (-0.090, -0.100, 0.018, 0.015)):
        s.tube((0, 0.394, a), (0, 0.394, b), r0, r1, n=30, tiles="P0")
    with s.mirrored():
        for x, r in ((0.044, 0.040), (0.050, 0.035), (0.055, 0.024)):
            s.tube((0, 0.408, 0), (x, 0.408, 0), r, n=30, tiles="P0")
        for z in (-0.007, 0.005):
            s.tube((0.059, 0.396, z), (0.059, 0.500, z), 0.0026, n=8, cap0=True)
        # gussets between the neck and the trailing edge
        solid(s, [[(0, y, a), (0.012, y, a), (0.012, y, b), (0, y, b)] for y, a, b in ((0.236, 0.034, 0.040), (0.355, 0.034, 0.066))])
        # four equal round ports just aft of the cheek
        for k in range(4):
            s.tube((0.036, 0.232 + 0.0405 * k, 0.000), (0.052, 0.232 + 0.0405 * k, 0.000), 0.0165, 0.0145, n=20, tiles="P0", cap1=False)
            s.tube((0.036, 0.232 + 0.0405 * k, 0.000), (0.047, 0.232 + 0.0405 * k, 0.000), 0.0095, n=16, tiles="P0", tint=0.2)

    # -- one slim neck from the tower to the bow, with a single long blister
    shell(s, [oval((0, 0.390, -0.002), 0.036, 0.034, p=2.2), oval((0, 0.330, -0.006), 0.043, 0.044, p=2.2), oval((0, 0.10, -0.007), 0.045, 0.046, p=2.2), oval((0, -0.040, -0.006), 0.045, 0.046, p=2.2), oval((0, -0.100, -0.004), 0.034, 0.034, p=2.2)])
    shell(s, [oval((0, 0.168, 0.006), 0.046, 0.038, p=2.2), oval((0, 0.140, 0.010), 0.050, 0.044, p=2.2), oval((0, 0.070, 0.012), 0.052, 0.049, p=2.2), oval((0, 0.000, 0.010), 0.050, 0.044, p=2.2), oval((0, -0.014, 0.008), 0.046, 0.040, p=2.2)], tint=1.05)
    # keel fairing under the head
    shell(s, [oval((0, 0.378, -0.056), 0.018, 0.014), oval((0, 0.300, -0.056), 0.022, 0.016), oval((0, 0.226, -0.052), 0.018, 0.014), oval((0, 0.205, -0.046), 0.008, 0.006)])

    # -- transverse tower: an upright drum crossed by the side hubs
    y = -0.108
    for a, b, r0, r1 in ((-0.080, 0.080, 0.042, 0.042), (0.080, 0.092, 0.046, 0.042), (0.092, 0.104, 0.040, 0.022), (-0.080, -0.094, 0.044, 0.042), (-0.094, -0.108, 0.040, 0.026)):
        s.tube((0, y, a), (0, y, b), r0, r1, n=32, tiles="P0")
    with s.mirrored():
        for x, r in ((0.060, 0.046), (0.067, 0.038)):
            s.tube((0, y, 0.002), (x, y, 0.002), r, n=32, tiles="P0")
        # braces ahead of the drum
        for z in (0.060, -0.060):
            bar(s, (0.022, y + 0.030, z), (0.030, y + 0.105, z * 0.62), 0.010, 0.012)
    s.dish((0, y, 0.108), 0.012, aim=(0.2, 0.6, 0.6))
    s.tube((0, y, -0.106), (0, y, -0.118), 0.010, n=12, tiles="P0")
    s.tube((0, y - 0.018, -0.116), (0, y + 0.082, -0.116), 0.003, n=8, cap0=True)

    # -- engine section: two large central drives inside an X of four deep housings
    solid(s, [[(-hw, yy, -h), (hw, yy, -h), (hw, yy, h), (-hw, yy, h)] for yy, hw, h in ((-0.110, 0.050, 0.034), (-0.180, 0.084, 0.042), (-0.395, 0.084, 0.042), (-0.415, 0.070, 0.030))], tint=0.85)
    with s.mirrored():
        s.tube((0.052, -0.230, 0.002), (0.052, -0.420, 0.002), 0.036, 0.038, n=26, tiles="P0", cap1=False)
        s.engine((0.052, -0.442, 0.002), 0.0285, 0.040, n=28, hole=0.42, power=1.2)
        for sg in (1, -1):
            c, a = V(0.088, 0, 0.080 * sg - 0.002), math.radians(-30 * sg)
            u, n = V(math.cos(a), 0, math.sin(a)), V(-math.sin(a), 0, math.cos(a)) * sg

            def ring(yy, hw, lo, hi, du=0.0):
                m = c + V(0, yy, 0)
                return [m + u * (du - hw) + n * lo, m + u * (du + hw) + n * lo, m + u * (du + hw) + n * hi, m + u * (du - hw) + n * hi]

            # rectangular housing with a flat lip and a sloping front
            solid(s, [ring(-0.222, 0.030, -0.018, 0.004), ring(-0.262, 0.045, -0.028, 0.026), ring(-0.440, 0.045, -0.028, 0.026)])
            solid(s, [ring(-0.440, 0.041, -0.024, 0.020), ring(-0.492, 0.041, -0.024, 0.020)], caps=(False, False))
            back = ring(-0.464, 0.041, -0.024, 0.020)
            s.add(back[::-1] if sg < 0 else back, s.patch_uv("P0", 0.01, 0.01, [(0, 0)] * 4), tint=0.3)
            rim, hole = ring(-0.492, 0.044, -0.027, 0.024), ring(-0.492, 0.040, -0.022, 0.019)
            solid(s, [ring(-0.482, 0.044, -0.027, 0.024), rim], caps=(True, False))
            for i in range(4):
                j = (i + 1) % 4
                q = [rim[i], rim[j], hole[j], hole[i]]
                s.add(q if V(s_normal(q)).dot(V(0, -1, 0)) > 0 else q[::-1], s.patch_uv("P0", 0.01, 0.01, [(0, 0)] * 4))
            # ribs along the outer face
            for k in range(6):
                f = -0.036 + 0.0144 * k
                bar(s, c + u * f + n * 0.026 + V(0, -0.300, 0), c + u * f + n * 0.026 + V(0, -0.470, 0), 0.007, 0.006, up=tuple(n))
            # pivot drums on the front shoulder
            s.tube(c + V(0, -0.270, 0) + u * 0.020 + n * 0.024, c + V(0, -0.270, 0) + u * 0.052 + n * 0.024, 0.017, n=20, tiles="P0", cap0=True)
            s.tube(c + V(0, -0.262, 0) - u * 0.034 + n * 0.022, c + V(0, -0.262, 0) + u * 0.010 + n * 0.022, 0.015, n=20, tiles="P0", cap0=True)
            for e in (-0.021, 0.021):
                p = c + u * e - n * 0.002 + V(0, -0.489, 0)
                s.engine(p, 0.0150, 0.026, n=22, hole=0.46, plume=0.8, power=0.85)
            # broad angled web that ties the housing to the common body and the tower
            root, tip = (V(0.018, 0, 0.026 * sg), V(0.074, 0, 0.012 * sg)), (c - u * 0.034 - n * 0.020, c + u * 0.030 - n * 0.020)
            solid(s, [[root[0] + V(0, -0.125, 0), root[1] + V(0, -0.165, 0), root[1] + V(0, -0.410, 0), root[0] + V(0, -0.400, 0)],
                      [tip[0] + V(0, -0.215, 0), tip[1] + V(0, -0.240, 0), tip[1] + V(0, -0.425, 0), tip[0] + V(0, -0.425, 0)]], tint=0.8)
            # swept webs back to the tower
            for e in (-0.024, 0.024):
                a0 = c + u * e * 0.5 + n * -0.010 + V(0, -0.232, 0)
                bar(s, (0.034 + e * 0.2, y - 0.030, 0.050 * sg + e * 0.2), tuple(a0 + V(0, -0.02, 0)), 0.012, 0.010)
    return s


def s_normal(q):
    from kit import newell

    return newell(V([tuple(p) for p in q]))
