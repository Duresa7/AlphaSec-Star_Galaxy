"""Grain scow with paired pressurised panniers and an open dorsal channel."""

from traffic.yard import BONE, COPPER, IRON, OCHRE, RIM, SOOT, Craft


def build():
    s = Craft("freighter", 68)
    slate = 0x535E78
    ivory = 0xE0DFD4
    s.hull(
        [
            (-49, 1.2, 0.7, -1),
            (-33, 5, 3, -3),
            (-15, 8.5, 4, -5),
            (14, 8.5, 4, -5),
            (34, 5.6, 3, -3),
            (44, 3, 1.7, -2),
            (50, 0.65, 0.3, -1),
        ],
        [slate, ivory, slate, ivory, OCHRE, slate],
        ivory,
        slate,
    )
    with s.mirrored():
        s.deck(
            [(5, -15), (18, -14), (23, -10), (24.5, -6), (24.5, 5), (22, 10), (18, 13), (5, 15)],
            1.8,
            5.4,
            slate,
            RIM,
        )
        s.deck([(7, -13), (18, -12), (22, -8), (23, 4), (20, 9), (16, 11), (7, 12)], 3, 2, ivory, IRON)
        s.crate(12, 0, 4.1, 5.5, 18, 2, 0xB9B8AB)
        s.hatch(18.5, 2, 3.1, 3.1, COPPER)
        s.vent(18, -5, 3.1, 4, 4)
        s.plate(21.3, 1, 3.12, 0.8, 8, OCHRE)
        s.scuff(17, 0, 3.23, 10, 19, 16)
        s.hull(
            [(-12, 3.35, 2.4, -3.6), (-6, 3.7, 3.6, -3.6), (3, 2, 2.1, -1)],
            [OCHRE, ivory],
            slate,
            IRON,
            x=19.6,
        )
        s.drive(19.6, -16, -0.4, 3.3, ivory)
        # A pair of raised runners protects the loading rail between them.
        s.hull(
            [(-35, 0.38, 3.15, -1), (-16, 2.8, 5.1, 1), (13, 2.8, 5.1, 1), (35, 0.75, 3.4, 1)],
            [ivory, ivory, ivory],
            BONE,
            slate,
            x=3.55,
        )
        for y in (-7, 7, 12):
            s.plate(3.55, y, 5.17, 3.8, 0.46, slate)
        s.plate(3.55, 0, 5.18, 2.9, 5.3, OCHRE)
        s.plate(3.55, 4, 5.18, 2.9, 1.3, COPPER)
        s.vent(3.55, -11, 5.2, 2.9, 5)
        s.scuff(3.55, -2, 5.27, 3, 25, 15)
        s.plate(8.7, 0.5, 3.13, 0.85, 17, slate)
        s.plate(8.7, 7, 3.19, 0.56, 3, BONE)
        s.plate(8.7, 2, 3.19, 0.56, 4, OCHRE)
        s.plate(18.6, 6.3, 3.18, 2.8, 1.4, COPPER)
    s.plate(0, 0, 4.12, 1.3, 27, SOOT)
    s.vent(0, -6, 4.22, 1.4, 9, 7)
    s.cabin(0, 24, 3.8, 7, slate)
    return s
