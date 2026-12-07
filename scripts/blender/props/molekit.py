"""The playable mole's world, modelled in Blender (src/games/mole/MoleView.tsx and DeepDigView.tsx).

Contract (glTF axes, metres; vertex colours carry the colour). Every part is an empty root:
  hawk        soft storybook red-tail: no talons, no hook. Faces +x, wingspan 1.3, origin at the
              body centre. Children: hawk_body, wing_l (+z side) and wing_r (-z side), pivots at the
              shoulders (the game flaps them about x)
  worm        an upright earthworm 0.23 m tall with a gentle S-bend, origin at its bottom
              (instanced: the game tints it pink or gold, so it is near-white with a darker band)
  arrowhead   knapped chert point, 0.13 long, flat in x-y, tip up, origin at the centre
  marble      glass marble r 0.06 with a coloured swirl inside, origin at the centre
  horseshoe   rusty shoe 0.14 across, flat in x-z (lying down), nail holes, origin at the centre
  root_strand gnarled root with side rootlets filling a 0.5 m deep-dig cell: runs along y
              (-0.23..0.23), flat in x-y, centred (instanced, drawn unlit)

usage: python scripts/blender/props/molekit.py public/models/props/molekit.glb [preview.png]
"""
import os
import sys
import math
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, vnoise, smoothstep, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

BROWN = hexc('#7a5634')
BROWN_DK = hexc('#4e3620')
PALE = hexc('#efe0c2')
RUST = hexc('#c2603e')
BEAK = hexc('#f0c048')


def tube(points, radii, segs=8, caps=True, flat=1.0, up_hint=None):
    """A tube along a polyline of glTF points with a radius per point (flat squashes it in z)."""
    pts = [Vector(p) for p in points]
    rings = []
    for i, c in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector(up_hint) if up_hint else (Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0)))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        rings.append([tuple(c + u * math.cos(k * 2 * math.pi / segs) * radii[i] + w * math.sin(k * 2 * math.pi / segs) * radii[i] * flat)
                      for k in range(segs)])
    return loft(rings, caps, caps)


# ---------------------------------------------------------------- hawk
def wing(side):
    """A rounded wing reaching out along side*z from the shoulder, with fingered primaries."""
    piv = empty('wing_l' if side > 0 else 'wing_r', at=(0.02, 0.03, side * 0.12))
    m = material('hawk_feather', 0.85)
    parts = []
    # the arm: a soft flattened blade, broad near the body
    span = 0.42
    rings = []
    for k in range(9):
        t = k / 8
        chord = 0.34 * (1 - 0.35 * t) * (0.85 + 0.15 * math.sin(t * math.pi))
        thick = 0.035 * (1 - 0.7 * t) + 0.006
        z = side * span * t
        lead = 0.12 - 0.04 * t
        ring = []
        for j in range(10):
            a = j * 2 * math.pi / 10
            x = lead - chord * (0.5 - 0.5 * math.cos(a))
            y = thick * math.sin(a) * (0.6 if math.sin(a) < 0 else 1.0) + 0.02 * math.sin(t * math.pi)
            ring.append((x, y, z))
        rings.append(ring)
    parts.append(new_obj('arm', loft(rings), m, parent=piv))
    # five rounded primaries fanning out from the tip
    for f in range(5):
        a = (f - 2) * 0.22
        base = Vector((0.03 - 0.06 * f / 4, 0.03, side * span * 0.92))
        d = Vector((math.sin(a) * 0.7, 0.05, side * math.cos(a)))
        L = 0.16 - 0.012 * abs(f - 2)
        pts = [tuple(base + d * L * s) for s in (0.0, 0.35, 0.7, 1.0)]
        parts.append(new_obj('primary', tube(pts, [0.03, 0.034, 0.03, 0.016], 8, True, 0.25), m, parent=piv))
    o = join(parts, 'wing_l_mesh' if side > 0 else 'wing_r_mesh')
    o.parent = piv

    def col(p, n):
        local_z = abs(p.z)
        c = BROWN if n.y > -0.2 else mix(PALE, BROWN, 0.4)
        # pale bars on the flight feathers, dark tips
        if local_z > 0.3:
            c = mix(c, BROWN_DK, 0.6 * smoothstep(0.55, 0.65, local_z))
            if n.y > -0.2 and math.sin(local_z * 70) > 0.6:
                c = mix(c, PALE, 0.35)
        return mix(c, mix(c, BROWN_DK, 0.4), 0.4 * vnoise(p.x * 30, p.y * 30, p.z * 30))
    bpy.context.view_layer.update()
    paint(o, col)
    return piv


