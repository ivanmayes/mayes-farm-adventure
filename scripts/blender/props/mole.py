"""The storybook mole, modelled in Blender: one smooth velvety body and head with a sheen,
a pink star nose, spade digging paws with cream claws, back feet, a ringed tail and glossy
bead eyes with catchlights. src/games/mole/moleModel.ts clones it (playable mole, Deep Dig,
Garden Guard) and falls back to its code mole until it loads.

Contract (glTF axes, metres, faces +z, about 0.4 m nose to tail; same pivots as the code mole):
  mole                 root, feet on y = 0
    body   (0, 0.1, 0)  body_fur (material mole_fur), body_skin (back feet), body_eyes
      snout (0, 0, 0.215)  snout_mesh, star nose at +z
      pawL  (0.1, -0.04, 0.1), pawR (-0.1, -0.04, 0.1)   palms flat, claws towards +z;
                           the game turns them outwards (rotation z +-0.9, y +-0.35)
      tail  (0, 0, -0.17)  tail_mesh along -z (the game tips it up, rotation x -0.4)
  molehill             fresh crumbly molehill, 0.3 m round, about 0.17 m high, base at y = 0

usage: python scripts/blender/props/mole.py public/models/props/mole.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, join, export, preview, tri_count, subsurf)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

PINK = hexc('#f2a7b4')
NOSE = hexc('#e9879a')
CLAW = hexc('#f6eadc')

# (z, half width, half height, centre y) along the body, tail end to nose
PROFILE = [(-0.168, 0.012, 0.012, 0.0), (-0.155, 0.05, 0.047, 0.0), (-0.13, 0.08, 0.074, 0.001),
           (-0.09, 0.101, 0.089, 0.002), (-0.03, 0.112, 0.096, 0.0), (0.03, 0.108, 0.092, 0.002),
           (0.08, 0.094, 0.083, 0.006), (0.115, 0.082, 0.075, 0.009), (0.15, 0.074, 0.068, 0.01),
           (0.185, 0.06, 0.055, 0.007), (0.208, 0.044, 0.041, 0.003), (0.222, 0.02, 0.02, 0.0)]


def interp(z):
    for a, b in zip(PROFILE, PROFILE[1:]):
        if a[0] <= z <= b[0]:
            t = (z - a[0]) / (b[0] - a[0])
            t = t * t * (3 - 2 * t)
            return tuple(a[i] + (b[i] - a[i]) * t for i in range(1, 4))
    return PROFILE[-1][1:] if z > 0 else PROFILE[0][1:]


def body_fur():
    rings = []
    NA, NZ = 28, 32
    z0, z1 = PROFILE[0][0], PROFILE[-1][0]
    for i in range(NZ + 1):
        z = z0 + (z1 - z0) * (0.5 - 0.5 * math.cos(math.pi * i / NZ))
        rx, ry, cy = interp(z)
        ring = []
        for k in range(NA):
            a = k / NA * 2 * math.pi
            c, s = math.cos(a), math.sin(a)
            e = 2.3
            r = (abs(c) ** e + abs(s) ** e) ** (-1 / e)
            yy = s * r * ry * (0.78 if s < 0 else 1.0)  # flatter belly
            fluff = 1 + (vnoise(c * 3, s * 3, z * 25) - 0.5) * 0.05
            ring.append((c * r * rx * fluff, cy + yy * fluff, z))
        rings.append(ring)
    o = new_obj('body_fur', loft(rings))
    subsurf(o, 1)

    def col(p, n):
        up = smoothstep(-0.6, 0.9, n.y)
        c = mix(hexc('#6a5f68'), hexc('#3a3139'), up)  # silvery belly, dark back
        streak = fbm(p.x * 90, p.y * 90, p.z * 18)  # fur lies tail-wards
        c = mix(c, hexc('#262026'), smoothstep(0.35, 0.75, streak) * 0.55)
        c = mix(c, hexc('#7d7079'), smoothstep(0.62, 0.85, vnoise(p.x * 140, p.y * 140, p.z * 30)) * 0.35)  # silver tips
        c = mix(c, hexc('#5a4d55'), smoothstep(0.17, 0.215, p.z) * 0.5)  # paler round the snout
        return c
    paint(o, col)
    return o


def surface(obj, z, side, up):
    """Point on the fur surface: cast towards the body axis from direction (side, up) at z."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get())
    d = Vector((side, up, 0)).normalized()
    _, _, cy = interp(z)
    start = Vector((d.x * 0.5, cy + d.y * 0.5, z))
    hit = bvh.ray_cast(P(*start), P(*(-d)) - P(0, 0, 0))
    loc, nrm = hit[0], hit[1]
    return Vector((loc.x, loc.z, -loc.y)), Vector((nrm.x, nrm.z, -nrm.y))


