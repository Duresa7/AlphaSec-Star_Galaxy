"""Sith Ward troop shuttle. Reinforced wing pivots and a full-height rear ramp."""

from fleet.small import Finished, doors, hatch, radiator, vent
from shapes import ward


def ramp(s):
    with s.at((0, -0.418, -0.047), y=(0, 0, 1)):
        s.box((0, 0, -0.003), (0.18, 0.191, 0.012), "METAL", tint=0.23)
        s.box((0, 0, 0.009), (0.153, 0.169, 0.008), "P3")
        for sign in (-1, 1):
            s.box((sign * 0.076, 0, 0.012), (0.017, 0.182, 0.013), "S0")
            s.lamp((sign * 0.069, 0.087, 0.025), kind="guide", size=0.0031)
            s.tube((sign * 0.016, -0.084, 0.017), (sign * 0.073, -0.084, 0.017),
                   0.009, n=12, tiles="RIBS", cap0=True)
        for i in range(5):
            s.box((0, 0.053 - i * 0.027, 0.017), (0.117, 0.006, 0.004), "METAL", tint=0.7)


def build():
    s = ward.build(Finished)
    ramp(s)
    doors(s, (0, 0.208, -0.145), 0.074, 0.112, (0, 0.075, -1))
    with s.mirrored():
        # The sail carries a heat exchanger on each side. Heights follow the
        # tapered centre panel, clear of its leading and trailing bevels.
        radiator(s, [(0.0202, -0.148, 0.234), (0.0202, -0.034, 0.234),
                     (0.0135, 0.016, 0.362), (0.0135, -0.05, 0.362)], 9)
        s.box((0.061, -0.095, 0.121), (0.019, 0.283, 0.016), "S1", taper=0.31)
        if not s.light:
            for x in (0.086, 0.1):
                s.pipe([(x, -0.271, 0.129), (x, -0.249, 0.143), (x, -0.091, 0.139),
                        (x, -0.07, 0.125)], 0.0031, n=8)
            for y in (-0.245, -0.172, -0.098):
                s.box((0.093, y, 0.127), (0.031, 0.009, 0.017), "S1")
        doors(s, (0.079, -0.186, -0.16), 0.066, 0.144)
        s.box((0.132, 0.219, -0.085), (0.047, 0.116, 0.042), "S1", base=True)
        hatch(s, (0.169, -0.117, -0.052), 0.046, (1, 0, 0))
        vent(s, (0.211, -0.187, 0.126), 0.083, 0.122, (0, 0.054, 1))
        with s.at((0.211, 0.148, 0.034), x=(-1, 0, 0), y=(0, 0, 1)):
            vent(s, (0, 0, 0), 0.076, 0.062)
        s.tube((0.282, -0.303, 0.036), (0.282, 0.087, 0.036), 0.034, n=20,
               tiles="S0", cap0=True, capuv="HATCH")
        for y in (-0.269, -0.132, 0.017):
            s.tube((0.282, y, 0.036), (0.282, y + 0.041, 0.036), 0.039, n=20,
                   tiles="RIBS", cap0=True)
        s.lamp((0.21, 0.152, 0.069), (0, 1, 0), size=0.0035)
        s.lamp((0.21, -0.352, 0.114), size=0.0026, kind="strobe")
    s.lamp((0, -0.036, 0.429), size=0.003, kind="beacon")
    return s
