"""Garden Guard's props, modelled in Blender (src/games/whack/GardenScene.tsx).

Contract (glTF axes, metres; vertex colours carry the colour). Every part is an empty root
with its meshes under it, so clones and modelPart() keep meshopt's node transforms:
  carrot        a carrot half in the soil, origin at the soil line: orange shoulder to y 0.12,
                root tip at y -0.14, feathery tops to about y 0.42
  hard_hat      yellow hard hat, origin at the rim centre, dome r 0.16, brim r 0.21, ridge along z
  cat_decoy     the barn cat popping out of a hole, origin at hole level, facing +z, about
                0.42 wide x 0.55 tall. Children cat_ear_l / cat_ear_r pivot at the ear base
                (the game twitches them)
  mallet_handle wooden handle along +y, the grip (pivot) at the origin, to y 0.62
  mallet_head   barrel head 0.3 long along x, r 0.11, two dark bands, centred at the origin
                (the game puts it at y 0.66 on the handle)
  scarecrow     2.1 m pole with a 1.4 m crossbar, shirt, straw head with a stitched face and a
                straw hat; origin at the pole foot, faces +z
  mound         dirt ring round a hole: outer r 0.66 (sinks to y -0.03), lip at y 0.16, opening
                r 0.26 at y 0.1, origin at the hole centre on the ground

usage: python scripts/blender/props/garden.py public/models/props/garden.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, vnoise, fbm, smoothstep, material, new_obj, empty, paint,  # noqa: E402
                 loft, cylinder, uv_sphere, join, subsurf, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

ORANGE = hexc('#f07a1c')
LEAF = hexc('#5aa335')
LEAF_DK = hexc('#3d7a24')
YELLOW = hexc('#f7b500')
CAT = hexc('#e98a2c')
CAT_DK = hexc('#9a4510')
CREAM = hexc('#ffe9c8')
PINK = hexc('#e0849a')
WOOD = hexc('#b5814a')
WOOD_DK = hexc('#6b4a2b')
STRAW = hexc('#e2c26c')
SHIRT = hexc('#b8452c')
DENIM = hexc('#3f5f8a')
SOIL = hexc('#74502f')
SOIL_DK = hexc('#4a301c')


def ring(cx, y, cz, r, n, sx=1.0, sz=1.0, wob=None):
    out = []
    for k in range(n):
        a = k * 2 * math.pi / n
        rr = r * (1 + (wob(a) if wob else 0))
        out.append((cx + rr * math.cos(a) * sx, y, cz + rr * math.sin(a) * sz))
    return out


def double_sided(m):
    m.use_backface_culling = False
    return m


def tube(points, radii, segs=8, caps=True):
    """A tube along a polyline of glTF points with a radius per point."""
    pts = [Vector(p) for p in points]
    rings = []
    for i, c in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        rings.append([tuple(c + (u * math.cos(k * 2 * math.pi / segs) + w * math.sin(k * 2 * math.pi / segs)) * radii[i])
                      for k in range(segs)])
    return loft(rings, caps, caps)


# ---------------------------------------------------------------- carrot
def carrot():
    root = empty('carrot')
    # tapered root: rounded shoulder, little growth rings, a crooked tip
    rings = []
    ys = [0.12, 0.118, 0.11, 0.095, 0.07, 0.04, 0.0, -0.04, -0.075, -0.105, -0.125, -0.138]
    for y in ys:
        t = (0.12 - y) / 0.26
        r = 0.058 * (math.sin(min(1, t * 6) * math.pi / 2) ** 0.6) * (1 - t) ** 0.85 + 0.004
        bend = 0.012 * t * t
        rings.append(ring(bend, y, 0, r, 14, wob=lambda a, y=y: 0.06 * math.sin(a * 3 + y * 40) * (y < 0.09)))
    bm = loft(rings, cap_start=False, cap_end=True)
    o = new_obj('carrot_root', bm, material('carrot_skin', 0.62), parent=root)
    paint(o, lambda p, n: mix(mix(ORANGE, hexc('#c85a10'), 0.55 * smoothstep(0.6, 1.0, math.sin(p.y * 210) * 0.5 + 0.5)),
                              hexc('#8fae3a'), smoothstep(0.1, 0.122, p.y) * 0.6))
    # feathery tops: four curving stalks, each with pairs of little leaflets
    parts = []
    for i in range(4):
        a = i * math.pi / 2 + 0.4
        lean = 0.32 + 0.08 * (i % 2)
        h = 0.3 + 0.04 * (i % 3)
        pts, rad = [], []
        for k in range(7):
            t = k / 6
            out = math.sin(lean) * h * t * (0.6 + 0.6 * t)
            pts.append((math.cos(a) * out, 0.11 + h * t * (1 - 0.25 * t), math.sin(a) * out))
            rad.append(0.007 * (1 - 0.6 * t) + 0.002)
        parts.append(new_obj('stalk', tube(pts, rad, 5), material('carrot_leaf', 0.75), parent=root))
        # leaflets along the upper stalk
        for k in range(2, 7):
            c = Vector(pts[k])
            d = (Vector(pts[min(k + 1, 6)]) - Vector(pts[k - 1])).normalized()
            side = d.cross(Vector((0, 1, 0))).normalized()
            if side.length < 0.1:
                side = Vector((1, 0, 0))
            s = 0.035 * (1.15 - k / 7)
            for sg in (-1, 1):
                tip = c + side * sg * s * 1.6 + d * s * 0.9 + Vector((0, s * 0.3, 0))
                mid1 = c + side * sg * s * 0.8 + d * s * 0.9 + Vector((0, s * 0.35, 0))
                mid2 = c + side * sg * s * 0.9 + d * s * 0.1
                lb = bmesh.new()
                vs = [lb.verts.new(P(*v)) for v in (c, mid2, tip, mid1)]
                lb.faces.new(vs)
                parts.append(new_obj('leaflet', lb, double_sided(material('carrot_leaf', 0.75)), smooth=False, parent=root))
    tops = join(parts, 'carrot_tops')
    tops.parent = root
    paint(tops, lambda p, n: mix(LEAF_DK, LEAF, 0.4 + 0.6 * min(1, (p.y - 0.1) / 0.3)))
    return root


# ---------------------------------------------------------------- hard hat
def hard_hat():
    root = empty('hard_hat')
    # dome: a little longer front to back, flattening into a sweat band at the rim
    rings = []
    for k in range(10):
        t = k / 9
        th = t * math.pi / 2
        r = 0.16 * math.cos(th)
        y = 0.16 * math.sin(th) * 0.95 + 0.012
        rings.append(ring(0, y, 0, max(r, 0.001), 28, sz=1.08))
    dome = loft(rings, cap_start=False, cap_end=False)
    parts = [new_obj('dome', dome, material('hat_shell', 0.35), parent=root)]
    # brim: a flat ring, wider at the front peak
    inner = ring(0, 0.012, 0, 0.155, 28, sz=1.08)
    outer = ring(0, 0.004, 0, 0.21, 28, sz=1.08, wob=lambda a: 0.18 * max(0.0, math.sin(a)) ** 3)
    under = ring(0, -0.008, 0, 0.21, 28, sz=1.08, wob=lambda a: 0.18 * max(0.0, math.sin(a)) ** 3)
    low = ring(0, -0.004, 0, 0.155, 28, sz=1.08)
    parts.append(new_obj('brim', loft([inner, outer, under, low, inner], False, False), material('hat_shell', 0.35), parent=root))
    # three ribs over the top, front to back
    for x, h in ((0.0, 0.014), (-0.06, 0.007), (0.06, 0.007)):
        pts, rad = [], []
        for k in range(9):
            a = -math.pi / 2 + 0.25 + k * (math.pi - 0.5) / 8
            zz = math.sin(a) * 0.172
            yy = math.cos(a) * 0.152 * math.sqrt(max(0, 1 - (x / 0.16) ** 2)) + 0.012
            pts.append((x * (1 + 0.1 * math.cos(a)), yy + 0.004, zz))
            rad.append(h)
        parts.append(new_obj('rib', tube(pts, rad, 6), material('hat_shell', 0.35), parent=root))
    o = join(parts, 'hard_hat_mesh')
    o.parent = root
    paint(o, lambda p, n: mix(YELLOW, hexc('#c99a10'), 0.25 * (n.y < -0.3)))
    # a green sticker on the front
    st = bmesh.new()
    bmesh.ops.create_circle(st, cap_ends=True, radius=0.03, segments=12)
    for v in st.verts:
        v.co = P(v.co.x, 0.085 + v.co.y, 0.152)
    s = new_obj('sticker', st, double_sided(material('hat_sticker', 0.5)), smooth=False, parent=root)
    paint(s, lambda p, n: hexc('#3f8f3a'))
    return root


# ---------------------------------------------------------------- cat
def cat_decoy():
    root = empty('cat_decoy')
    fur = material('cat_fur', 0.85)
    parts = [
        new_obj('body', uv_sphere((0, 0.06, -0.02), 0.17, 20, 14, (1.0, 1.08, 0.95)), fur, parent=root),
        new_obj('head', uv_sphere((0, 0.31, 0.01), 0.19, 24, 16, (1.1, 0.9, 0.98)), fur, parent=root),
        new_obj('muzzle', uv_sphere((0, 0.262, 0.148), 0.068, 14, 10, (1.25, 0.72, 0.8)), fur, parent=root),
    ]
    for s in (-1, 1):
        parts.append(new_obj('cheek', uv_sphere((s * 0.11, 0.27, 0.07), 0.09, 14, 10, (1.0, 0.85, 0.9)), fur, parent=root))
        parts.append(new_obj('paw', uv_sphere((s * 0.09, 0.13, 0.17), 0.048, 12, 8, (1.0, 0.8, 1.25)), fur, parent=root))
    # tail curling up the side
    pts, rad = [], []
    for k in range(10):
        t = k / 9
        pts.append((0.08 + 0.12 * math.sin(t * 2.2), -0.02 + 0.42 * t, -0.16 - 0.06 * math.sin(t * 3.0)))
        rad.append(0.034 - 0.012 * t)
    parts.append(new_obj('tail', tube(pts, rad, 10), fur, parent=root))
    body = join(parts, 'cat_body')
    body.parent = root

    def coat(p, n):
        c = CAT
        # tabby stripes round the body and over the head
        stripe = math.sin(math.atan2(p.x, p.z) * 5 + p.y * 18)
        if p.y > 0.33:
            stripe = math.sin(p.x * 55) if abs(p.x) < 0.09 and n.z > 0.2 else stripe
        c = mix(c, CAT_DK, 0.85 * smoothstep(0.25, 0.75, stripe))
        # cream muzzle, chest and paws
        if (p.z > 0.11 and 0.2 < p.y < 0.29 and abs(p.x) < 0.11) or (p.z > 0.1 and p.y < 0.2) or (p.y < 0.17 and p.z > 0.13):
            c = CREAM
        return mix(c, mix(c, CAT_DK, 0.3), 0.3 * vnoise(p.x * 30, p.y * 30, p.z * 30))
    paint(body, coat)
    # eyes: big green with a slit pupil and a white glint, a pink nose
    face = []
    for s in (-1, 1):
        face.append(new_obj('eye', uv_sphere((s * 0.075, 0.34, 0.158), 0.04, 16, 12, (1.0, 1.15, 0.55)), material('cat_eye', 0.15), parent=root))
    eyes = join(face, 'cat_eyes')
    eyes.parent = root

    def eye(p, n):
        ex = 0.075 if p.x > 0 else -0.075
        dx = abs(p.x - ex)
        if n.z < 0.2:
            return hexc('#1a1a1a')
        if dx < 0.009 and abs(p.y - 0.34) < 0.03:
            return hexc('#101010')
        if (p.x - ex + 0.016) ** 2 + (p.y - 0.355) ** 2 < 0.009 ** 2:
            return hexc('#ffffff')
        return mix(hexc('#3aa04a'), hexc('#c8e05a'), smoothstep(0.32, 0.37, p.y))
    paint(eyes, eye)
    nose = bmesh.new()
    a = [bm_v for bm_v in (nose.verts.new(P(-0.022, 0.296, 0.205)), nose.verts.new(P(0.022, 0.296, 0.205)),
                           nose.verts.new(P(0, 0.274, 0.214)), nose.verts.new(P(0, 0.292, 0.222)))]
    nose.faces.new((a[0], a[2], a[3])); nose.faces.new((a[2], a[1], a[3])); nose.faces.new((a[1], a[0], a[3]))
    nose.faces.new((a[0], a[1], a[2]))
    bmesh.ops.recalc_face_normals(nose, faces=nose.faces)
    no = new_obj('cat_nose', nose, material('cat_nose', 0.5), smooth=False, parent=root)
    paint(no, lambda p, n: PINK)
    # ears: pivots at the base, pink inside
    for s, name in ((-1, 'cat_ear_l'), (1, 'cat_ear_r')):
        piv = empty(name, parent=root, at=(s * 0.11, 0.43, -0.01))
        piv.rotation_euler = (0, -s * 0.28, 0)  # tip outward (Blender y = -glTF z, so rotate about Blender y)
        eb = bmesh.new()
        base = [eb.verts.new(P(x, 0, z)) for x, z in ((-0.07, -0.035), (0.07, -0.035), (0.07, 0.015), (-0.07, 0.015))]
        tip = eb.verts.new(P(0, 0.16, -0.015))
        for i in range(4):
            eb.faces.new((base[i], base[(i + 1) % 4], tip))
        eb.faces.new(list(reversed(base)))
        bmesh.ops.recalc_face_normals(eb, faces=eb.faces)
        bmesh.ops.subdivide_edges(eb, edges=eb.edges[:], cuts=1, use_grid_fill=True)
        e = new_obj(name + '_m', eb, fur, smooth=False, parent=piv)
        bpy.context.view_layer.update()
        ex = s * 0.11
        paint(e, lambda p, n, ex=ex: PINK if n.z > 0.5 and abs(p.x - ex) < 0.045 - (p.y - 0.43) * 0.3 and p.y < 0.55 else CAT)
    # whiskers: thin strands off the muzzle
    wh = []
    for s in (-1, 1):
        for k in range(3):
            y0 = 0.262 + (k - 1) * 0.012
            wh.append(new_obj('whisker', tube([(s * 0.06, y0, 0.18), (s * 0.2, y0 + (k - 1) * 0.03 + 0.01, 0.2)], [0.0025, 0.0015], 4, False),
                              material('cat_whisker', 0.6), parent=root))
    w = join(wh, 'cat_whiskers')
    w.parent = root
    paint(w, lambda p, n: hexc('#f4f0e8'))
    return root


# ---------------------------------------------------------------- mallet
def mallet_handle():
    root = empty('mallet_handle')
    rings = []
    for y, r in ((-0.075, 0.0), (-0.072, 0.02), (-0.065, 0.031), (-0.05, 0.03), (-0.04, 0.027), (0.1, 0.025),
                 (0.3, 0.023), (0.5, 0.022), (0.6, 0.024), (0.62, 0.0)):
        rings.append(ring(0, y, 0, max(r, 0.0005), 12))
    o = new_obj('handle', loft(rings, False, False), material('handle_wood', 0.7), parent=root)
    paint(o, lambda p, n: mix(WOOD, hexc('#d8a76a'), 0.3 * vnoise(p.x * 80, p.y * 6, p.z * 80)))
    # leather grip wrap round the hand
    wraps = []
    for k in range(7):
        y = -0.035 + k * 0.024
        rr = 0.03 if y < 0 else 0.0285
        tb = bmesh.new()
        bmesh.ops.create_cone(tb, cap_ends=False, segments=12, radius1=rr, radius2=rr, depth=0.02)
        for v in tb.verts:
            v.co = P(v.co.x, y + v.co.z + 0.006 * math.sin(math.atan2(v.co.y, v.co.x)), -v.co.y)
        wraps.append(new_obj('wrap', tb, double_sided(material('grip_leather', 0.8)), parent=root))
    g = join(wraps, 'grip')
    g.parent = root
    paint(g, lambda p, n: mix(hexc('#5d3d22'), hexc('#7a5232'), vnoise(p.x * 60, p.y * 60, p.z * 60)))
    return root


def mallet_head():
    root = empty('mallet_head')
    rings = []
    xs = [-0.15, -0.15, -0.148, -0.14, -0.1, -0.05, 0.0, 0.05, 0.1, 0.14, 0.148, 0.15, 0.15]
    for i, x in enumerate(xs):
        bulge = 0.11 + 0.008 * math.cos(x / 0.15 * math.pi / 2)
        r = 0.0 if i in (0, len(xs) - 1) else (bulge - 0.01 if i in (1, len(xs) - 2) else bulge)
        if i in (2, len(xs) - 3):
            r = bulge - 0.003
        rings.append([(x, r * math.cos(k * 2 * math.pi / 24), r * math.sin(k * 2 * math.pi / 24)) for k in range(24)])
    o = new_obj('head_wood', loft(rings, False, False), material('mallet_wood', 0.65), parent=root)

    def grain(p, n):
        if abs(n.x) > 0.8:  # end grain: growth rings
            rr = math.hypot(p.y, p.z)
            return mix(hexc('#c99a62'), hexc('#8a5f35'), 0.5 + 0.5 * math.sin(rr * 160))
        return mix(hexc('#c58b52'), hexc('#9a6a3a'), 0.55 * smoothstep(0.3, 0.9, vnoise(p.x * 9, p.y * 70, p.z * 70)))
    paint(o, grain)
    bands = []
    for s in (-1, 1):
        rr = [(s * 0.135 + dx, 0.121) for dx in (-0.017, 0.017)]
        rings = [[(x, r * math.cos(k * 2 * math.pi / 24), r * math.sin(k * 2 * math.pi / 24)) for k in range(24)] for x, r in
                 [(rr[0][0], 0.117), rr[0], rr[1], (rr[1][0], 0.117)]]
        bands.append(new_obj('band', loft(rings, False, False), material('mallet_band_metal', 0.45, 0.6), parent=root))
    b = join(bands, 'mallet_bands')
    b.parent = root
    paint(b, lambda p, n: hexc('#4a4038'))
    return root


# ---------------------------------------------------------------- scarecrow
def scarecrow():
    root = empty('scarecrow')
    wood = material('crow_wood', 0.85)
    poles = [new_obj('pole', tube([(0, 0, 0), (0.01, 1.0, 0.0), (0, 2.02, 0)], [0.055, 0.05, 0.045], 8), wood, parent=root),
             new_obj('bar', tube([(-0.72, 1.55, 0.0), (0, 1.56, 0.0), (0.72, 1.54, 0)], [0.035, 0.04, 0.035], 8), wood, parent=root)]
    pw = join(poles, 'scarecrow_poles')
    pw.parent = root
    paint(pw, lambda p, n: mix(hexc('#6b4c30'), hexc('#8a6a45'), vnoise(p.x * 8, p.y * 30, p.z * 8)))
    # the shirt: a boxy torso with sleeves along the crossbar, patched, with a belt of twine
    cloth = material('crow_cloth', 0.95)
    rings = []
    for y, hw, hd in ((1.06, 0.25, 0.13), (1.1, 0.26, 0.14), (1.3, 0.25, 0.15), (1.5, 0.29, 0.15), (1.62, 0.25, 0.13), (1.66, 0.1, 0.08)):
        rings.append([(hw * math.copysign(abs(math.cos(a)) ** 0.6, math.cos(a)), y + 0.02 * math.sin(a * 3), hd * math.copysign(abs(math.sin(a)) ** 0.6, math.sin(a)))
                      for a in [k * 2 * math.pi / 20 for k in range(20)]])
    shirt = [new_obj('torso', loft(rings, False, True), cloth, parent=root)]
    for s in (-1, 1):
        pts = [(s * 0.22, 1.55, 0), (s * 0.45, 1.545, 0.0), (s * 0.62, 1.535, 0.0)]
        shirt.append(new_obj('sleeve', tube(pts, [0.1, 0.085, 0.09], 10, False), cloth, parent=root))
    sh = join(shirt, 'scarecrow_shirt')
    sh.parent = root
    subsurf(sh, 2)

    def plaid(p, n):
        c = SHIRT
        if math.sin(p.x * 60) > 0.6 or math.sin(p.y * 60) > 0.6:
            c = mix(c, hexc('#5a1e14'), 0.6)
        if 0.05 < p.x < 0.16 and 1.25 < p.y < 1.37 and p.z > 0.05:  # a denim patch
            c = DENIM
        if 1.09 < p.y < 1.13:
            c = hexc('#c7a46a')
        return c
    paint(sh, plaid)
    # straw sticking out of the cuffs and the shirt bottom
    straw = []
    import random
    rnd = random.Random(3)
    spots = [(s * 0.66, 1.54, 0, s, 0) for s in (-1, 1) for _ in range(9)] + [(0, 1.06, 0, 0, -1) for _ in range(14)]
    for x, y, z, dx, dy in spots:
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0, 0.07 if dx else 0.2)
        if dx:
            p0 = (x, y + math.cos(a) * r, z + math.sin(a) * r)
            p1 = (x + dx * rnd.uniform(0.08, 0.16), p0[1] + rnd.uniform(-0.08, 0.03), p0[2] + rnd.uniform(-0.04, 0.04))
        else:
            p0 = (math.cos(a) * r, y, math.sin(a) * r * 0.55)
            p1 = (p0[0] + rnd.uniform(-0.04, 0.04), y - rnd.uniform(0.08, 0.17), p0[2] + rnd.uniform(-0.03, 0.03))
        straw.append(new_obj('straw', tube([p0, p1], [0.007, 0.003], 4, False), material('crow_hay', 0.95), parent=root))
    # head: a burlap sack, lumpy, tied at the neck, a stitched smile and button eyes
    hb = uv_sphere((0, 1.92, 0), 0.2, 20, 14, (1.0, 1.08, 0.95))
    for v in hb.verts:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        v.co += (v.co - P(0, 1.92, 0)).normalized() * 0.012 * (vnoise(g.x * 9, g.y * 9, g.z * 9) - 0.5)
    head = new_obj('sack', hb, material('crow_burlap', 0.95), parent=root)

    def sack(p, n):
        c = hexc('#c9a86e')
        c = mix(c, hexc('#a88850'), 0.5 * (math.sin(p.x * 300) * math.sin(p.y * 300) > 0.2))
        return c
    paint(head, sack)
    # stitched smile: short dark stitches across an arc on the front
    st = []
    for k in range(9):
        x0 = -0.1 + k * 0.025
        y0 = 1.86 + 3.0 * x0 * x0
        z0 = math.sqrt(max(0.0, (0.2 * 0.95) ** 2 * (1 - (x0 / 0.2) ** 2 - ((y0 - 1.92) / 0.216) ** 2))) + 0.004
        st.append(new_obj('stitch', tube([(x0 - 0.009, y0 + 0.01, z0), (x0 + 0.009, y0 - 0.01, z0)], [0.004, 0.004], 4), material('crow_thread', 0.8), parent=root))
        st.append(new_obj('stitch', tube([(x0 - 0.012, y0, z0 - 0.002), (x0 + 0.012, y0, z0 - 0.002)], [0.0035, 0.0035], 4), material('crow_thread', 0.8), parent=root))
    stj = join(st, 'scarecrow_smile')
    stj.parent = root
    paint(stj, lambda p, n: hexc('#2a1a10'))
    knot = new_obj('neck_tie', tube([(-0.09, 1.735, 0.0), (0.0, 1.725, 0.08), (0.09, 1.735, 0.0)], [0.018] * 3, 6), material('crow_twine', 0.9), parent=root)
    paint(knot, lambda p, n: hexc('#8a6a40'))
    buttons = []
    for s in (-1, 1):
        bb = bmesh.new()
        bmesh.ops.create_cone(bb, cap_ends=True, segments=12, radius1=0.032, radius2=0.03, depth=0.012)
        for v in bb.verts:
            v.co = P(s * 0.075 + v.co.x, 1.96 + v.co.y, 0.188 + v.co.z)
        buttons.append(new_obj('button', bb, material('crow_button', 0.4), smooth=False, parent=root))
    bt = join(buttons, 'scarecrow_eyes')
    bt.parent = root
    paint(bt, lambda p, n: hexc('#1e1e1e') if math.hypot(p.x - math.copysign(0.075, p.x) + 0.008, p.y - 1.965) > 0.007 else hexc('#5a5a5a'))
    # straw hat: wide floppy brim, a crown with a band
    rings = []
    for r, y in ((0.0, 2.27), (0.12, 2.27), (0.17, 2.24), (0.18, 2.1), (0.2, 2.07), (0.3, 2.06), (0.4, 2.03)):
        rings.append(ring(0, y, 0, max(r, 0.001), 28, wob=lambda a, r=r: 0.05 * math.sin(a * 3 + 1) * (r > 0.25)))
    hat = loft(rings, False, False)
    for v in hat.verts:  # droop the brim at the front and back
        g = Vector((v.co.x, v.co.z, -v.co.y))
        rr = math.hypot(g.x, g.z)
        if rr > 0.22:
            v.co.z -= 0.05 * ((rr - 0.22) / 0.2) * abs(math.sin(math.atan2(g.z, g.x)))
    ho = new_obj('hat', hat, double_sided(material('crow_hay', 0.95)), parent=root)
    straw.append(ho)
    sw = join(straw, 'scarecrow_straw')
    sw.parent = root
    paint(sw, lambda p, n: hexc('#8a3a24') if 2.1 < p.y < 2.14 and math.hypot(p.x, p.z) < 0.2 else mix(STRAW, hexc('#b89a48'), 0.5 * vnoise(p.x * 40, p.y * 40, p.z * 40)))
    return root


# ---------------------------------------------------------------- mound
def mound():
    root = empty('mound')
    # lathe profile (r, y) like the old code mound, then lumped up with clods of dirt
    prof = [(0.255, 0.07), (0.26, 0.1), (0.29, 0.15), (0.33, 0.165), (0.38, 0.155), (0.46, 0.115), (0.55, 0.055), (0.62, 0.0), (0.67, -0.03)]
    segs = 40
    rings = []
    for r, y in prof:
        rr = []
        for k in range(segs):
            a = k * 2 * math.pi / segs
            x, z = math.cos(a), math.sin(a)
            lump = fbm(x * 2.2 + 3, r * 4, z * 2.2, 3) - 0.5
            k_in = 0.0 if r > 0.6 else 1.0
            rr.append(((r + 0.04 * lump * k_in) * x, y + 0.05 * lump * k_in * (1 if r > 0.27 else 0.3), (r + 0.04 * lump * k_in) * z))
        rings.append(rr)
    bm = loft(rings, False, False)
    parts = [new_obj('mound_ring', bm, material('mound_soil', 1.0), parent=root)]
    # loose clods on the slope
    import random
    rnd = random.Random(11)
    for _ in range(14):
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0.34, 0.6)
        y = 0.16 - (r - 0.34) * 0.6
        s = rnd.uniform(0.022, 0.045)
        cb = bmesh.new()
        bmesh.ops.create_icosphere(cb, subdivisions=1, radius=s)
        for v in cb.verts:
            v.co.x *= rnd.uniform(0.8, 1.3); v.co.z *= 0.7
            v.co += P(math.cos(a) * r, y + s * 0.3, math.sin(a) * r)
        parts.append(new_obj('clod', cb, material('mound_soil', 1.0), smooth=False, parent=root))
    o = join(parts, 'mound_mesh')
    o.parent = root

    def soil(p, n):
        rr = math.hypot(p.x, p.z)
        c = mix(SOIL, hexc('#8c6038'), 0.4 * vnoise(p.x * 25, p.y * 25, p.z * 25))
        c = mix(c, SOIL_DK, smoothstep(0.32, 0.26, rr) * 0.8)  # darker damp dirt down the throat
        c = mix(c, SOIL_DK, 0.35 * smoothstep(0.5, 0.67, rr))  # blends into the bed's tilled soil
        return c
    paint(o, soil)
    return root


def main():
    reset('props_garden')
    roots = [carrot(), hard_hat(), cat_decoy(), mallet_handle(), mallet_head(), scarecrow(), mound()]
    for r in roots:
        n = sum(tri_count(c) for c in r.children_recursive if c.type == 'MESH')
        print(r.name, n, 'tris')
    from surface import texture_all
    print('textured materials:', texture_all(keys=[
        ('handle_wood', 'wood', 0.25, 0.3), ('mallet_wood', 'wood', 0.3, 0.35), ('crow_wood', 'bark', 0.6, 0.5),
        ('crow_hay', 'hay', 0.3, 0.4), ('mallet_band_metal', 'metal', 0.2, 0.3),
        ('crow_cloth', 'seat', 0.4, 0.3), ('crow_burlap', 'hay', 0.15, 0.25)]))
    export(OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=420, cam_dir=(0.7, 0.45, 1.0), fit=0.8)


main()
