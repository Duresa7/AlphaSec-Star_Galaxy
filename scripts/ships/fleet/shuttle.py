"""Imperial assault shuttle. Pale sloping troop bays, one long engine and louvred wings."""

import math

import numpy as np

from fleet.small import Finished
from kit import V, unit
from shapes import shuttle
from shapes.shuttle import BAY, EAVE, ENGINE_Z, PLAN, SILL, on_roof, on_wing
from shapes.small import octagon


def outward(q, n):
    """The outline turned so that it faces n."""
    q = V(q)
    return q if np.cross(q[1] - q[0], q[2] - q[0]).dot(V(n)) > 0 else q[::-1]


class Shuttle(Finished):
    plates = 0.115
    busy = 0.14

    def surface(self, corners, paint="base"):
        if paint == "glass":  # the side panes are smoked, the front one is red
            self.glass(V(corners), 0.26)
        else:
            super().surface(corners, paint)

    def glazing(self, rings):
        s = self.s
        post = lambda pts, r=0.0036: s.pipe(pts, r, n=8, tiles="P3", tint=0.95)
        back, bow = rings
        post([back[i] for i in (7, 8, 9, 0, 1, 2, 3)])
        post([*bow, bow[0]])
        for i in (0, 1, 2, 3, 6, 7, 8, 9):
            post([back[i], bow[i]])
        for a, b, t in ((1, 2, 0.36), (8, 7, 0.36), (1, 2, 0.74), (8, 7, 0.74)):  # bars of the side panes
            post([back[a] + (bow[a] - back[a]) * t, back[b] + (bow[b] - back[b]) * t], 0.0028)
        for a, b in ((2, 3), (7, 6)):
            post([back[a] + (bow[a] - back[a]) * 0.36, back[b] + (bow[b] - back[b]) * 0.36], 0.0028)
        # chin grille under the bow pane
        self.slats(*outward([bow[3] + V(0, 0.0036, 0), bow[6] + V(0, 0.0036, 0), bow[5] + V(0, 0.0036, 0), bow[4] + V(0, 0.0036, 0)], (0, 1, 0)), 4, h=0.003, tint=0.8)

    def spine(self):
        """Open trench between the bays, full of machinery."""
        s = self.s
        q = [V(-0.052, -0.150, 0.046), V(0.052, -0.150, 0.046), V(0.052, 0.086, 0.046), V(-0.052, 0.086, 0.046)]
        self.surface(q, "mech")
        if not s.light:
            s.greeble(q, 70, size=(0.008, 0.026), height=(0.003, 0.016), tiles=("S0", "S1", "G0"), margin=0)
        self.surface(outward([V(-0.050, 0.081, 0.080), V(0.050, 0.081, 0.080), V(0.050, 0.079, 0.046), V(-0.050, 0.079, 0.046)], (0, -1, 0)), "shadow")
        for x in (-0.032, -0.016, 0, 0.016, 0.032):  # stubby clamps at the engine's mouth
            self.bar((x, -0.062, 0.050), (x, -0.030, 0.050), 0.010, 0.020, paint="frame")
        for x in (-0.034, 0.026):
            self.ember([V(x, 0.020, 0.0635), V(x + 0.008, 0.020, 0.0635), V(x + 0.008, 0.026, 0.0635), V(x, 0.026, 0.0635)])
        self.bar((-0.046, 0.034, 0.056), (0.046, 0.034, 0.056), 0.022, 0.014)

    def engine(self, c):
        s = self.s
        n = 36
        # polished inner drum seen through the open front of the casing
        self.rings(c, (0, 1, 0), [(-0.200, -0.070, 0.0400, 0.0400, "METAL", 1.15), (-0.072, -0.050, 0.0400, 0.0270, "METAL", 1.0), (-0.110, -0.104, 0.0415, 0.0415, "S0", 0.8)], n=n)
        self.cased(c, -0.285, -0.150, 0.0580, 8, n=n if n % 8 == 0 else 40, coat="P3", gap=0.05)
        self.rings(c, (0, 1, 0), [(-0.160, -0.128, 0.0640, 0.0640, "P3", 1.0), (-0.215, -0.198, 0.0630, 0.0630, "P3", 0.95), (-0.302, -0.284, 0.0625, 0.0625, "P3", 0.95),
                                  (-0.322, -0.300, 0.0480, 0.0580, "S0", 0.8), (-0.462, -0.320, 0.0445, 0.0450, "S0", 0.72), (-0.374, -0.368, 0.0465, 0.0465, "METAL", 0.8), (-0.422, -0.416, 0.0465, 0.0465, "METAL", 0.8)], n=n)
        s.annulus(c + V(0, -0.1278, 0), (0, 1, 0), 0.0640, 0.0400, n=n, kind="RIBS", tint=0.35)
        for a in (-0.9, 0.0, 0.9):
            e = V(math.sin(a), 0, math.cos(a))
            with s.at(c + V(0, -0.143, 0) + e * 0.0632, x=(e[2], 0, -e[0]), z=e):
                s.box((0, 0, 0), (0.014, 0.022, 0.006), "S0", tint=0.7)
            with s.at(c + V(0, -0.250, 0) + e * 0.0572, x=(e[2], 0, -e[0]), z=e):
                s.box((0, 0, 0), (0.020, 0.052, 0.005), "S1", tint=0.8)
        # bell: a heavy pale collar round a wide lit disc
        self.rings(c, (0, 1, 0), [(-0.476, -0.456, 0.0590, 0.0480, "P3", 0.95)], n=n)
        self.drive(c + V(0, -0.530, 0), 0.0510, depth=0.075, rim=0.14)
        self.clasp(c, -0.492, 0.0588, 10, (0.016, 0.022, 0.0036), tile="P3")

    def stern(self):
        """Dark bulkhead between the bays: two grilles and two small thrusters."""
        s = self.s
        y = BAY[0] + 0.0205
        n = V(0, -1, 0)
        for x in (-1, 1):
            self.surface(outward([V(0, y, 0.030), V(x * 0.066, y, 0.050), V(x * 0.264, y, -0.066), V(x * 0.268, y, -0.090), V(0, y, -0.098)], n), "shadow")
            self.slats(*outward([V(x * 0.052, y - 0.002, 0.018), V(x * 0.086, y - 0.002, 0.006), V(x * 0.092, y - 0.002, -0.078), V(x * 0.052, y - 0.002, -0.078)], n)[[0, 1, 2, 3]], 11, h=0.003, tint=0.75)
            c = V(x * 0.150, y, -0.038)
            self.surface([p + V(0, -0.004, 0) for p in outward(octagon(c, 0.024), n)], "frame")
            self.surface([p + V(0, -0.001, 0) for p in outward([V(x * 0.120, y, -0.070), V(x * 0.190, y, -0.070), V(x * 0.176, y, -0.020), V(x * 0.120, y, 0.006)], n)], "mech")
            s.engine(V(x * 0.150, -0.470, -0.038), 0.0145, depth=0.034, n=18, plume=0.7, power=0.6)
            self.bar(V(x * 0.110, y - 0.003, -0.086), V(x * 0.250, y - 0.003, -0.084), 0.008, 0.012, paint="frame")
        self.lid((0, y - 0.0005, -0.040), 0.070, 0.100, 0.006, (0, -1, 0), (0, 0, 1), tile="S1", tint=0.8)
        for x in (-1, 1):  # pipes that climb from the sill to the engine
            self.hose([(x * 0.043, y - 0.004, -0.092), (x * 0.043, y - 0.006, -0.030), (x * 0.036, y - 0.006, 0.030)], 0.0040, 0.6)

    def wing(self):
        s = self.s
        up = unit(on_wing(0, 0, 1) - on_wing(0, 0, 0))
        w = lambda r, y, z=0.0: on_wing(r, y, z)
        # hub and bent arm: two flat beams with a ribbed plate between them
        self.board([w(r, y) for r, y in ((0.030, -0.338), (0.190, -0.338), (0.190, -0.452), (0.030, -0.452))], 0.0100)
        for y in (-0.344, -0.446):
            self.bar(w(0.024, y), w(0.200, y), 0.016, 0.034, 0.016, 0.030, up=up)
        for sg in (1, -1):
            self.slats(*outward([w(r, y, sg * 0.0106) for r, y in ((0.070, -0.360), (0.070, -0.430), (0.135, -0.430), (0.135, -0.360))], up * sg), 8, h=0.003, tint=1.0)
        s.tube(w(0.012, -0.462), w(0.012, -0.328), 0.024, n=20, tiles="S0", cap0=True, tint=0.8)
        # panel: one thick plate with a raised rim, then the two louvred fields
        out = [w(r, y) for r, y in PLAN]
        self.board(out, 0.0105, paint="shadow", rim="frame")
        for sg in (1, -1):
            n = up * sg
            z = sg * 0.0107
            self.border(outward([w(r, y, z) for r, y in PLAN], n), 0.0095, 0.0040, tint=1.05)
            # the big field turns a corner: a long run ahead of the small one, then full depth
            edge = lambda r: -0.104 - (r - 0.142) * (0.164 / 0.358)
            big = [[(0.156, edge(0.156) - 0.014), (0.156, -0.250), (0.366, -0.310), (0.366, edge(0.366) - 0.014)], [(0.366, edge(0.366) - 0.014), (0.366, -0.448), (0.462, -0.448), (0.462, edge(0.462) - 0.014)]]
            small = [(0.200, -0.292), (0.200, -0.448), (0.346, -0.448), (0.346, -0.334)]
            for field, count in ((big[0], 21), (big[1], 10), (small, 15)):
                q = [w(r, y, z) for r, y in field]
                self.slats(*(q if np.cross(q[1] - q[0], q[3] - q[0]).dot(n) > 0 else (q[1], q[0], q[3], q[2])), count, h=0.0046, tint=0.62)
            self.border(outward([w(r, y, z) for r, y in ((0.187, -0.277), (0.187, -0.452), (0.359, -0.452), (0.359, -0.323))], n), 0.0070, 0.0058, tint=1.05)
            self.trace([w(0.474, edge(0.474) - 0.010, z), w(0.474, -0.452, z)], 0.010, 0.0056, n, tile="P3")
        # girder under the leading edge
        self.bar(w(0.150, -0.112, -0.004), w(0.496, -0.270, -0.004), 0.016, 0.034, 0.014, 0.030, up=up)
        for t in (0.55, 0.72):
            p = w(0.142 + 0.358 * t, -0.104 - 0.164 * t)
            self.bar(p + up * -0.018, p + up * 0.020, 0.010, 0.014, up=(0, 1, 0))
        # gun box at the tip with two windows and four barrels
        self.shell([[w(r, y, z) for y, z in ((-0.258, -0.010), (-0.272, 0.021), (-0.455, 0.021), (-0.470, 0.004), (-0.462, -0.021), (-0.272, -0.021))] for r in (0.488, 0.532)], lambda i, j: "base")
        for sg in (1, -1):
            for y in (-0.330, -0.402):
                self.inlay(outward([w(r, yy, sg * 0.0213) for r, yy in ((0.496, y - 0.026), (0.524, y - 0.026), (0.524, y + 0.026), (0.496, y + 0.026))], up * sg), rim=0.004, h=0.003, floor="GRILLE", fill=0)
        for r in (0.499, 0.521):
            for z in (-0.009, 0.009):
                self.barrel(w(r, 0, z), -0.262, -0.200, 0.0044)
        s.lamp(w(0.534, -0.360), w(1, 0) - w(0, 0), kind="strobe", size=0.0026)

    def crests(self):
        """The Empire's mark on both roofs, printed on the boarding hatch."""
        s = self.s
        n = unit(on_roof(0, 0, 1) - on_roof(0, 0, 0))
        with s.mirrored():
            at = lambda a, y, h=0.003: on_roof(a, y, h)
            hatch = [at(0.24, 0.112), at(0.98, 0.134), at(0.98, 0.060), at(0.80, 0.010), at(0.24, -0.010)]
            self.border(outward(hatch, n), 0.0040, 0.0030, tint=1.05)
            self.slats(*outward([at(0.32, 0.066), at(0.62, 0.066), at(0.62, 0.044), at(0.32, 0.044)], n), 4, h=0.004, tint=0.6)
        for sign in (-1, 1):
            m = V(sign, 1, 1)
            q = [on_roof(a, y, 0.0052) * m for a, y in ((0.70, 0.120), (0.70, 0.053), (0.945, 0.053), (0.945, 0.120))]
            nn = n * m
            q = outward(q, nn)
            s.decal(q, "INSIGNIA", up=0.0006)


