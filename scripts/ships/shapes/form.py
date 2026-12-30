"""Plain volumes for blocking out a ship before any surface detail."""

import math

import numpy as np

from kit import V, newell, unit

GREY = "P0"


def solid(s, rings, caps=(True, True), tint=None):
    """Flat faced volume through matching rings of points. Rings must be convex-ish."""
    rings = [np.asarray(r, float) for r in rings]
    n = len(rings[0])
    axis = rings[-1].mean(0) - rings[0].mean(0)
    for r0, r1 in zip(rings, rings[1:]):
        mid = (r0.mean(0) + r1.mean(0)) / 2
        for i in range(n):
            j = (i + 1) % n
            for f in ([r0[i], r0[j], r1[j]], [r0[i], r1[j], r1[i]]):
                f = np.array(f)
                if np.linalg.norm(np.cross(f[1] - f[0], f[2] - f[0])) < 1e-10:
                    continue
                nn = newell(f)
                out = f.mean(0) - mid
                e = (r0[j] - r0[i]) + (r1[j] - r1[i])
                # walls face away from the ring centre, judged across the edge
                side = np.cross(e, axis)
                side = side if side.dot(out) > 0 else -side
                s.add(f if nn.dot(side) >= 0 else f[::-1], s.patch_uv(GREY, 0.02, 0.02, ((0, 0), (1, 0), (1, 1))), tint=tint)
    for on, r, sg in ((caps[0], rings[0], -1), (caps[1], rings[-1], 1)):
        if on:
            q = r if newell(r).dot(axis) * sg > 0 else r[::-1]
            s.add(q, s.patch_uv(GREY, 0.02, 0.02, np.zeros((n, 2))), tint=tint)


def deck(s, outline, top, bottom, tint=None, inset=0.0, bottom_inset=0.0):
    """Plate from an outline seen from above. top and bottom are heights or f(x, y)."""
    p = np.asarray(outline, float)
    q = np.roll(p, -1, 0)
    if (p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum() < 0:
        p = p[::-1]

    def lift(f, d):
        from kit import offset_poly

        shared = tuple(i for i in range(len(p)) if abs(p[i][0]) < 1e-6 and abs(p[(i + 1) % len(p)][0]) < 1e-6)
        r = offset_poly(p, d, shared) if d else p
        return np.array([(x, y, f(x, y) if callable(f) else f) for x, y in r])

    t, b = lift(top, inset), lift(bottom, bottom_inset)
    n = len(p)
    uv = np.zeros((n, 2))
    s.add(t, s.patch_uv(GREY, 0.02, 0.02, uv), tint=tint)
    s.add(b[::-1], s.patch_uv(GREY, 0.02, 0.02, uv), tint=tint)
    for i in range(n):
        j = (i + 1) % n
        if abs(p[i][0]) < 1e-6 and abs(p[j][0]) < 1e-6:
            continue  # shared with the mirrored half
        s.add([b[i], b[j], t[j], t[i]], s.patch_uv(GREY, 0.02, 0.02, uv[:4]), tint=tint)


def slope(*rows):
    """Height by distance along the ship: straight lines through (y, z) rows."""
    ys, zs = zip(*sorted(rows))
    return lambda x, y: float(np.interp(y, ys, zs))


def bar(s, a, b, w, h, w1=None, h1=None, up=(0, 0, 1), tint=None, caps=(True, True)):
    """Straight beam from a to b with a w by h section, tapering to w1 by h1."""
    a, b = V(a), V(b)
    d = unit(b - a)
    x = unit(np.cross(d, up))
    z = np.cross(x, d)
    w1, h1 = w if w1 is None else w1, h if h1 is None else h1
    solid(s, [[c + x * i * ww / 2 + z * k * hh / 2 for i, k in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for c, ww, hh in ((a, w, h), (b, w1, h1))], caps, tint)


def oval(c, rx, rz, tilt=0.0, n=20, p=2.6):
    """Rounded box section facing along the ship, tilted about the long axis."""
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    r = (np.abs(np.cos(t)) ** p + np.abs(np.sin(t)) ** p) ** (-1 / p)
    x, z = rx * np.cos(t) * r, rz * np.sin(t) * r
    a = math.radians(tilt)
    return np.stack([c[0] + x * math.cos(a) - z * math.sin(a), np.full(n, c[1]), c[2] + x * math.sin(a) + z * math.cos(a)], 1)


def shell(s, rings, caps=(True, True), tint=None):
    """Smooth sided volume through matching rings, nose first."""
    g = np.array([np.vstack([r, r[:1]]) for r in rings])
    s.skin(g, lambda i, j: GREY, tu=4, tv=2, closed=True, tint=tint)
    for on, r, sg in ((caps[0], g[0][:-1], 1), (caps[1], g[-1][:-1], -1)):
        if on:
            q = r if newell(r)[1] * sg > 0 else r[::-1]
            s.add(q, s.patch_uv(GREY, 0.02, 0.02, np.zeros((len(q), 2))), tint=tint)


def path(*rows):
    """Smooth value along the ship through (y, value) rows."""
    from kit import smooth_interp

    ys, vs = zip(*sorted(rows))
    ys, vs = np.array(ys, float), np.array(vs, float)
    return lambda y: float(smooth_interp(np.array([np.clip(y, ys[0], ys[-1])]), ys, vs)[0])


def sheet(s, f, us, vs, thick=0.0, tint=None):
    """Smooth sheet over f(u, v), optionally with a second face `thick` below and closed rims."""
    g = np.array([[f(u, v) for u in us] for v in vs], float)
    outer = g.reshape(-1, 3).mean(0)
    side = np.cross(g[1, len(us) // 2] - g[0, len(us) // 2], g[1, len(us) // 2 + 1] - g[1, len(us) // 2 - 1])
    flip = side.dot(g[len(vs) // 2, len(us) // 2] - outer) > 0
    s.skin(g, lambda i, j: GREY, tu=4, tv=4, flip=flip, tint=tint)
    if thick:
        du, dv = np.gradient(g, axis=1), np.gradient(g, axis=0)
        n = np.cross(du, dv)
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-9)
        n *= -1 if (n[len(vs) // 2, len(us) // 2] @ (g[len(vs) // 2, len(us) // 2] - outer)) > 0 else 1
        h = g + n * thick
        s.skin(h, lambda i, j: GREY, tu=4, tv=4, flip=not flip, tint=0.5)
        for a, b in ((g[0], h[0]), (g[-1], h[-1]), (g[:, 0], h[:, 0]), (g[:, -1], h[:, -1])):
            for i in range(len(a) - 1):
                q = np.array([a[i], a[i + 1], b[i + 1], b[i]])
                if np.linalg.norm(np.cross(q[2] - q[0], q[3] - q[1])) < 1e-10:
                    continue
                out = q.mean(0) - g[len(vs) // 2, len(us) // 2]
                s.add(q if newell(q).dot(out) > 0 else q[::-1], s.patch_uv(GREY, 0.01, 0.01, np.zeros((4, 2))), tint=tint)
    return g
