"""Course gates and rings (every race, the barrel race, ridge rings, drone courses), modelled in
Blender. src/games/Games.tsx CourseView swaps them in for its code cylinders, box and torus.

Contract (glTF axes, metres; vertex colours carry the colour; local -z is the way through):
  gate_post   striped race pole, 1 m tall from y 0 (the game stretches it to the gate height),
              radius 0.12, a little rope binding every band
  gate_cap    gold ball finial and pennant, sitting on y 0 (put on top of the stretched pole)
  gate_foot   square timber foot with stakes, sitting on y 0, 0.6 m across
  banner      canvas banner 1 m wide (x -0.5..0.5, the game stretches it to the gate width),
              0.7 m tall centred on y 0, red border, cream field, a slight belly, rope ends
  ring        striped hoop, radius 1 in the x-y plane, tube 0.06 (scaled evenly to the ring)
  cattle_post old split oak gate post, 0.24 m square, 1.6 m tall centred on the origin
              (Dirt Rally cattle gate; matches the box collider in race/props.ts)
  cattle_fence 12 m of old three-board fence along z with two line posts, centred on the
              origin, y -0.55..0.55 (the rail collider), boards on the +x face
  tube_gate   5-bar galvanised tube field gate 3.6 m long along +z from its hinge at the
              origin, 1.15 m tall from y 0 (swung back along the fence beside the gateway)
  ghost_runner a running figure 1.75 m tall, feet at y 0, facing -z, one smooth mesh
              (the race ghost on foot; the game draws it translucent pale blue)

usage: python scripts/blender/props/course.py public/models/props/course.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, vnoise, hash3, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, cylinder, sheet, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

RED = hexc('#c8402e')
CREAM = hexc('#f3ead2')
WOOD = hexc('#9a7447')
WOOD_DARK = hexc('#6b4c2c')
GOLD = hexc('#e8b440')
ROPE = hexc('#c8b48a')
BLUE = hexc('#3d6fb3')


def paint_faces(obj, fn):
    """Crisp colour bands: every corner of a face takes the colour at the face's centre."""
    me = obj.data
    if 'Col' not in me.color_attributes:
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    col = me.color_attributes['Col']
    mw = obj.matrix_world
    for poly in me.polygons:
        v = mw @ poly.center
        n = (mw.to_3x3() @ poly.normal).normalized()
        c = fn(Vector((v.x, v.z, -v.y)), Vector((n.x, n.z, -n.y)))
        for li in poly.loop_indices:
            col.data[li].color = (c[0], c[1], c[2], 1.0)


def gate_post():
    root = empty('gate_post')
    segs = 14
    rings = []
    n = 24
    for i in range(n + 1):
        y = i / n
        rings.append([(0.12 * math.cos(k * 2 * math.pi / segs), y, 0.12 * math.sin(k * 2 * math.pi / segs)) for k in range(segs)])
    pole = new_obj('gate_post_mesh', loft(rings), material('course_paint', 0.45), parent=root)

    def col(p, nrm):
        band = int(p.y * 6) % 2
        c = RED if band == 0 else CREAM
        # worn edges: a little grain so it reads as painted wood
        return mix(c, mix(c, WOOD, 0.35), 0.4 * vnoise(p.x * 30, p.y * 60, p.z * 30))
    paint_faces(pole, col)
    return root


def gate_cap():
    root = empty('gate_cap')
    ball = new_obj('cap_ball', uv_sphere((0, 0.13, 0), 0.13, 16, 10), material('course_gold', 0.3, 0.6), parent=root)
    collar = new_obj('cap_collar', cylinder((0, 0, 0), (0, 0.04, 0), 0.15, 0.13, 14), material('course_gold', 0.3, 0.6), parent=root)
    for o in (ball, collar):
        paint(o, lambda p, n: mix(GOLD, hexc('#fff0b0'), max(0.0, n.y) * 0.4))
    # a little pennant on a pin above the ball, waving toward +x
    pin = new_obj('cap_pin', cylinder((0, 0.24, 0), (0, 0.62, 0), 0.012, 0.01, 6), material('course_gold', 0.3, 0.6), parent=root)
    paint(pin, lambda p, n: GOLD)
    pen = sheet(lambda u, v: (0.015 + u * 0.32, 0.6 - v * 0.2 * (1 - u * 0.85) - u * 0.02, 0.03 * math.sin(u * 5.5)), 10, 3)
    bmesh.ops.solidify(pen, geom=pen.faces[:], thickness=0.006)
    flag = new_obj('cap_flag', pen, material('course_paint', 0.45), parent=root)
    paint(flag, lambda p, n: mix(BLUE, hexc('#5a8fd6'), p.x * 2))
    o = join([ball, collar, pin, flag], 'gate_cap_mesh')
    o.parent = root
    return root


