"""The big hay barn and the workshop, at the real sizes in src/world/bigBuildings.ts (read from
that file, so the game's colliders and these models never drift apart).

  hay_barn  tall steel-sided pole barn: wooden poles, timber trusses and purlins, girts inside,
            closed back gable, open front (+z) under a header beam, dirt floor. The round bale
            stack stays code-drawn (bigBuildings.ts hayStack) because games climb it.
  workshop  steel warehouse: light ribbed walls over a darker wainscot, steel rigid frames and
            purlins inside, roll-up door rolled open in the +z end, a walk door and windows,
            shop lights, concrete floor.

Local frame of each (as BigBuildings.tsx): x across, z along the ridge, +z the open/door end,
y = 0 at the floor. The roof sheets are named roof_metal and coloured white here: the game tints
them with each building's aerial roof colour.

usage: python scripts/blender/buildings/barns.py out.glb [colliders.json (ignored)] [preview.png]
"""
import os
import re
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import blib as B  # noqa: E402
from blib import box, prism, strut, cyl, finish, cut  # noqa: E402
from lib import P, reset, export, empty  # noqa: E402

ARGS = [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = ARGS[0]
PREVIEW = next((a for a in ARGS[1:] if a.endswith('.png')), None)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))


def dims(name):
    src = open(os.path.join(ROOT, 'src/world/bigBuildings.ts')).read()
    block = re.search(r'export const ' + name + r' = \{(.*?)\n\}', src, re.S).group(1)
    out = {}
    for k, v in re.findall(r'^\s+(\w+): ([\d.]+),', block, re.M):
        out[k] = float(v)
    door = re.search(r'door: \{ width: ([\d.]+), height: ([\d.]+) \}', block)
    if door:
        out['door'] = (float(door.group(1)), float(door.group(2)))
    return out


HB = dims('HAY_BARN')
WS = dims('WORKSHOP')


def sheet_wall(axis, c, s0, s1, y0, y1, colour, name='ext_steel', t=0.03, group='shell', holes=()):
    """A thin steel wall panel, ribs vertical. axis 'x': along x at z = c; 'z': along z at x = c."""
    lo, hi = ((s0, y0, c - t), (s1, y1, c + t)) if axis == 'x' else ((c - t, y0, s0), (c + t, y1, s1))
    o = box(lo, hi)
    if holes:
        cs = []
        for a, b, h0, h1 in holes:
            clo, chi = ((a, h0, c - 1), (b, h1, c + 1)) if axis == 'x' else ((c - 1, h0, a), (c + 1, h1, b))
            cs.append(box(clo, chi, 'cutter'))
        cut(o, cs)
    return finish(o, name, colour, 'rib', group=group)


def gable_sheet(z, W, H, R, colour, t=0.03, group='shell', base=None):
    poly = [(-W / 2, H if base is None else base), (W / 2, H if base is None else base), (0, R)]
    if base is not None:
        poly = [(-W / 2, base), (W / 2, base), (W / 2, H), (0, R), (-W / 2, H)]
    return finish(prism(poly, 'xy', z - t, z + t), 'ext_steel', colour, 'rib', group=group)


def roof(W, L, H, R, over, thick=0.05, cap='#5a4e48'):
    half = W / 2
    m = (R - H) / half
    def y(x):
        return H + (half - abs(x)) * m
    xs = (-half - over, 0, half + over)
    poly = [(xs[0], y(xs[0])), (0, R), (xs[2], y(xs[2])), (xs[2], y(xs[2]) + thick), (0, R + thick), (xs[0], y(xs[0]) + thick)]
    o = prism(poly, 'xy', -L / 2 - over, L / 2 + over)
    finish(o, 'roof_metal', '#ffffff', 'rib', roof='z', var=0.04)
    # Ridge cap and eave/rake trim
    finish(prism([(-0.25, R + thick - 0.25 * m), (0, R + thick + 0.03), (0.25, R + thick - 0.25 * m), (0.25, R + thick - 0.25 * m + 0.04),
                  (0, R + thick + 0.07), (-0.25, R + thick - 0.25 * m + 0.04)], 'xy', -L / 2 - over - 0.02, L / 2 + over + 0.02), 'ext_trim', cap, 'metal')
    for sx in (-1, 1):
        x = sx * (half + over)
        finish(box((x - 0.03, y(x) - 0.12, -L / 2 - over), (x + 0.03, y(x) + thick + 0.02, L / 2 + over)), 'ext_trim', cap, 'metal')
    for sz in (-1, 1):
        zz = sz * (L / 2 + over)
        for side in (-1, 1):
            a = (side * (half + over), y(side * (half + over)) + thick / 2)
            finish(strut(a, (0, R + thick / 2), 0.14, zz - 0.03, zz + 0.03), 'ext_trim', cap, 'metal')
    return m