def bays(f):
    s = f.s
    n = unit(on_roof(0, 0, 1) - on_roof(0, 0, 0))
    at = lambda a, y, h=0.0008: on_roof(a, y, h)
    # sunken service bay, lit from above, near the stern
    f.inlay(outward([at(0.52, -0.292), at(0.90, -0.300), at(0.90, -0.344), at(0.52, -0.334)], n), rim=0.0045, h=0.0040, floor="S1", fill=0.5)
    f.inlay(outward([at(0.30, -0.376), at(0.52, -0.376), at(0.52, -0.420), at(0.30, -0.420)], n), rim=0.0045, h=0.0040, floor="G0", fill=1)
    f.lid(at(0.72, -0.405), 0.052, 0.042, 0.0036, n, tile="P3")
    for a0, y0, a1, y1 in ((0.10, BAY[0] + 0.012, 0.10, BAY[1] - 0.012), (0.95, BAY[0] + 0.012, 0.95, BAY[1] - 0.012), (0.10, BAY[0] + 0.014, 0.95, BAY[0] + 0.014), (0.10, BAY[1] - 0.014, 0.95, BAY[1] - 0.014)):
        f.trace([at(a0, y0), at(a1, y1)], 0.0085, 0.0034, n, tile="P3", tint=1.05)
    f.trace([at(0.50, -0.030), at(0.50, -0.280)], 0.0040, 0.0024, n, tile="P3")
    f.trace([at(0.10, -0.200), at(0.95, -0.200)], 0.0040, 0.0024, n, tile="P3")
    # works behind the sill, bow face of the bay and its red lamp
    x = SILL[0] - 0.0128
    q = outward([V(x, BAY[0] + 0.040, -0.0660), V(x, BAY[1] - 0.060, -0.0660), V(x, BAY[1] - 0.060, -0.0805), V(x, BAY[0] + 0.040, -0.0805)], (1, 0, 0))
    if not s.light:
        s.greeble(q, 60, size=(0.004, 0.022), height=(0.002, 0.007), tiles=("S0", "G0", "METAL"), margin=0)
    y = BAY[1] - 0.0335
    f.inlay(outward([V(0.106, y, -0.012), V(0.176, y, -0.048), V(0.176, y, -0.062), V(0.106, y, -0.062)], (0, 1, 0)), rim=0.004, h=0.004, floor="G1", fill=1)
    f.ember(outward([V(0.104, y + 0.005, 0.014), V(0.136, y + 0.005, -0.004), V(0.130, y + 0.005, -0.016), V(0.104, y + 0.005, -0.012)], (0, 1, 0)))
    s.lamp((0.118, y + 0.010, -0.004), (0, 1, 0), size=0.0030, kind="beacon")
    for x in (0.196, 0.224):  # warheads
        f.rings((x, 0, -0.082), (0, 1, 0), [(0.100, 0.112, 0.0140, 0.0140, "METAL", 0.7), (0.168, 0.176, 0.0140, 0.0140, "METAL", 0.7), (0.196, 0.207, 0.0136, 0.0136, "P3", 0.9)], n=14)
    f.barrel((0.291, 0, -0.062), 0.186, 0.256, 0.0028)
    f.barrel((0.291, 0, -0.078), 0.186, 0.256, 0.0028)
    f.lid((0.288, 0.158, -0.0545), 0.020, 0.050, 0.003, tile="P3")
    # landing gear doors
    for yy in (0.020, -0.300):
        f.lid((0.170, yy, -0.0952), 0.060, 0.110, 0.004, (0, 0, -1), tile="P3", tint=0.7)


