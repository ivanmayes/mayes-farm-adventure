"""Tree swing parts, modelled in Blender: the twisted three-strand rope, the worn plank seat
with its stopper knots, the oak limb and the rope wrapped round it. src/games/swing/Swing.tsx
swaps them in for its code cylinders and box (and keeps those until the model loads).

Contract (glTF axes, metres; vertex colours carry the colour, one material each):
  rope   unit tube: radius 1, y -0.5 .. 0.5 (the game scales it like a three.js cylinder)
  seat   plank 0.5 along x (the limb), 0.04 thick, 0.2 deep along z, centred at the origin,
         rope holes at x = +-0.2, stopper knots under them
  limb   bark limb, y -0.5 .. 0.5 (stretched to length), radius 0.14 at the bottom (trunk end)
         and 0.07 at the top, real size across
  tie    rope wound four times round a 0.09 m limb whose axis is x, centred 0.2 m above the
         origin, the drop leaving straight down from the origin
  flag_pole  white-painted pole, radius 0.022, y 0 .. 1 (stretched to the flag's height)
  flag_top   gold ball finial r 0.04, origin at its foot (sits on the pole top)
  flag_cloth rippled pennant 0.42 long along +x from the pole, 0.28 tall hanging below y 0,
         near-white (the game tints its material to the medal colour)

usage: python scripts/blender/props/swing.py public/models/props/swing.glb [preview.png]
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

HEMP = hexc('#c8b48a')
HEMP_DARK = hexc('#8f7d59')


def rope_colour(p, n):
    """Hemp: lighter on the crowns of the strands, darker in the grooves (by normal noise)."""
    g = vnoise(p.x * 40, p.y * 9, p.z * 40)
    return mix(HEMP_DARK, HEMP, 0.45 + 0.55 * g)


def rope():
    """Three strands twisted round each other. The game stretches it to 1.5-3 m and radius
    0.016, so 26 turns per unit length come out at roughly one lay every 8-10 cm."""
    rings = []
    NA, NY, TURNS = 15, 156, 26
    for i in range(NY + 1):
        t = i / NY
        y = t - 0.5
        ring = []
        for k in range(NA):
            a = k / NA * 2 * math.pi
            # three lobes that turn with height: the strand crowns
            lobe = 0.5 + 0.5 * math.cos(3 * (a - t * TURNS * 2 * math.pi))
            r = 0.86 + 0.14 * lobe ** 0.6
            ring.append((math.cos(a) * r, y, math.sin(a) * r))
        rings.append(ring)
    o = new_obj('rope_mesh', loft(rings))

    def col(p, n):
        a = math.atan2(p.z, p.x)
        t = p.y + 0.5
        lobe = 0.5 + 0.5 * math.cos(3 * (a - t * TURNS * 2 * math.pi))
        c = mix(HEMP_DARK, HEMP, smoothstep(0.1, 0.8, lobe))
        return mix(c, hexc('#d8c8a0'), vnoise(p.x * 3, p.y * 60, p.z * 3) * 0.25)
    paint(o, col)
    return o


def seat():
    """Oak board: rounded edges, grain along x, darker ends, a pale worn patch where you sit,
    and the rope stopper knots under the holes."""
    W, T, D = 0.25, 0.02, 0.1
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        x, y, z = v.co.x * 2 * W, v.co.z * 2 * T, -v.co.y * 2 * D
        v.co = P(x, y, z)
    o = new_obj('seat_board', bm, smooth=False)
    bev = o.modifiers.new('bev', 'BEVEL')
    bev.width = 0.006
    bev.segments = 2
    from lib import apply_mods
    apply_mods(o)
    # a little sag and wear on the top face
    me = o.data
    for v in me.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        sag = 0.004 * (1 - (g.x / W) ** 2)
        g.y -= sag
        g.y += (vnoise(g.x * 30, 1.0, g.z * 30) - 0.5) * 0.002
        v.co = P(*g)
    parts = [o]
    for sx in (-1, 1):
        k = new_obj('knot', uv_sphere((sx * 0.2, -T - 0.018, 0), 0.026, segs=10, rings=7, scale=(1, 0.75, 1)))
        for v in k.data.vertices:  # lumpy, like a tied knot
            g = Vector((v.co.x, v.co.z, -v.co.y))
            d = g - Vector((sx * 0.2, -T - 0.018, 0))
            g += d * (vnoise(g.x * 90, g.y * 90, g.z * 90) - 0.5) * 0.5
            v.co = P(*g)
        parts.append(k)
        tail = new_obj('tail', loft([[(sx * 0.2 + 0.006 * math.cos(a) + 0.01, -T - 0.035 - h, 0.006 * math.sin(a))
                                      for a in [k2 / 6 * 2 * math.pi for k2 in range(6)]] for h in (0.0, 0.03, 0.055)]))
        parts.append(tail)
        hole = new_obj('hole', loft([[(sx * 0.2 + 0.013 * math.cos(a), y, 0.013 * math.sin(a))
                                      for a in [k2 / 8 * 2 * math.pi for k2 in range(8)]] for y in (T + 0.0005, T + 0.0015)]))
        parts.append(hole)
    o = join(parts, 'seat_mesh')

    def col(p, n):
        if abs(p.y) > 0.019 + 0.003 and p.y < -0.02:  # knots and tails under the board
            return rope_colour(p, n)
        near_hole = min(math.hypot(p.x - 0.2, p.z), math.hypot(p.x + 0.2, p.z))
        if p.y > 0.0195 and near_hole < 0.0135:
            return hexc('#3a2a1c')  # the rope going through
        grain = fbm(p.x * 4, p.y * 80, p.z * 80)
        streak = 0.5 + 0.5 * math.sin(p.z * 160 + grain * 14)
        c = mix(hexc('#5e3e24'), hexc('#a77a4c'), 0.55 * streak + 0.45 * grain)
        c = mix(c, hexc('#4a3220'), smoothstep(0.19, 0.25, abs(p.x)) * 0.6)  # weathered ends
        if n.y > 0.6:  # polished where you sit
            c = mix(c, hexc('#b48a5c'), smoothstep(0.17, 0.02, abs(p.x)) * 0.45)
        return c
    paint(o, col)
    return o


def limb():
    """Oak limb: ridged, furrowed bark, slightly lumpy, a stub of an old twig and moss on
    the top side. y -0.5..0.5, radius 0.14 -> 0.07."""
    rings = []
    NA, NY = 24, 22
    for i in range(NY + 1):
        t = i / NY
        y = t - 0.5
        r0 = 0.14 + (0.07 - 0.14) * t
        ring = []
        for k in range(NA):
            a = k / NA * 2 * math.pi
            furrow = 1 - 0.16 * (0.5 + 0.5 * math.cos(a * 8 + vnoise(t * 6, a, 1) * 2.5))
            lump = 1 + (vnoise(t * 5, math.cos(a) * 1.5, math.sin(a) * 1.5) - 0.5) * 0.12
            r = r0 * furrow * lump
            ring.append((math.cos(a) * r, y, math.sin(a) * r))
        rings.append(ring)
    o = new_obj('limb_bark', loft(rings))
    stub = new_obj('stub', loft([[(0.075 + d, 0.2 + d * 0.3 + 0.012 * math.cos(a), 0.025 * math.sin(a) * (1 - d * 2))
                                  for a in [k / 8 * 2 * math.pi for k in range(8)]] for d in (0.0, 0.06, 0.11)]))
    o = join([o, stub], 'limb_mesh')

    def col(p, n):
        g = fbm(p.x * 30, p.y * 6, p.z * 30)
        r = math.hypot(p.x, p.z)
        a = math.atan2(p.z, p.x)
        ridge = 0.5 + 0.5 * math.cos(a * 8 + vnoise((p.y + 0.5) * 6, a, 1) * 2.5)
        c = mix(hexc('#2a221b'), hexc('#7a6a58'), 0.6 * ridge + 0.4 * g)
        c = mix(c, hexc('#7e7f74'), smoothstep(0.6, 0.85, vnoise(p.x * 20, p.y * 4, p.z * 20)) * 0.5)  # lichen
        # moss on the upper side (the limb leans out, so +x faces up in the game)
        c = mix(c, hexc('#5d6b2e'), smoothstep(0.7, 0.95, (p.x / max(r, 1e-3))) * smoothstep(0.45, 0.7, g) * 0.7)
        return c
    paint(o, col)
    return o


def tie():
    """Rope wound four times round the limb (axis x, radius 0.09), then the drop."""
    R, r = 0.09 + 0.012, 0.014
    pts = []
    N = 4 * 24
    for i in range(N + 1):
        t = i / 24
        a = t * 2 * math.pi - math.pi / 2  # start at the bottom
        x = -0.045 + t * 0.026
        pts.append(Vector((x, R * math.sin(a), R * math.cos(a))))
    for i in range(1, 6):  # down to the drop at the origin, under the limb
        pts.append(Vector((pts[-1].x * 0.7, -R - i * 0.02, 0)))
    rings = []
    for i, c in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0))
        u = d.cross(up).normalized(); w = d.cross(u).normalized()
        rings.append([tuple(c + (u * math.cos(k / 7 * 2 * math.pi) + w * math.sin(k / 7 * 2 * math.pi)) * r) for k in range(7)])
    o = new_obj('tie_mesh', loft(rings))
    # shift so the drop leaves from the origin
    end = pts[-1]
    for v in o.data.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y)) - Vector((end.x, end.y, 0))
        v.co = P(*g)
    paint(o, lambda p, n: mix(HEMP_DARK, HEMP, 0.3 + 0.7 * vnoise(p.x * 200, p.y * 200, p.z * 200)))
    return o


def flag_pole():
    rings = [[(0.022 * math.cos(k * 2 * math.pi / 10), y, 0.022 * math.sin(k * 2 * math.pi / 10)) for k in range(10)] for y in (0.0, 0.5, 1.0)]
    o = new_obj('flag_pole_mesh', loft(rings))
    paint(o, lambda p, n: mix(hexc('#f2efe6'), hexc('#c9c3b5'), 0.3 * vnoise(0, p.y * 30, 0)))
    return o


def flag_top():
    o = new_obj('flag_top_mesh', uv_sphere((0, 0.035, 0), 0.04, 14, 10))
    paint(o, lambda p, n: hexc('#e8b830'))
    return o


def flag_cloth():
    L, H, nu, nv = 0.42, 0.28, 16, 8

    def at(u, v):
        x = 0.025 + u * L
        y = -v * H * (1 - 0.18 * u)  # the free end droops a little
        z = 0.035 * math.sin(u * math.pi * 2.2 + v * 0.8) * u ** 0.7
        return (x, y - 0.02 * u * u, z)
    from lib import sheet
    bm = sheet(at, nu, nv)
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.004)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = new_obj('flag_cloth_mesh', bm)
    # a hem down the pole side, the rest plain (tinted in the game)
    paint(o, lambda p, n: hexc('#d8d2c4') if p.x < 0.045 else mix(hexc('#ffffff'), hexc('#e6e0d6'), 0.5 * vnoise(p.x * 40, p.y * 40, 0)))
    return o


def main():
    reset('props_swing')
    roots = []
    for fn, rough in ((rope, 0.95), (seat, 0.7), (limb, 0.95), (tie, 0.95), (flag_pole, 0.5), (flag_top, 0.3), (flag_cloth, 0.9)):
        root = empty(fn.__name__)
        o = fn()
        o.data.materials.append(material('swing_' + fn.__name__, rough=rough))
        o.parent = root
        roots.append(root)
        print(fn.__name__, tri_count(o))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('swing_seat', 'wood'), ('swing_limb', 'bark'), ('swing_flag_pole', 'paint', 0.3, 0.3)]))
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=360, cam_dir=(0.6, 0.35, 1), fit=0.75)


main()