def hay_barn():
    W, L, H, R, over = HB['width'], HB['length'], HB['eave'], HB['ridge'], HB['overhang']
    steel = '#8f7a6c'
    # Side walls and the closed back end, steel sheet with a dark base trim
    for sx in (-1, 1):
        sheet_wall('z', sx * W / 2, -L / 2, L / 2, 0.0, H, steel)
        finish(box((sx * W / 2 - 0.05, 0.0, -L / 2), (sx * W / 2 + 0.05, 0.18, L / 2)), 'ext_trim', '#4a3f38', 'metal')
    sheet_wall('x', -L / 2, -W / 2, W / 2, 0.0, H, steel)
    gable_sheet(-L / 2, W, H, R, steel)
    gable_sheet(L / 2, W, H, R, steel)  # open end: only the triangle above the header
    # Corner trim
    for sx in (-1, 1):
        for sz in (-1, 1):
            finish(box((sx * W / 2 - 0.07, 0.15, sz * L / 2 - 0.07), (sx * W / 2 + 0.07, H, sz * L / 2 + 0.07)), 'ext_trim', '#5a4e48', 'metal')
    # Poles (4 bays), the open end's header, girts
    bays = 4
    zs = [-L / 2 + i * L / bays for i in range(bays + 1)]
    pole = '#6f5a44'
    for sx in (-1, 1):
        for z in zs:
            zc = min(max(z, -L / 2 + 0.18), L / 2 - 0.18)
            finish(box((sx * (W / 2 - 0.32), -0.3, zc - 0.14), (sx * (W / 2 - 0.04), H, zc + 0.14)), 'in_wood', pole, 'wood', group='shell')
        for y in (1.4, 2.9, 4.4, 5.8):
            finish(box((sx * (W / 2 - 0.12), y, -L / 2), (sx * (W / 2 - 0.04), y + 0.15, L / 2)), 'in_wood', '#7b6650', 'wood', group='shell')
    finish(box((-W / 2, H - 0.45, L / 2 - 0.32), (W / 2, H, L / 2 - 0.04)), 'in_wood', '#6f5a44', 'wood', group='shell')
    for y in (1.4, 2.9, 4.4, 5.8):
        finish(box((-W / 2, y, -L / 2 + 0.04), (W / 2, y + 0.15, -L / 2 + 0.12)), 'in_wood', '#7b6650', 'wood', group='shell')
    # Trusses on every pole line: bottom chord, top chords, king post and diagonal webs
    half = W / 2
    m = (R - H) / half
    for z in zs:
        zc = min(max(z, -L / 2 + 0.3), L / 2 - 0.3)
        t0, t1 = zc - 0.06, zc + 0.06
        members = [((-half + 0.05, H - 0.05), (half - 0.05, H - 0.05), 0.18),
                   ((-half + 0.05, H + 0.05), (0, R - 0.08), 0.2), ((half - 0.05, H + 0.05), (0, R - 0.08), 0.2),
                   ((0, H), (0, R - 0.1), 0.12)]
        def top(x):
            return H + (half - abs(x)) * m - 0.1
        for sx in (-1, 1):
            x1, x2 = sx * half / 3, sx * 2 * half / 3
            members += [((x1, H), (x1, top(x1)), 0.1), ((x2, H), (x2, top(x2)), 0.1),
                        ((0, H), (x1, top(x1)), 0.09), ((x1, H), (x2, top(x2)), 0.09)]
        for a, b, th in members:
            finish(strut(a, b, th, t0, t1), 'in_wood', '#7b6650', 'wood', group='shell')
    # Purlins along the roof
    for k in range(1, 7):
        x = half * k / 7
        for sx in (-1, 1):
            yy = H + (half - x) * m - 0.03
            finish(box((sx * x - 0.05, yy - 0.12, -L / 2 - over + 0.05), (sx * x + 0.05, yy, L / 2 + over - 0.05)), 'in_wood', '#7b6650', 'wood', group='shell')
    roof(W, L, H, R, over)
    # Dirt floor, a little hay chaff
    finish(box((-W / 2 + 0.05, -0.3, -L / 2 + 0.05), (W / 2 - 0.05, 0.04, L / 2 - 0.05)), 'in_dirt', '#7a6448', 'dirt', group='shell')


