"""Engine test bench: one of every outlet shape on a plain block. Not a ship."""

from kit import MECH, SECOND, Ship


def build():
    s = Ship("engine_bench", "republic", seed=3, engine=(1.0, 0.93, 0.72))
    s.slab([(-0.5, -0.02), (0.5, -0.02), (0.5, 0.26), (-0.5, 0.26)], (0.10, 0, 0), (-0.10, 0, 0), bands=[(1.0, 0.003, "=G")], tiles=SECOND)
    s.box((0, 0.10, 0.10), (0.5, 0.12, 0.03), MECH)
    s.engine((-0.38, -0.08, 0), 0.055, 0.07, n=28)
    s.engine((-0.13, -0.08, 0), 0.036, 0.07, n=28, outlet=("slot", 2.4), up=(0.42, 0, 1))
    s.engine((0.14, -0.08, 0), depth=0.07, n=28, outlet=("tri", [(-0.10, -0.045), (0.07, -0.055), (0.07, 0.06)], 0.22))
    s.engine((0.38, -0.08, 0), 0.055, 0.07, n=28, hole=0.5)
    return s
