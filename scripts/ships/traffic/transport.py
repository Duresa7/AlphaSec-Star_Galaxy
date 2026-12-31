"""Passenger launch with a tapered stern and four box-shaped vector pods."""

from traffic.yard import BONE, COPPER, IRON, OCHRE, RIM, SOOT, Craft


def build():
    s = Craft("transport", 74)
    olive = 0x898563
    buff = 0xD1B780
    s.hull(
        [
            (-49, 1.2, 0.8, -2),
            (-32, 10, 4, -5),
            (-5, 17, 6, -7),
            (14, 17, 6, -7),
            (23, 13, 6, -6),
            (36, 9.6, 4, -4),
            (46, 4, 3, -2),
        ],
        [COPPER, olive, olive, buff, olive, buff],
        buff,
        IRON,
    )
    s.hull([(-41, 1.5, 2, -1), (-12, 3.3, 7, 1), (21, 3.3, 7, 1), (35, 2, 4.8, 2)], SOOT, IRON)
    with s.mirrored():
        s.deck([(11, 9), (27, 24), (28, 28), (13, 17)], 2, 5, RIM, IRON)
        s.deck([(12, -4), (28, 10), (27, 14), (12, 3)], 2, 5, olive, IRON)
        s.plate(27.5, 18.5, 1.6, 2.7, 16, IRON, 3.2)
        for y in (11, 26):
            s.hull(
                [(y - 4, 4.9, 2, -4), (y - 2, 5.4, 4, -4), (y + 4, 5.4, 4, -4), (y + 6, 3, 2, -3)],
                [IRON, buff, OCHRE],
                COPPER,
                IRON,
                x=28,
            )
            s.vent(28, y + 1, 4.1, 5, 4, 3)
            if y == 11:
                s.drive(28, y - 7, -0.6, 3.2, olive)
            else:
                s.plate(28, y - 1.7, 4.1, 5.5, 0.7, BONE)
                s.plate(28, y - 2.7, 4.1, 3.9, 0.6, OCHRE)
        s.hull(
            [(-27, 1, 4, -2), (-10, 4, 7, -1), (14, 4, 7, -1), (23, 2, 5, -1)],
            [olive, buff, olive],
            olive,
            IRON,
            x=8,
        )
        s.deck([(14.6, -3), (16, -4), (16, 12), (14.6, 13)], 5.1, 3, BONE, IRON)
        s.plate(8, 9, 7.1, 5.3, 0.65, IRON)
        s.plate(8, 11, 7.1, 5.3, 0.65, IRON)
        s.plate(8, 5, 7.12, 5.6, 3, COPPER)
        s.plate(8, 2, 7.12, 5.6, 1, BONE)
        s.vent(8, -5, 7.12, 4, 5)
        s.scuff(8, 3, 7.21, 5, 19, 17)
        s.face([(1.4, -30, 4.22), (4.4, -30, 4.22), (5.5, -14, 5.45), (2.5, -14, 5.45)], COPPER)
    s.cabin(0, 33, 5, 10, olive)
    s.hatch(0, 13, 7.09, 2.3, OCHRE)
    s.vent(0, -2, 7.1, 3.6, 14, 9)
    return s