def gate_foot():
    root = empty('gate_foot')
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        g = Vector((v.co.x * 0.6, (v.co.z + 0.5) * 0.14, -v.co.y * 0.6))
        v.co = P(*g)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.02, segments=2, affect='EDGES')
    foot = new_obj('gate_foot_mesh', bm, material('course_wood', 0.85), smooth=False, parent=root)
    parts = [foot]
    for sx in (-1, 1):
        for sz in (-1, 1):
            s = new_obj('stake', cylinder((sx * 0.24, 0.16, sz * 0.24), (sx * 0.24, -0.12, sz * 0.24), 0.03, 0.008, 6), material('course_wood', 0.85), parent=root)
            parts.append(s)
    o = join(parts, 'gate_foot_mesh')
    paint(o, lambda p, n: mix(WOOD_DARK, WOOD, 0.4 + 0.6 * vnoise(p.x * 3, p.y * 40, p.z * 3)))
    return root


def banner():
    root = empty('banner')
    H = 0.7

    def surf(u, v):
        x = -0.5 + u
        y = H / 2 - v * H - 0.03 * math.sin(math.pi * u)  # a little sag in the middle
        z = 0.02 * math.sin(math.pi * u) * (0.6 + v)  # bellies out a touch with the wind
        return (x, y, z)
    edges = [0, 0.1, 0.125, 0.14]
    vs = sorted({e / H for e in edges} | {1 - e / H for e in edges} | {0.5})
    bm = bmesh.new()
    grid = [[bm.verts.new(P(*surf(i / 40, v))) for v in vs] for i in range(41)]
    for i in range(40):
        for j in range(len(vs) - 1):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.02)
    cloth = new_obj('banner_cloth', bm, material('course_cloth', 0.85), parent=root)

    def col(p, n):
        # border: in y only (the game stretches x), red bands top and bottom with a cream pin stripe
        d = H / 2 - abs(p.y + 0.03 * math.sin(math.pi * (p.x + 0.5)))
        if d < 0.1:
            c = RED
        elif d < 0.125:
            c = CREAM
        elif d < 0.14:
            c = RED
        else:
            c = CREAM
        return c
    paint_faces(cloth, col)
    # rope ties at each end, round the posts' line
    parts = [cloth]
    for sx in (-1, 1):
        for y in (H / 2 - 0.08, -H / 2 + 0.08):
            r = new_obj('tie', cylinder((sx * 0.5, y, 0), (sx * 0.5, y - 0.06, 0), 0.03, 0.03, 8), material('course_cloth', 0.85), parent=root)
            paint(r, lambda p, n: ROPE)
            parts.append(r)
    o = join(parts, 'banner_mesh')
    o.parent = root
    return root