def eyes(fur):
    parts = []
    for s in (1, -1):
        p, n = surface(fur, 0.192, s * 0.75, 0.62)
        c = p - n * 0.004
        parts.append(new_obj('eye', uv_sphere(tuple(c), 0.0115, 14, 10)))
        g = c + n * 0.0095 + Vector((0, 0.004, 0.003))
        parts.append(new_obj('glint', uv_sphere(tuple(g), 0.0035, 8, 6)))
    o = join(parts, 'body_eyes')

    def col(p, n):
        return hexc('#ffffff') if any((p - Vector(q)).length < 0.0045 for q in GLINTS) else hexc('#140f12')
    GLINTS = []
    for s in (1, -1):
        p, n = surface(fur, 0.192, s * 0.75, 0.62)
        GLINTS.append(tuple(p - n * 0.004 + n * 0.0095 + Vector((0, 0.004, 0.003))))
    paint(o, col)
    return o


def back_feet():
    parts = []
    for s in (1, -1):
        sole = new_obj('foot', uv_sphere((s * 0.07, -0.083, -0.1), 1, 12, 8, scale=(0.026, 0.011, 0.036)))
        parts.append(sole)
        for k in range(5):
            a = (k - 2) * 0.28
            x, z = s * 0.07 + math.sin(a) * 0.022, -0.1 + 0.03 + math.cos(a) * 0.006
            parts.append(new_obj('toe', uv_sphere((x, -0.086, z), 1, 6, 4, scale=(0.005, 0.004, 0.011))))
    o = join(parts, 'body_skin')
    paint(o, lambda p, n: mix(PINK, CLAW, smoothstep(-0.075, -0.064, p.z) * 0.8))
    return o


def snout():
    rings = []
    NA = 16
    for i, (z, r, dy) in enumerate([(-0.03, 0.036, 0.0), (0.0, 0.031, -0.002), (0.025, 0.026, -0.004), (0.037, 0.022, -0.005)]):
        rings.append([(math.cos(k / NA * 2 * math.pi) * r, dy + math.sin(k / NA * 2 * math.pi) * r * 0.88, z) for k in range(NA)])
    parts = [new_obj('snout', loft(rings, cap_start=False))]
    # the star: a button nose with a ring of fleshy tendrils, fat and friendly
    parts.append(new_obj('button', uv_sphere((0, -0.005, 0.04), 1, 14, 8, scale=(0.017, 0.015, 0.008))))
    for s in (1, -1):  # nostrils
        parts.append(new_obj('nostril', uv_sphere((s * 0.006, -0.004, 0.0465), 0.0028, 8, 6)))
    N = 12
    for i in range(N):
        a = i / N * 2 * math.pi
        c, s = math.cos(a), math.sin(a)
        pts = [Vector((c * 0.016, -0.005 + s * 0.015, 0.038)), Vector((c * 0.03, -0.005 + s * 0.027, 0.044)),
               Vector((c * 0.038, -0.005 + s * 0.034, 0.046))]
        rs = [0.006, 0.0048, 0.0028]
        rr = []
        for p, r in zip(pts, rs):
            d = (pts[-1] - pts[0]).normalized()
            u = d.cross(Vector((0, 0, 1))).normalized(); w = d.cross(u).normalized()
            rr.append([tuple(p + (u * math.cos(k / 6 * 2 * math.pi) + w * math.sin(k / 6 * 2 * math.pi)) * r) for k in range(6)])
        parts.append(new_obj('tendril', loft(rr)))
    o = join(parts, 'snout_mesh')

    def col(p, n):
        r = math.hypot(p.x, p.y + 0.005)
        c = mix(PINK, NOSE, smoothstep(0.03, 0.04, p.z))
        return mix(c, hexc('#f7c3cc'), smoothstep(0.028, 0.038, r) * smoothstep(0.04, 0.045, p.z))  # pale tips
    paint(o, col)
    return o


def paw(name):
    """A broad spade palm, slightly cupped, with five cream claws towards +z."""
    parts = [new_obj('palm', uv_sphere((0, 0, 0), 1, 16, 10, scale=(0.046, 0.017, 0.05)))]
    pm = parts[0]
    for v in pm.data.vertices:  # cup it: edges up, centre down
        g = Vector((v.co.x, v.co.z, -v.co.y))
        g.y += (g.x ** 2 + g.z ** 2) * 2.2 - 0.002
        v.co = P(*g)
    for i in range(5):
        a = (i - 2) * 0.3
        base = Vector((math.sin(a) * 0.04, 0.002, 0.036 + math.cos(a) * 0.008))
        d = Vector((math.sin(a) * 0.5, -0.25, 1)).normalized()
        rings = []
        for t, r in ((0, 0.0078), (0.5, 0.0062), (0.85, 0.004), (1, 0.0022)):
            c = base + d * (0.016 * t) + Vector((0, -0.005 * t * t, 0))
            u = d.cross(Vector((0, 1, 0))).normalized(); w = d.cross(u).normalized()
            rings.append([tuple(c + (u * math.cos(k / 8 * 2 * math.pi) + w * math.sin(k / 8 * 2 * math.pi) * 0.7) * r) for k in range(8)])
        parts.append(new_obj('claw', loft(rings)))
    o = join(parts, name)

    def col(p, n):
        claw = smoothstep(0.038, 0.046, p.z + abs(p.x) * 0.2)
        c = mix(PINK, hexc('#e48f9f'), smoothstep(0.2, -0.6, n.y) * 0.5)  # creased under-palm
        return mix(c, CLAW, claw)
    paint(o, col)
    return o