def nose(f):
    s = f.s
    f.inlay([V(-0.028, 0.196, 0.0835), V(0.028, 0.196, 0.0835), V(0.028, 0.262, 0.0725), V(-0.028, 0.262, 0.0725)], rim=0.005, h=0.0045, floor="G0", fill=1.4)
    for x in (-0.022, 0, 0.022):
        f.lid((x, 0.332, 0.0560), 0.0185, 0.066, 0.0030, (0, 0.30, 1), tile="P3")
    f.lid((0, 0.120, 0.0830), 0.060, 0.060, 0.0030, (0, -0.09, 1), tile="P3")
    with s.mirrored():
        f.lid((0.0875, 0.240, 0.004), 0.040, 0.070, 0.0030, (1, 0, 0.10), tile="P3")
        f.lid((0.0868, 0.330, -0.036), 0.014, 0.034, 0.0030, (1, 0.08, -0.1), tile="S1", tint=0.8)
        f.hatch((0.0880, 0.180, -0.008), 0.012, (1, 0, 0.05))
        for y in (0.392, 0.408):  # round lamps under the side pane
            f.rings((0.0700 - (y - 0.39) * 0.28, y, -0.0465), (1, 0.3, -0.1), [(-0.004, 0.0030, 0.0050, 0.0045, "METAL", 1.1)], n=12)
        f.lid((0.158, 0.186, -0.0385), 0.026, 0.060, 0.003, (0.15, 0.1, 1), tile="P3")
        s.lamp((0.020, 0.482, -0.047), (0, 1, 0), size=0.0022)


def build():
    s = shuttle.build(Shuttle)
    f = Shuttle(s)
    nose(f)
    with s.mirrored():
        bays(f)
        s.lamp((EAVE[0] + 0.006, BAY[0] - 0.002, -0.066), (0, -1, 0), size=0.0026)
    s.lamp((0, -0.500, ENGINE_Z + 0.066), size=0.0028, kind="beacon")
    return s