def ring():
    root = empty('ring')
    R, r = 1.0, 0.06
    nu, nv = 96, 10
    rings = []
    for i in range(nu + 1):
        a = i / nu * 2 * math.pi
        c = Vector((math.cos(a) * R, math.sin(a) * R, 0))
        out = Vector((math.cos(a), math.sin(a), 0))
        rings.append([tuple(c + (out * math.cos(k * 2 * math.pi / nv) + Vector((0, 0, 1)) * math.sin(k * 2 * math.pi / nv)) * r) for k in range(nv)])
    bm = loft(rings[:-1] + [rings[0]], False, False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    o = new_obj('ring_mesh', bm, material('course_paint', 0.45), parent=root)

    def col(p, n):
        a = math.atan2(p.y, p.x)
        band = int((a + math.pi) / (2 * math.pi) * 16) % 2
        return RED if band == 0 else CREAM
    paint_faces(o, col)
    return root


def box(c, half, rot_y=0.0, bevel=0.01):
    """Bevelled box at glTF centre c with half sizes."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    cy, sy = math.cos(rot_y), math.sin(rot_y)
    for v in bm.verts:
        x, y, z = v.co.x * half[0], v.co.z * half[1], -v.co.y * half[2]
        x, z = x * cy + z * sy, -x * sy + z * cy
        v.co = P(c[0] + x, c[1] + y, c[2] + z)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES')
    return bm


OAK = hexc('#8a7560')
OAK_DARK = hexc('#5a4a3a')
OAK_GREY = hexc('#9a958c')


def weathered(p, n):
    g = vnoise(p.x * 6, p.y * 1.5, p.z * 6)
    streak = vnoise(p.x * 40, p.y * 2, p.z * 40)
    c = mix(OAK_DARK, OAK, 0.35 + 0.5 * g)
    return mix(c, OAK_GREY, 0.45 * streak * max(0.0, n.y + 0.4))


def cattle_post():
    root = empty('cattle_post')
    bm = box((0, 0, 0), (0.12, 0.8, 0.12), bevel=0.025)
    # a rough, slightly tapered top
    for v in bm.verts:
        if v.co.z > 0.7:
            v.co.x *= 0.9
            v.co.y *= 0.9
            v.co.z += 0.04 * (hash3(v.co.x * 9, v.co.y * 9, 1) - 0.5)
    o = new_obj('cattle_post_mesh', bm, material('course_wood', 0.85), smooth=False, parent=root)
    paint(o, weathered)
    return root


def cattle_fence():
    root = empty('cattle_fence')
    parts = []
    for z in (-2.0, 2.0):
        parts.append(new_obj('lp', box((0, 0, z), (0.07, 0.55, 0.07), bevel=0.015), material('course_wood', 0.85), smooth=False, parent=root))
    for i, y in enumerate((0.38, 0.0, -0.38)):
        for seg in range(3):
            z0, z1 = -6 + seg * 4, -6 + (seg + 1) * 4
            sag = 0.02 * (hash3(seg, i, 3) - 0.5)
            b = box((0.09, y + sag, (z0 + z1) / 2), (0.02, 0.075, (z1 - z0) / 2 + 0.06), rot_y=0.004 * (hash3(seg, i, 7) - 0.5), bevel=0.008)
            parts.append(new_obj('board', b, material('course_wood', 0.85), smooth=False, parent=root))
    o = join(parts, 'cattle_fence_mesh')
    o.parent = root
    paint(o, weathered)
    return root


def tube_gate():
    root = empty('tube_gate')
    mat = material('course_galv', 0.35, 0.85)
    L, H, r = 3.6, 1.15, 0.022
    parts = [new_obj('hinge', cylinder((0, 0.05, 0.02), (0, H, 0.02), r * 1.3, segs=10), mat, parent=root),
             new_obj('end', cylinder((0, 0.05, L), (0, H, L), r * 1.3, segs=10), mat, parent=root)]
    for i in range(5):
        y = 0.12 + i * (H - 0.17) / 4
        parts.append(new_obj('bar', cylinder((0, y, 0.02), (0, y, L), r, segs=8), mat, parent=root))
    # diagonal brace and a hanging chain loop at the latch end
    parts.append(new_obj('brace', cylinder((0, 0.12, 0.05), (0, H - 0.05, L * 0.55), r * 0.9, segs=8), mat, parent=root))
    o = join(parts, 'tube_gate_mesh')
    o.parent = root
    paint(o, lambda p, n: mix(hexc('#9aa3a6'), hexc('#d5dcdd'), 0.5 + 0.5 * vnoise(p.z * 3, p.y * 3, 0)))
    return root


def ghost_runner():
    """A mid-stride runner: torso, head, arms and legs as smooth tubes, joined and subdivided."""
    root = empty('ghost_runner')
    T = []

    def limb(a, b, r0, r1):
        T.append(new_obj('l', cylinder(a, b, r0, r1, segs=10), None, parent=root))
    hip_l, hip_r = (-0.1, 0.95, 0), (0.1, 0.95, 0)
    T.append(new_obj('torso', uv_sphere((0, 1.22, 0.02), 0.2, 14, 10, scale=(1, 1.45, 0.75)), None, parent=root))
    T.append(new_obj('head', uv_sphere((0, 1.62, -0.03), 0.115, 14, 10, scale=(0.92, 1.05, 1)), None, parent=root))
    limb((0, 1.45, 0), (0, 1.53, -0.02), 0.05, 0.05)
    # legs: left forward (-z), right back
    limb(hip_l, (-0.1, 0.6, -0.28), 0.085, 0.06); limb((-0.1, 0.6, -0.28), (-0.1, 0.1, -0.2), 0.06, 0.045)
    limb((-0.1, 0.1, -0.2), (-0.1, 0.05, -0.38), 0.045, 0.04)
    limb(hip_r, (0.1, 0.55, 0.22), 0.085, 0.06); limb((0.1, 0.55, 0.22), (0.1, 0.45, 0.62), 0.06, 0.045)
    limb((0.1, 0.45, 0.62), (0.1, 0.5, 0.78), 0.045, 0.04)
    # arms: opposite to legs
    limb((-0.22, 1.42, 0.02), (-0.26, 1.15, 0.2), 0.05, 0.04); limb((-0.26, 1.15, 0.2), (-0.24, 1.2, 0.0), 0.04, 0.035)
    limb((0.22, 1.42, 0.02), (0.25, 1.17, -0.18), 0.05, 0.04); limb((0.25, 1.17, -0.18), (0.22, 1.32, -0.38), 0.04, 0.035)
    o = join(T, 'ghost_runner_mesh')
    o.parent = root
    o.data.materials.append(material('course_ghost', 0.3))
    paint(o, lambda p, n: hexc('#bfe3ff'))
    return root


def main():
    reset('props_course')
    roots = [gate_post(), gate_cap(), gate_foot(), banner(), ring(), cattle_post(), cattle_fence(), tube_gate(), ghost_runner()]
    for r in roots:
        for c in r.children:
            print(r.name, c.name, tri_count(c))
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('course_wood', 'wood'), ('course_paint', 'paint'), ('course_galv', 'metal'), ('course_gold', 'chrome')]))
    export(OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=5)


main()
