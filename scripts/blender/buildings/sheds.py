"""The two open sheds: the dark board pole shed west of the coop and the long machine shed east
of the barns. Both are open along one side so you can walk (or drive) in.

  pole_shed     10 x 6 m, stained board walls on three sides, open to local +z, low single-slope
                metal roof falling to the back, log posts along the open front, dirt floor.
  machine_shed  10.5 x 29.9 m (layout.ts size), galvanised gable roof on poles, steel back and ends,
                open along its +x long side, gravel floor, a few old things parked inside.

Local frame of each: y = 0 at the floor; the game places them like Buildings.tsx always has.
Also writes the collision boxes (src/world/shedsColliders.json, one list per shed).
usage: python scripts/blender/buildings/sheds.py out.glb [colliders.json] [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import blib as B  # noqa: E402
from blib import box, prism, strut, cyl, finish, collide  # noqa: E402
from lib import P, reset, export, empty  # noqa: E402
import lib  # noqa: E402

ARGS = [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = ARGS[0]
COLLIDERS_OUT = next((a for a in ARGS[1:] if a.endswith('.json')), None)
PREVIEW = next((a for a in ARGS[1:] if a.endswith('.png')), None)
BOXES = {}


def pole_shed():
    W, D, H = 10.0, 6.0, 3.6       # width (x), depth (z), front eave
    back = H - 0.75                 # the roof falls to the back
    dark = '#5e4836'
    # Board walls: back and both ends, battens every 0.6 m
    finish(box((-W / 2, 0, -D / 2), (W / 2, back, -D / 2 + 0.05)), 'ext_boards', dark, 'wood')
    collide((-W / 2, 0, -D / 2), (W / 2, back, -D / 2 + 0.16))
    for sx in (-1, 1):
        x0 = sx * W / 2
        poly = [(-D / 2, 0), (D / 2 - 0.1, 0), (D / 2 - 0.1, H), (-D / 2, back)]
        finish(prism(poly, 'zy', x0 - 0.025, x0 + 0.025), 'ext_boards', dark, 'wood')
        collide((x0 - 0.08, 0, -D / 2), (x0 + 0.08, H, D / 2))
    for x in [i * 0.6 - W / 2 + 0.3 for i in range(17)]:
        finish(box((x - 0.04, 0, -D / 2 - 0.03), (x + 0.04, back, -D / 2)), 'ext_boards', '#4f3c2d', 'wood')
    for sx in (-1, 1):
        for z in [i * 0.6 - D / 2 + 0.3 for i in range(10)]:
            top = back + (z + D / 2) / D * (H - back)
            finish(box((sx * (W / 2 + 0.03) - 0.03, 0, z - 0.04), (sx * (W / 2 + 0.03) + 0.03, top, z + 0.04)), 'ext_boards', '#4f3c2d', 'wood')
    # Log posts along the open front and the header beam
    for x in (-W / 2 + 0.12, -W / 6, W / 6, W / 2 - 0.12):
        finish(cyl((x, -0.2, D / 2 - 0.12), (x, H, D / 2 - 0.12), 0.11, 10), 'ext_logs', '#6b5640', 'logs')
        collide((x - 0.11, 0, D / 2 - 0.23), (x + 0.11, H, D / 2 - 0.01))
    finish(box((-W / 2, H - 0.3, D / 2 - 0.25), (W / 2, H, D / 2)), 'ext_boards', '#4f3c2d', 'wood')
    # Rafters and the roof sheet
    ang = math.atan2(H - back, D)
    for x in [-W / 2 + 0.1 + i * (W - 0.2) / 6 for i in range(7)]:
        finish(strut((-D / 2 - 0.1, back), (D / 2 + 0.2, H + 0.02), 0.18, x - 0.04, x + 0.04, plane='zy'), 'ext_boards', '#5a4532', 'wood')
    roof = prism([(-D / 2 - 0.4, back - 0.4 * math.tan(ang) + 0.1), (D / 2 + 0.45, H + 0.45 * math.tan(ang) + 0.1),
                  (D / 2 + 0.45, H + 0.45 * math.tan(ang) + 0.15), (-D / 2 - 0.4, back - 0.4 * math.tan(ang) + 0.15)], 'zy', -W / 2 - 0.3, W / 2 + 0.3)
    finish(roof, 'roof_metal', '#ffffff', 'rib', roof='x')  # tinted in game (Buildings.tsx roof colour)
    L = math.hypot(D + 0.85, H - back)
    B.COLLIDERS.append([0, (H + back) / 2 + 0.15, 0.02, W / 2 + 0.3, 0.06, L / 2, -ang, 0, 0])
    # Dirt floor, darker inside; an old tyre and a stack of fence posts
    finish(box((-W / 2 + 0.1, -0.3, -D / 2 + 0.1), (W / 2 - 0.1, 0.04, D / 2 - 0.1)), 'in_dirt', '#5a4a3a', 'dirt')
    for k in range(5):
        finish(cyl((-4.2, 0.12 + (k % 2) * 0.1 + (k // 2) * 0.17, -2.2 + (k % 3) * 0.17), (-1.6, 0.12 + (k % 2) * 0.1 + (k // 2) * 0.17, -2.2 + (k % 3) * 0.17), 0.08, 7), 'ext_logs', '#7b6650', 'logs')
    collide((-4.2, 0, -2.35), (-1.6, 0.55, -1.75))


def machine_shed():
    W, L, H, R = 10.5, 29.9, 4.6, 6.0  # across (x), along the ridge (z), eave, ridge
    galv = '#c9c5ba'
    # Steel back (-x) wall and both ends; open along +x
    finish(box((-W / 2 - 0.03, 0, -L / 2), (-W / 2 + 0.03, H, L / 2)), 'ext_steel', '#9fa29e', 'rib')
    collide((-W / 2 - 0.1, 0, -L / 2), (-W / 2 + 0.1, H, L / 2))
    for sz in (-1, 1):
        z = sz * L / 2
        poly = [(-W / 2, 0), (W / 2, 0), (W / 2, H), (0, R), (-W / 2, H)]
        o = prism(poly, 'xy', z - 0.03, z + 0.03)
        finish(o, 'ext_steel', '#9fa29e', 'rib')
        collide((-W / 2, 0, z - 0.1), (W / 2, H, z + 0.1))
    # Poles along the open side, header, purlins
    bays = 6
    for i in range(bays + 1):
        z = -L / 2 + 0.15 + i * (L - 0.3) / bays
        finish(box((W / 2 - 0.28, -0.3, z - 0.13), (W / 2 - 0.02, H, z + 0.13)), 'ext_boards', '#6f5a44', 'wood')
        collide((W / 2 - 0.28, 0, z - 0.13), (W / 2 - 0.02, H, z + 0.13))
        # truss
        half = W / 2
        m = (R - H) / half
        for a, b, th in (((-half, H - 0.08), (half, H - 0.08), 0.16), ((-half, H - 0.13), (0, R - 0.13), 0.18), ((half, H - 0.13), (0, R - 0.13), 0.18),
                         ((0, H), (0, R - 0.1), 0.1), ((-half / 2, H), (-half / 2, H + half / 2 * m - 0.08), 0.08), ((half / 2, H), (half / 2, H + half / 2 * m - 0.08), 0.08)):
            finish(strut(a, b, th, z - 0.05, z + 0.05), 'ext_boards', '#7b6650', 'wood')
    finish(box((W / 2 - 0.3, H - 0.35, -L / 2), (W / 2, H, L / 2)), 'ext_boards', '#6f5a44', 'wood')
    half = W / 2
    m = (R - H) / half
    for k in range(1, 5):
        x = half * k / 5
        for sx in (-1, 1):
            yy = H + (half - x) * m - 0.03
            finish(box((sx * x - 0.04, yy - 0.1, -L / 2 - 0.3), (sx * x + 0.04, yy, L / 2 + 0.3)), 'ext_boards', '#7b6650', 'wood')
    o, thick = 0.45, 0.05
    def y(x):
        return H + (half - abs(x)) * m
    poly = [(-half - o, y(-half - o)), (0, R), (half + o, y(half + o)), (half + o, y(half + o) + thick), (0, R + thick), (-half - o, y(-half - o) + thick)]
    finish(prism(poly, 'xy', -L / 2 - o, L / 2 + o), 'roof_metal', '#ffffff', 'rib', roof='z')
    ang = math.atan2(R - H, half)
    Ls = math.hypot(half + o, (half + o) * m)
    for sx in (-1, 1):
        B.COLLIDERS.append([round(sx * (half + o) / 2, 3), round((R + y(half + o)) / 2 + 0.1, 3), 0, round(Ls / 2, 3), 0.08, round(L / 2 + o, 3), 0, 0, round(-sx * ang, 4)])
    # Gravel floor, old hay rake and a stack of square bales
    finish(box((-W / 2 + 0.05, -0.3, -L / 2 + 0.05), (W / 2 - 0.05, 0.04, L / 2 - 0.05)), 'in_dirt', '#8f887a', 'dirt')
    for k in range(6):
        x0, y0 = -4.6 + (k % 3) * 1.0, 0.04 + (k // 3) * 0.4
        finish(box((x0, y0, -13.8), (x0 + 0.95, y0 + 0.38, -12.6)), 'in_hay', '#c9a95c', None, var=0.1)
    collide((-4.6, 0, -13.8), (-1.6, 0.85, -12.6))
    # rake: a frame and a row of wheels
    finish(box((-1, 0.6, 4), (1.2, 0.68, 7.5)), 'ext_steel', '#b23a2a', 'metal')
    for k in range(5):
        z = 4.3 + k * 0.7
        finish(cyl((0.9, 0.5, z), (1.0, 0.5, z), 0.45, 14), 'ext_steel', '#c8b04a', 'metal')
    collide((-1, 0, 4), (1.2, 0.95, 7.5))


def build():
    reset('sheds')
    B.register_surfaces()
    roots = {}
    for name, fn in (('pole_shed', pole_shed), ('machine_shed', machine_shed)):
        B.GROUPS.clear()
        B.COLLIDERS.clear()
        fn()
        BOXES[name] = list(B.COLLIDERS)
        mine = list(B.GROUPS)
        buckets = {}
        for o in mine:
            buckets.setdefault(o.data.materials[0].name, []).append(o)
        roots[name] = empty(name)
        for mname, objs in sorted(buckets.items()):
            j = lib.join(objs, f'{name}__{mname}') if len(objs) > 1 else objs[0]
            j.name = f'{name}__{mname}'
            j.parent = roots[name]
    B.GROUPS.clear()
    return roots


if __name__ == '__main__':
    roots = build()
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
    print(f'sheds: {sum(1 for o in bpy.data.objects if o.type == "MESH")} meshes, {tris} tris, colliders', {k: len(v) for k, v in BOXES.items()})
    if COLLIDERS_OUT:
        import json
        with open(COLLIDERS_OUT, 'w') as f:
            json.dump({'note': 'Generated by scripts/blender/buildings/sheds.py — do not edit. Per shed: boxes in its frame, '
                               '[cx, cy, cz, hx, hy, hz] or with an Euler rotation [.., rx, ry, rz] (XYZ, radians).', **BOXES}, f, separators=(',', ':'))
            f.write('\n')
    export(OUT)
    if PREVIEW:
        import barns
        barns.previews.__globals__['P'] = P
        # reuse the barns preview camera rig with these two roots
        import numpy as np  # noqa: F401
        shots = None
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
        cam.data.lens = 28
        scn.collection.objects.link(cam)
        scn.camera = cam
        tiles = []
        for i, (who, loc, at) in enumerate((('pole_shed', (6, 4, 12), (0, 1.5, 0)), ('machine_shed', (22, 8, 18), (0, 2.5, 0)))):
            for name, r in roots.items():
                for c in r.children_recursive:
                    c.hide_render = name != who
            cam.location = P(*loc)
            d = (P(*at) - P(*loc)).normalized()
            cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
            scn.render.filepath = f'/tmp/_sheds_{i}.png'
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(scn.render.filepath)
            tiles.append(np.array(img.pixels[:]).reshape(480, 640, 4))
        sheet = np.concatenate(tiles, axis=1)
        out = bpy.data.images.new('sheet', 1280, 480, alpha=True)
        out.pixels = sheet.ravel().tolist()
        out.filepath_raw = PREVIEW
        out.file_format = 'PNG'
        out.save()
