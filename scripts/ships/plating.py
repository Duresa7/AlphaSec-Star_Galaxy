"""Authored armour: large plates cut where the designer says, with real depth.

A ship lists its own cut lines, so plate size and direction belong to that ship.
Everything is derived from outlines and planes, so detail follows a changed hull.
"""

import math

import bmesh
import numpy as np

from kit import COAT, MECH, PLATE, SECOND, V, newell, offset_poly, poly_area, simple, unit

TP = 0.16  # world size of one repeat of the paint texture
DEEP = -0.0024  # floor of the gaps between plates


def inside(poly, p):
    r = False
    for k in range(len(poly)):
        a, b = poly[k - 1], poly[k]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            r = not r
    return r


def clean(q):
    q = q[np.linalg.norm(q - np.roll(q, 1, 0), axis=1) > 2e-6]
    keep = []
    for i in range(len(q)):
        a, b = unit(q[i] - q[i - 1]), unit(q[(i + 1) % len(q)] - q[i])
        if abs(a[0] * b[1] - a[1] * b[0]) > 1e-3:
            keep.append(i)
    return q[keep]


def split(poly, p, d):
    """Cut a polygon, concave or not, along a line."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((q[0], q[1], 0)) for q in poly])
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6, plane_co=(p[0], p[1], 0), plane_no=(-d[1], d[0], 0))
    out = []
    for f in bm.faces:
        q = clean(np.array([w.co[:2] for w in f.verts]))
        if len(q) >= 3:
            out.append(q if poly_area(q) > 0 else q[::-1])
    bm.free()
    return out


def shrink(c, d):
    """Inset that falls back to scaling when the shape is too narrow."""
    o = offset_poly(c, d)
    a = poly_area(c)
    if poly_area(o) < 0.25 * a or not simple(o) or (np.einsum("ij,ij->i", np.roll(o, -1, 0) - o, np.roll(c, -1, 0) - c) <= 0).any():
        m = c.mean(0)
        k = min(0.45, d / max(math.sqrt(a) * 0.5, 1e-6))
        return c + (m - c) * k
    return o


class Face:
    """A flat side of the hull with its own 2D drawing board."""

    steps = None  # how finely a curved side is followed, across and along

    def __init__(self, s, poly, along=(0, 1, 0)):
        self.s = s
        p = np.asarray(poly, float)
        self.n = newell(p)
        self.o = p[0]
        v = V(along) - self.n * self.n.dot(V(along))
        if np.linalg.norm(v) <= 0.1:  # `along` points out of the face, so take another direction
            v = V(1, 0, 0) - self.n * self.n[0] if abs(self.n[0]) < 0.99 else V(0, 0, 1) - self.n * self.n[2]
        self.v = unit(v)
        self.u = np.cross(self.v, self.n)
        self.poly = clean(self.flat(p))
        self.pieces = [self.poly]

    def flat(self, p):
        q = np.asarray(p, float).reshape(-1, 3) - self.o
        return np.stack([q @ self.u, q @ self.v], 1)

    def lift(self, q, z=0.0):
        q = np.asarray(q, float).reshape(-1, 2)
        return self.o + q[:, :1] * self.u + q[:, 1:] * self.v + self.n * z

    def normals(self, q):
        """Smooth shading for curved sides. Flat ones need none."""
        return None

    def fit(self, c):
        """Add points along a plate's outline wherever the side bends."""
        if self.steps is None:
            return c
        out = []
        for i in range(len(c)):
            a, b = c[i], c[(i + 1) % len(c)]
            L = np.linalg.norm(b - a)
            out.append(a)
            hits = []
            for ax in (0, 1):
                d = b[ax] - a[ax]
                if abs(d) > 1e-9 and self.steps[ax]:
                    k = np.arange(math.floor(min(a[ax], b[ax]) / self.steps[ax]) + 1, math.ceil(max(a[ax], b[ax]) / self.steps[ax]))
                    hits += list((k * self.steps[ax] - a[ax]) / d)
            last = 0.0
            for t in sorted(hits):
                if t * L > 0.006 and (1 - t) * L > 0.006 and (t - last) * L > 0.004:
                    out.append(a + (b - a) * t)
                    last = t
        return np.array(out)

    def pieces_of(self, c, step=None):
        """Split a plate so that it follows the bend, and has points to carry shadow."""
        parts = [c]
        for ax in (0, 1):
            size = self.steps[ax] if self.steps is not None else step
            if not size:
                continue
            d = V(0, 1) if ax == 0 else V(1, 0)
            for k in np.arange(math.floor(c[:, ax].min() / size) + 1, math.ceil(c[:, ax].max() / size)):
                p = V(k * size, 0) if ax == 0 else V(0, k * size)
                parts = [w for q in parts for w in split(q, p, d)]
        return parts

    def drop(self, x, y):
        """Point of this face above or below a place on the ship's plan."""
        return V(x, y, self.o[2] - ((x - self.o[0]) * self.n[0] + (y - self.o[1]) * self.n[1]) / self.n[2])

    def direction(self, g):
        return unit(self.flat(self.drop(*(V(g) * 0.1)))[0] - self.flat(self.drop(0, 0))[0])

    def cut(self, *lines):
        """Cut along lines given as pairs of plan (x, y) or 3D points."""
        for a, b in lines:
            a, b = (self.flat(self.drop(*p) if len(p) == 2 else p)[0] for p in (a, b))
            marks = [a + (b - a) * f for f in np.linspace(0.03, 0.97, 13)]
            out = []
            for c in self.pieces:
                out += split(c, a, unit(b - a)) if any(inside(c, m) for m in marks) else [c]
            self.pieces = out
        return self

    def divide(self, size, skew=(0,), least=0.018, grain=()):
        """Cut whatever is still longer than `size`.

        grain lists the plan directions seams may take, so they line up over the
        whole deck. Without it a cut runs square, or at a slant, to the long edge.
        """
        lines = [self.direction(g) for g in grain]
        size = size * self.s.plate_scale
        rng, todo, out = self.s.rng, self.pieces, []
        while todo:
            c = todo.pop()
            e = np.roll(c, -1, 0) - c
            d = unit(e[np.argmax(np.linalg.norm(e, axis=1))])
            w = V(-d[1], d[0])
            a, b = c @ d, c @ w
            if np.ptp(b) > np.ptp(a):
                d, w, a = w, -d, b
            if np.ptp(a) <= size * rng.uniform(0.8, 1.15) or np.ptp(a) < 2 * least:
                out.append(c)
                continue
            t = math.radians(float(rng.choice(skew)))
            cut = w * math.cos(t) + d * math.sin(t)
            if lines:
                cut = max(lines, key=lambda g: abs(g.dot(w)) + rng.uniform(0, 0.12))
            m = c.mean(0)
            parts = split(c, m + d * (a.min() + np.ptp(a) * rng.uniform(0.36, 0.64) - m @ d), cut)
            if len(parts) < 2 or min(poly_area(q) for q in parts) < 4e-5:
                out.append(c)
            else:
                todo += parts
        self.pieces = out
        return self

    def without(self, hidden):
        """Leave out plates that lie wholly under another structure (plan outline)."""
        self.pieces = [c for c in self.pieces if not all(inside(hidden, p[:2]) for p in self.lift(c + (c.mean(0) - c) * 0.02))]
        return self

    def base(self):
        """Dark floor under the plates, closed at the rim."""
        s = self.s
        for c in self.pieces:
            for q in self.pieces_of(c) if self.steps is not None else [c]:
                s.add(self.lift(q, DEEP), s.patch_uv("METAL", 0.01, 0.01, np.zeros((len(q), 2))), tint=0.16)
        rim = self.fit(self.poly)
        for i in range(len(rim)):
            a, b = rim[i], rim[(i + 1) % len(rim)]
            q = np.concatenate([self.lift([b, a]), self.lift([a, b], DEEP)])
            s.add(q, s.patch_uv("METAL", 0.01, 0.01, np.zeros((4, 2))), tint=0.3)


