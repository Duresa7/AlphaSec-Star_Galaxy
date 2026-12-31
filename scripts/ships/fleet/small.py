"""Plates, glass and fittings for craft with a crew of one to a few.

Finished draws the surfaces of a shape file with real plates. The rest are the parts that
give a small ship its scale: machinery behind covers, slats, hatches, guns and piping.
"""

import math

import numpy as np

from kit import COAT, MECH, PLATE, SECOND, V, newell, offset_poly, poly_area, unit
from plating import Face, Patch, dress, panel, slab
from shapes.small import Form

# what a surface is painted with, and how bright it is
LOOKS = {
    "base": (PLATE, 1.0),
    "frame": (PLATE, 1.05),
    "roof": (PLATE, 1.0),
    "shadow": (PLATE, 0.62),
    "field": (COAT, 1.0),
    "trim": (COAT, 1.0),
    "stripe": ("A1", 1.0),
    "dark": ("METAL", 0.20),
    "mech": ("G1", 0.75),
    "steel": ("METAL", 0.85),
}


def size_of(q):
    return math.sqrt(sum(np.linalg.norm(np.cross(q[i] - q[0], q[i + 1] - q[0])) for i in range(1, len(q) - 1)) / 2)


class Finished(Form):
    finished = True
    plates = 0.105  # length of an ordinary plate
    busy = 0.4  # how many small covers lie on the plates
    rails = 0.55  # share of plates with a raised border
    skew = (0,)  # angles, in degrees, at which seams may cross a plate

    def __init__(self, ship):
        super().__init__(ship)
        ship.texture_scale = 0.5
        ship.seam = 0.9
        ship.trim = self.rails
        ship.glow_step = 3.2

    def glass(self, corners, tint=1.0):
        """A pane, brighter towards its upper edge."""
        q = V(corners)
        n = newell(q)
        up = V(0, 0, 1) - n * n[2] if abs(n[2]) < 0.97 else V(0, -1, 0)
        up = unit(up)
        side = np.cross(up, n)
        a, b = q @ side, q @ up
        st = np.stack([0.08 + 0.84 * (a - a.min()) / max(np.ptp(a), 1e-9), 0.90 - 0.80 * (b - b.min()) / max(np.ptp(b), 1e-9)], 1)
        self.s.add(q, self.s.region_uv("GLASS", st), ao=False, tint=tint)

    def surface(self, corners, paint="base"):
        s, q = self.s, V(corners)
        if paint in ("glass", "red"):
            self.glass(q, 1.0 if paint == "glass" else 0.99)
            return
        coat, tint = LOOKS[paint]
        size = size_of(q)
        with s.painted(coat):
            if s.light or isinstance(coat, str) or size < 0.020:
                panel(s, q, tint * s.rng.uniform(0.95, 1.03))
                return
            f = (Patch if len(q) == 4 else Face)(s, q)
            f.divide(self.plates * (2.2 if paint == "field" else 1.5 if paint == "roof" else 1.0), skew=self.skew, least=0.02)
            f.base()
            for c in f.pieces:
                if paint in ("shadow", "field", "trim") or f.steps is not None or math.sqrt(poly_area(c)) < 0.022:
                    slab(s, f, c, tint=tint * s.rng.uniform(0.94, 1.04))
                else:
                    dress(s, f, c, tint=tint, busy=self.busy)

    def posts(self, arches, r):
        s = self.s
        for a in arches:
            s.pipe(a, r, n=8, tiles="P3", tint=0.95)
        for i in range(len(arches[0])):
            s.pipe([a[i] for a in arches], r, n=8, tiles="P3", tint=0.95)
        if not s.light:
            for a in arches:
                for p in a:
                    s.dome(p, r * 1.02, h=r * 1.02, n=8, m=3, tiles="P3")

    def drive(self, pos, radius, **look):
        self.s.engine(pos, radius, n=28, plume=0.8, **look)

    # -- fittings ----------------------------------------------------------

    def rings(self, axis_from, along, rows, n=28):
        """Turned part. rows are (start, end, radius, end radius, tile, brightness)."""
        s, a, d = self.s, V(axis_from), unit(along)
        for y0, y1, r0, r1, tile, tint in rows:
            s.tube(a + d * y0, a + d * y1, r0, r1, n=n, tiles=tile, cap0=True, tint=tint)

    def cased(self, c, y0, y1, r, plates, n=36, tint=1.0, gap=0.05, coat="S0", dark=0.32):
        """Drum along the ship clad in separate curved plates, over a dark core."""
        s = self.s
        c = V(c)
        s.tube(c + V(0, y0, 0), c + V(0, y1, 0), r * 0.965, n=n, tiles="METAL", cap0=True, tint=dark)
        if s.light:
            with s.painted(coat):
                s.tube(c + V(0, y0 + 0.004, 0), c + V(0, y1 - 0.004, 0), r, n=n, tiles=coat if isinstance(coat, str) else "P1", cap1=False, tint=tint)
            return
        k = n // plates
        for p in range(plates):
            shade = tint * s.rng.uniform(0.88, 1.06)
            for j in range(k):
                a0 = math.tau * (p + (j / k) * (1 - gap)) / plates
                a1 = math.tau * (p + ((j + 1) / k) * (1 - gap)) / plates
                e0, e1 = V(math.sin(a0), 0, math.cos(a0)), V(math.sin(a1), 0, math.cos(a1))
                f, b = c + V(0, y1, 0), c + V(0, y0, 0)
                with s.painted(coat):
                    panel(s, [b + e0 * r, b + e1 * r, f + e1 * r, f + e0 * r], shade, along=(0, 1, 0), nrm=np.array([e0, e1, e1, e0]))
                for o, sg in ((f, 1), (b, -1)):
                    q = [o + e0 * r, o + e1 * r, o + e1 * r * 0.96, o + e0 * r * 0.96]
                    with s.painted("METAL"):
                        panel(s, q[::sg], 0.7)

    def clasp(self, c, y, r, count=6, size=(0.010, 0.022, 0.004), first=0.0, tile="METAL", tint=0.9):
        """Fittings spaced evenly round a drum."""
        s = self.s
        for i in range(count):
            a = first + math.tau * i / count
            e = V(math.sin(a), 0, math.cos(a))
            with s.at(V(c) + V(0, y, 0) + e * (r - 0.0008), x=(e[2], 0, -e[0]), z=e):
                s.box((0, 0, 0), size, tile, tint=tint)

    def inlay(self, corners, rim=0.0045, h=0.0024, floor="G0", fill=1.0, coat=None, tint=1.0):
        """Machinery seen through an opening with a raised frame. Lies on any flat face."""
        s = self.s
        f = Face(s, V(corners))
        out = f.poly
        inner = offset_poly(out, rim)
        lift = f.lift
        with s.painted(coat or PLATE):
            for i in range(len(out)):
                j = (i + 1) % len(out)
                mid0, mid1 = out[i] * 0.75 + inner[i] * 0.25, out[j] * 0.75 + inner[j] * 0.25
                panel(s, [*lift([out[i], out[j]], 0.0002), *lift([mid1, mid0], h)], 0.9 * tint)
                panel(s, [*lift([mid0, mid1], h), *lift([inner[j], inner[i]], h)], 1.05 * tint)
        for i in range(len(out)):
            j = (i + 1) % len(out)
            s.add(np.concatenate([lift([inner[i], inner[j]], h), lift([inner[j], inner[i]], 0.0006)]), s.patch_uv("METAL", 0.02, h, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.3)
        lo, ext = inner.min(0), np.maximum(np.ptp(inner, axis=0), 1e-6)
        base = lift(inner, 0.0006)
        s.add(base, s.patch_uv(floor, *ext, (inner - lo) / ext), tint=0.8)
        if not s.light and fill:
            s.greeble(base, int(poly_area(inner) / 4.5e-5 * fill), size=(0.005, 0.015), height=(0.0008, h * 0.95), tiles=MECH + SECOND, margin=0.02)
        return f

    def slats(self, a, b, c, d, count, h=0.0045, tint=0.8, depth=0.0010):
        """Louvres that run from edge a-b, spaced towards edge d-c, over a black floor."""
        s = self.s
        a, b, c, d = V(a), V(b), V(c), V(d)
        n = newell(V([a, b, c, d]))
        if s.light:
            count = max(4, int(count * 0.42))
        with s.painted("METAL"):
            panel(s, [p + n * depth * 0.2 for p in (a, b, c, d)], 0.10)
        for k in range(count):
            t0, t1 = (k + 0.14) / count, (k + 0.70) / count
            p, q = a + (d - a) * t0, b + (c - b) * t0
            r, t = b + (c - b) * t1, a + (d - a) * t1
            with s.painted("S0"):
                panel(s, [p + n * depth, q + n * depth, r + n * h, t + n * h], tint * s.rng.uniform(0.92, 1.05))
            if not s.light:
                with s.painted("METAL"):
                    panel(s, [t + n * h, r + n * h, r + n * depth * 0.3, t + n * depth * 0.3], 0.35)

    def border(self, corners, w, h, coat=PLATE, tint=1.0):
        """Raised rim round a flat outline."""
        f = Face(self.s, V(corners))
        inner = offset_poly(f.poly, w)
        with self.s.painted(coat):
            for i in range(len(inner)):
                j = (i + 1) % len(inner)
                o0, o1, i1, i0 = f.poly[i], f.poly[j], inner[j], inner[i]
                panel(self.s, f.lift([o0, o1, i1, i0], h), tint)
                panel(self.s, [*f.lift([o0, o1], 0), *f.lift([o1, o0], h)], 0.8 * tint)
                panel(self.s, [*f.lift([i0, i1], h), *f.lift([i1, i0], 0)], 0.5 * tint)

    def trace(self, points, w=0.0022, h=0.0012, normal=(0, 0, 1), tint=1.0, tile="S0"):
        """Thin raised line across a panel."""
        if self.s.light:
            return
        for a, b in zip(points, points[1:]):
            a, b = V(a), V(b)
            d = unit(b - a)
            x = unit(np.cross(d, V(normal)))
            with self.s.at((a + b) / 2, x=x, y=d, z=normal):
                self.s.box((0, 0, 0), (w, np.linalg.norm(b - a) + w * 0.6, h), tile, tint=tint)

    def lid(self, at, w, l, h=0.003, normal=(0, 0, 1), along=(0, 1, 0), tile="P3", tint=1.0, taper=0.12):
        """Access cover."""
        n = unit(normal)
        y = unit(V(along) - n * n.dot(V(along)))
        with self.s.at(at, x=np.cross(y, n), y=y, z=n):
            self.s.box((0, 0, -0.0004), (w, l, h), tile, tint=tint, taper=taper)

    def hatch(self, at, r, normal=(0, 0, 1)):
        s, n, p = self.s, unit(normal), V(at)
        s.tube(p - n * 0.003, p + n * 0.0022, r, n=20, tint=0.6, capuv="HATCH")
        if not s.light:
            s.annulus(p + n * 0.0026, n, r * 0.98, r * 0.84, n=20, kind="METAL")

    def barrel(self, at, y0, y1, r, hot=True, along=(0, 1, 0)):
        """Gun barrel with a jacket and a flared muzzle with a dark bore."""
        s = self.s
        L = y1 - y0
        self.rings(V(at) + unit(along) * y0, along, [
            (0, 0.30 * L, r * 1.25, r * 1.2, "S0", 0.8), (0.28 * L, 0.36 * L, r * 1.5, r * 1.5, "METAL", 0.95),
            (0.34 * L, 0.80 * L, r * 0.78, r * 0.72, "METAL", 0.65), (0.78 * L, L, r * 1.0, r * 1.06, "METAL", 1.0)], n=14)
        tip = V(at) + unit(along) * y1
        s.tube(tip, tip + unit(along) * 0.0004, r * 0.62, n=12, tint=0.08)

    def hose(self, points, r=0.0022, tint=0.8, tile="METAL"):
        if not self.s.light:
            self.s.pipe([V(p) for p in points], r, n=7, tiles=tile, tint=tint)

    def ember(self, corners, tint=1.0, out=None):
        """Small working light. out turns it to face that way."""
        q = V(corners)
        if out is not None and newell(q).dot(V(out)) < 0:
            q = q[::-1]
        self.s.add(q, self.s.region_uv("HOT", [(0.2, 0.2), (0.8, 0.2), (0.8, 0.8), (0.2, 0.8)][: len(q)]), ao=False, tint=tint)
