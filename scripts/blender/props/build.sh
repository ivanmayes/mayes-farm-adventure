#!/usr/bin/env bash
# Builds the Blender game props and optimises them into public/models/props.
# Needs Python 3.13 with the bpy wheel: python3 -m pip install bpy==5.3.0
# usage: scripts/blender/props/build.sh [fish|drone ...]   (default: all)
set -euo pipefail
cd "$(dirname "$0")/../../.."
PY=${PY:-python3}
TMP=$(mktemp -d)
for name in "${@:-fish drone gear farmprops eagle snake targets fences swing mole vehicles course shooting dronekit garden molekit dens}"; do
  for n in $name; do
    "$PY" "scripts/blender/props/$n.py" "$TMP/$n.glb" "$TMP/$n-preview.png"
    npx gltf-transform optimize "$TMP/$n.glb" "public/models/props/$n.glb" --compress meshopt --simplify false \
      --join false --flatten false --instance false --palette false --texture-compress webp
    echo "preview: $TMP/$n-preview.png"
  done
done
