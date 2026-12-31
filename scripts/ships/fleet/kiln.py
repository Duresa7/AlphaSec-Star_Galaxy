"""Sith Kiln minelayer. Modular launch cells, a ventral bay and exposed service lines."""

import math

from fleet.small import Finished, doors, hatch, vent
from shapes import kiln


def magazine(s):
    # A central intake and six launch cells protected by an annular bumper.
    s.annulus((0, 0.206, 0), (0, 1, 0), 0.116, 0.095, n=32, kind="METAL")
    s.tube((0, 0.2, 0), (0, 0.234, 0), 0.047, 0.038, n=24, tiles="S0", capuv="GRILLE")
    for i in range(6):
        angle = math.tau * i / 6
        with s.at((0.071 * math.cos(angle), 0.204, 0.071 * math.sin(angle))):
            s.tube((0, 0, 0), (0, 0.012, 0), 0.027, 0.024, n=16, captint=0.09)
            s.annulus((0, 0.013, 0), (0, 1, 0), 0.024, 0.018, n=12 if s.light else 20, kind="METAL")
            if not s.light:
                s.tube((0, 0.012, 0), (0, 0.022, 0), 0.012, 0.005, n=12, tiles="S1")


def build():
    s = kiln.build(Finished)
    doors(s, (0, -0.056, -0.192), 0.112, 0.29)
    with s.at((0, 0.39, -0.029), x=(-1, 0, 0), y=(0, 0, 1)):
        vent(s, (0, 0, 0), 0.074, 0.031)
    hatch(s, (0, -0.134, 0.124), 0.046)
    with s.mirrored():
        with s.at((0.278, 0, -0.018)):
            magazine(s)
            if not s.light:
                for x in (-0.045, 0.045):
                    s.pipe([(x, 0.051, 0.095), (x, 0.078, 0.115), (x, 0.153, 0.115),
                            (x, 0.181, 0.1)], 0.0035, n=9)
            s.lamp((0, 0.233, 0.039), (0, 1, 0), size=0.0025)
            doors(s, (0, -0.12, -0.116), 0.073, 0.142)
            vent(s, (0, -0.003, 0.116), 0.074, 0.13)
            s.lamp((0, 0.2, 0.118), size=0.003, kind="strobe")
        vent(s, (0.064, -0.2, 0.123), 0.04, 0.097)
        with s.at((0.048, -0.37, -0.017), y=(0, 0, 1)):
            vent(s, (0, 0, 0), 0.066, 0.11)
        s.lamp((0.069, -0.37, 0.034), (0, -1, 0), size=0.003)
        s.box((0.106, 0.24, -0.021), (0.048, 0.113, 0.043), "S0", base=True)
    return s
