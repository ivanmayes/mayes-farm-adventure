#!/usr/bin/env bash
# Builds the Blender farm buildings into public/models/buildings, and their collision boxes into
# src/world/<name>Colliders.json. Needs Python 3.13 with the bpy wheel: python3 -m pip install bpy==5.3.0
# usage: scripts/blender/buildings/build.sh [lodge ...]   (default: all)
set -euo pipefail
cd "$(dirname "$0")/../../.."
PY=${PY:-python3}
TMP=$(mktemp -d)
for name in "${@:-lodge}"; do
  for n in $name; do
    "$PY" "scripts/blender/buildings/$n.py" "$TMP/$n.glb" "src/world/${n}Colliders.json" "$TMP/$n-preview.png"
    npx gltf-transform optimize "$TMP/$n.glb" "public/models/buildings/$n.glb" --compress meshopt --simplify false \
      --join false --flatten false --instance false --palette false --texture-compress webp
    echo "preview: $TMP/$n-preview.png"
  done
done
