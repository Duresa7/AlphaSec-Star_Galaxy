"""Procedural hull texture atlas shared by every fleet ship.

One generator, three paint schemes. Every ship therefore gets the same panel
density, wear and window style, and only the paint changes from side to side.

The atlas is 2048 x 2048:

  row 0      four painted hull plate tiles          P0..P3
  row 1      two accent paint tiles, two machinery  A0 A1 G0 G1
  row 2      two secondary plate tiles, hangar and small parts
  row 3      full width trim strips (these repeat along U)

Each tile border is a panel groove, so any tile can sit beside any other.
"""

import os
import struct
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np

SIZE = 2048
SS = 2  # tiles are drawn at twice their final size, then averaged down

TILE = 512
REGIONS = {
    "P0": (0, 0, 512, 512),
    "P1": (512, 0, 512, 512),
    "P2": (1024, 0, 512, 512),
    "P3": (1536, 0, 512, 512),
    "A0": (0, 512, 512, 512),
    "A1": (512, 512, 512, 512),
    "G0": (1024, 512, 512, 512),
    "G1": (1536, 512, 512, 512),
    "S0": (0, 1024, 512, 512),
    "S1": (512, 1024, 512, 512),
    "HANGAR": (1024, 1024, 512, 256),
    "INSIGNIA": (1024, 1280, 256, 256),
    "ENGINE": (1280, 1280, 256, 256),
    "METAL": (1536, 1024, 256, 256),
    "GRILLE": (1792, 1024, 256, 256),
    "HATCH": (1536, 1280, 256, 256),
    "GLASS": (1792, 1280, 256, 128),
    "HOT": (1792, 1408, 256, 128),
    "WIN": (0, 1536, 2048, 64),
    "WINB": (0, 1600, 2048, 64),
    "TRENCH": (0, 1664, 2048, 64),
    "PIPES": (0, 1728, 2048, 64),
    "VENTS": (0, 1792, 2048, 64),
    "NOZZLE": (0, 1856, 2048, 64),
    "RIBS": (0, 1920, 2048, 64),
    "LIP": (0, 1984, 2048, 32),
    "LIPA": (0, 2016, 2048, 32),
}

# Linear-ish sRGB paint values, 0..1.
SCHEMES = {
    "republic": dict(
        base=(0.93, 0.915, 0.88),
        second=(0.66, 0.665, 0.67),
        accent=(0.66, 0.155, 0.115),
        under=(0.60, 0.585, 0.56),
        metal=(0.76, 0.76, 0.76),
        mech=(0.37, 0.375, 0.395),
        grime=(0.30, 0.255, 0.21),
        window=(1.0, 0.86, 0.62),
        window2=(0.55, 0.85, 1.0),
        engine=(0.50, 0.76, 1.0),
        hangar=(0.62, 0.86, 1.0),
        seed=11,
    ),
    "sith": dict(
        base=(0.82, 0.835, 0.86),
        second=(0.56, 0.575, 0.60),
        accent=(0.60, 0.085, 0.10),
        under=(0.52, 0.53, 0.56),
        metal=(0.78, 0.79, 0.82),
        mech=(0.30, 0.31, 0.335),
        grime=(0.30, 0.31, 0.335),
        window=(0.82, 0.93, 1.0),
        window2=(0.50, 0.80, 1.0),
        engine=(1.0, 0.36, 0.13),
        hangar=(0.70, 0.88, 1.0),
        seed=23,
    ),
    "hutt": dict(
        base=(0.675, 0.49, 0.305),
        patina=(0.36, 0.50, 0.43),
        sheen=0.2,
        second=(0.50, 0.395, 0.275),
        accent=(0.485, 0.485, 0.28),
        under=(0.42, 0.325, 0.225),
        metal=(0.86, 0.72, 0.50),
        mech=(0.335, 0.29, 0.24),
        grime=(0.19, 0.165, 0.11),
        window=(1.0, 0.72, 0.30),
        window2=(0.75, 1.0, 0.40),
        engine=(1.0, 0.66, 0.20),
        hangar=(1.0, 0.74, 0.36),
        seed=37,
    ),
}

# Each ship has its own paint, so no two hulls share plate marks, wear or trim. "style"
# says how its large sheet is drawn (see draw_styled) and "coat" is its second paint.
# The Harrower wears "sith" as it is.
SCHEMES["hammerhead"] = {
    **SCHEMES["republic"],
    # kept-up ivory over grey, with brick red and a few cream replacement panels
    "base": (0.90, 0.895, 0.865),
    "second": (0.62, 0.625, 0.62),
    "grime": (0.34, 0.33, 0.315),
    "accent": (0.80, 0.475, 0.375),
    "accent2": (0.84, 0.76, 0.56),
    "metal": (0.70, 0.70, 0.68),
    "window2": (0.16, 0.50, 1.0),
    "seed": 41,
    "style": dict(blocks=(26, 120, 900, 0.90, 1.07), dashes=(75, 24, 260, 3, 9, 0.82, 1.06), across=(16, 30, 160, 4, 9, 0.86, 1.05), seams=5, covers=5, rivets=2, scratches=9, patches=4, soot=0.42, wear=0.4),
    "coat": dict(blocks=(16, 200, 1100, 0.90, 1.06), dashes=(90, 30, 300, 3, 8, 0.72, 1.10), across=(10, 30, 120, 4, 8, 0.78, 1.0), seams=3, covers=2, rivets=1, scratches=12, soot=0.5, wear=0.7, worn=-0.05, fade=0.02),
}
SCHEMES["hutt"] = {
    **SCHEMES["hutt"],
    # beaten bronze gone brown, olive where water stood, and a faded rust red for cloth and awnings
    "base": (0.86, 0.67, 0.44),
    "second": (0.52, 0.45, 0.37),
    "accent": (0.585, 0.595, 0.385),
    "accent2": (0.68, 0.385, 0.29),
    "patina": (0.50, 0.54, 0.31),
    "metal": (0.96, 0.79, 0.50),
    "grime": (0.22, 0.17, 0.12),
    "sheen": 0.34,
    "window": (1.0, 0.60, 0.20),
    "window2": (0.56, 0.86, 1.0),
    "style": dict(blocks=(10, 120, 600, 0.93, 1.06), hammer=0.55, seams=1, covers=1, rivets=9, scratches=7, soot=0.12, wear=0.9),
    "coat": dict(blocks=(10, 120, 600, 0.90, 1.06), hammer=0.55, seams=1, covers=1, rivets=6, scratches=6, soot=0.15, wear=0.8, worn=0.08, fade=0.05),
}
SCHEMES["thranta"] = {
    **SCHEMES["republic"],
    # brushed silver and grey under fresh copper-orange, kept clean by a proud crew
    "base": (0.86, 0.87, 0.87),
    "second": (0.56, 0.575, 0.585),
    "accent": (0.90, 0.54, 0.35),
    "accent2": (0.93, 0.93, 0.92),
    "metal": (0.80, 0.81, 0.83),
    "grime": (0.33, 0.30, 0.28),
    "sheen": 0.12,
    "window": (1.0, 0.47, 0.11),
    "window2": (0.62, 0.88, 1.0),
    "seed": 53,
    "style": dict(blocks=(12, 260, 1300, 0.94, 1.05), dashes=(210, 160, 900, 2, 4, 0.88, 1.10), seams=7, covers=9, rivets=8, scratches=5, soot=0.55, wear=0.45),
    "coat": dict(blocks=(10, 260, 1300, 0.94, 1.05), dashes=(230, 120, 700, 2, 5, 0.84, 1.10), seams=6, covers=5, rivets=6, scratches=8, soot=0.5, wear=0.7, worn=-0.12, fade=0.02),
}

