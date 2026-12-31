"""Build ship geometry inside Blender.

    blender -b --python-exit-code 1 -P build.py -- <rawDir> <ship module> [...]
"""

import importlib
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import kit  # noqa: E402

kit.DETAIL = os.environ.get("DETAIL", "plain")
out, *names = sys.argv[sys.argv.index("--") + 1 :]
os.makedirs(out, exist_ok=True)
for name in names:
    t = time.time()
    ship = importlib.import_module(f"{os.environ.get('SHIPS', 'fleet')}.{name}").build()
    # DRAFT=1 traces fewer occlusion rays, for quick shape checks
    info = ship.finish(os.path.join(out, ship.name + ".glb"), ao_rays=9 if os.environ.get("DRAFT") else 28)
    if hasattr(ship, "texture_scale"):
        info["textureScale"] = ship.texture_scale
    with open(os.path.join(out, ship.name + ".json"), "w") as f:
        json.dump(info, f)
    print("BUILT", info, f"{time.time() - t:.1f}s", flush=True)
