"""Fishing gear, modelled in Blender: the jointed rod (cork grip, reel seat, spinning reel,
line guides), the bobber, and the wooden pieces the dock, rod racks and mode signs are
built from.

Contract with src/games/fishing/FishingView.tsx (glTF axes, metres):
  rod_seg_0..4   one rod section each, from z = 0 to z = ROD_LEN / 5 along +z; the game
                 chains them on joints that bend. rod_seg_0 also carries the grip and the
                 reel (hanging below at z 0.12).
  bobber         centred on its equator, stem up.
  plank_0..2     one deck plank each: 0.28 wide (x), 1 long (z, scaled to the deck width),
                 0.06 thick, top at y = 0.
  beam           a stringer 1 long along x (scaled), 0.14 x 0.1, centred.
  post           a round post 1 high (scaled), base at y = 0.
  rack           the two-post rod rack, base at y = 0 (rail along z at y 1.15).
  sign           the sign post, base at y = 0; sign_board is its board (the game colours it).
  tackle         a green tackle box and a bait bucket side by side, ~0.45 m across, origin at the
                 foot centre, fronts facing +z (static, set beside each rack)

usage: python scripts/blender/props/gear.py public/models/props/gear.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, material, new_obj, empty, paint, subsurf,  # noqa: E402
                 loft, uv_sphere, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

ROD_LEN, SEGMENTS = 2.2, 5
SEG = ROD_LEN / SEGMENTS


# ---------------------------------------------------------------------------
# Wood: a tiling grain texture and boxes with bevelled edges, UVs laid along the grain.

_wood = None


def wood_image():
    global _wood
    if _wood:
        return _wood
    import numpy as np
    W, H = 512, 256
    u = np.linspace(0, 1, W, endpoint=False)[None, :]  # along the grain
    v = np.linspace(0, 1, H, endpoint=False)[:, None]  # across
    warp = 0.03 * np.sin(2 * np.pi * (u * 2 + 0.3)) + 0.015 * np.sin(2 * np.pi * (u * 5 + v * 1)) + 0.008 * np.sin(2 * np.pi * u * 11)
    rings = np.sin(2 * np.pi * (v * 9 + warp * 5)) * 0.5 + 0.5
    fine = np.sin(2 * np.pi * (v * 70 + warp * 14 + u * 2)) * 0.5 + 0.5
    rnd = np.random.default_rng(3).random((H, 1)) * 0.12  # streaky
    g = 0.62 + 0.16 * rings ** 4 + 0.08 * fine + rnd
    # a couple of knots (periodic placement)
    for (ku, kv, r) in ((0.3, 0.35, 0.035), (0.78, 0.72, 0.025)):
        du = (u - ku + 0.5) % 1 - 0.5
        dv = (v - kv + 0.5) % 1 - 0.5
        d = np.sqrt((du * 2.2) ** 2 + dv ** 2)
        g = g - 0.35 * np.clip(1 - d / r, 0, 1) ** 1.5 - 0.12 * (np.sin(d * 260) * 0.5 + 0.5) * np.clip(1 - d / (r * 3), 0, 1)
    g = np.clip(g, 0, 1)
    light, dark = np.array([0.66, 0.56, 0.44]), np.array([0.34, 0.27, 0.2])  # weathered, greying
    rgb = dark + (light - dark) * g[..., None]
    rgb = rgb ** 2.2  # to linear
    rgba = np.dstack([rgb, np.ones((H, W))]).astype('float32')
    img = bpy.data.images.new('wood_grain', W, H, alpha=False)
    img.pixels = rgba.ravel().tolist()
    img.pack()
    _wood = img
    return img


_wood_mats = {}


def wood_material(name, tint=(1, 1, 1), rough=0.85):
    """Grain texture times the vertex colour (weathering) times a tint."""
    if name in _wood_mats:
        try:
            _wood_mats[name].name
            return _wood_mats[name]
        except ReferenceError:
            del _wood_mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = wood_image()
    col = nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    nt.links.new(tex.outputs['Color'], mul.inputs[6])
    nt.links.new(col.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    _wood_mats[name] = m
    return m


def wood_uvs(obj, grain_axis):
    """UVs per face: u along the grain axis (glTF 'x', 'y' or 'z'), v across, 1 unit = 1 m."""
    me = obj.data
    uv = me.uv_layers.new(name='UV') if not me.uv_layers else me.uv_layers[0]
    ax = {'x': 0, 'y': 2, 'z': 1}[grain_axis]  # glTF axis -> Blender index (y-up = Blender z, z = Blender -y)
    for poly in me.polygons:
        n = poly.normal
        others = [i for i in range(3) if i != ax]
        # across axis: the other axis that isn't the face normal's dominant one
        dom = max(range(3), key=lambda i: abs(n[i]))
        across = others[0] if others[0] != dom else others[1]
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (co[ax] * 0.8, co[across] * 2.0 + (0.37 if dom == others[0] else 0))


def board(name, sx, sy, sz, centre=(0, 0, 0), bevel=0.008, segs=2):
    """A bevelled box in glTF axes."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        x, y, z = v.co.x * sx, v.co.z * sy, -v.co.y * sz
        v.co = P(centre[0] + x, centre[1] + y, centre[2] + z)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segs, affect='EDGES', profile=0.5)
    o = new_obj(name, bm, smooth=False)
    return o