SCHEMES["interdictor"] = {
    **SCHEMES["sith"],
    # dark brushed steel with long fore and aft grain, and pale bare metal along the rims
    "base": (0.64, 0.66, 0.695),
    "second": (0.43, 0.445, 0.47),
    "accent": (0.86, 0.885, 0.91),
    "accent2": (0.50, 0.52, 0.55),
    "metal": (0.74, 0.76, 0.80),
    "sheen": 0.34,
    "window": (0.86, 0.95, 1.0),
    "window2": (0.42, 0.80, 0.95),
    "seed": 67,
    "style": dict(blocks=(7, 500, 1800, 0.95, 1.04), dashes=(340, 300, 1600, 2, 4, 0.86, 1.12), seams=1, covers=3, rivets=1, scratches=4, soot=0.5, wear=0.5),
    "coat": dict(blocks=(14, 120, 600, 0.90, 1.05), dashes=(120, 60, 300, 2, 5, 0.80, 1.08), across=(40, 40, 160, 3, 6, 0.80, 1.05), seams=3, covers=5, rivets=3, scratches=8, soot=0.6, wear=0.9, worn=0.0, fade=0.03),
}

SCHEMES["valor"] = {
    **SCHEMES["republic"],
    # clean ivory in small square panels, dull red hems and dark working decks
    "base": (0.90, 0.88, 0.835),
    "second": (0.46, 0.475, 0.50),
    "accent": (0.70, 0.425, 0.38),
    "accent2": (0.72, 0.725, 0.735),
    "metal": (0.66, 0.68, 0.71),
    "mech": (0.31, 0.32, 0.345),
    "grime": (0.34, 0.31, 0.28),
    "window": (0.26, 0.74, 1.0),
    "window2": (1.0, 0.84, 0.56),
    "hangar": (0.60, 0.88, 1.0),
    "seed": 73,
    "style": dict(blocks=(90, 50, 300, 0.955, 1.03), dashes=(70, 200, 900, 2, 3, 0.86, 1.05), across=(70, 200, 900, 2, 3, 0.86, 1.05), seams=8, covers=7, rivets=0, scratches=3, soot=0.40, wear=0.35),
    "coat": dict(blocks=(60, 50, 300, 0.93, 1.04), dashes=(50, 160, 700, 2, 3, 0.84, 1.04), across=(50, 160, 700, 2, 3, 0.84, 1.04), seams=6, covers=4, rivets=0, scratches=5, soot=0.45, wear=0.6, worn=-0.10, fade=0.02),
}

SCHEMES["terminus"] = {
    **SCHEMES["sith"],
    # flat gunmetal in broad mismatched rectangles, with paler armour round the bridge
    "base": (0.715, 0.725, 0.73),
    "second": (0.46, 0.475, 0.49),
    "accent": (0.87, 0.875, 0.865),
    "accent2": (0.56, 0.575, 0.59),
    "metal": (0.68, 0.70, 0.72),
    "mech": (0.27, 0.28, 0.30),
    "grime": (0.25, 0.25, 0.25),
    "sheen": 0.08,
    "window": (0.90, 0.97, 1.0),
    "window2": (0.36, 0.72, 1.0),
    "engine": (0.52, 0.78, 1.0),
    "seed": 79,
    "style": dict(blocks=(40, 200, 800, 0.925, 1.05), across=(16, 60, 260, 4, 8, 0.86, 1.05), seams=7, covers=5, rivets=0, scratches=4, soot=0.32, wear=0.5),
    "coat": dict(blocks=(26, 200, 800, 0.94, 1.04), across=(12, 60, 260, 4, 8, 0.88, 1.04), seams=5, covers=3, rivets=0, scratches=4, soot=0.30, wear=0.55, worn=-0.05, fade=0.02),
}


# Small craft have few service panels per metre. "accent" is their second large coat: the red
# of the Star Guard's wings, the near black of the Imperial wing panels. "accent2" is
# its yellow trim, "glass" the canopy and "ember" the small working lights.
for name, side, seed, look in (
    ("starguard", "republic", 101, dict(base=(0.985, 0.98, 0.955), second=(0.60, 0.52, 0.45), accent=(0.78, 0.13, 0.10), accent2=(0.93, 0.70, 0.10), glass=(0.13, 0.18, 0.24), metal=(0.72, 0.68, 0.63))),
    ("supremacy", "sith", 103, dict(base=(0.80, 0.83, 0.875), second=(0.44, 0.46, 0.50), accent=(0.165, 0.17, 0.18), glass=(0.10, 0.17, 0.24))),
    ("extinction", "sith", 107, dict(base=(0.74, 0.765, 0.81), second=(0.40, 0.42, 0.455), accent=(0.175, 0.185, 0.20), glass=(0.045, 0.06, 0.09))),
    ("shuttle", "sith", 109, dict(base=(0.84, 0.845, 0.87), second=(0.42, 0.44, 0.48), accent=(0.50, 0.53, 0.59), glass=(0.33, 0.055, 0.045))),
):
    wear = {"starguard": 0.38, "supremacy": 0.5, "extinction": 0.75, "shuttle": 0.65}[name]
    finish = dict(blocks=(12, 260, 1300, 0.93, 1.05), dashes=(45, 80, 600, 3, 9, 0.84, 1.08), seams=4, covers=3, rivets=4, scratches=8, wear=wear, soot=0.5 if side == "sith" else 0.25)
    SCHEMES[name] = {**SCHEMES[side], **look, "seed": seed, "crest": side, "ember": (0.92, 0.045, 0.03) if side == "sith" else (1.0, 0.72, 0.25), "style": finish, "coat": dict(finish, worn=-0.30, fade=0.03, scratches=10)}


# --------------------------------------------------------------------------
# helpers


def blur(a, s):
    """Periodic gaussian blur."""
    if s <= 0:
        return a
    h, w = a.shape[:2]
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    k = np.exp(-2 * (np.pi * s) ** 2 * (fx * fx + fy * fy))
    return np.fft.irfft2(np.fft.rfft2(a) * k, s=(h, w)).astype(np.float32)


def noise(shape, rng, scale, aspect=1.0):
    """Periodic smooth noise, about zero mean and unit deviation."""
    h, w = shape
    fy = np.fft.fftfreq(h)[:, None] * scale * aspect
    fx = np.fft.rfftfreq(w)[None, :] * scale / aspect
    n = np.fft.irfft2(
        np.fft.rfft2(rng.standard_normal(shape)) * np.exp(-6 * (fx * fx + fy * fy)),
        s=shape,
    )
    return ((n - n.mean()) / (n.std() + 1e-9)).astype(np.float32)


