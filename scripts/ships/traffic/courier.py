"""Rotary mail hold with an off-axis flight deck and a single loading tongue."""

from math import cos, pi, sin

from traffic.yard import BONE, COPPER, IRON, OCHRE, RIM, SOOT, Craft


def build():
    s = Craft("courier", 169)
    clay, linen = 0xC27C54, 0xE6CBAA

    def point(i, radius, z):
        return (radius * cos(i * pi / 10), radius * sin(i * pi / 10), z)

    last = None
    for z, r, paint in [(-9, 33, IRON), (-4, 41, RIM), (1, 41, SOOT), (6, 37, clay), (9, 18, linen)]:
        ring = [point(i, r, z) for i in range(20)]
        if last is None:
            s.face(ring[::-1], IRON)
        else:
            s.bridge(last, ring, paint)
        last = ring
    s.face(last, RIM)
    for i in range(20):
        a, b = i + 0.035, i + 0.965
        paint = [BONE, clay, linen, linen, RIM, linen, clay, clay, linen, linen][i % 10]
        s.face([point(a, 36, 6.32), point(b, 36, 6.32), point(b, 20, 8.85), point(a, 20, 8.85)], paint)
        s.face([point(a, 26, 7.93), point(b, 26, 7.93), point(b, 25.5, 8.01), point(a, 25.5, 8.01)], RIM)
        for t in [i + 0.13, i + 0.74]:
            s.face(
                [
                    point(t, 35, 6.54),
                    point(t + 0.07, 35, 6.54),
                    point(t + 0.07, 34, 6.71),
                    point(t, 34, 6.71),
                ],
                IRON,
            )
        if i in (0, 1, 7, 8, 11, 12, 17):
            s.face([point(a, 33, 6.86), point(b, 33, 6.86), point(b, 30, 7.32), point(a, 30, 7.32)], IRON)
    s.hatch(0, 0, 9.1, 14.5, clay)
    s.vent(0, -0.4, 9.36, 10, 8)
    s.hull(
        [(8, 7, 7, -6), (33, 8, 8, -6), (47, 7, 6, -4), (52, 5, 3, -2)],
        [IRON, clay, OCHRE],
        linen,
        IRON,
        x=-6,
    )
    s.crate(-6, 28, 10, 11, 16, 4, clay)
    s.hull(
        [(2, 8, 7, -5), (18, 9.4, 10, -5), (34, 9, 10, -4), (43, 5, 6, -3)],
        [clay, linen, clay],
        linen,
        IRON,
        x=19,
    )
    s.cabin(19, 31, 10, 15, clay)
    s.scuff(19, 18, 10.14, 12, 6, 9)
    s.plate(-24, 0, 8.6, 11, 11, COPPER, 3)
    s.hatch(-24, 0, 8.7, 5.1, COPPER)
    with s.mirrored():
        s.hull([(-40, 8, 4, -6), (-30, 9.4, 8, -8), (-14, 6, 9, -6)], [RIM, linen], clay, IRON, x=12)
        s.drive(12, -46, -0.6, 9, clay)
        s.plate(12, -26, 9.1, 9, 12, IRON, 2)
        s.vent(12, -26, 9.2, 8, 11)
        s.plate(34, 0, 7.5, 9, 13, clay, 11)
        s.plate(34, 0, 7.62, 8, 3, BONE)
        s.scuff(34, 0, 7.7, 7, 10)
    return s
