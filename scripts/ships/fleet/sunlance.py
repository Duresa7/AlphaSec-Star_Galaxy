"""Republic Sunlance strike fighter. Two recessed fans flank the centreline."""

from fleet.small import Finished, doors, hatch, intake, vent
from shapes import sunlance


def build():
    s = sunlance.build(Finished)
    with s.mirrored():
        intake(s, (0.158, 0.069, -0.026), 0.079)
        s.lamp((0.459, 0.142, -0.001), size=0.003, kind="strobe")
        s.lamp((0.164, -0.326, 0.052), size=0.0025)
        # The outer gun mounting wraps the break in the leading edge.
        s.box((0.455, 0.098, -0.039), (0.047, 0.119, 0.038), "S1", taper=0.36, base=True)
        s.box((0.455, 0.092, -0.002), (0.027, 0.085, 0.006), "A0")
        vent(s, (0.029, -0.201, 0.083), 0.036, 0.094, (0, 0.02, 1))
        # Three inset chevrons ahead of the outer hatch.
        for j in range(3):
            with s.at((0.255 + j * 0.011, -0.056 + j * 0.009, 0.058 - j * 0.0031),
                      x=(1, 0, -0.28)):
                s.box((0, 0, -0.004), (0.006, 0.055, 0.007), "S1", rot=-0.22, tint=0.48)
        with s.at((0.158, 0, -0.026)):
            doors(s, (0, -0.096, -0.079), 0.046, 0.122)
            hatch(s, (0, -0.111, 0.079), 0.028)
            if not s.light:
                for x in (0.016, 0.027):
                    s.pipe([(x, -0.259, 0.067), (x, -0.232, 0.08),
                            (x, -0.163, 0.08), (x, -0.143, 0.068)], 0.0022)
    with s.at((0, -0.36, 0.004), y=(0, 0, 1)):
        vent(s, (0, 0, 0), 0.069, 0.049)
    hatch(s, (0, -0.299, 0.065), 0.03, (0, -0.25, 1))
    doors(s, (0, 0.166, -0.051), 0.048, 0.108, (0, 0.106, -1))
    s.lamp((0, -0.354, 0.053), size=0.003, kind="beacon")
    return s
