"""Port survey launch. A glass gondola hangs between two short lifting booms."""

from traffic.yard import BONE, IRON, OCHRE, RIM, SOOT, Craft


def build():
    s = Craft("patrol", 146)
    lake = 0x3D878C
    frost = 0xBCD2C8
    s.hull(
        [(-13, 8, 2, -6), (-3, 14, 6, -9), (13, 14, 7, -9), (26, 12, 6, -7), (34, 6, 1, -4)],
        [RIM, frost, frost, lake],
        lake,
    )
    s.cabin(0, 20, 7, 20, OCHRE)
    s.plate(0, -5, 7, 10, 10, IRON, 3)
    s.hatch(0, -5, 7.1, 4.4, OCHRE)
    with s.mirrored():
        s.deck([(8, -7), (32, -19), (40, -15), (38, 8), (11, 15)], 4, 9, lake, RIM)
        s.deck([(11, -4), (30, -13), (30, 2), (11, 11)], 5, 2, frost, IRON)
        s.deck([(19, -9), (23, -11), (23, 6), (19, 8)], 5.16, 0.6, OCHRE)
        s.hull(
            [(-27, 8, 6, -7), (-14, 11, 10, -9), (8, 11, 10, -9), (16, 8, 7, -6), (21, 4, 3, -4)],
            [IRON, lake, OCHRE, BONE],
            frost,
            IRON,
            x=38,
        )
        s.drive(38, -35, 0, 9.8, lake)
        s.crate(38, 1, 11, 13, 12, 3, frost)
        s.vent(38, -9, 10.1, 10, 6)
        s.scuff(38, -9, 10.26, 14, 7, 10)
        s.plate(38, 10, 9.8, 12, 4, OCHRE, 3)
        s.plate(38, 10, 9.9, 10, 0.7, IRON)
        s.plate(38, -15, 10, 14, 3, OCHRE, 3)
        s.plate(26, -4, 5.15, 2.5, 12, lake)
        s.plate(26, -5, 5.22, 1.5, 6, BONE)
        s.scuff(20, -1, 5.28, 8, 8, 12)
        s.plate(13, 1, 6, 4, 8, SOOT, 4)
        s.plate(13, 1, 6.15, 3, 3, BONE)
    return s