def weather(o, seed=0.0, moss=0.0, dark=1.0):
    def fn(p, n):
        k = 0.82 + 0.3 * fbm(p.x * 3 + seed, p.y * 3, p.z * 3)
        c = (k * dark, k * dark * 0.98, k * dark * 0.95)
        if moss:
            c = mix(c, (0.35, 0.42, 0.2), smoothstep(0.55, 0.75, fbm(p.x * 6 + seed, p.y * 6, p.z * 6)) * moss)
        return c
    paint(o, fn)


# ---------------------------------------------------------------------------
# The rod

ROD_GREEN = hexc('#24331f')
CORK = hexc('#b98f5c')



def cork(name, z0, z1, r0, r1, rings=24):
    """Cork grip: many rings so the pits and the rings between cork discs show."""
    rr = []
    for k in range(rings + 1):
        t = k / rings
        z = z0 + (z1 - z0) * t
        r = r0 + (r1 - r0) * t + 0.0006 * math.sin(t * math.pi)
        rr.append([(math.cos(a) * r, math.sin(a) * r, z) for a in (j / 20 * 2 * math.pi for j in range(20))])
    o = new_obj(name, loft(rr))

    def col(p, n):
        c = mix(CORK, hexc('#9a7144'), smoothstep(0.5, 0.75, fbm(p.x * 400, p.y * 400, p.z * 400)))
        if abs(math.sin(p.z * 180)) < 0.08:
            c = tuple(x * 0.8 for x in c)  # seams between cork rings
        return c
    paint(o, col)
    return o


