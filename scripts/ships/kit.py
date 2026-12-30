"""Small hard-surface modelling kit used by the ship scripts.

Ships are modelled with +Y forward, +Z up and +X to the side, about 1 unit long.
Export turns that into the site's convention: nose along +Z, up along +Y.

Every face is mapped to a region of the shared atlas (see atlas.py), at one fixed
texel scale, so detail stays the same size on every ship.
"""

import json
import math
import struct
from contextlib import contextmanager

import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon

from atlas import REGIONS, SCHEMES, SIZE, TILE

T = 0.115  # world size of one 512 px plate tile
PX = T / 512  # world size of one atlas pixel

PLATES = ("P0", "P1", "P2", "P3")
FINE = ("P1", "P2")
SMOOTH = ("P0", "P3")
ACCENT = ("A0", "A1")
SECOND = ("S0", "S1")
MECH = ("G0", "G1")

HULL, GLOW, PLUME, PANE, PLATE, COAT = 0, 1, 2, 3, 4, 5

# How much geometry to build. build.py sets this before a ship is made.
#   plain  hull as painted, plus live window panes and effect points
#   full   real plates, trenches and fittings, for Fleet View
#   light  reduced, for fleet builder cards and escorts
DETAIL = "plain"
TF = 0.06  # tile size in the full version, so close-ups stay sharp


def V(*a):
    return np.array(a[0] if len(a) == 1 else a, float)


def unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v


def newell(p):
    q = np.roll(p, -1, 0)
    return unit(np.array([
        ((p[:, 1] - q[:, 1]) * (p[:, 2] + q[:, 2])).sum(),
        ((p[:, 2] - q[:, 2]) * (p[:, 0] + q[:, 0])).sum(),
        ((p[:, 0] - q[:, 0]) * (p[:, 1] + q[:, 1])).sum(),
    ]))


def offset_poly(pts, d, fixed=()):
    """Inset a CCW outline by d. Edges whose index is in `fixed` stay put."""
    p = np.asarray(pts, float)
    n = len(p)
    dd = [0.0 if i in fixed else (d[i] if hasattr(d, "__len__") else d) for i in range(n)]
    out = []
    for i in range(n):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        e0, e1 = unit(b - a), unit(c - b)
        n0, n1 = V(-e0[1], e0[0]), V(-e1[1], e1[0])
        d0, d1 = dd[(i - 1) % n], dd[i]
        det = n0[0] * n1[1] - n0[1] * n1[0]
        if abs(det) < 0.05:
            out.append(b + n0 * (d0 + d1) / 2)
        else:
            x = (d0 * n1[1] - d1 * n0[1]) / det
            y = (n0[0] * d1 - n1[0] * d0) / det
            m = V(x, y)
            lim = 3.0 * max(abs(d0), abs(d1), 1e-9)
            if np.linalg.norm(m) > lim:
                m = unit(m) * lim
            out.append(b + m)
    return np.array(out)


def smooth_interp(x, xp, fp):
    """Monotone cubic interpolation, so profiles never overshoot."""
    xp, fp, x = np.asarray(xp, float), np.asarray(fp, float), np.asarray(x, float)
    h = np.diff(xp)
    d = np.diff(fp) / h
    m = np.zeros(len(xp))
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xp) - 1):
        if d[i - 1] * d[i] > 0:
            w0, w1 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w0 + w1) / (w0 / d[i - 1] + w1 / d[i])
    k = np.clip(np.searchsorted(xp, x, side="right") - 1, 0, len(xp) - 2)
    t = np.clip((x - xp[k]) / h[k], 0, 1)
    return (fp[k] * (1 + 2 * t) * (1 - t) ** 2 + h[k] * m[k] * t * (1 - t) ** 2
            + fp[k + 1] * t * t * (3 - 2 * t) + h[k] * m[k + 1] * t * t * (t - 1))


def poly_area(q):
    r = np.roll(q, -1, 0)
    return float((q[:, 0] * r[:, 1] - r[:, 0] * q[:, 1]).sum() / 2)


def cross2(a, b):
    return a[0] * b[1] - a[1] * b[0]


def clip_rect(poly, r):
    """Clip a polygon to an axis aligned rectangle."""
    x0, y0, x1, y1 = r
    out = [tuple(q) for q in poly]
    for ax, lim, sg in ((0, x0, 1), (0, x1, -1), (1, y0, 1), (1, y1, -1)):
        src, out = out, []
        for i in range(len(src)):
            a, b = src[i - 1], src[i]
            da, db = (a[ax] - lim) * sg, (b[ax] - lim) * sg
            if (da >= 0) != (db >= 0):
                f = da / (da - db)
                out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
            if db >= 0:
                out.append(b)
        if len(out) < 3:
            return np.zeros((0, 2))
    q = np.array(out)
    q = q[np.linalg.norm(q - np.roll(q, 1, 0), axis=1) > 1e-6]
    keep = [i for i in range(len(q)) if abs(cross2(unit(q[i] - q[i - 1]), unit(q[(i + 1) % len(q)] - q[i]))) > 1e-4]
    return q[keep] if len(keep) >= 3 else np.zeros((0, 2))


def simple(q):
    """False when clipping a concave outline left two parts joined by a bridge."""
    n = len(q)
    for i in range(n):
        a, b = q[i], q[(i + 1) % n]
        d, L = unit(b - a), np.linalg.norm(b - a)
        for j in range(n):
            if j in (i, (i + 1) % n):
                continue
            r = q[j] - a
            if abs(cross2(d, r)) < 1e-7 and 1e-7 < d.dot(r) < L - 1e-7:
                return False
    return True


def emitters(a):
    """Points standing in for one engine's light: one for a round nozzle, three for a wide one."""
    core = a["core"].reshape(3, 2)
    if np.abs(core).max() < 0.05:
        return [(a["pos"], 1.0)]
    side = np.cross(a["up"], a["dir"])
    spots = [(0, 0), core[0] * 0.6, core[1] * 0.6] + ([core[2] * 0.6] if np.linalg.norm(core[2] - core[1]) > 0.05 else [])
    return [(a["pos"] + (side * x + a["up"] * y) * a["radius"], 0.62) for x, y in spots]


def curve(*pts):
    """Profile function through (x, value) points."""
    p = sorted(pts)
    xs, ys = [a for a, _ in p], [b for _, b in p]
    return lambda x: smooth_interp(np.clip(x, xs[0], xs[-1]), xs, ys)