class Patch(Face):
    """A four cornered side that may be slightly twisted, such as one wall of a loft."""

    def __init__(self, s, quad, along=(0, 1, 0)):
        super().__init__(s, quad, along)
        p = np.asarray(quad, float)
        self.o = p.mean(0)
        self.corners = self.flat(p)
        self.poly = clean(self.corners)
        self.pieces = [self.poly]
        self.high = (p - self.o) @ self.n
        self.bent = len(p) == 4 and np.ptp(self.high) > 1e-4
        if self.bent and np.ptp(self.high) > 0.0016:
            self.steps = (0.026, 0.026) if not s.light else (0.06, 0.06)

    def lift(self, q, z=0.0):
        out = super().lift(q, z)
        if not self.bent:
            return out
        q = np.asarray(q, float).reshape(-1, 2)
        a, b, c, d = self.corners
        w = np.full((len(q), 2), 0.5)
        for _ in range(8):  # where the point lies between the four corners
            x, y = w[:, :1], w[:, 1:]
            e = a * (1 - x) * (1 - y) + b * x * (1 - y) + c * x * y + d * (1 - x) * y - q
            dx, dy = (b - a) * (1 - y) + (c - d) * y, (d - a) * (1 - x) + (c - b) * x
            det = dx[:, 0] * dy[:, 1] - dx[:, 1] * dy[:, 0]
            det = np.where(np.abs(det) < 1e-12, 1e-12, det)
            w = w - np.stack([(e[:, 0] * dy[:, 1] - e[:, 1] * dy[:, 0]) / det, (dx[:, 0] * e[:, 1] - dx[:, 1] * e[:, 0]) / det], 1)
            w = np.clip(w, -0.2, 1.2)
        x, y = w[:, 0], w[:, 1]
        h = self.high
        return out + self.n * (h[0] * (1 - x) * (1 - y) + h[1] * x * (1 - y) + h[2] * x * y + h[3] * (1 - x) * y)[:, None]


