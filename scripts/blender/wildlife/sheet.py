"""Contact sheet of a rigged wildlife GLB: each clip at four moments, side and 3/4 views.

usage: python scripts/blender/wildlife/sheet.py model.glb sheet.png [--engine cycles|workbench]
"""
import sys
import math
import bpy
from mathutils import Vector

src, out = sys.argv[-2], sys.argv[-1]
if src.startswith('--'):
    src, out = sys.argv[-4], sys.argv[-3]
engine = 'CYCLES' if '--engine' in sys.argv and sys.argv[sys.argv.index('--engine') + 1] == 'cycles' else 'BLENDER_WORKBENCH'

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scn = bpy.context.scene
arm = next(o for o in scn.objects if o.type == 'ARMATURE')
mesh = next(o for o in scn.objects if o.type == 'MESH')
acts = [a for a in bpy.data.actions]
arm.animation_data_create()

# frame the model from its rest bounds
pts = [mesh.matrix_world @ Vector(c) for c in mesh.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
centre = (lo + hi) / 2
size = max((hi - lo).length, 0.05)

scn.render.engine = engine
if engine == 'CYCLES':
    scn.cycles.samples = 16
    scn.cycles.device = 'CPU'
else:
    sh = scn.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'VERTEX'
    sh.show_shadows = False
scn.render.resolution_x = scn.render.resolution_y = 260
world = bpy.data.worlds.new('w'); scn.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.8, 0.84, 0.88, 1)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3
sun.rotation_euler = (math.radians(40), 0, math.radians(30))
scn.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.lens = 50
cam.data.clip_start = 0.005
scn.collection.objects.link(cam)
scn.camera = cam
# ground line
bpy.ops.mesh.primitive_plane_add(size=size * 6, location=(centre.x, centre.y, 0))

tiles = []
import numpy as np
views = [(1.0, 0.0, 0.25), (0.7, -0.7, 0.45)]  # side (from +x), 3/4 front
for a in acts:
    arm.animation_data.action = a
    try:
        arm.animation_data.action_slot = a.slots[0]
    except Exception:
        pass
    f0, f1 = a.frame_range
    for k in range(4):
        scn.frame_set(int(f0 + (f1 - f0) * k / 4))
        for vd in views[: (2 if k == 0 else 1)]:
            d = Vector(vd).normalized()
            cam.location = centre + d * size * 1.6
            cam.rotation_euler = (centre - cam.location).to_track_quat('-Z', 'Y').to_euler()
            p = f'/tmp/_wl_{len(tiles)}.png'
            scn.render.filepath = p
            bpy.ops.render.render(write_still=True)
            tiles.append((a.name, p))

imgs = []
for name, p in tiles:
    im = bpy.data.images.load(p)
    w, h = im.size
    imgs.append(np.array(im.pixels[:]).reshape(h, w, 4))
per_row = 5
rows = math.ceil(len(imgs) / per_row)
h, w = imgs[0].shape[:2]
sheet = np.ones((rows * h, per_row * w, 4))
for i, im in enumerate(imgs):
    r, c = i // per_row, i % per_row
    sheet[(rows - 1 - r) * h:(rows - r) * h, c * w:(c + 1) * w] = im
img = bpy.data.images.new('sheet', per_row * w, rows * h)
img.pixels = sheet.ravel()
img.filepath_raw = out
img.file_format = 'PNG'
img.save()
print('clips:', [a.name for a in acts], 'sheet', out)
