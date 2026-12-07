"""The playable bald eagle, modelled in Blender.

Contract with src/animals/eagleModel.ts (glTF axes, the code scales the root by 1.7):
  eagle            root, standing on y = 0, facing +z
    body           pivot at (0, 0.32, 0): banks and pitches; holds the torso, head, tail
      shoulder_l/r pivot at (-/+0.12, 0.06, 0.05) in body; inner wing out along -/+x to 0.5
        elbow_l/r  pivot 0.5 out along the wing; the hand and the primary 'fingers'
      leg_l/r      the legs and talons, hidden in flight

usage: python scripts/blender/props/eagle.py public/models/props/eagle.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, hash3, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

BODY_Y = 0.32
GROUND = (0.0, -1.5, 0.12, -1.6, 0.22)  # shoulder lift, sweep, elbow fold, roll, hand scale (as eagleModel.ts)
DARK = hexc('#2e1d10')
BROWN = hexc('#4a2f1a')
WARM = hexc('#6e4a2a')
WHITE = hexc('#f2eee4')
YELLOW = hexc('#f0b22e')


def attach(obj, parent):
    bpy.context.view_layer.update()
    obj.parent = parent
    obj.matrix_parent_inverse = parent.matrix_world.inverted()


def ellipse_ring(cx, cy, z, w, h, n=20, flat_belly=0.0):
    ring = []
    for k in range(n):
        a = k / n * 2 * math.pi
        y = math.sin(a) * h
        if y < 0:
            y *= 1 - flat_belly
        ring.append((cx + math.cos(a) * w, cy + y, z))
    return ring


def torso():
    # (z, half width, half height, centre y offset) from the tail root to the back of the beak
    prof = [(-0.30, 0.05, 0.03, 0.03), (-0.22, 0.085, 0.07, 0.02), (-0.1, 0.135, 0.12, 0.0), (0.02, 0.155, 0.145, -0.015),
            (0.12, 0.145, 0.14, -0.01), (0.2, 0.11, 0.115, 0.02), (0.26, 0.08, 0.09, 0.06), (0.3, 0.082, 0.09, 0.085),
            (0.35, 0.088, 0.092, 0.1), (0.4, 0.075, 0.08, 0.1), (0.43, 0.055, 0.065, 0.095), (0.45, 0.03, 0.04, 0.09)]
    # smooth the profile with extra rings
    rings = []
    for i in range(len(prof) - 1):
        a, b = prof[i], prof[i + 1]
        for k in range(3):
            t = k / 3
            s = t * t * (3 - 2 * t)
            z = a[0] + (b[0] - a[0]) * t
            w, h, y = (a[j] + (b[j] - a[j]) * s for j in (1, 2, 3))
            rings.append(ellipse_ring(0, BODY_Y + y, z, w, h, 24))
    rings.append(ellipse_ring(0, BODY_Y + prof[-1][3], prof[-1][0], prof[-1][1], prof[-1][2], 24))
    o = new_obj('torso', loft(rings))

    def col(p, n):
        # white head and neck with a ragged feathered edge, brown body, warm feather edges
        edge = 0.255 + 0.03 * (vnoise(p.x * 40, p.y * 40, 3) - 0.5) - 0.02 * smoothstep(0.0, -0.08, p.y - BODY_Y)
        white = smoothstep(edge - 0.01, edge + 0.012, p.z)
        sc = 0.5 + 0.5 * math.sin(p.z * 160 + math.sin(p.x * 90) * 2)
        body = mix(BROWN, WARM, smoothstep(0.55, 0.95, sc) * 0.5 * smoothstep(-0.05, 0.1, n.y))
        body = mix(body, DARK, smoothstep(0.55, 0.75, fbm(p.x * 14, p.y * 14, p.z * 14)) * 0.6)
        head = mix(WHITE, hexc('#d9d3c6'), smoothstep(0.5, 0.8, vnoise(p.x * 60, p.y * 60, p.z * 60)) * 0.5)
        return mix(body, head, white)
    paint(o, col)
    return o


def beak():
    rings = []
    N = 9
    for i in range(N + 1):
        t = i / N
        z = 0.405 + t * 0.15
        w = 0.042 * (1 - t ** 1.8) + 0.005
        h = 0.055 * (1 - t ** 1.3) + 0.007
        cy = BODY_Y + 0.085 + 0.018 * math.sin(t * math.pi * 0.7) - 0.06 * t ** 3  # arched, hooked down at the tip
        rings.append(ellipse_ring(0, cy, z, w, h, 14, flat_belly=0.25))
    o = new_obj('beak', loft(rings))
    paint(o, lambda p, n: mix(YELLOW, hexc('#c98a1c'), smoothstep(0.53, 0.56, p.z) * 0.6))
    return o


def eyes():
    parts = []
    for s in (-1, 1):
        c = (s * 0.066, BODY_Y + 0.108, 0.385)
        iris = new_obj('eye', uv_sphere(c, 0.019, 14, 10))
        paint(iris, lambda p, n, s=s: hexc('#101010') if (n.x * s * 0.75 + n.z * 0.66 > 0.9) else hexc('#f2d24a'))
        brow = new_obj('brow', uv_sphere((s * 0.06, BODY_Y + 0.13, 0.392), 1, 14, 8, (0.032, 0.011, 0.04)))
        paint(brow, lambda p, n: WHITE)
        parts += [iris, brow]
    return parts


def tail():
    def fn(u, v):  # u across, v back
        z = -0.24 - v * 0.34
        w = 0.05 + v * 0.11
        x = (u - 0.5) * 2 * w
        tip = 0.025 * math.cos((u - 0.5) * math.pi) - 0.012 * abs(math.sin(u * math.pi * 6))  # scalloped feather tips
        return (x, BODY_Y + 0.02 + v * 0.01 - 0.01 * (u - 0.5) ** 2, z - tip * v)
    bm = bmesh.new()
    NU, NV = 12, 8
    grid = [[bm.verts.new(P(*fn(i / NU, j / NV))) for j in range(NV + 1)] for i in range(NU + 1)]
    for i in range(NU):
        for j in range(NV):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    o = new_obj('tail', bm)
    m = o.modifiers.new('sol', 'SOLIDIFY'); m.thickness = 0.014; m.offset = 0
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='sol')
    paint(o, lambda p, n: mix(WHITE, hexc('#c9c2b2'), smoothstep(0.6, 1.0, abs(math.sin(math.atan2(p.x, -p.z - 0.1) * 40))) * 0.4))
    return o


def airfoil(le, te, x, y, thick, n=16):
    """Closed wing section at span x: chord from z = le to te, thickest near the leading edge."""
    ring = []
    for k in range(n):
        a = k / n * 2 * math.pi
        v = (1 - math.cos(a)) / 2  # 0 at the leading edge .. 1 at the trailing edge
        z = le + (te - le) * v
        t = thick * (1 - v) ** 1.2 * min(1, v * 6 + 0.25)
        ring.append((x, y + (t if math.sin(a) >= 0 else -t * 0.45) + 0.012 * (1 - v), z))
    return ring


def wing_colour(span0, span1):
    def col(p, n):
        s = abs(p.x)
        top = n.y > 0
        # coverts: warmer scalloped rows near the leading edge; flight feathers dark with shafts
        rows = 0.5 + 0.5 * math.sin(p.z * 70 + math.sin(s * 60) * 1.5)
        covert = smoothstep(-0.02, 0.06, p.z + 0.03 * math.sin(s * 40))
        c = mix(DARK, mix(BROWN, WARM, rows * 0.6), covert)
        shaft = smoothstep(0.92, 1.0, abs(math.sin(s * 95)))
        c = mix(c, hexc('#1a110a'), shaft * (1 - covert) * 0.6)
        if not top:
            c = mix(c, hexc('#5b4a3a'), 0.3)
            c = mix(c, hexc('#2a1d14'), smoothstep(0.6, 0.9, math.sin(p.z * 120)) * 0.3)
        c = mix(c, DARK, smoothstep(0.6, 0.8, fbm(p.x * 9, p.y * 9, p.z * 9)) * 0.15)
        return c
    return col


def inner_wing(side):
    x0 = side * 0.12
    rings = []
    N = 12
    for i in range(N + 1):
        u = i / N
        x = x0 + side * u * 0.5
        le = 0.13 - 0.015 * u
        te = -0.19 + 0.02 * u - 0.012 * abs(math.sin(u * math.pi * 6))  # secondaries
        thick = 0.03 * (1 - 0.4 * u)
        rings.append(airfoil(le, te, x, BODY_Y + 0.06, thick))
    o = new_obj('wing_inner', loft(rings))
    paint(o, wing_colour(0.12, 0.62))
    return o


def outer_wing(side):
    x0 = side * 0.62
    rings = []
    N = 9
    for i in range(N + 1):
        u = i / N
        x = x0 + side * u * 0.28
        le = 0.115 - 0.06 * u ** 1.5
        te = -0.165 + 0.08 * u
        rings.append(airfoil(le, te, x, BODY_Y + 0.06, 0.022 * (1 - 0.5 * u)))
    parts = [new_obj('hand', loft(rings))]
    # six slotted primaries fanning out from the hand: the 'fingers' of a soaring eagle
    for k in range(6):
        f = k / 5
        base = Vector((x0 + side * (0.24 + 0.03 * (1 - abs(f - 0.4))), BODY_Y + 0.06, 0.04 - f * 0.12))
        ang = math.radians(8 - f * 38)  # leading fingers point out and forward, trailing ones swept back
        d = Vector((side * math.cos(ang), 0.0, math.sin(ang)))
        L = 0.2 + 0.06 * math.sin(f * math.pi)
        w = Vector((-d.z, 0, d.x)) * side
        ring_pts = []
        M = 7
        for j in range(M + 1):
            t = j / M
            c = base + d * L * t + Vector((0, 0.01 * t * t, 0))
            hw = 0.03 * (1 - t ** 2.5) + 0.004
            r = []
            for q in range(6):
                a = q / 6 * 2 * math.pi
                r.append(tuple(c + w * math.cos(a) * hw + Vector((0, math.sin(a) * 0.005 * (1 - t), 0))))
            ring_pts.append(r)
        parts.append(new_obj('primary', loft(ring_pts)))
    o = join(parts, 'wing_outer')
    paint(o, wing_colour(0.62, 1.1))
    return o


def leg(side):
    parts = []
    x = side * 0.055
    tr = new_obj('trouser', uv_sphere((x * 1.15, BODY_Y - 0.15, 0.035), 1, 12, 8, (0.048, 0.075, 0.055)))
    paint(tr, lambda p, n: mix(BROWN, WARM, vnoise(p.x * 70, p.y * 70, p.z * 70) * 0.5))
    parts.append(tr)
    shin = new_obj('shin', cylinder((x, BODY_Y - 0.17, 0.035), (x, 0.03, 0.04), 0.017, 0.015, 8))
    paint(shin, lambda p, n: YELLOW)
    parts.append(shin)
    for k, (ang, L) in enumerate(((-0.45, 0.07), (0.0, 0.08), (0.45, 0.07), (math.pi, 0.05))):
        d = Vector((math.sin(ang), 0, math.cos(ang)))
        a = Vector((x, 0.022, 0.045))
        b = a + d * L + Vector((0, -0.01, 0))
        toe = new_obj('toe', cylinder(tuple(a), tuple(b), 0.011, 0.008, 6))
        paint(toe, lambda p, n: YELLOW)
        claw = new_obj('claw', cylinder(tuple(b), tuple(b + d * 0.025 + Vector((0, -0.012, 0))), 0.007, 0.001, 6))
        paint(claw, lambda p, n: hexc('#141210'))
        parts += [toe, claw]
    o = join(parts, 'leg_' + ('l' if side < 0 else 'r') + '_mesh')
    return o


def main():
    reset('props_eagle')
    mat = material('eagle', rough=0.75)
    beak_mat = material('eagle_beak', rough=0.35)
    root = empty('eagle')
    body = empty('body', root, (0, BODY_Y, 0))
    bpy.context.view_layer.update()
    t = join([torso(), tail()], 'eagle_body')
    t.data.materials.append(mat)
    attach(t, body)
    bk = join([beak()] + eyes(), 'eagle_face')
    bk.data.materials.append(beak_mat)
    attach(bk, body)
    for side, sfx in ((-1, 'l'), (1, 'r')):
        sh = empty('shoulder_' + sfx, body, (side * 0.12, 0.06, 0.05))
        el = empty('elbow_' + sfx, sh, (side * 0.5, 0, 0))
        bpy.context.view_layer.update()
        iw = inner_wing(side); iw.name = 'wing_inner_' + sfx
        iw.data.materials.append(mat)
        attach(iw, sh)
        ow = outer_wing(side); ow.name = 'wing_outer_' + sfx
        ow.data.materials.append(mat)
        attach(ow, el)
        lg = empty('leg_' + sfx, body, (side * 0.055, -0.12, 0.03))
        bpy.context.view_layer.update()
        lm = leg(side)
        lm.data.materials.append(beak_mat)
        attach(lm, lg)
    total = 0
    for o in root.children_recursive:
        if o.type == 'MESH':
            total += tri_count(o)
            print(o.name, tri_count(o))
    print('total tris', total)
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, [root], cols=1, size=640, cam_dir=(0.5, 0.9, 0.7), fit=0.7)
        preview(PREVIEW.replace('.png', '-side.png'), [root], cols=1, size=640, cam_dir=(1, 0.15, 0.35), fit=0.7)
        preview(PREVIEW.replace('.png', '-head.png'), [root], cols=1, size=640, cam_dir=(0.6, 0.25, 1), fit=0.42)
        # the ground pose eagleModel.ts uses: wings swept back along the flanks, hands folded over
        lift, sweep, fold, roll, hand = GROUND
        for side, sfx in ((-1, 'l'), (1, 'r')):
            sh = bpy.data.objects['shoulder_' + sfx]
            el = bpy.data.objects['elbow_' + sfx]
            sh.rotation_mode = el.rotation_mode = 'XYZ'
            # three.js rotation (x, y, z) in glTF axes -> Blender (x, -z, y)
            sh.rotation_euler = (roll, -side * lift, -side * sweep)  # Blender XYZ = three YZX here
            el.rotation_euler = (0, 0, -side * fold)
            el.scale = (hand, 0.75, 1)  # Blender y = glTF z
        preview(PREVIEW.replace('.png', '-ground.png'), [root], cols=1, size=640, cam_dir=(0.9, 0.5, -0.6), fit=0.6)
        preview(PREVIEW.replace('.png', '-ground-back.png'), [root], cols=1, size=640, cam_dir=(0.0, 0.45, -1), fit=0.6)


main()