def rod_section(i):
    r0 = 0.0105 - i * 0.0017
    r1 = 0.0105 - (i + 1) * 0.0017
    r1 = max(0.0022, r1)
    root = empty(f'rod_seg_{i}')
    parts = []
    blank = new_obj('blank', cylinder((0, 0, 0), (0, 0, SEG), r0, r1, 14, caps=True))
    paint(blank, lambda p, n: ROD_GREEN)
    parts.append(blank)

    def rad(z):
        return r0 + (r1 - r0) * z / SEG

    def ring(z0, z1, extra, colour, segs=14):
        o = new_obj('band', cylinder((0, 0, z0), (0, 0, z1), rad(z0) + extra, rad(z1) + extra, segs))
        paint(o, lambda p, n: hexc(colour))
        parts.append(o)
    guides = [0.4] if i == 0 else [0.12, 0.33] if i < SEGMENTS - 1 else [0.2]
    for gz in guides:  # red thread wraps with gold trim either side of each guide foot
        ring(gz - 0.014, gz + 0.014, 0.0007, '#7a1f1a')
        ring(gz - 0.016, gz - 0.014, 0.0009, '#c6a23c')
        ring(gz + 0.014, gz + 0.016, 0.0009, '#c6a23c')
    if i < SEGMENTS - 1:
        ring(SEG - 0.03, SEG, 0.0012, '#141a11')  # ferrule
        ring(SEG - 0.032, SEG - 0.03, 0.0014, '#c6a23c')
    if i > 0:
        ring(0.0, 0.006, 0.0008, '#7a1f1a')
    if i == 0:
        # cork grip, reel seat, butt cap, fore grip
        grip = cork('grip', -0.05, 0.08, 0.017, 0.0155)
        seat = new_obj('seat', cylinder((0, 0, 0.08), (0, 0, 0.16), 0.0125, 0.0125, 18))
        paint(seat, lambda p, n: hexc('#2b2b2d'))
        hoods = [new_obj('hood', cylinder((0, 0, z0), (0, 0, z1), 0.0138, 0.0138, 18)) for z0, z1 in ((0.08, 0.094), (0.146, 0.16))]
        for h in hoods:
            paint(h, lambda p, n: hexc('#c7c9cc'))
        nut = new_obj('nut', cylinder((0, 0, 0.16), (0, 0, 0.17), 0.0145, 0.0145, 10))
        paint(nut, lambda p, n: hexc('#a9adb2'))
        fore = cork('fore', 0.17, 0.23, 0.0145, 0.012, 12)
        parts += hoods + [nut]
        cap = new_obj('butt', uv_sphere((0, 0, -0.05), 0.017, 16, 8, (1, 1, 0.7)))
        paint(cap, lambda p, n: hexc('#1b1b1c'))
        parts += [grip, seat, fore, cap]
        parts += reel()
    # line guides: a wire frame under the blank with a ring
    for gz in ([0.4] if i == 0 else [0.12, 0.33] if i < SEGMENTS - 1 else [0.2]):
        r = 0.012 - i * 0.0018 + (0.008 if i == 0 else 0)
        rb = r0 + (r1 - r0) * gz / SEG
        drop = rb + r * 1.4
        for sx in (-1, 1):
            leg = new_obj('guide_leg', cylinder((0, -rb * 0.8, gz - 0.012 * sx), (0, -drop + r, gz), 0.0011, 0.0011, 6))
            paint(leg, lambda p, n: hexc('#bfc3c7'))
            parts.append(leg)
        ring = torus((0, -drop, gz), r, 0.0016)
        paint(ring, lambda p, n: hexc('#d4d6d9'))
        parts.append(ring)
    if i == SEGMENTS - 1:
        tip = torus((0, 0.004, SEG), 0.003, 0.0009, 12, 5)
        paint(tip, lambda p, n: hexc('#c7c9cc'))
        tube_ = new_obj('tiptube', cylinder((0, 0, SEG - 0.012), (0, 0, SEG), r1 + 0.0006, r1 + 0.0006, 10))
        paint(tube_, lambda p, n: hexc('#c7c9cc'))
        parts.append(tube_)
        parts.append(tip)
    o = join(parts, f'rod_seg_{i}_mesh')
    o.data.materials.append(material('rod', rough=0.3, metal=0.05))
    o.parent = root
    return root


