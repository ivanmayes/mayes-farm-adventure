"""The playable animals' homes, modelled in Blender (src/games/animals/Dens.tsx, eggs/EggScene.tsx).

Contract (glTF axes, metres; vertex colours carry the colour). Each den is an empty root at
its foot centre, the opening facing +z, all under 1.5 m tall, about 3 m across at most:
  fox_den      a grassy earth bank with a dark burrow mouth under arching tree roots, a fan of
               dug dirt in front
  eagle_nest   a broken stump with a wide bowl of sticks on top (rim ~1.3 m), a downy feather
  bear_den     a rock overhang: boulders leaning into a low shelter with a dark mouth and leaves
  snake_rocks  flat sunning rocks (warm, lichen) in a loose ring ~2.3 m round the centre, for the
               snake's den (the Egg Raid game uses the same spot)

usage: python scripts/blender/props/dens.py public/models/props/dens.glb [preview.png]
"""
import os
import sys
import math
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, vnoise, fbm, smoothstep, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

DIRT = hexc('#7a5434')
DIRT_DK = hexc('#3e2a1a')
GRASS = hexc('#5f7a2c')
ROCK = hexc('#8d877c')
ROCK_DK = hexc('#5c574f')
ROCK_WARM = hexc('#a08a6e')
LICHEN = hexc('#b8b46a')
BARK = hexc('#6a5038')
STICK = hexc('#8a6a48')


def tube(points, radii, segs=6, caps=True):
    pts = [Vector(p) for p in points]
    rings = []
    for i, c in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        rings.append([tuple(c + (u * math.cos(k * 2 * math.pi / segs) + w * math.sin(k * 2 * math.pi / segs)) * radii[i]) for k in range(segs)])
    return loft(rings, caps, caps)


