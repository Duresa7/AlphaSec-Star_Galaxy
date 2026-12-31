#!/usr/bin/env bash
# Build the background traffic independently of the fleet and its texture atlases.
set -euo pipefail
cd "$(dirname "$0")"
ships=("$@")
if (( ! ${#ships[@]} )); then
  ships=(freighter corvette transport courier patrol hauler)
fi
raw=.cache/raw/traffic
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
SHIPS=traffic DETAIL=light "${BLENDER:-blender}" -b -t 3 --python-exit-code 1 -P build.py -- "$raw" "${ships[@]}"
node traffic/pack.mjs "$raw" "${OUT:-../../public/models/traffic/v1}" "${ships[@]}"