def hawk():
    root = empty('hawk')
    m = material('hawk_feather', 0.85)
    parts = [new_obj('body', uv_sphere((0, 0, 0), 0.24, 20, 14, (1.45, 0.78, 0.8)), m, parent=root),
             new_obj('head', uv_sphere((0.33, 0.07, 0), 0.13, 18, 12, (1.05, 1.0, 1.0)), m, parent=root)]
    # rounded tail fan behind (-x)
    tb = bmesh.new()
    rim = []
    c = tb.verts.new(P(-0.26, 0.0, 0))
    for k in range(9):
        a = math.pi + (k - 4) * 0.13
        r = 0.24 + 0.012 * math.cos(k * math.pi)
        rim.append(tb.verts.new(P(-0.26 + r * math.cos(a) * 1.0 - 0.0, 0.01 + 0.0, r * math.sin(a))))
    for k in range(8):
        tb.faces.new((c, rim[k + 1], rim[k]))
    bmesh.ops.solidify(tb, geom=tb.faces[:], thickness=0.018)
    parts.append(new_obj('tail', tb, m, smooth=False, parent=root))
    body = join(parts, 'hawk_body')
    body.parent = root

    def col(p, n):
        if p.x < -0.27:  # rusty-red tail with a dark band near the tip
            return mix(RUST, BROWN_DK, 0.7 * smoothstep(0.46, 0.48, -p.x) * (1 - smoothstep(0.48, 0.5, -p.x)))
        if p.x > 0.22:  # brown cap, pale cheeks and throat
            return BROWN if n.y > 0.35 or (n.x < 0.2 and n.y > 0.0) else PALE
        if n.y > 0.25:
            return mix(BROWN, BROWN_DK, 0.35 * vnoise(p.x * 25, 0, p.z * 25))
        # pale belly with a soft band of brown streaks
        streak = smoothstep(0.55, 0.8, math.sin(p.z * 60 + p.x * 9)) * smoothstep(0.08, 0.0, abs(p.x + 0.02))
        return mix(PALE, BROWN, 0.6 * streak)
    paint(body, col)
    # big friendly eyes and a small rounded yellow beak
    eyes = []
    for s in (-1, 1):
        eyes.append(new_obj('eye', uv_sphere((0.4, 0.1, s * 0.075), 0.035, 12, 8, (0.9, 1.0, 0.7)), material('hawk_eye', 0.15), parent=root))
    ej = join(eyes, 'hawk_eyes')
    ej.parent = root
    paint(ej, lambda p, n: hexc('#ffffff') if (n.x > 0.55 and n.y > 0.45) else (hexc('#20160e') if n.x > 0.2 or abs(n.z) > 0.6 else hexc('#c88a2a')))
    bk = uv_sphere((0.47, 0.04, 0), 0.045, 12, 8, (1.0, 0.75, 0.75))
    for v in bk.verts:  # a gentle downward droop at the tip, still round
        g = Vector((v.co.x, v.co.z, -v.co.y))
        if g.x > 0.47:
            v.co.z -= (g.x - 0.47) * 0.5
    b = new_obj('beak', bk, material('hawk_beak', 0.4), parent=root)
    paint(b, lambda p, n: BEAK)
    for s in (1, -1):
        wing(s).parent = root
    return root


# ---------------------------------------------------------------- worm
def worm():
    root = empty('worm')
    pts, rad = [], []
    n = 16
    for k in range(n + 1):
        t = k / n
        pts.append((0.018 * math.sin(t * math.pi * 1.6), 0.006 + t * 0.21, 0.01 * math.sin(t * math.pi)))
        r = 0.026 * (0.55 + 0.45 * math.sin(min(1, t * 1.08) * math.pi) ** 0.35)
        rad.append(r * (1.12 if 0.62 < t < 0.75 else 1.0))  # the saddle band
    bm = tube(pts, rad, 12, True)
    # rounded ends: pull the cap centres outward
    o = new_obj('worm_mesh', bm, material('worm_skin', 0.5), parent=root)
    me = o.data
    for v in me.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        # segments: fine rings
        k = 0.004 * max(0.0, math.sin(g.y * 380))
        v.co.x += (g.x - 0.018 * math.sin(g.y / 0.21 * math.pi * 1.6)) * 0 + 0 * k
    paint(o, lambda p, n: mix(hexc('#ffffff'), hexc('#c9a0a0'), 0.55 * smoothstep(0.125, 0.135, p.y) * (1 - smoothstep(0.155, 0.165, p.y)) +
                              0.12 * max(0.0, math.sin(p.y * 380))))
    return root


