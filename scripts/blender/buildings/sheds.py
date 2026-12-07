"""The two open sheds: the dark board pole shed west of the coop and the long machine shed east
of the barns. Both are open along one side so you can walk (or drive) in.

  pole_shed     the old west pole barn, 10.5 x 8 m: weathered board gable barn open along its +z
                gable end, lean-to on its +x side, dark galvanised roof, pipe panels.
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
    """The old west pole barn (Ivan's photo #20): a gable barn of weathered dark boards, open along
    its +z gable end between four posts, a lower lean-to on its +x side under the same roof line,
    galvanised roof, pipe panels across part of the front, a doorway through the back wall."""
    L = 8.0                          # along the ridge (z)
    x0, xm, x1 = -5.25, 1.75, 5.25   # main section x0..xm, lean-to xm..x1
    xr = (x0 + xm) / 2               # ridge line
    H, R, HL = 3.2, 5.0, 2.4         # main eave, ridge, lean-to outer eave
    board, batten, post = '#655c53', '#544c45', '#5e5044'
    zb, zf = -L / 2, L / 2

    def ry(x):                       # roof underside at x
        if x <= xr:
            return H + (x - x0) / (xr - x0) * (R - H)
        if x <= xm:
            return R - (x - xr) / (xm - xr) * (R - H)
        return H - (x - xm) / (x1 - xm) * (H - HL)

    def board_wall_x(z, xa, xb, holes=(), t=0.03):
        """End wall across x at z, up to the roof line, boards vertical."""
        pts = [(xa, 0), (xb, 0)] + [(x, ry(x)) for x in sorted({xb, xa, xr, xm}, reverse=True) if xa <= x <= xb]
        o = prism(pts, 'xy', z - t, z + t)
        if holes:
            B.cut(o, [box((ha, h0, z - 1), (hb, h1, z + 1), 'cutter') for ha, hb, h0, h1 in holes])
        finish(o, 'ext_boards', board, 'batten')

    # Back end, with a doorway through it (light shows through in the photo); colliders either side
    door = (-3.6, -2.4, 0, 2.2)
    board_wall_x(zb, x0, x1, holes=[door])
    collide((x0, 0, zb - 0.08), (door[0], H, zb + 0.08))
    collide((door[1], 0, zb - 0.08), (x1, H, zb + 0.08))
    # Long walls: the -x side and the lean-to's outer +x side
    for x, top in ((x0, H), (x1, HL)):
        finish(box((x - 0.03, 0, zb), (x + 0.03, top, zf)), 'ext_boards', board, 'batten')
        collide((x - 0.08, 0, zb), (x + 0.08, top, zf))
    # Front gable: open below the header, boards in the triangle above it
    o = prism([(x0, H), (xm, H), (xr, R)], 'xy', zf - 0.03, zf + 0.03)
    finish(o, 'ext_boards', board, 'batten')
    # Battens on the outside of every board wall
    for i in range(int((x1 - x0) / 0.55)):
        x = x0 + 0.27 + i * 0.55
        finish(box((x - 0.035, 0, zb - 0.05), (x + 0.035, ry(x) - 0.05, zb - 0.02)), 'ext_boards', batten, 'planks')
        if x < xm - 0.1 and ry(x) > H + 0.1:
            finish(box((x - 0.035, H, zf + 0.02), (x + 0.035, ry(x) - 0.05, zf + 0.05)), 'ext_boards', batten, 'planks')
    for x, top, sx in ((x0, H, -1), (x1, HL, 1)):
        for i in range(int(L / 0.55)):
            z = zb + 0.27 + i * 0.55
            finish(box((x + sx * 0.02 - 0.015, 0, z - 0.035), (x + sx * 0.05 + 0.015, top, z + 0.035)), 'ext_boards', batten, 'planks')
    # Posts: four across the open front, the middle line under the main/lean-to valley, back corners
    zs = [zb + 0.12, (zb + zf) / 2, zf - 0.12]
    for x in (x0 + 0.12, -1.75, xm, x1 - 0.12):
        finish(B.bevel(box((x - 0.1, -0.3, zf - 0.22), (x + 0.1, ry(x) - 0.05, zf - 0.02)), 0.015), 'ext_pole', post, 'planks')
        collide((x - 0.1, 0, zf - 0.22), (x + 0.1, ry(x), zf - 0.02))
    for z in zs[:-1]:
        finish(B.bevel(box((xm - 0.1, -0.3, z - 0.1), (xm + 0.1, H - 0.05, z + 0.1)), 0.015), 'ext_pole', post, 'planks')
        collide((xm - 0.1, 0, z - 0.1), (xm + 0.1, H, z + 0.1))
    # Front header beams and the beam along the lean-to line
    finish(box((x0, H - 0.3, zf - 0.24), (xm + 0.1, H, zf)), 'ext_pole', post, 'planks')
    finish(box((xm, HL - 0.28, zf - 0.24), (x1, HL + 0.02, zf)), 'ext_pole', post, 'planks')
    finish(box((xm - 0.12, H - 0.3, zb), (xm + 0.12, H, zf)), 'ext_pole', post, 'planks')
    # Rafters and purlins
    for i in range(7):
        z = zb + 0.1 + i * (L - 0.2) / 6
        for a, b in (((x0, H - 0.1), (xr, R - 0.1)), ((xr, R - 0.1), (xm, H - 0.1)), ((xm, H - 0.12), (x1, HL - 0.12))):
            finish(strut(a, b, 0.16, z - 0.04, z + 0.04), 'ext_pole', '#5f5043', 'planks')
        finish(strut((x0 + 0.2, H - 0.25), (xm - 0.2, H - 0.25), 0.12, z - 0.04, z + 0.04), 'ext_pole', '#5f5043', 'planks')
    # Galvanised roof sheets (dark, old), not tinted: two main slopes and the lean-to
    o, t = 0.35, 0.05
    for (xa, ya), (xb, yb) in (((x0 - o, H - o * (R - H) / (xr - x0)), (xr, R)), ((xr, R), (xm, H)), ((xm, H), (x1 + o, HL - o * (H - HL) / (x1 - xm)))):
        finish(prism([(xa, ya), (xb, yb), (xb, yb + t), (xa, ya + t)], 'xy', zb - o, zf + o), 'ext_galv', '#57554f', 'rib', roof='z', var=0.08)
        ang = math.atan2(yb - ya, xb - xa)
        ln = math.hypot(xb - xa, yb - ya)
        B.COLLIDERS.append([round((xa + xb) / 2, 3), round((ya + yb) / 2 + 0.12, 3), 0, round(ln / 2, 3), 0.07, round(L / 2 + o, 3), 0, 0, round(ang, 4)])
    finish(box((xr - 0.18, R + 0.02, zb - o - 0.02), (xr + 0.18, R + 0.1, zf + o + 0.02)), 'ext_galv', '#5d5c59', 'metal')
    # Pipe panels across the front of the main bay, a gap left open to walk in
    galv = '#b8bab6'
    for a, b in ((x0 + 0.25, -2.0), (-0.9, xm - 0.15)):
        zp = zf - 0.9
        for y in (0.25, 0.55, 0.85, 1.15, 1.45):
            finish(cyl((a, y, zp), (b, y, zp), 0.025, 6), 'ext_pipe', galv, 'metal')
        for x in (a, (a + b) / 2, b):
            finish(cyl((x, 0, zp), (x, 1.55, zp), 0.03, 6), 'ext_pipe', galv, 'metal')
        collide((a, 0, zp - 0.05), (b, 1.55, zp + 0.05))
    # A board leaning on the middle post, buckets, dirt floor
    finish(strut((zf - 0.4, 0), (zf - 0.25, 2.6), 0.22, -1.2, -1.15, 'zy'), 'ext_boards', '#8a7a64', 'planks')
    for x, z in ((-0.4, zf - 1.3), (-0.05, zf - 1.5)):
        finish(cyl((x, 0, z), (x, 0.4, z), 0.16, 12), 'ext_bucket', '#e9e6dc', None)
    finish(box((x0 + 0.05, -0.3, zb + 0.05), (x1 - 0.05, 0.03, zf)), 'in_dirt', '#5a4a3a', 'dirt')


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
