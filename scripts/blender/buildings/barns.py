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


def y_roof(D, x):
    return D['ridge'] - abs(x) * (D['ridge'] - D['eave']) / (D['width'] / 2)


def post_zs(D):
    L = D['length']
    return [-L / 2 + 0.15 + i * (L - 0.3) / 3 for i in range(4)]


def end_wall(D, z, colour, surf, holes=(), name='ext_steel', t=0.035):
    """The core's gable end at z: rectangle up to the roof line plus its triangle, with holes cut."""
    C, R = D['core'], D['ridge']
    hc = y_roof(D, C / 2)
    o = prism([(-C / 2, 0), (C / 2, 0), (C / 2, hc), (0, R - 0.02), (-C / 2, hc)], 'xy', z - t, z + t)
    if holes:
        cut(o, [box((x0, h0, z - 1), (x1, h1, z + 1), 'cutter') for x0, x1, h0, h1 in holes])
    return finish(o, name, colour, surf)


def pole_building(D, siding, surf, trim, wood, floor_core, floor_lean):
    """Shared shell: core walls up to the roof line, lean-to posts and header, trusses over the
    core, rafters and purlins under the whole roof, the roof, floors. Returns (hc, m)."""
    W, L, C, H, R, over = D['width'], D['length'], D['core'], D['eave'], D['ridge'], D['overhang']
    half = W / 2
    m = (R - H) / half
    hc = y_roof(D, C / 2)
    # Core long walls (closed), with a base trim
    for sx in (-1, 1):
        x = sx * C / 2
        finish(box((x - 0.035, 0, -L / 2), (x + 0.035, hc, L / 2)), 'ext_steel', siding, surf)
        finish(box((x - 0.06, 0, -L / 2), (x + 0.06, 0.16, L / 2)), 'ext_trim', trim, 'metal')
        for sz in (-1, 1):
            finish(box((x - 0.07, 0, sz * L / 2 - 0.07), (x + 0.07, hc, sz * L / 2 + 0.07)), 'ext_trim', trim, 'metal')
        # top of the wall meets the roof: a closure strip
        finish(box((x - 0.08, hc - 0.16, -L / 2), (x + 0.08, hc - 0.03, L / 2)), 'ext_trim', trim, 'metal')
    # Lean-to posts and the outer header beam; rafters from header to the core wall
    for sx in (-1, 1):
        xo = sx * (half - 0.15)
        for z in post_zs(D):
            finish(B.bevel(box((xo - 0.1, -0.3, z - 0.1), (xo + 0.1, H - 0.1, z + 0.1)), 0.015), 'ext_pole', wood, 'planks')
        finish(box((xo - 0.08, H - 0.42, -L / 2 - 0.02), (xo + 0.08, H - 0.12, L / 2 + 0.02)), 'ext_pole', wood, 'planks')
        for z in post_zs(D):
            finish(strut((xo, y_roof(D, xo) - 0.14), (sx * C / 2, hc - 0.16), 0.14, z - 0.04, z + 0.04), 'ext_pole', wood, 'planks')
            # knee braces post -> header, both ways along z
            for dz in (-0.9, 0.9):
                if abs(z + dz) < L / 2:
                    finish(strut((z, H - 1.25), (z + dz, H - 0.42), 0.09, xo - 0.04, xo + 0.04, 'zy'), 'ext_pole', wood, 'planks')
    # Trusses across the core on every post line, purlins under the whole roof
    for z in post_zs(D):
        zc = min(max(z, -L / 2 + 0.3), L / 2 - 0.3)
        t0, t1 = zc - 0.05, zc + 0.05
        ch = C / 2
        members = [((-ch, hc - 0.3), (ch, hc - 0.3), 0.16),
                   ((-ch, hc - 0.2), (0, R - 0.22), 0.16), ((ch, hc - 0.2), (0, R - 0.22), 0.16), ((0, hc - 0.3), (0, R - 0.25), 0.1)]
        for sx in (-1, 1):
            x1 = sx * ch / 2
            members += [((x1, hc - 0.3), (x1, y_roof(D, x1) - 0.22), 0.09), ((0, hc - 0.3), (x1, y_roof(D, x1) - 0.22), 0.08)]
        for a, b, th in members:
            finish(strut(a, b, th, t0, t1), 'in_wood', '#7b6650', 'wood', group='shell')
    for k in range(1, 9):
        x = half * k / 9
        for sx in (-1, 1):
            yy = y_roof(D, x) - 0.005
            finish(box((sx * x - 0.04, yy - 0.12, -L / 2 - over + 0.05), (sx * x + 0.04, yy, L / 2 + over - 0.05)), 'in_wood', '#7b6650', 'wood', group='shell')
    roof(W, L, H, R, over, thick=0.05, cap=trim)
    # Floors: core and lean-tos
    finish(box((-C / 2 + 0.04, -0.3, -L / 2 + 0.04), (C / 2 - 0.04, 0.05, L / 2 - 0.04)), *floor_core, group='shell')
    for sx in (-1, 1):
        a, b = sorted((sx * C / 2, sx * (half + 0.1)))
        finish(box((a, -0.3, -L / 2 - 0.1), (b, 0.03, L / 2 + 0.1)), *floor_lean, group='shell')
    return hc, m


