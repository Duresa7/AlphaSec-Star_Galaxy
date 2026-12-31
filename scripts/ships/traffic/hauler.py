"""Spine tug carrying articulated racks of bonded freight."""

from traffic.yard import BONE, COPPER, IRON, OCHRE, RIM, SOOT, Craft


def build():
    s = Craft("hauler", 83)
    zinc = 0xA8B9BA
    blue = 0x637F98
    s.hull([(-41, 6, 3, -4), (-28, 4, 3, -4), (27, 4, 3, -4), (43, 6, 2, -4)], RIM, IRON)
    s.hull([(30, 5, 2, -3), (35, 7, 5, -5), (44, 7, 5, -5), (50, 4, 2, -2)], [IRON, OCHRE, zinc], zinc)
    s.cabin(0, 43, 5, 8, blue)
    s.vent(0, 33, 5.1, 6, 5)
    s.hull([(-44, 13, 2, -4), (-39, 15, 4, -6), (-34, 13, 4, -6), (-31, 6, 3, -4)], [IRON, OCHRE, zinc], zinc)
    for i in range(4):
        y = -21 + 13.5 * i
        s.plate(0, y, -0.5, 21, 11, SOOT, 4, RIM)
        s.vent(0, y, 3.12, 2.9, 8, 5)
        for side in (-1, 1):
            paint = [blue, COPPER, zinc, OCHRE, 0xDCBA88, 0x538A8D, BONE, blue][2 * i + (side > 0)]
            s.crate(6.6 * side, y, 6.5, 9.6, 12.7, 8, paint)
            s.plate(6.6 * side, y, 6.64, 7.9, 0.7, IRON)
    s.hatch(0, -36, 4.1, 3, OCHRE)
    with s.mirrored():
        s.drive(10, -49, -1, 5, zinc)
        s.hull([(-44, 5, 3, -5), (-37, 5, 5, -5), (-32, 4, 4, -4)], blue, zinc, x=10)
        s.plate(10, -39, 5.1, 6, 4, OCHRE, 2)
        s.plate(10, 3, 1, 1.45, 58, IRON, 3)
        for i in range(5):
            s.plate(5.95, -27.75 + 13.5 * i, 4, 11, 0.85, OCHRE, 6)
    return s
