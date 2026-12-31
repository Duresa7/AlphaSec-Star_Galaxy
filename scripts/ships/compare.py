"""Lay the grey shapes over the reference pictures they were measured from.

    python compare.py jobs <jobs.json> [ship ...]    cameras for shapes.mjs
    python compare.py sheet [ship ...]               output/ships/shapes/<ship>.png

The references are private study material in output/ships/references and never leave it.
shapes/cameras.json holds the camera worked out for each picture, nothing from the image.
"""

import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "../.."))
REFS, OUT, RAW, TMP = (os.path.join(ROOT, p) for p in ("output/ships/references", os.environ.get("OUT", "output/ships/shapes-latest"), os.environ.get("RAW", "scripts/ships/.cache/raw/shapes"), "scripts/ships/.cache/shapes"))


def lettering(size):
    for name in ("arial.ttf", "LiberationSans-Regular.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def basis(az, el, roll):
    a, e, r = np.radians([az, el, roll])
    back = np.array([-np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])
    right = np.cross([0, 0, 1], back)
    right /= np.linalg.norm(right)
    up = np.cross(back, right)
    return np.cos(r) * right + np.sin(r) * up, np.cos(r) * up - np.sin(r) * right, back


def views(names):
    data = json.load(open(os.path.join(HERE, "shapes/cameras.json")))
    return {n: data[n] for n in (names or data)}


def jobs(path, names):
    out = []
    for name, ship in views(names).items():
        frame = json.load(open(f"{RAW}/{ship['model']}.json"))["frame"]
        base = dict(ship=ship["model"], frame=frame, url=f"/{os.path.relpath(RAW, ROOT)}/{ship['model']}.glb".replace(os.sep, "/"))
        for v in ship["views"]:
            az, el, roll, ld, tx, ty, fov = v["cam"]
            r, u, b = basis(az, el, roll)
            (w, h), k = v["size"], min(4, max(1, round(1400 / v["size"][0])))
            cam = dict(eye=(r * tx + u * ty + b * math.exp(ld)).tolist(), right=r.tolist(), up=u.tolist(), back=b.tolist(), fov=fov, w=w * k, h=h * k)
            for mask in (False, True):
                out.append({**base, **cam, "mask": mask, "out": f"{TMP}/{name}_{v['name']}{'_mask' if mask else ''}.png"})
        for tag, az, el in (("side", 90, 0), ("top", 90, 89.9), ("front", 0, 0), ("back", 180, 0), ("bow quarter", 38, 20), ("stern quarter", 145, 18)):
            r, u, b = basis(az, el, 0)
            out.append(dict(**base, eye=(b * 9 + np.array(frame[:3])).tolist(), right=r.tolist(), up=u.tolist(), back=b.tolist(), fov=7, w=900, h=560, mask=False, out=f"{TMP}/{name}_plain_{tag}.png"))
    json.dump(out, open(path, "w"))


def sheet(names):
    os.makedirs(OUT, exist_ok=True)
    font, small = lettering(24), lettering(18)
    W, over = 760, []
    for name, ship in views(names).items():
        rows = []
        for v in ship["views"]:
            ref = Image.open(f"{REFS}/{v['file']}").convert("RGB")
            g = v.get("bright", 1.3)
            ref = ref.point([min(255, int(255 * (i / 255) ** (1 / g))) for i in range(256)] * 3)
            clay = Image.open(f"{TMP}/{name}_{v['name']}.png").convert("RGBA")
            mask = Image.open(f"{TMP}/{name}_{v['name']}_mask.png").split()[3]
            ref = ref.resize(clay.size, Image.LANCZOS)
            k = clay.width / v["size"][0]
            x0, y0, x1, y1 = np.array(v["crop"]) * k
            bb = mask.getbbox()
            x0, y0, x1, y1 = min(x0, bb[0]), min(y0, bb[1]), max(x1, bb[2]), max(y1, bb[3])
            m = 0.05 * max(x1 - x0, y1 - y0)
            box = (int(max(0, x0 - m)), int(max(0, y0 - m)), int(min(clay.width, x1 + m)), int(min(clay.height, y1 + m)))
            shot = Image.new("RGB", clay.size, (9, 10, 15))
            shot.paste(clay, (0, 0), clay.split()[3])
            s = min(W / (box[2] - box[0]), 620 / (box[3] - box[1]))
            size = (round((box[2] - box[0]) * s), round((box[3] - box[1]) * s))
            cells = [i.crop(box).resize(size, Image.LANCZOS) for i in (ref, shot, ref)]
            small_mask = mask.crop(box).resize(size, Image.LANCZOS)
            line = ImageChops.subtract(small_mask.filter(ImageFilter.MaxFilter(5)), small_mask)
            cells[2].paste((255, 70, 200), (0, 0), line)
            rows.append((v, cells))
        S = Image.new("RGB", (3 * (W + 10), 60 + sum(c[0].height + 44 for _, c in rows)), (18, 19, 24))
        d = ImageDraw.Draw(S)
        for i, t in enumerate(("Reference", "Ours, same camera", "Our outline over the reference")):
            d.text((i * (W + 10) + 10, 16), t, fill="white", font=font)
        y = 60
        for v, cells in rows:
            d.text((10, y + 4), v["title"], fill=(190, 196, 208), font=small)
            for i, c in enumerate(cells):
                S.paste(c, (i * (W + 10) + (W - c.width) // 2, y + 32))
            y += cells[0].height + 44
        S.save(f"{OUT}/{name}.png")
        over.append((ship["title"], [Image.open(f"{TMP}/{name}_plain_{t}.png") for t in ("side", "top", "front", "back", "bow quarter", "stern quarter")]))
        print(name, S.size)
    if not names:
        w, h = 480, 300
        S = Image.new("RGB", (6 * w, len(over) * (h + 34) + 10), (9, 10, 15))
        d = ImageDraw.Draw(S)
        for j, (t, ims) in enumerate(over):
            d.text((12, j * (h + 34) + 8), t, fill="white", font=font)
            for i, im in enumerate(ims):
                im = im.resize((w, h), Image.LANCZOS)
                S.paste(im, (i * w, j * (h + 34) + 34), im.split()[3])
        S.save(f"{OUT}/all_shapes.png")


if __name__ == "__main__":
    if sys.argv[1] == "jobs":
        jobs(sys.argv[2], sys.argv[3:])
    else:
        sheet(sys.argv[2:])
