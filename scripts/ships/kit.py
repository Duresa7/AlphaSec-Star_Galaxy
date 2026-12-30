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
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon

from atlas import REGIONS, SIZE, TILE

T = 0.115  # world size of one 512 px plate tile
PX = T / 512  # world size of one atlas pixel

PLATES = ("P0", "P1", "P2", "P3")
FINE = ("P1", "P2")
SMOOTH = ("P0", "P3")
ACCENT = ("A0", "A1")
SECOND = ("S0", "S1")
MECH = ("G0", "G1")

HULL, GLOW, PLUME = 0, 1, 2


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


def curve(*pts):
    """Profile function through (x, value) points."""
    p = sorted(pts)
    xs, ys = [a for a, _ in p], [b for _, b in p]
    return lambda x: smooth_interp(np.clip(x, xs[0], xs[-1]), xs, ys)


class Ship:
    def __init__(self, name, scheme, seed=1):
        self.name, self.scheme = name, scheme
        self.rng = np.random.default_rng(seed)
        self.faces = []  # (pts, uvs, normals or None, material, tint, ao)
        self.xf = np.eye(4)
        self.tint = 1.0

    # -- placement ---------------------------------------------------------

    @contextmanager
    def mirrored(self):
        """Everything built inside is also copied across the centre line."""
        start = len(self.faces)
        yield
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

    def tf(self, p):
        p = np.asarray(p, float).reshape(-1, 3)
        return p @ self.xf[:3, :3].T + self.xf[:3, 3]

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
        fw, fh = min(w / PX / rw, 1), min(h / PX / rh, 1)
        o = self.rng.random(2) * (1 - V(fw, fh))
        return self.region_uv(name, o + np.asarray(st, float) * V(fw, fh))

    # -- flat plating ------------------------------------------------------

    def plate(self, pts, tiles=PLATES, along=(0, 1, 0), cell=2, tint=None, vary=0.03):
        """Cover a planar polygon with hull tiles, cut on the tile grid."""
        p = self.tf(pts)
        if len(p) < 3:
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

    def decal(self, pts, region, up=0.0008, st=((0, 0), (1, 0), (1, 1), (0, 1)), tint=None, mat=HULL):
        p = np.array(pts, float)
        n = newell(p)
        self.add(p + n * up, self.region_uv(region, st), tint=tint, mat=mat)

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
                self.box((0, 0, 0), (w, l, h), tl, taper=self.rng.choice([0.05, 0.15, 0.3]), tint=tint)
                if self.rng.random() < stack and min(w, l) > 0.007:
                    self.box((w * self.rng.uniform(-0.15, 0.15), l * self.rng.uniform(-0.2, 0.2), h), (w * 0.5, l * self.rng.uniform(0.3, 0.6), h * self.rng.uniform(0.4, 0.9)), tl, tint=tint)
        self.xf = old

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
                self.tube(a, a + d * r * 1.1, 0.0015 * s, n=6, tint=0.7)
                self.tube(a + d * r * 1.1, a + d * r * 3.0, 0.00085 * s, n=5, tint=0.55)

    def ballgun(self, pos, up=(0, 0, 1), fwd=(0, 1, 0), s=1.0):
        """Small domed point-defence mount."""
        with self.at(pos, x=np.cross(fwd, up), z=up):
            r = 0.006 * s
            self.tube((0, 0, -0.001), (0, 0, 0.0018 * s), r * 1.2, n=8, tint=0.55)
            self.dome((0, 0, 0.0016 * s), r, n=8, m=2, tiles="METAL", tint=0.75)
            for sx in (-1, 1):
                self.tube((sx * r * 0.35, r * 0.5, r * 0.6), (sx * r * 0.35, r * 2.4, r * 1.0), 0.0007 * s, n=4, tint=0.5)

    def engine(self, pos, r, depth=None, d=(0, -1, 0), n=20, housing=1.0, shell="RIBS", plume=1.0, collar="METAL"):
        """Thruster: collar, bell, lit throat and a soft exhaust cone."""
        pos, d = V(pos), unit(d)
        depth = depth or r * 1.1
        a = pos - d * depth * housing
        self.tube(a, pos - d * depth * 0.30, r * 0.92, r * 1.06, n=n, tiles=shell, cap1=False)
        self.annulus(pos - d * depth * 0.30, d, r * 1.06, r * 1.15, n, "RIBS", 0.7, flip=True)
        self.tube(pos - d * depth * 0.30, pos, r * 1.15, r * 1.08, n=n, tiles=collar, cap1=False)
        self.annulus(pos, d, r * 1.08, r * 0.93, n, "METAL", 0.8)
        # inner wall runs from the lip to the throat, facing inward
        s = unit(np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0)))
        t = np.cross(d, s)
        c1 = pos - d * depth * 0.75
        r1 = r * 0.76
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            e0, e1 = math.cos(a0) * s + math.sin(a0) * t, math.cos(a1) * s + math.sin(a1) * t
            q = np.array([pos + e0 * r * 0.93, pos + e1 * r * 0.93, c1 + e1 * r1, c1 + e0 * r1])
            k = 0.4 / n
            uv = self.region_uv("NOZZLE", [(i * k, 0), ((i + 1) * k, 0), ((i + 1) * k, 1), (i * k, 1)])
            if newell(q).dot(e0) > 0:
                q, uv = q[::-1], uv[::-1]
            self.add(q, uv, ao=False, tint=1.0)
        ang = [2 * math.pi * i / n for i in range(n)]
        q = np.array([c1 + (math.cos(x) * s + math.sin(x) * t) * r1 for x in ang])
        uv = self.region_uv("ENGINE", [(0.5 + 0.5 * math.cos(x), 0.5 + 0.5 * math.sin(x)) for x in ang])
        if newell(q).dot(d) < 0:
            q, uv = q[::-1], uv[::-1]
        self.add(q, uv, mat=GLOW, tint=1.0, ao=False)
        if plume:
            self.plume(pos - d * depth * 0.35, d, r * 0.86, r * 1.9 * plume, n=max(12, n // 2 * 2))

    def plume(self, pos, d, r, L, n=16):
        """Soft exhaust: two nested cones that fade out, drawn as glow only."""
        pos, d = V(pos), unit(d)
        s = unit(np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0)))
        t = np.cross(d, s)
        for rr, LL, al in ((1.0, 1.0, 0.36), (0.68, 0.8, 0.62)):
            for k in range(3):
                f0, f1 = k / 3, (k + 1) / 3
                w0, w1 = r * rr * (1 - 0.55 * f0), r * rr * (1 - 0.55 * f1)
                b0, b1 = al * (1 - f0) ** 1.6, al * (1 - f1) ** 1.6
                for i in range(n):
                    a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
                    e0, e1 = math.cos(a0) * s + math.sin(a0) * t, math.cos(a1) * s + math.sin(a1) * t
                    q = [pos + d * LL * L * f0 + e0 * w0, pos + d * LL * L * f0 + e1 * w0, pos + d * LL * L * f1 + e1 * w1, pos + d * LL * L * f1 + e0 * w1]
                    self.add(q, np.zeros((4, 2)), nrm=np.array([e0, e1, e1, e0]), mat=PLUME, tint=np.array([b0, b0, b1, b1]), ao=False)

    def mast(self, p, h, r=0.0009, up=(0, 0, 1)):
        p, up = V(p), unit(up)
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
        """Scale, centre, bake occlusion into vertex colour and write a GLB."""
        solid = [f for f in self.faces if f[3] != PLUME]
        allp = np.concatenate([f[0] for f in solid])
        lo, hi = allp.min(0), allp.max(0)
        c, k = (lo + hi) / 2, hull_length / (hi - lo).max()

        P, N, U, C, G = [], [], [], [], []
        idx = {HULL: [], GLOW: [], PLUME: []}
        base = 0
        for p, uv, n, mat, tint, ao in self.faces:
            p = (p - c) * k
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
                if np.linalg.norm(w) < 1e-12:
                    continue
                idx[mat].append((base + a, base + b, base + d) if w.dot(fn) >= 0 else (base + a, base + d, base + b))
            P.append(p)
            N.append(nn)
            U.append(uv)
            t = np.broadcast_to(np.asarray(tint, float), (len(p),))
            C.append(t)
            cen = p.mean(0)
            G.append(np.concatenate([p + (cen - p) * 0.06, np.full((len(p), 1), 1.0 if ao else 0.0)], 1))
            base += len(p)
        P, N, U, C, G = map(np.concatenate, (P, N, U, C, G))

        occ = self._occlusion(P, N, G, idx[HULL] + idx[GLOW], ao_rays, ao_dist)
        # broad, soft discolouration so big hulls do not look freshly sprayed
        q = P * 9.0
        w = np.sin(q[:, 0] * 1.7 + 1.3 * np.sin(q[:, 1])) * np.sin(q[:, 1] * 1.1 + 0.7) * np.sin(q[:, 2] * 2.3 + q[:, 1] * 0.6 + 0.4)
        col = np.clip(C * occ * (1 + 0.05 * w), 0, 1)
        tris = {m: len(v) for m, v in idx.items()}
        self._write(path, P, N, U, col, C, idx)
        return dict(name=self.name, scheme=self.scheme, triangles=sum(tris.values()), hull=tris[HULL], size=[round(float(x), 3) for x in (hi - lo) * k])

    def _occlusion(self, P, N, G, tris, rays, dist):
        bvh = BVHTree.FromPolygons([Vector(p) for p in P], [tuple(int(i) for i in t) for t in tris])
        rng = np.random.default_rng(5)
        u1 = (np.arange(rays) + 0.5) / rays
        ph = np.arange(rays) * 2.399963 + rng.random()
        r = np.sqrt(u1)
        loc = np.stack([r * np.cos(ph), r * np.sin(ph), np.sqrt(1 - u1)], 1)
        out = np.ones(len(P))
        cache = {}
        key = np.round(np.concatenate([G[:, :3] * 2500, N * 8], 1)).astype(int)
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
            o = Vector(G[i, :3] + n * 0.0007)
            h = 0.0
            for d in D:
                q = bvh.ray_cast(o, Vector(d), dist)[3]
                if q is not None:
                    h += 1 - (q / dist) ** 0.7
            v = 1 - h / rays
            v = 0.30 + 0.70 * min(1, v * 1.10) ** 1.15
            cache[kk] = out[i] = v
        return out

    def _write(self, path, P, N, U, col, raw, idx):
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
        for m, name in ((HULL, "hull"), (GLOW, "engine_glow"), (PLUME, "exhaust")):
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
            if m == HULL:
                v = col[used][:, None]
                attr["COLOR_0"] = push(np.repeat(v, 3, 1).astype(np.float32), 34962, 5126, "VEC3")
            if m == PLUME:
                a = np.ones((len(used), 4), np.float32)
                a[:, 3] = raw[used]
                attr["COLOR_0"] = push(a, 34962, 5126, "VEC4")
            i = push(inv.reshape(-1).astype(np.uint32), 34963, 5125, "SCALAR")
            prims.append(dict(attributes=attr, indices=i, material=len(mats)))
            mats.append(name)
        doc = dict(
            asset=dict(version="2.0", generator="scripts/ships"),
            scene=0,
            scenes=[dict(nodes=[0])],
            nodes=[dict(mesh=0, name=self.name)],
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
