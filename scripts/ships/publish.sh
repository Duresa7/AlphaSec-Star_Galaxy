#!/usr/bin/env bash
# Copy built ships into the review page and take their card pictures.
#
#   bash publish.sh [ship ...]   such as republic_frigate; without names, every finished ship
set -euo pipefail
cd "$(dirname "$0")"
M=../../src/prototypes/ships/models
mkdir -p "$M"/{full,light,shape}
finished=(sith_dreadnought republic_frigate thranta_corvette hutt_cartel_cruiser interdictor_cruiser valor_cruiser)
[ $# -eq 0 ] || finished=("$@")
for s in "${finished[@]}"; do
  cp ".cache/out/full/$s.glb" "$M/full/"
  cp ".cache/out/light/$s.glb" "$M/light/"
  rm -f "$M"/{shape,earlier}/"$s.glb"
done
node stills.mjs "${finished[@]}"
"$(command -v python3 || command -v python)" - "$M" <<'PY'
import json, os, struct, sys
out = {}
for stage in ("full", "light", "shape", "earlier"):
    folder = os.path.join(sys.argv[1], stage)
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        data = open(os.path.join(folder, name), "rb").read()
        doc = json.loads(data[20 : 20 + struct.unpack("<I", data[12:16])[0]])
        tris = sum(doc["accessors"][p["indices"]]["count"] // 3 for m in doc["meshes"] for p in m["primitives"])
        out[f"{stage}/{name[:-4]}"] = dict(triangles=tris, bytes=len(data))
open(os.path.join(sys.argv[1], "stats.json"), "w", newline="\n").write(json.dumps(out, indent=2) + "\n")
PY
