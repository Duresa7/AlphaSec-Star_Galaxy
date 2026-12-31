"""Packet corvette. A narrow neck links the crosswise cab to the spindle hull."""

from traffic.yard import BONE, IRON, OCHRE, RIM, SOOT, Craft


def build():
    s = Craft("corvette", 82)
    jade = 0x498784
    s.hull([(-45, 3, 1, -2), (-23, 5, 2, -3), (-13, 5.5, 3, -4), (18, 3, 2, -2), (44, 2.3, 1, -2)], IRON, RIM)
    s.hull([(-18, 5, 2, -4), (-12, 8, 4, -5), (1, 9.3, 4, -5), (16, 6, 4, -4), (24, 2.9, 2, -2)], BONE, jade)
    s.hull(
        [(37, 8, 1.5, -2.5), (40, 10, 2.4, -3), (45, 9.7, 2.4, -3), (49, 4, 1, -2)], [jade, BONE, jade], BONE
    )
    s.cabin(0, 44, 2.45, 5.8, jade)
    with s.mirrored():
        s.plate(6.2, 42.6, 2.48, 1.8, 4.5, OCHRE)
        s.plate(1.4, 30, 2.2, 1.1, 14, jade, 2)
        s.plate(4.45, -2, 4.11, 2, 20, jade)
        s.plate(4.45, 5, 4.2, 2, 1.5, BONE)
        s.plate(4.45, -6, 4.2, 2, 0.8, BONE)
        s.plate(4.45, -8, 4.2, 2, 0.8, BONE)
        s.plate(1.4, 30, 2.26, 0.7, 6, BONE)
        s.plate(6, 42.4, 2.53, 1.9, 0.6, RIM)
        s.scuff(4, 1, 4.26, 3, 21, 12)
        s.drive(5.2, -46, 0, 4.2, jade)
        s.plate(3, -20, 3, 3.3, 5, RIM, 5)
        s.vent(3, -20, 3.1, 2.4, 3, 3)
    s.hull([(-14, 2.3, 4.5, 2), (-9, 3.1, 5.7, 2), (8, 3.1, 5.7, 2), (17, 1, 4.2, 2)], [RIM, BONE, RIM], IRON)
    s.hatch(0, 4, 5.8, 2, jade)
    s.vent(0, -5, 5.8, 3.1, 6, 6)
    s.plate(0, -32, 2.5, 21.8, 19, SOOT, 6, RIM)
    for i, colour in enumerate([jade, 0xBEA16E, BONE, 0xABA8A0]):
        for row in range(2):
            s.crate((i - 1.5) * 5.1, -36.5 + row * 9, 4.1, 4.8, 8.7, 2.5, colour)
    return s
