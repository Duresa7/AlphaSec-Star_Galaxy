"""Volumes shared by the unpainted studies of the small craft and the finished ships.

A shape file says where every surface runs and what it is painted with. Here each surface
becomes a plain face. fleet/small.py draws the same surfaces with plates, frames and wear,
so a corrected outline carries its detail with it.
"""

import numpy as np

from kit import V, newell, offset_poly, unit
from plating import Face, panel


def half(y, *profile):
    """Closed section across the ship from its starboard half, listed from top to bottom."""
    right = [V(x, y, z) for x, z in profile]
    return right + [V(-x, y, z) for x, z in reversed(profile) if x > 1e-6]


def octagon(c, rx, rz=None, cut=0.42):
    """Eight sided section across the ship. cut is how much of each corner is taken off."""
    rz = rx if rz is None else rz
    a, b = rx * (1 - cut), rz * (1 - cut)
    return [V(c) + V(x, 0, z) for x, z in ((a, rz), (rx, b), (rx, -b), (a, -rz), (-a, -rz), (-rx, -b), (-rx, b), (-a, rz))]


class Form:
    finished = False

    def __init__(self, ship):
        self.s = ship

    def surface(self, corners, paint="base"):
        panel(self.s, V(corners), 0.5 if paint in ("glass", "field", "dark") else 1.0)

    def facing(self, corners, away, paint="base"):
        """A surface whose outside looks away from a point."""
        q = V(corners)
        q = q[[i for i in range(len(q)) if np.linalg.norm(q[i] - q[i - 1]) > 1e-6]]
        if len(q) < 3:
            return
        self.surface(q if newell(q).dot(q.mean(0) - V(away)) > 0 else q[::-1], paint)

    def shell(self, rings, paint=lambda side, bay: "base", ends=("dark", "base")):
        """Volume through matching sections, stern first. ends paints the stern and the bow."""
        rings = [V(r) for r in rings]
        for bay, (a, b) in enumerate(zip(rings, rings[1:])):
            middle = (a.mean(0) + b.mean(0)) / 2
            for i in range(len(a)):
                look = paint(i, bay)
                if look:
                    self.facing([a[i - 1], b[i - 1], b[i], a[i]], middle, look)
        inside = (rings[0].mean(0) + rings[-1].mean(0)) / 2
        for ring, look in zip((rings[0], rings[-1]), ends):
            if look:
                self.facing(ring, inside, look)

    def board(self, outline, t, paint="base", rim="base", back=None, up=None, inset=0.0):
        """Flat plate of even thickness on an outline of points in one plane."""
        p = V(outline)
        n = newell(p)
        if up is not None and n.dot(V(up)) < 0:
            p, n = p[::-1], -n
        if inset:
            f = Face(self.s, p)
            top = f.lift(offset_poly(f.flat(p), inset)) + n * t
        else:
            top = p + n * t
        low = p - n * t
        self.surface(top, paint)
        self.surface(low[::-1], back or paint)
        for i in range(len(p)):
            self.surface([low[i - 1], low[i], top[i], top[i - 1]], rim)

    def framed(self, outline, t, border, spars=(), field="field", frame="base", edge=None):
        """Wing panel: a thin dark field held in a thick frame, the same on both faces.

        border is the width of the frame, one number or one per edge starting at the first
        point. spars are bars across the field, as (from, to, width) in points of its plane.
        """
        p = V(outline)
        f = Face(self.s, p)
        flat = f.flat(p)
        inner = offset_poly(flat, border)
        core = 0.42 * t
        for sign in (1, -1):
            out, rim, low = f.lift(flat, sign * t), f.lift(inner, sign * t), f.lift(inner, sign * core)
            self.surface(low[::sign], field)
            for i in range(len(p)):
                j = (i + 1) % len(p)
                self.surface([out[i], out[j], rim[j], rim[i]][::sign], frame)
                self.surface([rim[i], rim[j], low[j], low[i]][::sign], "shadow")
        a, b = f.lift(flat, t), f.lift(flat, -t)
        for i in range(len(p)):
            j = (i + 1) % len(p)
            self.surface([b[i], b[j], a[j], a[i]], edge or frame)
        for start, end, width in spars:
            self.bar(start, end, width, 1.7 * t, up=f.n, paint=frame)
        return f, inner, core

    def bar(self, a, b, w, h, w1=None, h1=None, up=(0, 0, 1), paint="base", ends=("base", "base")):
        """Straight beam with a w by h section that may taper."""
        a, b = V(a), V(b)
        d = unit(b - a)
        x = unit(np.cross(d, V(up)))
        z = np.cross(x, d)
        w1, h1 = w if w1 is None else w1, h if h1 is None else h1
        self.shell([[c + x * i * ww / 2 + z * k * hh / 2 for i, k in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                    for c, ww, hh in ((a, w, h), (b, w1, h1))], lambda i, j: paint, ends)

    def canopy(self, arches, solid=(), post=0.004):
        """Glazing between arches, each a list of points from sill to sill. solid lists the
        panes (bay, side) that are metal."""
        arches = [V(a) for a in arches]
        for j, (a, b) in enumerate(zip(arches, arches[1:])):
            middle = (a.mean(0) + b.mean(0)) / 2 - V(0, 0, 0.05)
            for i in range(len(a) - 1):
                self.facing([a[i], b[i], b[i + 1], a[i + 1]], middle, "base" if (j, i) in solid else "glass")
        self.posts(arches, post)

    def posts(self, arches, r):
        """Glazing bars. The study shows them as they are."""
        for a in arches:
            self.s.pipe(a, r, n=5)
        for i in range(len(arches[0])):
            self.s.pipe([a[i] for a in arches], r, n=5)

    def drive(self, pos, radius, **look):
        self.s.engine(pos, radius, n=16, plume=0, **look)
