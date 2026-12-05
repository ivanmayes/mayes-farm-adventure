#!/bin/bash
# full rig build of the T-pose Cora: two passes (dump masks, fix texture, final rig)
set -e
export LONGHAIR=1 BRAID_ONLY=1 HAIR_OFF=9 FACE_CX=0.0 FACE_EYE_DX=0.0425 FACE_EYE_Z=1.121 FACE_BROW_Z=1.154 FACE_NOSE_Z=1.083 FACE_MOUTH_Z=1.058
export FACE_IT=${FACE_IT:-30} FACE_IT_MID=${FACE_IT_MID:-12}
cd ~/w/r2; PY=~/w/fa/.cache/characters/venv/bin/python
python3 face.py albedo.png /tmp/a0.png
BACKDUMP=/tmp/backtris.npy HAIRDUMP=/tmp/hairtris.npy SKINDUMP=/tmp/skintris.npy $PY rig.py hyw.glb ~/w/fa/.cache/characters/cora.glb /tmp/a0.png /tmp/x.glb 2>&1 | grep "dumped\|Error\|Traceback" -A4 | grep -v "ERROR\|INFO"
python3 hairfix.py /tmp/hairtris.npy /tmp/a0.png /tmp/a1.png
python3 hairfix.py /tmp/skintris.npy /tmp/a1.png /tmp/a2.png skin
python3 hairfix.py /tmp/backtris.npy /tmp/a2.png /tmp/a3.png back
python3 dilate.py /tmp/a3.png albedo2.png
SAVE_BLEND=cora-t.blend $PY rig.py hyw.glb ~/w/fa/.cache/characters/cora.glb albedo2.png cora-t.glb 2>&1 | grep "bridge\|exported\|Error\|Traceback" -A4 | grep -v "ERROR\|INFO"
cd ~/w/fa && npx gltf-transform optimize ~/w/r2/cora-t.glb public/models/characters/cora-a.glb --compress meshopt --texture-compress webp 2>&1 | tail -1