def workshop():
    W, L, H, R, over = WS['width'], WS['length'], WS['eave'], WS['ridge'], WS['overhang']
    dw, dh = WS['door']
    light, wain = '#c4beb2', '#6e675e'
    walk = (-4.0, -4.0 + 0.95, 0.0, 2.1)   # walk door in the north (-x) side wall, near the back
    wins = [(-2.0, -0.8, 1.3, 2.3), (2.0, 3.2, 1.3, 2.3)]
    # Side walls: wainscot band to 1.0 m, light panel above; windows in both, walk door in -x
    for sx in (-1, 1):
        holes = wins + ([walk] if sx < 0 else [])
        sheet_wall('z', sx * W / 2, -L / 2, L / 2, 1.0, H, light, holes=[h for h in holes if h[3] > 1.0])
        sheet_wall('z', sx * W / 2 + sx * 0.02, -L / 2, L / 2, 0.0, 1.0, wain, holes=[h for h in holes if h[2] < 1.0])
        for a, b, h0, h1 in holes:
            # frames and glass (doors get a steel leaf, shut)
            for lo, hi in (((a - 0.06, h0 - 0.06), (a, h1 + 0.06)), ((b, h0 - 0.06), (b + 0.06, h1 + 0.06)), ((a - 0.06, h1), (b + 0.06, h1 + 0.06)),
                           ((a - 0.06, h0 - 0.06), (b + 0.06, h0))):
                finish(box((sx * W / 2 - 0.05, lo[1], lo[0]), (sx * W / 2 + 0.05, hi[1], hi[0])), 'ext_trim', '#4a4540', 'metal')
            if h0 < 0.1:
                finish(box((sx * W / 2 - 0.02, h0, a), (sx * W / 2 + 0.02, h1, b)), 'ext_steel', '#3f4a52', 'rib')
            else:
                finish(box((sx * W / 2 - 0.006, h0, a), (sx * W / 2 + 0.006, h1, b)), 'glass', '#a9c1cc', None, group='glass', rough=0.05, alpha=0.35, var=0)
    # Back end closed; door end with the roll-up opening
    sheet_wall('x', -L / 2, -W / 2, W / 2, 1.0, H, light)
    sheet_wall('x', -L / 2 - 0.02, -W / 2, W / 2, 0.0, 1.0, wain)
    gable_sheet(-L / 2, W, H, R, light)
    sheet_wall('x', L / 2, -W / 2, W / 2, 1.0, H, light, holes=[(-dw / 2, dw / 2, 0.9, dh)])
    sheet_wall('x', L / 2 + 0.02, -W / 2, W / 2, 0.0, 1.0, wain, holes=[(-dw / 2, dw / 2, -0.1, 1.1)])
    gable_sheet(L / 2, W, H, R, light)
    for lo, hi in (((-dw / 2 - 0.12, 0), (-dw / 2, dh + 0.12)), ((dw / 2, 0), (dw / 2 + 0.12, dh + 0.12)), ((-dw / 2 - 0.12, dh), (dw / 2 + 0.12, dh + 0.12))):
        finish(box((lo[0], lo[1], L / 2 - 0.02), (hi[0], hi[1], L / 2 + 0.08)), 'ext_trim', '#4a4540', 'metal')
    # Roll-up door: rolled up into its drum under the header, guide rails down the sides
    finish(cyl((-dw / 2, dh - 0.3, L / 2 - 0.35), (dw / 2, dh - 0.3, L / 2 - 0.35), 0.3, 16), 'ext_steel', '#d9d5cb', 'rib')
    for sx in (-1, 1):
        finish(box((sx * dw / 2 - 0.04, 0, L / 2 - 0.12), (sx * dw / 2 + 0.04, dh, L / 2 - 0.04)), 'ext_trim', '#8a8780', 'metal')
    # Corner and eave trim
    for sx in (-1, 1):
        for sz in (-1, 1):
            finish(box((sx * W / 2 - 0.07, 0, sz * L / 2 - 0.07), (sx * W / 2 + 0.07, H, sz * L / 2 + 0.07)), 'ext_trim', '#4a4540', 'metal')
    # Steel rigid frames (columns and rafters, I-beam stand-ins) and purlins
    half = W / 2
    m = (R - H) / half
    frames = [-L / 2 + 0.3, -L / 6, L / 6, L / 2 - 0.3]
    blue = '#4b5a66'
    for z in frames:
        for sx in (-1, 1):
            finish(box((sx * (half - 0.32), 0, z - 0.1), (sx * (half - 0.05), H, z + 0.1)), 'in_frame', blue, 'metal', group='shell')
            finish(strut((sx * (half - 0.05), H - 0.2), (0, R - 0.12), 0.34, z - 0.1, z + 0.1), 'in_frame', blue, 'metal', group='shell')
            finish(strut((sx * (half - 0.32), H - 0.9), (sx * (half - 1.6), H + 1.4 * m - 0.35), 0.18, z - 0.08, z + 0.08), 'in_frame', blue, 'metal', group='shell')
    for k in range(1, 6):
        x = half * k / 6
        for sx in (-1, 1):
            yy = H + (half - x) * m - 0.03
            finish(box((sx * x - 0.04, yy - 0.18, -L / 2), (sx * x + 0.04, yy - 0.02, L / 2)), 'in_frame', '#7d8790', 'metal', group='shell')
    roof(W, L, H, R, over, thick=0.05, cap='#4a4540')
    # Concrete floor and shop lights (glow)
    finish(box((-W / 2 + 0.03, -0.3, -L / 2 + 0.03), (W / 2 - 0.03, 0.05, L / 2 - 0.03)), 'in_concrete', '#a29d93', 'concrete', group='shell')
    for z in (-L / 4, L / 4):
        for x in (-W / 4, W / 4):
            finish(box((x - 0.6, H - 0.14, z - 0.1), (x + 0.6, H - 0.08, z + 0.1)), 'in_lamp', '#fff6dc', None, group='shell', var=0)
            finish(cyl((x, H - 0.08, z), (x, H + (half - abs(x)) * m - 0.2, z), 0.008, 4), 'in_frame', '#333333', None, group='shell')


