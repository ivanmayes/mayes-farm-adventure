"""Pond catches for the fishing game, modelled in Blender: bluegill, redear, bass, catfish,
Old Whiskers, snapping turtle and the old boot.

Each catch is one root node named by its species id. Contract kept from the old
procedural fishMesh.ts: nose (toe for the boot, beak for the turtle) along +z, and
1 unit long (fish: nose to tail tip; turtle: shell length; boot: heel to toe), so the
game scales a root by the catch's length in metres. Origin at the body's centre.

usage: python scripts/blender/props/fish.py public/models/props/fish.glb [preview.png]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402,F401
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, hash3, material, new_obj, empty, paint,  # noqa: E402
                 subsurf, solidify, loft, sheet, uv_sphere, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None


def catmull(xs, ys, x):
    """Smooth interpolation through (xs, ys)."""
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    i = max(k for k in range(len(xs) - 1) if xs[k] <= x)
    t = (x - xs[i]) / (xs[i + 1] - xs[i])
    p0 = ys[max(i - 1, 0)]; p1 = ys[i]; p2 = ys[i + 1]; p3 = ys[min(i + 2, len(ys) - 1)]
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)


S = [0, 0.05, 0.18, 0.38, 0.6, 0.82, 1.0]
FISH = {
    'bluegill': dict(tail=0.21, top=[0.004, 0.07, 0.17, 0.225, 0.19, 0.095, 0.055], bot=[0.004, 0.06, 0.155, 0.205, 0.165, 0.08, 0.05],
                     w=[0.004, 0.035, 0.058, 0.064, 0.052, 0.028, 0.014], mouth=-0.012, eye=(0.12, 0.025, 0.037), fork=0.25,
                     dorsal=(0.3, 0.84, 0.13, 0.55), anal=(0.6, 0.86, 0.11), spiny=True),
    'redear': dict(tail=0.2, top=[0.004, 0.045, 0.125, 0.172, 0.15, 0.08, 0.048], bot=[0.004, 0.04, 0.115, 0.16, 0.135, 0.07, 0.045],
                   w=[0.004, 0.03, 0.055, 0.06, 0.05, 0.027, 0.014], mouth=-0.014, eye=(0.12, 0.022, 0.034), fork=0.3,
                   dorsal=(0.3, 0.84, 0.12, 0.55), anal=(0.6, 0.86, 0.1), spiny=True),
    'bass': dict(tail=0.19, top=[0.008, 0.05, 0.098, 0.128, 0.118, 0.075, 0.048], bot=[0.01, 0.055, 0.092, 0.118, 0.1, 0.062, 0.042],
                 w=[0.006, 0.05, 0.068, 0.074, 0.06, 0.034, 0.017], mouth=-0.02, eye=(0.11, 0.03, 0.028), fork=0.3,
                 dorsal=(0.3, 0.86, 0.1, 0.5), anal=(0.63, 0.86, 0.075), spiny=True, bigmouth=True, notch=True),
    'catfish': dict(tail=0.18, top=[0.022, 0.042, 0.066, 0.09, 0.088, 0.06, 0.04], bot=[0.018, 0.03, 0.05, 0.072, 0.07, 0.05, 0.034],
                    w=[0.035, 0.07, 0.09, 0.08, 0.062, 0.034, 0.015], mouth=-0.008, eye=(0.1, 0.03, 0.017), fork=0.75,
                    dorsal=(0.27, 0.4, 0.1, 0.0), anal=(0.58, 0.95, 0.06), adipose=True, barbels=True),
    'whiskers': dict(tail=0.17, top=[0.025, 0.046, 0.072, 0.1, 0.095, 0.065, 0.044], bot=[0.02, 0.034, 0.056, 0.083, 0.078, 0.055, 0.038],
                     w=[0.04, 0.08, 0.1, 0.09, 0.07, 0.038, 0.017], mouth=-0.008, eye=(0.1, 0.032, 0.015), fork=0.35,
                     dorsal=(0.27, 0.4, 0.1, 0.0), anal=(0.58, 0.95, 0.06), adipose=True, barbels=True, long_barbels=True),
}

# Linear colours per species: back, side, belly, accent.
COL = {
    'bluegill': dict(back=hexc('#2f4a46'), side=hexc('#7f9a92'), belly=hexc('#e6dcb2'), breast=hexc('#d88a2a'), bar=hexc('#3b4f4c'), fin=hexc('#4f6158')),
    'redear': dict(back=hexc('#4a5230'), side=hexc('#a8a465'), belly=hexc('#ece0b0'), breast=hexc('#e2b23a'), bar=hexc('#6f6a3c'), fin=hexc('#6a6a45')),
    'bass': dict(back=hexc('#2a3d1f'), side=hexc('#7c9654'), belly=hexc('#f0ebdc'), breast=hexc('#e9e3c9'), bar=hexc('#1f2a17'), fin=hexc('#5d6e43')),
    'catfish': dict(back=hexc('#39434d'), side=hexc('#8d9aa6'), belly=hexc('#ecebe5'), breast=hexc('#e6e4dc'), bar=hexc('#141619'), fin=hexc('#59636d')),
    'whiskers': dict(back=hexc('#3b352b'), side=hexc('#7a705c'), belly=hexc('#d6cdb6'), breast=hexc('#d0c6ad'), bar=hexc('#1d1a15'), fin=hexc('#4e473b')),
}


def body_fn(sp):
    f = FISH[sp]
    L = 1 - f['tail']

    def at(s):
        """(z, top, bottom, half width, centre y) at s in 0..1 nose -> peduncle."""
        z = 0.5 - s * L
        yc = f['mouth'] * (1 - smoothstep(0, 0.2, s))
        k = 1 - 0.35 * smoothstep(0.88, 1.0, s)  # pinch into a thin tail base
        return z, catmull(S, f['top'], s) * k, catmull(S, f['bot'], s) * k, catmull(S, f['w'], s) * (1 - 0.55 * smoothstep(0.85, 1.0, s)), yc
    return at


def surf_fn(sp):
    """The body surface: (s 0 nose..1 peduncle, t 0..1 round the body) -> glTF point.
    t = 0 is the back, 0.25 the right side (+x), 0.5 the belly."""
    at = body_fn(sp)
    f = FISH[sp]

    def surf(s, t):
        z, top, bot, w, yc = at(s)
        flat = 2.0 + (0.8 if f.get('barbels') else 0.25) * (1 - smoothstep(0, 0.4, s))
        a = t * 2 * math.pi
        c, sn = math.cos(a), math.sin(a)
        h = top if c > 0 else bot
        e = 2 / flat
        y = math.copysign(abs(c) ** e, c) * h + yc
        x = math.copysign(abs(sn) ** e, sn) * w
        if f.get('bigmouth'):
            if c < 0:
                z += 0.026 * (1 - smoothstep(0, 0.1, s)) * min(1, -c * 2)  # lower jaw juts out (underbite)
                y -= 0.006 * (1 - smoothstep(0, 0.14, s)) * min(1, -c * 2)
            # the gape: a groove from the lips back past the eye
            v = (y - yc) / h if h else 0
            mv = -0.12 - 0.25 * s / 0.15
            g = smoothstep(0.12, 0.0, abs(v - mv)) * smoothstep(0.16, 0.1, s)
            x *= 1 - 0.22 * g
            y -= 0.006 * g
        if f.get('barbels') and c > 0:
            y -= 0.25 * h * (1 - smoothstep(0, 0.3, s)) * c ** 2  # flat head top
        return Vector((x, y, z))
    return surf


NS, NA = 44, 28


def body_s(i):
    return (i / NS) ** 1.25 * 0.999 + 0.001


def build_body(sp):
    surf = surf_fn(sp)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UV')
    vs = [[bm.verts.new(P(*surf(body_s(i), k / NA))) for k in range(NA)] for i in range(NS + 1)]
    for i in range(NS):
        for k in range(NA):
            k2 = (k + 1) % NA
            face = bm.faces.new((vs[i][k], vs[i][k2], vs[i + 1][k2], vs[i + 1][k]))
            for loop, (ii, kk) in zip(face.loops, ((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k))):
                loop[uvl].uv = (body_s(ii), kk / NA)
    for i, cap in ((0, True), (NS, False)):
        c = bm.verts.new(sum((v.co for v in vs[i]), Vector()) / NA)
        for k in range(NA):
            k2 = (k + 1) % NA
            tri = (vs[i][k2], vs[i][k], c) if cap else (vs[i][k], vs[i][k2], c)
            face = bm.faces.new(tri)
            uvs = ((body_s(i), (k + 1) / NA), (body_s(i), k / NA), (body_s(i), (k + 0.5) / NA)) if cap else \
                  ((body_s(i), k / NA), (body_s(i), (k + 1) / NA), (body_s(i), (k + 0.5) / NA))
            for loop, uv in zip(face.loops, uvs):
                loop[uvl].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = new_obj(sp + '_body', bm)
    subsurf(o, 1)
    return o


def bake_body(sp, W=1024, H=512):
    """Paints the body colour function straight into a texture, texel by texel, through the
    surface function (crisp spots, flaps and mouth lines without a dense mesh)."""
    import numpy as np
    surf = surf_fn(sp)
    fn = body_colour(sp)
    px = np.zeros((H, W, 4), dtype='float32')
    px[..., 3] = 1
    e = 1e-3
    for j in range(H):
        t = (j + 0.5) / H
        for i in range(W):
            s = min(0.998, max(0.001, (i + 0.5) / W))
            p = surf(s, t)
            n = (surf(s, t + e) - p).cross(surf(s + e, t) - p)
            n = n.normalized() if n.length > 0 else Vector((0, 1, 0))
            if n.dot(p - Vector((0, 0, p.z))) < 0:
                n = -n
            px[j, i, :3] = fn(p, n)
    img = bpy.data.images.new(sp + '_colour', W, H, alpha=False)
    img.pixels = px.ravel().tolist()
    img.pack()
    return img


_scales = None


def scales_image():
    """Normal map of overlapping scales laid out in body UV space (34 along x 30 around)."""
    global _scales
    if _scales:
        return _scales
    import numpy as np
    W, H, NX, NY = 2048, 1024, 56, 46
    yy, xx = np.mgrid[0:H, 0:W]
    u = xx / W * NX
    v = yy / H * NY
    h = np.zeros((H, W))
    row = np.floor(v)
    for dr in (-1, 0, 1):
        r = row + dr
        off = np.where(r % 2 == 1, 0.5, 0.0)
        for dc in (-1, 0, 1):
            cu = np.floor(u - off) + dc + off + 0.5
            cv = r + 0.5
            dx = (u - cu)
            dy = (v - cv) * 1.25
            d = np.sqrt(dx * dx + dy * dy)
            bump = np.clip(1 - d * 1.1, 0, 1) ** 0.7 * (0.65 + 0.35 * np.clip(dx * 2, -1, 1))
            h = np.maximum(h, bump)
    h *= np.clip((xx / W - 0.22) / 0.06, 0, 1)  # no scales on the head
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * W / NX / 10
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * H / NY / 10
    n = np.dstack([-gx, -gy, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    rgba = np.dstack([n * 0.5 + 0.5, np.ones_like(h)]).astype('float32')
    img = bpy.data.images.new('fish_scales', W, H, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels = rgba.ravel().tolist()
    img.pack()
    _scales = img
    return img


def skin_material(sp):
    m = bpy.data.materials.new(sp + '_skin')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    col = nt.nodes.new('ShaderNodeTexImage'); col.image = bake_body(sp)
    nt.links.new(col.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.3 if sp not in ('catfish', 'whiskers') else 0.4
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = scales_image()
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'UV'
    nm.inputs['Strength'].default_value = 0.0 if sp in ('catfish', 'whiskers') else 0.22  # catfish have no scales, just skin
    nt.links.new(tex.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def body_colour(sp):
    c = COL[sp]
    f = FISH[sp]
    at = body_fn(sp)
    L = 1 - f['tail']
    seed = sum(map(ord, sp))

    def fn(p, n):
        s = min(max((0.5 - p.z) / L, 0), 1)
        z, top, bot, w, yc = at(s)
        v = (p.y - yc) / (top if p.y > yc else bot)  # -1 belly .. 1 back
        col = mix(c['belly'], c['side'], smoothstep(-0.75, -0.1, v))
        col = mix(col, c['back'], smoothstep(0.15, 0.85, v))
        nz = fbm(p.x * 30 + seed, p.y * 30, p.z * 30)
        if sp in ('bluegill', 'redear'):
            col = mix(col, c['breast'], smoothstep(-0.2, -0.75, v) * smoothstep(0.85, 0.3, s) * 0.85)
            bars = 0.5 + 0.5 * math.cos((s - 0.18) * 2 * math.pi * 6.5)
            col = mix(col, c['bar'], bars ** 3 * smoothstep(-0.5, 0.2, v) * smoothstep(0.12, 0.3, s) * (0.55 if sp == 'bluegill' else 0.25))
            if sp == 'redear':
                col = mix(col, hexc('#5a5a2c'), smoothstep(0.62, 0.7, vnoise(p.x * 140, p.y * 140, p.z * 140)) * 0.6)
            # the "ear" flap behind the eye: black, red-edged on a redear
            # blue cheek streaks on a bluegill
            # the "ear" flap: an oval tab behind the gill cover, red-edged on a redear
            d = math.hypot((s - 0.255) / 0.05, (v - 0.12) / 0.17)
            if abs(n.x) > 0.25:
                if sp == 'redear':
                    col = mix(col, hexc('#c8361c'), smoothstep(1.25, 1.05, d) * smoothstep(0.235, 0.27, s))
                col = mix(col, hexc('#0a0c0f'), smoothstep(1.02, 0.9, d))
            if sp == 'bluegill':
                col = mix(col, hexc('#3d6e9c'), smoothstep(0.92, 1, math.sin(v * 22 + s * 30)) * smoothstep(0.24, 0.1, s) * smoothstep(-0.6, 0, v) * 0.6)
        elif sp == 'bass':
            band = abs(v - 0.05 + 0.12 * (vnoise(s * 26, 3, 1) - 0.5) + 0.06 * math.sin(s * 70))
            col = mix(col, c['bar'], smoothstep(0.22, 0.08, band) * smoothstep(0.1, 0.22, s) * 0.85)
            col = mix(col, c['back'], smoothstep(0.55, 0.75, fbm(p.x * 18, p.y * 18 + 3, p.z * 18)) * smoothstep(-0.2, 0.4, v) * 0.5)
        elif sp in ('catfish', 'whiskers'):
            # soft round speckles on a jittered grid
            gs, gt = s * 60, (math.atan2(p.x, p.y) / math.pi + 1) * 18
            ci, cj = math.floor(gs), math.floor(gt)
            ox, oy = hash3(ci, cj, 1.0), hash3(ci, cj, 2.0)
            dd = math.hypot(gs - ci - 0.2 - 0.6 * ox, (gt - cj - 0.2 - 0.6 * oy) * 0.8)
            on = hash3(ci, cj, 3.0) > 0.55
            col = mix(col, c['bar'], (smoothstep(0.22, 0.12, dd) if on else 0) * smoothstep(-0.4, 0.2, v) * (0.9 if sp == 'catfish' else 0.35))
            if sp == 'whiskers':
                scar = abs(math.sin(p.z * 40 + p.y * 25)) < 0.05 and fbm(p.x * 8, p.y * 8, p.z * 8) > 0.6
                col = mix(col, hexc('#9f9483'), 0.6 if scar else 0)
        # gill cover line and the mouth
        gill = abs(s - (0.2 if not f.get('barbels') else 0.17) - 0.04 * v * v)
        col = mix(col, tuple(x * 0.62 for x in col), smoothstep(0.005, 0.0, gill) * smoothstep(-0.9, -0.5, v) * smoothstep(0.95, 0.5, v))
        mend = 0.15 if f.get('bigmouth') else 0.06 if f.get('barbels') else 0.045
        mv = -0.12 - 0.25 * s / mend  # the gape slopes down towards the back
        if s < mend and abs(n.x) > 0.15:
            col = mix(col, hexc('#120d0a'), smoothstep(0.1, 0.03, abs(v - mv)) * smoothstep(mend, mend * 0.8, s))
        if s < 0.012:
            col = mix(col, hexc('#120d0a'), smoothstep(0.35, 0.1, abs(v - mv)))
        col = tuple(x * (0.9 + 0.2 * nz) for x in col)
        return col
    return fn


def fin(name, base0, base1, height, tilt=(0, 1, -0.35), nu=14, nv=5, shape=None, spiny_to=0.0):
    """A fin membrane: base along base0->base1 (glTF), rising `height` along `tilt`."""
    b0, b1 = Vector(base0), Vector(base1)
    d = Vector(tilt).normalized()

    def fn(u, v):
        h = height * (shape(u) if shape else math.sin(math.pi * min(1, u * 1.1)) ** 0.6)
        if u < spiny_to:  # spiny front: notched membrane
            h *= 0.75 + 0.25 * abs(math.sin(u / spiny_to * math.pi * 5))
        p = b0.lerp(b1, u) + d * h * v
        return tuple(p)
    bm = sheet(fn, nu, nv)
    o = new_obj(name, bm)
    # remember u (along the base) and v (out to the edge) for the ray colouring
    o['fin'] = [*b0, *b1, *d, height]
    solidify(o, 0.0024, 0)
    subsurf(o, 1)
    return o


def fin_colour(sp, o, ray_n=14):
    c = COL[sp]
    if 'fin' in o:
        q = list(o['fin'])
        b0, b1, height = Vector(q[0:3]), Vector(q[3:6]), q[9]
    else:
        b0 = b1 = None
        height = 0.1
    base = (b1 - b0) if b0 is not None else None
    dorsal = o.name.endswith('_dorsal')

    def fn(p, n):
        if base is None:  # caudal: rays fan out from the peduncle
            u = math.atan2(p.y, -p.z + 0.4) * 6
            v = min(1, abs(p.z + 0.25) * 8)
        else:
            rel = p - b0
            u = rel.dot(base) / base.length_squared
            v = min(1, max(0, (rel - base * u).length / max(height, 1e-4)))
            u *= ray_n
        ray = (0.5 + 0.5 * math.cos(u * 2 * math.pi)) ** 6
        col = mix(c['fin'], tuple(x * 0.55 for x in c['fin']), ray * 0.8)
        col = mix(col, mix(c['fin'], (0.85, 0.85, 0.8), 0.35), smoothstep(0.6, 1, v))  # thin see-through look at the edge
        if sp == 'bluegill' and dorsal and u / ray_n > 0.78:
            col = mix(col, hexc('#0d1014'), smoothstep(0.85, 0.92, u / ray_n) * (1 - v) * 0.9)  # dark spot at the back of the dorsal
        return col
    return fn


def eye(name, centre, r, side, iris='#c39a33'):
    """An eyeball sunk into the head (only a shallow dome shows) with a round black pupil."""
    o = new_obj(name, uv_sphere(centre, r, 32, 18))
    cx = Vector(centre)
    paint(o, lambda p, n: mix(hexc(iris), hexc('#7a5a1c'), smoothstep(0.2, 0.9, (p - cx).normalized().y * 0.5 + 0.5) * 0.5))
    pc = cx + Vector((side * r * 0.8, 0, 0))
    pupil = new_obj(name + '_pupil', uv_sphere(tuple(pc), r * 0.55, 20, 12, (0.42, 1, 1)))
    paint(pupil, lambda p, n: hexc('#030303'))
    return join([o, pupil], name)


def tube(name, pts, r0, r1, segs=8):
    rings = []
    pts = [Vector(p) for p in pts]
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized(); w = d.cross(u).normalized()
        r = r0 + (r1 - r0) * i / (len(pts) - 1)
        rings.append([tuple(p + (u * math.cos(k * 2 * math.pi / segs) + w * math.sin(k * 2 * math.pi / segs)) * r) for k in range(segs)])
    return new_obj(name, loft(rings))


def build_fish(sp):
    f = FISH[sp]
    root = empty(sp)
    at = body_fn(sp)
    parts = [build_body(sp)]
    fins = []
    # dorsal: spiny + soft for sunfish/bass, one short tall fin for catfish
    s0, s1, h, spiny = f['dorsal']
    z0, t0, _, _, yc0 = at(s0)
    z1, t1, _, _, yc1 = at(s1)
    shape = (lambda u: 0.55 + 0.45 * math.sin(math.pi * min(1, u * 1.05)) if u > spiny else 0.75) if spiny else None
    if f.get('notch'):
        shape = lambda u: (0.15 + 0.85 * smoothstep(0.0, 0.12, abs(u - spiny) * 2)) * (0.8 if u < spiny else 0.95) * math.sin(math.pi * min(1, u * 1.04)) ** 0.3
    fins.append(fin(sp + '_dorsal', (0, t0 + yc0 - 0.008, z0), (0, t1 + yc1 - 0.006, z1), h, (0, 1, -0.45), 22, 4, shape, spiny))
    # anal fin
    a0, a1, ah = f['anal']
    z0, _, b0, _, yc0 = at(a0)
    z1, _, b1, _, yc1 = at(a1)
    fins.append(fin(sp + '_anal', (0, -b0 + yc0 + 0.006, z0), (0, -b1 + yc1 + 0.004, z1), ah, (0, -1, -0.5), 14, 4))
    if f.get('adipose'):
        z0, t0, _, _, _ = at(0.8)
        z1, t1, _, _, _ = at(0.92)
        fins.append(fin(sp + '_adipose', (0, t0 - 0.004, z0), (0, t1 - 0.003, z1), 0.035, (0, 1, -0.6), 8, 3))
    # caudal fin from the peduncle
    zp, tp, bp, _, ycp = at(1.0)
    L = f['tail']
    fork = f['fork']

    def caudal(u, v):
        yy = (u - 0.5) * 2  # -1..1
        spread = (tp + bp) / 2 + v * (0.16 if not f.get('barbels') else 0.12)
        back = L * v * (1 - fork * (1 - abs(yy) ** 1.6) * smoothstep(0.3, 1, v))
        return (0, ycp + yy * spread * (0.6 + 0.4 * v), zp + 0.01 - back)
    bm = sheet(caudal, 12, 8)
    o = new_obj(sp + '_caudal', bm)
    o['fin'] = [0, ycp + tp, zp, 0, ycp - bp, zp, 0, 0, -1, L]
    solidify(o, 0.003, 0)
    subsurf(o, 1)
    fins.append(o)
    # pectoral and pelvic pairs
    for side in (-1, 1):
        zz, tt, bb, ww, yc = at(0.26)
        fins.append(fin(f'{sp}_pec{side}', (side * ww * 1.02, yc - bb * 0.05, zz), (side * ww * 1.02, yc - bb * 0.42, zz - 0.01),
                        0.11 if not f.get('barbels') else 0.09, (side * 0.3, -0.05, -0.95), 10, 6,
                        lambda u: math.sin(math.pi * u) ** 0.5 * (0.7 + 0.3 * u)))
        zz, tt, bb, ww, yc = at(0.36)
        fins.append(fin(f'{sp}_pel{side}', (side * ww * 0.3, yc - bb * 0.92, zz), (side * ww * 0.3, yc - bb * 0.85, zz - 0.05),
                        0.07, (side * 0.4, -0.7, -0.7), 8, 5, lambda u: math.sin(math.pi * u) ** 0.6))
    for o in fins:
        paint(o, fin_colour(sp, o))
    # eyes
    es, eh, er = f['eye']
    surf = surf_fn(sp)
    for side in (-1, 1):
        t = 0.25 - (0.07 if not f.get('barbels') else 0.1)
        sp_ = surf(es, t if side > 0 else 1 - t)
        centre = sp_ - Vector((side * er * 0.55, 0, 0))
        parts.append(eye(f'{sp}_eye{side}', tuple(centre), er, side))
    # barbels: 4 long at the mouth corners and upper lip, 4 short on the chin
    if f.get('barbels'):
        k = 1.6 if f.get('long_barbels') else 1
        zz, tt, bb, ww, yc = at(0.02)
        for side in (-1, 1):
            for (sx, sy, ln, droop) in ((0.9, 0.0, 0.22, 0.5), (0.4, 0.4, 0.12, 0.2), (0.35, -0.9, 0.07, 1.0), (0.12, -0.9, 0.06, 1.0)):
                base = Vector((side * ww * sx * 1.3, yc + tt * sy, zz - 0.012))
                pts = []
                for i in range(21):
                    t = i / 20
                    out = math.sin(t * math.pi / 2)
                    pts.append(base + Vector((side * ln * k * 0.75 * out, -ln * k * (0.15 + droop * 0.5) * t ** 2.2,
                                              ln * k * (0.25 * t - 0.75 * t * t))))
                parts.append(tube(f'{sp}_barbel', pts, 0.006, 0.0015, 8))
                paint(parts[-1], lambda p, n: hexc('#1d1a16'))
    skin = parts[0]
    skin.data.materials.append(skin_material(sp))
    skin.name = sp + '_body'
    skin.parent = root
    obj = join(parts[1:] + fins, sp + '_fins')
    obj.data.materials.append(material('fish', rough=0.35))
    obj.parent = root
    return root


# ---------------------------------------------------------------------------
# Snapping turtle (shell length 1, beak towards +z)

def build_turtle():
    root = empty('turtle')
    parts = []
    A, B, H = 0.5, 0.4, 0.27  # half length, half width, shell height

    def scute_edge(x, z):
        """0 on a scute seam, ~1 inside a plate (vertebrals down the middle, costals either side)."""
        u, w = x / B, z / A
        rows = [0.62, 0.3, 0.0, -0.3, -0.62]
        dz = min(abs(w - r) for r in (0.78, 0.46, 0.15, -0.15, -0.46, -0.78)) * 6
        dx = abs(abs(u) - 0.3) * 6
        return min(dz, dx, 1)

    def carapace(u, v):
        a = u * 2 * math.pi
        r = v ** 0.9
        x, z = math.sin(a) * B * r, math.cos(a) * A * r
        rr = min(1, (x / B) ** 2 + (z / A) ** 2)
        y = H * (1 - rr) ** 0.55
        # three keels with knobs at the back of each plate
        keel = 0
        for kx in (-0.28, 0, 0.28):
            keel += 0.035 * math.exp(-((x / B - kx) / 0.08) ** 2) * (0.6 + 0.4 * math.sin(z / A * math.pi * 3.2 + 1) ** 2)
        y += keel * (1 - rr) ** 0.3
        y += 0.03 * smoothstep(0.0, 0.7, scute_edge(x, z)) * (1 - rr) ** 0.4  # each plate raised, seams sunk
        # serrated back edge
        if v > 0.97 and z < 0:
            y -= 0.02 * (0.5 + 0.5 * math.sin(a * 22)) * smoothstep(0, -0.3, z / A)
        return (x, y + 0.02, z)
    bm = sheet(carapace, 48, 16)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    shell = new_obj('turtle_shell', bm)
    solidify(shell, 0.018, -1)
    subsurf(shell, 1)

    def shell_col(p, n):
        e = scute_edge(p.x, p.z)
        nz = fbm(p.x * 14, p.y * 14, p.z * 14)
        col = mix(hexc('#3c3a25'), hexc('#5f5a37'), nz)
        col = mix(col, hexc('#4a5a2c'), smoothstep(0.6, 0.8, fbm(p.x * 9 + 4, p.y * 9, p.z * 9)) * 0.35)  # a little algae
        col = mix(hexc('#2a2719'), col, smoothstep(0.0, 0.25, e))
        col = mix(col, tuple(min(1, x * 1.25) for x in col), smoothstep(0.6, 1.0, e) * 0.5)  # plate centres catch light
        if n.y < -0.2:
            col = hexc('#2a271a')
        return col
    paint(shell, shell_col)
    parts.append(shell)
    # plastron (small, cross shaped underneath)
    bm = sheet(lambda u, v: (math.sin(u * 2 * math.pi) * B * 0.62 * v * (0.75 + 0.25 * math.cos(u * 4 * math.pi)), 0.02, math.cos(u * 2 * math.pi) * A * 0.8 * v), 32, 5)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    pl = new_obj('turtle_plastron', bm)
    solidify(pl, 0.03, 0)
    paint(pl, lambda p, n: mix(hexc('#cdb880'), hexc('#a3915f'), fbm(p.x * 20, 0, p.z * 20)))
    parts.append(pl)
    skin = lambda p, n: mix(mix(hexc('#3a3826'), hexc('#57543a'), fbm(p.x * 25, p.y * 25, p.z * 25)), hexc('#8f8460'), smoothstep(-0.4, -0.9, n.y) * 0.5)
    # neck + big head with a hooked beak
    neck = tube('turtle_neck', [(0, 0.06, 0.36), (0, 0.075, 0.47), (0, 0.08, 0.55)], 0.09, 0.08, 12)
    head = new_obj('turtle_head', uv_sphere((0, 0.085, 0.62), 0.1, 18, 12, (1.15, 0.6, 1.1)))
    beak = new_obj('turtle_beak', uv_sphere((0, 0.075, 0.715), 0.05, 14, 10, (1.0, 0.8, 0.75)))
    for o in (neck, head, beak):
        paint(o, skin)
    paint(beak, lambda p, n: hexc('#2b261b') if p.y < 0.075 else hexc('#4a4532'))
    parts += [neck, head, beak]
    for side in (-1, 1):
        parts.append(eye('turtle_eye', (side * 0.075, 0.12, 0.66), 0.02, side))
    # legs with claws, and a long saw-backed tail
    for sx, sz in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
        p0 = (sx * 0.26, 0.07, sz * 0.24)
        p1 = (sx * 0.38, 0.02, sz * 0.31)
        p2 = (sx * 0.43, -0.015, sz * 0.36)
        leg = tube('turtle_leg', [p0, p1, p2], 0.075, 0.06, 12)
        paint(leg, skin)
        foot = new_obj('turtle_foot', uv_sphere(p2, 0.065, 14, 8, (1.1, 0.55, 1.2)))
        paint(foot, skin)
        parts += [leg, foot]
        for k in (-1, 0, 1):
            c0 = Vector(p2) + Vector((k * 0.025, -0.01, sz * 0.02))
            claw = tube('turtle_claw', [c0, c0 + Vector((sx * 0.006 + k * 0.006, -0.012, sz * 0.028))], 0.008, 0.004, 6)
            paint(claw, lambda p, n: hexc('#1b1812'))
            parts.append(claw)
    tail_pts = [(0, 0.06, -0.42), (0, 0.045, -0.52), (0.015, 0.025, -0.6), (0.04, 0.01, -0.66)]
    tail = tube('turtle_tail', tail_pts, 0.06, 0.008, 10)
    paint(tail, skin)
    parts.append(tail)
    for i in range(4):
        z = -0.46 - i * 0.045
        bm = uv_sphere((0.006 * i, 0.075 - i * 0.012, z), 0.016 - i * 0.0018, 6, 4, (0.6, 1.4, 1))
        o = new_obj('turtle_saw', bm)
        paint(o, lambda p, n: hexc('#3f3b27'))
        parts.append(o)
    obj = join(parts, 'turtle_mesh')
    obj.data.materials.append(material('turtle', rough=0.6))
    obj.parent = root
    # the old procedural turtle sat with its shell base at y=0; keep that
    return root


# ---------------------------------------------------------------------------
# Old boot (heel -0.5 .. toe +0.5 along z)

def build_boot():
    """An old lace-up work boot: a low toe box, a sloped instep and an ankle shaft standing
    over the heel, slumped and creased with age, with a bow on top and pond weed over the rim."""
    root = empty('boot')
    EX = 2.4  # superellipse exponent of the cross sections (rounded box)
    TOP = 0.62
    # profile: toe end, heel end and half width of the upper at each height
    HY = [0.03, 0.08, 0.13, 0.18, 0.24, 0.30, 0.36, 0.42, 0.52, TOP]
    FRONT = [0.55, 0.545, 0.5, 0.41, 0.27, 0.13, 0.035, -0.02, -0.03, -0.015]
    BACK = [-0.4, -0.41, -0.41, -0.4, -0.385, -0.37, -0.365, -0.37, -0.38, -0.395]
    HALF = [0.17, 0.178, 0.175, 0.168, 0.16, 0.152, 0.148, 0.15, 0.153, 0.158]

    def slump(y):
        return 0.03 * smoothstep(0.4, TOP, y)  # old leather sags forward

    def point(y, a, off=0.0, wrinkle=True):
        """Outer surface at height y, angle a (0 = toe, pi/2 = +x), pushed out by off."""
        c, s = math.cos(a), math.sin(a)
        r = (abs(c) ** EX + abs(s) ** EX) ** (-1 / EX)
        f, b = catmull(HY, FRONT, y), catmull(HY, BACK, y)
        zc, ext = (f + b) / 2, (f - b) / 2
        hw = catmull(HY, HALF, y)
        k = 1.0
        if wrinkle:  # crumpled shaft
            k += (vnoise(a * 2.2, y * 9, 3.1) - 0.5) * 0.05 * smoothstep(0.3, 0.5, y)
        x, z = s * r * hw * k, zc + c * r * ext * k
        if off:
            n = Vector((s * r / hw, c * r / ext))
            n = n.normalized() if n.length else n
            x += n.x * off; z += n.y * off
        return Vector((x, y, z + slump(y)))

    def front_pt(y, x, off=0.0):
        """Point on the front of the upper at height y and sideways offset x."""
        hw = catmull(HY, HALF, y)
        return point(y, math.asin(max(-1.0, min(1.0, x / hw))), off, wrinkle=False)

    NA = 48
    rings = []
    NR = 24
    for i in range(NR):
        y = HY[0] + (i / (NR - 1)) ** 1.15 * (TOP - HY[0])
        ring = []
        for k in range(NA):
            a = k / NA * 2 * math.pi
            p = point(y, a)
            if i == NR - 1:
                p.y -= 0.02 * math.cos(a)  # collar dips at the front
            ring.append(tuple(p))
        rings.append(ring)
    upper = new_obj('boot_upper', loft(rings, cap_start=True, cap_end=False))
    solidify(upper, 0.02, -1)
    subsurf(upper, 1)

    def leather(p, n):
        nz = fbm(p.x * 7, p.y * 7, p.z * 7)
        col = mix(hexc('#4f3521'), hexc('#6a4629'), nz)
        col = mix(col, hexc('#8a6a48'), smoothstep(0.7, 0.85, fbm(p.x * 22 + 9, p.y * 22, p.z * 22)) * 0.45)  # worn, faded spots
        crease = abs(math.sin(p.y * 90 + 3 * fbm(p.x * 6, p.y * 6, p.z * 6)))  # creases across the ankle
        col = mix(col, hexc('#2e1f13'), smoothstep(0.06, 0.0, crease) * smoothstep(0.2, 0.28, p.y) * smoothstep(0.45, 0.32, p.y) * 0.6)
        col = mix(col, hexc('#4b4a2c'), smoothstep(0.2, 0.04, p.y) * 0.6)  # pond mud
        # the inside of the shaft: normals pointing in towards its middle
        cz = -0.2 + slump(p.y)
        if p.y > 0.4 and p.x * n.x + (p.z - cz) * n.z < 0:
            col = hexc('#22170e')
        if abs(p.z - 0.3) < 0.007 and p.y < 0.17:
            col = tuple(x * 0.5 for x in col)  # stitched toe cap seam
        if abs(p.y - 0.2) < 0.006 and p.z < -0.2:
            col = tuple(x * 0.5 for x in col)  # heel counter seam
        return col
    paint(upper, leather)
    # one sole under the whole outline, a raised heel block at the back
    rings = []
    for top in (1, 0):
        ring = []
        for k in range(NA):
            a = k / NA * 2 * math.pi
            p = point(HY[0], a, 0.016, wrinkle=False)
            yy = 0.035 if top else (-0.05 if p.z < -0.14 else -0.012)
            ring.append((p.x, yy, p.z))
        rings.append(ring)
    sole = new_obj('boot_sole', loft(rings))
    paint(sole, lambda p, n: mix(hexc('#161412'), hexc('#2b2620'), fbm(p.x * 30, p.y * 30, p.z * 30)) if abs(p.y) > 0.004 else hexc('#3a332a'))
    parts = [upper, sole]
    # eyelets up the instep and shaft front, one criss-crossed lace through them
    holes = []
    for i in range(6):
        y = 0.25 + i * 0.065
        for side in (-1, 1):
            h = front_pt(y, side * 0.05, 0.004)
            holes.append(h)
            e = new_obj('boot_eyelet', uv_sphere(tuple(h), 0.011, 10, 6, (1, 1, 0.5)))
            paint(e, lambda p, n: hexc('#a08f62'))
            parts.append(e)
    lace_col = lambda p, n: hexc('#b39a6a')
    for start in (-1, 1):
        pts = []
        for i in range(6):
            side = start if i % 2 == 0 else -start
            h = holes[i * 2 + (0 if side < 0 else 1)]
            pts.append(front_pt(h.y, h.x, 0.012))
            if i < 5:  # cross over the tongue, hugging it
                nxt = holes[(i + 1) * 2 + (1 if side < 0 else 0)]
                mid = (h + nxt) / 2
                pts.append(front_pt(mid.y, mid.x, 0.014))
        lace = tube('boot_lace', pts, 0.0065, 0.0065, 6)
        paint(lace, lace_col)
        parts.append(lace)
    # a bow on top: two loops and two ends draped down the front
    knot = front_pt(holes[-1].y + 0.012, 0.0, 0.016)
    parts.append(new_obj('boot_knot', uv_sphere(tuple(knot), 0.012, 8, 6)))
    paint(parts[-1], lace_col)
    for s in (-1, 1):
        loop = []
        for k in range(13):
            t = k / 12 * 2 * math.pi
            x = s * 0.026 * (1 - math.cos(t))
            y = knot.y + 0.018 * math.sin(t) + 0.006 * (1 - math.cos(t))
            loop.append(front_pt(y, x, 0.018 + 0.006 * (1 - math.cos(t))))
        lp = tube('boot_bow', loop, 0.006, 0.006, 6)
        paint(lp, lace_col)
        parts.append(lp)
        end = [knot]
        for k in range(1, 6):
            y = knot.y - 0.024 * k
            end.append(front_pt(y, s * (0.012 * k - 0.0012 * k * k), 0.016))
        en = tube('boot_lace_end', end, 0.006, 0.005, 6)
        paint(en, lace_col)
        parts.append(en)
    # a strand of pond weed hooked over the rim, hanging down the outside of the shaft
    rim = point(TOP, 1.9, 0.0, wrinkle=False)
    weed_pts = [point(TOP - 0.05, 1.95, -0.03, wrinkle=False), Vector((rim.x, TOP + 0.012, rim.z))]
    for i in range(1, 11):
        y = TOP - 0.03 * i
        weed_pts.append(point(y, 1.9 + 0.07 * math.sin(i * 0.55) + 0.012 * i, 0.012, wrinkle=False))
    weed = tube('boot_weed', weed_pts, 0.011, 0.004, 8)
    paint(weed, lambda p, n: mix(hexc('#2f5a1a'), hexc('#5d8a2e'), fbm(p.x * 40, p.y * 40, p.z * 40)))
    parts.append(weed)
    weed2 = [point(TOP - 0.04, 2.15, -0.03, wrinkle=False)]
    w0 = point(TOP, 2.15, 0.0, wrinkle=False)
    weed2.append(Vector((w0.x, TOP + 0.01, w0.z)))
    for i in range(1, 6):
        weed2.append(point(TOP - 0.028 * i, 2.15 + 0.05 * math.sin(i * 0.7), 0.011, wrinkle=False))
    w2 = tube('boot_weed', weed2, 0.008, 0.003, 8)
    paint(w2, lambda p, n: hexc('#3f6a22'))
    parts.append(w2)
    obj = join(parts, 'boot_mesh')
    obj.data.materials.append(material('boot', rough=0.75))
    obj.parent = root
    return root


def main():
    reset('props_fish')
    roots = [build_fish(s) for s in FISH] + [build_turtle(), build_boot()]
    for r in roots:
        for c in r.children:
            print(r.name, tri_count(c), 'tris')
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('boot', 'seat'), ('turtle', 'bark')]))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=360, cam_dir=(1, 0.45, 0.3), fit=0.95)
        print('preview', PREVIEW)


main()