class Skin(Face):
    """A curved side. at(a, b) gives a point for a and b in 0..1.

    Its drawing board is a flat sheet in true size: a runs across it, b along it. Cuts and
    grain are given on that sheet, as fractions of its width and length.
    """

    def __init__(self, s, at, steps, inside, area=((0, 0), (1, 0), (1, 1), (0, 1)), res=(40, 40)):
        self.s = s
        g = np.array([[at(a, b) for a in np.linspace(0, 1, res[0] + 1)] for b in np.linspace(0, 1, res[1] + 1)], float)
        m = g[res[1] // 2, res[0] // 2]
        side = np.cross(g[res[1] // 2, res[0] // 2 + 1] - m, g[res[1] // 2 + 1, res[0] // 2] - m)
        self.turned = side.dot(m - V(inside)) < 0
        if self.turned:
            g = g[:, ::-1]
        self.size = V(np.linalg.norm(np.diff(g, axis=1), axis=2).sum(1).max(), np.linalg.norm(np.diff(g, axis=0), axis=2).sum(0).max())
        n = np.cross(np.gradient(g, axis=1), np.gradient(g, axis=0))
        self.grid, self.grid_n = g, n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-12)
        self.n = V(0, 0, 0)
        k = 1.0 if not s.light else s.bend_scale
        # whole steps only, so the bends of neighbouring plates line up
        self.steps = tuple(L / max(1, round(L / (t * k))) if t else 0 for L, t in zip(self.size, steps))
        self.poly = clean(self.sheet(area))
        if poly_area(self.poly) < 0:
            self.poly = self.poly[::-1]
        self.pieces = [self.poly]

    def sheet(self, p):
        q = np.asarray(p, float).reshape(-1, 2)
        return (np.stack([1 - q[:, 0], q[:, 1]], 1) if self.turned else q) * self.size

    def place(self, q):
        """Undo sheet(): where a point of the drawing board lies, in 0..1."""
        a, b = V(q) / self.size
        return (1 - a if self.turned else a), b

    def _look(self, table, q):
        r = np.clip(np.asarray(q, float).reshape(-1, 2) / self.size, 0, 1) * V(table.shape[1] - 1, table.shape[0] - 1)
        i = np.minimum(r.astype(int), V(table.shape[1] - 2, table.shape[0] - 2).astype(int))
        f = r - i
        x, y = f[:, :1], f[:, 1:]
        a, b = i[:, 0], i[:, 1]
        return (table[b, a] * (1 - x) + table[b, a + 1] * x) * (1 - y) + (table[b + 1, a] * (1 - x) + table[b + 1, a + 1] * x) * y

    def normals(self, q):
        n = self._look(self.grid_n, q)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

    def lift(self, q, z=0.0):
        return self._look(self.grid, q) + self.normals(q) * z

    def cut(self, *lines):
        for a, b in lines:
            a, b = self.sheet([a, b])
            marks = [a + (b - a) * f for f in np.linspace(0.03, 0.97, 13)]
            self.pieces = [w for c in self.pieces for w in (split(c, a, unit(b - a)) if any(inside(c, m) for m in marks) else [c])]
        return self

    def direction(self, g):
        return unit(V(g) * V(-1 if self.turned else 1, 1))


def coat_uv(s, q, off, turn=1.0):
    """Coordinates and material for a painted plate, in whichever coat is in use."""
    if isinstance(s.coat, str):
        q = np.asarray(q, float)
        lo, ext = q.min(0), np.maximum(np.ptp(q, axis=0), 1e-6)
        return dict(uvs=s.patch_uv(s.coat, *ext, (q - lo) / ext), mat=0)
    return dict(uvs=paint_uv(q, off, turn), mat=s.coat)


def rim_tile(s):
    return "LIP" if s.coat == PLATE else "LIPA" if s.coat == COAT else s.coat


def paint_uv(q, off, turn=1.0):
    """Coordinates in the repeating paint texture, stored as a quarter of the repeat."""
    st = np.asarray(q) / TP * turn + off
    st = st - np.floor(st.min(0))
    return np.clip(st / 4, 0, 1)


def panel(s, q, tint=1.0, along=None, nrm=None):
    """One painted quad or polygon in ship space at true texture scale."""
    q = np.asarray(q, float)
    n = newell(q)
    v = unit(q[1] - q[0]) if along is None else unit(V(along) - n * n.dot(V(along)))
    u = np.cross(v, n)
    s.add(q, **coat_uv(s, np.stack([q @ u, q @ v], 1), s.rng.random(2)), tint=tint, nrm=nrm)


def slab(s, f, c, z=0.0, low=DEEP, tint=1.0, gap=0.00045, bevel=0.0009, soft=True):
    """A separate plate: bevelled worn edge, grimy rim, clean middle."""
    c = f.fit(c)
    o = shrink(c, gap * s.seam)
    i = shrink(o, bevel * s.seam)
    size = math.sqrt(poly_area(c))
    turn = float(s.rng.choice([-1.0, 1.0]))
    off = s.rng.random(2)
    a, t = f.lift(o, low), f.lift(i, z)
    k = len(c)
    for j in range(k):
        m = (j + 1) % k
        w = float(np.linalg.norm(o[m] - o[j]))
        s.add([a[j], a[m], t[m], t[j]], s.patch_uv(rim_tile(s), w, 0.0022, ((0, 1), (1, 1), (1, 0), (0, 0))), tint=tint)
    core = i
    if soft and size > 0.016 and not s.light:
        core = shrink(i, 0.0035 * s.seam)
        r = f.lift(core, z)
        for j in range(k):
            m = (j + 1) % k
            q = np.array([i[j], i[m], core[m], core[j]])
            s.add([t[j], t[m], r[m], r[j]], **coat_uv(s, q, off, turn), nrm=f.normals(q), tint=np.array([0.80, 0.80, 1.0, 1.0]) * tint, ao=2)
    step = 0.045 if not s.light else 0.2
    if f.steps is not None:
        parts = f.pieces_of(core)
    else:
        parts = [core]
        if size > step:  # enough points to carry soft shadows from towers and ridges
            for ax in (0, 1):
                d = V(0, 1) if ax == 0 else V(1, 0)
                lo, hi = core[:, ax].min(), core[:, ax].max()
                for g in np.arange(lo + step, hi - step * 0.4, step):
                    p = V(g, 0) if ax == 0 else V(0, g)
                    parts = [w for q in parts for w in split(q, p, d)]
    for q in parts:
        s.add(f.lift(q, z), **coat_uv(s, q, off, turn), nrm=f.normals(q), tint=tint, ao=2)
    return i


def rails(s, f, c, edges=None, d=0.0035, w=0.0022, h=0.0016, z=0.0, tint=1.06):
    """Raised strips that run parallel to a plate's edges."""
    if s.light and edges is None:  # one low step reads the same from far away
        slab(s, f, shrink(c, d), z + h * 0.7, low=z - 0.0002, tint=tint, gap=0)
        return
    c = f.fit(c)
    o, i = shrink(c, d), shrink(c, d + w)
    for j in range(len(c)) if edges is None else edges:
        m = (j + 1) % len(c)
        q = np.array([o[j], o[m], i[m], i[j]])
        if np.linalg.norm(o[m] - o[j]) < 0.004:
            continue
        ledge(s, f, q, z, h, tint)


def ledge(s, f, q, z, h, tint=1.0, bevel=0.22):
    """Low raised quad: a strip, a brick or a cover."""
    mid = q.mean(0)
    r = q + (mid - q) * min(bevel, 0.0006 / max(np.linalg.norm(q[1] - q[2]) / 2, 1e-6))
    a, t = f.lift(q, z - 0.0002), f.lift(r, z + h)
    s.add(t, **coat_uv(s, r, s.rng.random(2)), tint=tint)
    for j in range(4):
        m = (j + 1) % 4
        s.add([a[j], a[m], t[m], t[j]], s.patch_uv(rim_tile(s), 0.01, 0.0015, ((0, 1), (1, 1), (1, 0), (0, 0))), tint=tint * 0.9)


def bricks(s, f, c, count, z=0.0, size=(0.0022, 0.009), high=(0.0006, 0.0016), tint=1.0):
    """Scatter of small low covers lying along the ship."""
    if s.light:
        return
    lo, hi = c.min(0), c.max(0)
    placed = 0
    for _ in range(count * 6):
        if placed >= count:
            return
        p = lo + (hi - lo) * s.rng.random(2)
        l, w = s.rng.uniform(*size), s.rng.uniform(0.0011, 0.0024)
        if s.rng.random() < 0.28:
            l, w = w, l * 0.7
        q = p + np.array([(-w, -l), (w, -l), (w, l), (-w, l)]) / 2
        if all(inside(c, x) for x in p + (q - p) * 1.5):
            ledge(s, f, q, z, s.rng.uniform(*high), tint * s.rng.uniform(0.84, 1.1))
            placed += 1


def well(s, f, c, rim=0.006, deep=0.006, tint=1.0, z=0.0, fill=1.0):
    """A plate with a sunken middle full of machinery."""
    o = shrink(c, 0.0006)
    i = shrink(c, rim)
    a, t, r, b = f.lift(o, DEEP), f.lift(o, z), f.lift(i, z), f.lift(i, z - deep)
    off = s.rng.random(2)
    k = len(c)
    for j in range(k):
        m = (j + 1) % k
        s.add([a[j], a[m], t[m], t[j]], s.patch_uv(rim_tile(s), 0.02, 0.002, ((0, 1), (1, 1), (1, 0), (0, 0))), tint=tint)
        s.add([t[j], t[m], r[m], r[j]], **coat_uv(s, np.array([o[j], o[m], i[m], i[j]]), off), tint=tint * 1.03)
        s.add([r[j], r[m], b[m], b[j]], s.patch_uv("S0", 0.02, deep, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.7)
    s.add(b, s.patch_uv("G0", *np.maximum(np.ptp(i, axis=0), 1e-4), (i - i.min(0)) / np.maximum(np.ptp(i, axis=0), 1e-6)), tint=0.8)
    if not s.light:
        s.greeble(b, int(poly_area(i) / 1.1e-5 * fill), size=(0.002, 0.007), height=(0.001, deep * 0.9), tiles=MECH + SECOND, margin=0)


def dress(s, f, c, z=0.0, tint=1.0, busy=1.0):
    """Finish one plate with what its size allows. Large plates stay mostly calm."""
    rng = s.rng
    w = math.sqrt(poly_area(c))
    tint = tint * (1 + rng.normal(0, 0.035)) * float(rng.choice([1, 1, 1, 1, 0.88, 1.07]))
    k = rng.random()
    e = np.roll(c, -1, 0) - c
    d = unit(e[np.argmax(np.linalg.norm(e, axis=1))])
    a, b = np.ptp(c @ d), np.ptp(c @ V(-d[1], d[0]))
    if a > 5 * b:  # border strips stand proud, like a frame round the field
        slab(s, f, c, z + 0.0014, tint=tint * 1.05)
        if b > 0.007 and not s.light:
            rails(s, f, c, edges=[int(i) for i in np.argsort(-np.linalg.norm(e, axis=1))[:2]], d=b * 0.16, w=0.0011, h=0.0009, z=z + 0.0014)
        return
    armed = any(inside(c, f.flat(f.drop(*g))[0]) for g in getattr(s, "guns", ())) if abs(f.n[2]) > 0.3 else False
    if 0.016 < w < 0.045 and k < 0.09 * busy and f.steps is None and not (armed or s.light) and len(c) == 4 and b > a * 0.3 and poly_area(c) > 0.8 * a * b:
        well(s, f, c, rim=min(0.007, w * 0.22), deep=0.0045, tint=tint, z=z)
        return
    top = z + float(rng.choice([0, 0, 0.0005, 0.0009, -0.0005]))
    slab(s, f, c, top, tint=tint)
    if armed or (s.light and w < 0.045):
        return
    if w > 0.03 and k < 0.42 * s.trim:
        rails(s, f, c, d=0.0045, z=top)
        inner = shrink(c, 0.0105)
        if rng.random() < 0.55:
            slab(s, f, inner, top + 0.0011, low=top - 0.0002, tint=tint * 1.02, gap=0)
            top, c = top + 0.0011, inner
        else:
            c = inner
    elif w > 0.022 and k < 0.62 and s.patches:
        inner = shrink(c, w * rng.uniform(0.14, 0.24))
        slab(s, f, inner, top + 0.0010, low=top - 0.0002, tint=tint * rng.uniform(0.94, 1.05), gap=0)
        top, c = top + 0.0010, inner
    elif w > 0.03 and k < 0.8 and s.patches:
        e = int(rng.integers(len(c)))
        rails(s, f, c, edges=(e,), d=0.004, z=top)
        rails(s, f, c, edges=(e,), d=0.0078, w=0.0012, z=top)
    bricks(s, f, c, int(poly_area(c) / 2.3e-4 * busy * rng.uniform(0.3, 1.2)), z=top, tint=tint)


def face(s, poly, cuts=(), size=0.1, skew=(0,), along=(0, 1, 0), hidden=None, tint=1.0, busy=1.0, z=0.0, grain=()):
    """Plate a whole flat side: hand cuts first, then divide what is left."""
    f = Face(s, poly, along)
    f.cut(*cuts)
    if hidden is not None:
        f.without(hidden)
    f.divide(size, skew, grain=grain)
    f.base()
    for c in f.pieces:
        dress(s, f, c, z, tint, busy)
    return f


def plated(s, f, cuts=(), size=0.1, skew=(0,), tint=1.0, busy=1.0, z=0.0, grain=(), hole=None, coat=None):
    """Plate a prepared side: a Patch, a Skin, or a Face with an opening left in it.

    coat(a, b) picks the paint of a plate from its place on a Skin, both in 0..1.
    """
    f.cut(*cuts)
    if hole is not None:
        f.pieces = [c for c in f.pieces if not hole(f.lift(c.mean(0))[0])]
    f.divide(size, skew, grain=grain)
    f.base()
    for c in f.pieces:
        with s.painted(coat(*f.place(c.mean(0))) if coat else s.coat):
            dress(s, f, c, z, tint, busy)
    return f


def loft(s, rings, size=0.08, closed=False, look=None, along=None, **k):
    """Plate the flat walls between matching rings, giving hard edges where walls meet.

    look(i, j) may return settings for wall i in band j, or None to leave it out. It can
    set coat, tint, size, cuts, busy and z.
    """
    R = [np.asarray(r, float) for r in rings]
    n = len(R[0]) - (0 if closed else 1)
    for j, (r0, r1) in enumerate(zip(R, R[1:])):
        mid = (r0.mean(0) + r1.mean(0)) / 2
        for i in range(n):
            m = (i + 1) % len(r0)
            opts = {} if look is None else look(i, j)
            if opts is None:
                continue
            opts = {"size": size, **k, **opts}
            coat = opts.pop("coat", s.coat)
            q = np.array([r0[i], r1[i], r1[m], r0[m]])
            keep = [e for e in range(4) if np.linalg.norm(q[e] - q[e - 1]) > 1e-6]
            if len(keep) < 3:
                continue
            q = q[keep]
            if newell(q).dot(q.mean(0) - mid) < 0:
                q = q[::-1]
            with s.painted(coat):
                plated(s, Patch(s, q, along or tuple(r0[i] - r1[i])), **opts)


def wheel(s, c, axis, r0, r1, n, z=0.0, first=0.0, arc=2 * math.pi, step=3, tint=1.0, light_n=None):
    """Ring of separate wedge plates on a flat disc."""
    axis = unit(axis)
    a = unit(np.cross(axis, (0, 0, 1)))
    b = np.cross(axis, a)
    at = lambda t, r: V(c) + (a * math.cos(t) + b * math.sin(t)) * r
    n = (light_n or max(3, n // 2)) if s.light else n
    step = 2 if s.light else step
    f = Face(s, [at(t, r1) for t in np.linspace(0, 2 * math.pi, 25)[:-1]], along=a)
    for k in range(n):
        ts = np.linspace(first + arc * k / n, first + arc * (k + 1) / n, step + 1)
        q = f.flat([at(t, r1) for t in ts] + [at(t, r0) for t in ts[::-1]])
        slab(s, f, q, z, low=z - 0.004, tint=tint * (1 + s.rng.normal(0, 0.04)))


def drum(s, a, b, r, n=36, tint=1.0):
    """Short cylinder, plated in curved lengths."""
    a, b = V(a), V(b)
    d = unit(b - a)
    x = unit(np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (0, 1, 0)))
    y = np.cross(d, x)
    k = 3 if not s.light else 2
    for i in range(k):
        t0, t1 = 2 * math.pi * i / k, 2 * math.pi * (i + 1) / k
        f = Skin(s, lambda u, v: a + (b - a) * v + (x * math.cos(t0 + (t1 - t0) * u) + y * math.sin(t0 + (t1 - t0) * u)) * r, (2 * math.pi * r / n, 0), (a + b) / 2, res=(36, 4))
        plated(s, f, size=0.07, busy=0.3, tint=tint)


def revolve(s, c, axis, prof, n=32, size=0.08, parts=3, up=(0, 0, 1), span=(0.0, 1.0), bend=2, **k):
    """Smooth turned shape in curved plates. prof lists (distance along the axis, radius).

    span is the part of the turn to build, from 0 to 1, starting at `up`.
    """
    c, d = V(c), unit(axis)
    x = V(up) - d * d.dot(V(up))
    x = unit(x if np.linalg.norm(x) > 0.05 else V(0, 1, 0) - d * d[1])
    y = np.cross(d, x)
    P = np.array(prof, float)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    mid = c + d * P[:, 0].mean()
    wide = P[:, 1].max()
    for i in range(parts):
        t0, t1 = (2 * math.pi * (span[0] + (span[1] - span[0]) * (i + j) / parts) for j in (0, 1))

        def at(a, b):
            h, r = (np.interp(b * L[-1], L, P[:, j]) for j in (0, 1))
            t = t0 + (t1 - t0) * a
            return c + d * h + (x * math.cos(t) + y * math.sin(t)) * r

        f = Skin(s, at, (2 * math.pi * wide / n, L[-1] / (bend * (len(P) - 1)) if len(P) > 2 else 0), mid, res=(24, 24 if len(P) > 2 else 4))
        plated(s, f, size=size, **k)


# -- edges: two armour decks over a deep machinery trench ----------------------


def plane(p):
    if isinstance(p, (int, float)):
        return lambda x, y: p
    return p if callable(p) else (lambda x, y, p=p: p[0] + p[1] * x + p[2] * y)


def lifted(q, h, dz=0.0):
    return np.array([(x, y, h(x, y) + dz) for x, y in q])


def lip(s, a, b, inward, down, thick, tint=1.0):
    """Edge of one deck between plan points a and b, as worn separate lengths."""
    L = np.linalg.norm(b - a)
    k = max(1, int(round(L / 0.055)))
    for i in range(k):
        p, q = a + (b - a) * i / k, a + (b - a) * (i + 1) / k
        t = tint * (1 + s.rng.normal(0, 0.05))
        g = unit(b - a) * (0.0005 if 0 < i else 0), unit(b - a) * (0.0005 if i < k - 1 else 0)
        p, q = p + g[0], q - g[1]
        c = 0.0014
        rows = [(c, 0.0), (0, c)]
        if s.light:
            rows += [(0, thick)]
        else:
            rows += [(0, thick * 0.44), (0.0016, thick * 0.50), (0.0016, thick * 0.64), (0, thick * 0.70), (0, thick)]
        for (x0, y0), (x1, y1) in zip(rows, rows[1:]):
            f = np.array([p + inward * x0 + down * y0, q + inward * x0 + down * y0, q + inward * x1 + down * y1, p + inward * x1 + down * y1])
            want = down * (x1 - x0) - inward * (y1 - y0)
            groove = x0 + x1 > 0 and y0 > 0.002
            panel(s, f if newell(f).dot(want) > 0 else f[::-1], tint=t * (0.5 if groove else 1.0), along=b - a)


def edge(s, outline, top, bot, lips=0.0075, inset=0.013, open_edges=(), windows=0.75, busy=1.0, buttress=0.05, bare=()):
    """Sandwich rim for a hull block. Returns the top and bottom faces to be plated."""
    P = np.asarray(outline, float)
    assert poly_area(P) > 0, "outline must run counter clockwise"
    n = len(P)
    top, bot = plane(top), plane(bot)
    shut = tuple(open_edges) + tuple(i for i in range(n) if abs(P[i][0]) < 1e-6 and abs(P[(i + 1) % n][0]) < 1e-6)
    inner, core = offset_poly(P, 0.0014, shut), offset_poly(P, inset, shut)
    T, B = lifted(P, top), lifted(P, bot)
    z = V(0, 0, 1)
    for i in range(n):
        j = (i + 1) % n
        if i in shut:
            continue
        d = unit(np.append(P[j] - P[i], 0))
        inward = V(-d[1], d[0], 0)
        lip(s, T[i], T[j], inward, -z, lips)
        lip(s, B[i], B[j], inward, z, lips)
        a0, a1 = np.append(core[i], T[i][2] - lips), np.append(core[j], T[j][2] - lips)
        b0, b1 = np.append(core[i], B[i][2] + lips), np.append(core[j], B[j][2] + lips)
        # undersides of the overhangs
        dark = dict(tint=0.34)
        s.add([T[j] - z * lips, T[i] - z * lips, a0, a1], s.patch_uv("S0", 0.03, inset, ((0, 0), (1, 0), (1, 1), (0, 1))), **dark)
        s.add([B[i] + z * lips, B[j] + z * lips, b1, b0], s.patch_uv("S0", 0.03, inset, ((0, 0), (1, 0), (1, 1), (0, 1))), **dark)
        L = np.linalg.norm(a1 - a0)
        if i in bare:  # the ship fills this side itself
            continue
        if L < 0.004:
            s.strip(a0, a1, b1, b0, "TRENCH")
            continue
        trench(s, a0, a1, b1, b0, -inward, inset, windows, busy, buttress)
    return lifted(inner, top), lifted(inner, bot)[::-1]


def trench(s, a0, a1, b1, b0, out, inset, windows=0.75, busy=1.0, buttress=0.05):
    """The recessed wall: ledges, window decks, conduit, machinery and buttresses."""
    H = (np.linalg.norm(b0 - a0) + np.linalg.norm(b1 - a1)) / 2
    L = np.linalg.norm(a1 - a0)
    d = unit(a1 - a0)
    decks = 1 if H < 0.012 else 2 if H < 0.030 else 3 if H < 0.052 else 4

    def at(u, v):
        return (a0 * (1 - u) + a1 * u) * (1 - v) + (b0 * (1 - u) + b1 * u) * v

    for k in range(decks):
        v0, v1 = k / decks, (k + 1) / decks
        r = s.rng.random()
        kind = "WIN" if r < windows and H / decks > 0.0045 else ("PIPES" if r < windows + 0.12 else "TRENCH")
        cut = max(1, int(L / 0.12))
        for c in range(cut):
            u0, u1 = c / cut, (c + 1) / cut
            kk = kind if s.rng.random() < 0.8 else "TRENCH"
            q = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]
            s.strip(*q, kk)
            if not s.light:
                h = H / decks
                strip = [at(u0, v1), at(u1, v1), at(u1, v0 + (v1 - v0) * 0.66), at(u0, v0 + (v1 - v0) * 0.66)] if kk == "WIN" else q[::-1]
                high = inset * (0.42 if kk == "WIN" else 0.62)
                s.greeble(strip, int(L / cut * 150 * busy), size=(h * 0.16, max(h * 0.7, 0.004)), height=(0.0012, max(high, 0.0012)), tiles=MECH + SECOND, margin=0, stack=0.25)
        if k:  # ledge between two decks
            e, t = inset * 0.50, min(0.0016, H * 0.06)
            c0, c1 = at(0, v0), at(1, v0)
            z = V(0, 0, 1)
            w0, w1 = c0 + out * e, c1 + out * e
            for f, tint in (([c0 + z * t, w0 + z * t, w1 + z * t, c1 + z * t], 0.85), ([w0 + z * t, w0 - z * t, w1 - z * t, w1 + z * t], 1.0), ([w0 - z * t, c0 - z * t, c1 - z * t, w1 - z * t], 0.4)):
                panel(s, f, tint=tint, along=d)
    if s.light:
        buttress *= 3
    m = int(L / buttress)
    for k in range(m):
        u = (k + 0.5 + s.rng.uniform(-0.2, 0.2)) / m
        w = s.rng.uniform(0.0028, 0.0060)
        p, q = at(u, 0), at(u, 1)
        e = inset * s.rng.uniform(0.62, 0.88)
        ring = lambda c, g: [c - d * w / 2, c + d * w / 2, c + d * w * 0.38 + out * g, c - d * w * 0.38 + out * g]
        A, B = np.array(ring(p, e)), np.array(ring(q, e))
        for x, y in ((1, 2), (2, 3), (3, 0)):
            f = np.array([A[x], A[y], B[y], B[x]])
            f = f if newell(f).dot(f.mean(0) - (A.mean(0) + B.mean(0)) / 2) > 0 else f[::-1]
            panel(s, f, tint=0.86, along=(0, 0, 1))


# -- hangars -------------------------------------------------------------------


def lightbar(s, c, along, across, l, w, colour=2):
    """A steady strip light."""
    a, b = unit(along) * l / 2, unit(across) * w / 2
    c = V(c)
    s.panes.append((s.tf(np.array([c - a - b, c + a - b, c + a + b, c - a + b])), colour, 1.0))


def bay(s, c, right, w, h, depth, up=(0, 0, 1), frame=0.0035, craft=0, corner=0.28):
    """A hangar you can look into: thick frame, floor, lit rear wall and lamps.

    c is the middle of the opening and right points to the viewer's right.
    """
    c, x, y = V(c), unit(right), unit(up)
    n = np.cross(x, y)  # out of the bay
    k = h * corner

    def ring(ww, hh, kk, z):
        q = [(-ww + kk, -hh), (ww - kk, -hh), (ww, -hh + kk), (ww, hh - kk), (ww - kk, hh), (-ww + kk, hh), (-ww, hh - kk), (-ww, -hh + kk)]
        return np.array([c + x * a + y * b + n * z for a, b in q])

    hw, hh = w / 2, h / 2
    outer, front, lipin = ring(hw + frame, hh + frame, k + frame * 0.6, 0.0), ring(hw + frame * 0.8, hh + frame * 0.8, k + frame * 0.5, frame * 0.7), ring(hw, hh, k, frame * 0.5)
    mouth, back = ring(hw, hh, k, -frame), ring(hw * 0.96, hh * 0.92, k, -depth)
    m = c - n * depth / 2
    for a, b, t, inn in ((outer, front, 0.95, False), (front, lipin, 1.05, None), (lipin, mouth, 0.55, True)):
        for i in range(8):
            j = (i + 1) % 8
            f = np.array([a[i], a[j], b[j], b[i]])
            want = n if inn is None else (f.mean(0) - c) * (-1 if inn else 1)
            panel(s, f if newell(f).dot(want) > 0 else f[::-1], tint=t, along=a[j] - a[i])
    for i in range(8):
        j = (i + 1) % 8
        f = np.array([mouth[i], mouth[j], back[j], back[i]])
        ln = float(np.linalg.norm(mouth[j] - mouth[i]))
        uv = s.region_uv("HANGAR", [(0, 0.95), (min(1, ln / 0.05), 0.95), (min(1, ln / 0.05), 0.62), (0, 0.62)])
        f, uv = (f, uv) if newell(f).dot(m - f.mean(0)) > 0 else (f[::-1], uv[::-1])
        s.add(f, uv, tint=0.9)
    q = back
    st = np.stack([0.5 + (q - c) @ x / w, 0.5 - (q - c) @ y / h], 1)
    q, st = (q, st) if newell(q).dot(n) > 0 else (q[::-1], st[::-1])
    s.add(q, s.region_uv("HANGAR", np.clip(st, 0, 1)), tint=1.0)
    # strip lights in the ceiling and down the rear corners
    for a in np.linspace(-0.36, 0.36, 5 if w > 0.03 else 3):
        lightbar(s, c + x * w * a + y * (hh * 0.93) - n * depth * 0.5, n, x, depth * 0.72, w * 0.035)
    lightbar(s, c + y * hh * 0.55 - n * depth * 0.985, x, y, w * 0.80, h * 0.10)
    lightbar(s, c - y * hh * 0.35 - n * depth * 0.985, x, y, w * 0.30, h * 0.34)
    if not s.light:
        for sg in (-1, 1):  # stores and gantries along both walls
            for a in np.linspace(0.18, 0.86, 5):
                with s.at(c + x * sg * hw * 0.84 - y * hh * 0.97 - n * depth * a, x=x, y=-n, z=y):
                    s.box((0, 0, 0), (w * 0.10, depth * 0.10, h * s.rng.uniform(0.15, 0.5)), SECOND, tint=0.6)
        for i in range(craft):  # parked fighters
            a = (i + 0.5) / craft - 0.5
            with s.at(c + x * w * a * 0.7 - y * hh * 0.80 - n * depth * 0.42, x=x, y=n, z=y):
                r = h * 0.075  # long nose, swept wings and paired drives
                s.tube((0, -r * 1.2, 0), (0, r * 3.6, 0), r * 0.75, r * 0.12, n=7, cap0=True, tint=0.8)
                for sx in (-1, 1):
                    s.box((sx * r * 1.7, -r * 0.5, -r * 0.15), (r * 0.9, r * 3.2, r * 0.22), SECOND, rot=sx * 0.85, taper=0.1, tint=0.8)
                    s.tube((sx * r * 0.95, -r * 1.9, 0), (sx * r * 0.95, r * 0.5, 0), r * 0.42, n=7, cap0=True, tint=0.6)
    s.bay_point(np.array([c - x * hw - y * hh, c + x * hw - y * hh, c + x * hw + y * hh, c - x * hw + y * hh]), n)


def wall(s, quad, holes, tile="G1", tint=0.8, busy=1.0, high=0.004):
    """Flat machinery wall with rectangular openings. quad runs a0 a1 along the top."""
    a0, a1, b1, b0 = (V(p) for p in quad)
    us = sorted({0.0, 1.0, *(h[k] for h in holes for k in (0, 1))})
    vs = sorted({0.0, 1.0, *(h[k] for h in holes for k in (2, 3))})

    def at(u, v):
        return (a0 * (1 - u) + a1 * u) * (1 - v) + (b0 * (1 - u) + b1 * u) * v

    for u0, u1 in zip(us, us[1:]):
        for v0, v1 in zip(vs, vs[1:]):
            m = (u0 + u1) / 2, (v0 + v1) / 2
            if any(h[0] < m[0] < h[1] and h[2] < m[1] < h[3] for h in holes):
                continue
            q = np.array([at(u0, v1), at(u1, v1), at(u1, v0), at(u0, v0)])
            w, h = np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[1])
            s.add(q, s.patch_uv(tile, w, h, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=tint)
            if not s.light:
                s.greeble(q, int(w * h / 1.6e-5 * busy), size=(0.002, 0.009), height=(0.0008, high), tiles=MECH + SECOND, margin=0)