def fbm(shape, rng, scale, octaves=5, aspect=1.0):
    out = np.zeros(shape, np.float32)
    amp = 1.0
    for _ in range(octaves):
        out += amp * noise(shape, rng, scale, aspect)
        scale /= 2.0
        amp *= 0.55
    return out / out.std()


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Tile:
    """Height, value and material masks for one region, at SS resolution."""

    def __init__(self, w, h, rng):
        self.w, self.h, self.rng = w * SS, h * SS, rng
        s = (self.h, self.w)
        self.z = np.zeros(s, np.float32)
        self.val = np.ones(s, np.float32)
        self.mech = np.zeros(s, np.float32)
        self.second = np.zeros(s, np.float32)
        self.accent = np.zeros(s, np.float32)
        self.metal = np.zeros(s, np.float32)
        self.line = np.zeros(s, np.float32)
        self.emit = np.zeros(s + (3,), np.float32)

    def rect(self, x0, y0, x1, y1, **kw):
        s = (slice(max(int(y0), 0), int(y1)), slice(max(int(x0), 0), int(x1)))
        for k, v in kw.items():
            a = getattr(self, k)
            if isinstance(v, tuple) and v[0] == "+":
                a[s] += v[1]
            elif isinstance(v, tuple) and v[0] == "*":
                a[s] *= v[1]
            else:
                a[s] = v

    def groove(self, x0, y0, x1, y1, w=3, d=2.4):
        """Outline a rectangle with a dark recessed seam."""
        for r in ((x0, y0, x1, y0 + w), (x0, y1 - w, x1, y1), (x0, y0, x0 + w, y1), (x1 - w, y0, x1, y1)):
            self.rect(*r, z=("+", -d), line=1.0)

    def disc(self, cx, cy, r, **kw):
        y, x = np.ogrid[: self.h, : self.w]
        m = (x - cx) ** 2 + (y - cy) ** 2 <= r * r
        for k, v in kw.items():
            a = getattr(self, k)
            if isinstance(v, tuple) and v[0] == "+":
                a[m] += v[1]
            else:
                a[m] = v

    def ring(self, cx, cy, r0, r1, **kw):
        y, x = np.ogrid[: self.h, : self.w]
        q = (x - cx) ** 2 + (y - cy) ** 2
        m = (q <= r1 * r1) & (q >= r0 * r0)
        for k, v in kw.items():
            a = getattr(self, k)
            a[m] = a[m] + v[1] if isinstance(v, tuple) and v[0] == "+" else v


def split(rng, x0, y0, x1, y1, lo, hi, out):
    """Recursive guillotine split into panel rectangles."""
    w, h = x1 - x0, y1 - y0
    if (w <= hi and h <= hi and rng.random() < 0.72) or (w < 2 * lo and h < 2 * lo):
        out.append((x0, y0, x1, y1))
        return
    if (w > h * rng.uniform(0.75, 1.35) and w >= 2 * lo) or h < 2 * lo:
        c = int(round((x0 + rng.uniform(lo, w - lo)) / 8) * 8)
        c = min(max(c, x0 + lo), x1 - lo)
        split(rng, x0, y0, c, y1, lo, hi, out)
        split(rng, c, y0, x1, y1, lo, hi, out)
    else:
        c = int(round((y0 + rng.uniform(lo, h - lo)) / 8) * 8)
        c = min(max(c, y0 + lo), y1 - lo)
        split(rng, x0, y0, x1, c, lo, hi, out)
        split(rng, x0, c, x1, y1, lo, hi, out)


# --------------------------------------------------------------------------
# region drawing


