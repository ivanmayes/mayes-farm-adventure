"""The farm's rides, modelled in Blender: the camo four-wheeler, the green side-by-side, the old
farm truck, the red pickup, the flatbed and the orange Kubota with its loader and hay spear.
src/vehicles/models.ts clones them (and keeps its code models until the file loads).

Contract (glTF axes, metres; chassis frame of src/vehicles/specs.ts: x right, y up, z forward,
origin = the physics body's origin; the wheels are NOT part of the body):
  <kind>                       root per kind: atv, utv, truck, pickup, flatbed, tractor, dirtbike,
                               golfcart, mower, skidsteer
    dirtbike_fork, mower_deck, skidsteer_arms
                               moving parts: an empty at the pivot (see each builder) with its
                               own <part>_<finish> meshes under it
    <kind>_<finish>            body meshes, one per material (paint, trim, metal, rubber,
                               glass, wood, ...), vertex colours carry the colour
    <kind>_lamp, <kind>_brake  head and brake lamp lenses: the game gives them its glowing
                               lamp materials
  <kind>_wheel_front, <kind>_wheel_rear
                               tyre on its rim, centred, axle along x, hub face towards +x
                               (the game mirrors it for the left side)

usage: python scripts/blender/props/vehicles.py public/models/props/vehicles.glb [preview.png] [kinds]
"""
import os
import sys
import math
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector, Matrix, Euler  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, cylinder, join, export, preview, tri_count, apply_mods)

ARGS = [a for a in sys.argv[sys.argv.index('--') + 1:]] if '--' in sys.argv else sys.argv[1:]
OUT = os.environ.get('PROPS_OUT') or next(a for a in ARGS if a.endswith('.glb'))
PREVIEW = next((a for a in ARGS if a.endswith('.png')), None) if bpy.app.background else None
ONLY = next((a.split(',') for a in ARGS if not a.endswith(('.glb', '.png'))), None)

# ---------------------------------------------------------------------------- helpers


def tint(c, k):
    return tuple(min(1.0, x * k) for x in c)


def to_g(v):
    return Vector((v.x, v.z, -v.y))


def xform(o, fn):
    """Move every vertex: fn(glTF point) -> glTF point."""
    for v in o.data.vertices:
        v.co = P(*fn(to_g(v.co)))