def hay_barn():
    D = HB
    W, L, C = D['width'], D['length'], D['core']
    dw, dh = D['door']
    steel, trim, wood = '#4b433d', '#2f2a27', '#5d4a3a'
    hc, m = pole_building(D, steel, 'rib', trim, wood, ('in_dirt', '#7a6448', 'dirt'), ('ext_dirt', '#806a4e', 'dirt'))
    end_wall(D, -L / 2, steel, 'rib')
    end_wall(D, L / 2, steel, 'rib', holes=[(-dw / 2, dw / 2, -0.1, dh)])
    # Door frame, the sliding-door track across the core and the two leaves rolled open to the sides
    zf = L / 2
    for lo, hi in (((-dw / 2 - 0.1, 0), (-dw / 2, dh + 0.1)), ((dw / 2, 0), (dw / 2 + 0.1, dh + 0.1))):
        finish(box((lo[0], lo[1], zf - 0.04), (hi[0], hi[1], zf + 0.06)), 'ext_trim', trim, 'metal')
    finish(box((-C / 2, dh + 0.1, zf + 0.04), (C / 2, dh + 0.3, zf + 0.2)), 'ext_trim', trim, 'metal')
    leaf = dw / 2
    for sx in (-1, 1):
        x0 = sx * (dw / 2 + 0.02)
        x1 = sx * (dw / 2 + leaf)
        a, b = sorted((x0, x1))
        finish(box((a, 0.05, zf + 0.12), (b, dh + 0.12, zf + 0.17)), 'ext_door', '#4f4640', 'rib')
        for xe in (a, b):
            finish(box((xe - 0.05, 0.05, zf + 0.15), (xe + 0.05, dh + 0.12, zf + 0.2)), 'ext_trim', trim, 'metal')
        finish(box((a, 0.05, zf + 0.15), (b, 0.15, zf + 0.2)), 'ext_trim', trim, 'metal')
        finish(box((a, dh / 2 - 0.05, zf + 0.15), (b, dh / 2 + 0.05, zf + 0.2)), 'ext_trim', trim, 'metal')
    # The back end's doors are shut: two leaves on the outside face
    for sx in (-1, 1):
        a, b = sorted((0, sx * (dw / 2 + 0.05)))
        finish(box((a, 0.05, -L / 2 - 0.12), (b, dh + 0.12, -L / 2 - 0.07)), 'ext_door', '#4f4640', 'rib')
    finish(box((-C / 2, dh + 0.1, -L / 2 - 0.2), (C / 2, dh + 0.3, -L / 2 - 0.04)), 'ext_trim', trim, 'metal')
    # Girts inside the core walls
    for sx in (-1, 1):
        for y in (1.3, 2.7, 4.1):
            if y < hc - 0.3:
                finish(box((sx * (C / 2 - 0.12), y, -L / 2), (sx * (C / 2 - 0.04), y + 0.14, L / 2)), 'in_wood', '#7b6650', 'wood', group='shell')
        for z in post_zs(D):
            zc = min(max(z, -L / 2 + 0.2), L / 2 - 0.2)
            finish(box((sx * (C / 2 - 0.3), -0.3, zc - 0.13), (sx * (C / 2 - 0.04), hc, zc + 0.13)), 'in_wood', '#6f5a44', 'wood', group='shell')