def draw_plates(t, lo, hi, clutter, paint=None):
    """Painted armour: seams, plates of slightly different height, small fittings."""
    rng = t.rng
    out = []
    split(rng, 0, 0, t.w, t.h, lo, hi, out)
    for x0, y0, x1, y1 in out:
        dz = rng.choice([0, 0, 0, 1.2, 2.2, -1.2])
        v = 1 + rng.normal(0, 0.03)
        t.rect(x0, y0, x1, y1, z=("+", dz), val=("*", v))
        if rng.random() < 0.07:
            t.rect(x0, y0, x1, y1, second=0.5)
        t.groove(x0, y0, x1, y1, w=2, d=2.6)
        w, h = x1 - x0, y1 - y0
        # rivet lines
        if min(w, h) > 90 and rng.random() < 0.35:
            for x in range(int(x0) + 14, int(x1) - 10, 16):
                t.rect(x, y0 + 9, x + 4, y0 + 13, z=("+", 1.4))
                t.rect(x, y1 - 13, x + 4, y1 - 9, z=("+", 1.4))
        # inner frame, like an access panel
        if min(w, h) > 60 and rng.random() < 0.3:
            i = int(rng.integers(10, 18))
            t.groove(x0 + i, y0 + i, x1 - i, y1 - i, w=2, d=1.6)
        # louvre
        if min(w, h) > 54 and rng.random() < 0.13:
            cw, ch = min(w - 24, 84), min(h - 24, 56)
            ax, ay = x0 + 12, y0 + 12
            t.rect(ax, ay, ax + cw, ay + ch, z=("+", -3), mech=0.75)
            for y in range(int(ay) + 3, int(ay + ch) - 4, 9):
                t.rect(ax + 3, y, ax + cw - 3, y + 4, z=("+", 4), mech=0.35)
    # raised fittings
    for _ in range(clutter):
        w = int(rng.choice([10, 14, 20, 28, 40, 60, 90]))
        h = int(rng.choice([8, 10, 14, 18, 26]))
        if rng.random() < 0.5:
            w, h = h, w
        x = int(rng.integers(8, t.w - w - 8))
        y = int(rng.integers(8, t.h - h - 8))
        z = rng.uniform(2.0, 5.0)
        kind = rng.random()
        t.rect(x - 1, y - 1, x + w + 1, y + h + 1, line=("+", 0.45))
        if kind < 0.72:
            t.rect(x, y, x + w, y + h, z=("+", z), val=("*", rng.uniform(0.93, 1.07)), line=0)
            if w > 24 and h > 12:
                t.rect(x + 4, y + 4, x + w - 4, y + h - 4, z=("+", 1.2))
        elif kind < 0.86:
            t.rect(x, y, x + w, y + h, z=("+", -3.0), mech=0.85, line=0)
            if w > 14 and h > 10:
                t.rect(x + 3, y + 3, x + w // 2, y + h - 3, z=("+", 3.5))
        else:
            t.rect(x, y, x + w, y + h, z=("+", z), second=0.6, line=0)
    # round ports
    for _ in range(int(clutter / 26)):
        r = int(rng.integers(8, 20))
        cx, cy = rng.integers(r + 10, t.w - r - 10, 2)
        t.ring(cx, cy, r, r + 3, z=("+", -2.5), line=1.0)
        t.disc(cx, cy, r * 0.55, z=("+", 2.0))
    t.groove(0, 0, t.w, t.h, w=2, d=2.6)
    if paint == "accent":
        t.accent[:] = 1.0


def draw_mech(t, n, lights, rngcol):
    """Exposed machinery: stacked blocks, conduit, tanks and a few lit ports."""
    rng = t.rng
    t.mech[:] = 1.0
    t.z[:] = -6
    t.val[:] = 0.62
    for i in range(n):
        f = 1 - 0.72 * i / n
        w = int(rng.uniform(16, 170) * f + 8)
        h = int(rng.uniform(12, 120) * f + 6)
        x, y = int(rng.integers(-20, t.w - 4)), int(rng.integers(-20, t.h - 4))
        z = rng.uniform(-6, 7)
        v = rng.uniform(0.62, 1.35)
        x1, y1 = min(x + w, t.w), min(y + h, t.h)
        x, y = max(x, 0), max(y, 0)
        if x1 - x < 6 or y1 - y < 6:
            continue
        t.rect(x, y, x1, y1, z=z, val=v, line=0)
        t.groove(x, y, x1, y1, w=2, d=1.8)
        k = rng.random()
        if k < 0.28 and min(x1 - x, y1 - y) > 22:
            step = int(rng.choice([7, 9, 12]))
            if rng.random() < 0.5:
                for q in range(y + 5, y1 - 5, step):
                    t.rect(x + 4, q, x1 - 4, q + step // 2, z=("+", 2.4))
            else:
                for q in range(x + 5, x1 - 5, step):
                    t.rect(q, y + 4, q + step // 2, y1 - 4, z=("+", 2.4))
        elif k < 0.40 and min(x1 - x, y1 - y) > 30:
            r = min(x1 - x, y1 - y) // 2 - 6
            cx, cy = (x + x1) // 2, (y + y1) // 2
            t.disc(cx, cy, r, z=("+", 2.5))
            t.ring(cx, cy, r * 0.5, r * 0.62, z=("+", -2.5), line=1.0)
        elif k < 0.48:
            t.rect(x + 3, y + 3, x1 - 3, y1 - 3, second=0.6)
    # conduit
    for _ in range(max(4, n // 26)):
        r = int(rng.integers(3, 8))
        horiz = rng.random() < 0.5
        L = t.w if horiz else t.h
        a = int(rng.integers(0, L * 0.6))
        b = int(a + rng.uniform(0.2, 0.7) * L)
        c = int(rng.integers(12, (t.h if horiz else t.w) - 12))
        for d in range(-r, r + 1):
            z = 5 + np.sqrt(max(r * r - d * d, 0)) * 1.1
            if horiz:
                t.rect(a, c + d, min(b, L), c + d + 1, z=z, val=1.15, line=0)
            else:
                t.rect(c + d, a, c + d + 1, min(b, L), z=z, val=1.15, line=0)
    for _ in range(lights):
        x, y = int(rng.integers(10, t.w - 20)) & ~3, int(rng.integers(10, t.h - 20)) & ~3
        k = int(rng.integers(1, 5))
        for q in range(k):
            if x + q * 12 + 8 < t.w - 4:
                t.rect(x + q * 12, y, x + q * 12 + 8, y + 4, emit=np.array(rngcol) * rng.uniform(0.5, 1), z=("+", -1))


def draw_windows(t, rows, density, c1, c2, mix):
    """A deck band: dark recess with rows of small lit windows between ribs."""
    rng = t.rng
    draw_mech(t, 420, 0, c1)
    H = t.h
    t.val *= 0.8
    for r in rows:
        y0, h = r
        t.rect(0, y0 - 6, t.w, y0 + h + 6, z=-3, val=0.75, line=0, mech=1.0)
        t.rect(0, y0 - 8, t.w, y0 - 5, z=3, val=1.2)
        t.rect(0, y0 + h + 5, t.w, y0 + h + 8, z=3, val=1.2)
        x = 8
        while x < t.w - 20:
            run = int(rng.integers(3, 14))
            on = rng.random() < density
            col = np.array(c2 if rng.random() < mix else c1, np.float32)
            b = rng.uniform(0.55, 1.0)
            ww = int(rng.choice([8, 8, 12, 20]))
            for _ in range(run):
                if x + ww > t.w - 8:
                    break
                lit = on and rng.random() < 0.88
                t.rect(x, y0, x + ww, y0 + h, z=-5, val=0.35)
                if lit:
                    t.rect(x, y0, x + ww, y0 + h, emit=col * b * rng.uniform(0.75, 1.0))
                x += ww + 8
            x += int(rng.integers(8, 44)) & ~3
    # structural ribs
    x = 0
    while x < t.w:
        w = int(rng.choice([8, 12, 20]))
        t.rect(x, 0, x + w, H, z=5, val=1.1, line=0, emit=0)
        t.groove(x, 0, x + w, H, w=2, d=2)
        x += int(rng.integers(130, 420))
    t.rect(0, 0, t.w, 5, z=6, val=1.1, emit=0)
    t.rect(0, H - 5, t.w, H, z=6, val=1.1, emit=0)


def draw_hangar(t, col):
    """Lit bay seen through its opening: bright deck, dark gantries, parked craft."""
    rng = t.rng
    col = np.array(col, np.float32)
    H, W = t.h, t.w
    y = np.linspace(0, 1, H)[:, None]
    t.mech[:] = 0.7
    glow = 0.30 + 0.55 * np.exp(-((y - 0.62) / 0.22) ** 2)
    t.emit[:] = (glow * np.ones((1, W)))[..., None] * col * 0.85
    for x in range(0, W, 64):
        t.rect(x, 0, x + 10, int(H * 0.62), z=4, emit=col * 0.16)
    t.rect(0, 0, W, int(H * 0.10), z=5, emit=col * 0.07)
    for x in range(24, W - 60, 96):
        t.rect(x, int(H * 0.14), x + 56, int(H * 0.19), emit=np.minimum(col * 1.25, 1))
        t.rect(x, int(H * 0.42), x + 40, int(H * 0.46), emit=col * 0.2)
    t.rect(0, int(H * 0.60), W, int(H * 0.635), emit=col * 0.25, z=2)
    for x in range(60, W - 120, 170):  # parked fighters, seen as silhouettes
        cx, cy = x + int(rng.integers(0, 50)), int(H * 0.76)
        t.rect(cx, cy, cx + 74, cy + 12, emit=col * 0.10, z=4)
        t.rect(cx + 26, cy - 16, cx + 48, cy + 22, emit=col * 0.12, z=6)
    t.rect(0, int(H * 0.92), W, H, emit=col * 0.10, z=5)
    f = 12
    for r in ((0, 0, W, f), (0, H - f, W, H), (0, 0, f, H), (W - f, 0, W, H)):
        t.rect(*r, z=9, emit=0, mech=1.0, val=1.0)


def draw_strip(t, kind, scheme):
    rng = t.rng
    H, W = t.h, t.w
    if kind == "WIN":
        draw_windows(t, [(36, 12), (76, 12)], 0.72, scheme["window"], scheme["window2"], 0.14)
    elif kind == "WINB":
        draw_windows(t, [(56, 12)], 0.5, scheme["window"], scheme["window2"], 0.22)
    elif kind == "TRENCH":
        draw_mech(t, 620, 26, scheme["window"])
    elif kind == "PIPES":
        draw_mech(t, 160, 0, scheme["window"])
        y = 6
        while y < H - 14:
            r = int(rng.integers(4, 11))
            for d in range(2 * r):
                k = (d - r + 0.5) / r
                t.rect(0, y + d, W, y + d + 1, z=7 * np.sqrt(max(1 - k * k, 0)), val=rng.uniform(0.98, 1.02) * (1.1 if r > 6 else 0.85), line=0)
            y += 2 * r + int(rng.integers(3, 8))
        x = 30
        while x < W - 40:
            t.rect(x, 0, x + int(rng.integers(8, 26)), H, z=9, val=1.05)
            x += int(rng.integers(90, 330))
    elif kind == "VENTS":
        t.mech[:] = 1.0
        t.z[:] = -5
        t.val[:] = 0.5
        for x in range(0, W, 16):
            t.rect(x, 10, x + 7, H - 10, z=5, val=1.05)
        x = 0
        while x < W:
            t.rect(x, 0, x + 22, H, z=8, val=1.15)
            t.groove(x, 0, x + 22, H, w=2)
            x += int(rng.choice([160, 192, 256, 320]))
        t.rect(0, 0, W, 10, z=8, val=1.15)
        t.rect(0, H - 10, W, H, z=8, val=1.15)
    elif kind == "NOZZLE":
        # top edge = nozzle lip, bottom edge = throat
        t.mech[:] = 1.0
        for x in range(0, W, 32):
            t.rect(x, 0, x + 20, H, z=4, val=1.2)
        for y in (0, 44, 84):
            t.rect(0, y, W, y + 10, z=7, val=1.3)
        y = np.linspace(0, 1, H)[:, None]
        g = (np.clip((y - 0.10) / 0.62, 0, 1) ** 1.7) * (y < 0.75) * np.ones((1, W))
        g *= np.where(t.z > 6, 0.5, np.where(t.z > 3, 0.8, 1.0))
        t.val += g * 0.8  # lit by the live engine glow, so nothing is painted in here
    elif kind == "RIBS":
        t.mech[:] = 0.8
        for x in range(0, W, 48):
            t.rect(x, 0, x + 30, H, z=5, val=1.1)
            t.groove(x, 0, x + 30, H, w=2)
        for y in (18, H - 26):
            t.rect(0, y, W, y + 8, z=8, val=1.15)
    elif kind in ("LIP", "LIPA"):
        x = 0
        while x < W:
            w = int(rng.integers(50, 260))
            t.rect(x, 0, x + w, H, val=1 + rng.normal(0, 0.05), z=rng.choice([0, 0, 1.5]))
            t.rect(x, 0, x + 2, H, z=("+", -2.5), line=1)
            if rng.random() < 0.3:
                t.rect(x + 12, 18, x + min(w - 8, 60), 34, z=("+", -3), mech=0.9)
            x += w
        if kind == "LIPA":
            t.accent[:] = 1


def draw_small(t, kind, scheme, name):
    rng = t.rng
    H, W = t.h, t.w
    if kind == "METAL":
        t.mech[:] = 0.55
        t.metal[:] = 0.25
        for y in range(0, H, 64):
            t.rect(0, y, W, y + 2, z=("+", -2), line=0.7)
        for x in (0, W // 3, 2 * W // 3):
            t.rect(x, 0, x + 2, H, z=("+", -2), line=0.7)
    elif kind == "GRILLE":
        t.mech[:] = 1.0
        t.val[:] = 0.45
        t.z[:] = -5
        for x in range(0, W, 22):
            t.rect(x, 0, x + 6, H, z=4, val=1.2)
        for y in range(0, H, 44):
            t.rect(0, y, W, y + 6, z=5, val=1.25)
    elif kind == "HATCH":
        c = W // 2
        t.groove(6, 6, W - 6, H - 6, w=4)
        t.ring(c, c, 190, 200, z=("+", -4), line=1.0)
        t.ring(c, c, 150, 188, z=("+", 3))
        t.disc(c, c, 120, z=("+", 2), second=1.0)
        t.ring(c, c, 116, 122, z=("+", -4), line=1.0)
        for k in range(12):
            a = k * np.pi / 6
            t.disc(c + 169 * np.cos(a), c + 169 * np.sin(a), 9, z=("+", 3))
        t.rect(c - 80, c - 9, c + 80, c + 9, z=("+", 5))
        t.rect(c - 9, c - 80, c + 9, c + 80, z=("+", 5))
    elif kind == "GLASS":
        # bridge viewport strip
        t.mech[:] = 1.0
        t.val[:] = 0.8
        col = np.array(scheme["window"], np.float32)
        y = np.linspace(0.62, 0.26, H)[:, None]
        t.emit[:] = (y * np.ones((1, W)))[..., None] * col
        for x in range(0, W, 32):
            t.rect(x, 0, x + 32, H, emit=("*", rng.uniform(0.45, 1.15)))
        for x in range(0, W + 1, 32):
            t.rect(x - 5, 0, x + 5, H, z=6, emit=0)
        t.rect(0, 0, W, 14, z=6, emit=0)
        t.rect(0, H - 14, W, H, z=6, emit=0)
        t.rect(0, H // 2 - 4, W, H // 2 + 4, z=6, emit=0)
    elif kind == "HOT":
        pass
    elif kind == "ENGINE":
        # glowing throat in plain white, faint injector pattern; each ship tints its own
        c = W / 2 - 0.5
        y, x = np.mgrid[0:H, 0:W]
        r = np.hypot(x - c, y - c) / (W / 2)
        a = np.arctan2(y - c, x - c)
        core = np.exp(-((r / 0.55) ** 2.4))
        rim = np.clip(1.08 - 0.55 * r, 0, 1)
        spokes = 1 - 0.16 * smoothstep(0.25, 0.8, r) * (0.5 + 0.5 * np.cos(a * 16))
        rings = 1 - 0.13 * (np.cos(r * 38) > 0.55)
        t.emit[:] = ((rim * spokes * rings * 0.6) * (1 - core) + core)[..., None]
        t.emit[r > 1.0] = 0
        t.mech[:] = 1.0
    elif kind == "INSIGNIA":
        t.groove(0, 0, W, H, w=3)
        c = W / 2 - 0.5
        y, x = np.mgrid[0:H, 0:W]
        X, Y = (x - c) / c, (y - c) / c
        r = np.hypot(X, Y)
        a = np.arctan2(Y, X)
        if name == "republic":
            m = (r < 0.86) & (r > 0.76)
            spokes = (np.abs(np.cos(a * 4)) > 0.93) & (r < 0.80) & (r > 0.30)
            wedge = (r > 0.44) & (r < 0.60)
            m |= spokes | wedge | (r < 0.24)
        elif name == "sith":
            k = np.cos(np.pi / 6) / np.cos((a % (np.pi / 3)) - np.pi / 6)
            hexr = r / k
            m = (hexr < 0.86) & (hexr > 0.73)
            m |= (np.abs(np.cos(a * 3)) > 0.965) & (r < 0.80) & (r > 0.34)
            m |= (hexr < 0.42) & (hexr > 0.30)
            m |= r < 0.12
        else:
            m = (r < 0.86) & (r > 0.77)
            e = np.hypot(X / 0.62, (Y + 0.02) / 0.34)
            m |= (e < 1) & (e > 0.74)
            m |= (np.abs(X) < 0.10) & (np.abs(Y) < 0.30)
            m |= (r < 0.77) & (r > 0.60) & (np.abs(np.cos(a * 4)) > 0.9)
        t.accent[m] = 1.0


# --------------------------------------------------------------------------
# shading


def shade(t, s, wear=1.0):
    """Turn the drawn masks into colour, height, roughness and metalness."""
    rng = t.rng
    shape = t.z.shape
    z = t.z
    rel = z - blur(z, 7)
    cavity = np.clip(-rel / 5, 0, 1)
    edge = np.clip((z - blur(z, 2.2)) / 1.4, 0, 1)
    line = blur(np.clip(t.line, 0, 1), 0.7)

    big = fbm(shape, rng, 260, 5)
    mid = fbm(shape, rng, 70, 4)
    fine = noise(shape, rng, 5)
    streak = fbm(shape, rng, 90, 3, aspect=5.0)

    base = np.array(s["base"], np.float32)
    col = np.broadcast_to(base, shape + (3,)).copy()

    def over(mask, c):
        nonlocal col
        m = np.clip(mask, 0, 1)[..., None]
        col = col * (1 - m) + np.array(c, np.float32) * m

    over(t.second, s["second"])

    # accent paint is sprayed over the hull colour and has worn through
    chip_field = mid * 0.55 + fine * 0.28 + big * 0.35
    worn = s.get("worn", 0.0)
    exposed = smoothstep(1.35 - worn, 1.6 - worn, chip_field + (edge * 1.5 + line * 0.8) * wear)
    paint = t.accent * (1 - exposed * 0.95)
    fade = 1 + s.get("fade", 0.07) * big[..., None]
    col = col * (1 - paint[..., None]) + np.array(s["accent"], np.float32) * fade * paint[..., None]

    # chips through the hull coat to undercoat, a few to bare metal
    chip = smoothstep(1.7, 1.95, mid * 0.6 + fine * 0.35 + big * 0.25 + edge * 1.25 * wear) * (1 - t.mech)
    over(chip * 0.8, s["under"])
    bare = smoothstep(2.35, 2.6, mid * 0.6 + fine * 0.4 + edge * 1.5 * wear) * (1 - t.mech * 0.5)
    over(bare * 0.9, s["metal"])

    over(t.mech, s["mech"])
    over(t.metal, s["metal"])
    # machinery picks up polished edges
    over(edge * t.mech * 0.30, s["metal"])

    v = t.val * (1 + 0.035 * big + 0.02 * fine)
    v *= 1 + 0.10 * edge * (1 - t.mech)
    v *= (1 - 0.50 * cavity) * (1 - 0.72 * line)
    col *= v[..., None]

    # oil and soot streaks run fore and aft
    grime = np.clip(smoothstep(0.7, 2.6, streak + 0.4 * big) * 0.34 * s.get("soot", 1.0) + cavity * 0.25, 0, 0.7)
    over(grime * (1 - 0.4 * t.mech), s["grime"])

    if "patina" in s:
        # verdigris gathers in seams and low spots of the bronze
        pat = smoothstep(0.75, 2.1, big * 0.8 + mid * 0.45 + cavity * 1.1 + line * 0.9)
        over(pat * 0.42 * (1 - t.accent) * (1 - 0.5 * t.mech), s["patina"])

    lit = np.clip(t.emit.max(-1), 0, 1)
    col *= (1 - 0.85 * lit)[..., None]
    col = np.clip(col, 0.012, 1)

    rough = 0.60 + 0.07 * big + 0.14 * grime - 0.05 * t.accent + 0.03 * fine
    rough = np.where(t.mech > 0.5, rough - 0.06, rough) - 0.22 * bare - 0.12 * edge * t.mech
    sheen = s.get("sheen", 0.0) * (1 - t.accent) * (1 - t.mech)
    rough = rough - 0.5 * sheen
    metal = 0.05 + sheen + 0.30 * t.mech + 0.55 * bare + 0.25 * t.metal
    occ = np.clip(1 - 0.75 * cavity - 0.35 * line, 0, 1)
    return col, z, np.clip(rough, 0.28, 0.95), np.clip(metal, 0, 0.8), occ, np.clip(t.emit, 0, 1)


def down(a, k=SS):
    h, w = a.shape[:2]
    return a.reshape(h // k, k, w // k, k, *a.shape[2:]).mean((1, 3))


def normal_from(z, strength):
    dx = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) * 0.5
    dy = (np.roll(z, -1, 0) - np.roll(z, 1, 0)) * 0.5
    n = np.stack([-dx * strength, dy * strength, np.ones_like(z)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


# Hull tiles for the full version. There the big seams are real gaps between
# plates, so these carry only hairline joints, rivets, scratches and grime.
FINE_TILES = {
    "P0": (120, 512, 14),
    "P1": (84, 320, 26),
    "P2": (66, 250, 36),
    "P3": (170, 512, 8),
    "A0": (150, 512, 8),
    "A1": (90, 380, 18),
    "S0": (84, 340, 30),
    "S1": (120, 420, 18),
}


def draw_region(name, index, fine=False):
    """Draw and shade one atlas region at full size."""
    s = SCHEMES[name]
    key, (x, y, w, h) = list(REGIONS.items())[index]
    if key == "INSIGNIA" and "crest" in s:
        s = {**s, "accent": (0.95, 0.96, 0.98), "base": s["second"]}
    if key == "A1" and "accent2" in s:  # a second, lighter accent such as replaced panels
        s = {**s, "accent": s["accent2"]}
    t = Tile(w, h, np.random.default_rng(s["seed"] * 100 + index))
    if fine:
        draw_plates(t, *FINE_TILES[key], "accent" if key[0] == "A" else None)
        if key[0] == "S":
            t.second[:] = np.where(t.second > 0, 0.6, 1.0)
    elif key == "P0":
        draw_plates(t, 56, 300, 90)
    elif key == "P1":
        draw_plates(t, 40, 190, 150)
    elif key == "P2":
        draw_plates(t, 32, 150, 230)
    elif key == "P3":
        draw_plates(t, 72, 380, 60)
    elif key == "A0":
        draw_plates(t, 72, 360, 50, "accent")
    elif key == "A1":
        draw_plates(t, 48, 220, 110, "accent")
    elif key in ("G0", "G1"):
        draw_mech(t, 900 if key == "G0" else 1300, 20, s["window"])
    elif key in ("S0", "S1"):
        draw_plates(t, 40, 220, 170 if key == "S0" else 90)
        t.second[:] = np.where(t.second > 0, 0.6, 1.0)
    elif key == "HANGAR":
        draw_hangar(t, s["hangar"])
    elif y >= 1536:
        draw_strip(t, key, s)
    else:
        draw_small(t, key, s, s.get("crest", name))
    if key == "HOT" and "ember" in s:  # small working lights
        c = np.broadcast_to(np.array(s["ember"], float), (t.h, t.w, 3))
        solid = lambda rgb: np.broadcast_to(rgb, c.shape)
        return down(c * 0.4), down(solid((0.5, 0.5, 1))), down(solid((1, 0.5, 0))), down(c)
    if key == "GLASS" and "glass" in s:
        # The laminated windscreen picks up the sky above a smoked lower edge.
        v = np.linspace(0, 1, t.h)[:, None, None]
        c = np.broadcast_to(np.array(s["glass"]) * (1.3 - 0.95 * v), (t.h, t.w, 3))
        solid = lambda rgb: np.broadcast_to(rgb, c.shape)
        return down(c), down(solid((0.5, 0.5, 1))), down(solid((1, 0.13, 0.52))), down(c * 0.28)
    c, z, r, m, o, e = shade(t, s)
    # A faint share of the hull colour is self lit, so the shadow side still reads
    # as a hull in the near black Fleet View instead of vanishing.
    fill = np.stack([blur(c[..., k], 10) for k in range(3)], -1) ** 2.2 * 0.035
    e = np.maximum(e, np.clip(fill, 0, 1) ** (1 / 2.2) * (key not in ("ENGINE", "HOT", "GLASS", "HANGAR")))
    return (
        down(c),
        down(normal_from(blur(z, 0.8), 0.55)),
        np.stack([down(o), down(r), down(m)], -1),
        down(e),
    )


def draw_paint(name):
    """Seamless weathered paint for the large plates, with no border and no grid.

    Seams are short broken hairlines, so repeats do not read as tiles. Soot runs
    along V, which the plates point fore and aft.
    """
    s = SCHEMES[name]
    rng = np.random.default_rng(s["seed"] * 100 + 77)
    t = Tile(SIZE, SIZE, rng)
    n = t.w
    k = n / 4096
    for _ in range(9):  # draw a few marks, then slide the sheet round
        for _ in range(3):  # large partial seams
            w, h = rng.uniform(300, 1500, 2) * k
            x, y = rng.uniform(20, n - 20 - w), rng.uniform(20, n - 20 - h)
            sides = [(x, y, x + w, y + 3), (x, y, x + 3, y + h), (x + w - 3, y, x + w, y + h), (x, y + h - 3, x + w, y + h)]
            for i in rng.permutation(4)[: int(rng.integers(1, 4))]:
                t.rect(*sides[i], z=("+", -2.2), line=0.8)
            if rng.random() < 0.5:
                t.rect(x, y, x + w, y + h, val=("*", rng.uniform(0.94, 1.04)))
        for _ in range(3):  # access covers
            w, h = rng.uniform(50, 190, 2) * k
            x, y = rng.uniform(20, n - 20 - w), rng.uniform(20, n - 20 - h)
            t.groove(x, y, x + w, y + h, w=2, d=2.0)
            t.rect(x + 3, y + 3, x + w - 3, y + h - 3, val=("*", rng.uniform(0.92, 1.05)))
            if rng.random() < 0.4:
                for y2 in np.arange(y + 12, y + h - 10, 11):
                    t.rect(x + 9, y2, x + w - 9, y2 + 5, z=("+", -2.5), line=0.6)
        for _ in range(2):  # rivet rows
            x, y, m = rng.uniform(20, n * 0.6), rng.uniform(20, n - 30), int(rng.integers(8, 34))
            for i in range(m):
                t.rect(x + i * 17, y, x + i * 17 + 4, y + 4, z=("+", 1.3))
        for _ in range(5):  # scratches and glancing hits
            x, y, l = rng.uniform(20, n - 60), rng.uniform(20, n * 0.8), rng.uniform(30, 260) * k
            t.rect(x, y, x + 2, y + l, val=("*", 1.16), z=("+", -0.5))
        dx, dy = (int(v) for v in rng.integers(0, n, 2))
        for f in ("z", "val", "line"):
            setattr(t, f, np.roll(getattr(t, f), (dy, dx), (0, 1)))
    c, z, r, m, o, _ = shade(t, s, wear=0.7)
    c, z, r, m, o = (down(a) for a in (c, z, r, m, o))
    nrm = normal_from(blur(z, 0.7), 0.5)
    return {"base": c, "normal": nrm * 0.5 + 0.5, "orm": down(np.stack([o, r, m], -1), 2)}


def draw_styled(name, which):
    """A ship's own seamless sheet. V runs fore and aft on the hull.

    blocks   (count, shortest, longest, darkest, lightest) areas of slightly different tone
    dashes   (count, shortest, longest, thinnest, thickest, darkest, lightest) marks along V
    across   the same, running the other way
    diagonal the same, at `angle` degrees from V
    seams, covers, rivets, scratches, patches   how many of each
    hammer   depth of a beaten surface; scales draws rows of overlapping leaves
    soot, wear, worn   grime, chipped edges, and accent paint worn through
    """
    s = SCHEMES[name]
    y = s["style"] if which == "paint" else s["coat"]
    s = {**s, "soot": y.get("soot", 1.0), "worn": y.get("worn", 0.0), "fade": y.get("fade", 0.07), "second": s.get("accent2", s["second"])}
    rng = np.random.default_rng(s["seed"] * 100 + (77 if which == "paint" else 78))
    t = Tile(SIZE, SIZE, rng)
    n = t.w

    def box(x, y0, w, h, **kw):
        """A rectangle that wraps round the edges of the sheet."""
        x, y0, w, h = int(x) % n, int(y0) % n, max(1, int(w)), max(1, int(h))
        for a0, a1 in ((x, min(x + w, n)), (0, x + w - n)):
            for b0, b1 in ((y0, min(y0 + h, n)), (0, y0 + h - n)):
                if a1 > a0 and b1 > b0:
                    t.rect(a0, b0, a1, b1, **kw)

    def frame(x, y0, w, h, sides, width, **kw):
        for i in sides:
            box(*((x, y0, w, width), (x, y0, width, h), (x + w - width, y0, width, h), (x, y0 + h - width, w, width))[i], **kw)

    count, lo, hi, dark, pale = y["blocks"]
    for _ in range(count * 3):
        w, h = np.exp(rng.uniform(np.log(lo), np.log(hi), 2))
        box(*rng.uniform(0, n, 2), w, h, val=("*", rng.uniform(dark, pale)))
    if "hammer" in y:
        t.z += y["hammer"] * (noise((n, n), rng, 34) + 0.6 * noise((n, n), rng, 17))
    for r0 in range(y.get("scales", 0)):  # rows of leaves, each lying over the next
        size = n / y["scales"]
        for c0 in range(y["scales"]):
            v, x0 = 1 + rng.normal(0, 0.045), (c0 + 0.5 * (r0 % 2)) * size
            box(x0, r0 * size, size, size, val=("*", v), z=("+", rng.uniform(-0.5, 0.5)))
            frame(x0, r0 * size, size, size, (0, 1), 5, z=("+", -2.6), line=0.8)
            box(x0 + 8, r0 * size + 6, size - 16, 5, val=("*", 1.12))
    for key, flip in (("dashes", False), ("across", True)):
        if key not in y:
            continue
        count, lo, hi, thin, thick, dark, pale = y[key]
        for _ in range(count):  # in loose groups, as if left by work crews
            cx, cy = rng.uniform(0, n, 2)
            for _ in range(int(rng.integers(2, 9))):
                l, w = np.exp(rng.uniform(np.log(lo), np.log(hi))), rng.uniform(thin, thick)
                dx, dy = rng.normal(0, 110 if not flip else 150), rng.normal(0, 150 if not flip else 110)
                v = rng.uniform(dark, 0.94) if rng.random() < 0.6 else rng.uniform(1.0, max(pale, 1.0))
                box(cx + dx, cy + dy, *((l, w) if flip else (w, l)), val=("*", v), z=("+", rng.choice([-0.7, 0.0, 0.5])))
    if "diagonal" in y:
        count, lo, hi, thin, thick, dark, pale = y["diagonal"]
        for _ in range(count):
            a = np.radians(y["angle"] * rng.choice([-1, 1]))
            l, w, (x, y0) = rng.uniform(lo, hi), rng.uniform(thin, thick), rng.uniform(0, n, 2)
            d = np.arange(0, l, 0.7)
            for e in np.arange(0, w, 0.7):
                i = ((y0 + d * np.cos(a) - e * np.sin(a)).astype(int) % n, (x + d * np.sin(a) + e * np.cos(a)).astype(int) % n)
                t.z[i] = -2.0
                t.line[i] = np.maximum(t.line[i], 0.7 if w < 5 else 0.25)
    for _ in range(y.get("patches", 0)):  # panels replaced from another ship's stores
        w, h = rng.uniform(70, 170), rng.uniform(110, 330)
        x, y0 = rng.uniform(0, n, 2)
        box(x, y0, w, h, second=0.9, z=("+", 1.4))
        frame(x - 3, y0 - 3, w + 6, h + 6, range(4), 3, z=("+", -2.0), line=0.8)
    for _ in range(y["seams"] * 6):
        w, h = rng.uniform(260, 1700, 2)
        frame(*rng.uniform(0, n, 2), w, h, rng.permutation(4)[: int(rng.integers(1, 4))], 3, z=("+", -2.2), line=0.8)
    for _ in range(y["covers"] * 6):
        w, h = rng.uniform(46, 200, 2)
        x, y0 = rng.uniform(0, n, 2)
        box(x, y0, w, h, val=("*", rng.uniform(0.90, 1.05)))
        frame(x, y0, w, h, range(4), 2, z=("+", -2.0), line=0.9)
        if rng.random() < 0.35:
            for k in np.arange(12, h - 12, 11):
                box(x + 9, y0 + k, w - 18, 5, z=("+", -2.5), line=0.6)
    for _ in range(y["rivets"] * 9):
        x, y0, up = *rng.uniform(0, n, 2), rng.random() < 0.5
        for k in range(int(rng.integers(8, 34))):
            box(x + (0 if up else k * 17), y0 + (k * 17 if up else 0), 4, 4, z=("+", 1.3))
    for _ in range(y["scratches"] * 6):
        box(*rng.uniform(0, n, 2), 2, rng.uniform(30, 260), val=("*", 1.16), z=("+", -0.5))
    if which == "coat":
        t.accent[:] = 1.0
    c, z, rough, m, o, _ = shade(t, s, wear=y["wear"])
    c, z, rough, m, o = (down(a) for a in (c, z, rough, m, o))
    nrm = normal_from(blur(z, 0.7), 0.5)
    return {"base": c, "normal": nrm * 0.5 + 0.5, "orm": down(np.stack([o, rough, m], -1), 2)}


def assemble(parts):
    maps = [np.zeros((SIZE, SIZE, 3), np.float32) for _ in range(4)]
    for (x, y, w, h), part in zip(REGIONS.values(), parts):
        for a, q in zip(maps, part):
            a[y : y + h, x : x + w] = q
    col, nrm, orm, emi = maps
    nrm /= np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-6)
    return {
        "base": col,
        "normal": nrm * 0.5 + 0.5,
        "orm": down(orm, 2),
        "emissive": down(emi, 2),
    }


def write_png(path, a):
    a = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w, c = a.shape
    raw = np.concatenate([np.zeros((h, 1), np.uint8), a.reshape(h, -1)], 1).tobytes()

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, {3: 2, 4: 6}[c], 0, 0, 0)))
        f.write(chunk(b"IDAT", zlib.compress(raw, 6)))
        f.write(chunk(b"IEND", b""))


def sheets_only(out, names):
    """Redraw just the large sheets, for tuning a ship's paint."""
    jobs = [(n, w) for n in names for w in ("paint", "coat") if w == "paint" or "coat" in SCHEMES[n]]
    with ProcessPoolExecutor(4) as pool, ThreadPoolExecutor(2) as writers:
        for (n, w), maps in zip(jobs, pool.map(draw_styled, *zip(*jobs))):
            for k, img in maps.items():
                writers.submit(write_png, os.path.join(out, f"{n}_{w}_{k}.png"), img)


def main(out, names):
    os.makedirs(out, exist_ok=True)
    with ProcessPoolExecutor(min(4, os.cpu_count() or 4)) as pool, ThreadPoolExecutor(2) as writers:
        jobs = {n: [pool.submit(draw_region, n, i) for i in range(len(REGIONS))] for n in names}
        keys = list(REGIONS)
        fine = {n: {i: pool.submit(draw_region, n, i, True) for i, k in enumerate(keys) if k in FINE_TILES} for n in names}
        sheets = {n: pool.submit(draw_styled, n, "paint") if "style" in SCHEMES[n] else pool.submit(draw_paint, n) for n in names}
        coats = {n: pool.submit(draw_styled, n, "coat") for n in names if "coat" in SCHEMES[n]}
        for n, fs in jobs.items():
            parts = [f.result() for f in fs]
            sharp = [fine[n][i].result() if i in fine[n] else q for i, q in enumerate(parts)]
            for label, group in ((n, parts), (f"{n}_full", sharp)):
                for k, img in assemble(group).items():
                    writers.submit(write_png, os.path.join(out, f"{label}_{k}.png"), img)
            for k, img in sheets[n].result().items():
                writers.submit(write_png, os.path.join(out, f"{n}_paint_{k}.png"), img)
            for k, img in (coats[n].result() if n in coats else {}).items():
                writers.submit(write_png, os.path.join(out, f"{n}_coat_{k}.png"), img)
            print("atlas", n, flush=True)


if __name__ == "__main__":
    draw = sheets_only if os.environ.get("ONLY") == "sheets" else main
    draw(sys.argv[1], sys.argv[2:] or list(SCHEMES))