def rbox(size, at=(0, 0, 0), bevel=0.02, rot=(0, 0, 0), segs=2, taper=None):
    """A rounded box in glTF axes: size (w, h, d), centre at, rotation (x, y, z radians).
    taper (tx, tz): top face scaled by these, for sloped hoods and tanks."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    o = new_obj('box', bm, smooth=True)
    w, h, d = size
    xform(o, lambda g: Vector((g.x * w * (1 + ((taper[0] - 1) * (g.y + 0.5) if taper else 0)), g.y * h,
                               g.z * d * (1 + ((taper[1] - 1) * (g.y + 0.5) if taper else 0)))))
    if bevel > 0:
        m = o.modifiers.new('bev', 'BEVEL')
        m.width = min(bevel, min(size) * 0.45)
        m.segments = segs
        m.limit_method = 'NONE'
        apply_mods(o)
    rm = Euler(rot, 'XYZ').to_matrix()
    xform(o, lambda g: rm @ g + Vector(at))
    o.data.shade_smooth() if hasattr(o.data, 'shade_smooth') else None
    auto_smooth(o)
    return o


def auto_smooth(o, angle=40):
    """Smooth faces, but keep hard edges sharper than angle (split normals by edge split)."""
    for p in o.data.polygons:
        p.use_smooth = True
    m = o.modifiers.new('split', 'EDGE_SPLIT')
    m.split_angle = math.radians(angle)
    apply_mods(o)


def tube(a, b, r, segs=10, r1=None):
    o = new_obj('tube', cylinder(a, b, r, r1, segs))
    auto_smooth(o, 50)
    return o


def path_tube(pts, r, segs=10):
    """A bent tube through glTF points (roll cages, grab bars)."""
    pts = [Vector(p) for p in pts]
    rings = []
    for i, c in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized(); w = d.cross(u).normalized()
        rings.append([tuple(c + (u * math.cos(k / segs * 2 * math.pi) + w * math.sin(k / segs * 2 * math.pi)) * r) for k in range(segs)])
    o = new_obj('ptube', loft(rings))
    auto_smooth(o, 60)
    return o


def rounded_path(pts, rad=0.08, steps=4):
    """Corner-rounded polyline (for bent tube frames)."""
    pts = [Vector(p) for p in pts]
    out = [pts[0]]
    for a, b, c in zip(pts, pts[1:], pts[2:]):
        d1 = (b - a).normalized(); d2 = (c - b).normalized()
        p0 = b - d1 * min(rad, (b - a).length / 2); p1 = b + d2 * min(rad, (c - b).length / 2)
        for k in range(steps + 1):
            t = k / steps
            out.append(p0.lerp(b, t).lerp(b.lerp(p1, t), t))
    out.append(pts[-1])
    return [tuple(p) for p in out]


def colour(objs, fn):
    for o in objs:
        paint(o, fn)


def solid(c):
    return lambda p, n: c


def worn(base, dirt='#5b4a36', amount=0.35, low=0.7, scale=6.0):
    """Paint with mud splashed up from the ground and a little fading."""
    b, dcol = hexc(base), hexc(dirt)

    def fn(p, n):
        c = mix(b, tint(b, 1.12), fbm(p.x * scale, p.y * scale, p.z * scale) * 0.5)
        splash = smoothstep(low, low - 0.45, p.y) * smoothstep(0.35, 0.7, fbm(p.x * 9, p.y * 9, p.z * 9))
        return mix(c, dcol, splash * amount)
    return fn


class Kit:
    """Collects body parts per finish, then joins them into <kind>_<finish> meshes."""

    def __init__(self, kind):
        self.kind = kind
        self.parts = {}

    def add(self, finish, *objs):
        self.parts.setdefault(finish, []).extend(objs)
        return objs[0] if len(objs) == 1 else objs

    def build(self, finishes):
        root = empty(self.kind)
        for finish, objs in self.parts.items():
            o = join(list(objs), f'{self.kind}_{finish}')
            rough, metal, alpha = finishes.get(finish, (0.7, 0.0, None))
            o.data.materials.append(material(f'{self.kind}_{finish}', rough=rough, metal=metal, alpha=alpha))
            o.parent = root
            print(f'  {o.name}: {tri_count(o)} tris')
        return root


FINISHES = {
    'paint': (0.38, 0.05, None), 'paint2': (0.38, 0.05, None), 'plastic': (0.6, 0.0, None),
    'trim': (0.75, 0.0, None), 'metal': (0.35, 0.8, None), 'chrome': (0.12, 1.0, None),
    'rubber': (0.95, 0.0, None), 'seat': (0.7, 0.0, None), 'glass': (0.05, 0.2, 0.45),
    'wood': (0.9, 0.0, None), 'hay': (1.0, 0.0, None), 'lamp': (0.2, 0.0, None), 'brake': (0.3, 0.0, None),
    'rust': (0.95, 0.2, None),
}

# ---------------------------------------------------------------------------- wheels


def tyre(radius, width, tread='atv', lugs=18):
    """A tyre: rounded sidewalls (lathe) plus raised tread blocks. Axle along x."""
    rim_r = radius * (0.62 if tread != 'lug' else 0.58)
    prof = []
    N = 12
    for i in range(N + 1):  # cross-section from inner bead on +x side round the tread to -x
        a = math.pi * i / N
        x = math.cos(a) * width / 2
        r = rim_r + (radius * 0.93 - rim_r) * (0.5 + 0.5 * math.sin(a) ** 0.6) if i not in (0, N) else rim_r
        if 0 < i < N:
            r = rim_r + (radius * 0.94 - rim_r) * math.sin(a) ** 0.35
        prof.append((x, r))
    rings = []
    NA = 32
    for x, r in prof:
        rings.append([(x, math.cos(k / NA * 2 * math.pi) * r, math.sin(k / NA * 2 * math.pi) * r) for k in range(NA)])
    # loft between successive profile points around the axle: transpose
    bm = bmesh.new()
    vs = [[bm.verts.new(P(*p)) for p in ring] for ring in rings]
    for a, b in zip(vs, vs[1:]):
        for k in range(NA):
            j = (k + 1) % NA
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    carcass = new_obj('carcass', bm)
    parts = [carcass]
    # tread blocks
    for i in range(lugs):
        a = i / lugs * 2 * math.pi
        for s in (-1, 1):
            if tread == 'lug':  # tractor chevrons: long bars angled from the centre out
                L, h = width * 0.5, radius * 0.07
                c = Vector((s * width * 0.24, 0, 0))
                blk = rbox((L, h, radius * 0.11), (0, 0, 0), bevel=0.01, rot=(0, s * 0.55, 0))
                rot = Matrix.Rotation(a + s * 0.12, 3, 'X')
                xform(blk, lambda g, c=c, rot=rot: rot @ (g + c + Vector((0, radius * 0.94, 0)) * 0 + Vector((0, radius * 0.93 + h * 0.4, 0))))
            else:  # atv knobs / road blocks: staggered
                off = (0.5 if s > 0 else 0.0) / lugs * 2 * math.pi
                bw = width * (0.36 if tread == 'atv' else 0.4)
                h = radius * (0.06 if tread == 'atv' else 0.03)
                blk = rbox((bw, h, radius * (0.16 if tread == 'atv' else 0.12)), (0, 0, 0), bevel=0.008, segs=1)
                rot = Matrix.Rotation(a + off, 3, 'X')
                xform(blk, lambda g, s=s, bw=bw, rot=rot, h=h: rot @ (g + Vector((s * (width / 2 - bw / 2 - 0.005), radius * 0.935 + h * 0.4, 0))))
            parts.append(blk)
    o = join(parts, 'tyre')
    paint(o, lambda p, n: mix(hexc('#1c1c1c'), hexc('#2e2b27'), fbm(p.x * 20, p.y * 20, p.z * 20) * 0.6))
    return o, rim_r


def rim(rim_r, width, colour_hex, style='steel'):
    """Wheel rim: barrel, dished face on +x with holes/spokes, hub and lug nuts."""
    parts = []
    NA = 32
    barrel = []
    for x, r in ((-width * 0.46, rim_r * 1.02), (-width * 0.4, rim_r * 0.97), (width * 0.4, rim_r * 0.97), (width * 0.46, rim_r * 1.02)):
        barrel.append([(x, math.cos(k / NA * 2 * math.pi) * r, math.sin(k / NA * 2 * math.pi) * r) for k in range(NA)])
    parts.append(new_obj('barrel', loft(barrel, False, False)))
    face_x = width * (0.12 if style != 'tractor' else 0.25)
    if style == 'spoke':  # motorbike: thin barrel, hub, two crossed sets of wire spokes
        parts.append(tube((-width * 0.32, 0, 0), (width * 0.32, 0, 0), rim_r * 0.13, 14))
        n = 18
        for i in range(n * 2):
            sd = 1 if i % 2 else -1
            a0 = i / (n * 2) * 2 * math.pi
            a1 = a0 + sd * 0.5
            hx = sd * width * 0.26
            parts.append(tube((hx, math.cos(a0) * rim_r * 0.12, math.sin(a0) * rim_r * 0.12),
                              (sd * width * 0.08, math.cos(a1) * rim_r * 0.95, math.sin(a1) * rim_r * 0.95), 0.0025, 4))
        o = join(parts, 'rim')
        paint(o, lambda p, n: mix(hexc(colour_hex), hexc('#6a5038'), smoothstep(0.0, -0.4, p.y / max(rim_r, 1e-3)) * 0.25))
        return o
    # dished disc: rings from the barrel lip in to the hub
    disc = []
    for r, x in ((rim_r * 0.97, width * 0.4), (rim_r * 0.82, face_x + 0.01), (rim_r * 0.45, face_x), (rim_r * 0.3, face_x + 0.015)):
        disc.append([(x, math.cos(k / NA * 2 * math.pi) * r, math.sin(k / NA * 2 * math.pi) * r) for k in range(NA)])
    parts.append(new_obj('disc', loft(disc, False, True)))
    # hub cap and lug nuts
    parts.append(tube((face_x, 0, 0), (face_x + width * 0.14, 0, 0), rim_r * 0.26, 16, rim_r * 0.2))
    nuts = 5 if style != 'tractor' else 8
    for i in range(nuts):
        a = i / nuts * 2 * math.pi
        y, z = math.cos(a) * rim_r * 0.37, math.sin(a) * rim_r * 0.37
        parts.append(tube((face_x, y, z), (face_x + 0.025, y, z), max(0.008, rim_r * 0.045), 6))
    if style in ('steel', 'tractor'):  # dimples/holes as dark dots on the disc
        pass
    o = join(parts, 'rim')
    base = hexc(colour_hex)
    holes = 6 if style == 'steel' else (8 if style == 'tractor' else 0)

    def col(p, n):
        r = math.hypot(p.y, p.z)
        a = math.atan2(p.z, p.y)
        c = mix(base, tint(base, 0.8), fbm(p.x * 30, p.y * 30, p.z * 30) * 0.5)
        if holes and rim_r * 0.55 < r < rim_r * 0.75 and math.cos(a * holes) > 0.8 and p.x > face_x - 0.005:
            c = hexc('#1a1a1a')  # vent holes
        if style == 'alloy' and rim_r * 0.33 < r < rim_r * 0.9 and math.cos(a * 5) < -0.2 and p.x > face_x - 0.005:
            c = hexc('#151515')  # between the spokes
        if r < rim_r * 0.3 and p.x > face_x + width * 0.1:
            c = mix(c, hexc('#d8d8d8'), 0.3)
        return mix(c, hexc('#6a5038'), smoothstep(-0.0, -0.4, p.y / max(rim_r, 1e-3)) * 0.25)  # dust low down
    paint(o, col)
    return o


def wheel(name, radius, width, rim_hex, tread='atv', style='steel', lugs=18):
    root = empty(name)
    t, rim_r = tyre(radius, width, tread, lugs)
    t.data.materials.append(material('tyre', rough=0.95))
    t.parent = root
    r = rim(rim_r, width, rim_hex, style)
    r.data.materials.append(material('rim_' + style, rough=0.4, metal=0.5 if style == 'alloy' else 0.2))
    r.parent = root
    print(f'  {name}: {tri_count(t) + tri_count(r)} tris')
    return root


# ---------------------------------------------------------------------------- vehicles

def camo(p, n):
    """Mossy-oak-ish camo on the ATV plastics: olive base, tan, bark browns, dark blotches."""
    g1 = fbm(p.x * 4 + 7, p.y * 4, p.z * 4)
    g2 = fbm(p.x * 7 + 3, p.y * 7 + 1, p.z * 7)
    g3 = fbm(p.x * 11, p.y * 11 + 5, p.z * 11)
    c = hexc('#55543e')
    c = mix(c, hexc('#9a8b62'), smoothstep(0.47, 0.5, g1))
    c = mix(c, hexc('#24211a'), smoothstep(0.52, 0.55, g2))
    c = mix(c, hexc('#6a553a'), smoothstep(0.58, 0.61, g3))
    return mix(c, hexc('#5b4a36'), smoothstep(0.75, 0.5, p.y) * 0.3)


def atv():
    k = Kit('atv')
    # frame, engine, skid plate
    k.add('trim', rbox((0.62, 0.3, 1.25), (0, 0.55, 0), 0.04))
    k.add('metal', rbox((0.5, 0.04, 1.1), (0, 0.39, 0.02), 0.01))
    for x in (-0.12, 0.12):  # engine fins
        k.add('metal', *[rbox((0.04, 0.2, 0.22), (x, 0.62, 0.05 + i * 0.07), 0.008, segs=1) for i in range(3)])
    # front and rear fender plastics, swept down at the ends
    for z, s in ((0.6, 1), (-0.62, -1)):
        k.add('plastic', rbox((1.18, 0.09, 0.62), (0, 0.87, z), 0.04, segs=3))
        # fender skirts curving down over the wheels
        for x in (-1, 1):
            k.add('plastic', rbox((0.3, 0.07, 0.3), (x * 0.47, 0.8, z + s * 0.33), 0.03, rot=(-s * 0.7, 0, 0)))
    k.add('plastic', rbox((0.66, 0.34, 0.5), (0, 0.72, 0.6), 0.06, taper=(0.9, 0.85)))  # nose
    k.add('plastic', rbox((0.42, 0.24, 0.44), (0, 0.9, 0.2), 0.08, taper=(0.8, 0.8)))  # tank
    k.add('plastic', rbox((0.5, 0.18, 0.4), (0, 0.98, 0.42), 0.06, rot=(-0.4, 0, 0)))  # handlebar pod
    # seat
    s = rbox((0.36, 0.14, 0.76), (0, 0.96, -0.26), 0.06, segs=3)
    xform(s, lambda g: g + Vector((0, 0.02 * math.cos(g.z * 3.5), 0)))
    k.add('seat', s)
    # handlebars with grips, levers
    k.add('trim', tube((0, 0.95, 0.4), (0, 1.12, 0.32), 0.03, 8))
    bar = rounded_path([(-0.4, 1.2, 0.26), (-0.22, 1.16, 0.33), (0.22, 1.16, 0.33), (0.4, 1.2, 0.26)], 0.06)
    k.add('metal', path_tube(bar, 0.015, 8))
    for x in (-1, 1):
        k.add('rubber', tube((x * 0.3, 1.18, 0.29), (x * 0.43, 1.21, 0.25), 0.022, 10))
        k.add('trim', tube((x * 0.22, 1.18, 0.36), (x * 0.36, 1.19, 0.38), 0.008, 6))
    # racks: bent tube with cross bars
    for z0, z1 in ((0.5, 0.88), (-0.55, -0.95)):
        frame = rounded_path([(-0.46, 0.96, z0), (-0.46, 0.96, z1), (0.46, 0.96, z1), (0.46, 0.96, z0)], 0.06)
        k.add('metal', path_tube(frame, 0.014, 8))
        for i in range(4):
            z = z0 + (z1 - z0) * (i + 0.5) / 4
            k.add('metal', tube((-0.46, 0.96, z), (0.46, 0.96, z), 0.01, 6))
    # front bumper / brush guard
    k.add('metal', path_tube(rounded_path([(-0.3, 0.55, 0.85), (-0.3, 0.72, 0.98), (0.3, 0.72, 0.98), (0.3, 0.55, 0.85)], 0.07), 0.02, 8))
    # footwells
    for x in (-1, 1):
        k.add('trim', rbox((0.18, 0.05, 0.6), (x * 0.42, 0.52, -0.05), 0.02))
    # a-arms and shocks at each wheel
    for x in (-1, 1):
        for z in (0.66, -0.62):
            k.add('metal', tube((x * 0.2, 0.5, z), (x * 0.45, 0.48, z), 0.018, 6))
            k.add('chrome', tube((x * 0.25, 0.75, z - 0.04 * (1 if z > 0 else -1)), (x * 0.4, 0.5, z), 0.025, 8))
    # exhaust
    k.add('metal', tube((0.22, 0.75, -0.65), (0.22, 0.78, -0.98), 0.04, 10))
    # lamps
    for x in (-0.16, 0.16):
        k.add('lamp', rbox((0.14, 0.08, 0.04), (x, 0.78, 0.86), 0.015))
    k.add('brake', rbox((0.2, 0.06, 0.04), (0, 0.84, -0.97), 0.012))
    colour(k.parts['plastic'], camo)
    colour(k.parts['trim'], worn('#262626', amount=0.5, low=0.75))
    colour(k.parts['metal'], worn('#3a3c3e', amount=0.4, low=0.7))
    colour(k.parts['chrome'], solid(hexc('#c8ccd0')))
    colour(k.parts['seat'], lambda p, n: mix(hexc('#1b1b1b'), hexc('#2c2c2c'), fbm(p.x * 30, p.y * 30, p.z * 30)))
    colour(k.parts['rubber'], solid(hexc('#141414')))
    colour(k.parts['lamp'], solid(hexc('#fff6d8')))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    root = k.build(FINISHES)
    wf = wheel('atv_wheel_front', 0.3, 0.24, '#c8c2b4', 'atv', 'steel', 16)
    wr = wheel('atv_wheel_rear', 0.31, 0.26, '#c8c2b4', 'atv', 'steel', 16)
    return [root, wf, wr]


# wheel centres (spec x, y - suspension rest, z) and which wheel part, for the preview
def _w(x, y, zf, zr, yr=None):
    return [(sx * x, y, zf, 'front') for sx in (-1, 1)] + [(sx * x, yr if yr is not None else y, zr, 'rear') for sx in (-1, 1)]


WHEELS = {'atv': _w(0.5, 0.23, 0.66, -0.62), 'utv': _w(0.6, 0.3, 0.98, -0.98),
          'truck': _w(0.86, 0.37, 1.72, -1.62), 'pickup': _w(0.86, 0.37, 1.72, -1.62), 'flatbed': _w(0.86, 0.37, 1.72, -1.62),
          'tractor': [(sx * 0.82, 0.55, 1.55, 'front') for sx in (-1, 1)] + [(sx * 0.95, 0.85, -0.75, 'rear') for sx in (-1, 1)],
          'dirtbike': [(0, 0.36, 0.72, 'front'), (0, 0.34, -0.73, 'rear')],
          'golfcart': _w(0.5, 0.22, 0.82, -0.83), 'mower': [(sx * 0.36, 0.19, 0.52, 'front') for sx in (-1, 1)] + [(sx * 0.42, 0.26, -0.5, 'rear') for sx in (-1, 1)],
          'skidsteer': _w(0.66, 0.37, 0.5, -0.5)}


def utv():
    """The green side-by-side: hood and fenders, bench seat, roll cage with a roof, tilt bed."""
    k = Kit('utv')
    green = worn('#4f6b3a', amount=0.4, low=0.8)
    k.add('trim', rbox((1.2, 0.18, 2.7), (0, 0.55, 0), 0.04))  # frame + floor
    k.add('paint', rbox((1.36, 0.4, 0.86), (0, 0.88, 1.05), 0.08, taper=(0.92, 0.8)))  # hood
    k.add('paint', rbox((1.42, 0.1, 0.8), (0, 1.07, 1.0), 0.04, rot=(-0.18, 0, 0)))  # hood top
    for x in (-1, 1):
        k.add('paint', rbox((0.22, 0.08, 0.62), (x * 0.69, 0.95, 0.98), 0.03, segs=2))  # front fender lips
        k.add('paint', rbox((0.22, 0.08, 0.62), (x * 0.69, 0.92, -0.98), 0.03, segs=2))  # rear fender lips
        k.add('paint', rbox((0.05, 0.3, 1.0), (x * 0.68, 0.78, 0.0), 0.02))  # side panels
    k.add('trim', rbox((1.12, 0.28, 0.06), (0, 0.84, 1.49), 0.02))  # grille
    for i in range(6):
        k.add('metal', rbox((1.0, 0.012, 0.02), (0, 0.74 + i * 0.04, 1.52), 0.004, segs=1))
    # brush guard
    k.add('metal', path_tube(rounded_path([(-0.45, 0.62, 1.5), (-0.45, 1.05, 1.58), (0.45, 1.05, 1.58), (0.45, 0.62, 1.5)], 0.08), 0.025, 8))
    k.add('metal', tube((-0.45, 0.8, 1.56), (0.45, 0.8, 1.56), 0.02, 8))
    # dash, wheel, bench seat
    k.add('trim', rbox((1.24, 0.36, 0.32), (0, 1.06, 0.55), 0.05))
    wheel_ring = path_tube([(-0.32 + 0.16 * math.cos(a), 1.32 + 0.16 * math.sin(a) * math.cos(1.0), 0.42 - 0.16 * math.sin(a) * math.sin(1.0))
                            for a in [i / 20 * 2 * math.pi for i in range(21)]], 0.02, 8)
    k.add('rubber', wheel_ring)
    k.add('trim', tube((-0.32, 1.32, 0.42), (-0.32, 1.12, 0.55), 0.025, 8))
    for x in (-0.32, 0.32):
        k.add('seat', rbox((0.56, 0.14, 0.52), (x, 0.94, -0.15), 0.06, segs=3))
        k.add('seat', rbox((0.52, 0.5, 0.12), (x, 1.22, -0.42), 0.05, segs=3, rot=(-0.12, 0, 0)))
        k.add('seat', rbox((0.3, 0.1, 0.06), (x, 1.5, -0.47), 0.03, segs=2, rot=(-0.12, 0, 0)))  # headrest: two seats, not one bench
    k.add('trim', rbox((0.06, 0.18, 0.4), (0, 1.0, -0.2), 0.02))  # gap and console between the seats
    # passenger grab bar on the dash in front of the passenger seat
    k.add('metal', path_tube(rounded_path([(0.12, 1.22, 0.47), (0.14, 1.36, 0.43), (0.5, 1.36, 0.43), (0.52, 1.22, 0.47)], 0.05), 0.017, 8))
    k.add('rubber', tube((0.2, 1.36, 0.43), (0.44, 1.36, 0.43), 0.024, 10))
    # roll cage: two hoops and roof
    for x in (-1, 1):
        k.add('trim', path_tube(rounded_path([(x * 0.64, 0.62, 0.72), (x * 0.64, 2.02, 0.4), (x * 0.64, 2.02, -0.52), (x * 0.64, 0.62, -0.52)], 0.12), 0.035, 10))
    for z in (0.4, -0.52):
        k.add('trim', tube((-0.64, 2.02, z), (0.64, 2.02, z), 0.03, 8))
    k.add('paint', rbox((1.36, 0.06, 1.18), (0, 2.08, -0.05), 0.03))
    # bed with tailgate and rails
    k.add('trim', rbox((1.3, 0.08, 1.0), (0, 0.98, -1.0), 0.02))
    for x in (-1, 1):
        k.add('paint', rbox((0.05, 0.32, 1.0), (x * 0.64, 1.16, -1.0), 0.015))
    k.add('paint', rbox((1.3, 0.32, 0.05), (0, 1.16, -1.5), 0.015))
    k.add('paint', rbox((1.3, 0.32, 0.05), (0, 1.16, -0.5), 0.015))
    # shocks and a-arms
    for x in (-1, 1):
        for z in (0.98, -0.98):
            k.add('metal', tube((x * 0.25, 0.5, z), (x * 0.52, 0.42, z), 0.02, 6))
            k.add('chrome', tube((x * 0.3, 0.9, z), (x * 0.48, 0.45, z), 0.028, 8))
    for x in (-0.42, 0.42):
        k.add('lamp', rbox((0.2, 0.1, 0.04), (x, 0.95, 1.49), 0.02))
    for x in (-0.5, 0.5):
        k.add('brake', rbox((0.14, 0.08, 0.04), (x, 1.0, -1.53), 0.015))
    colour(k.parts['paint'], green)
    colour(k.parts['trim'], worn('#262626', amount=0.5, low=0.8))
    colour(k.parts['metal'], worn('#3d4044', amount=0.3))
    colour(k.parts['chrome'], solid(hexc('#c41f1f')))  # red shock springs
    colour(k.parts['seat'], camo)
    colour(k.parts['rubber'], solid(hexc('#161616')))
    colour(k.parts['lamp'], solid(hexc('#fff6d8')))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    root = k.build(FINISHES)
    w = wheel('utv_wheel_front', 0.33, 0.26, '#2a2a2a', 'atv', 'alloy', 18)
    wr = wheel('utv_wheel_rear', 0.33, 0.28, '#2a2a2a', 'atv', 'alloy', 18)
    return [root, w, wr]


TRUCK_STYLES = {
    'truck': dict(paint='#6f8a6e', roof='#ddd6c4', rough=0.6, rust=True, bed='pickup', rims='#d9d6cf', load='posts', rimstyle='steel'),
    'pickup': dict(paint='#a3271f', roof='#a3271f', rough=0.25, rust=False, bed='pickup', rims='#bfc3c7', load='toolbox', rimstyle='alloy'),
    'flatbed': dict(paint='#e3ddcf', roof='#e3ddcf', rough=0.5, rust=True, bed='flatbed', rims='#8f2a1f', load='bale', rimstyle='steel'),
}


def truck_kind(kind):
    st = TRUCK_STYLES[kind]
    k = Kit(kind)
    rusty = st['rust']

    def paintfn(base):
        b = hexc(base)

        def fn(p, n):
            c = mix(b, tint(b, 1.1), fbm(p.x * 4, p.y * 4, p.z * 4) * 0.5)
            if rusty:
                r = smoothstep(0.62, 0.7, fbm(p.x * 8 + 2, p.y * 8, p.z * 8)) * smoothstep(1.35, 0.95, p.y)
                c = mix(c, hexc('#7a4a2a'), r * 0.85)
                c = mix(c, tint(b, 0.8), smoothstep(1.4, 2.2, p.y) * 0.3 * (1 - abs(n.y)))  # sun-faded
            mud = smoothstep(1.0, 0.65, p.y) * smoothstep(0.4, 0.65, fbm(p.x * 9, p.y * 9, p.z * 9))
            return mix(c, hexc('#5b4a36'), mud * 0.5)
        return fn

    # frame and running gear
    k.add('trim', rbox((1.2, 0.2, 5.0), (0, 0.72, 0.1), 0.03))
    for z in (1.72, -1.62):
        k.add('metal', tube((-0.8, 0.37, z), (0.8, 0.37, z), 0.06, 10))  # axles
    k.add('metal', tube((0, 0.42, -1.62), (0, 0.5, 1.4), 0.04, 8))  # drive shaft
    # hood and front fenders: one rounded mass, wheel arches carved by darker paint
    k.add('paint', rbox((1.86, 0.58, 1.78), (0, 1.18, 1.85), 0.12, segs=3, taper=(0.97, 0.98)))
    k.add('paint', rbox((1.66, 0.1, 1.56), (0, 1.5, 1.82), 0.05, rot=(0.05, 0, 0)))
    # grille with bars and badge, chrome bumpers
    k.add('trim', rbox((1.42, 0.44, 0.06), (0, 1.16, 2.74), 0.02))
    for i in range(5):
        k.add('chrome', rbox((1.36, 0.02, 0.03), (0, 0.99 + i * 0.085, 2.775), 0.006, segs=1))
    k.add('chrome', rbox((2.0, 0.2, 0.2), (0, 0.84, 2.84), 0.05, segs=3))
    k.add('chrome', rbox((2.0, 0.17, 0.17), (0, 0.84, -2.7), 0.05, segs=3))
    for x in (-0.7, 0.7):
        k.add('lamp', rbox((0.3, 0.2, 0.05), (x, 1.2, 2.77), 0.04))
    for x in (-0.88, 0.88):
        k.add('brake', rbox((0.1, 0.3, 0.05), (x, 1.4, -2.68), 0.02))
    # cab: lower body, pillars, roof, glass
    k.add('paint', rbox((1.86, 0.64, 1.56), (0, 1.25, 0.32), 0.08, segs=3))
    k.add('glass', rbox((1.72, 0.56, 1.28), (0, 1.84, 0.3), 0.05, taper=(0.96, 0.88)))
    k.add('paint2', rbox((1.8, 0.1, 1.42), (0, 2.15, 0.26), 0.05, segs=3))
    for x in (-1, 1):
        k.add('paint2', rbox((0.07, 0.62, 0.09), (x * 0.88, 1.84, 0.95), 0.02, rot=(-0.3, 0, 0)))
        k.add('paint2', rbox((0.07, 0.62, 0.12), (x * 0.88, 1.84, -0.38), 0.02))
        k.add('trim', rbox((0.05, 0.2, 0.14), (x * 1.03, 1.72, 0.95), 0.02))  # mirrors
        k.add('trim', tube((x * 0.93, 1.72, 0.92), (x * 1.0, 1.72, 0.95), 0.012, 6))
        k.add('chrome', rbox((0.03, 0.03, 0.14), (x * 0.945, 1.45, 0.05), 0.01, segs=1))  # door handles
    # bench seat (cushion top at y 1.19, driver's hips at specs.ts seat [-0.42, 1.2, -0.08]), dash, wheel
    # (passenger at [+0.42, same height]): two cushions with a fold-down armrest between them
    for x in (-0.42, 0.42):
        k.add('seat', rbox((0.74, 0.5, 0.16), (x, 1.5, -0.34), 0.06, segs=3, rot=(-0.1, 0, 0)))
        k.add('seat', rbox((0.74, 0.16, 0.5), (x, 1.11, -0.04), 0.06, segs=3))
        k.add('seat', rbox((0.42, 0.14, 0.1), (x, 1.82, -0.38), 0.04, segs=2, rot=(-0.1, 0, 0)))  # headrest
    k.add('seat', rbox((0.16, 0.12, 0.44), (0, 1.27, -0.1), 0.04, segs=2))  # armrest
    k.add('trim', rbox((0.12, 0.5, 0.14), (0, 1.5, -0.37), 0.03, rot=(-0.1, 0, 0)))
    k.add('trim', rbox((1.7, 0.26, 0.3), (0, 1.48, 0.92), 0.05))
    # passenger grab handles: one on the dash above the glovebox, one on the right A-pillar
    k.add('chrome', path_tube(rounded_path([(0.2, 1.6, 0.78), (0.22, 1.67, 0.72), (0.62, 1.67, 0.72), (0.64, 1.6, 0.78)], 0.05), 0.016, 8))
    k.add('trim', path_tube(rounded_path([(0.86, 1.62, 0.88), (0.8, 1.64, 0.86), (0.8, 1.94, 0.77), (0.86, 1.96, 0.75)], 0.05), 0.018, 8))
    wheel_ring = path_tube([(-0.42 + 0.19 * math.cos(a), 1.6 + 0.19 * math.sin(a) * math.cos(0.9), 0.66 - 0.19 * math.sin(a) * math.sin(0.9))
                            for a in [i / 22 * 2 * math.pi for i in range(23)]], 0.022, 8)
    k.add('rubber', wheel_ring)
    k.add('trim', tube((-0.42, 1.6, 0.66), (-0.42, 1.44, 0.86), 0.03, 8))
    if st['bed'] == 'pickup':
        k.add('trim', rbox((1.82, 0.1, 2.14), (0, 1.0, -1.55), 0.02))
        for x in (-1, 1):
            k.add('paint', rbox((0.08, 0.5, 2.15), (x * 0.9, 1.28, -1.55), 0.03))
            k.add('paint', rbox((0.12, 0.18, 1.0), (x * 0.95, 1.06, -1.62), 0.06, segs=3))  # rear arches
            k.add('trim', rbox((0.05, 0.42, 0.98), (x * 0.94, 0.88, -1.62), 0.02))
        k.add('paint', rbox((1.86, 0.5, 0.08), (0, 1.28, -2.62), 0.03))
        k.add('paint', rbox((1.86, 0.5, 0.08), (0, 1.28, -0.5), 0.03))
        k.add('chrome', rbox((0.3, 0.05, 0.03), (0, 1.42, -2.67), 0.01, segs=1))  # tailgate handle
    else:
        k.add('wood', *[rbox((2.1, 0.06, 0.3), (0, 1.12, -0.55 - i * 0.32), 0.01, segs=1) for i in range(8)])
        k.add('trim', rbox((2.12, 0.1, 2.34), (0, 1.03, -1.55), 0.02))
        for x in (-1, 1):
            for z in (-0.6, -1.55, -2.55):
                k.add('trim', rbox((0.08, 0.6, 0.08), (x * 1.0, 1.48, z), 0.01))
            k.add('wood', rbox((0.06, 0.16, 2.2), (x * 1.0, 1.68, -1.55), 0.01))
            k.add('trim', rbox((0.25, 0.08, 1.0), (x * 0.95, 0.98, -1.62), 0.02))
        rack = rounded_path([(-0.98, 1.08, -0.45), (-0.98, 2.05, -0.45), (0.98, 2.05, -0.45), (0.98, 1.08, -0.45)], 0.1)
        k.add('trim', path_tube(rack, 0.04, 8))
        for i in range(5):
            k.add('trim', tube((-0.98, 1.25 + i * 0.17, -0.45), (0.98, 1.25 + i * 0.17, -0.45), 0.014, 6))
    if st['load'] == 'posts':
        for dx in (0.3, 0.42, 0.36):
            k.add('wood', tube((dx, 1.12 + (dx - 0.3) * 0.5, -0.6), (dx + 0.02, 1.2, -2.4), 0.05, 7))
        sack = rbox((0.5, 0.26, 0.72), (-0.45, 1.19, -1.9), 0.1, segs=3, rot=(0, 0.3, 0))
        k.add('hay', sack)
    elif st['load'] == 'toolbox':
        k.add('chrome', rbox((1.82, 0.4, 0.5), (0, 1.44, -0.8), 0.03))
        for i in range(10):
            k.add('metal', rbox((1.8, 0.004, 0.48), (0, 1.645, -0.8 + (i - 4.5) * 0.045), 0.0, segs=1))
    else:
        import bmesh as _b
        bm = _b.new()
        bale_rings = []
        for i in range(9):
            x = -0.62 + 1.24 * i / 8
            r = 0.75 * (1 - 0.04 * (abs(x) / 0.62) ** 4)
            bale_rings.append([(x, 1.93 + math.cos(a) * r, -1.6 + math.sin(a) * r) for a in [j / 28 * 2 * math.pi for j in range(28)]])
        b = new_obj('bale', loft(bale_rings))
        k.add('hay', b)
    colour(k.parts['paint'], paintfn(st['paint']))
    colour(k.parts['paint2'], paintfn(st['roof']))
    colour(k.parts['trim'], worn('#262626', amount=0.5, low=1.0))
    colour(k.parts['metal'], worn('#3d4044', amount=0.5, low=0.9))
    colour(k.parts['chrome'], lambda p, n: mix(hexc('#c9c9c4'), hexc('#8a8a86'), fbm(p.x * 20, p.y * 20, p.z * 20) * (0.8 if rusty else 0.3)))
    colour(k.parts['glass'], solid(hexc('#2d3c48')))
    colour(k.parts['lamp'], solid(hexc('#fff6d8')))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    colour(k.parts['seat'], lambda p, n: mix(hexc('#5a4632'), hexc('#3e2f22'), fbm(p.x * 14, p.y * 14, p.z * 14)))
    colour(k.parts['rubber'], solid(hexc('#1a1a1a')))
    if 'wood' in k.parts:
        colour(k.parts['wood'], lambda p, n: mix(hexc('#6e5232'), hexc('#9a7a4e'), fbm(p.x * 30, p.y * 6, p.z * 30)))
    if 'hay' in k.parts:
        if st['load'] == 'bale':
            colour(k.parts['hay'], lambda p, n: mix(hexc('#b8984e'), hexc('#d8b866'), fbm(p.x * 40, p.y * 12, p.z * 12)))
        else:
            colour(k.parts['hay'], lambda p, n: mix(hexc('#d8cfb3'), hexc('#bfb497'), fbm(p.x * 20, p.y * 20, p.z * 20)))
    fin = dict(FINISHES)
    fin['paint'] = fin['paint2'] = (st['rough'], 0.1, None)
    root = k.build(fin)
    wf = wheel(f'{kind}_wheel_front', 0.42, 0.28, st['rims'], 'road', st['rimstyle'], 26)
    wr = wheel(f'{kind}_wheel_rear', 0.42, 0.28, st['rims'], 'road', st['rimstyle'], 26)
    return [root, wf, wr]


def tractor():
    """The farm's orange Kubota: compact utility tractor, closed cab, orange rims, front loader,
    hay spear on the three-point hitch."""
    k = Kit('tractor')
    orange = '#ea5a17'
    # engine block, hood, grey lower panels, grille
    k.add('trim', rbox((0.7, 0.55, 2.1), (0, 1.05, 1.05), 0.05))
    k.add('paint', rbox((0.88, 0.52, 2.06), (0, 1.5, 1.0), 0.12, segs=3, taper=(0.94, 1.0)))
    k.add('paint2', rbox((0.92, 0.24, 1.9), (0, 1.17, 1.05), 0.05))
    k.add('trim', rbox((0.8, 0.55, 0.06), (0, 1.4, 2.05), 0.03))
    for i in range(7):
        k.add('metal', rbox((0.72, 0.015, 0.03), (0, 1.18 + i * 0.07, 2.085), 0.005, segs=1))
    for x in (-0.3, 0.3):
        k.add('lamp', rbox((0.18, 0.1, 0.04), (x, 1.68, 2.06), 0.02))
    # side vents on the hood
    for x in (-1, 1):
        for i in range(5):
            k.add('trim', rbox((0.01, 0.03, 0.3), (x * 0.445, 1.42 + i * 0.05, 1.5), 0.004, segs=1))
    # front axle and steering arms
    k.add('trim', rbox((1.5, 0.16, 0.2), (0, 0.57, 1.55), 0.04))
    # exhaust with a rain cap
    k.add('metal', tube((0.55, 1.6, -0.05), (0.55, 3.1, -0.05), 0.055, 10))
    k.add('metal', rbox((0.14, 0.02, 0.14), (0.55, 3.12, -0.05), 0.01, rot=(0.3, 0, 0)))
    # transmission, rear axle, drawbar
    k.add('trim', rbox((1.0, 0.75, 1.1), (0, 1.15, -0.55), 0.06))
    k.add('trim', tube((-1.05, 0.85, -0.75), (1.05, 0.85, -0.75), 0.11, 12))
    k.add('metal', rbox((0.2, 0.1, 0.7), (0, 0.7, -1.3), 0.02))
    # rear fenders: curved over the big tyres
    for x in (-1, 1):
        arc = []
        for i in range(10):
            a = math.pi * (0.1 + 0.8 * i / 9)
            arc.append([(x * (0.95 + dx), 0.85 + math.sin(a) * 0.95, -0.75 + math.cos(a) * 0.95 * (1 if True else 1)) for dx in (-0.27, 0.27)])
        bm = bmesh.new()
        top = [[bm.verts.new(P(*v)) for v in pair] for pair in arc]
        for a_, b_ in zip(top, top[1:]):
            bm.faces.new((a_[0], a_[1], b_[1], b_[0]))
        f = new_obj('fender', bm)
        m = f.modifiers.new('sol', 'SOLIDIFY'); m.thickness = 0.04
        apply_mods(f)
        auto_smooth(f, 50)
        k.add('paint', f)
        k.add('brake', rbox((0.1, 0.16, 0.05), (x * 0.5, 2.0, -1.33), 0.02))
    # cab
    k.add('trim', rbox((1.3, 0.1, 1.3), (0, 1.55, -0.65), 0.02))
    k.add('seat', rbox((0.5, 0.12, 0.5), (0, 1.68, -0.7), 0.05, segs=3))
    k.add('seat', rbox((0.5, 0.55, 0.12), (0, 1.95, -0.95), 0.05, segs=3))
    for x in (-1, 1):
        for z in (-1.25, -0.05):
            k.add('paint2', rbox((0.08, 1.45, 0.08), (x * 0.62, 2.3, z), 0.02))
        k.add('chrome', tube((x * 0.66, 1.75, -0.45), (x * 0.66, 2.65, -0.45), 0.014, 6))  # grab rails
        k.add('trim', rbox((0.16, 0.08, 0.4), (x * 0.72, 1.3, -0.35), 0.02))  # step
        k.add('trim', rbox((0.04, 0.16, 0.18), (x * 0.72, 2.45, 0.02), 0.02))  # mirror
    k.add('glass', rbox((1.22, 1.3, 1.18), (0, 2.32, -0.65), 0.04))
    k.add('paint2', rbox((1.46, 0.12, 1.46), (0, 3.02, -0.65), 0.04))
    k.add('paint', rbox((1.38, 0.16, 1.36), (0, 3.14, -0.65), 0.06, segs=3))
    for x in (-0.45, 0.45):  # work lights on the roof
        k.add('lamp', rbox((0.12, 0.08, 0.05), (x, 3.06, 0.08), 0.015))
    k.add('lamp', rbox((0.1, 0.1, 0.1), (0, 3.26, -0.65), 0.04))  # beacon base (amber shown as lamp)
    wheel_ring = path_tube([(0.18 * math.cos(a), 2.1 + 0.18 * math.sin(a) * math.cos(1.0), -0.22 - 0.18 * math.sin(a) * math.sin(1.0))
                            for a in [i / 20 * 2 * math.pi for i in range(21)]], 0.022, 8)
    k.add('rubber', wheel_ring)
    k.add('paint2', rbox((0.5, 0.35, 0.2), (0, 1.85, -0.12), 0.04))
    # loader: towers, arms, cross tube, cylinders, bucket
    for x in (-1, 1):
        k.add('paint', rbox((0.14, 0.75, 0.3), (x * 0.62, 1.55, 0.25), 0.03))
        arm = rounded_path([(x * 0.62, 1.9, 0.3), (x * 0.62, 1.95, 1.0), (x * 0.62, 1.4, 2.55)], 0.3, 6)
        k.add('paint', path_tube(arm, 0.08, 8))
        k.add('metal', tube((x * 0.57, 1.2, 0.5), (x * 0.57, 1.8, 1.4), 0.04, 8))
        k.add('chrome', tube((x * 0.57, 1.8, 1.4), (x * 0.57, 1.9, 1.55), 0.022, 8))
    k.add('paint', tube((-0.62, 1.5, 2.4), (0.62, 1.5, 2.4), 0.05, 8))
    bucket = []
    for i in range(9):
        a = -0.2 + 1.7 * i / 8
        bucket.append((math.cos(a), math.sin(a)))
    bm = bmesh.new()
    rows = [[bm.verts.new(P(x, 1.33 - 0.3 * s_, 2.85 - 0.3 * c_)) for (c_, s_) in bucket] for x in (-0.95, 0.95)]
    for i in range(len(bucket) - 1):
        bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
    b = new_obj('bucket', bm)
    mm = b.modifiers.new('sol', 'SOLIDIFY'); mm.thickness = 0.03
    apply_mods(b); auto_smooth(b, 50)
    k.add('paint', b)
    for x in (-1, 1):
        side = new_obj('side', loft([[(x * 0.95 + dx, 1.33 - 0.3 * s_, 2.85 - 0.3 * c_) for (c_, s_) in bucket] for dx in (0, -x * 0.03)], True, True))
        k.add('paint', side)
    k.add('metal', rbox((1.92, 0.04, 0.08), (0, 1.03, 3.15), 0.01))
    # hay spear
    for x in (-0.3, 0.3):
        k.add('metal', rbox((0.12, 0.12, 0.5), (x, 0.95, -1.45), 0.02, rot=(0.25, 0, 0)))
    k.add('paint', rbox((1.1, 0.7, 0.1), (0, 0.95, -1.75), 0.03))
    k.add('trim', rbox((1.1, 0.08, 0.14), (0, 1.3, -1.75), 0.02))
    k.add('chrome', tube((0, 0.88, -1.8), (0, 0.88, -3.05), 0.06, 10, 0.008))
    for x in (-0.42, 0.42):
        k.add('chrome', tube((x, 0.88, -1.8), (x, 0.88, -2.3), 0.035, 8, 0.006))
    colour(k.parts['paint'], worn(orange, amount=0.45, low=1.2, scale=3))
    colour(k.parts['paint2'], worn('#3b3f44', amount=0.35, low=1.2))
    colour(k.parts['trim'], worn('#202224', amount=0.5, low=1.1))
    colour(k.parts['metal'], worn('#4a4d50', amount=0.4))
    colour(k.parts['chrome'], solid(hexc('#bfc3c7')))
    colour(k.parts['seat'], solid(hexc('#1f1f1f')))
    colour(k.parts['rubber'], solid(hexc('#161616')))
    colour(k.parts['glass'], solid(hexc('#2d3c48')))
    colour(k.parts['lamp'], solid(hexc('#fff6d8')))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    fin = dict(FINISHES)
    fin['paint'] = (0.4, 0.1, None)
    root = k.build(fin)
    wf = wheel('tractor_wheel_front', 0.48, 0.3, '#e8601c', 'lug', 'tractor', 14)
    wr = wheel('tractor_wheel_rear', 0.8, 0.45, '#e8601c', 'lug', 'tractor', 22)
    return [root, wf, wr]



# ---------------------------------------------------------------------------- moving parts and the 2026-12-12 rides


def moving(k, parent, pivot, axis=(0, 1, 0), finishes=None):
    """Build Kit k as a moving part: an empty named k.kind at `pivot` (chassis frame, glTF) under
    `parent`, its local +y along `axis` (the steering axis for a fork; plain y otherwise), so the
    game turns it about its own y (fork) or x (arms) and moves it along y (deck)."""
    r = k.build(finishes or FINISHES)
    ay = Vector(axis).normalized()
    ax = Vector((1, 0, 0))
    az = ax.cross(ay).normalized()
    m3 = Matrix((to_b(ax), to_b(-az), to_b(ay))).transposed()  # Blender local x, y, z = glTF local x, -z, y
    M = Matrix.Translation(P(*pivot)) @ m3.to_4x4()
    inv = M.inverted()
    for ch in r.children:
        ch.data.transform(inv @ ch.matrix_world)
        ch.matrix_basis = Matrix()
    r.matrix_basis = M
    r.parent = parent
    return r


def to_b(v):
    return Vector((v.x, -v.z, v.y))


def red_plastic(p, n):
    return mix(hexc('#c42a1c'), hexc('#8e1f15'), fbm(p.x * 8, p.y * 8, p.z * 8) * 0.35)


def dirtbike():
    """A farm trail bike: 21/18 in spoked wheels, red plastics, long flat seat, high front fender.
    Wheels at z +0.72 (front) and -0.73 (rear), centres y 0.36 / 0.34, x = 0 (no mirror needed).
    dirtbike_fork: fork legs, clamps, bars, fender, number plate and lamp; pivot on the steering
    head, local +y up the steering axis (26 deg rake): steer by turning it about its own y."""
    k = Kit('dirtbike')
    head, axle = Vector((0, 1.02, 0.4)), Vector((0, 0.36, 0.72))
    # frame: head tube, down tube under the engine, twin spars back to the swingarm pivot, subframe
    k.add('metal', tube(tuple(head + Vector((0, 0.07, -0.03))), tuple(head - Vector((0, 0.1, -0.04))), 0.035, 12))
    k.add('metal', path_tube(rounded_path([(0, 0.95, 0.42), (0, 0.4, 0.28), (0, 0.3, -0.05), (0, 0.38, -0.16)], 0.1), 0.026, 8))
    for x in (-0.09, 0.09):
        k.add('metal', path_tube(rounded_path([(0, 0.98, 0.38), (x, 0.88, 0.1), (x, 0.82, -0.12), (x, 0.42, -0.14)], 0.08), 0.022, 8))
        k.add('metal', tube((x * 0.8, 0.82, -0.12), (x * 0.7, 0.92, -0.75), 0.014, 6))
        k.add('metal', tube((x * 0.8, 0.5, -0.14), (x * 0.7, 0.9, -0.62), 0.012, 6))
    # engine: crankcase, finned cylinder, side covers
    k.add('trim', rbox((0.26, 0.3, 0.36), (0, 0.44, 0.02), 0.04))
    k.add('trim', rbox((0.18, 0.22, 0.2), (0, 0.66, 0.18), 0.03, rot=(0.35, 0, 0)))
    for i in range(4):
        k.add('metal', rbox((0.22, 0.012, 0.22), (0, 0.6 + i * 0.04, 0.17 + i * 0.015), 0.004, segs=1, rot=(0.35, 0, 0)))
    for x in (-1, 1):
        k.add('metal', rbox((0.03, 0.2, 0.22), (x * 0.14, 0.44, 0.0), 0.03, segs=2))
    # tank, radiator shrouds, seat, side panels, rear fender
    k.add('plastic', rbox((0.28, 0.2, 0.42), (0, 0.98, 0.17), 0.08, segs=3, rot=(0.15, 0, 0), taper=(0.85, 0.9)))
    for x in (-1, 1):
        k.add('plastic', rbox((0.04, 0.22, 0.28), (x * 0.155, 0.88, 0.26), 0.03, segs=2, rot=(0.3, x * 0.12, 0), taper=(1.0, 1.2)))
        k.add('trim', rbox((0.04, 0.2, 0.16), (x * 0.12, 0.7, 0.36), 0.015))  # radiators behind the shrouds
        k.add('plastic', rbox((0.04, 0.24, 0.4), (x * 0.13, 0.84, -0.44), 0.03, segs=2))
    seat = rbox((0.24, 0.1, 0.86), (0, 1.0, -0.3), 0.04, segs=3, rot=(0.04, 0, 0))
    xform(seat, lambda g: g + Vector((0, 0.025 * math.cos(g.z * 2.5), 0)))
    k.add('seat', seat)
    fend = rbox((0.2, 0.035, 0.48), (0, 0.97, -0.86), 0.02, segs=2, rot=(0.14, 0, 0), taper=(0.75, 1.0))
    xform(fend, lambda g: g + Vector((-g.x * 0.25 * max(0.0, -0.8 - g.z), 0, 0)))  # narrows to the tail
    k.add('plastic', fend)
    k.add('brake', rbox((0.08, 0.04, 0.03), (0, 1.02, -1.08), 0.01))
    # swingarm and shock (red spring)
    for x in (-0.09, 0.09):
        k.add('metal', tube((x, 0.4, -0.14), (x, 0.34, -0.73), 0.024, 8, 0.018))
    k.add('metal', tube((-0.1, 0.4, -0.14), (0.1, 0.4, -0.14), 0.02, 8))
    k.add('chrome', tube((0, 0.47, -0.32), (0, 0.84, -0.16), 0.035, 10))
    k.add('metal', tube((0, 0.45, -0.34), (0, 0.88, -0.15), 0.014, 6))
    # exhaust: header out of the cylinder, round the right side, silencer under the seat
    pipe = rounded_path([(0.02, 0.62, 0.3), (0.1, 0.5, 0.38), (0.17, 0.42, 0.25), (0.17, 0.5, -0.12), (0.16, 0.78, -0.4)], 0.08, 5)
    k.add('chrome', path_tube(pipe, 0.022, 8))
    k.add('metal', tube((0.16, 0.76, -0.38), (0.15, 0.9, -0.82), 0.045, 12, 0.04))
    # footpegs, chain, sprocket, kickstand foot
    for x in (-1, 1):
        k.add('metal', rbox((0.1, 0.025, 0.05), (x * 0.17, 0.36, -0.1), 0.008, segs=1))
    k.add('trim', path_tube([(-0.11, 0.42, 0.0), (-0.11, 0.36, -0.73), (-0.11, 0.28, -0.73), (-0.11, 0.34, 0.0)], 0.008, 4))
    k.add('metal', tube((-0.115, 0.34, -0.73), (-0.105, 0.34, -0.73), 0.11, 18))
    colour(k.parts['plastic'], red_plastic)
    colour(k.parts['trim'], worn('#2a2a2a', amount=0.5, low=0.6))
    colour(k.parts['metal'], worn('#5a5d60', amount=0.4, low=0.6))
    colour(k.parts['chrome'], lambda p, n: hexc('#c41f1f') if p.z < -0.15 and abs(p.x) < 0.05 else mix(hexc('#b8b2a8'), hexc('#6d5a44'), fbm(p.x * 20, p.y * 20, p.z * 20) * 0.5))
    colour(k.parts['seat'], lambda p, n: mix(hexc('#1b1b1b'), hexc('#2c2c2c'), fbm(p.x * 30, p.y * 30, p.z * 30)))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    root = k.build(FINISHES)
    # the fork, in chassis coordinates first
    f = Kit('dirtbike_fork')
    ax = (head - axle).normalized()
    for x in (-0.085, 0.085):
        top = head + ax * 0.12 + Vector((x, 0, 0))
        mid = axle + ax * 0.36 + Vector((x, 0, 0))
        f.add('chrome', tube(tuple(top), tuple(mid), 0.022, 10))
        f.add('metal', tube(tuple(mid + ax * 0.04), tuple(axle + Vector((x, 0, 0))), 0.03, 10))
    f.add('metal', tube((-0.09, axle.y, axle.z), (0.09, axle.y, axle.z), 0.012, 8))  # axle
    for d in (0.1, -0.08):  # triple clamps
        c = head + ax * d
        f.add('trim', rbox((0.26, 0.04, 0.09), tuple(c), 0.015, rot=(-0.45, 0, 0)))
    bar = rounded_path([(-0.4, 1.24, 0.3), (-0.2, 1.2, 0.36), (0.2, 1.2, 0.36), (0.4, 1.24, 0.3)], 0.06)
    f.add('metal', path_tube(bar, 0.014, 8))
    f.add('metal', tube((0, 1.13, 0.38), (0, 1.2, 0.36), 0.02, 8))
    for x in (-1, 1):
        f.add('rubber', tube((x * 0.28, 1.23, 0.32), (x * 0.42, 1.25, 0.29), 0.02, 10))
        f.add('trim', tube((x * 0.2, 1.22, 0.38), (x * 0.36, 1.21, 0.42), 0.007, 6))  # levers
        f.add('plastic', rbox((0.04, 0.03, 0.1), (x * 0.38, 1.26, 0.33), 0.01, segs=1))  # hand guards
    # high front fender off the lower clamp, number plate with the headlamp
    ff = rbox((0.15, 0.03, 0.58), (0, 0.8, 0.74), 0.015, segs=2, taper=(0.7, 1.0))
    xform(ff, lambda g: g - Vector((0, 0.5 * (g.z - 0.7) ** 2, 0)))  # bowed over the tyre
    f.add('plastic', ff)
    plate = rbox((0.24, 0.26, 0.03), tuple(head + ax * 0.02 + Vector((0, -0.02, 0.1))), 0.03, segs=2, rot=(-0.45, 0, 0))
    f.add('paint', plate)
    f.add('lamp', rbox((0.1, 0.07, 0.02), tuple(head + ax * 0.0 + Vector((0, -0.07, 0.14))), 0.012, rot=(-0.45, 0, 0)))
    colour(f.parts['chrome'], solid(hexc('#c9c3a0')))  # gold-ish fork tubes
    colour(f.parts['metal'], worn('#3a3c3e', amount=0.4))
    colour(f.parts['trim'], solid(hexc('#2a2a2a')))
    colour(f.parts['rubber'], solid(hexc('#141414')))
    colour(f.parts['plastic'], red_plastic)
    colour(f.parts['paint'], lambda p, n: hexc('#e8e4da'))
    colour(f.parts['lamp'], solid(hexc('#fff6d8')))
    moving(f, root, tuple(head), tuple(ax))
    wf = wheel('dirtbike_wheel_front', 0.355, 0.085, '#b9bcbf', 'atv', 'spoke', 26)
    wr = wheel('dirtbike_wheel_rear', 0.34, 0.115, '#b9bcbf', 'atv', 'spoke', 26)
    return [root, wf, wr]


def golfcart():
    """Two-seat farm golf cart: green body, cream roof on four posts, tan bench split in two seats
    (x = -0.3 driver, +0.3 passenger, cushion top y 0.74), windscreen, small turf tyres.
    Wheels x 0.5, y 0.22, z +0.82 / -0.83."""
    k = Kit('golfcart')
    green = worn('#2f5d3a', amount=0.3, low=0.6)
    k.add('trim', rbox((0.9, 0.12, 2.3), (0, 0.32, 0), 0.03))  # chassis + floor
    k.add('paint', rbox((1.12, 0.46, 0.62), (0, 0.6, 1.0), 0.12, segs=3, taper=(0.9, 0.82)))  # front cowl
    k.add('paint', rbox((1.08, 0.08, 0.5), (0, 0.85, 0.92), 0.04, rot=(-0.25, 0, 0)))
    k.add('rubber', rbox((1.14, 0.12, 0.08), (0, 0.42, 1.33), 0.04))  # front bumper
    k.add('trim', rbox((1.0, 0.06, 1.0), (0, 0.42, 0.25), 0.02))  # floor mat
    k.add('paint', rbox((1.12, 0.42, 1.0), (0, 0.55, -0.52), 0.08, segs=3))  # rear body under the seat
    for x in (-1, 1):  # fender lips
        k.add('paint', rbox((0.16, 0.06, 0.52), (x * 0.52, 0.5, 0.86), 0.02))
        k.add('paint', rbox((0.16, 0.06, 0.52), (x * 0.52, 0.5, -0.83), 0.02))
    # dash with a cubby, steering column and wheel at the driver (x -0.3)
    k.add('paint', rbox((1.04, 0.3, 0.22), (0, 0.86, 0.66), 0.05))
    k.add('trim', rbox((0.3, 0.12, 0.05), (0.28, 0.86, 0.55), 0.02))
    k.add('trim', tube((-0.3, 0.8, 0.62), (-0.3, 1.08, 0.44), 0.022, 8))
    wheel_ring = path_tube([(-0.3 + 0.17 * math.cos(a), 1.1 + 0.17 * math.sin(a) * math.cos(1.0), 0.42 - 0.17 * math.sin(a) * math.sin(1.0))
                            for a in [i / 20 * 2 * math.pi for i in range(21)]], 0.018, 8)
    k.add('rubber', wheel_ring)
    # two seats, a seam between, backs, passenger hip handle
    for x in (-0.3, 0.3):
        k.add('seat', rbox((0.54, 0.12, 0.48), (x, 0.8, -0.3), 0.05, segs=3))
        k.add('seat', rbox((0.52, 0.42, 0.1), (x, 1.12, -0.58), 0.05, segs=3, rot=(-0.15, 0, 0)))
    k.add('metal', path_tube(rounded_path([(0.56, 0.76, -0.06), (0.6, 0.98, -0.12), (0.6, 0.98, -0.46), (0.56, 0.8, -0.52)], 0.06), 0.018, 8))
    k.add('metal', path_tube(rounded_path([(-0.56, 0.76, -0.06), (-0.6, 0.98, -0.12), (-0.6, 0.98, -0.46), (-0.56, 0.8, -0.52)], 0.06), 0.018, 8))
    # roof posts, roof, windscreen
    for x in (-1, 1):
        k.add('metal', tube((x * 0.5, 0.86, 0.72), (x * 0.52, 1.95, 0.5), 0.022, 8))
        k.add('metal', tube((x * 0.5, 0.75, -0.68), (x * 0.52, 1.95, -0.7), 0.022, 8))
    k.add('plastic', rbox((1.2, 0.06, 1.62), (0, 1.98, -0.08), 0.04, segs=3))
    k.add('glass', rbox((1.0, 0.92, 0.02), (0, 1.44, 0.62), 0.01, rot=(0.2, 0, 0)))
    # rear bag well / farm basket
    k.add('metal', path_tube(rounded_path([(-0.48, 0.78, -0.75), (-0.48, 0.98, -0.75), (-0.48, 0.98, -1.2), (0.48, 0.98, -1.2), (0.48, 0.98, -0.75), (0.48, 0.78, -0.75)], 0.06), 0.014, 8))
    k.add('trim', rbox((0.96, 0.04, 0.46), (0, 0.78, -0.98), 0.01))
    for x in (-0.38, 0.38):
        k.add('lamp', rbox((0.14, 0.08, 0.03), (x, 0.7, 1.3), 0.02))
        k.add('brake', rbox((0.1, 0.08, 0.03), (x, 0.66, -1.03), 0.015))
    colour(k.parts['paint'], green)
    colour(k.parts['plastic'], lambda p, n: mix(hexc('#ece5d2'), hexc('#cfc6ae'), fbm(p.x * 6, p.y * 6, p.z * 6) * 0.4))
    colour(k.parts['trim'], worn('#262626', amount=0.4, low=0.6))
    colour(k.parts['metal'], worn('#c9c9c4', amount=0.2))
    colour(k.parts['seat'], lambda p, n: mix(hexc('#c9a97a'), hexc('#a8875c'), fbm(p.x * 20, p.y * 20, p.z * 20) * 0.6))
    colour(k.parts['rubber'], solid(hexc('#161616')))
    colour(k.parts['glass'], solid(hexc('#3a4a56')))
    colour(k.parts['lamp'], solid(hexc('#fff6d8')))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    root = k.build(FINISHES)
    wf = wheel('golfcart_wheel_front', 0.23, 0.2, '#c9c9c4', 'road', 'alloy', 20)
    wr = wheel('golfcart_wheel_rear', 0.23, 0.2, '#c9c9c4', 'road', 'alloy', 20)
    return [root, wf, wr]


def mower():
    """Riding lawn mower: red hood, black high-back seat (centre, cushion top y 0.7), steering wheel,
    rear fenders. Wheels x 0.36 front (y 0.19, z +0.52) and 0.42 rear (y 0.26, z -0.5).
    mower_deck: the cutting deck under the middle, pivot at its top centre (0, 0.2, 0.02):
    the game lowers it by moving it down its y (about 0.1 m to cutting height)."""
    k = Kit('mower')
    red = worn('#b8281c', amount=0.3, low=0.5)
    k.add('trim', rbox((0.5, 0.12, 1.5), (0, 0.3, 0.0), 0.03))  # frame
    hood = rbox((0.62, 0.36, 0.72), (0, 0.52, 0.62), 0.1, segs=3, taper=(0.82, 0.8))
    k.add('paint', hood)
    k.add('trim', rbox((0.44, 0.2, 0.04), (0, 0.48, 0.98), 0.03))  # grille
    k.add('lamp', rbox((0.12, 0.05, 0.03), (-0.14, 0.62, 0.97), 0.012))
    k.add('lamp', rbox((0.12, 0.05, 0.03), (0.14, 0.62, 0.97), 0.012))
    k.add('rubber', rbox((0.66, 0.08, 0.08), (0, 0.32, 1.03), 0.03))  # bumper
    # footboards, console, steering
    for x in (-1, 1):
        k.add('trim', rbox((0.2, 0.04, 0.6), (x * 0.3, 0.3, 0.05), 0.015))
    k.add('paint', rbox((0.36, 0.4, 0.26), (0, 0.62, 0.22), 0.06, rot=(0.25, 0, 0)))
    k.add('trim', tube((0, 0.76, 0.22), (0, 0.98, 0.1), 0.02, 8))
    wheel_ring = path_tube([(0.15 * math.cos(a), 1.0 + 0.15 * math.sin(a) * math.cos(0.9), 0.08 - 0.15 * math.sin(a) * math.sin(0.9))
                            for a in [i / 20 * 2 * math.pi for i in range(21)]], 0.016, 8)
    k.add('rubber', wheel_ring)
    k.add('metal', tube((0.26, 0.45, 0.0), (0.3, 0.72, 0.02), 0.01, 6))  # deck lift lever
    k.add('rubber', tube((0.3, 0.72, 0.02), (0.31, 0.8, 0.02), 0.016, 8))
    # rear body, fenders over the big wheels, seat
    k.add('paint', rbox((0.76, 0.18, 0.62), (0, 0.5, -0.45), 0.05, segs=2))
    for x in (-1, 1):
        fe = rbox((0.24, 0.05, 0.62), (x * 0.42, 0.6, -0.48), 0.03, segs=2)
        xform(fe, lambda g: g - Vector((0, 1.1 * g.z ** 2 * 0 + (g.z + 0.48) ** 2 * 1.2, 0)))
        k.add('paint', fe)
    k.add('trim', rbox((0.42, 0.16, 0.34), (0, 0.48, -0.25), 0.03))
    k.add('seat', rbox((0.46, 0.1, 0.42), (0, 0.65, -0.35), 0.05, segs=3))
    k.add('seat', rbox((0.44, 0.42, 0.1), (0, 0.9, -0.58), 0.06, segs=3, rot=(-0.15, 0, 0)))
    k.add('brake', rbox((0.08, 0.04, 0.02), (-0.3, 0.5, -0.77), 0.01))
    k.add('brake', rbox((0.08, 0.04, 0.02), (0.3, 0.5, -0.77), 0.01))
    colour(k.parts['paint'], red)
    colour(k.parts['trim'], worn('#262626', amount=0.4, low=0.5))
    colour(k.parts['metal'], solid(hexc('#8a8d90')))
    colour(k.parts['seat'], solid(hexc('#1d1d1d')))
    colour(k.parts['rubber'], solid(hexc('#161616')))
    colour(k.parts['lamp'], solid(hexc('#fff6d8')))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    root = k.build(FINISHES)
    d = Kit('mower_deck')
    deck = rbox((1.12, 0.12, 0.6), (0, 0.13, 0.02), 0.05, segs=3, taper=(0.96, 0.9))
    d.add('paint2', deck)
    d.add('trim', rbox((1.16, 0.04, 0.64), (0, 0.08, 0.02), 0.015))  # skirt
    d.add('paint2', rbox((0.16, 0.08, 0.3), (0.62, 0.1, -0.02), 0.03, rot=(0, 0, -0.25)))  # discharge chute
    for x in (-1, 1):  # anti-scalp wheels
        d.add('rubber', tube((x * 0.56, 0.05, 0.3), (x * 0.56 + x * 0.03, 0.05, 0.3), 0.04, 10))
    for x in (-0.28, 0.28):  # spindle caps
        d.add('metal', tube((x, 0.19, 0.02), (x, 0.22, 0.02), 0.05, 12))
    colour(d.parts['paint2'], worn('#2b2b2b', amount=0.5, low=0.3))
    colour(d.parts['trim'], solid(hexc('#1b1b1b')))
    colour(d.parts['rubber'], solid(hexc('#161616')))
    colour(d.parts['metal'], solid(hexc('#8a8d90')))
    moving(d, root, (0, 0.2, 0.02))
    wf = wheel('mower_wheel_front', 0.19, 0.15, '#d8d4c8', 'road', 'steel', 18)
    wr = wheel('mower_wheel_rear', 0.26, 0.21, '#d8d4c8', 'atv', 'steel', 18)
    return [root, wf, wr]


def skidsteer():
    """Small skid-steer loader: yellow body, cage cab with the seat in the middle (y 0.95), engine at
    the back. Wheels x 0.66, y 0.37, z +0.5 / -0.5. skidsteer_arms: lift arms down both sides
    with the bucket, pivot on the arm hinge (0, 1.62, -0.72): raise by turning about its own x."""
    k = Kit('skidsteer')
    yel = worn('#e0a41c', amount=0.45, low=0.6, scale=3)
    k.add('paint', rbox((1.08, 0.62, 2.0), (0, 0.6, -0.05), 0.06))  # lower body between the tyres
    k.add('paint', rbox((1.2, 0.7, 0.6), (0, 1.05, -0.78), 0.08, segs=3))  # engine housing
    k.add('trim', rbox((0.9, 0.36, 0.04), (0, 1.05, -1.09), 0.02))  # rear grille
    for i in range(6):
        k.add('metal', rbox((0.84, 0.012, 0.02), (0, 0.92 + i * 0.05, -1.11), 0.004, segs=1))
    k.add('trim', rbox((1.24, 0.06, 0.14), (0, 0.32, -1.08), 0.02))  # counterweight bar
    for x in (-1, 1):  # track-style fenders over both wheels
        k.add('paint', rbox((0.36, 0.05, 1.42), (x * 0.66, 0.84, 0.0), 0.02))
    # cab: posts, roof, side screens, seat, joysticks, a step at the front
    for x in (-1, 1):
        for z in (0.42, -0.42):
            k.add('trim', tube((x * 0.46, 0.92, z), (x * 0.46, 1.86, z * 0.95), 0.035, 8))
        k.add('glass', rbox((0.02, 0.8, 0.78), (x * 0.46, 1.38, 0.0), 0.005))  # side screen
    k.add('trim', rbox((1.0, 0.08, 1.0), (0, 1.9, 0.0), 0.03))
    k.add('glass', rbox((0.86, 0.9, 0.02), (0, 1.36, 0.43), 0.01))  # front door
    k.add('seat', rbox((0.48, 0.12, 0.44), (0, 0.95, -0.08), 0.05, segs=3))
    k.add('seat', rbox((0.46, 0.52, 0.1), (0, 1.25, -0.32), 0.05, segs=3, rot=(-0.12, 0, 0)))
    for x in (-0.3, 0.3):
        k.add('trim', rbox((0.1, 0.16, 0.26), (x, 1.03, 0.08), 0.02))
        k.add('rubber', tube((x, 1.1, 0.14), (x, 1.24, 0.16), 0.02, 8))
    k.add('metal', rbox((0.7, 0.04, 0.22), (0, 0.52, 0.6), 0.01))
    for x in (-0.42, 0.42):
        k.add('lamp', rbox((0.1, 0.08, 0.04), (x, 1.78, 0.44), 0.015))
        k.add('brake', rbox((0.1, 0.08, 0.03), (x, 1.2, -1.09), 0.015))
    colour(k.parts['paint'], yel)
    colour(k.parts['trim'], worn('#222222', amount=0.5, low=0.8))
    colour(k.parts['metal'], worn('#4a4d50', amount=0.4))
    colour(k.parts['seat'], solid(hexc('#1d1d1d')))
    colour(k.parts['rubber'], solid(hexc('#161616')))
    colour(k.parts['glass'], solid(hexc('#2d3c48')))
    colour(k.parts['lamp'], solid(hexc('#fff6d8')))
    colour(k.parts['brake'], solid(hexc('#a01818')))
    root = k.build(FINISHES)
    a = Kit('skidsteer_arms')
    hinge = Vector((0, 1.62, -0.72))
    for x in (-1, 1):
        arm = rounded_path([(x * 0.6, 1.62, -0.72), (x * 0.6, 1.66, -0.2), (x * 0.6, 1.35, 0.55), (x * 0.6, 0.55, 1.05)], 0.25, 6)
        a.add('paint', path_tube(arm, 0.07, 8))
        a.add('metal', tube((x * 0.62, 1.62, -0.72), (x * 0.7, 1.62, -0.72), 0.06, 10))  # hinge pin boss
        a.add('metal', tube((x * 0.55, 0.85, -0.45), (x * 0.55, 1.25, 0.25), 0.045, 8))  # lift cylinder
        a.add('chrome', tube((x * 0.55, 1.25, 0.25), (x * 0.55, 1.4, 0.45), 0.025, 8))
    a.add('paint', tube((-0.6, 0.7, 0.98), (0.6, 0.7, 0.98), 0.05, 8))  # quick-attach cross tube
    bucket = [(math.cos(t), math.sin(t)) for t in [-0.2 + 1.7 * i / 8 for i in range(9)]]
    bm = bmesh.new()
    rows = [[bm.verts.new(P(x, 0.38 - 0.3 * s_, 1.38 - 0.3 * c_)) for (c_, s_) in bucket] for x in (-0.86, 0.86)]
    for i in range(len(bucket) - 1):
        bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
    b = new_obj('bucket', bm)
    mm = b.modifiers.new('sol', 'SOLIDIFY'); mm.thickness = 0.03
    apply_mods(b); auto_smooth(b, 50)
    a.add('trim', b)
    for x in (-1, 1):
        a.add('trim', new_obj('side', loft([[(x * 0.86 + dx, 0.38 - 0.3 * s_, 1.38 - 0.3 * c_) for (c_, s_) in bucket] for dx in (0, -x * 0.03)], True, True)))
    a.add('metal', rbox((1.74, 0.03, 0.08), (0, 0.07, 1.37), 0.01))  # cutting edge
    colour(a.parts['paint'], yel)
    colour(a.parts['trim'], worn('#2a2a2a', amount=0.6, low=0.4))
    colour(a.parts['metal'], worn('#4a4d50', amount=0.4))
    colour(a.parts['chrome'], solid(hexc('#bfc3c7')))
    moving(a, root, tuple(hinge))
    wf = wheel('skidsteer_wheel_front', 0.37, 0.27, '#e0a41c', 'atv', 'steel', 14)
    wr = wheel('skidsteer_wheel_rear', 0.37, 0.27, '#e0a41c', 'atv', 'steel', 14)
    return [root, wf, wr]

BUILDERS = {'atv': atv, 'utv': utv, 'truck': lambda: truck_kind('truck'), 'pickup': lambda: truck_kind('pickup'),
            'flatbed': lambda: truck_kind('flatbed'), 'tractor': tractor,
            'dirtbike': dirtbike, 'golfcart': golfcart, 'mower': mower, 'skidsteer': skidsteer}


def main():
    reset('props_vehicles')
    roots = []
    for kind, fn in BUILDERS.items():
        if ONLY and kind not in ONLY:
            continue
        print(kind)
        roots += fn()
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    from surface import texture_all
    print('textured materials:', texture_all())
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        # each body with its wheels put on (copies made after the export), plus the first wheel
        shows = []
        for r in roots:
            if '_wheel_' in r.name or r.name not in WHEELS:
                continue
            for (x, y, z, which) in WHEELS[r.name]:
                src = bpy.data.objects[f'{r.name}_wheel_{which}']
                for ch in src.children:
                    c = ch.copy()
                    bpy.context.scene.collection.objects.link(c)
                    c.parent = r
                    c.matrix_parent_inverse.identity()
                    c.matrix_basis = Matrix.Translation(P(x, y, z)) @ (Matrix.Scale(-1, 4, (1, 0, 0)) if x < 0 else Matrix())
            shows.append(r)
        for r in roots:  # park the loose wheels out of every shot
            if '_wheel_' in r.name:
                r.location = P(0, -50, 0)
        shows += [r for r in roots if r.name == 'tractor_wheel_rear']
        preview(PREVIEW, shows, cols=2, size=560, cam_dir=(0.9, 0.45, 1.0), fit=0.8)


main()
