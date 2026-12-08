"""Shooting gear, modelled in Blender: the foam dart (ShotView.tsx), the wooden slingshot and the
foam dart blaster held in the right hand (HeldTool.tsx).

Contract (glTF axes, metres unless noted; vertex colours carry the colour):
  dart_body   foam dart body in ShotView's units: radius 1, along +z from z -2.1 to +1.3, with
              three soft fins at the back (the game scales it to a 7 cm dart)
  dart_tip    the blue rubber suction tip in front, z +1.1 .. +2.3
  slingshot   about 18 cm wooden Y: origin at the middle of the grip, fork up +y, the shot
              leaves toward +z. Children: frame, band_l, band_r (rubber tubes from the fork
              tips back to the pouch), pouch (leather, at z -0.06 behind the fork)
  blaster     about 30 cm orange and blue toy pistol: origin at the middle of the grip, barrel
              along +z, top up +y. Child empty 'muzzle' at the barrel's mouth.

usage: python scripts/blender/props/shooting.py public/models/props/shooting.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, vnoise, fbm, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, cylinder, join, export, preview, tri_count, subsurf)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

FOAM = hexc('#ff7a1a')
BLUE = hexc('#2f6fd6')
WOOD = hexc('#a77b4a')
WOOD_DARK = hexc('#6e4b2a')
RUBBER = hexc('#c43a2a')
LEATHER = hexc('#7a5232')


def lathe(profile, segs=16):
    """Surface of revolution about +z: profile = [(z, r)], ends capped."""
    rings = []
    for z, r in profile:
        rings.append([(r * math.cos(k * 2 * math.pi / segs), r * math.sin(k * 2 * math.pi / segs), z) for k in range(segs)])
    return loft(rings)


def dart():
    body_root = empty('dart_body')
    prof = [(-2.1, 0.7), (-2.05, 0.95), (-1.9, 1.0)] + [(z, 1.0) for z in (-1.0, 0.0, 1.0)] + [(1.3, 0.95)]
    body = new_obj('dart_body_mesh', lathe(prof, 14), material('dart_foam', 0.8), parent=body_root)
    fins = []
    for k in range(3):
        a = k * 2 * math.pi / 3
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            x, y, z = v.co.x * 0.18, (v.co.y + 0.5) * 0.75, v.co.z * 1.1
            y += 0.85
            z -= 1.35 - 0.25 * (y - 0.85)
            ca, sa = math.cos(a), math.sin(a)
            v.co = P(x * ca - y * sa, x * sa + y * ca, z)
        fins.append(new_obj('fin', bm, None, smooth=False, parent=body_root))
    o = join([body] + fins, 'dart_body_mesh')
    o.parent = body_root
    paint(o, lambda p, n: mix(FOAM, mix(FOAM, hexc('#ffffff'), 0.25), 0.4 * vnoise(p.x * 3, p.y * 3, p.z * 3)))

    tip_root = empty('dart_tip')
    tprof = [(1.1, 0.9), (1.5, 1.05), (1.9, 1.25), (2.2, 1.3), (2.3, 1.15)]
    t = new_obj('dart_tip_mesh', lathe(tprof, 16), material('dart_tip', 0.55), parent=tip_root)
    bmt = bmesh.new(); bmt.from_mesh(t.data)
    bmesh.ops.recalc_face_normals(bmt, faces=bmt.faces); bmt.to_mesh(t.data); bmt.free()
    paint(t, lambda p, n: BLUE)
    return [body_root, tip_root]


def slingshot():
    root = empty('slingshot')
    wood = material('sling_wood', 0.7)
    # grip and fork as one branch: smooth tubes, joined
    parts = [new_obj('grip', cylinder((0, -0.075, 0), (0, 0.02, 0), 0.014, 0.016, 12), wood, parent=root)]
    for s in (-1, 1):
        parts.append(new_obj('arm', cylinder((0, 0.015, 0), (s * 0.045, 0.085, 0.002), 0.015, 0.011, 10), wood, parent=root))
        parts.append(new_obj('tip', uv_sphere((s * 0.045, 0.087, 0.002), 0.012, 10, 8), wood, parent=root))
    parts.append(new_obj('knot', uv_sphere((0, 0.018, 0), 0.019, 12, 8, scale=(1.1, 1, 0.9)), wood, parent=root))
    frame = join(parts, 'frame')
    frame.parent = root
    paint(frame, lambda p, n: mix(WOOD_DARK, WOOD, 0.35 + 0.65 * fbm(p.x * 60, p.y * 300, p.z * 60)))
    # grip wrap
    wrap = new_obj('wrap', cylinder((0, -0.06, 0), (0, -0.005, 0), 0.0175, 0.0185, 12), material('sling_leather', 0.8), parent=root)
    paint(wrap, lambda p, n: mix(LEATHER, hexc('#5a3a22'), 0.5 + 0.5 * math.sin(p.y * 900)))
    frame = join([frame, wrap], 'frame')
    frame.parent = root
    # bands: rubber tubes from the fork tips back to the pouch (rest length 7 cm)
    for s, name in ((-1, 'band_l'), (1, 'band_r')):
        b = new_obj(name, cylinder((s * 0.045, 0.087, 0.0), (s * 0.012, 0.087, -0.06), 0.0045, 0.0045, 8), material('sling_band', 0.5), parent=root)
        paint(b, lambda p, n: RUBBER)
    pouch = new_obj('pouch', uv_sphere((0, 0.087, -0.062), 0.016, 12, 8, scale=(1.2, 0.8, 0.45)), material('sling_leather', 0.8), parent=root)
    paint(pouch, lambda p, n: LEATHER)
    return root


def rbox(size, c, bevel=0.004, segs=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = P(c[0] + v.co.x * size[0], c[1] + v.co.z * size[1], c[2] - v.co.y * size[2])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segs, affect='EDGES')
    return bm


def blaster():
    root = empty('blaster')
    orange = material('blaster_orange', 0.5)
    blue = material('blaster_blue', 0.45)
    grey = material('blaster_grey', 0.6)
    o_parts = [
        new_obj('body', rbox((0.05, 0.07, 0.2), (0, 0.075, 0.07), 0.012, 3), orange, parent=root),       # receiver
        new_obj('grip', rbox((0.042, 0.11, 0.05), (0, -0.0, 0.0), 0.01, 3), orange, parent=root),       # grip
    ]
    for o in o_parts:
        o.rotation_euler.x = 0
    grip = o_parts[1]
    # angle the grip back a little
    for v in grip.data.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        g.z -= g.y * 0.25
        v.co = P(g.x, g.y, g.z)
    orange_mesh = join(o_parts, 'blaster_orange')
    b_parts = [
        new_obj('barrel', cylinder((0, 0.085, 0.16), (0, 0.085, 0.27), 0.02, 0.02, 18), blue, parent=root),
        new_obj('muzzle_ring', cylinder((0, 0.085, 0.265), (0, 0.085, 0.285), 0.026, 0.026, 18), blue, parent=root),
        new_obj('drum', cylinder((-0.035, 0.08, 0.06), (0.035, 0.08, 0.06), 0.038, 0.038, 20), blue, parent=root),
        new_obj('prime', rbox((0.03, 0.025, 0.05), (0, 0.125, 0.0), 0.006), blue, parent=root),
        new_obj('sight', rbox((0.008, 0.02, 0.02), (0, 0.12, 0.15), 0.003, 1), blue, parent=root),
    ]
    blue_mesh = join(b_parts, 'blaster_blue')
    # trigger guard and trigger
    g_parts = [new_obj('guard', cylinder((0, 0.03, 0.0), (0, 0.0, 0.07), 0.006, 0.006, 8), grey, parent=root),
               new_obj('trigger', rbox((0.008, 0.03, 0.012), (0, 0.035, 0.035), 0.003, 1), grey, parent=root)]
    grey_mesh = join(g_parts, 'blaster_grey')
    for o, c in ((orange_mesh, FOAM), (blue_mesh, BLUE), (grey_mesh, hexc('#3a3a3a'))):
        o.parent = root
        paint(o, lambda p, n, c=c: mix(c, mix(c, hexc('#000000'), 0.3), 0.25 * vnoise(p.x * 80, p.y * 80, p.z * 80)))
    empty('muzzle', parent=root, at=(0, 0.085, 0.29))
    return root


def main():
    reset('props_shooting')
    roots = dart() + [slingshot(), blaster()]
    for r in roots:
        for c in r.children:
            if c.type == 'MESH':
                print(r.name, c.name, tri_count(c))
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('sling_wood', 'wood', 0.2, 0.35), ('blaster_', 'plastic', 0.12, 0.3)]))
    export(OUT)
    if PREVIEW:
        # the dart is in its own units; show it at slingshot scale beside the others
        # the dart is in ShotView's units (3 m long here): park it away from the 20 cm gear
        for r in roots[:2]:
            r.location.x += 50
        bpy.context.view_layer.update()
        preview(PREVIEW, roots, cols=4, size=420, cam_dir=(1.0, 0.4, 0.6), fit=1.25)


main()
