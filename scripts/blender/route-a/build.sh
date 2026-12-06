#!/bin/bash
# full rig build of a Route A character: build.sh (settings come from the env file next to it)
set -e
cd "$(dirname "$0")"; . ./char.env
PY=~/w/fa/.cache/characters/venv/bin/python
python3 face.py albedo.png /tmp/a0.png
BACKDUMP=/tmp/backtris.npy HAIRDUMP=/tmp/hairtris.npy SKINDUMP=/tmp/skintris.npy $PY rig.py hyw.glb ~/w/fa/.cache/characters/cora.glb /tmp/a0.png /tmp/x.glb 2>&1 | grep "dumped\|Error\|Traceback" -A4 | grep -v "ERROR\|INFO"
python3 hairfix.py /tmp/hairtris.npy /tmp/a0.png /tmp/a1.png
if [ -n "$NO_BARE_SKIN" ]; then cp /tmp/a1.png /tmp/a2.png; else python3 hairfix.py /tmp/skintris.npy /tmp/a1.png /tmp/a2.png skin; fi
python3 hairfix.py /tmp/backtris.npy /tmp/a2.png /tmp/a3.png back
python3 dilate.py /tmp/a3.png albedo2.png
if [ -n "$HAIR_TINT" ]; then python3 tint.py albedo2.png albedo3.png $HAIR_TINT; export TEX_OUT=albedo3.png; fi
SAVE_BLEND=$ID-t.blend $PY rig.py hyw.glb ~/w/fa/.cache/characters/cora.glb albedo2.png $ID-t.glb 2>&1 | grep "bridge\|exported\|Error\|Traceback\|long hair\|face mask" -A4 | grep -v "ERROR\|INFO"
cd ~/w/fa && npx gltf-transform optimize ~/w/ro/$ID-t.glb public/models/characters/$ID.glb --compress meshopt --texture-compress webp 2>&1 | tail -1
