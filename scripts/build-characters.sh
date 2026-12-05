#!/usr/bin/env bash
# Builds public/models/characters/cora.glb with headless Blender + MPFB 2 (both free).
# First run sets up .cache/ (about 450 MB): a Python venv with Blender's bpy module, and MPFB 2.
# Needs Python 3.13 (bpy 5.3 wheels are built for it): `brew install python@3.13` on a Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
CACHE=.cache/characters
PY=${PYTHON:-python3.13}
mkdir -p "$CACHE"

if [ ! -x "$CACHE/venv/bin/python" ]; then
  "$PY" -m venv "$CACHE/venv"
  "$CACHE/venv/bin/pip" install -q bpy==5.3.0
fi
if [ ! -d "$CACHE/mpfb2" ]; then
  git clone -q --depth 1 https://github.com/makehumancommunity/mpfb2 "$CACHE/mpfb2"
fi
# MPFB runs as a Blender extension. Blender reads extensions from BLENDER_USER_RESOURCES, so it gets a
# private folder here and nothing in your own Blender settings changes.
RES="$PWD/$CACHE/blender-user"
mkdir -p "$RES/extensions/user_default"
rm -rf "$RES/extensions/user_default/mpfb"
cp -R "$CACHE/mpfb2/src/mpfb" "$RES/extensions/user_default/mpfb"

npx gltf-transform copy public/models/mannequin.glb "$CACHE/mannequin-plain.glb" >/dev/null
npx gltf-transform dequantize "$CACHE/mannequin-plain.glb" "$CACHE/mannequin-plain.glb" >/dev/null

BLENDER_USER_RESOURCES="$RES" MANNEQUIN_PLAIN="$PWD/$CACHE/mannequin-plain.glb" \
  "$CACHE/venv/bin/python" scripts/blender/build_character.py "$PWD/$CACHE/cora.glb"
npx gltf-transform optimize "$CACHE/cora.glb" public/models/characters/cora.glb \
  --compress meshopt --texture-compress false --simplify false --instance false --join false --palette false
echo "wrote public/models/characters/cora.glb"