def group_all(name):
    """Move everything finished so far into its own named root (one per building)."""
    for o in list(B.GROUPS):
        if B.GROUPS[o] in ('shell', 'glass', 'interior'):
            B.GROUPS[o] = f'{name}/{B.GROUPS[o]}'


def build():
    reset('barns')
    B.register_surfaces()
    hay_barn()
    group_all('hay_barn')
    workshop()
    group_all('workshop')
    # join by material inside each building, under roots hay_barn and workshop
    buckets = {}
    for o, g in B.GROUPS.items():
        if o.type != 'MESH':
            continue
        b, sub = g.split('/')
        buckets.setdefault((b, sub, o.data.materials[0].name), []).append(o)
    roots = {}
    import lib
    for (b, sub, mname), objs in sorted(buckets.items()):
        if b not in roots:
            roots[b] = empty(b)
        o = lib.join(objs, f'{b}__{mname}') if len(objs) > 1 else objs[0]
        o.name = f'{b}__{sub}__{mname}'
        o.parent = roots[b]
    return roots


def previews(path, roots):
    import numpy as np
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = 24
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
    shots = [('hay_barn', (16, 9, 20), (0, 4, 0)), ('hay_barn', (2, 1.7, 9), (0, 3.5, -7)),
             ('workshop', (-16, 8, 20), (0, 3, 0)), ('workshop', (1, 1.7, 6.5), (0, 3, -7))]
    tiles = []
    for i, (who, loc, at) in enumerate(shots):
        for name, r in roots.items():
            for c in r.children_recursive:
                c.hide_render = name != who
        cam.location = P(*loc)
        d = (P(*at) - P(*loc)).normalized()
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scn.render.filepath = f'/tmp/_barns_{i}.png'
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(scn.render.filepath)
        tiles.append(np.array(img.pixels[:]).reshape(480, 640, 4))
    sheet = np.ones((960, 1280, 4))
    for i, t in enumerate(tiles):
        r, c = divmod(i, 2)
        sheet[(1 - r) * 480:(2 - r) * 480, c * 640:(c + 1) * 640] = t
    out = bpy.data.images.new('sheet', 1280, 960, alpha=True)
    out.pixels = sheet.ravel().tolist()
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()
    for o in (cam, sun):
        bpy.data.objects.remove(o, do_unlink=True)
    for r in roots.values():
        for c in r.children_recursive:
            c.hide_render = False


if __name__ == '__main__':
    roots = build()
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
    print(f'barns: {sum(1 for o in bpy.data.objects if o.type == "MESH")} meshes, {tris} tris; hay barn {HB}, workshop {WS}')
    export(OUT)
    if PREVIEW:
        previews(PREVIEW, roots)
