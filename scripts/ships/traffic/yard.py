"""Shared parts for the civilian yard. A keel is about 100 units long."""

from math import cos, pi, sin

from kit import GLOW, HULL, Ship

IRON = 0x424950
RIM = 0x89979A
SOOT = 0x242A34
GLASS = 0x32728B
SKY = 0xABEAF4
BONE = 0xE8DBC0
OCHRE = 0xDD903E
COPPER = 0xAF6339
HOT = None


class Craft(Ship):
    def __init__(self, name, seed):
        # Only the kit's geometry and AO are used. The packer drops fleet metadata.
        super().__init__(name, "republic", seed=seed)

    def _navigation_lamps(self, allp):
        pass  # Traffic has no live effect points.

    def face(self, points, paint):
        # In the raw file the unused U channel holds the sRGB paint code.
        tint = self.rng.uniform(0.82, 1.0)
        self.add(points, [(paint or 0, 0)] * len(points), tint=tint, mat=GLOW if paint is HOT else HULL)

    def bridge(self, a, b, paint):
        for i in range(len(a)):
            j = (i + 1) % len(a)
            self.face([a[i], a[j], b[j], b[i]], paint[i] if isinstance(paint, list) else paint)

    def hull(self, rows, coat, chine=RIM, side=IRON, x=0, bevel=0.28):
        """Sections from stern to bow, as station, half-beam, roof and floor."""
        last = None
        for i, (y, w, h, b) in enumerate(rows):
            u, z = w * (1 - bevel), h - (h - b) * 0.32
            ring = [(x + a, y, c) for a, c in [(-u, h), (u, h), (w, z), (w, b), (-w, b), (-w, z)]]
            if last is None:
                self.face(ring[::-1], side)
            else:
                roof = coat[i - 1] if isinstance(coat, list) else coat
                self.bridge(last, ring, [roof, chine, side, IRON, side, chine])
            last = ring
        self.face(last, side)

    def deck(self, poly, z, depth, coat, wall=IRON, taper=0.94):
        """Chamfered deck, with a counter-clockwise plan."""
        x, y = (sum(a) / len(poly) for a in zip(*poly))
        low = [(u, v, z - depth) for u, v in poly]
        high = [(x + (u - x) * taper, y + (v - y) * taper, z) for u, v in poly]
        self.face(low[::-1], IRON)
        self.bridge(low, high, wall)
        self.face(high, coat)

    def plate(self, x, y, z, w, length, coat, depth=0, wall=IRON):
        corners = [(x + i * w / 2, y + j * length / 2) for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
        if depth:
            self.deck(corners, z, depth, coat, wall)
        else:
            self.face([(a, b, z) for a, b in corners], coat)

    def vent(self, x, y, z, w, length, n=5):
        self.plate(x, y, z, w, length, SOOT)
        for i in range(n):
            self.plate(x, y + ((i + 0.5) / n - 0.5) * length, z + 0.06, w * 0.88, length * 0.37 / n, RIM)

    def hatch(self, x, y, z, r, coat):
        def disc(k, h, c):
            self.face(
                [(x + r * k * cos(i * pi / 5), y + r * k * sin(i * pi / 5), z + h) for i in range(10)], c
            )

        disc(1, 0, SOOT)
        disc(0.84, 0.06, coat)
        disc(0.58, 0.12, RIM)
        self.plate(x, y, z + 0.18, 0.72 * r, 0.26 * r, IRON)

    def scuff(self, x, y, z, w, length, n=9):
        """Break painted edges with flaking primer, scratches and repair patches."""
        for _ in range(n):
            dx, dy = self.rng.uniform(-0.43, 0.43, 2)
            a, b = x + w * dx, y + length * dy
            size = self.rng.uniform(0.09, 0.32)
            self.face(
                [(a - size, b, z), (a + size, b - size, z), (a, b + 2.4 * size, z)],
                int(self.rng.choice([BONE, RIM, IRON])),
            )

    def cabin(self, x, y, z, w, coat):
        """Sloped forward glazing with a centre mullion and a sun visor."""
        with self.at((x, y, z), scale=w):
            self.hull(
                [
                    (-1, 0.46, 0.35, -0.32),
                    (-0.5, 0.5, 0.48, -0.29),
                    (0.13, 0.5, 0.48, -0.22),
                    (0.74, 0.34, 0.06, -0.2),
                ],
                [coat, coat, GLASS],
                GLASS,
                IRON,
            )
            self.plate(0, -0.18, 0.49, 0.64, 0.48, BONE)
            self.plate(0, -0.23, 0.497, 0.46, 0.27, IRON)
            self.plate(0, -0.23, 0.504, 0.4, 0.22, GLASS)
            self.plate(0, -0.15, 0.511, 0.36, 0.03, SKY)
            self.plate(0, -0.23, 0.515, 0.04, 0.22, BONE)
            for a, b, c in [(-0.36, -0.317, IRON), (-0.025, 0.025, RIM), (0.317, 0.36, IRON)]:
                self.face(
                    [(a, 0.13, 0.492), (b, 0.13, 0.492), (b * 0.68, 0.74, 0.072), (a * 0.68, 0.74, 0.072)], c
                )

            for a, b in [(-0.31, -0.06), (0.06, 0.31)]:
                self.face(
                    [(a, 0.16, 0.47), (b, 0.16, 0.47), (b * 0.96, 0.23, 0.422), (a * 0.96, 0.23, 0.422)], SKY
                )

    def drive(self, x, y, z, r, coat):
        """Recessed throat and a short luminous collar readable from overhead."""
        last = None
        for station, radius, colour in [
            (1.55, 0.79, coat),
            (0.74, 1, coat),
            (0.42, 1, RIM),
            (0.21, 0.84, SOOT),
            (0, 0.9, HOT),
            (-0.16, 0.94, IRON),
            (-0.16, 0.71, RIM),
            (0.06, 0.61, SOOT),
        ]:
            ring = [
                (x + r * radius * cos(i * pi / 4), y + r * station, z + r * radius * sin(i * pi / 4))
                for i in range(8)
            ]
            if last is None:
                self.face(ring[::-1], IRON)
            else:
                self.bridge(last, ring, colour)
            last = ring
        self.face(last, HOT)
        for i in range(8):
            a = pi * i / 4

            def cleat(station, offset):
                return (x + r * 1.01 * cos(a + offset), y + station * r, z + r * 1.01 * sin(a + offset))

            self.face([cleat(0.69, -0.06), cleat(0.69, 0.06), cleat(0.45, 0.06), cleat(0.45, -0.06)], IRON)

    def crate(self, x, y, z, w, length, h, coat):
        self.hull(
            [(y - length / 2, w / 2, z, z - h), (y + length / 2, w / 2, z, z - h)],
            coat,
            coat,
            IRON,
            x,
            bevel=0.16,
        )
        for sign in (-1, 1):
            self.plate(x, y + sign * length * 0.36, z + 0.06, w * 0.84, length * 0.09, RIM)
        self.plate(x - 0.17 * w, y - 0.17 * length, z + 0.07, w * 0.33, length * 0.12, BONE)
        for i in (-1, 0, 1):
            self.plate(x + i * w * 0.24, y + 0.12 * length, z + 0.07, w * 0.06, length * 0.27, IRON)
        self.scuff(x, y, z + 0.11, w * 0.8, length * 0.75, 4)