def torus(centre, R, r, segs=20, rsegs=6):
    """A ring in the x-y plane (facing along z), glTF axes."""
    bm = bmesh.new()
    rings = []
    for k in range(segs):
        a = k / segs * 2 * math.pi
        c = Vector(centre) + Vector((math.cos(a) * R, math.sin(a) * R, 0))
        out = Vector((math.cos(a), math.sin(a), 0))
        rings.append([bm.verts.new(P(*(c + out * math.cos(b) * r + Vector((0, 0, math.sin(b) * r)))))
                      for b in (j / rsegs * 2 * math.pi for j in range(rsegs))])
    for k in range(segs):
        a, b = rings[k], rings[(k + 1) % segs]
        for j in range(rsegs):
            j2 = (j + 1) % rsegs
            bm.faces.new((a[j], a[j2], b[j2], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj('torus', bm)


def lathe_z(name, prof, segs=24):
    """Surface of revolution about the z axis: prof = [(radius, z)]."""
    rings = [[(math.cos(a) * r, math.sin(a) * r, z) for a in (j / segs * 2 * math.pi for j in range(segs))] for r, z in prof]
    return new_obj(name, loft(rings))


def reel():
    """A spinning reel under the reel seat: foot, stem, gearbox with side plate, rotor, a rimmed
    spool wound with line, bail, crank and knob. Hangs 0.06 below the rod, spool towards the tip."""
    parts = []
    Y = -0.062  # reel axis
    foot = new_obj('reel_foot', cylinder((0, -0.013, 0.1), (0, -0.013, 0.145), 0.004, 0.004, 8))
    stem = new_obj('reel_stem', cylinder((0, -0.014, 0.112), (0, Y + 0.02, 0.104), 0.0045, 0.006, 12))
    box = new_obj('reel_box', uv_sphere((0, Y, 0.1), 1, 20, 14, (0.016, 0.022, 0.026)))
    plate = new_obj('reel_plate', cylinder((0.014, Y, 0.1), (0.019, Y, 0.1), 0.017, 0.016, 24))
    rotor = lathe_z('reel_rotor', [(0.0, 0.122), (0.012, 0.124), (0.02, 0.132), (0.021, 0.138), (0.0, 0.138)], 24)
    spool = lathe_z('reel_spool', [(0.0, 0.138), (0.022, 0.138), (0.0225, 0.141), (0.0185, 0.142), (0.0185, 0.158),
                                    (0.0215, 0.159), (0.021, 0.163), (0.008, 0.166), (0.0, 0.166)], 28)
    line = lathe_z('reel_line', [(0.0186, 0.1425), (0.0205, 0.1435), (0.0205, 0.1575), (0.0186, 0.1585)], 28)
    for o in (rotor, spool, line):
        for v in o.data.vertices:
            v.co.z += Y  # lathe is about the z axis through y=0: drop it onto the reel axis (Blender z = glTF y)
    bail = torus((0, Y, 0.15), 0.025, 0.0011, 24, 5)
    arm = new_obj('reel_arm', cylinder((0.018, Y, 0.1), (0.04, Y - 0.018, 0.1), 0.002, 0.002, 8))
    knob = new_obj('reel_knob', uv_sphere((0.044, Y - 0.021, 0.1), 1, 12, 8, (0.006, 0.006, 0.011)))
    for o, c in ((foot, '#2b2b2d'), (stem, '#2b2b2d'), (box, '#30353c'), (plate, '#8e959c'), (rotor, '#30353c'),
                 (spool, '#c2c6ca'), (line, '#e9e4c9'), (bail, '#d4d6d9'), (arm, '#2b2b2d'), (knob, '#c8402f')):
        paint(o, lambda p, n, c=c: hexc(c))
        parts.append(o)
    return parts


# ---------------------------------------------------------------------------
# Bobber

def bobber():
    root = empty('bobber')
    ball = new_obj('ball', uv_sphere((0, 0, 0), 0.05, 28, 18))

    def col(p, n):
        if abs(p.y) < 0.0035:
            return hexc('#1d1d1d')  # the seam
        return hexc('#d8322a') if p.y > 0 else hexc('#f6f3ea')
    paint(ball, col)
    stem = new_obj('stem', cylinder((0, 0.045, 0), (0, 0.088, 0), 0.0065, 0.005, 12))
    knob = new_obj('stemtop', uv_sphere((0, 0.088, 0), 0.0055, 10, 6))
    stem = join([stem, knob], 'stem')
    paint(stem, lambda p, n: hexc('#d8322a'))
    clip = new_obj('clip', cylinder((0, -0.045, 0), (0, -0.065, 0), 0.004, 0.003, 10))
    paint(clip, lambda p, n: hexc('#c7c9cc'))
    hook = torus((0, -0.068, 0), 0.004, 0.0012, 12, 5)
    paint(hook, lambda p, n: hexc('#c7c9cc'))
    o = join([ball, stem, clip, hook], 'bobber_mesh')
    o.data.materials.append(material('bobber', rough=0.45))
    o.parent = root
    return root


# ---------------------------------------------------------------------------
# Dock pieces, rack and sign

def plank(i):
    root = empty(f'plank_{i}')
    o = board('plank', 0.28, 0.06, 1.0, (0, -0.03, 0), 0.01, 2)
    wood_uvs(o, 'z')
    weather(o, seed=i * 3.7, moss=0.25, dark=(1.0, 0.82, 0.92)[i])
    # nail heads near the ends over each stringer
    nails = []
    for z in (-0.44, 0.44):
        for x in (-0.07, 0.07):
            nail = new_obj('nail', uv_sphere((x, 0.0005, z), 0.007, 8, 4, (1, 0.35, 1)))
            paint(nail, lambda p, n: hexc('#3d3a36'))
            nails.append(nail)
    nm = join(nails, f'plank_{i}_nails')
    nm.data.materials.append(material('nails', rough=0.5, metal=0.4))
    o.name = f'plank_{i}_mesh'
    o.data.materials.append(wood_material('wood'))
    o.parent = root
    nm.parent = root
    return root


def beam():
    root = empty('beam')
    o = board('beam_mesh', 1.0, 0.14, 0.1, (0, 0, 0), 0.008, 1)
    wood_uvs(o, 'x')
    weather(o, seed=11, moss=0.4, dark=0.7)
    o.data.materials.append(wood_material('wood'))
    o.parent = root
    return root


def post():
    root = empty('post')
    o = new_obj('post_mesh', cylinder((0, 0, 0), (0, 1, 0), 0.08, 0.075, 12))
    # rounded top
    top = new_obj('post_top', uv_sphere((0, 1, 0), 0.075, 12, 6, (1, 0.35, 1)))
    o = join([o, top], 'post_mesh')
    wood_uvs(o, 'y')
    weather(o, seed=5, moss=0.5, dark=0.68)
    o.data.materials.append(wood_material('wood'))
    o.parent = root
    return root


def rack():
    root = empty('rack')
    parts = []
    for dz in (-0.6, 0.6):
        p_ = board('rack_post', 0.09, 1.3, 0.09, (0, 0.65, dz), 0.008, 1)
        wood_uvs(p_, 'y')
        weather(p_, seed=dz * 9, moss=0.2, dark=0.7)
        parts.append(p_)
        cap = board('rack_cap', 0.12, 0.03, 0.12, (0, 1.315, dz), 0.006, 1)
        wood_uvs(cap, 'x')
        weather(cap, seed=2, dark=0.6)
        parts.append(cap)
    rail = board('rack_rail', 0.1, 0.08, 1.5, (0, 1.15, 0), 0.008, 1)
    wood_uvs(rail, 'z')
    weather(rail, seed=3, dark=0.95)
    parts.append(rail)
    # two pegs the rod rests in
    for dz in (-0.62, 0.62):
        foot = new_obj('footing', uv_sphere((0, 0.02, dz), 1, 10, 6, (0.11, 0.06, 0.11)))
        paint(foot, lambda p, n: mix(hexc('#8a8a84'), hexc('#a9a79e'), fbm(p.x * 20, p.y * 20, p.z * 20)))
        parts.append(foot)
        for y in (1.13, 1.17):
            nail = new_obj('nail', uv_sphere((0.051, y, dz), 0.006, 8, 4, (0.4, 1, 1)))
            paint(nail, lambda p, n: hexc('#3d3a36'))
            parts.append(nail)
    for dz in (-0.5, -0.38, 0.38, 0.5):
        peg = new_obj('peg', cylinder((0.05, 1.12, dz), (0.12, 1.15, dz), 0.012, 0.012, 10))
        wood_uvs(peg, 'x')
        weather(peg, seed=dz, dark=0.55)
        parts.append(peg)
    o = join(parts, 'rack_mesh')
    o.data.materials.append(wood_material('wood'))
    o.parent = root
    return root


def sign():
    """Post with a framed board in front of it; sign_board is the painted board (the game
    colours it Helper / Normal / Pro) and a white fish is fixed on both faces."""
    root = empty('sign')
    BX = 0.1  # board sits in front of the post
    pst = board('sign_post', 0.09, 1.5, 0.09, (0, 0.75, 0), 0.008, 1)
    wood_uvs(pst, 'y')
    weather(pst, seed=4, moss=0.3, dark=0.7)
    frame = board('sign_frame', 0.05, 0.53, 0.88, (BX, 1.25, 0), 0.01, 2)
    wood_uvs(frame, 'z')
    weather(frame, seed=8, dark=0.55)
    parts = [pst, frame]
    for side in (-1, 1):
        fx = BX + side * 0.044
        body = new_obj('sign_fish', uv_sphere((fx, 1.25, 0.03), 1, 28, 14, (0.006, 0.08, 0.19)))
        tail = new_obj('sign_tail', uv_sphere((fx, 1.25, -0.19), 1, 16, 8, (0.005, 0.085, 0.06)))
        for v in tail.data.vertices:  # forked: pull the middle of the trailing edge in
            g = Vector((v.co.x, v.co.z, -v.co.y))
            if g.z < -0.19:
                g.z += 0.05 * max(0.0, 1 - abs(g.y - 1.25) / 0.05)
            v.co = P(*g)
        fin = new_obj('sign_fin', uv_sphere((fx, 1.33, 0.0), 1, 14, 8, (0.005, 0.03, 0.08)))
        eye = new_obj('sign_eye', uv_sphere((fx + side * 0.004, 1.275, 0.15), 0.013, 12, 8, (0.4, 1, 1)))
        mouth = new_obj('sign_mouth', cylinder((fx + side * 0.004, 1.235, 0.2), (fx + side * 0.004, 1.24, 0.18), 0.003, 0.003, 6))
        for o in (body, tail, fin):
            paint(o, lambda p, n: (0.95, 0.94, 0.9))
        for o in (eye, mouth):
            paint(o, lambda p, n: (0.05, 0.05, 0.05))
        parts += [body, tail, fin, eye, mouth]
    o = join(parts, 'sign_mesh')
    o.data.materials.append(wood_material('wood'))
    # the fish and eye are vertex-coloured; give them their own plain material slot
    paint_mat = material('sign_paint', rough=0.6)
    o.data.materials.append(paint_mat)
    for poly in o.data.polygons:
        c = sum((o.data.vertices[v].co for v in poly.vertices), Vector()) / len(poly.vertices)
        if abs(c.x - BX) > 0.04 and abs(c.x - BX) < 0.06 and 1.05 < c.z < 1.45:
            poly.material_index = 1
    o.parent = root
    b = board('sign_board', 0.07, 0.43, 0.78, (BX, 1.25, 0), 0.006, 1)
    wood_uvs(b, 'z')
    weather(b, seed=12, dark=1.0)
    bm = bpy.data.materials.new('sign_board')
    bm.use_nodes = True
    bsdf = bm.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.25, 0.55, 0.25, 1)
    bsdf.inputs['Roughness'].default_value = 0.8
    b.data.materials.append(bm)
    b.parent = root
    return root


def tackle():
    root = empty('tackle')
    paintm = material('tackle_paint', 0.45, 0.2)
    metal = material('tackle_metal', 0.35, 0.8)
    parts = []
    bx = -0.14
    base = board('tb_base', 0.34, 0.15, 0.19, (bx, 0.075, 0), 0.012, 2)
    lid = board('tb_lid', 0.35, 0.05, 0.2, (bx, 0.175, 0), 0.016, 2)
    for o, c in ((base, hexc('#2f6b3a')), (lid, hexc('#3c8048'))):
        o.data.materials.append(paintm)
        paint(o, lambda p, n, c=c: mix(c, hexc('#1e4426'), 0.25 * fbm(p.x * 30, p.y * 30, p.z * 30) + 0.3 * (p.y < 0.01)))
        parts.append(o)
    # a scuffed sticker on the front
    st = board('tb_sticker', 0.12, 0.05, 0.004, (bx, 0.08, 0.096), 0.002, 1)
    st.data.materials.append(paintm)
    paint(st, lambda p, n: hexc('#f0c040') if p.x < bx + 0.02 else hexc('#e8e2d0'))
    parts.append(st)
    for sx in (-0.11, 0.11):  # latches
        l = board('tb_latch', 0.035, 0.05, 0.012, (bx + sx, 0.15, 0.1), 0.003, 1)
        l.data.materials.append(metal)
        paint(l, lambda p, n: hexc('#b8bcc0'))
        parts.append(l)
    h = torus((bx, 0.2, 0), 0.06, 0.009, 16, 6)  # handle: an arch over the lid along x
    bm = bmesh.new(); bm.from_mesh(h.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 0.205], context='VERTS')
    bm.to_mesh(h.data); bm.free()
    h.data.materials.append(metal)
    paint(h, lambda p, n: hexc('#2a2a2a'))
    parts.append(h)
    # bait bucket: tapered pail, a lid, a wire bail
    prof = [(0.0, 0.0), (0.1, 0.0), (0.105, 0.01), (0.1105, 0.105), (0.111, 0.11), (0.1155, 0.17), (0.116, 0.175), (0.122, 0.25), (0.127, 0.26), (0.118, 0.265), (0.0, 0.27)]
    rings = [[(0.2 + r * math.cos(a), y, r * math.sin(a)) for a in [k * 2 * math.pi / 24 for k in range(24)]] for r, y in prof if r > 0]
    bk = new_obj('bucket', loft(rings, True, True), smooth=True)
    bk.data.materials.append(paintm)
    paint(bk, lambda p, n: hexc('#2b6fb0') if 0.108 < p.y < 0.172 else mix(hexc('#ece7da'), hexc('#c9c3b2'), 0.3 * fbm(p.x * 25, p.y * 25, p.z * 25)))
    parts.append(bk)
    bail = []
    for k in range(13):
        a = math.pi * k / 12
        bail.append((0.2 + 0.13 * math.cos(a), 0.24 + 0.11 * math.sin(a), 0.0))
    b = new_obj('bail', loft([[(x + 0.004 * math.cos(t), y + 0.004 * math.sin(t), z + 0.004 * math.sin(t)) for t in [j * 2 * math.pi / 5 for j in range(5)]] for x, y, z in bail], False, False))
    b.data.materials.append(metal)
    paint(b, lambda p, n: hexc('#8a8a8a'))
    parts.append(b)
    o = join(parts, 'tackle_mesh')
    o.parent = root
    return root


def main():
    reset('props_gear')
    roots = [rod_section(i) for i in range(SEGMENTS)] + [bobber()] + [plank(i) for i in range(3)] + [beam(), post(), rack(), sign(), tackle()]
    for r in roots:
        for c in r.children:
            if c.type == 'MESH':
                print(c.name, tri_count(c))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        # lay a preview scene out: the rod assembled, bobber, a bit of dock, rack and sign
        for i, r in enumerate(roots[:SEGMENTS]):
            r.location = P(0, 0, i * SEG)
        def only(show):
            for r in roots:
                for c in [r] + list(r.children_recursive):
                    c.hide_render = r not in show
        only(roots[:SEGMENTS])
        preview(PREVIEW.replace('.png', '-rod.png'), roots[:SEGMENTS], cols=5, size=300, cam_dir=(1, 0.4, 0.2), fit=0.9)
        preview(PREVIEW.replace('.png', '-reel.png'), [roots[0]], cols=1, size=500, cam_dir=(1, -0.2, 0.3), fit=0.5)
        only(roots[SEGMENTS:])
        preview(PREVIEW, roots[SEGMENTS:], cols=4, size=360, cam_dir=(1, 0.6, 0.8), fit=0.85)


main()
