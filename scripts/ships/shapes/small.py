"""Cross sections shared by the unpainted studies and the finished craft.

Stations are ordered aft to nose for a fuselage, root to tip for a wing.
The angular sections keep a hard chine and leave a flat seat for the canopy.
"""

from kit import V
from plating import panel


class Form:
    def __init__(self, ship):
        self.s = ship

    def surface(self, corners, paint):
        panel(self.s, corners)

    def shell(self, rings, paint):
        for j, (a, b) in enumerate(zip(rings, rings[1:])):
            for i in range(len(a)):
                self.surface([a[i - 1], b[i - 1], b[i], a[i]], paint(i, j))
        self.surface(rings[0], "dark")
        self.surface(rings[-1][::-1], "base")

    def body(self, stations, bands=(), trim=(), chine=0.62):
        """Y, half beam, keel height, roof height. Trim runs lengthwise."""
        rings = []
        for y, w, low, high in stations:
            z, h = (low + high) / 2, (high - low) / 2
            rings.append([V(x * w, y, z + k * h) for x, k in (
                (chine, 1), (-chine, 1), (-1, 0.38), (-1, -0.48),
                (-chine, -1), (chine, -1), (1, -0.48), (1, 0.38))])

        def paint(i, j):
            if j in bands or i in trim:
                return "accent"
            return "shadow" if i in (4, 5, 6) else "base"

        self.shell(rings, paint)

    def wing(self, stations, bands=(), spar=True):
        """X, trailing edge, leading edge, height, half thickness."""
        rings = []
        for x, aft, fore, z, t in stations:
            rings.append([V(x, aft + (fore - aft) * u, z + t * v) for u, v in (
                (0, 0.34), (0.19, 1), (0.79, 1), (1, 0.32),
                (1, -0.32), (0.79, -1), (0.19, -1), (0, -0.34))])

        def paint(i, j):
            if i in (0, 4):
                return "dark"
            if j in bands or (spar and i in (3, 5)):
                return "accent"
            return "shadow" if i in (1, 7) else "base"

        self.shell(rings, paint)

    def cockpit(self, stations):
        """Y, half beam, sill, crown. The outer windscreen tapers to the roof."""
        arches = [[V(x * w, y, z + (h - z) * k) for x, k in
                   ((1, 0), (0.72, 0.7), (0.48, 1), (-0.48, 1), (-0.72, 0.7), (-1, 0))]
                  for y, w, z, h in stations]
        for j, (a, b) in enumerate(zip(arches, arches[1:])):
            for i in range(5):
                self.surface([a[i], b[i], b[i + 1], a[i + 1]], "base" if j == 0 else "glass")
        # A raised coaming keeps the fuselage plating clear of the glass.
        rails = [[a[0] + V(0.005, 0, -0.009), *a, a[-1] + V(-0.005, 0, -0.009),
                  a[-1] + V(0.012, 0, -0.055), a[0] + V(-0.012, 0, -0.055)] for a in arches]
        for a, b in zip(rails, rails[1:]):
            for i in (0, 1, 7, 8, 9):
                self.surface([a[i - 1], b[i - 1], b[i], a[i]], "dark" if i in (1, 7) else "shadow")
        self.surface(rails[0], "shadow")
        self.surface(rails[-1][::-1], "dark")
        return arches

    def pod(self, y0, y1, radius):
        self.s.tube((0, y0, 0), (0, y1, 0), radius, cap0=True, n=24)

    def cannon(self, pos, length, radius):
        self.s.tube(pos, V(pos) + V(0, length, 0), radius, radius * 0.46, cap0=True)

    def drive(self, pos, radius, width=1):
        self.s.engine(pos, radius, n=16, outlet=("slot", width) if width > 1 else None, plume=0)