# ---------------------------------------------------------------- treasures
def arrowhead():
    root = empty('arrowhead')
    # outline: tip up, shoulders, notched base with a stem
    outline = [(0, 0.068), (0.022, 0.03), (0.034, -0.02), (0.036, -0.04), (0.02, -0.038), (0.012, -0.046),
               (0.012, -0.062), (-0.012, -0.062), (-0.012, -0.046), (-0.02, -0.038), (-0.036, -0.04), (-0.034, -0.02), (-0.022, 0.03)]
    bm = bmesh.new()
    top = bm.verts.new(P(0, 0.0, 0.009))
    bot = bm.verts.new(P(0, 0.0, -0.009))
    ring = [bm.verts.new(P(x, y, 0)) for x, y in outline]
    # a ridge down the middle: extra points on each face
    for k in range(len(ring)):
        j = (k + 1) % len(ring)
        bm.faces.new((top, ring[k], ring[j]))
        bm.faces.new((bot, ring[j], ring[k]))
    rnd = random.Random(5)
    for v in ring:  # knapped: a slightly wavy edge
        v.co.y += (rnd.random() - 0.5) * 0.003
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = new_obj('arrowhead_mesh', bm, material('chert', 0.45), smooth=False, parent=root)
    paint(o, lambda p, n: mix(hexc('#7d6e5e'), hexc('#c2b29a'), 0.6 * vnoise(p.x * 70, p.y * 70, p.z * 70) + 0.25 * (abs(n.z) < 0.7)))
    return root


def marble():
    root = empty('marble')
    o = new_obj('marble_glass', uv_sphere((0, 0, 0), 0.06, 28, 18), material('marble_glass', 0.05, alpha=0.75), parent=root)
    paint(o, lambda p, n: mix(hexc('#cfe9fa'), hexc('#4f9fd9'), 0.6))
    # the swirl: a twisted ribbon inside
    pts, rad = [], []
    for k in range(13):
        t = k / 12
        a = t * math.pi * 2.2
        pts.append((0.042 * math.cos(a) * math.sin(t * math.pi), -0.045 + 0.09 * t, 0.042 * math.sin(a) * math.sin(t * math.pi)))
        rad.append(0.012 * math.sin(t * math.pi) + 0.003)
    s = new_obj('marble_swirl', tube(pts, rad, 6, True, 0.35), material('marble_swirl', 0.2), parent=root)
    paint(s, lambda p, n: mix(hexc('#f2f2f2'), hexc('#e0503a'), smoothstep(-0.02, 0.02, p.y)))
    return root


def horseshoe():
    root = empty('horseshoe')
    pts, rad = [], []
    for k in range(17):
        a = -math.pi * 0.2 + k * (math.pi * 1.4) / 16
        r = 0.058
        pts.append((r * math.sin(a), 0, r * math.cos(a) - 0.01))
        rad.append(0.017 * (1.15 if 4 < k < 12 else 1.0))
    bm = tube(pts, rad, 8, True, 1.0, up_hint=(0, 1, 0))
    for v in bm.verts:  # flatten into a shoe-shaped bar, wider than tall
        v.co.z *= 0.45
    o = new_obj('horseshoe_mesh', bm, material('shoe_rust', 0.75, 0.3), smooth=False, parent=root)

    def rust(p, n):
        c = mix(hexc('#8b4a2b'), hexc('#5a3a2a'), 0.6 * vnoise(p.x * 120, p.y * 120, p.z * 120))
        # nail holes: dark dots along the top face
        return c
    paint(o, rust)
    return root


# ---------------------------------------------------------------- root strand
def root_strand():
    root = empty('root_strand')
    rnd = random.Random(9)
    m = material('root_bark', 0.9)
    parts = []
    main = [(0.03 * math.sin(t * 5.0) + 0.012 * math.sin(t * 13), -0.235 + 0.47 * t, 0) for t in [k / 14 for k in range(15)]]
    parts.append(new_obj('main', tube(main, [0.032 - 0.012 * k / 14 for k in range(15)], 7, True, 0.6), m, parent=root))
    for k in (3, 6, 9, 11):
        b = Vector(main[k])
        s = 1 if rnd.random() > 0.5 else -1
        L = rnd.uniform(0.1, 0.18)
        pts = [tuple(b + Vector((s * L * t, -0.06 * t * t, 0))) for t in (0, 0.33, 0.66, 1.0)]
        parts.append(new_obj('rootlet', tube(pts, [0.014, 0.011, 0.007, 0.002], 5, True, 0.6), m, parent=root))
        for f in (0.5, 0.85):  # hair roots
            c = Vector(pts[int(f * 3)])
            parts.append(new_obj('hair', tube([tuple(c), tuple(c + Vector((s * 0.03, -0.04, 0)))], [0.004, 0.001], 4, True, 0.6), m, parent=root))
    o = join(parts, 'root_strand_mesh')
    o.parent = root
    paint(o, lambda p, n: mix(hexc('#d9b98a'), hexc('#b08a5e'), 0.5 * vnoise(p.x * 60, p.y * 60, 0)))
    return root


def main():
    reset('props_molekit')
    roots = [hawk(), worm(), arrowhead(), marble(), horseshoe(), root_strand()]
    for r in roots:
        print(r.name, sum(tri_count(c) for c in r.children_recursive if c.type == 'MESH'), 'tris')
    export(OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=3, size=420, cam_dir=(0.6, 0.8, 1.0), fit=0.8)


main()