def tail():
    rings = []
    for i in range(9):
        t = i / 8
        r = 0.012 * (1 - 0.7 * t) * (1 + 0.08 * math.cos(t * 40))  # ringed
        rings.append([(math.cos(k / 10 * 2 * math.pi) * r, math.sin(k / 10 * 2 * math.pi) * r, -0.075 * t) for k in range(10)])
    o = new_obj('tail_mesh', loft(rings))
    paint(o, lambda p, n: mix(PINK, hexc('#d98e9c'), 0.5 + 0.5 * math.cos(p.z * 520)))
    return o


def molehill():
    """A heap of fresh loose earth: a lumpy dome with crumbs and clods rolled down its sides."""
    bm = bmesh.new()
    NA, NR = 20, 7
    top = bm.verts.new(P(0, 0.165, 0))
    rings = []
    for i in range(1, NR + 1):
        t = i / NR
        ring = []
        for k in range(NA):
            a = k / NA * 2 * math.pi
            r = 0.3 * t * (1 + (vnoise(math.cos(a) * 2, math.sin(a) * 2, t * 3) - 0.5) * 0.25)
            h = 0.165 * (1 - t ** 2.4) ** 0.8 * (1 + (vnoise(math.cos(a) * 9, math.sin(a) * 9, t * 9) - 0.5) * 0.35)
            ring.append(bm.verts.new(P(math.cos(a) * r, max(h, 0.0) - (0.01 if i == NR else 0), math.sin(a) * r)))
        rings.append(ring)
    for k in range(NA):
        bm.faces.new((top, rings[0][(k + 1) % NA], rings[0][k]))
    for a, b in zip(rings, rings[1:]):
        for k in range(NA):
            j = (k + 1) % NA
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts = [new_obj('mound', bm)]
    import random
    rnd = random.Random(7)
    for i in range(16):  # clods
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0.04, 0.29)
        h = 0.165 * max(0.0, 1 - (r / 0.3) ** 2.4) ** 0.8
        size = rnd.uniform(0.014, 0.034)
        parts.append(new_obj('clod', uv_sphere((math.cos(a) * r, h + size * 0.3, math.sin(a) * r), size, 6, 4, scale=(1, 0.7, 1.1))))
    for c in parts[1:]:  # crumbly clods, smooth mound
        for p in c.data.polygons:
            p.use_smooth = False
    o = join(parts, 'molehill_mesh')

    def col(p, n):
        g = fbm(p.x * 70, p.y * 70, p.z * 70)
        c = mix(hexc('#1f150d'), hexc('#5a3e28'), smoothstep(0.3, 0.7, g))
        c = mix(c, hexc('#6f5640'), smoothstep(0.5, 0.9, n.y) * smoothstep(0.55, 0.8, g) * 0.6)  # drying crumbs on top
        return mix(c, hexc('#2c1e14'), smoothstep(0.03, 0.0, p.y) * 0.5)  # damp at the foot
    paint(o, col)
    return o


def fur_material():
    m = material('mole_fur', rough=0.95)
    bsdf = m.node_tree.nodes['Principled BSDF']
    for k, v in (('Sheen Weight', 0.7), ('Sheen Roughness', 0.35), ('Sheen Tint', (0.75, 0.72, 0.78, 1))):
        if k in bsdf.inputs:
            bsdf.inputs[k].default_value = v
    return m


def main():
    reset('props_mole')
    root = empty('mole')
    body = empty('body', root, (0, 0.1, 0))
    fur = body_fur()
    fur.data.materials.append(fur_material())
    eye = eyes(fur)
    eye.data.materials.append(material('mole_eye', rough=0.08))
    skin = material('mole_skin', rough=0.6)
    feet = back_feet()
    feet.data.materials.append(skin)
    for o in (fur, eye, feet):
        o.parent = body
    sn = empty('snout', body, (0, 0, 0.215))
    s = snout(); s.data.materials.append(skin); s.parent = sn
    for nm, x in (('pawL', 0.1), ('pawR', -0.1)):
        node = empty(nm, body, (x, -0.04, 0.1))
        p = paw(nm + '_mesh'); p.data.materials.append(skin); p.parent = node
    tn = empty('tail', body, (0, 0, -0.17))
    t = tail(); t.data.materials.append(skin); t.parent = tn
    hill_root = empty('molehill')
    hill = molehill(); hill.data.materials.append(material('molehill', rough=1.0)); hill.parent = hill_root
    for o in bpy.data.objects:
        if o.type == 'MESH':
            print(o.name, tri_count(o))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, [root, hill_root], cols=2, size=520, cam_dir=(0.9, 0.5, 1.0), fit=0.7)


main()
