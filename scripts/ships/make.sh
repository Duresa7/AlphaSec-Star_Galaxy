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
BLENDER="${BLENDER:-blender}"
PY=$(command -v python3 || command -v python)
read -ra details <<<"${DETAIL:-plain}"
modules=("$@")
[ ${#modules[@]} -gt 0 ] || modules=(hammerhead thranta valor harrower terminus interdictor hutt star_guard supremacy extinction shuttle)
# only the paint schemes that these ships wear
schemes=$(for m in "${modules[@]}"; do
  # Small craft share the ship constructor with their grey shape.
  file=fleet/$m.py
  if ! grep -q 'Ship("' "$file" && [ -f "shapes/$m.py" ]; then file=shapes/$m.py; fi
  sed -nE 's/.*Ship\("[a-z_]+", "([a-z]+)".*/\1/p' "$file"
done | sort -u)
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
for c in $schemes; do
  if [ ! -f ".cache/atlas/${c}_paint_base.png" ]; then
    "$PY" atlas.py .cache/atlas "$c"
  fi
done
for d in "${details[@]}"; do
  raw=".cache/raw/$d"
  rm -rf "$raw"
  mkdir -p "$raw"
  for m in "${modules[@]}"; do
    log=".cache/$m.$d.log"
    if ! DETAIL="$d" "$BLENDER" -b -t 4 --python-exit-code 1 -P build.py -- "$raw" "$m" >"$log" 2>&1; then
      cat "$log" >&2
      exit 1
    fi
    grep "BUILT" "$log" | cut -c1-400
  done
  node pack.mjs "$raw" .cache/atlas "${OUT:-.cache/out}/$d"
done
