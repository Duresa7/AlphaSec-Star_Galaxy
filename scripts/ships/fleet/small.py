"""Fittings at cockpit scale. All coordinates live on the unpainted hull stations."""

import math

import numpy as np

from kit import COAT, PLATE, V, newell, unit
from plating import Patch, panel, slab
from shapes.small import Form


class Finished(Form):
    def __init__(self, ship):
        super().__init__(ship)
        ship.texture_scale = 0.5
        ship.seam = 0.94
        ship.glow_step = 3.2

    def surface(self, corners, paint):
        s = self.s
        if paint == "glass":
            s.add(corners, s.region_uv("GLASS", [(0.08, 0.72), (0.92, 0.72), (0.92, 0.19), (0.08, 0.19)]), ao=False)
            return
        colour = COAT if paint == "accent" else PLATE
        tint = {"shadow": 0.61, "dark": 0.23}.get(paint, 0.97)
        q = V(corners)
        with s.painted(colour):
            # A continuous backing seals corners where two bevels meet. Leave
            # thin exposed edges as single sheets, especially at marker size.
            if paint == "dark" or np.linalg.norm(np.cross(q[1] - q[0], q[-1] - q[0])) < 0.00034:
                panel(s, q, tint)
                return
            patch = Patch(s, q, q[1] - q[0])
            if s.light:
                panel(s, q, tint)
                return
            if patch.bent:
                # A diagonal across a twisted quad can protrude through a plate.
                # The subdivided backing follows the same surface as the skin.
                patch.base()
            else:
                panel(s, q, 0.14)
            patch.divide(0.147, skew=(0, 0, 0, 12), least=0.042)
            for c in patch.pieces:
                slab(s, patch, c, z=0.0016, low=-0.0024 if patch.bent else -0.0002, tint=tint * s.rng.uniform(0.86, 1.06))

    def cockpit(self, stations):
        arches = super().cockpit(stations)
        s = self.s
        # Main pressure hoops, thinner glazing bars and the two canopy rails.
        for arch in arches[1:]:
            s.pipe(arch, 0.0047, n=10, tiles="P3", tint=0.8)
            if not s.light:
                for p in arch[1:-1]:
                    s.tube(p - V(0, 0.0048, 0), p + V(0, 0.0048, 0), 0.0049, n=8, cap0=True)
        for j in (0, 2, 3, 5):
            s.pipe([a[j] for a in arches], 0.005 if j in (0, 5) else 0.0025,
                   n=9, tiles="METAL", tint=0.9)
        if not s.light:
            for arch in arches[1:-1]:
                for k in (0, 5):
                    s.dome(arch[k], 0.006, up=(1 if k == 0 else -1, 0, 0), h=0.0035)
        return arches

    def drive(self, pos, radius, width=1):
        self.s.engine(pos, radius, n=32, depth=1.16 * radius,
                      outlet=("slot", width) if width > 1 else None, plume=0.83, rim=0.19)

    def cannon(self, pos, length, radius):
        s = self.s
        with s.at(pos):
            # Receiver, cooling jacket, barrel and flared, hollow muzzle.
            def band(a, b, r, t, tile, shade):
                s.tube((0, a * length, 0), (0, b * length, 0), r * radius, t * radius,
                       tiles=tile, n=14, cap0=True, tint=shade, captint=0.18 if b == 1 else shade)

            band(0, 0.45, 1.06, 0.94, "S0", 0.94)
            band(0.44, 0.62, 0.84, 0.63, "RIBS", 0.69)
            band(0.61, 0.94, 0.43, 0.36, "METAL", 0.6)
            band(0.91, 1, 0.48, 0.53, "METAL", 0.97)
            if not s.light:
                s.annulus((0, length + 0.0004, 0), (0, 1, 0), radius * 0.52, radius * 0.35, kind="METAL")
                for a in (0.12, 0.38, 0.405, 0.435, 0.73, 0.88):
                    r = 1.13 if a < 0.5 else 0.54
                    band(a, a + 0.018, r, r, "METAL", 0.87)

    def pod(self, y0, y1, radius):
        """Segmented annular casing over a dark mechanical core."""
        s = self.s
        r, length = radius, y1 - y0
        s.tube((0, y0, 0), (0, y1, 0), r * 0.96, n=36, tiles="G1", cap0=True, tint=0.5, captint=0.15)
        n = 16 if s.light else 32
        for a, b, colour in ((0, 0.09, COAT), (0.14, 0.35, PLATE), (0.37, 0.81, PLATE),
                              (0.82, 0.89, COAT), (0.895, 1, PLATE)):
            for j in range(n):
                def point(k, y):
                    angle = math.tau * k / n
                    return V(math.cos(angle) * r, y0 + y * length, math.sin(angle) * r)
                p, q = j + 0.021, j + 0.979
                # Circumferential tangent crossed with the axial tangent points inward.
                points = [point(p, a), point(p, b), point(q, b), point(q, a)]
                with s.painted(colour):
                    panel(s, points, s.rng.uniform(0.81, 1.0))
                if not s.light:
                    for u, v in ((0, 1), (1, 2), (2, 3), (3, 0)):
                        panel(s, [points[v], points[u], points[u] * V(0.94, 1, 0.94),
                                  points[v] * V(0.94, 1, 0.94)], 0.45)
        s.annulus((0, y0 - 0.0003, 0), (0, -1, 0), r, r * 0.72, n=n, kind="RIBS")
        for frac in (0.103, 0.125, 0.36):
            y = y0 + frac * length
            s.tube((0, y, 0), (0, y + 0.004, 0), r * 1.012, tiles="METAL", cap1=False, n=32)
        if not s.light:
            for i in range(8):
                angle = math.tau * (i + 0.5) / 8
                d = V(math.sin(angle), 0, math.cos(angle))
                with s.at(d * (r - 0.003), x=(d[2], 0, -d[0])):
                    s.box((0, y0 + length * 0.34, 0), (0.019, 0.084, 0.008), "S1")
                    s.box((0, y0 + length * 0.34, 0.007), (0.012, 0.052, 0.002), "GRILLE")
                    s.pipe([(0, y0, 0), (0, y0 + 0.015, 0.009), (0, y0 + length * 0.31, 0.009)],
                           0.0027, n=8)