class Outlet:
    """The mouth of an engine: a point, line or triangle, grown outward by a rounding.

    In nozzle units, where 1 is the largest circle that fits. The live flame uses the
    same few numbers, so geometry and exhaust always agree.
    """

    def __init__(self, shape, r, n, pos, s, t, d):
        kind = shape[0] if shape else "round"
        if kind == "round":
            self.core, self.c, self.reach = np.zeros((3, 2)), 1.0, 1.0
        elif kind == "slot":
            a = shape[1] - 1
            self.core, self.c = V([(-a, 0), (a, 0), (a, 0)]).reshape(3, 2), 1.0
            self.reach = math.sqrt(1 + 4 * a / math.pi)
        else:
            corners = V(shape[1])
            side = np.linalg.norm(np.roll(corners, 1, 0) - np.roll(corners, -1, 0), axis=1)
            centre = (corners * side[:, None]).sum(0) / side.sum()
            self.c = shape[2] if len(shape) > 2 else 0.2
            self.core = (corners - centre) / r * (1 - self.c)
            self.reach = math.sqrt(abs(poly_area(corners)) / math.pi) / r
        self.r, self.pos, self.s, self.t = r, pos, s, t
        base, nor = [], []
        if kind == "round":
            ang = 2 * math.pi * np.arange(n) / n
            nor = np.stack([np.cos(ang), np.sin(ang)], 1)
            base = np.zeros((n, 2))
        else:
            pts = self.core[:2] if kind == "slot" else self.core
            if kind != "slot" and cross2(pts[1] - pts[0], pts[2] - pts[0]) < 0:
                pts = pts[::-1]
            k = max(3, n // 2 if kind == "slot" else n // 4)
            for i in range(len(pts)):
                e0, e1 = pts[i] - pts[i - 1], pts[(i + 1) % len(pts)] - pts[i]
                a0 = math.atan2(-e0[0], e0[1])
                turn = (math.atan2(-e1[0], e1[1]) - a0) % (2 * math.pi)
                for f in np.linspace(0, 1, k):
                    base.append(pts[i])
                    nor.append((math.cos(a0 + turn * f), math.sin(a0 + turn * f)))
        self.base, self.nor, self.n = np.array(base), np.array(nor), len(base)
        self.normals = self.nor[:, :1] * s + self.nor[:, 1:] * t

    def flat(self, f, grow=0.0):
        return self.base * f + self.nor * (self.c * f + grow)

    def at(self, y, f, grow=0.0):
        """The outline at a point on the axis, shrunk by f and grown by nozzle radii."""
        q = self.flat(f, grow) * self.r
        return y + q[:, :1] * self.s + q[:, 1:] * self.t

    def spine(self, y, f):
        q = self.base * f * 0.55 * self.r
        return y + q[:, :1] * self.s + q[:, 1:] * self.t


class Ship:
    def __init__(self, name, scheme, seed=1, engine=None):
        self.name, self.scheme = name, scheme
        self.engine_colour = engine or SCHEMES[scheme]["engine"]
        self.rng = np.random.default_rng(seed)
        self.faces = []  # (pts, uvs, normals or None, material, tint, ao)
        self.xf = np.eye(4)
        self.tint = 1.0
        self.full, self.light = DETAIL == "full", DETAIL == "light"
        self.detail = DETAIL
        self.anchors = []  # named points the live effects attach to
        self.panes = []  # single windows: (corners, colour index, lit level)
        self.coat = PLATE  # what large plates are painted with: PLATE, COAT, or an atlas tile
        self.cool = 0.16  # share of window groups lit in the second colour
        self.bend_scale = 2.2  # how much coarser curved plates are in the light version
        self.glow_step = 2.0  # how coarsely engine light is followed in the light version
        self.patches = True  # raised patches and rails in the middle of large plates
        self.seam = 1.0  # width of the dark lines between plates
        self.trim = 1.0  # share of large plates that get a raised frame
        self.plate_scale = 1.0  # makes every plate larger, to save triangles in a light version

    # -- placement ---------------------------------------------------------

    @contextmanager
    def mirrored(self):
        """Everything built inside is also copied across the centre line."""
        start, a0, w0 = len(self.faces), len(self.anchors), len(self.panes)
        yield
        for a in self.anchors[a0:]:
            b = {**a, "pos": a["pos"] * V(-1, 1, 1), "dir": a["dir"] * V(-1, 1, 1)}
            if "up" in a:
                b["up"], b["core"] = a["up"] * V(-1, 1, 1), a["core"] * V(-1, 1, -1, 1, -1, 1)
            self.anchors.append(b)
        for q, c, lit in self.panes[w0:]:
            self.panes.append((q[[1, 0, 3, 2]] * V(-1, 1, 1), c, lit))
        for p, uv, n, m, t, ao in self.faces[start:]:
            f = V(-1, 1, 1)
            self.faces.append(((p * f)[::-1], uv[::-1], None if n is None else (n * f)[::-1], m, None if t is None else t[::-1] if isinstance(t, np.ndarray) else t, ao))

    @contextmanager
    def at(self, origin=(0, 0, 0), x=(1, 0, 0), y=(0, 1, 0), z=None, scale=1.0):
        """Build in a local frame. y is forward; z defaults to x cross y."""
        old = self.xf
        x = unit(x)
        if z is None:
            z = unit(np.cross(x, y))
        z = unit(z)
        y = unit(np.cross(z, x))
        m = np.eye(4)
        m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x * scale, y * scale, z * scale, origin
        self.xf = old @ m
        yield
        self.xf = old

    @contextmanager
    def shade(self, t):
        old = self.tint
        self.tint = old * t
        yield
        self.tint = old

    @contextmanager
    def painted(self, coat=COAT):
        """Give large plates another paint: the ship's accent coat, or a tile such as "A1"."""
        old, self.coat = self.coat, coat
        yield
        self.coat = old

    def tf(self, p):
        p = np.asarray(p, float).reshape(-1, 3)
        return p @ self.xf[:3, :3].T + self.xf[:3, 3]

    def anchor(self, kind, pos, d, **data):
        """Record a named point: an engine, a lamp or a bay."""
        d = unit(self.xf[:3, :3] @ V(d))
        if "up" in data:
            data["up"] = unit(self.xf[:3, :3] @ V(data["up"]))
        k = float(np.linalg.norm(self.xf[:3, 0]))
        self.anchors.append(dict(kind=kind, pos=self.tf(pos)[0], dir=d, **{a: b * k if a in ("radius", "depth", "width", "height", "size") else b for a, b in data.items()}))

    def lamp(self, pos, up=(0, 0, 1), kind="marker", size=0.0012):
        """A small light fitting. Its colour and rhythm follow from its kind."""
        self.anchor("light", pos, up, type=kind, size=size)

    def add(self, pts, uvs, nrm=None, mat=HULL, tint=None, ao=True, world=False):
        p = np.asarray(pts, float) if world else self.tf(pts)
        if nrm is not None and not world:
            nrm = np.asarray(nrm, float) @ self.xf[:3, :3].T
            nrm = nrm / np.linalg.norm(nrm, axis=1, keepdims=True)
        self.faces.append((p, np.asarray(uvs, float), nrm, mat, self.tint if tint is None else tint, ao))

    # -- texture mapping ---------------------------------------------------

    def region_uv(self, name, st):
        """Map 0..1 coordinates into an atlas region, with a small safety margin."""
        x, y, w, h = REGIONS[name]
        st = np.asarray(st, float)
        m = 1.5
        if name == "NOZZLE":  # the hot edge has a dark guard band below it
            st = st * V(1, 0.70)
        mv = 4.0 if h == 64 else m  # strips sit close together, so keep clear of the edge
        return np.stack([(x + m + st[:, 0] * (w - 2 * m)) / SIZE, (y + mv + st[:, 1] * (h - 2 * mv)) / SIZE], 1)

    def patch_uv(self, tiles, w, h, st):
        """A random window of a tile at true texel scale, for small parts."""
        name = tiles if isinstance(tiles, str) else tiles[self.rng.integers(len(tiles))]
        _, _, rw, rh = REGIONS[name]
        px = TF / 512 if self.full else PX
        fw, fh = min(w / px / rw, 1), min(h / px / rh, 1)
        o = self.rng.random(2) * (1 - V(fw, fh))
        return self.region_uv(name, o + np.asarray(st, float) * V(fw, fh))

    # -- flat plating ------------------------------------------------------

    def plate(self, pts, tiles=PLATES, along=(0, 1, 0), cell=2, tint=None, vary=0.03):
        """Cover a planar polygon with hull tiles, cut on the tile grid."""
        p = self.tf(pts)
        if len(p) < 3:
            return
        if self.full and not isinstance(tiles, str) and tiles[0] in "P0 P1 S0 A0 P3".split():
            self.armour(p, tiles, along, tint)
            return
        n = newell(p)
        if np.linalg.norm(n) < 0.5:
            return
        a = self.xf[:3, :3] @ V(along)
        v = a - n * a.dot(n)
        if np.linalg.norm(v) < 0.1:
            a = self.xf[:3, :3] @ V(1, 0, 0)
            v = a - n * a.dot(n)
        v = unit(v)
        u = np.cross(v, n)
        uv = np.stack([p @ u, p @ v], 1) / T
        bm = bmesh.new()
        bv = [bm.verts.new((q[0], q[1], 0)) for q in uv]
        try:
            bm.faces.new(bv)
        except ValueError:
            bm.free()
            return
        lo, hi = uv.min(0), uv.max(0)
        for ax in (0, 1):
            k = math.floor(lo[ax] * cell) + 1
            while k < hi[ax] * cell - 1e-4:
                co, no = [0, 0, 0], [0, 0, 0]
                co[ax], no[ax] = k / cell, 1
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=co, plane_no=no)
                k += 1
        d = float((p @ n).mean())
        base = self.tint if tint is None else tint * self.tint
        key = hash((round(d, 2), round(float(n[0]), 1), round(float(n[2]), 1))) & 0xFFFF
        for f in bm.faces:
            q = np.array([w.co[:2] for w in f.verts])
            c = np.array(f.calc_center_median()[:2])
            i, j = int(math.floor(c[0] + 1e-6)), int(math.floor(c[1] + 1e-6))
            h = np.random.default_rng((i * 7919 + j * 104729 + key) & 0x7FFFFFFF)
            name = tiles if isinstance(tiles, str) else tiles[h.integers(len(tiles))]
            st = np.clip(q - V(i, j), 0, 1)
            if h.random() < 0.5:
                st[:, 0] = 1 - st[:, 0]
            if h.random() < 0.5:
                st[:, 1] = 1 - st[:, 1]
            w = (q[:, :1] * T) * u + (q[:, 1:] * T) * v + n * d
            if newell(w).dot(n) < 0:
                w, st = w[::-1], st[::-1]
            self.add(w, self.region_uv(name, st), tint=base * (1 + h.normal(0, vary)), world=True)
        bm.free()

    def strip(self, a0, a1, b1, b0, kind="TRENCH", tint=None, flat=True, nrm=None):
        """Quad with a full width trim along a->. a0,a1 is the top edge."""
        q = np.array([a0, a1, b1, b0], float)
        L = (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3])) / 2
        H = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2
        if L < 1e-5 or H < 1e-5:
            return
        if kind in ("WIN", "WINB") and not self.light:
            self.windows(q, L, H, 2 if kind == "WIN" and H > 0.0052 else 1)
            kind = "TRENCH"
        if self.full and kind in ("LIP", "LIPA") and H > 0.0016 and L > 0.012:
            self.armour(self.tf(q[::-1]), ACCENT if kind == "LIPA" else SMOOTH, self.xf[:3, :3] @ (q[1] - q[0]), tint, lo=0.012, hi=0.05, plain=True)
            return
        _, _, w, h = REGIONS[kind]
        s = L / H * h / w  # atlas widths needed at true aspect
        s = min(s, L / (w * PX) * 2.0)  # never squeeze a thin band too much
        n = max(1, int(math.ceil(s / 0.8)), int(math.ceil(L / 0.12)))
        for i in range(n):
            f0, f1 = i / n, (i + 1) / n
            k = min(s / n, 1.0)
            o = self.rng.random() * (1 - k)
            pts = [q[0] + (q[1] - q[0]) * f0, q[0] + (q[1] - q[0]) * f1, q[3] + (q[2] - q[3]) * f1, q[3] + (q[2] - q[3]) * f0]
            uv = self.region_uv(kind, [(o, 0), (o + k, 0), (o + k, 1), (o, 1)])
            self.add(pts[::-1], uv[::-1], tint=tint)

    def bay_point(self, p, n):
        """Register a lit bay opening, with a line of guide lamps along its sill."""
        a, b = p[1] - p[0], p[2] - p[1]
        if abs(a[2]) > abs(b[2]):
            a, b = b, a
        self.anchor("bay", p.mean(0), n, width=np.linalg.norm(a), height=np.linalg.norm(b), across=(self.xf[:3, :3] @ unit(a)).tolist())
        k = max(3, int(np.linalg.norm(a) / 0.012))
        low = p.mean(0) - np.abs(b) / 2 * V(0, 0, 1) if abs(n[2]) < 0.7 else p.mean(0) - b / 2
        for i in range(k + 1):
            self.lamp(low + a * ((i / k - 0.5) * 0.94) + n * 0.002, up=n, kind="guide", size=0.0009)

    def windows(self, q, L, H, rows):
        """Rows of separate panes on a wall, grouped into lit and dark rooms."""

        def at(u, v):
            return (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[3] * (1 - u) + q[2] * u) * v

        n = -newell(q)
        n = n if np.linalg.norm(n) > 0.5 else V(0, 0, 1)
        out = n * 0.00025
        h = min(0.0025, H * (0.24 if rows == 2 else 0.42))
        for r in range(rows):
            c = 0.5 if rows == 1 else (0.30, 0.70)[r]
            v0, v1 = c - h / H / 2, c + h / H / 2
            x = 0.002 + self.rng.random() * 0.006
            while x < L - 0.004:
                run, w = int(self.rng.integers(3, 12)), float(self.rng.choice([0.0021, 0.0021, 0.0032, 0.0050]))
                lit = self.rng.random() < 0.74
                alt = self.rng.random() < self.cool
                for _ in range(run):
                    if x + w > L - 0.002:
                        break
                    if lit or self.rng.random() < 0.35:
                        p = np.array([at(x / L, v0), at((x + w) / L, v0), at((x + w) / L, v1), at(x / L, v1)]) + out
                        self.panes.append((self.tf(p), int(alt), (0.92 if lit else 0.10)))
                    x += w + 0.0011
                x += 0.002 + self.rng.random() * 0.012
            if self.full:  # sill and lintel, so the panes sit back in the wall
                for v, s in ((v0 - 0.10 * h / H, -1), (v1 + 0.10 * h / H, 1)):
                    a, b = at(0, v), at(1, v)
                    t = unit(q[3] - q[0]) * s * h * 0.30
                    e = n * 0.0013
                    uv = self.patch_uv("LIP", L, h * 0.3, ((0, 0), (1, 0), (1, 1), (0, 1)))
                    for f in ([a + e, b + e, b + t + e, a + t + e], [a, b, b + e, a + e], [a + t + e, b + t + e, b + t, a + t]):
                        f = np.array(f)
                        m = newell(f)
                        ref = f.mean(0) - (a + b + t) / 2
                        f = f if m.dot(ref) > 0 else f[::-1]
                        self.add(f, uv, tint=0.75)

    # -- real armour plates (full version) ---------------------------------

    def armour(self, p, tiles, along, tint=None, lo=0.0130, hi=0.050, plain=False):
        """Cover a planar polygon with separate chamfered plates over machinery.

        p is in ship space. Gaps between plates are real, a few plates are left
        off to show what is underneath, and others carry vents, hatches or a
        second layer.
        """
        p = np.asarray(p, float)
        n = newell(p)
        if np.linalg.norm(n) < 0.5:
            return
        a = V(along)
        v = a - n * a.dot(n)
        if np.linalg.norm(v) < 0.1:
            v = V(1, 0, 0) - n * n[0]
        v = unit(v)
        u = np.cross(v, n)
        d = float((p @ n).mean())
        flat = np.stack([p @ u, p @ v], 1)
        t0 = self.tint if tint is None else tint * self.tint

        def lift(q, z):
            return q[:, :1] * u + q[:, 1:] * v + n * (d + z)

        area = abs(poly_area(flat))
        if area < 4e-6:
            self.add(p, self.patch_uv(tiles, 0.004, 0.004, np.zeros((len(p), 2))), tint=t0, world=True)
            return
        deep = -0.0009 if plain else -0.0022
        old, self.xf = self.xf, np.eye(4)
        full, self.full = self.full, False
        self.plate(lift(flat, deep), "G0", along=tuple(v), cell=1, tint=0.8 if not plain else 0.55)
        # skirt from the rim down to the base
        rim, low = lift(flat, 0.0), lift(flat, deep)
        for i in range(len(p)):
            j = (i + 1) % len(p)
            self.add([rim[i], rim[j], low[j], low[i]], self.patch_uv("METAL", 0.01, 0.002, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.5, world=True)
        self.full = full
        (x0, y0), (x1, y1) = flat.min(0), flat.max(0)
        rects = []
        if plain:
            x = 0.0
            L = y1 - y0
            while x < L - 1e-6:
                w = min(self.rng.uniform(lo, hi), L - x)
                w = L - x if L - x - w < lo * 0.6 else w
                rects.append((x0, y0 + x, x1, y0 + x + w))
                x += w
        else:
            self._panels(x0, y0, x1, y1, lo, hi, rects)
        concave = any(cross2(flat[i] - flat[i - 1], flat[(i + 1) % len(flat)] - flat[i]) < -1e-12 for i in range(len(flat)))
        edge = "LIPA" if tiles[0] == "A0" else "LIP"
        dim = 0.72 if tiles[0] == "S0" else 1.0
        for r in rects:
            c = clip_rect(flat, r)
            if len(c) < 3 or poly_area(c) < 1.2e-6:
                continue
            w, l = c.max(0) - c.min(0)
            whole = len(c) == 4 and poly_area(c) > 0.98 * w * l
            k = self.rng.random()
            if not plain and whole and min(w, l) > 0.011 and k < 0.13:
                self._open_bay(lift, c, w, l, u, v, n, deep, vent=k < 0.07)
                continue
            top = self.rng.uniform(-0.0004, 0.0) if plain else float(self.rng.choice([-0.0007, -0.0003, 0.0, 0.0004, 0.0008]))
            tt = t0 * (1 + self.rng.normal(0, 0.035))
            if concave and len(c) > 5 and not simple(c):
                self.add(lift(c, top), self.patch_uv(tiles, w, l, (c - c.min(0)) / (w, l)), tint=tt, world=True)
                continue
            self._slab_panel(lift, c, deep, top, tiles, edge, tt, dim)
            if plain or not whole or min(w, l) < 0.010:
                continue
            m = c.mean(0)
            o = lift(m[None], top)[0]
            if k < 0.27:  # second, smaller plate
                s2 = m + (c - m) * V(self.rng.uniform(0.45, 0.8), self.rng.uniform(0.45, 0.8))
                self._slab_panel(lift, s2, top - 0.0002, top + 0.0009, tiles, edge, tt * 0.98, dim)
            elif k < 0.31:
                with self.at(o, x=u, y=v, z=n):
                    self.tube((0, 0, -0.0002), (0, 0, 0.0009), min(w, l) * 0.30, min(w, l) * 0.27, n=12, capuv="HATCH", tint=tt)
            elif k < 0.46:
                with self.at(o, x=u, y=v, z=n):
                    for _ in range(int(self.rng.integers(1, 4))):
                        a0, b0 = self.rng.uniform(0.10, 0.34, 2)
                        x, y = self.rng.uniform(-0.28, 0.28, 2) * V(w, l)
                        self.box((x, y, -0.0002), (w * a0, l * b0, self.rng.uniform(0.0007, 0.0022)), tiles, tint=tt)
        self.xf = old

    def _panels(self, x0, y0, x1, y1, lo, hi, out):
        w, h = x1 - x0, y1 - y0
        if (w <= hi and h <= hi and self.rng.random() < 0.62) or (w < 2 * lo and h < 2 * lo):
            out.append((x0, y0, x1, y1))
        elif (w > h * self.rng.uniform(0.6, 1.2) and w >= 2 * lo) or h < 2 * lo:
            c = x0 + self.rng.uniform(lo, w - lo)
            self._panels(x0, y0, c, y1, lo, hi, out)
            self._panels(c, y0, x1, y1, lo, hi, out)
        else:
            c = y0 + self.rng.uniform(lo, h - lo)
            self._panels(x0, y0, x1, c, lo, hi, out)
            self._panels(x0, c, x1, y1, lo, hi, out)

    def _slab_panel(self, lift, c, z0, z1, tiles, edge, tint, dim):
        """One plate: worn sloping edges and a painted top."""
        size = math.sqrt(poly_area(c))
        g, b = min(0.00045, size * 0.05), min(0.00055, size * 0.07)
        o = offset_poly(c, g)
        i = offset_poly(c, g + b)
        if poly_area(o) <= 0 or poly_area(i) < 0.4 * poly_area(c):
            o = c + (c.mean(0) - c) * 0.05
            i = c + (c.mean(0) - c) * 0.12
        lo, ext = i.min(0), np.maximum(i.max(0) - i.min(0), 1e-6)
        self.add(lift(i, z1), self.patch_uv(tiles, ext[0], ext[1], (i - lo) / ext), tint=tint, world=True)
        a, t = lift(o, z0), lift(i, z1)
        for j in range(len(c)):
            k = (j + 1) % len(c)
            uv = self.patch_uv(edge, float(np.linalg.norm(o[k] - o[j])), 0.002, ((0, 1), (1, 1), (1, 0), (0, 0)))
            self.add([a[j], a[k], t[k], t[j]], uv, tint=tint * dim, world=True)

    def _open_bay(self, lift, c, w, l, u, v, n, deep, vent):
        """A missing plate: louvres, or conduit and boxes in the recess."""
        o = lift(c.mean(0)[None], deep)[0]
        with self.at(o, x=u, y=v, z=n):
            if vent:
                k = max(3, int(l / 0.0021))
                for i in range(k):
                    y = (i + 0.5) / k * l * 0.86 - l * 0.43
                    self.box((0, y, 0), (w * 0.84, l * 0.86 / k * 0.45, 0.0019), "METAL", taper=0.2, tint=0.65)
                return
            for _ in range(int(3 + w * l / 5e-5)):
                a, b = self.rng.uniform(0.12, 0.36, 2) * V(w, l)
                x, y = self.rng.uniform(-0.32, 0.32, 2) * V(w, l)
                self.box((x, y, 0), (a, b, self.rng.uniform(0.0008, 0.0024)), MECH, tint=1.15)
            for _ in range(2):
                x = self.rng.uniform(-0.36, 0.36) * w
                self.tube((x, -l * 0.44, 0.0014), (x, l * 0.44, 0.0014), 0.0005, n=5, tint=0.9)

    def decal(self, pts, region, up=0.0008, st=((0, 0), (1, 0), (1, 1), (0, 1)), tint=None, mat=HULL):
        p = np.array(pts, float)
        n = newell(p)
        self.add(p + n * up, self.region_uv(region, st), tint=tint, mat=mat)
        if region == "HANGAR":
            self.bay_point(p, n)

    # -- slabs: the layered armour decks -----------------------------------

    def slab(self, outline, top, bot, bands=None, tiles=PLATES, under=None, chamfer=0.0025,
             open_edges=(), lip="LIP", cap_top=True, cap_bot=True, tint=None, cell=2, fringe=0):
        """Armour deck from a CCW outline seen from above.

        top and bot are planes (z0, dz/dx, dz/dy) or plain heights. `bands` lists
        (fraction of the wall height, inset, trim) from top to bottom; insets make
        the recessed machinery trench between two armour lips.
        """
        P = np.asarray(outline, float)
        n = len(P)
        q = np.roll(P, -1, 0)
        if (P[:, 0] * q[:, 1] - q[:, 0] * P[:, 1]).sum() < 0:
            P = P[::-1]  # accept outlines drawn either way round
        # an edge lying on the centre line is shared with the mirrored half
        open_edges = tuple(open_edges) + tuple(i for i in range(n) if abs(P[i][0]) < 1e-6 and abs(P[(i + 1) % n][0]) < 1e-6)
        top = top if isinstance(top, (tuple, list)) else (top, 0, 0)
        bot = bot if isinstance(bot, (tuple, list)) else (bot, 0, 0)

        def lift(q, pl):
            return np.concatenate([q, (pl[0] + q @ V(pl[1], pl[2]))[:, None]], 1)

        def between(q, f):
            a, b = lift(q, top), lift(q, bot)
            return a * (1 - f) + b * f

        c = chamfer
        inner = offset_poly(P, c, open_edges)
        if cap_top:
            self.plate(lift(inner, top), tiles, tint=tint, cell=cell)
        hgt = max(1e-6, float((lift(P, top)[:, 2] - lift(P, bot)[:, 2]).mean()))
        fc = min(c / hgt, 0.3)
        bands = bands or [(1.0, 0.0, "TRENCH")]
        rows = [(lift(inner, top), None), (between(P, fc), lip)]
        f = fc
        prev = 0.0
        for frac, ins, kind in bands:
            q = offset_poly(P, ins, open_edges) if ins else P
            if abs(ins - prev) > 1e-9:
                rows.append((between(q, f), "METAL" if ins > prev else lip))
            f = min(f + frac * (1 - 2 * fc), 1 - fc)
            rows.append((between(q, f), kind))
            prev = ins
        if prev:
            rows.append((between(P, 1 - fc), lip))
        if cap_bot:
            rows.append((lift(inner, bot), lip))
        for (r0, _), (r1, kind) in zip(rows, rows[1:]):
            for i in range(n):
                if i in open_edges:
                    continue
                j = (i + 1) % n
                a0, a1, b1, b0 = r0[i], r0[j], r1[j], r1[i]
                if kind in ("LIP", "LIPA"):
                    self.strip(a0, a1, b1, b0, kind, tint=tint)
                elif kind == "METAL":
                    self.strip(a0, a1, b1, b0, "RIBS", tint=0.6)
                elif kind.startswith("="):
                    tl = {"=P": tiles, "=A": ACCENT, "=S": SECOND, "=G": MECH}[kind]
                    self.plate([b0, b1, a1, a0], tl, along=tuple(unit(a1 - a0)), tint=tint)
                else:
                    self.strip(a0, a1, b1, b0, kind)
                    L, H = np.linalg.norm(a1 - a0), np.linalg.norm(a1 - b1)
                    if fringe and kind in ("TRENCH", "PIPES") and L > 0.02 and H > 0.004:
                        self.greeble([b0, b1, a1, a0], int(round(L * fringe)), size=(H * 0.45, H * 0.8), height=(0.0015, 0.0055), tiles=MECH + SECOND, stack=0.15, margin=0)
        edges = [i for i in range(n) if i not in open_edges]
        around = sum(float(np.linalg.norm(P[(i + 1) % n] - P[i])) for i in edges)
        if around > 0.42 and hgt > 0.009:
            for i in edges:
                a, b = between(P, 1 - fc)[[i, (i + 1) % n]]
                out = unit((b[1] - a[1], a[0] - b[0], 0))
                k = int(np.linalg.norm(b - a) / 0.072 + 0.35)
                for m in range(k):
                    self.lamp(a + (b - a) * ((m + 0.5 + self.rng.uniform(-0.18, 0.18)) / k) + out * 0.0005, up=out, kind="marker", size=0.0010)
        if cap_bot:
            self.plate(lift(inner, bot)[::-1], under or tiles, tint=tint, cell=cell)
        return lift(inner, top), lift(inner, bot)[::-1]

    # -- small parts -------------------------------------------------------

    def box(self, c, size, tiles=PLATES, taper=0.12, rot=0.0, sides=None, tint=None, base=False):
        """Fitting that sits on z = c.z with a slightly smaller top."""
        w, l, h = V(size) * V(0.5, 0.5, 1)
        i = min(w, l) * taper
        ca, sa = math.cos(rot), math.sin(rot)

        def pt(x, y, z):
            return (c[0] + x * ca - y * sa, c[1] + x * sa + y * ca, c[2] + z)

        b = [pt(-w, -l, 0), pt(w, -l, 0), pt(w, l, 0), pt(-w, l, 0)]
        t = [pt(-w + i, -l + i, h), pt(w - i, -l + i, h), pt(w - i, l - i, h), pt(-w + i, l - i, h)]
        q = ((0, 1), (1, 1), (1, 0), (0, 0))
        self.add(t, self.patch_uv(tiles, 2 * w, 2 * l, q), tint=tint)
        for k in range(4):
            j = (k + 1) % 4
            L = 2 * (w if k % 2 == 0 else l)
            self.add([b[k], b[j], t[j], t[k]], self.patch_uv(sides or tiles, L, h, q), tint=tint)
        if base:
            self.add(b[::-1], self.patch_uv(tiles, 2 * w, 2 * l, q), tint=tint)

    def tube(self, a, b, r0, r1=None, n=10, tiles="METAL", cap0=False, cap1=True, tint=None, capuv=None, captint=None):
        """Smooth sided cylinder or cone from a to b."""
        a, b = V(a), V(b)
        r1 = r0 if r1 is None else r1
        if self.light:
            n = max(3, int(round(n * (0.45 if r0 < 0.012 else 0.7))))
        d = unit(b - a)
        s = unit(np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0)))
        t = np.cross(d, s)
        L = np.linalg.norm(b - a)
        ang = np.linspace(0, 2 * math.pi, n + 1)
        rim = np.cos(ang)[:, None] * s + np.sin(ang)[:, None] * t
        slope = (r0 - r1) / max(L, 1e-9)
        nr = rim + d * slope
        nr /= np.linalg.norm(nr, axis=1, keepdims=True)
        name = tiles if isinstance(tiles, str) else tiles[self.rng.integers(len(tiles))]
        wide = REGIONS[name][2] == SIZE
        circ = 2 * math.pi * max(r0, r1)
        _, _, rw, rh = REGIONS[name]
        fu = min(circ / PX / rw, 1.0) if not wide else min(circ / max(L, 1e-6) * rh / rw, 1.0)
        fv = min(L / PX / rh, 1.0) if not wide else 1.0
        o = self.rng.random(2) * (1 - V(fu, fv))
        for i in range(n):
            q = [a + rim[i] * r0, b + rim[i] * r1, b + rim[i + 1] * r1, a + rim[i + 1] * r0]
            st = V([(i / n, 1), (i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1)]).reshape(-1, 2) * V(fu, fv) + o
            self.add(q[::-1], self.region_uv(name, st)[::-1], nrm=np.array([nr[i], nr[i], nr[i + 1], nr[i + 1]])[::-1], tint=tint)
        for on, c, r, sgn in ((cap0, a, r0, -1), (cap1, b, r1, 1)):
            if not on or r <= 1e-6:
                continue
            q = c + rim[:-1] * r
            st = np.stack([0.5 + 0.5 * np.cos(ang[:-1]), 0.5 + 0.5 * np.sin(ang[:-1])], 1)
            uv = self.region_uv(capuv, st) if capuv else self.patch_uv(name if not wide else "METAL", 2 * r, 2 * r, st)
            if sgn > 0:
                q, uv = q[::-1], uv[::-1]
            if newell(q).dot(d) * sgn < 0:
                q, uv = q[::-1], uv[::-1]
            self.add(q, uv, tint=captint if captint is not None else tint)

    def pipe(self, pts, r, n=6, tiles="METAL", tint=0.8):
        for a, b in zip(pts, pts[1:]):
            self.tube(a, b, r, n=n, tiles=tiles, cap1=False, tint=tint)

    def lathe(self, a, d, prof, n=20, tint=None):
        """Revolve [(distance along d, radius, tiles), ...] about an axis."""
        a, d = V(a), unit(d)
        for (h0, r0, _), (h1, r1, kind) in zip(prof, prof[1:]):
            if kind is None:
                continue
            if abs(h1 - h0) < 1e-6:
                self.annulus(a + d * h0, d if r1 < r0 else d, r0, r1, n, kind, tint)
            else:
                self.tube(a + d * h0, a + d * h1, r0, r1, n=n, tiles=kind, cap1=False, tint=tint)

    def annulus(self, c, d, r0, r1, n=20, kind="RIBS", tint=None, flip=False):
        c, d = V(c), unit(d)
        s = unit(np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0)))
        t = np.cross(d, s)
        lo, hi = min(r0, r1), max(r0, r1)
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            e0, e1 = math.cos(a0) * s + math.sin(a0) * t, math.cos(a1) * s + math.sin(a1) * t
            q = np.array([c + e0 * hi, c + e1 * hi, c + e1 * lo, c + e0 * lo])
            k = 0.5 / n if REGIONS[kind][2] == SIZE else 1 / n
            uv = self.region_uv(kind, [(i * k, 0), ((i + 1) * k, 0), ((i + 1) * k, 1), (i * k, 1)])
            if (newell(q).dot(d) < 0) != flip:
                q, uv = q[::-1], uv[::-1]
            self.add(q, uv, tint=tint)

    def dome(self, c, r, up=(0, 0, 1), h=None, n=12, m=4, tiles="METAL", tint=None):
        if self.light:
            n, m = max(6, n // 2), max(2, m // 2)
        c, up = V(c), unit(up)
        h = r if h is None else h
        s = unit(np.cross(up, (0, 1, 0) if abs(up[1]) < 0.9 else (1, 0, 0)))
        t = np.cross(up, s)
        g = np.zeros((m + 1, n + 1, 3))
        for j in range(m + 1):
            e = j / m * math.pi / 2
            for i in range(n + 1):
                a = 2 * math.pi * i / n
                g[j, i] = c + (s * math.cos(a) + t * math.sin(a)) * r * math.cos(e) + up * h * math.sin(e)
        self.skin(g, lambda i, j: tiles, tu=n, tv=m, closed=True, tint=tint)

    # -- curved skins ------------------------------------------------------

    def skin(self, grid, pick, tu=4, tv=4, closed=False, tint=None, flip=False, vary=0.03, crease_u=(), crease_v=()):
        """Smooth skin over a (rows, columns, 3) grid.

        pick(i, j) names the tile set for tile column i and row j, or None to
        leave an opening. A tile covers tu x tv grid cells.
        """
        g = np.asarray(grid, float)
        nv, nu = g.shape[0] - 1, g.shape[1] - 1

        def tangents(ax, size, crease):
            fwd, back = np.zeros_like(g), np.zeros_like(g)
            d = np.diff(g, axis=ax)
            sl = [slice(None)] * 3
            for k in range(size + 1):
                sl[ax] = k
                a = [slice(None)] * 3
                b = [slice(None)] * 3
                a[ax], b[ax] = k if k < size else (0 if closed and ax == 1 else size - 1), k - 1 if k > 0 else (size - 1 if closed and ax == 1 else 0)
                f, w = d[tuple(a)], d[tuple(b)]
                if k in crease:
                    fwd[tuple(sl)], back[tuple(sl)] = f, w
                else:
                    fwd[tuple(sl)] = back[tuple(sl)] = f + w
            return fwd, back

        uf, ub = tangents(1, nu, crease_u)
        vf, vb = tangents(0, nv, crease_v)
        sgn = -1 if flip else 1
        eu = np.linalg.norm(np.diff(g, axis=1), axis=2)
        ev = np.linalg.norm(np.diff(g, axis=0), axis=2)

        def block(ti, tj):
            i0, i1 = ti * tu, min((ti + 1) * tu, nu)
            j0, j1 = tj * tv, min((tj + 1) * tv, nv)
            return (float(eu[j0 : j1 + 1, i0:i1].sum(1).mean()) * tu / (i1 - i0), float(ev[j0:j1, i0 : i1 + 1].sum(0).mean()) * tv / (j1 - j0))

        for j in range(nv):
            for i in range(nu):
                ti, tj = i // tu, j // tv
                tiles = pick(ti, tj) if pick.__code__.co_argcount == 2 else pick(ti, tj, i, j)
                if tiles is None:
                    continue
                q = np.array([g[j, i], g[j, i + 1], g[j + 1, i + 1], g[j + 1, i]])
                if np.linalg.norm(np.cross(q[2] - q[0], q[3] - q[1])) < 1e-9:
                    continue
                nn = np.array([
                    np.cross(uf[j, i], vf[j, i]), np.cross(ub[j, i + 1], vf[j, i + 1]),
                    np.cross(ub[j + 1, i + 1], vb[j + 1, i + 1]), np.cross(uf[j + 1, i], vb[j + 1, i]),
                ]) * sgn
                fn = newell(q) * sgn
                for k in range(4):
                    L = np.linalg.norm(nn[k])
                    nn[k] = nn[k] / L if L > 1e-12 else fn
                    if nn[k].dot(fn) < 0.2:
                        nn[k] = fn
                h = np.random.default_rng((ti * 7919 + tj * 104729 + nu * 31) & 0x7FFFFFFF)
                name = tiles if isinstance(tiles, str) else tiles[h.integers(len(tiles))]
                st = V([((i % tu) / tu, (j % tv) / tv), ((i % tu + 1) / tu, (j % tv) / tv), ((i % tu + 1) / tu, (j % tv + 1) / tv), ((i % tu) / tu, (j % tv + 1) / tv)]).reshape(-1, 2)
                if h.random() < 0.5 and not closed:
                    st[:, 0] = 1 - st[:, 0]
                # true texel scale: a block smaller than a tile shows part of a tile
                _, _, rw, rh = REGIONS[name]
                lu, lv = block(ti, tj)
                if rw == SIZE:
                    fr = V(min(1.0, lu / max(lv, 1e-6) * rh / rw), 1.0)
                else:
                    fr = V(min(1.0, lu / (rw * PX)), min(1.0, lv / (rh * PX)))
                st = st * fr + (h.integers(0, 2, 2) if rw == TILE else h.random(2)) * (1 - fr)
                tt = (self.tint if tint is None else tint * self.tint) * (1 + h.normal(0, vary))
                uv = self.region_uv(name, st)
                if flip:
                    q, uv, nn = q[::-1], uv[::-1], nn[::-1]
                keep = [k for k in range(4) if np.linalg.norm(q[k] - q[k - 1]) > 1e-7]
                if len(keep) >= 3:
                    self.add(q[keep], uv[keep], nrm=nn[keep], tint=tt)

    def panel(self, a0, a1, b1, b0, tiles=PLATES, tint=None, size=1.0, vary=0.03):
        """Flat shaded tiles over a four cornered patch that need not be planar."""
        q = np.array([a0, a1, b1, b0], float)
        L = max(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[3]))
        H = max(np.linalg.norm(q[3] - q[0]), np.linalg.norm(q[2] - q[1]))
        t = T * size
        nu, nv = max(1, int(math.ceil(L / t - 0.15))), max(1, int(math.ceil(H / t - 0.15)))
        fu, fv = min(1, L / nu / t), min(1, H / nv / t)

        def at(u, v):
            return (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[3] * (1 - u) + q[2] * u) * v

        for j in range(nv):
            for i in range(nu):
                p = [at(i / nu, j / nv), at((i + 1) / nu, j / nv), at((i + 1) / nu, (j + 1) / nv), at(i / nu, (j + 1) / nv)]
                name = tiles if isinstance(tiles, str) else tiles[self.rng.integers(len(tiles))]
                o = (self.rng.integers(0, 2, 2)) * (1 - V(fu, fv))
                st = V([(0, 0), (1, 0), (1, 1), (0, 1)]).reshape(-1, 2) * V(fu, fv) + o
                tt = (self.tint if tint is None else tint * self.tint) * (1 + self.rng.normal(0, vary))
                self.add(p[::-1], self.region_uv(name, st)[::-1], tint=tt)

    def body(self, secs, n=24, pick=None, tu=4, tv=1, sub=1, crease_v=(), crease_u=(), axis="y", tint=None, cap0=None, cap1=None):
        """Closed hull from sections (y, cx, cz, rx, rz, power), nose first.

        Column 0 starts at the +X side and runs over the top. power 2 is an
        ellipse, higher values are boxier.
        """
        S = np.array([list(c) + [2.0] * (6 - len(c)) for c in secs], float)
        if sub > 1:
            k = np.arange(len(S))
            kk = np.linspace(0, len(S) - 1, (len(S) - 1) * sub + 1)
            S = np.stack([smooth_interp(kk, k, S[:, c]) for c in range(6)], 1)
        ang = np.linspace(0, 2 * math.pi, n + 1)
        ca, sa = np.cos(ang), np.sin(ang)
        g = np.zeros((len(S), n + 1, 3))
        for j, (y, cx, cz, rx, rz, p) in enumerate(S):
            r = (np.abs(ca) ** p + np.abs(sa) ** p) ** (-1 / p)
            g[j] = np.stack([cx + rx * ca * r, np.full(n + 1, y), cz + rz * sa * r], 1)
        self.skin(g, pick or (lambda i, j: PLATES), tu=tu, tv=tv, closed=True, crease_v=crease_v, crease_u=crease_u, tint=tint)
        for cap, ring, sgn in ((cap0, g[0], 1), (cap1, g[-1], -1)):
            if cap:
                q = ring[:-1] if sgn < 0 else ring[:-1][::-1]
                q = q if newell(q)[1] * sgn > 0 else q[::-1]
                self.plate(q, cap, along=(0, 0, 1))
        return g

    def rail(self, width, z, rows, bands, fringe=0):
        """Hull rim on the +X side. bands: (z0, z1, inset0, inset1, trim) down the wall."""
        rows = sorted(rows)  # aft to fore, so the wall faces outward
        for y in np.arange(rows[0] + 0.05, rows[-1] - 0.03, 0.082):
            self.lamp((width(y) - bands[0][2] + 0.0006, y, z(y) + bands[0][1]), up=(1, 0, 0.2), kind="marker", size=0.0010)
        for y0, y1 in zip(rows, rows[1:]):
            for z0, z1, i0, i1, kind in bands:
                def p(y, zz, i):
                    return V(max(width(y) - i, 0.0) if width(y) > 0.002 else 0.0, y, z(y) + zz)

                q = p(y0, z0, i0), p(y1, z0, i0), p(y1, z1, i1), p(y0, z1, i1)
                if kind.startswith("="):
                    self.panel(*q, {"=P": PLATES, "=A": ACCENT, "=S": SECOND, "=G": MECH}[kind])
                else:
                    self.strip(*q, kind, tint=0.6 if kind == "RIBS" else None)
                h = abs(z0 - z1)
                if fringe and kind in ("TRENCH", "WINB", "PIPES"):
                    self.greeble([q[3], q[2], q[1], q[0]], fringe, size=(h * 0.25, h * 0.6), height=(0.002, 0.006), tiles=MECH, stack=0.1)

    def horn(self, path, radii, n=12, pick=None, tu=4, tv=3, sub=4, squash=1.0, cap=True):
        """Smooth tusk or conduit swept along a curved path."""
        path = np.asarray(path, float)
        k = np.arange(len(path))
        kk = np.linspace(0, len(path) - 1, (len(path) - 1) * sub + 1)
        c = np.stack([smooth_interp(kk, k, path[:, i]) for i in range(3)], 1)
        r = smooth_interp(kk, k, radii)
        tan = np.gradient(c, axis=0)
        tan /= np.linalg.norm(tan, axis=1, keepdims=True)
        up = V(0, 0, 1) if abs(tan[0][2]) < 0.9 else V(1, 0, 0)
        ang = np.linspace(0, 2 * math.pi, n + 1)
        g = []
        for q, t, rr in zip(c, tan, r):
            a = unit(np.cross(t, up))
            up = np.cross(a, t)
            g.append(q + rr * (np.cos(ang)[:, None] * a + squash * np.sin(ang)[:, None] * up))
        g = np.array(g)
        self.skin(g, pick or (lambda i, j: PLATES), tu=tu, tv=tv, closed=True, flip=True)
        if cap:
            q = g[-1][:-1]
            q = q if newell(q).dot(tan[-1]) > 0 else q[::-1]
            self.add(q, self.patch_uv("METAL", 0.01, 0.01, np.stack([0.5 + 0.5 * np.cos(ang[:-1]), 0.5 + 0.5 * np.sin(ang[:-1])], 1)))

    def beam(self, path, halfw, thick, tiles=PLATES, side=SECOND):
        """Rectangular beam along a path of (y, z) points on the centre line."""
        p = np.asarray(path, float)
        t = np.gradient(p, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        nn = np.stack([-t[:, 1], t[:, 0]], 1)
        nn *= np.where(nn[:, 1:].mean() < 0, -1, 1)
        rings = []
        for q, m, w, th in zip(p, nn, halfw, thick):
            a, b = q + m * th / 2, q - m * th / 2
            rings.append([V(-w, *a), V(w, *a), V(w, *b), V(-w, *b)])
        for r0, r1 in zip(rings, rings[1:]):
            for i in range(4):
                j = (i + 1) % 4
                q = np.array([r0[i], r0[j], r1[j], r1[i]])
                mid = np.mean(r0 + r1, axis=0)
                if newell(q).dot(q.mean(0) - mid) > 0:
                    q = q[::-1]
                self.panel(*q, tiles if i in (0, 2) else side)

    def ribbon(self, surf, u0, u1, v0, v1, nu=2, nv=10, up=0.0012, tiles=ACCENT, tu=None, tv=None, flip=False, tint=None, edge=True):
        """Raised painted band lying on a surface function surf(u, v)."""
        us, vs = np.linspace(u0, u1, nu + 1), np.linspace(v0, v1, nv + 1)
        g = np.array([[surf(u, v) for u in us] for v in vs])
        du, dv = np.gradient(g, axis=1), np.gradient(g, axis=0)
        n = np.cross(du, dv)
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-12)
        if flip:
            n = -n
        top = g + n * up
        wide = np.linalg.norm(np.diff(g, axis=1), axis=2).sum(1).mean()
        step = np.linalg.norm(np.diff(g, axis=0), axis=2).mean()
        tv = tv or max(1, int(round(T / step)))
        tu = tu or max(1, int(round(nu / max(1, round(wide / T)))))
        self.skin(top, lambda i, j: tiles, tu=tu, tv=tv, flip=flip, tint=tint)
        if edge:
            low = g - n * 0.0008
            rim = [(j, 0) for j in range(nv + 1)] + [(nv, i) for i in range(1, nu + 1)] + [(j, nu) for j in range(nv - 1, -1, -1)] + [(0, i) for i in range(nu - 1, -1, -1)]
            for a, b in zip(rim, rim[1:]):
                q = [top[a], top[b], low[b], low[a]]
                if flip:
                    q = q[::-1]
                self.add(q, self.patch_uv("METAL", 0.01, 0.002, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.55)

    def studs(self, surf, u0, u1, v0, v1, count, size=(0.005, 0.02), height=(0.0015, 0.004), tiles=PLATES, flip=False, tint=None):
        """Scatter fittings over a surface function."""
        count = int(count * (0.16 if self.light else 1))
        for _ in range(count):
            u, v = self.rng.uniform(u0, u1), self.rng.uniform(v0, v1)
            e = 1e-3
            p = V(surf(u, v))
            du, dv = V(surf(u + e, v)) - p, V(surf(u, v + e)) - p
            n = unit(np.cross(du, dv)) * (-1 if flip else 1)
            if np.linalg.norm(n) < 0.5:
                continue
            w = size[0] + (size[1] - size[0]) * self.rng.random() ** 2
            l = w * self.rng.uniform(0.4, 1.0)
            if self.rng.random() < 0.6:
                w, l = l, w
            y = unit(dv)
            with self.at(p - n * 0.0012, x=np.cross(y, n), z=n):
                self.box((0, 0, 0), (w, l, self.rng.uniform(*height) + 0.0012), tiles[self.rng.integers(len(tiles))], taper=self.rng.choice([0.05, 0.15, 0.3]), tint=tint)

    # -- detail scatter ----------------------------------------------------

    def greeble(self, quad, count, size=(0.006, 0.03), height=(0.002, 0.008), tiles=PLATES, margin=0.06, stack=0.3, sink=0.0006, tint=None):
        """Scatter fittings over a planar polygon, aligned with its long axis."""
        count = int(round(count * (0.16 if self.light else 1.0)))
        p = self.tf(quad)
        n = newell(p)
        tri = tessellate_polygon([[Vector(q) for q in p]])
        e = np.roll(p, -1, 0) - p
        v = unit(e[np.argmax(np.linalg.norm(e, axis=1))])
        u = np.cross(v, n)
        area = [np.linalg.norm(np.cross(p[b] - p[a], p[c] - p[a])) for a, b, c in tri]
        if sum(area) < 1e-9:
            return
        area = np.array(area) / sum(area)
        q2 = np.stack([p @ u, p @ v], 1)

        def inside(x):
            r = False
            for k in range(len(q2)):
                a, b = q2[k - 1], q2[k]
                if (a[1] > x[1]) != (b[1] > x[1]) and x[0] < (b[0] - a[0]) * (x[1] - a[1]) / (b[1] - a[1]) + a[0]:
                    r = not r
            return r

        d = float((p @ n).mean())
        old, self.xf = self.xf, np.eye(4)
        for _ in range(count):
            a, b, c = tri[self.rng.choice(len(tri), p=area)]
            r = self.rng.random(2)
            if r.sum() > 1:
                r = 1 - r
            o = p[a] + (p[b] - p[a]) * r[0] + (p[c] - p[a]) * r[1]
            w = size[0] + (size[1] - size[0]) * self.rng.random() ** 2
            l = w * self.rng.uniform(0.35, 1.0)
            if self.rng.random() < 0.65:
                w, l = l, w
            o2 = V(o @ u, o @ v)
            if not all(inside(o2 + V(sx * w, sy * l) * 0.55) for sx in (-1, 1) for sy in (-1, 1)):
                continue
            h = self.rng.uniform(*height)
            with self.at(u * o2[0] + v * o2[1] + n * (d - sink), x=u, y=v, z=n):
                tl = tiles[self.rng.integers(len(tiles))]
                if self.full and min(w, l) > 0.004 and self.rng.random() < 0.55:
                    self.fitting(w, l, h, tl, tint)
                    continue
                self.box((0, 0, 0), (w, l, h), tl, taper=self.rng.choice([0.05, 0.15, 0.3]), tint=tint)
                if self.rng.random() < stack and min(w, l) > 0.007:
                    self.box((w * self.rng.uniform(-0.15, 0.15), l * self.rng.uniform(-0.2, 0.2), h), (w * 0.5, l * self.rng.uniform(0.3, 0.6), h * self.rng.uniform(0.4, 0.9)), tl, tint=tint)
        self.xf = old

    def fitting(self, w, l, h, tl, tint=None):
        """A modelled hull fitting in the local frame, w by l and about h high."""
        k = self.rng.random()
        m = min(w, l)
        if k < 0.22:  # louvred intake
            self.box((0, 0, 0), (w, l, h * 0.55), tl, taper=0.06, tint=tint)
            n = max(3, min(9, int(l / 0.0016)))
            for i in range(n):
                self.box((0, (i + 0.5) / n * l * 0.8 - l * 0.4, h * 0.5), (w * 0.78, l * 0.8 / n * 0.5, h * 0.35), "METAL", tint=0.55)
        elif k < 0.40:  # pressure tanks in a cradle
            n = 2 if w > l * 0.8 else 1
            for i in range(n):
                x = (i - (n - 1) / 2) * w * 0.48
                self.tube((x, -l * 0.42, h * 0.55), (x, l * 0.42, h * 0.55), min(w / n * 0.40, h * 0.6), n=8, cap0=True, tint=0.95)
            for y in (-0.28, 0.28):
                self.box((0, y * l, 0), (w * 0.95, l * 0.10, h * 0.9), "METAL", tint=0.6)
        elif k < 0.58:  # pipe run with elbows
            for i in range(3):
                x = (i - 1) * w * 0.30
                e = l * (0.45 - 0.09 * i)
                self.pipe([(x, -l * 0.45, 0), (x, -l * 0.45, h * 0.6), (x, e, h * 0.6), (x, e, 0)], min(w * 0.10, 0.0011), n=5)
        elif k < 0.74:  # stepped equipment housing
            self.box((0, 0, 0), (w, l, h * 0.5), tl, tint=tint)
            self.box((w * 0.10, l * 0.12, h * 0.45), (w * 0.6, l * 0.5, h * 0.6), tl, tint=tint)
            self.box((-w * 0.22, -l * 0.28, h * 0.45), (w * 0.3, l * 0.24, h * 0.35), MECH)
            self.tube((w * 0.28, -l * 0.30, h * 0.4), (w * 0.28, -l * 0.30, h * 0.95), m * 0.13, n=7, tint=0.8)
        elif k < 0.88:  # sensor dome on a plinth
            self.box((0, 0, 0), (m, m, h * 0.35), tl, tint=tint)
            self.dome((0, 0, h * 0.35), m * 0.36, n=10, m=3, tint=0.9)
        else:  # access hatch with grab rails
            self.box((0, 0, 0), (w, l, h * 0.3), tl, taper=0.05, tint=tint)
            self.tube((0, 0, h * 0.28), (0, 0, h * 0.42), m * 0.36, m * 0.33, n=12, capuv="HATCH")
            for sx in (-1, 1):
                self.pipe([(sx * w * 0.42, -l * 0.25, h * 0.3), (sx * w * 0.42, -l * 0.25, h * 0.7), (sx * w * 0.42, l * 0.25, h * 0.7), (sx * w * 0.42, l * 0.25, h * 0.3)], 0.0003, n=4)

    def dish(self, pos, r, up=(0, 0, 1), aim=(0.3, 0.5, 0.8)):
        """Sensor dish on a yoke, hollow with a feed horn."""
        n = 24 if self.full else 10
        with self.at(pos, x=np.cross((0, 1, 0), up), z=up):
            self.tube((0, 0, 0), (0, 0, r * 0.35), r * 0.42, r * 0.34, n=12, tint=0.7)
            for sx in (-1, 1):
                self.box((sx * r * 0.30, 0, r * 0.3), (r * 0.10, r * 0.26, r * 0.55), "METAL", tint=0.75)
            d = unit(aim)
            c = V(0, 0, r * 0.80)
            a = unit(np.cross(d, (0, 1, 0.01)))
            b = np.cross(d, a)
            ang = np.linspace(0, 2 * math.pi, n + 1)
            ring = np.cos(ang)[:, None] * a + np.sin(ang)[:, None] * b
            prof = [(0.02, -0.02), (0.35, 0.03), (0.7, 0.14), (1.0, 0.30)]
            g = np.array([[c + e * r * q + d * r * z for e in ring] for q, z in prof])
            self.skin(g, lambda i, j: "METAL", tu=n // 4, tv=3, closed=True, tint=1.0)
            self.skin(g - d * r * 0.035, lambda i, j: "METAL", tu=n // 4, tv=3, closed=True, tint=0.6, flip=True)
            for k in range(3):
                e = ring[(k * n) // 3]
                self.tube(c + e * r * 0.8 + d * r * 0.18, c + d * r * 0.62, r * 0.018, n=4, cap1=False, tint=0.7)
            self.tube(c + d * r * 0.55, c + d * r * 0.72, r * 0.07, r * 0.05, n=8, cap0=True, tint=0.6)
            self.tube(c - d * r * 0.16, c - d * r * 0.02, r * 0.20, r * 0.24, n=10, cap0=True, tint=0.6)
        self.lamp(V(pos) + V(up) * r * 0.36 + V(0, -r * 0.40, 0), up=(0, -1, 0), kind="marker")

    def dock(self, pos, r, d, along=(0, 1, 0)):
        """Docking port: collar, latches, guide rails and a segmented door."""
        d = unit(d)
        with self.at(pos, x=np.cross(along, d), z=d):
            n = 28 if self.full else 14
            self.lathe((0, 0, -r * 0.05), (0, 0, 1), [(0, r * 1.25, "RIBS"), (r * 0.16, r * 1.20, "METAL"), (r * 0.16, r * 1.02, "METAL"), (r * 0.34, r * 0.98, "RIBS"), (r * 0.34, r * 0.80, "METAL")], n=n)
            for i in range(n):  # inner wall of the collar
                a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
                e0, e1 = V(math.cos(a0), math.sin(a0), 0) * r * 0.80, V(math.cos(a1), math.sin(a1), 0) * r * 0.80
                q = np.array([e0 + V(0, 0, r * 0.29), e1 + V(0, 0, r * 0.29), e1, e0])
                self.add(q, self.patch_uv("METAL", 0.004, 0.003, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=0.6)
            for i in range(6):  # iris door
                a0, a1 = 2 * math.pi * i / 6, 2 * math.pi * (i + 1) / 6
                e = [V(math.cos(a), math.sin(a), 0) * r * 0.80 for a in np.linspace(a0, a1, 4)]
                q = np.array([V(0, 0, r * 0.05)] + [x + V(0, 0, r * (0.02 + 0.05 * (i % 2))) for x in e])
                self.add(q, self.patch_uv(SECOND, r, r, np.clip(0.5 + q[:, :2] / r * 0.5, 0, 1)), tint=0.8)
            for i in range(8):
                a = 2 * math.pi * (i + 0.5) / 8
                e = V(math.cos(a), math.sin(a), 0)
                with self.at(e * r * 1.12 + V(0, 0, r * 0.10), x=(-e[1], e[0], 0), z=(0, 0, 1)):
                    self.box((0, 0, 0), (r * 0.20, r * 0.16, r * 0.22), "METAL", taper=0.2, tint=0.7)
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            x = unit(np.cross(along, d))
            e = x * math.cos(a) + np.cross(d, x) * math.sin(a)
            self.lamp(V(pos) + e * r * 0.90 + d * r * 0.31, up=d, kind="guide", size=0.0009)

    # -- fitted parts ------------------------------------------------------

    def turret(self, pos, up=(0, 0, 1), fwd=(0, 1, 0), s=1.0, barrels=2, tiles=SECOND, elev=8):
        """Capital turbolaser: ring base, angled gunhouse, sleeved barrels."""
        x = np.cross(fwd, up)
        with self.at(pos, x=x, z=up):
            r = 0.0085 * s
            self.tube((0, 0, -0.001), (0, 0, 0.0025 * s), r * 1.25, r * 1.12, n=10, tiles="METAL", tint=0.6)
            z0 = 0.0025 * s
            w, h = r * 1.7, 0.0068 * s
            p = [(-w / 2, -r), (w / 2, -r), (w / 2, r * 0.35), (w * 0.36, r * 1.0), (-w * 0.36, r * 1.0), (-w / 2, r * 0.35)]
            t = [(x * 0.78, (y + r) * (0.62 if y > 0 else 0.85) - r * 0.9) for x, y in p]
            b3 = [(x, y, z0) for x, y in p]
            t3 = [(x, y, z0 + h) for x, y in t]
            uv = [((x / w + 0.5), 0.5 + y / r * 0.45) for x, y in t]
            self.add(t3, self.patch_uv(tiles, w, 2 * r, np.clip(uv, 0, 1)))
            for i in range(6):
                j = (i + 1) % 6
                self.add([b3[i], b3[j], t3[j], t3[i]], self.patch_uv(tiles, w * 0.6, h, ((0, 1), (1, 1), (1, 0), (0, 0))))
            self.box((0, -r * 0.45, z0 + h), (w * 0.36, r * 0.5, h * 0.3), "METAL", tint=0.7)
            e = math.radians(elev)
            for k in range(barrels):
                bx = (k - (barrels - 1) / 2) * w * 0.62 / max(barrels - 1, 1)
                a = V(bx, r * 0.45, z0 + h * 0.55)
                d = V(0, math.cos(e), math.sin(e))
                if self.full and s < 0.8:  # secondary guns: sleeve, barrel and muzzle
                    self.tube(a, a + d * r * 1.1, 0.0017 * s, 0.0014 * s, n=7, tint=0.8)
                    self.tube(a + d * r * 1.1, a + d * r * 2.75, 0.00095 * s, n=6, tint=0.65)
                    self.tube(a + d * r * 2.7, a + d * r * 3.0, 0.0014 * s, n=6, cap0=True, tint=0.5)
                    continue
                if not self.full:
                    self.tube(a, a + d * r * 1.1, 0.0015 * s, n=6, tint=0.7)
                    self.tube(a + d * r * 1.1, a + d * r * 3.0, 0.00085 * s, n=5, tint=0.55)
                    continue
                self.box(a + V(0, r * 0.12, -0.0022 * s), (0.0044 * s, r * 0.5, 0.0044 * s), "METAL", taper=0.2, tint=0.7)
                self.tube(a, a + d * r * 0.75, 0.0017 * s, n=12, tint=0.75)
                self.tube(a + d * r * 0.75, a + d * r * 1.35, 0.0012 * s, 0.0011 * s, n=10, tint=0.9)
                self.tube(a + d * r * 1.35, a + d * r * 1.45, 0.0015 * s, n=10, cap0=True, tint=0.6)
                self.tube(a + d * r * 1.45, a + d * r * 2.75, 0.00085 * s, 0.00075 * s, n=9, tint=0.65)
                self.tube(a + d * r * 2.72, a + d * r * 3.02, 0.0012 * s, n=9, cap0=True, tint=0.5)
                self.tube(a + V(0.0021 * s, 0, 0.0007 * s), a + V(0.0021 * s, 0, 0.0007 * s) + d * r * 1.1, 0.0004 * s, n=5, tint=0.9)
            if self.full and s < 0.8:
                for sx in (-1, 1):
                    self.box((sx * w * 0.47, -r * 0.30, z0), (w * 0.10, r * 1.1, h * 0.72), tiles, taper=0.25)
                self.box((-w * 0.2, -r * 0.35, z0 + h * 0.95), (w * 0.16, r * 0.4, h * 0.22), "METAL", tint=0.6)
            elif self.full:
                for sx in (-1, 1):
                    self.box((sx * w * 0.47, -r * 0.30, z0), (w * 0.10, r * 1.1, h * 0.72), tiles, taper=0.25)
                    self.tube((sx * w * 0.36, -r * 0.1, z0 + h * 0.86), (sx * w * 0.52, -r * 0.1, z0 + h * 0.86), r * 0.13, n=9, tint=0.7)
                    self.pipe([(sx * w * 0.2, -r * 0.92, z0 + h * 0.1), (sx * w * 0.2, -r * 0.98, z0 + h * 0.6), (sx * w * 0.2, -r * 0.72, z0 + h * 0.9)], 0.00035 * s, n=4)
                self.tube((w * 0.2, -r * 0.55, z0 + h * 0.95), (w * 0.2, -r * 0.55, z0 + h * 1.12), r * 0.17, r * 0.15, n=10, capuv="HATCH")
                self.box((-w * 0.2, -r * 0.35, z0 + h * 0.95), (w * 0.16, r * 0.4, h * 0.22), "METAL", tint=0.6)
                self.box((0, -r * 0.95, z0 + h * 0.15), (w * 0.5, r * 0.22, h * 0.5), "GRILLE", tint=0.8)
                for k in range(10):
                    a = 2 * math.pi * k / 10
                    self.box((r * 1.17 * math.cos(a), r * 1.17 * math.sin(a), 0.0018 * s), (r * 0.12, r * 0.12, 0.0008 * s), "METAL", tint=0.8)

    def ballgun(self, pos, up=(0, 0, 1), fwd=(0, 1, 0), s=1.0):
        """Small domed point-defence mount."""
        with self.at(pos, x=np.cross(fwd, up), z=up):
            r = 0.006 * s
            self.tube((0, 0, -0.001), (0, 0, 0.0018 * s), r * 1.2, n=8, tint=0.55)
            self.dome((0, 0, 0.0016 * s), r, n=8, m=2, tiles="METAL", tint=0.75)
            for sx in (-1, 1):
                self.tube((sx * r * 0.35, r * 0.5, r * 0.6), (sx * r * 0.35, r * 2.4, r * 1.0), 0.0007 * s, n=4, tint=0.5)

    def engine(self, pos, r=None, depth=None, d=(0, -1, 0), n=20, housing=1.0, shell="RIBS", plume=1.0, collar="METAL", outlet=None, up=(0, 0, 1), hole=0.0, power=1.0, rim=0.15):
        """Thruster: housing, collar, bell, lit throat and a still exhaust.

        outlet  None for a round nozzle, ("slot", half length over half height), or
                ("tri", three (side, up) corners measured from pos, corner rounding 0..1)
        hole    radius of a dark centre body, as a share of the nozzle, for ring drives
        power   how hard it burns next to the ship's other engines
        """
        d = unit(d)
        t = unit(V(up) - d * d.dot(V(up)))
        s = np.cross(t, d)
        pos = V(pos)
        if outlet and outlet[0] == "tri":
            corners = V(outlet[1])
            side = np.linalg.norm(np.roll(corners, 1, 0) - np.roll(corners, -1, 0), axis=1)
            centre = (corners * side[:, None]).sum(0) / side.sum()
            r = 2 * abs(poly_area(corners)) / side.sum()
            pos = pos + s * centre[0] + t * centre[1]
        o = Outlet(outlet, r, max(10, n // 2) if self.light else n, pos, s, t, d)
        depth = depth or r * 1.1
        self.anchor("engine", pos, d, up=t, radius=r, depth=depth * 0.75, core=o.core.ravel(), rounding=o.c, hole=hole, power=power)
        a, step, lip = pos - d * depth * housing, pos - d * depth * 0.30, pos
        self.loft(o.at(a, 0.92), o.at(step, 1.0, 0.06), o.normals, shell)
        self.loft(o.at(step, 1.0, rim), o.at(step, 1.0, 0.06), -d, "RIBS", 0.7)
        self.loft(o.at(step, 1.0, rim), o.at(lip, 1.0, rim * 0.55), o.normals, collar)
        self.loft(o.at(lip, 1.0, rim * 0.55), o.at(lip, 0.93), d, "METAL", 0.8)
        # inner wall runs from the lip to the throat, facing inward
        c1 = pos - d * depth * 0.75
        self.loft(o.at(lip, 0.93), o.at(c1, 0.76), -o.normals, "NOZZLE", 1.0, ao=False)
        k = o.n
        outer, inner = o.at(c1, 0.76), o.at(c1, 0.76 * hole) if hole else o.spine(c1, 0.76)
        for i in range(k):
            j = (i + 1) % k
            q = np.array([outer[i], outer[j], inner[j], inner[i]])
            uv = self.region_uv("ENGINE", 0.5 + np.array([o.nor[i] * 0.46, o.nor[j] * 0.46, o.nor[j] * 0.46 * hole, o.nor[i] * 0.46 * hole]))
            keep = [z for z in range(4) if np.linalg.norm(q[z] - q[z - 1]) > 1e-9]
            if len(keep) < 3:
                continue
            q, uv = q[keep], uv[keep]
            self.add(*((q, uv) if newell(q).dot(d) > 0 else (q[::-1], uv[::-1])), mat=GLOW, tint=1.0, ao=False)
        if hole:
            self._centre_body(o, c1, lip, d, hole, depth)
        elif outlet:
            self._louvres(o, c1, s, t, d, r, depth)
        if self.full and not outlet and not hole:
            self._engine_works(pos, d, r, depth, r * 0.76, s, t, n)
        if plume:
            self.plume(o, pos - d * depth * 0.35, d, o.reach * r * 1.9 * plume)

    def loft(self, A, B, normal, tiles="METAL", tint=None, ao=True):
        """Closed wall between two matching rings. normal is per point, or one direction."""
        n = len(A)
        name = tiles if isinstance(tiles, str) else tiles[self.rng.integers(len(tiles))]
        _, _, rw, rh = REGIONS[name]
        flat = np.ndim(normal) == 1
        nr = None if flat else np.asarray(normal)
        steps = np.linalg.norm(np.roll(A, -1, 0) - A, axis=1)
        around = np.concatenate([[0], np.cumsum(steps)]) / max(steps.sum(), 1e-9)
        L = max(np.linalg.norm(B - A, axis=1).mean(), 1e-6)
        wide = rw == SIZE
        fu = min(steps.sum() / PX / rw, 1.0) if not wide else min(steps.sum() / L * rh / rw, 0.6)
        fv = 1.0 if wide else min(L / PX / rh, 1.0)
        o = self.rng.random(2) * (1 - V(fu, fv))
        for i in range(n):
            j = (i + 1) % n
            q = np.array([A[i], A[j], B[j], B[i]])
            st = V([(around[i], 0), (around[i + 1], 0), (around[i + 1], 1), (around[i], 1)]).reshape(-1, 2) * V(fu, fv) + o
            uv = self.region_uv(name, st)
            keep = [z for z in range(4) if np.linalg.norm(q[z] - q[z - 1]) > 1e-9]
            if len(keep) < 3:
                continue
            nn = None if flat else np.array([nr[i], nr[j], nr[j], nr[i]])[keep]
            q, uv = q[keep], uv[keep]
            want = normal if flat else nr[i] + nr[j]
            if newell(q).dot(want) < 0:
                q, uv, nn = q[::-1], uv[::-1], None if nn is None else nn[::-1]
            self.add(q, uv, nrm=nn, tint=tint, ao=ao)

    def _centre_body(self, o, c1, lip, d, hole, depth):
        """Ring drive: a dark plug and one hoop, so the light reads as nested rings."""
        face = lip - d * depth * 0.22
        self.loft(o.at(c1, 0.76 * hole), o.at(face, 0.80 * hole), o.normals, "RIBS", 0.22)
        self.loft(o.at(face, 0.80 * hole), o.at(face, 0.42 * hole), d, "RIBS", 0.10)
        self.loft(o.at(face, 0.42 * hole), o.at(face + d * depth * 0.10, 0.30 * hole), o.normals, "METAL", 0.14)
        self.loft(o.at(face + d * depth * 0.10, 0.30 * hole), o.at(face + d * depth * 0.10, 0.0), d, "METAL", 0.10)
        m = (0.80 * hole + 0.93) / 2
        y0, y1 = c1 + d * depth * 0.18, lip - d * depth * 0.16
        self.loft(o.at(y0, m * 0.96), o.at(y1, m * 0.98), -o.normals, "METAL", 0.7)
        self.loft(o.at(y0, m * 1.04), o.at(y1, m * 1.06), o.normals, "METAL", 0.7)
        self.loft(o.at(y1, m * 1.06), o.at(y1, m * 0.98), d, "METAL", 0.9)

    def _louvres(self, o, c1, s, t, d, r, depth):
        """Upright blades across a wide outlet, standing in front of the throat."""
        rim = o.flat(0.80)
        x0, x1 = rim[:, 0].min(), rim[:, 0].max()
        count = max(3, int((x1 - x0) / (0.62 if not self.light else 1.1)))
        for i in range(1, count):
            x = x0 + (x1 - x0) * i / count
            ys = []
            for p, q in zip(rim, np.roll(rim, -1, 0)):
                if (p[0] - x) * (q[0] - x) < 0:
                    ys.append(p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]))
            if len(ys) < 2 or max(ys) - min(ys) < 0.15:
                continue
            h = max(ys) - min(ys)
            with self.at(c1 + d * depth * 0.22 + (s * x + t * (max(ys) + min(ys)) / 2) * r, x=s, y=-d, z=t):
                self.box((0, 0, -h * r / 2), (0.07 * r, depth * 0.30, h * r), "METAL", taper=0.0, tint=0.6)

    def _engine_works(self, pos, d, r, depth, r1, s, t, n):
        """What is inside and around a thruster: vanes, rings, spike and gimbals."""
        c1 = pos - d * depth * 0.74

        def ring(y0, y1, ro, ri, tint):
            # square section hoop standing in from the bell wall
            for i in range(n):
                a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
                e0, e1 = math.cos(a0) * s + math.sin(a0) * t, math.cos(a1) * s + math.sin(a1) * t
                for q in ([y1 + e0 * ro, y1 + e1 * ro, y1 + e1 * ri, y1 + e0 * ri], [y1 + e0 * ri, y1 + e1 * ri, y0 + e1 * ri, y0 + e0 * ri]):
                    q = np.array(q)
                    want = d if abs(newell(q).dot(d)) > 0.7 else -(e0 + e1)
                    q = q if newell(q).dot(want) > 0 else q[::-1]
                    self.add(q, self.patch_uv("METAL", r * 0.3, r * 0.08, ((0, 0), (1, 0), (1, 1), (0, 1))), tint=tint)

        for f, th in ((0.62, 0.05), (0.40, 0.045), (0.18, 0.04)):
            w = r1 + (r * 0.93 - r1) * (1 - f / 0.75)
            y = pos - d * depth * f
            ring(y, y + d * r * 0.07, w * 1.01, w * (1 - th), 0.85)
        # flow vanes in front of the throat
        k = 9 if r < 0.014 else 14
        for i in range(k):
            a = 2 * math.pi * i / k
            e, g = math.cos(a) * s + math.sin(a) * t, -math.sin(a) * s + math.cos(a) * t
            with self.at(c1 + e * r1 * 0.62, x=unit(g * 0.8 + d * 0.6), z=unit(d * 0.8 - g * 0.6)):
                self.box((0, 0, -r * 0.04), (r * 0.05, r1 * 0.66, r * 0.16), "METAL", taper=0.1, tint=0.7)
        ring(c1, c1 + d * r * 0.10, r1 * 0.40, r1 * 0.32, 0.9)
        self.tube(c1, c1 + d * r * 0.20, r1 * 0.26, r1 * 0.20, n=12, cap1=False, tint=0.8)
        self.tube(c1 + d * r * 0.20, c1 + d * r * 0.46, r1 * 0.20, r1 * 0.03, n=12, tint=0.8)
        # petals, actuators and feed lines on the outside
        k = 10 if r < 0.014 else 18
        for i in range(k):
            a = 2 * math.pi * (i + 0.5) / k
            e, g = math.cos(a) * s + math.sin(a) * t, -math.sin(a) * s + math.cos(a) * t
            with self.at(pos - d * depth * 0.17 + e * r * 1.10, x=g, z=e):
                self.box((0, 0, 0), (2 * math.pi * r * 1.1 / k * 0.72, depth * 0.24, r * 0.055), "METAL", taper=0.12, tint=0.95)
            if i % 3 == 0:
                self.tube(pos - d * depth * 0.95 + e * r * 1.02, pos - d * depth * 0.34 + e * r * 1.13, r * 0.035, n=7, tint=1.0)
                self.tube(pos - d * depth * 0.60 + e * r * 1.05, pos - d * depth * 0.34 + e * r * 1.13, r * 0.055, n=7, cap0=True, tint=0.6)

    def plume(self, o, pos, d, L):
        """Still exhaust, shown only while live effects are switched off."""
        for rr, LL, al in ((0.86, 1.0, 0.36), (0.58, 0.8, 0.62)):
            for k in range(3):
                f0, f1 = k / 3, (k + 1) / 3
                A, B = (o.at(pos + d * LL * L * f, rr * (1 - 0.55 * f)) for f in (f0, f1))
                b0, b1 = al * (1 - f0) ** 1.6, al * (1 - f1) ** 1.6
                for i in range(o.n):
                    j = (i + 1) % o.n
                    q = [A[i], A[j], B[j], B[i]]
                    m = o.normals
                    self.add(q, np.zeros((4, 2)), nrm=np.array([m[i], m[j], m[j], m[i]]), mat=PLUME, tint=np.array([b0, b0, b1, b1]), ao=False)

    def mast(self, p, h, r=0.0009, up=(0, 0, 1)):
        p, up = V(p), unit(up)
        if h > 0.021:
            self.lamp(p + up * h * 1.01, up=up, kind="strobe" if h > 0.040 else "beacon", size=0.0014)
        self.tube(p, p + up * h * 0.45, r * 1.5, r * 1.2, n=5, cap1=False, tint=0.6)
        self.tube(p + up * h * 0.45, p + up * h, r * 0.7, r * 0.25, n=4, tint=0.6)

    def viewport(self, a, b, h, down=(0, 0, -1), st=None):
        """Lit bridge glazing between two points."""
        a, b, dn = V(a), V(b), unit(down)
        L = np.linalg.norm(b - a)
        k = min(1.0, L / h * 0.5)
        q = [a, b, b + dn * h, a + dn * h]
        self.add(q[::-1], self.region_uv("GLASS", [(0, 0), (k, 0), (k, 1), (0, 1)])[::-1], ao=False, tint=1.0)

    # -- finishing ---------------------------------------------------------

    def finish(self, path, ao_rays=28, ao_dist=0.13, hull_length=1.0):
        """Scale, centre, bake shading and emitter light, and write a GLB."""
        solid = [f for f in self.faces if f[3] != PLUME]
        allp = np.concatenate([f[0] for f in solid])
        lo, hi = allp.min(0), allp.max(0)
        c, k = (lo + hi) / 2, hull_length / (hi - lo).max()
        self._navigation_lamps(allp)
        points = []
        for a in self.anchors:
            points.append({**a, "pos": (a["pos"] - c) * k, **{x: a[x] * k for x in ("radius", "depth", "width", "height", "size") if x in a}})
        self.points = points
        engines = [a for a in points if a["kind"] == "engine"]
        bays = [a for a in points if a["kind"] == "bay"]

        P, N, U, C, G = [], [], [], [], []
        idx = {HULL: [], GLOW: [], PLUME: [], PLATE: [], COAT: []}
        base = 0
        for p, uv, n, mat, tint, ao in self._refined(c, k, engines, bays):
            fn = newell(p)
            nn = np.repeat(fn[None], len(p), 0) if n is None else n
            if len(p) == 3:
                tr = [(0, 1, 2)]
            elif len(p) == 4:
                # split along the shorter diagonal
                tr = [(0, 1, 2), (0, 2, 3)] if np.linalg.norm(p[0] - p[2]) <= np.linalg.norm(p[1] - p[3]) else [(0, 1, 3), (1, 2, 3)]
                if any(np.cross(p[b] - p[a], p[d] - p[a]).dot(fn) < 0 for a, b, d in tr):
                    tr = [(0, 1, 3), (1, 2, 3)] if tr[0] == (0, 1, 2) else [(0, 1, 2), (0, 2, 3)]
            else:
                tr = tessellate_polygon([[Vector(q) for q in p]])
            for a, b, d in tr:
                w = np.cross(p[b] - p[a], p[d] - p[a])
                if np.linalg.norm(w) < 1e-13:
                    continue
                idx[mat].append((base + a, base + b, base + d) if w.dot(fn) >= 0 else (base + a, base + d, base + b))
            P.append(p)
            N.append(nn)
            U.append(uv)
            C.append(np.broadcast_to(np.asarray(tint, float), (len(p),)))
            cen = p.mean(0)
            G.append(np.concatenate([p + (cen - p) * 0.06, np.full((len(p), 1), float(ao))], 1))
            base += len(p)
        P, N, U, C, G = map(np.concatenate, (P, N, U, C, G))

        bvh = BVHTree.FromPolygons([Vector(p) for p in P], [tuple(int(i) for i in t) for t in idx[HULL] + idx[GLOW] + idx[PLATE] + idx[COAT]])
        occ = self._occlusion(bvh, P, N, G, ao_rays, ao_dist)
        glow = np.stack([self._engine_light(bvh, P, N, G, engines), self._bay_light(bvh, P, N, G, bays)], 1)
        # broad, soft discolouration so big hulls do not look freshly sprayed
        q = P * 9.0
        w = np.sin(q[:, 0] * 1.7 + 1.3 * np.sin(q[:, 1])) * np.sin(q[:, 1] * 1.1 + 0.7) * np.sin(q[:, 2] * 2.3 + q[:, 1] * 0.6 + 0.4)
        col = np.clip(C * occ * (1 + 0.05 * w), 0, 1)
        panes = [((p - c) * k, col_, lit) for p, col_, lit in self.panes]
        tris = {m: len(v) for m, v in idx.items()}
        self._write(path, P, N, U, col, C, glow, idx, panes, points)
        count = {x: sum(1 for a in points if a["kind"] == x) for x in ("engine", "light", "bay")}
        self.frame = [round(float(x), 6) for x in (*c, k)]
        return dict(name=self.name, scheme=self.scheme, frame=self.frame, detail=self.detail, triangles=sum(tris.values()) + 2 * len(panes), hull=tris[HULL] + tris[PLATE] + tris[COAT], windows=len(panes), points=count, size=[round(float(x), 3) for x in (hi - lo) * k])

    def _navigation_lamps(self, allp):
        """Port, starboard, stern and masthead lamps at the hull's own extremes."""
        half = allp[:, 0].max()
        tip = allp[allp[:, 0] > half - 0.004]
        t = tip[np.argsort(tip[:, 1])[len(tip) // 2]]
        for sx in (-1, 1):
            self.anchors.append(dict(kind="light", pos=t * V(sx, 1, 1) + V(sx * 0.001, 0, 0), dir=V(sx, 0, 0), type="nav", size=0.0022))
        for ax, sg, up, kind in ((1, 1, (0, 0.6, 0.8), "beacon"), (2, -1, (0, 0, -1), "beacon")):
            mid = allp[np.abs(allp[:, 0]) < 0.03]
            q = mid[np.argmax(mid[:, ax] * sg)]
            self.anchors.append(dict(kind="light", pos=V(0, q[1], q[2]) + V(up) * 0.0015, dir=unit(up), type=kind, size=0.0018))

    def _refined(self, c, k, engines, bays):
        """Faces in final space, split finer where an engine or bay lights them."""
        near = [(p + a["dir"] * a["radius"] * 0.8, a["radius"] * 4.2, a["radius"] * (1.0 if not self.light else self.glow_step)) for a in engines for p, _ in emitters(a)]
        near += [(a["pos"] + a["dir"] * 0.01, 0.075, 0.014 if not self.light else 0.03) for a in bays]
        # find the few faces near an emitter in one pass
        sizes = np.array([len(f[0]) for f in self.faces])
        first = np.concatenate([[0], np.cumsum(sizes)[:-1]])
        allp = (np.concatenate([f[0] for f in self.faces]) - c) * k
        mid = np.add.reduceat(allp, first) / sizes[:, None]
        spread = np.sqrt(np.maximum.reduceat(((allp - np.repeat(mid, sizes, 0)) ** 2).sum(1), first))
        close = np.zeros(len(sizes), bool)
        for s, reach, size in near:
            close |= (np.linalg.norm(mid - s, axis=1) < reach + spread * 1.2) & (spread > size * 0.55)
        for z, (raw, uv, n, mat, tint, ao) in enumerate(self.faces):
            p = allp[first[z] : first[z] + sizes[z]]
            if mat not in (HULL, PLATE, COAT) or not close[z]:
                yield p, uv, n, mat, tint, ao
                continue
            edge = max(np.linalg.norm(p - np.roll(p, 1, 0), axis=1))
            cen, fn = p.mean(0), newell(p)
            want = 9.0
            for s, reach, size in near:
                v = s - cen
                if np.linalg.norm(v) < reach + edge * 0.6 and (fn.dot(v) > 0 or n is not None):
                    want = min(want, size)
            if edge <= want * 1.5:
                yield p, uv, n, mat, tint, ao
                continue
            tt = np.broadcast_to(np.asarray(tint, float), (len(p),))
            nn = np.repeat(fn[None], len(p), 0) if n is None else n
            quads = [(0, 1, 2, 3)] if len(p) == 4 else [(a, b, d, d) for a, b, d in (tessellate_polygon([[Vector(q) for q in p]]) if len(p) > 3 else [(0, 1, 2)])]
            for q in quads:
                q = list(q)
                m = min(6, max(1, int(math.ceil(max(np.linalg.norm(p[q[0]] - p[q[1]]), np.linalg.norm(p[q[2]] - p[q[3]])) / want))))
                h = min(6, max(1, int(math.ceil(max(np.linalg.norm(p[q[1]] - p[q[2]]), np.linalg.norm(p[q[3]] - p[q[0]])) / want))))

                def lerp(a, x, y):
                    a = a[q]
                    return (a[0] * (1 - x) + a[1] * x) * (1 - y) + (a[3] * (1 - x) + a[2] * x) * y

                for j in range(h):
                    for i in range(m):
                        cs = [(i / m, j / h), ((i + 1) / m, j / h), ((i + 1) / m, (j + 1) / h), (i / m, (j + 1) / h)]
                        pp = np.array([lerp(p, *x) for x in cs])
                        keep = [z for z in range(4) if np.linalg.norm(pp[z] - pp[z - 1]) > 1e-8]
                        if len(keep) < 3:
                            continue
                        f = pp[keep]
                        uu, vv, ww = (np.array([lerp(a, *cs[z]) for z in keep]) for a in (uv, nn, tt))
                        if newell(f).dot(fn) < 0:
                            f, uu, vv, ww = f[::-1], uu[::-1], vv[::-1], ww[::-1]
                        yield f, uu, None if n is None else vv / np.maximum(np.linalg.norm(vv, axis=1, keepdims=True), 1e-9), mat, ww, ao

    def _engine_light(self, bvh, P, N, G, engines):
        """How strongly each vertex is lit by the thrusters, 0..1."""
        out = np.zeros(len(P))
        o = P + (G[:, :3] - P) + N * 0.0006
        for a, (at, share) in ((a, e) for a in engines for e in emitters(a)):
            r = a["radius"]
            for f, w in ((-0.35, 0.8), (0.5, 0.9), (1.5, 0.7), (2.8, 0.4)):
                w *= share * a["power"]
                s = at + a["dir"] * r * f
                v = s - o
                d = np.linalg.norm(v, axis=1)
                cos = np.einsum("ij,ij->i", v, N) / np.maximum(d, 1e-9)
                e = w * np.clip(cos * 0.85 + 0.15, 0, 1) * (cos > 0) / (0.35 + (d / r) ** 2)
                e *= np.clip(1 - d / (r * 9), 0, 1)
                for i in np.nonzero(e > 0.012)[0]:
                    if bvh.ray_cast(Vector(o[i]), Vector(v[i]), max(d[i] - r * 0.02, 1e-6))[0] is None:
                        out[i] += e[i]
        return 1 - np.exp(-out * 0.9)

    def _bay_light(self, bvh, P, N, G, bays):
        out = np.zeros(len(P))
        o = P + (G[:, :3] - P) + N * 0.0006
        for a in bays:
            across, h = V(a["across"]), a["height"]
            for f in (-0.3, 0.0, 0.3):
                s = a["pos"] + across * a["width"] * f + a["dir"] * h * 0.25
                v = s - o
                d = np.linalg.norm(v, axis=1)
                u = v / np.maximum(d, 1e-9)[:, None]
                e = np.clip(np.einsum("ij,ij->i", u, N), 0, 1) * np.clip(-u @ a["dir"] * 0.8 + 0.3, 0, 1) / (0.4 + (d / max(h, 0.006)) ** 2) * 0.55
                e *= np.clip(1 - d / 0.10, 0, 1)
                for i in np.nonzero(e > 0.012)[0]:
                    if bvh.ray_cast(Vector(o[i]), Vector(v[i]), max(d[i] - 0.0015, 1e-6))[0] is None:
                        out[i] += e[i]
        return 1 - np.exp(-out)

    def _occlusion(self, bvh, P, N, G, rays, dist):
        rng = np.random.default_rng(5)
        u1 = (np.arange(rays) + 0.5) / rays
        ph = np.arange(rays) * 2.399963 + rng.random()
        r = np.sqrt(u1)
        loc = np.stack([r * np.cos(ph), r * np.sin(ph), np.sqrt(1 - u1)], 1)
        out = np.ones(len(P))
        cache = {}
        # both halves of a ship are shaded alike, so one lookup serves port and starboard
        flip = np.where(G[:, :1] < 0, V(-1, 1, 1), 1.0)
        key = np.round(np.concatenate([G[:, :3] * flip * 2500, N * flip * 8], 1)).astype(int)
        for i in range(len(P)):
            if G[i, 3] == 0:
                continue
            kk = tuple(key[i])
            if kk in cache:
                out[i] = cache[kk]
                continue
            n = N[i]
            s = unit(np.cross(n, (0, 0, 1) if abs(n[2]) < 0.9 else (1, 0, 0)))
            t = np.cross(n, s)
            D = loc @ np.stack([s, t, n])
            # broad plates look past their own small fittings
            o = Vector(G[i, :3] + n * (0.0007 if G[i, 3] < 1.5 else 0.0034))
            h = 0.0
            for d in D:
                q = bvh.ray_cast(o, Vector(d), dist)[3]
                if q is not None:
                    h += 1 - (q / dist) ** 0.7
            v = 1 - h / rays
            v = 0.30 + 0.70 * min(1, v * 1.10) ** 1.15
            cache[kk] = out[i] = v
        return out

    def _write(self, path, P, N, U, col, raw, glow, idx, panes, points):
        # model (+Y forward, +Z up) to glTF (+Z forward, +Y up)
        def conv(a):
            return np.stack([-a[:, 0], a[:, 2], a[:, 1]], 1).astype(np.float32)

        bin_, views, acc, prims = bytearray(), [], [], []

        def push(arr, target, ctype, typ, mm=False):
            while len(bin_) % 4:
                bin_.append(0)
            views.append(dict(buffer=0, byteOffset=len(bin_), byteLength=arr.nbytes, target=target))
            bin_.extend(arr.tobytes())
            a = dict(bufferView=len(views) - 1, componentType=ctype, count=len(arr), type=typ)
            if mm:
                a["min"], a["max"] = arr.min(0).tolist(), arr.max(0).tolist()
            acc.append(a)
            return len(acc) - 1

        mats = []
        for m, name in ((HULL, "hull"), (PLATE, "plates"), (COAT, "accent"), (GLOW, "engine_glow"), (PLUME, "exhaust")):
            t = np.array(idx[m], np.int64)
            if not len(t):
                continue
            used, inv = np.unique(t.ravel(), return_inverse=True)
            attr = dict(
                POSITION=push(conv(P[used]), 34962, 5126, "VEC3", True),
                NORMAL=push(conv(N[used]), 34962, 5126, "VEC3"),
            )
            if m != PLUME:
                attr["TEXCOORD_0"] = push(U[used].astype(np.float32), 34962, 5126, "VEC2")
            if m in (HULL, PLATE, COAT):
                v = col[used][:, None]
                attr["COLOR_0"] = push(np.repeat(v, 3, 1).astype(np.float32), 34962, 5126, "VEC3")
                attr["TEXCOORD_1"] = push(glow[used].astype(np.float32), 34962, 5126, "VEC2")
            if m == PLUME:
                a = np.ones((len(used), 4), np.float32)
                a[:, 3] = raw[used]
                attr["COLOR_0"] = push(a, 34962, 5126, "VEC4")
            i = push(inv.reshape(-1).astype(np.uint32), 34963, 5125, "SCALAR")
            prims.append(dict(attributes=attr, indices=i, material=len(mats)))
            mats.append(name)
        scheme = SCHEMES[self.scheme]
        if panes:
            # every pane keeps its own identity: colour, lit level and a random seed
            rng = np.random.default_rng(11)
            pos = np.concatenate([p for p, _, _ in panes])
            nrm = np.repeat(np.array([-newell(p) for p, _, _ in panes]), 4, 0)
            uv = np.tile(np.array([(0, 0), (1, 0), (1, 1), (0, 1)], np.float32), (len(panes), 1))
            cols = {k: np.array(scheme[n]) ** 2.2 for k, n in ((0, "window"), (1, "window2"), (2, "hangar"))}
            rgba = np.repeat(np.array([[*(cols[ci] * lit), lit] for _, ci, lit in panes], np.float32), 4, 0)
            seed = np.repeat(np.stack([rng.random(len(panes)), [min(1.0, np.linalg.norm(p[1] - p[0]) / max(np.linalg.norm(p[3] - p[0]), 1e-6) / 4) for p, _, _ in panes]], 1), 4, 0)
            i = np.arange(len(panes), dtype=np.uint32)[:, None] * 4 + np.array([0, 2, 1, 0, 3, 2], np.uint32)
            attr = dict(
                POSITION=push(conv(pos), 34962, 5126, "VEC3", True),
                NORMAL=push(conv(nrm), 34962, 5126, "VEC3"),
                TEXCOORD_0=push(uv, 34962, 5126, "VEC2"),
                TEXCOORD_1=push(seed.astype(np.float32), 34962, 5126, "VEC2"),
                COLOR_0=push(np.clip(rgba, 0, 1), 34962, 5126, "VEC4"),
            )
            prims.append(dict(attributes=attr, indices=push(i.reshape(-1), 34963, 5125, "SCALAR"), material=len(mats)))
            mats.append("windows")
        nodes = [dict(mesh=0, name=self.name, extras=dict(scheme=self.scheme, engine=[round(x**2.2, 4) for x in self.engine_colour], bay=[round(x**2.2, 4) for x in scheme["hangar"]], detail=self.detail))]
        tally = {}
        for a in points:
            key = a["kind"] if a["kind"] != "light" else "light_" + a["type"]
            tally[key] = tally.get(key, 0) + 1
            # each point's +Z looks along the exhaust, or away from the hull
            z = a["dir"]
            y = a.get("up", V(0, 0, 1) if abs(z[2]) < 0.9 else V(0, 1, 0))
            y = unit(y - z * z.dot(y))
            q = Matrix(conv(np.array([np.cross(y, z), y, z])).T.tolist()).to_quaternion()
            q = [q.x, q.y, q.z, q.w]
            data = {b: round(float(a[b]), 5) for b in ("radius", "depth", "width", "height", "size") if b in a}
            if "across" in a:
                data["across"] = [round(float(b), 4) for b in conv(np.array([a["across"]]))[0]]
            if "core" in a:
                data["core"] = [round(float(b), 4) for b in a["core"]]
                data.update({b: round(float(a[b]), 3) for b in ("rounding", "hole", "power")})
            if "type" in a:
                data["type"] = a["type"]
            nodes.append(dict(name=f"{key}_{tally[key]:02d}", translation=[round(float(b), 5) for b in conv(np.array([a["pos"]]))[0]], rotation=[round(float(b), 5) for b in q], extras=dict(kind=a["kind"], **data)))
        doc = dict(
            asset=dict(version="2.0", generator="scripts/ships"),
            scene=0,
            scenes=[dict(nodes=list(range(len(nodes))))],
            nodes=nodes,
            meshes=[dict(primitives=prims, name=self.name)],
            materials=[dict(name=n) for n in mats],
            accessors=acc,
            bufferViews=views,
            buffers=[dict(byteLength=len(bin_))],
        )
        j = json.dumps(doc).encode()
        j += b" " * (-len(j) % 4)
        while len(bin_) % 4:
            bin_.append(0)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(j) + len(bin_)))
            f.write(struct.pack("<I4s", len(j), b"JSON") + j)
            f.write(struct.pack("<I4s", len(bin_), b"BIN\0") + bytes(bin_))