def rock(c, size, seed, flat=0.55, sub=2):
    """A lumpy boulder: icosphere pushed about by noise, flattened on top and sunk at the bottom."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    sx, sz = rnd.uniform(0.85, 1.2), rnd.uniform(0.8, 1.15)
    for v in bm.verts:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        k = 1 + 0.35 * (fbm(g.x * 1.3 + seed, g.y * 1.3, g.z * 1.3, 3) - 0.5)
        y = g.y * flat
        if y > 0.25 * flat:
            y = 0.25 * flat + (y - 0.25 * flat) * 0.35  # flattish top
        v.co = P(c[0] + g.x * size * sx * k, c[1] + y * size * k, c[2] + g.z * size * sz * k)
    return bm


def rock_colour(base):
    def f(p, n):
        c = mix(base, ROCK_DK, 0.45 * vnoise(p.x * 3, p.y * 3, p.z * 3) + 0.25 * (n.y < 0))
        c = mix(c, hexc('#c4bdb0'), 0.25 * smoothstep(0.6, 0.9, vnoise(p.x * 14, p.y * 14, p.z * 14)))
        if n.y > 0.5 and vnoise(p.x * 6 + 9, p.y * 6, p.z * 6) > 0.62:
            c = mix(c, LICHEN, 0.7)
        return c
    return f


# ---------------------------------------------------------------- fox
def fox_den():
    root = empty('fox_den')
    # the bank: a lathe-ish mound, open at the front where the burrow goes in
    rnd = random.Random(4)
    segs, rings = 64, []
    for r, y in ((1.5, -0.05), (1.4, 0.08), (1.3, 0.2), (1.15, 0.35), (1.0, 0.5), (0.7, 0.72), (0.35, 0.82), (0.0, 0.86)):
        ring = []
        for k in range(segs):
            a = k * 2 * math.pi / segs
            x, z = math.cos(a), math.sin(a)
            lump = fbm(x * 1.5 + 2, r, z * 1.5, 3) - 0.5
            rr = r * (1.0 + 0.15 * lump) * (1.0 if z < 0 else 0.85 + 0.15 * (1 - z))
            ring.append((rr * x * 1.15, y + 0.12 * lump * (r > 0.1), rr * z - 0.25))
        rings.append(ring)
    bank = loft(rings, cap_start=False, cap_end=True)
    o = new_obj('bank', bank, material('den_dirt', 1.0), parent=root)

    def bank_col(p, n):
        c = mix(DIRT, DIRT_DK, 0.3 * vnoise(p.x * 5, p.y * 5, p.z * 5))
        grassy = smoothstep(0.55, 0.85, n.y) * smoothstep(0.15, 0.4, p.y)
        return mix(c, mix(GRASS, hexc('#7d8f3a'), vnoise(p.x * 8, 0, p.z * 8)), grassy)
    paint(o, bank_col)
    # find the bank's front surface (ray from the front) so the mouth and roots sit on it
    from mathutils.bvhtree import BVHTree
    bpy.context.view_layer.update()
    tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())

    def front(x, y):
        hit = tree.ray_cast(P(x, y, 3.0), P(0, 0, -1))
        return (hit[0].y * -1) if hit[0] is not None else 0.6  # Blender -y = glTF z
    # cut the bank open where the burrow goes in (the lip hides the ragged edge)
    bmc = bmesh.new()
    bmc.from_mesh(o.data)
    cut = []
    for f in bmc.faces:
        c = f.calc_center_median()
        g = Vector((c.x, c.z, -c.y))
        if g.z > 0.2 and (g.x / 0.36) ** 2 + ((g.y - 0.2) / 0.22) ** 2 < 1.0:
            cut.append(f)
    bmesh.ops.delete(bmc, geom=cut, context='FACES')
    bmc.to_mesh(o.data)
    bmc.free()
    # the burrow mouth: a dark tunnel into the bank with a lip of dug dirt round it
    rings, lip = [], []
    for d, s in ((-0.03, 1.0), (0.1, 0.92), (0.3, 0.78), (0.55, 0.6)):
        ring = []
        for a in [k * 2 * math.pi / 18 for k in range(18)]:
            x = 0.34 * s * math.cos(a)
            y = 0.04 + 0.3 * s * (0.5 + 0.5 * math.sin(a))
            ring.append((x, y, front(x, y) - d))
        rings.append(ring)
    m = new_obj('mouth', loft(rings, cap_start=False, cap_end=True), material('den_hole', 1.0), parent=root)
    m.data.materials[0].use_backface_culling = False
    paint(m, lambda p, n: hexc('#140c07'))
    pts = []
    for k in range(21):
        a = -0.15 + k * (math.pi + 0.3) / 20
        x = 0.4 * math.cos(a)
        y = 0.03 + 0.36 * (0.5 + 0.5 * math.sin(a))
        pts.append((x, y, front(x, y) + 0.02))
    lipo = new_obj('lip', tube(pts, [0.07] * 21, 8), material('den_dirt', 1.0), parent=root)
    paint(lipo, lambda p, n: mix(hexc('#8c6440'), DIRT, vnoise(p.x * 9, p.y * 9, p.z * 9)))
    # loose clods spilled in front of the hole
    for i in range(16):
        x, z = rnd.uniform(-0.7, 0.7), rnd.uniform(0.15, 0.9)
        cb = bmesh.new()
        bmesh.ops.create_icosphere(cb, subdivisions=1, radius=rnd.uniform(0.04, 0.09))
        zz = front(0, 0.05) + z
        for v in cb.verts:
            v.co.z *= 0.55
            v.co += P(x, 0.01, zz)
        cl = new_obj('clod', cb, material('den_dirt', 1.0), smooth=False, parent=root)
        paint(cl, lambda p, n: mix(hexc('#8c6440'), DIRT, vnoise(p.x * 9, p.y * 9, p.z * 9)))
    # tree roots: out of the bank above the hole, arching over it and down either side
    roots = []
    for k, x0 in enumerate((-0.55, -0.2, 0.2, 0.55)):
        sx = -1 if x0 < 0 else 1
        pts = []
        for t in [i / 6 for i in range(7)]:
            x = x0 * 0.4 + sx * (0.25 + 0.4 * abs(x0)) * t
            y = 0.85 - 0.8 * t * t + 0.1 * math.sin(t * math.pi)
            y = max(y, 0.02)
            pts.append((x, y, front(x, y) + 0.05 * math.sin(t * math.pi) + 0.02))
        rad = [0.06 - 0.03 * i / 6 for i in range(7)]
        roots.append(new_obj('root', tube(pts, rad, 7), material('den_bark', 0.9), parent=root))
    rj = join(roots, 'fox_roots')
    rj.parent = root
    paint(rj, lambda p, n: mix(BARK, hexc('#8a6c4c'), 0.5 * vnoise(p.x * 20, p.y * 20, p.z * 20)))
    return root


# ---------------------------------------------------------------- eagle
def eagle_nest():
    root = empty('eagle_nest')
    rnd = random.Random(7)
    # broken stump, flaring roots at the foot, a jagged top
    rings = []
    for y, r in ((0.0, 0.62), (0.08, 0.5), (0.25, 0.42), (0.6, 0.4), (0.82, 0.39)):
        rings.append([((r + (0.1 * max(0.0, math.sin(a * 5)) if y < 0.1 else 0)) * math.cos(a), y + (0.06 * math.sin(a * 7) if y > 0.8 else 0), r * math.sin(a))
                      for a in [k * 2 * math.pi / 20 for k in range(20)]])
    stump = loft(rings, cap_start=False, cap_end=True)
    s = new_obj('stump', stump, material('nest_bark', 0.95), smooth=False, parent=root)
    paint(s, lambda p, n: hexc('#c9a87a') if n.y > 0.8 and p.y > 0.6 else mix(BARK, hexc('#4a3626'), 0.5 * vnoise(p.x * 4, p.y * 30, p.z * 4)))
    # the bowl of sticks: rings of sticks laid tangentially, flaring out
    sticks = []
    for layer in range(6):
        y = 0.82 + layer * 0.08
        r = 0.55 + layer * 0.07
        n = 16 + layer * 2
        for k in range(n):
            a = k * 2 * math.pi / n + rnd.uniform(0, 0.4)
            L = rnd.uniform(0.5, 0.8)
            t = Vector((-math.sin(a), rnd.uniform(-0.1, 0.1), math.cos(a)))
            c = Vector((r * math.cos(a), y + rnd.uniform(-0.02, 0.02), r * math.sin(a)))
            p0, p1 = c - t * L / 2, c + t * L / 2
            mid = (p0 + p1) / 2 + Vector((rnd.uniform(-0.03, 0.03), rnd.uniform(0, 0.03), 0))
            sticks.append(new_obj('stick', tube([tuple(p0), tuple(mid), tuple(p1)], [0.022, 0.025, 0.016], 5), material('nest_stick', 0.9), parent=root))
    # a soft lining inside and a floor
    floor = uv_sphere((0, 0.92, 0), 0.62, 18, 8, (1, 0.22, 1))
    sticks.append(new_obj('lining', floor, material('nest_stick', 0.9), parent=root))
    nj = join(sticks, 'nest_sticks')
    nj.parent = root
    paint(nj, lambda p, n: hexc('#b8a27a') if (math.hypot(p.x, p.z) < 0.5 and p.y > 0.9) else mix(STICK, hexc('#5a4430'), 0.6 * vnoise(p.x * 25, p.y * 25, p.z * 25)))
    # one downy white feather on the rim
    fb = bmesh.new()
    vs = [fb.verts.new(P(*q)) for q in ((0.55, 1.28, 0.25), (0.62, 1.3, 0.22), (0.8, 1.33, 0.32), (0.66, 1.31, 0.33))]
    fb.faces.new(vs)
    fo = new_obj('feather', fb, material('nest_feather', 0.8), smooth=False, parent=root)
    fo.data.materials[0].use_backface_culling = False
    paint(fo, lambda p, n: hexc('#f4efe6'))
    return root


# ---------------------------------------------------------------- bear
def bear_den():
    root = empty('bear_den')
    parts = []
    # side boulders, a big slab leaning across them as the roof, smaller rocks round about
    spec = [((-1.0, 0.45, -0.1), 0.75, 1), ((1.0, 0.4, -0.15), 0.7, 2), ((0.0, 0.5, -0.9), 0.8, 3),
            ((-1.55, 0.2, 0.55), 0.38, 4), ((1.5, 0.18, 0.6), 0.32, 5), ((0.5, 0.12, 1.1), 0.22, 6), ((-0.6, 0.1, 1.2), 0.18, 7)]
    for c, size, seed in spec:
        parts.append(new_obj('boulder', rock(c, size, seed, flat=0.75), material('den_rock', 0.9), smooth=False, parent=root))
    slab = rock((0.0, 1.05, -0.15), 1.25, 11, flat=0.28)
    for v in slab.verts:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        v.co.z += 0.12 * g.z  # tip the front edge down a little
    parts.append(new_obj('slab', slab, material('den_rock', 0.9), smooth=False, parent=root))
    rj = join(parts, 'bear_rocks')
    rj.parent = root
    paint(rj, rock_colour(ROCK))
    # the dark mouth under the slab
    mb = bmesh.new()
    rim = [mb.verts.new(P(0.5 * math.cos(a), 0.05 + 0.6 * max(0.0, math.sin(a)), 0.25)) for a in [k * math.pi / 12 for k in range(13)]]
    back = [mb.verts.new(P(0.4 * math.cos(a), 0.05 + 0.45 * max(0.0, math.sin(a)), -0.45)) for a in [k * math.pi / 12 for k in range(13)]]
    for k in range(12):
        mb.faces.new((rim[k], rim[k + 1], back[k + 1], back[k]))
    mb.faces.new(back)
    bmesh.ops.recalc_face_normals(mb, faces=mb.faces)
    m = new_obj('bear_mouth', mb, material('den_hole', 1.0), smooth=True, parent=root)
    m.data.materials[0].use_backface_culling = False
    paint(m, lambda p, n: hexc('#100a06'))
    # leaf litter fanned in front
    rnd = random.Random(12)
    leaves = []
    for _ in range(60):
        a = rnd.uniform(0.1, math.pi - 0.1)
        r = rnd.uniform(0.3, 1.4)
        x, z = r * math.cos(a), 0.3 + r * math.sin(a) * 0.8
        s = rnd.uniform(0.05, 0.09)
        rot = rnd.uniform(0, 6.28)
        lb = bmesh.new()
        quad = [(0, s), (s * 0.5, 0), (0, -s), (-s * 0.5, 0)]
        vs = [lb.verts.new(P(x + q[0] * math.cos(rot) - q[1] * math.sin(rot), 0.015 + rnd.uniform(0, 0.01), z + q[0] * math.sin(rot) + q[1] * math.cos(rot))) for q in quad]
        lb.faces.new(vs)
        leaves.append(new_obj('leaf', lb, material('den_leaf', 0.9), smooth=False, parent=root))
    lj = join(leaves, 'bear_leaves')
    lj.parent = root
    lj.data.materials[0].use_backface_culling = False
    lr = random.Random(3)
    cols = [hexc('#a8642a'), hexc('#c08a3a'), hexc('#7a4a24'), hexc('#9a7a3a')]
    me = lj.data
    if 'Col' not in me.color_attributes:
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    ca = me.color_attributes['Col']
    for poly in me.polygons:
        c = cols[lr.randrange(4)]
        for li in poly.loop_indices:
            ca.data[li].color = (*c, 1.0)
    return root


# ---------------------------------------------------------------- snake
def snake_rocks():
    root = empty('snake_rocks')
    parts = []
    # the same six spots as the Egg Raid's code rocks (centre offsets, radius, squash)
    spec = [(-0.4, -0.5, 0.95, 0.42), (0.7, -0.9, 0.7, 0.55), (-1.2, 0.3, 0.6, 0.6),
            (0.2, 0.7, 0.55, 0.5), (1.1, 0.2, 0.45, 0.6), (-0.9, -1.3, 0.5, 0.55)]
    for i, (dx, dz, r, squash) in enumerate(spec):
        parts.append(new_obj('sun_rock', rock((dx, r * squash * 0.12, dz), r, 20 + i, flat=squash * 0.75), material('den_rock', 0.9), smooth=False, parent=root))
    rj = join(parts, 'snake_rock_mesh')
    rj.parent = root
    paint(rj, rock_colour(ROCK_WARM))
    return root


def main():
    reset('props_dens')
    roots = [fox_den(), eagle_nest(), bear_den(), snake_rocks()]
    for r in roots:
        print(r.name, sum(tri_count(c) for c in r.children_recursive if c.type == 'MESH'), 'tris')
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('den_bark', 'bark', 0.5, 0.5), ('nest_bark', 'bark', 0.6, 0.6)]))
    export(OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=2, size=480, cam_dir=(0.6, 0.55, 1.0), fit=0.85)


main()