def workshop():
    D = WS
    W, L, C = D['width'], D['length'], D['core']
    dw, dh = D['door']
    brown, trim, wood = '#5e4130', '#2e2620', '#4a3a2e'
    hc, m = pole_building(D, brown, 'planks', trim, wood, ('in_concrete', '#a29d93', 'concrete'), ('ext_gravel', '#9a9388', 'concrete'))
    walk = (-4.3, -3.35, 0.0, 2.1)      # walk door left of the roll-up door, as in the photo
    win = (3.2, 4.3, 1.05, 2.25)        # window with the AC unit, right of it
    zf = L / 2
    end_wall(D, -L / 2, brown, 'planks')
    end_wall(D, zf, brown, 'planks', holes=[(-dw / 2, dw / 2, -0.1, dh), walk, win])
    # Roll-up door rolled up in its drum (open, so you can go in), brown, guides down the sides
    finish(cyl((-dw / 2, dh - 0.28, zf - 0.35), (dw / 2, dh - 0.28, zf - 0.35), 0.28, 16), 'ext_door', '#5a3f2e', 'rib')
    finish(box((-dw / 2, dh - 0.12, zf - 0.08), (dw / 2, dh, zf + 0.02)), 'ext_door', '#5a3f2e', 'rib')
    for sx in (-1, 1):
        finish(box((sx * dw / 2 - 0.05, 0, zf - 0.12), (sx * dw / 2 + 0.05, dh, zf - 0.04)), 'ext_trim', '#3a332d', 'metal')
    for lo, hi in (((-dw / 2 - 0.12, 0), (-dw / 2, dh + 0.12)), ((dw / 2, 0), (dw / 2 + 0.12, dh + 0.12)), ((-dw / 2 - 0.12, dh), (dw / 2 + 0.12, dh + 0.12))):
        finish(box((lo[0], lo[1], zf - 0.02), (hi[0], hi[1], zf + 0.07)), 'ext_trim', trim, 'metal')
    # Walk door: brown panel door with a small 4-light window, frame, knob
    a, b, h0, h1 = walk
    for lo, hi in (((a - 0.07, 0), (a, h1 + 0.07)), ((b, 0), (b + 0.07, h1 + 0.07)), ((a - 0.07, h1), (b + 0.07, h1 + 0.07))):
        finish(box((lo[0], lo[1], zf - 0.03), (hi[0], hi[1], zf + 0.06)), 'ext_trim', '#d9d4c8', 'metal')
    finish(box((a, 0.0, zf - 0.025), (b, h1, zf + 0.015)), 'ext_door', '#6a4a36', 'planks')
    finish(box((a + 0.25, 1.35, zf + 0.012), (b - 0.25, 1.85, zf + 0.02)), 'glass', '#a9c1cc', None, group='glass', rough=0.05, alpha=0.45, var=0)
    finish(box((a + 0.23, 1.33, zf + 0.01), (b - 0.23, 1.87, zf + 0.016)), 'ext_trim', '#e8e4da', 'metal')
    finish(box((b - 0.14, 1.0, zf + 0.015), (b - 0.08, 1.06, zf + 0.07)), 'ext_trim', '#b8a070', 'metal')
    # Window with a white frame and the AC in its lower half
    a, b, h0, h1 = win
    for lo, hi in (((a - 0.06, h0 - 0.06), (a, h1 + 0.06)), ((b, h0 - 0.06), (b + 0.06, h1 + 0.06)), ((a - 0.06, h1), (b + 0.06, h1 + 0.06)),
                   ((a - 0.06, h0 - 0.08), (b + 0.06, h0)), ((a, (h0 + h1) / 2 - 0.02), (b, (h0 + h1) / 2 + 0.02))):
        finish(box((lo[0], lo[1], zf - 0.03), (hi[0], hi[1], zf + 0.06)), 'ext_trim', '#e8e4da', 'metal')
    finish(box((a, (h0 + h1) / 2, zf - 0.006), (b, h1, zf + 0.006)), 'glass', '#a9c1cc', None, group='glass', rough=0.05, alpha=0.35, var=0)
    finish(B.bevel(box((a + 0.08, h0 + 0.02, zf - 0.3), (b - 0.08, (h0 + h1) / 2 - 0.02, zf + 0.22)), 0.02), 'ext_ac', '#d6d3cb', 'metal')
    for i in range(8):
        y = h0 + 0.08 + i * 0.05
        finish(box((a + 0.16, y, zf + 0.22), (b - 0.16, y + 0.02, zf + 0.235)), 'ext_trim', '#9c9890', 'metal')
    # Porch light over the walk door, gable vent near the peak
    finish(B.bevel(box((-3.9, 2.45, zf + 0.05), (-3.75, 2.7, zf + 0.18)), 0.02), 'in_lamp', '#fff1cc', None, var=0)
    R = D['ridge']
    finish(box((-0.42, R - 1.35, zf + 0.03), (0.42, R - 0.65, zf + 0.08)), 'ext_trim', trim, 'metal')
    for i in range(6):
        y = R - 1.28 + i * 0.1
        finish(box((-0.36, y, zf + 0.07), (0.36, y + 0.05, zf + 0.12)), 'ext_trim', '#3b322b', 'metal')
    # Inside: steel girts and shop lights
    for sx in (-1, 1):
        for y in (1.2, 2.6, 3.8):
            finish(box((sx * (C / 2 - 0.12), y, -L / 2), (sx * (C / 2 - 0.04), y + 0.12, L / 2)), 'in_frame', '#7d8790', 'metal', group='shell')
    for z in (-L / 4, L / 4):
        for x in (-C / 4, C / 4):
            top = y_roof(D, x) - 0.15
            finish(box((x - 0.6, hc - 0.4, z - 0.1), (x + 0.6, hc - 0.34, z + 0.1)), 'in_lamp', '#fff6dc', None, group='shell', var=0)
            finish(cyl((x, hc - 0.34, z), (x, top, z), 0.008, 4), 'in_frame', '#333333', None, group='shell')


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
