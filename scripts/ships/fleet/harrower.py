"""Sith Dreadnought (Harrower-class): forked bow, layered decks, swept command arms."""

from kit import ACCENT, FINE, MECH, PLATES, SECOND, SMOOTH, Ship, V

SX = 0.86


def o(*pts):
    return [(x * SX, y) for x, y in pts]


def build():
    s = Ship("sith_dreadnought", "sith", seed=7)
    top = (0.040, -0.115, -0.045)
    bot = (-0.030, 0.085, 0.022)

    def deck_z(x, y, lift=0.0):
        return V(x * SX, y, top[0] + top[1] * x * SX + top[2] * y + lift)

    def raised(pts, up, tiles, thick=0.004, tint=None, **k):
        t = (top[0] + up, top[1], top[2])
        b = (top[0] + up - thick, top[1], top[2])
        return s.slab(o(*pts), t, b, tiles=tiles, cap_bot=False, chamfer=0.0015, tint=tint, **k)

    with s.mirrored():
        # main deck, one planar half each side
        hull = o((0, -0.455), (0.135, -0.455), (0.20, -0.40), (0.245, -0.315), (0.318, -0.292), (0.338, -0.262), (0.310, -0.118),
                 (0.236, -0.098), (0.196, 0.040), (0.224, 0.056), (0.214, 0.150), (0.184, 0.168), (0.106, 0.490), (0.094, 0.5),
                 (0.068, 0.5), (0.060, 0.490), (0.060, 0.352), (0.050, 0.338), (0.050, 0.190), (0, 0.190))
        bands = [(0.10, 0.0, "LIP"), (0.30, 0.007, "WIN"), (0.26, 0.010, "TRENCH"), (0.20, 0.007, "WINB"), (0.14, 0.0, "LIP")]
        dtop, dbot = s.slab(hull, top, bot, bands=bands, tiles=FINE, under=PLATES, cell=2, chamfer=0.003, fringe=130)
        s.greeble(dtop, 170, size=(0.004, 0.018), height=(0.0012, 0.0036), tiles=FINE, stack=0.2)
        s.greeble(dbot, 130, size=(0.005, 0.026), height=(0.0015, 0.0045), tiles=PLATES + SECOND)

        # lower jaw plate, slightly proud of the deck above it
        jaw = o((0, -0.40), (0.11, -0.40), (0.165, -0.33), (0.205, -0.10), (0.170, 0.05), (0.196, 0.06), (0.188, 0.140), (0.158, 0.160),
                (0.106, 0.470), (0.066, 0.470), (0.066, 0.200), (0, 0.196))
        _, jb = s.slab(jaw, (-0.024, 0.085, 0.022), (-0.043, 0.075, 0.030), bands=[(0.5, 0.004, "TRENCH"), (0.5, 0.0, "LIP")], tiles=PLATES, cell=2, cap_top=False, fringe=90)
        s.greeble(jb, 90, size=(0.006, 0.030), height=(0.002, 0.005), tiles=SECOND + PLATES)
        keel = o((0, -0.33), (0.055, -0.33), (0.085, -0.27), (0.060, 0.03), (0.022, 0.13), (0, 0.13))
        _, kb = s.slab(keel, (-0.036, 0.075, 0.03), (-0.064, 0.13, 0.03), bands=[(0.3, 0.003, "TRENCH"), (0.4, 0.004, "WINB"), (0.3, 0.0, "LIP")], tiles=SECOND, cap_top=False)
        s.greeble(kb, 40, size=(0.006, 0.022), height=(0.002, 0.005), tiles=SECOND)
        # ventral hangar
        s.decal([(0, 0.02, -0.0642), (0, -0.10, -0.0678), (0.030, -0.10, -0.0640), (0.030, 0.02, -0.0604)], "HANGAR", up=0.0012,
                st=((0, 0.5), (1, 0.5), (1, 0), (0, 0)))
        for y0, y1 in ((0.022, 0.030), (-0.108, -0.100)):
            s.box((0.0, (y0 + y1) / 2, -0.0605), (0.070, y1 - y0, -0.010), "METAL", tint=0.5)

        # raised armour fields on the prongs and shoulders
        raised([(0.085, 0.205), (0.155, 0.205), (0.110, 0.425), (0.085, 0.425)], 0.0030, PLATES)
        raised([(0.090, 0.445), (0.110, 0.445), (0.104, 0.478), (0.090, 0.478)], 0.0030, SECOND)
        raised([(0.020, 0.060), (0.170, 0.060), (0.182, 0.110), (0.165, 0.175), (0.070, 0.175), (0.020, 0.150)], 0.0026, PLATES)
        raised([(0.125, -0.120), (0.215, -0.100), (0.185, 0.030), (0.080, 0.030)], 0.0034, FINE)
        raised([(0.245, -0.275), (0.312, -0.262), (0.292, -0.135), (0.232, -0.130)], 0.0036, PLATES)
        raised([(0.125, -0.390), (0.190, -0.370), (0.222, -0.300), (0.215, -0.150), (0.150, -0.170)], 0.0030, SECOND)
        # crimson markings, sprayed on low raised plates
        raised([(0.161, 0.196), (0.177, 0.180), (0.1130, 0.448), (0.1050, 0.440)], 0.0036, ACCENT)
        raised([(0.063, 0.205), (0.081, 0.205), (0.081, 0.425), (0.063, 0.425)], 0.0032, ACCENT)
        raised([(0.206, 0.066), (0.216, 0.064), (0.207, 0.142), (0.196, 0.146)], 0.0036, ACCENT)
        raised([(0.300, -0.268), (0.326, -0.262), (0.303, -0.130), (0.297, -0.150)], 0.0050, ACCENT)
        raised([(0.100, -0.116), (0.121, -0.118), (0.078, 0.028), (0.060, 0.020)], 0.0040, ACCENT)

        # deck machinery beside the notch
        for y in (0.215, 0.245, 0.275, 0.305):
            s.box(deck_z(0.056, y), (0.007, 0.020, 0.0045), MECH)
        for k in range(9):
            s.box(deck_z(0.1905 - k * 0.0085, 0.150 + 0.028 * k + 0.012), (0.0045, 0.013, 0.004), MECH, rot=0.27)
        for x, y in ((0.12, 0.23), (0.10, 0.36), (0.145, 0.10), (0.05, 0.10), (0.18, -0.03), (0.21, -0.22), (0.27, -0.20)):
            s.box(deck_z(x, y, 0.002), (0.024, 0.012, 0.004), "GRILLE", taper=0.05)
            s.box(deck_z(x + 0.004, y + 0.012, 0.002), (0.014, 0.008, 0.006), MECH)
            s.box(deck_z(x - 0.01, y - 0.011, 0.002), (0.008, 0.010, 0.005), SECOND)

        # sponson and wing batteries
        for k in range(4):
            s.ballgun(deck_z(0.200, 0.070 + 0.019 * k, 0.001), s=1.15)
            s.ballgun(deck_z(0.258 + 0.0035 * k, -0.170 - 0.020 * k, 0.004), s=1.05)
        for x, y in ((0.062, -0.005), (0.112, -0.018), (0.150, 0.000), (0.075, 0.085)):
            s.turret(deck_z(x, y, 0.003), s=1.15)

        # side hangar behind the forward sponson
        a, b = V(0.1945 * SX, 0.036, 0.013), V(0.224 * SX, -0.064, 0.013)
        s.decal([b + V(0.0008, 0, -0.016), a + V(0.0008, 0, -0.016), a + V(0.0008, 0, 0), b + V(0.0008, 0, 0)], "HANGAR", st=((0, 1), (1, 1), (1, 0), (0, 0)))

    # twin bow bays, one above the other, at the back of the notch
    w = 0.050 * SX - 0.004
    for z0, z1 in ((0.004, 0.024), (-0.021, -0.002)):
        s.decal([(w, 0.190, z0), (-w, 0.190, z0), (-w, 0.190, z1), (w, 0.190, z1)], "HANGAR", up=0.0015, st=((0, 1), (1, 1), (1, 0), (0, 0)))
    for z in (0.0275, 0.0008, -0.0245):
        s.box((0, 0.190, z - 0.002), (2 * w + 0.008, 0.012, 0.004), "METAL", tint=0.55)

    with s.mirrored():
        # arrowhead superstructure
        wedge = [(0, -0.335), (0.082, -0.335), (0.096, -0.300), (0.008, 0.092), (0, 0.092)]
        wt, _ = s.slab(wedge, (0.0800, -0.06, -0.055), (0.036, -0.10, -0.045), bands=[(0.16, 0.0, "LIP"), (0.40, 0.006, "WIN"), (0.30, 0.009, "TRENCH"), (0.14, 0.003, "PIPES")], tiles=FINE, cap_bot=False, fringe=140)
        s.greeble(wt, 46, size=(0.004, 0.015), height=(0.0015, 0.004), tiles=FINE)

        def wz(x, y, up=0.0):
            return V(x, y, 0.0800 - 0.06 * x - 0.055 * y + up)

        for pts, tl in (([(0.0, -0.022), (0.026, -0.022), (0.007, 0.070), (0.0, 0.076)], ACCENT), ([(0.060, -0.250), (0.075, -0.250), (0.040, -0.082), (0.026, -0.082)], ACCENT)):
            s.slab(pts, (0.0828, -0.06, -0.055), (0.0800, -0.06, -0.055), tiles=tl, cap_bot=False, chamfer=0.001)
        s.turret(wz(0.014, -0.045, 0.001), s=1.2)
        s.box(wz(0.0, -0.085), (0.030, 0.030, 0.012), SECOND, taper=0.2)
        for y in (-0.075, -0.09, -0.105):
            s.mast(wz(0.010, y, 0.010), 0.022, r=0.0007)

        # stepped broadside batteries in the angle of the wedge
        step = [(0.078, -0.275), (0.172, -0.262), (0.156, -0.125), (0.052, -0.110)]
        s.slab(step, (0.053, -0.115, -0.045), (0.036, -0.115, -0.045), bands=[(1.0, 0.002, "PIPES")], tiles=MECH + SECOND, cap_bot=False)
        for r in range(2):
            for k in range(4):
                x, y = 0.108 + 0.026 * r + 0.0030 * k, -0.138 - 0.034 * k
                s.turret((x, y, 0.0535 - 0.115 * x - 0.045 * y), fwd=(0.35, 0.94, 0), s=1.25)

        # neck and the long swept arms
        neck = [(0, -0.330), (0.048, -0.325), (0.060, -0.270), (0.018, -0.160), (0, -0.155)]
        s.slab(neck, 0.1100, 0.0800, bands=[(0.5, 0.0, "TRENCH"), (0.5, 0.003, "WIN")], tiles=SECOND, cap_bot=False)
        arm = [(0, -0.330), (0.055, -0.318), (0.222, -0.405), (0.238, -0.398), (0.236, -0.352), (0.040, -0.190), (0, -0.178)]
        at, ab = s.slab(arm, (0.1200, -0.045, 0), (0.1060, -0.020, 0), bands=[(0.22, 0.0, "LIP"), (0.50, 0.005, "WINB"), (0.28, 0.0, "LIP")], tiles=FINE, chamfer=0.002)
        s.greeble(at, 40, size=(0.004, 0.014), height=(0.001, 0.003), tiles=FINE)
        s.greeble(ab, 30, size=(0.005, 0.016), height=(0.0015, 0.004), tiles=SECOND)
        s.slab([(0.060, -0.312), (0.212, -0.392), (0.214, -0.372), (0.066, -0.250)], (0.1222, -0.045, 0), (0.1200, -0.045, 0), tiles=ACCENT, cap_bot=False, chamfer=0.001)

        # command tiers
        for pts, z0, z1, wn in (
            ([(0, -0.372), (0.070, -0.388), (0.092, -0.372), (0.088, -0.318), (0.014, -0.205), (0, -0.202)], 0.1180, 0.1320, "WIN"),
            ([(0, -0.372), (0.056, -0.384), (0.072, -0.370), (0.068, -0.328), (0.012, -0.240), (0, -0.237)], 0.1325, 0.1450, "WIN"),
            ([(0, -0.368), (0.036, -0.374), (0.050, -0.362), (0.046, -0.330), (0.010, -0.272), (0, -0.270)], 0.1455, 0.1560, "GLASS"),
        ):
            bt, _ = s.slab(pts, (z1, -0.05, 0.02), (z0, 0.02, 0), bands=[(0.20, 0.0, "LIP"), (0.55, 0.004, wn), (0.25, 0.0015, "LIP")], tiles=FINE, chamfer=0.0015)
            s.greeble(bt, 14, size=(0.004, 0.012), height=(0.001, 0.003), tiles=FINE)
        s.slab([(0, -0.335), (0.012, -0.335), (0.006, -0.288), (0, -0.286)], (0.1535, -0.05, 0.02), (0.1500, -0.05, 0.02), tiles=ACCENT, cap_bot=False, chamfer=0.001)
        s.box((0.026, -0.352, 0.1465), (0.012, 0.018, 0.008), SECOND)
        s.mast((0.030, -0.356, 0.152), 0.034)
        s.mast((0.022, -0.362, 0.152), 0.022)

        # stern block with the drive array
        stern = [(0, -0.478), (0.098, -0.478), (0.112, -0.462), (0.112, -0.430), (0, -0.430)]
        s.slab(stern, (0.054, -0.13, 0), (-0.034, 0.10, 0), bands=[(0.12, 0.0, "LIP"), (0.76, 0.003, "=G"), (0.12, 0.0, "LIP")], tiles=SECOND)
        s.engine((0.062, -0.503, 0.006), 0.0235, 0.030, n=24)
        s.engine((0.032, -0.4935, -0.0205), 0.0085, 0.016, n=14, plume=0.8)
        s.engine((0.032, -0.4935, 0.0355), 0.0085, 0.016, n=14, plume=0.8)
        for x in (0.128, 0.150):
            s.box((x, -0.438, -0.004), (0.014, 0.040, 0.016), MECH)
        for k in range(4):
            s.pipe([(0.098 + 0.004 * k, -0.47, 0.030 - 0.012 * k), (0.12 + 0.012 * k, -0.445, 0.028 - 0.012 * k)], 0.0016)
    s.engine((0, -0.506, 0.006), 0.0265, 0.032, n=26)

    # insignia on the shoulders
    for sx in (-1, 1):
        x, y, r = 0.115 * SX, 0.118, 0.022
        q = [(sx * (x + a * r), y + b * r, 0.0433 + top[1] * (x + sx * a * r) + top[2] * (y + b * r)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        s.decal(q, "INSIGNIA", up=0.0006, st=((0, 1), (1, 1), (1, 0), (0, 0)))
    return s
