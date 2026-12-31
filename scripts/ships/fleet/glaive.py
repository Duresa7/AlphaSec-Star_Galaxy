"""Sith Glaive fighter. Blade intakes below the wing roots feed a wide slot drive."""

from fleet.small import Finished, doors, hatch, radiator, vent
from shapes import glaive


def build():
    s = glaive.build(Finished)
    hatch(s, (0, -0.165, 0.095), 0.043)
    doors(s, (0, 0.132, -0.081), 0.065, 0.13, (0, 0.17, -1))
    with s.mirrored():
        radiator(s, [(0.174, -0.199, 0.0743), (0.232, -0.209, 0.0852),
                     (0.232, -0.084, 0.0852), (0.174, -0.057, 0.0743)], 5)
        vent(s, (0.047, -0.22, 0.079), 0.043, 0.089, (0, -0.28, 1))
        doors(s, (0.05, -0.094, -0.094), 0.042, 0.114)
        s.box((0.179, -0.045, -0.037), (0.082, 0.228, 0.074), "S1", taper=0.27, base=True)
        with s.at((0.179, 0.069, -0.004), x=(-1, 0, 0), y=(0, 0, 1)):
            vent(s, (0, 0, 0), 0.073, 0.059)
        s.box((0.254, -0.033, 0.026), (0.051, 0.193, 0.05), "S0", taper=0.29, base=True)
        s.lamp((0.258, 0.065, 0.062), (0, 1, 0), size=0.0032)
        s.lamp((0.318, -0.342, 0.243), size=0.0028, kind="strobe")
        s.lamp((0.119, -0.277, 0.029), (0, -1, 0), size=0.0027)
        if not s.light:
            for x in (0.125, 0.139):
                s.pipe([(x, -0.167, 0.034), (x, -0.16, 0.075),
                        (x, -0.045, 0.075), (x, -0.023, 0.047)], 0.003, tiles="RIBS")
        for y in (0.246, 0.267, 0.288):
            with s.at((0.029, y, 0.021 - (y - 0.24) * 0.36), y=(0, 1, -0.36)):
                s.box((0, 0, -0.004), (0.018, 0.009, 0.008), "METAL", tint=0.49)
    return s
