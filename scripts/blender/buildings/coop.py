"""The hen house at Ivan's coop pin, at the sizes in src/world/chickens/coop.ts (read from the source,
so the model always matches the colliders, the flock and Egg Raid): a barn-red board-and-batten box
on four posts, tin gable roof (ridge along x), pop door with a slide-up door and a cleated ramp,
a hardware-cloth window, the row of three nest boxes on the east (+x) wall with a sloped tin lid,
and a feeder and waterer out front. Local frame as coop.ts: x across the front, z out of the front,
y = 0 at the ground under the centre. Collisions stay in coop.ts (COOP_BOXES).
usage: python scripts/blender/buildings/coop.py out.glb [preview.png]
"""
import os
import re
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import blib as B  # noqa: E402
from blib import box, prism, strut, cyl, finish  # noqa: E402
from lib import P, reset, export, empty  # noqa: E402
import lib  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
ARGS = [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = ARGS[0]
PREVIEW = next((a for a in ARGS[1:] if a.endswith('.png')), None)

SRC = open(os.path.join(ROOT, 'src/world/chickens/coop.ts')).read()
W, D = map(float, re.search(r'size: \[([\d.]+), ([\d.]+)\]', SRC).groups())
F = float(re.search(r'\n  floor: ([\d.]+),', SRC).group(1))
H = float(re.search(r'\n  wall: ([\d.]+),', SRC).group(1))
R = float(re.search(r'\n  ridge: ([\d.]+),', SRC).group(1))
pd = re.search(r'popDoor: \{ x: ([\d.]+), width: ([\d.]+), height: ([\d.]+) \}', SRC)
POP_X, POP_W, POP_H = map(float, pd.groups())
RAMP_FOOT = float(re.search(r'rampFoot: ([\d.]+)', SRC).group(1))
nr = re.search(r'NEST_ROW = \{ x: COOP\.size\[0\] / 2, depth: ([\d.]+), length: ([\d.]+), height: ([\d.]+), floor: COOP\.floor \+ ([\d.]+) \}', SRC)
N_DEPTH, N_LEN, N_H, N_UP = map(float, nr.groups())
NX, NF = W / 2, F + N_UP

RED, RED_DK, TRIM = '#9b3426', '#84291e', '#efe9dc'
WOOD, POST, DARK = '#8a6d4c', '#6b5640', '#191512'


def hen_house():
    # Posts down into the ground (the yard slopes a little) and the floor deck
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * (W / 2 - 0.1), sz * (D / 2 - 0.1)
            finish(box((x - 0.05, -0.6, z - 0.05), (x + 0.05, F, z + 0.05)), 'ext_wood', POST, 'wood')
    finish(box((-W / 2 - 0.03, F - 0.1, -D / 2 - 0.03), (W / 2 + 0.03, F, D / 2 + 0.03)), 'ext_wood', WOOD, 'planks')
    # Walls: board body, battens every 0.3 m, white corner boards and a sill board
    finish(box((-W / 2, F, -D / 2), (W / 2, F + H, D / 2)), 'ext_boards', RED, 'planks')
    x = -W / 2 + 0.2
    while x < W / 2 - 0.1:
        for sz in (-1, 1):
            finish(box((x - 0.02, F, sz * D / 2 - 0.013), (x + 0.02, F + H, sz * D / 2 + 0.013)), 'ext_boards', RED_DK, 'wood')
        x += 0.3
    z = -D / 2 + 0.2
    while z < D / 2 - 0.1:
        finish(box((-W / 2 - 0.013, F, z - 0.02), (-W / 2 + 0.013, F + H, z + 0.02)), 'ext_boards', RED_DK, 'wood')
        z += 0.3
    for sx in (-1, 1):
        for sz in (-1, 1):
            finish(box((sx * W / 2 - 0.04, F, sz * D / 2 - 0.04), (sx * W / 2 + 0.04, F + H + 0.01, sz * D / 2 + 0.04)), 'ext_trim', TRIM, 'wood')
    finish(box((-W / 2 - 0.02, F + 0.005, D / 2), (W / 2 + 0.02, F + 0.075, D / 2 + 0.035)), 'ext_trim', TRIM, 'wood')
    # Gable ends (ridge along x)
    for sx in (-1, 1):
        finish(prism([(-D / 2, F + H), (D / 2, F + H), (0, F + R)], 'zy', sx * W / 2 - 0.02, sx * W / 2 + 0.02), 'ext_boards', RED, 'planks')
    # Tin roof: two sheets past the eaves and the gable ends, a ridge cap and fascia
    eave, over, t = 0.22, 0.18, 0.025
    m = (R - H) / (D / 2)
    for sz in (-1, 1):
        zo = sz * (D / 2 + eave)
        yo = F + H - eave * m
        poly = [(0, F + R + 0.02), (zo, yo + 0.02), (zo, yo + 0.02 + t), (0, F + R + 0.02 + t)]
        finish(prism(poly, 'zy', -W / 2 - over, W / 2 + over), 'roof_metal', '#ffffff', 'rib', roof='x')
        finish(strut((sz * D / 2, F + H - 0.02), (zo, yo - 0.02), 0.09, -W / 2 - over, W / 2 + over, plane='zy'), 'ext_trim', TRIM, 'wood')
    finish(box((-W / 2 - over, F + R + 0.02, -0.07), (W / 2 + over, F + R + 0.075, 0.07)), 'roof_metal', '#e8e8e8', 'rib', roof='x')
    for sx in (-1, 1):
        for sz in (-1, 1):
            finish(strut((0, F + R), (sz * (D / 2 + eave), F + H - eave * m), 0.08, sx * (W / 2 + over) - 0.03, sx * (W / 2 + over), plane='zy'), 'ext_trim', TRIM, 'wood')


def pop_door():
    zf = D / 2
    finish(box((POP_X - POP_W / 2, F, zf - 0.02), (POP_X + POP_W / 2, F + POP_H, zf + 0.006)), 'ext_dark', DARK, None)
    finish(box((POP_X - POP_W / 2 - 0.02, F + POP_H + 0.03, zf + 0.015), (POP_X + POP_W / 2 + 0.02, F + POP_H + 0.45, zf + 0.045)), 'ext_wood', WOOD, 'planks')
    for s in (-1, 1):
        x = POP_X + s * (POP_W / 2 + 0.04)
        finish(box((x - 0.015, F, zf + 0.03), (x + 0.015, F + POP_H + 0.45, zf + 0.05)), 'ext_trim', TRIM, 'wood')
    # Ramp from the door sill to the ground, with cleats
    run = RAMP_FOOT - D / 2
    finish(strut((zf, F + 0.0), (RAMP_FOOT, 0.0), 0.03, POP_X - 0.16, POP_X + 0.16, plane='zy'), 'ext_wood', WOOD, 'planks')
    L = math.hypot(run, F)
    k = 0.08
    while k < L - 0.05:
        f = k / L
        zc, yc = zf + run * f, F * (1 - f)
        n = (F / L, run / L)  # up-normal of the ramp in (z, y)
        c = (zc + n[0] * 0.02, yc + n[1] * 0.02)
        finish(strut((c[0] - 0.012, c[1]), (c[0] + 0.012, c[1]), 0.02, POP_X - 0.15, POP_X + 0.15, plane='zy'), 'ext_wood', '#7a5f42', 'wood')
        k += 0.14


def window():
    x0, y0, zf = -0.5, F + 0.78, D / 2
    finish(box((x0 - 0.28, y0 - 0.18, zf - 0.02), (x0 + 0.28, y0 + 0.18, zf + 0.008)), 'ext_dark', DARK, None)
    # hardware cloth: a fine grid of wire
    for i in range(1, 11):
        x = x0 - 0.28 + i * 0.56 / 11
        finish(box((x - 0.003, y0 - 0.18, zf + 0.01), (x + 0.003, y0 + 0.18, zf + 0.014)), 'ext_wire', '#55595b', 'metal')
    for i in range(1, 7):
        y = y0 - 0.18 + i * 0.36 / 7
        finish(box((x0 - 0.28, y - 0.003, zf + 0.012), (x0 + 0.28, y + 0.003, zf + 0.016)), 'ext_wire', '#55595b', 'metal')
    for dx, dy, w, h in ((0, 0.21, 0.64, 0.05), (0, -0.21, 0.64, 0.05), (-0.3, 0, 0.05, 0.46), (0.3, 0, 0.05, 0.46)):
        finish(box((x0 + dx - w / 2, y0 + dy - h / 2, zf + 0.012), (x0 + dx + w / 2, y0 + dy + h / 2, zf + 0.037)), 'ext_trim', TRIM, 'wood')


def nest_boxes():
    x0 = NX
    finish(box((x0, NF - 0.05, -N_LEN / 2), (x0 + N_DEPTH, NF - 0.01, N_LEN / 2)), 'ext_boards', RED, 'planks')
    finish(box((x0 + N_DEPTH - 0.03, NF - 0.05, -N_LEN / 2), (x0 + N_DEPTH, NF + 0.2, N_LEN / 2)), 'ext_boards', RED, 'planks')
    for z in (-N_LEN / 2, -0.21, 0.21, N_LEN / 2):
        t = 0.015 if abs(z) < 0.5 else 0.03
        zz = z if abs(z) < 0.5 else z - math.copysign(t / 2, z)
        finish(box((x0, NF - 0.05, zz - t / 2), (x0 + N_DEPTH, NF + N_H, zz + t / 2)), 'ext_boards', RED, 'planks')
    for z in (-0.42, 0, 0.42):
        finish(cyl((x0 + N_DEPTH / 2, NF - 0.01, z), (x0 + N_DEPTH / 2, NF + 0.05, z), 0.16, 9), 'ext_straw', '#d8bd6a', 'wood', var=0.15)
    # Lid hinged at the wall, sloping down and out, and a brace under each end
    finish(strut((x0 - 0.02, NF + N_H + 0.17), (x0 + N_DEPTH + 0.1, NF + N_H - 0.05), 0.025, -N_LEN / 2 - 0.05, N_LEN / 2 + 0.05), 'roof_metal', '#ffffff', 'rib', roof='z')
    finish(box((x0 + N_DEPTH / 2 - 0.02, NF - 0.4, -0.02), (x0 + N_DEPTH / 2 + 0.02, NF - 0.05, 0.02)), 'ext_wood', POST, 'wood')
    finish(strut((x0, NF - 0.4), (x0 + N_DEPTH / 2, NF - 0.06), 0.04, -0.02, 0.02), 'ext_wood', POST, 'wood')


def feeder_waterer():
    fx, fz = -0.55, D / 2 + 0.9
    finish(box((fx - 0.15, 0, fz - 0.15), (fx + 0.15, 0.12, fz + 0.15)), 'ext_wood', WOOD, 'wood')
    finish(cyl((fx, 0.12, fz), (fx, 0.18, fz), 0.2, 14), 'ext_galv', '#b9bfc1', 'metal')
    finish(cyl((fx, 0.18, fz), (fx, 0.53, fz), 0.12, 12), 'ext_galv', '#b9bfc1', 'metal')
    finish(cyl((fx, 0.53, fz), (fx, 0.6, fz), 0.135, 12), 'ext_galv', '#a9afb1', 'metal')
    wx, wz = -1.35, D / 2 + 0.6
    finish(cyl((wx, 0, wz), (wx, 0.06, wz), 0.18, 14), 'ext_plastic', '#c33a2a', None)
    finish(cyl((wx, 0.06, wz), (wx, 0.38, wz), 0.12, 14), 'ext_galv', '#b9bfc1', 'metal')
    finish(cyl((wx, 0.38, wz), (wx, 0.46, wz), 0.09, 12), 'ext_plastic', '#c33a2a', None)


def build():
    reset('coop')
    B.register_surfaces()
    B.GROUPS.clear()
    hen_house()
    pop_door()
    window()
    nest_boxes()
    feeder_waterer()
    buckets = {}
    for o in list(B.GROUPS):
        buckets.setdefault(o.data.materials[0].name, []).append(o)
    root = empty('coop')
    for mname, objs in sorted(buckets.items()):
        j = lib.join(objs, f'coop__{mname}') if len(objs) > 1 else objs[0]
        j.name = f'coop__{mname}'
        j.parent = root
    B.GROUPS.clear()
    return root


def preview(path):
    import numpy as np
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = 16
    scn.render.resolution_x, scn.render.resolution_y = 640, 480
    world = bpy.data.worlds.new('w'); scn.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.82, 0.9, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(15), math.radians(150))
    scn.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 32
    scn.collection.objects.link(cam)
    scn.camera = cam
    tiles = []
    for i, (loc, at) in enumerate((((2.5, 2.2, 5.5), (0, 1.0, 0)), ((5.0, 2.0, -2.5), (0.8, 1.0, 0)))):
        cam.location = P(*loc)
        cam.rotation_euler = (P(*at) - P(*loc)).normalized().to_track_quat('-Z', 'Y').to_euler()
        scn.render.filepath = f'/tmp/_coop_{i}.png'
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(scn.render.filepath)
        tiles.append(np.array(img.pixels[:]).reshape(480, 640, 4))
    out = bpy.data.images.new('sheet', 1280, 480, alpha=True)
    out.pixels = np.concatenate(tiles, axis=1).ravel().tolist()
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()


if __name__ == '__main__':
    build()
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
    print(f'coop: {sum(1 for o in bpy.data.objects if o.type == "MESH")} meshes, {tris} tris; size {W}x{D}, floor {F}, wall {H}, ridge {R}')
    export(OUT)
    if PREVIEW:
        preview(PREVIEW)
