#!/usr/bin/env bash
# Build ships into scripts/ships/.cache/out/<detail>:
#
#   bash scripts/ships/make.sh [ship module ...]
#   DETAIL="full light plain" versions to build, one or several (default plain)
#   OUT=<folder>              write <folder>/<detail> instead
#
# Needs Blender 5.x, Python 3 with numpy, and `npm install` in this folder.
set -euo pipefail
cd "$(dirname "$0")"
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
read -ra details <<<"${DETAIL:-plain}"
modules=("$@")
[ ${#modules[@]} -gt 0 ] || modules=(hammerhead thranta valor harrower terminus interdictor hutt)
# only the paint schemes that these ships wear
schemes=$(for m in "${modules[@]}"; do sed -nE 's/.*Ship\("[a-z_]+", "([a-z]+)".*/\1/p' "fleet/$m.py"; done | sort -u)
for c in $schemes; do
  if [ ! -f ".cache/atlas/${c}_paint_base.png" ] || [ atlas.py -nt ".cache/atlas/${c}_paint_base.png" ]; then
    python atlas.py .cache/atlas "$c" &
  fi
done
for d in "${details[@]}"; do
  raw=".cache/raw/$d"
  rm -rf "$raw"
  mkdir -p "$raw"
  for m in "${modules[@]}"; do
    log=".cache/$m.$d.log"
    (DETAIL="$d" "$BLENDER" -b --python-exit-code 1 -P build.py -- "$raw" "$m" >"$log" 2>&1 || touch "$raw/failed"
     grep -E "BUILT|Error|error|line " "$log" | cut -c1-400 || true) &
  done
done
wait
for d in "${details[@]}"; do
  [ ! -f ".cache/raw/$d/failed" ]
  node pack.mjs ".cache/raw/$d" .cache/atlas "${OUT:-.cache/out}/$d" &
done
wait
