#!/usr/bin/env bash
# Rebuild everything:  bash scripts/ships/make.sh [ship module ...]
# Needs Blender 5.x, Python 3 with numpy, and `npm install` in this folder.
set -euo pipefail
cd "$(dirname "$0")"
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
OUT="${OUT:-../../src/prototypes/ships/models}"
modules=("$@")
[ ${#modules[@]} -gt 0 ] || modules=(hammerhead thranta valor harrower terminus interdictor hutt)
if [ ! -f .cache/atlas/hutt_base.png ] || [ atlas.py -nt .cache/atlas/hutt_base.png ]; then
  python atlas.py .cache/atlas &
fi
rm -f .cache/failed
for m in "${modules[@]}"; do
  ("$BLENDER" -b --python-exit-code 1 -P build.py -- .cache/raw "$m" >".cache/$m.log" 2>&1 || touch .cache/failed
   grep -E "BUILT|Error|error|line " ".cache/$m.log" | cut -c1-260 || true) &
done
wait
[ ! -f .cache/failed ]
node pack.mjs .cache/raw .cache/atlas "$OUT"