def intake(s, pos, r):
    """Recessed fan with a stationary stator, inlet lip and a central cone."""
    with s.at(pos):
        s.tube((0, 0, 0), (0, r * 0.12, 0), r, r * 1.015, n=36, tint=0.8, cap1=False)
        s.annulus((0, r * 0.12, 0), (0, 1, 0), r * 1.015, r * 0.83, n=32, kind="METAL")
        s.tube((0, 0.001, 0), (0, 0.003, 0), r * 0.87, n=32, tint=0.12, capuv="GRILLE")
        s.tube((0, 0, 0), (0, 0.29 * r, 0), 0.35 * r, 0.12 * r, n=18, tiles="S0")
        for i in range(10 if s.light else 18):
            angle = math.tau * i / (10 if s.light else 18)
            d = V(math.sin(angle), 0, math.cos(angle))
            with s.at(d * r * 0.25, x=(d[2], 0, -d[0])):
                s.box((0, 0.055 * r, 0), (0.049 * r, 0.072 * r, 0.61 * r), "METAL", rot=0.53, tint=0.55)


def vent(s, pos, w, length, normal=(0, 0, 1)):
    """Bank of angled heat exchanger slats."""
    with s.at(pos, x=unit(np.cross((0, 1, 0), normal)), z=normal):
        s.box((0, 0, -0.005), (w, length, 0.009), "S1")
        s.box((0, 0, 0.0038), (w * 0.84, length * 0.9, 0.0012), "GRILLE", tint=0.24)
        for y in np.linspace(-0.36, 0.36, 4 if s.light else 8):
            s.box((0, length * y, 0.004), (w * 0.78, length * 0.046, 0.0045), "METAL", tint=0.72)


def doors(s, pos, width, length, normal=(0, 0, -1)):
    """Closed landing gear or bomb doors with two hinged leaves and a centre seam."""
    with s.at(pos, z=normal):
        s.box((0, 0, -0.005), (width, length, 0.009), "METAL", tint=0.16)
        for sign in (-1, 1):
            s.box((sign * width * 0.24, 0, 0.003), (width * 0.45, length * 0.95, 0.003), "P3")
            for t in (-0.33, 0.33):
                s.box((sign * width * 0.445, t * length, 0.005),
                      (width * 0.11, length * 0.12, 0.003), "METAL")


def hatch(s, pos, r, normal=(0, 0, 1)):
    d = unit(normal)
    p = V(pos)
    s.tube(p - d * 0.004, p + d * 0.004, r, n=24, tint=0.62)
    s.tube(p + d * 0.003, p + d * 0.006, r * 0.88, n=24, capuv="HATCH")
    if not s.light:
        s.annulus(p + d * 0.0065, d, 0.93 * r, 0.84 * r, n=28, kind="METAL")


def radiator(s, corners, count):
    """Inset graphite radiator with a raised border and transverse cooling fins."""
    a, b, c, d = V(corners)
    n = newell(V(corners))

    def point(u, v, height):
        return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v + n * height

    def patch(u0, u1, v0, v1, height, tile, shade):
        q = [point(u0, v0, height), point(u1, v0, height), point(u1, v1, height), point(u0, v1, height)]
        with s.painted(tile):
            panel(s, q, shade)

    patch(0, 1, 0, 1, 0.0026, "METAL", 0.82)
    patch(0.04, 0.96, 0.03, 0.97, 0.0031, "GRILLE", 0.25)
    for k in range(count):
        u = 0.07 + 0.86 * k / count
        patch(u, u + 0.32 / count, 0.05, 0.95, 0.0038, "S0", 0.78)
