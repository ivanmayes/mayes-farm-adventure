"""Props for the playable-animal games, modelled in Blender: the rodeo barrel, the round hay
bale, the wild bee hive on its branch and the field mouse.

Contract with src/games/Games.tsx propMesh (glTF axes, metres; each root stands on its
bottom centre unless noted):
  barrel   55 gallon drum, radius 0.42, 0.9 tall
  bale     round bale lying on its side, radius 0.75, 1.2 long along x, bottom at y = 0
  hive     wild comb hanging under a branch; the root is the old comb centre (comb from
           y +0.3 down to about -0.6, branch above)
  mouse    field mouse facing +z, about 0.2 long, feet at y = 0

usage: python scripts/blender/props/farmprops.py public/models/props/farmprops.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, hash3, material, new_obj, empty, paint, subsurf,  # noqa: E402
                 loft, uv_sphere, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None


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


def lathe(name, profile, segs=32, axis='y'):
    """Surface of revolution: profile = [(radius, height)], around y (or x)."""
    rings = []
    for r, h in profile:
        ring = []
        for k in range(segs):
            a = k / segs * 2 * math.pi
            if axis == 'y':
                ring.append((math.cos(a) * r, h, math.sin(a) * r))
            else:
                ring.append((h, math.cos(a) * r, math.sin(a) * r))
        rings.append(ring)
    return new_obj(name, loft(rings))


# ---------------------------------------------------------------------------

_imgs = {}


def np_image(name, rgb, repeat=True):
    """Pack a (H, W, 3) linear float array as a Blender image."""
    import numpy as np
    H, W = rgb.shape[:2]
    img = bpy.data.images.new(name, W, H, alpha=False)
    img.pixels = np.dstack([rgb, np.ones((H, W))]).astype('float32').ravel().tolist()
    img.pack()
    _imgs[name] = img
    return img


def tex_material(name, img, rough=0.8, metal=0.0):
    """Image times vertex colour ('Col'): glTF multiplies COLOR_0 into the base colour."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img
    col = nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    nt.links.new(tex.outputs['Color'], mul.inputs[6])
    nt.links.new(col.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    return m


def set_uvs(obj, fn):
    """UV per corner from fn(glTF position, glTF face normal) -> (u, v); faces that cross the
    u or v wrap (jump > 0.5) are unwrapped so repeating textures stay seamless."""
    me = obj.data
    uv = me.uv_layers.new(name='UV') if not me.uv_layers else me.uv_layers[0]
    for poly in me.polygons:
        n = poly.normal
        ng = Vector((n.x, n.z, -n.y))
        vals = []
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            vals.append(list(fn(Vector((co.x, co.z, -co.y)), ng)))
        for k in (0, 1):
            hi = max(v[k] for v in vals)
            for v in vals:
                if hi - v[k] > 0.5:
                    v[k] += 1.0
        for li, v in zip(poly.loop_indices, vals):
            uv.data[li].uv = v


def barrel():
    root = empty('barrel')
    R, H = 0.42, 0.9
    prof = []
    for i in range(41):
        t = i / 40
        h = 0.02 + t * (H - 0.04)
        r = R - 0.004
        for hc in (H / 3, 2 * H / 3):  # two rolling hoops pressed out of the shell
            r += 0.012 * math.exp(-((h - hc) / 0.012) ** 2)
        for hc in (0.06, H - 0.06):  # small ribs near the ends
            r += 0.005 * math.exp(-((h - hc) / 0.006) ** 2)
        prof.append((r, h))
    # rolled chime rims standing proud of a recessed lid and base
    end = lambda s, b: [(0.0, b + s * 0.012), (R - 0.03, b + s * 0.01), (R - 0.016, b - s * 0.004), (R - 0.006, b - s * 0.016), (R + 0.006, b - s * 0.012), (R + 0.008, b)]
    prof = end(-1, 0.016)[::-1][::-1] + prof + end(1, H - 0.016)[::-1]
    prof = sorted(prof[:6], key=lambda q: q[0]) + prof[6:]
    shell = lathe('barrel_shell', prof, 44)
    # a couple of dents from years of being run into
    dents = [((math.cos(a), h, math.sin(a)), d) for a, h, d in ((0.8, 0.55, 0.022), (3.6, 0.2, 0.015), (5.1, 0.74, 0.012))]
    for v in shell.data.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        rr = math.hypot(g.x, g.z)
        if rr > R - 0.02 and 0.04 < g.y < H - 0.04:
            for (dx, dh, dz), d in dents:
                ang = math.acos(max(-1, min(1, (g.x * dx + g.z * dz) / rr)))
                k = d * math.exp(-(ang / 0.25) ** 2 - ((g.y - dh) / 0.09) ** 2)
                g.x -= g.x / rr * k
                g.z -= g.z / rr * k
        v.co = P(*g)

    def paint_fn(p, n):
        nz = fbm(p.x * 6, p.y * 6, p.z * 6)
        col = mix(hexc('#a8382a'), hexc('#c4513a'), nz)
        if abs(p.y - H / 2) < 0.07 and abs(n.y) < 0.9:  # white rodeo band
            col = hexc('#ece6d6')
        # chipped paint showing grey steel on the hoops and rims, scrapes, rust and dirt
        s = fbm(p.x * 22 + 3, p.y * 22, p.z * 22)
        hoop = max(math.exp(-((p.y - H / 3) / 0.014) ** 2), math.exp(-((p.y - 2 * H / 3) / 0.014) ** 2), smoothstep(0.03, 0.0, p.y), smoothstep(H - 0.03, H, p.y) * (1 if math.hypot(p.x, p.z) > R - 0.025 else 0))
        col = mix(col, hexc('#7e7a74'), max(smoothstep(0.8, 0.86, s) * 0.5, hoop * smoothstep(0.55, 0.65, fbm(p.x * 30, p.y * 30, p.z * 30))))
        rust = smoothstep(0.6, 0.78, fbm(p.x * 9, p.y * 9 + 5, p.z * 9))
        col = mix(col, hexc('#6b3a1e'), rust * (smoothstep(0.25, 0.0, p.y) + 0.5 * hoop) * 0.85)
        col = mix(col, hexc('#6f6250'), smoothstep(0.18, 0.0, p.y) * 0.5)  # splashed mud
        # drips of rust running down from the top rim
        drip = smoothstep(0.75, 0.95, vnoise(math.atan2(p.z, p.x) * 18, 0.5, 0)) * smoothstep(H - 0.35, H - 0.02, p.y)
        col = mix(col, hexc('#7a3b1d'), drip * 0.6)
        if n.y > 0.9 and math.hypot(p.x, p.z) < R - 0.02:  # the lid: faded, dusty
            col = mix(hexc('#9e3527'), hexc('#8a5a46'), fbm(p.x * 10, 0, p.z * 10))
        return col
    paint(shell, paint_fn)
    parts = [shell]
    for (x, z, r) in ((0.24, 0.0, 0.035), (-0.27, 0.05, 0.022)):  # bung caps
        cap = new_obj('bung', cylinder((x, H - 0.006, z), (x, H + 0.006, z), r, r * 0.92, 16))
        paint(cap, lambda p, n: hexc('#b9b4aa'))
        parts.append(cap)
    o = join(parts, 'barrel_mesh')
    o.data.materials.append(material('barrel', rough=0.5, metal=0.3))
    o.parent = root
    return root


def bale_images():
    import numpy as np
    rng = np.random.default_rng(11)
    # side: u along the bale (x), v round it; straw runs round, so streaks are per column
    W, H = 512, 1024
    u = np.linspace(0, 1, W, endpoint=False)[None, :]
    v = np.linspace(0, 1, H, endpoint=False)[:, None]
    cols = rng.random(W)
    cols = (cols + np.roll(cols, 1) + np.roll(cols, -1)) / 3
    fine = rng.random(W)
    streak = 0.55 * cols[None, :] + 0.25 * fine[None, :] + 0.2 * (0.5 + 0.5 * np.sin(2 * np.pi * (v * 7 + u * 3 + 0.3 * np.sin(2 * np.pi * v * 3))))
    streak = streak + 0.25 * (rng.random((H, W)) - 0.5) * (rng.random((H, 1)) > 0.5)
    dark, light = np.array([0.64, 0.53, 0.3]), np.array([0.9, 0.81, 0.53])
    rgb = dark + (light - dark) * np.clip(streak, 0, 1)[..., None]
    # sun-bleached patches
    bleach = 0.5 + 0.5 * np.sin(2 * np.pi * (v * 2 + 0.2)) * np.sin(2 * np.pi * (u * 1 + v))
    rgb = rgb * (1 - 0.18 * bleach[..., None]) + np.array([0.78, 0.76, 0.6]) * 0.18 * bleach[..., None]
    # net wrap: diamond mesh, 26 strands round, 9 along; a little ragged
    a = (u * 9 + v * 26) % 1
    b = (u * 9 - v * 26) % 1
    line = np.maximum(np.clip(1 - np.abs(a - 0.5) / 0.035, 0, 1), np.clip(1 - np.abs(b - 0.5) / 0.035, 0, 1))
    worn = (0.5 + 0.5 * np.sin(2 * np.pi * (u * 2 + v * 5)) * np.sin(2 * np.pi * v * 3)) > 0.22
    netcol = np.array([0.9, 0.9, 0.82])
    edge = np.clip((np.abs(u - 0.5) - 0.44) / 0.03, 0, 1)  # net stops short of the ends
    k = (line * worn * (1 - edge))[..., None] * 0.85
    rgb = rgb * (1 - k) + netcol * k
    side = np_image('bale_side', (rgb ** 2.2))
    # end: rolled spiral, centre at the middle of the image
    N = 512
    x = np.linspace(-1, 1, N)[None, :]
    y = np.linspace(-1, 1, N)[:, None]
    rr = np.sqrt(x * x + y * y)
    ang = np.arctan2(y, x)
    sp = np.sin(rr * 90 + ang + 1.5 * np.sin(ang * 3 + rr * 9) + 0.8 * np.sin(ang * 7 - rr * 5))
    tuft = rng.random((N, N))
    # cut straw ends: short radial flecks
    fleck = rng.random((N, 1)) * rng.random((1, N))
    g = 0.55 + 0.14 * sp + 0.35 * (tuft - 0.5) + 0.2 * (fleck - 0.25)
    lo, hi = np.array([0.6, 0.48, 0.25]), np.array([0.92, 0.82, 0.55])
    rgb = lo + (hi - lo) * np.clip(g, 0, 1)[..., None]
    rgb = rgb * (1 - 0.2 * np.clip(1 - rr / 0.15, 0, 1))[..., None]  # dense dark core
    ends = np_image('bale_end', rgb ** 2.2)
    return side, ends


def bale():
    root = empty('bale')
    R, L = 0.75, 1.2
    prof = [(0.0, -L / 2 - 0.01)]
    for i in range(6):
        t = i / 5
        prof.append((R * 0.2 + R * 0.72 * t, -L / 2 - 0.012 * (1 - t)))
    for i in range(17):
        t = i / 16
        x = -L / 2 + 0.035 + t * (L - 0.07)
        prof.append((R + 0.025 * math.sin(math.pi * t), x))
    for i in range(6):
        t = 1 - i / 5
        prof.append((R * 0.2 + R * 0.72 * t, L / 2 + 0.012 * (1 - t)))
    prof.append((0.0, L / 2 + 0.01))
    o = lathe('bale_body', prof, 40, axis='x')
    me = o.data
    for v in me.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        rr = math.hypot(g.y, g.z)
        if rr > 0.05:
            k = 1 + 0.035 * (fbm(g.x * 7, g.y * 7, g.z * 7) - 0.5)
            g.y *= k
            g.z *= k
        g.y += R * 0.985  # settles a little into the grass under its own weight
        if g.y < 0.06:
            g.y = 0.06 - (0.06 - g.y) * 0.4  # flattened foot
        v.co = P(*g)
    side_img, end_img = bale_images()
    o.data.materials.append(tex_material('bale_side', side_img, rough=0.95))
    o.data.materials.append(tex_material('bale_end', end_img, rough=0.95))
    for poly in me.polygons:
        poly.material_index = 1 if abs(poly.normal.x) > 0.6 else 0

    def uvf(p, n):
        if abs(n.x) > 0.6:
            return (0.5 + (p.z / R) * 0.5 * (1 if n.x > 0 else -1), 0.5 + (p.y - R) / R * 0.5)
        return (p.x / L + 0.5, (math.atan2(p.z, p.y - R) / (2 * math.pi)) % 1)
    set_uvs(o, uvf)
    # vertex colour: soft shading only (weathered, greener underside)
    paint(o, lambda p, n: mix((1, 1, 1), hexc('#a7a67a'), smoothstep(0.3, 0.0, p.y) * 0.7))
    o.name = 'bale_mesh'
    o.parent = root
    return root


def comb_image():
    import numpy as np
    # 10 hex cells across, 6 rows of pairs down (period sqrt 3): tiles seamlessly
    W, H = 512, 532
    x = np.linspace(0, 10, W, endpoint=False)[None, :]
    y = np.linspace(0, 6 * math.sqrt(3), H, endpoint=False)[:, None]
    q = math.sqrt(3)
    ax = np.mod(x, 1) - 0.5
    ay = np.mod(y, q) - q / 2
    bx = np.mod(x - 0.5, 1) - 0.5
    by = np.mod(y - q / 2, q) - q / 2
    use_a = ax * ax + ay * ay < bx * bx + by * by
    gx = np.where(use_a, ax, bx)
    gy = np.where(use_a, ay, by)
    cid = np.where(use_a, np.floor(x) * 31 + np.floor(y / q) * 17, np.floor(x - 0.5) * 31 + np.floor(y / q - 0.5) * 17 + 7)
    d = np.maximum(np.abs(gx), np.abs(gx) * 0.5 + np.abs(gy) * q / 2)  # hex distance, 0.5 at the wall
    rnd = (np.sin(cid * 12.9898) * 43758.5453) % 1
    capped = rnd < 0.45
    honey = np.array([0.86, 0.55, 0.12])
    open_dark = np.array([0.55, 0.3, 0.06])
    cap = np.array([0.95, 0.82, 0.5])
    wall = np.array([0.98, 0.86, 0.48])
    inner = np.where(capped[..., None], cap * (0.92 + 0.08 * rnd[..., None]), open_dark + (honey - open_dark) * np.clip(1 - d / 0.45, 0, 1)[..., None])
    w = np.clip((d - 0.4) / 0.06, 0, 1)[..., None]
    rgb = inner * (1 - w) + wall * w
    return np_image('comb', rgb ** 2.2)


def hive():
    root = empty('hive')
    parts = []
    # gnarled branch across the top, with a couple of twigs and leaves
    br = [(-0.65 + i * 0.13, 0.42 + 0.04 * math.sin(i * 1.3) + 0.012 * i, 0.03 * math.sin(i * 0.7)) for i in range(11)]
    b = tube('branch', br, 0.05, 0.03, 10)
    paint(b, lambda p, n: mix(hexc('#4b3a2b'), hexc('#6d5a46'), fbm(p.x * 20, p.y * 20, p.z * 20)))
    parts.append(b)
    for (i, dz, up) in ((3, 0.18, 0.12), (7, -0.15, 0.1)):
        base = Vector(br[i])
        tw = tube('twig', [base, base + Vector((0.08, up, dz)), base + Vector((0.16, up * 1.4, dz * 1.6))], 0.018, 0.006, 6)
        paint(tw, lambda p, n: hexc('#57442f'))
        parts.append(tw)
        for k in range(3):
            c = base + Vector((0.06 + 0.05 * k, up * (0.9 + 0.3 * k), dz * (1 + 0.4 * k)))
            leaf = new_obj('leaf', uv_sphere(tuple(c), 1, 8, 4, (0.05, 0.006, 0.025)))
            paint(leaf, lambda p, n: hexc('#4f7a2a'))
            parts.append(leaf)
    wood = join(parts, 'hive_branch')
    wood.data.materials.append(material('hive_branch', rough=0.8))
    wood.parent = root

    # one packed mass of comb: a lumpy teardrop hung from the branch, with the edges of the
    # parallel combs showing as soft ridges, a dark entrance low on the front
    TOP, BOT = 0.47, -0.42

    def surf(t, a):
        """t 0 at the branch .. 1 at the bottom tip, a round the mass -> glTF point."""
        r = 0.05 + 0.23 * math.sin(math.pi * min(1.0, t ** 0.8 * 1.02)) ** 0.9
        x, z = math.cos(a) * r * 0.9, math.sin(a) * r
        y = TOP - t * (TOP - BOT)
        ridge = 1 - 0.07 * (0.5 + 0.5 * math.cos(2 * math.pi * x / 0.075)) ** 6 * smoothstep(0.03, 0.12, t)
        lump = 1 + 0.2 * (fbm(x * 5 + 2, y * 5, z * 5) - 0.5) + 0.04 * (vnoise(x * 18, y * 18, z * 18) - 0.5)
        k = ridge * lump
        # the combs hang to different lengths, so the bottom is a row of rounded tongues
        tongue = 0.5 + 0.5 * math.cos(2 * math.pi * x / 0.075 + 1.0) * (0.7 + 0.3 * math.sin(x * 40))
        y -= 0.08 * tongue * smoothstep(0.6, 1.0, t)
        return Vector((x * k, y, z * k))
    NA, NT = 40, 26
    bm = bmesh.new()
    rows = [[bm.verts.new(P(*surf(j / NT, i / NA * 2 * math.pi))) for i in range(NA)] for j in range(1, NT)]
    top = bm.verts.new(P(0, TOP, 0))
    bot = bm.verts.new(P(0, BOT - 0.01, 0))
    for i in range(NA):
        i2 = (i + 1) % NA
        bm.faces.new((top, rows[0][i2], rows[0][i]))
        for j in range(NT - 2):
            bm.faces.new((rows[j][i], rows[j][i2], rows[j + 1][i2], rows[j + 1][i]))
        bm.faces.new((rows[-1][i], rows[-1][i2], bot))
    mass = new_obj('hive_comb', bm)
    mass.data.materials.append(tex_material('hive_comb', comb_image(), rough=0.35))
    CELL = 0.018  # cell width in metres

    def uvf(p, n):
        h = p.z if abs(n.x) > abs(n.z) else p.x
        return (h / (CELL * 10), p.y / (CELL * 6 * math.sqrt(3)))
    set_uvs(mass, uvf)
    ent = Vector((0.0, -0.16, 0.24))

    def tint(p, n):
        c = (1.0, 1.0, 1.0)
        c = mix(c, hexc('#6b4a22'), smoothstep(0.2, 0.42, p.y) * 0.75)  # old dark comb up top
        c = mix(c, hexc('#3a2a12'), smoothstep(0.075, 0.03, (p - ent).length))  # entrance
        c = mix(c, hexc('#ffe7a0'), smoothstep(0.55, 0.75, fbm(p.x * 6 + 4, p.y * 6, p.z * 6)) * 0.4)  # honey sheen
        return c
    paint(mass, tint)
    mass.parent = root

    # bees: big enough to read from the bear's camera, crawling on the comb and round the door
    bees = []
    spots = [(0.45, 1.45), (0.5, 1.7), (0.55, 1.6), (0.62, 1.4), (0.3, 0.6), (0.7, 2.6), (0.4, 3.4),
             (0.58, 4.4), (0.25, 5.2), (0.8, 1.2), (0.66, 5.8), (0.35, 2.2), (0.5, 0.2), (0.75, 3.9)]
    for k, (t, a) in enumerate(spots):
        p = surf(t, a)
        nrm = Vector((p.x, 0.0, p.z)).normalized()
        c = p + nrm * 0.022
        tang = Vector((-nrm.z, 0, nrm.x)) * math.cos(k) + Vector((0, 1, 0)) * math.sin(k)
        ab = new_obj('bee', uv_sphere(tuple(c - tang * 0.012), 1, 8, 5, (0.017, 0.017, 0.017)))
        # stretch the abdomen along its heading
        for v in ab.data.vertices:
            g = Vector((v.co.x, v.co.z, -v.co.y)) - (c - tang * 0.012)
            g = g + tang * g.dot(tang) * 0.6
            v.co = P(*(g + c - tang * 0.012))
        paint(ab, lambda p, n, c=c, tang=tang: hexc('#f0b81e') if math.sin((p - c).dot(tang) * 260) > -0.2 else hexc('#1a140c'))
        th = new_obj('bee', uv_sphere(tuple(c + tang * 0.012), 0.011, 6, 4))
        paint(th, lambda p, n: hexc('#3a2a14'))
        hd = new_obj('bee', uv_sphere(tuple(c + tang * 0.026), 0.008, 6, 4))
        paint(hd, lambda p, n: hexc('#120e08'))
        bees += [ab, th, hd]
        side = tang.cross(nrm).normalized()
        for s in (-1, 1):
            wc = c + tang * 0.004 + side * s * 0.014 + nrm * 0.01
            wg = new_obj('wing', uv_sphere(tuple(wc), 1, 6, 3, (1, 1, 1)))
            for v in wg.data.vertices:
                g = Vector((v.co.x, v.co.z, -v.co.y)) - wc
                g = side * g.dot(side) * 0.011 + tang * g.dot(tang) * 0.02 + nrm * g.dot(nrm) * 0.002
                v.co = P(*(g + wc))
            paint(wg, lambda p, n: hexc('#e8f0f4'))
            bees.append(wg)
    bo = join(bees, 'hive_bees')
    bo.data.materials.append(material('hive_bees', rough=0.4))
    bo.parent = root
    return root


def mouse():
    root = empty('mouse')
    parts = []
    fur = lambda p, n: mix(mix(hexc('#7d6a57'), hexc('#9c8670'), fbm(p.x * 120, p.y * 120, p.z * 120)), hexc('#e6dccb'), smoothstep(-0.2, -0.75, n.y))
    body = new_obj('body', uv_sphere((0, 0.05, -0.01), 1, 20, 14, (0.05, 0.044, 0.08)))
    head = new_obj('head', uv_sphere((0, 0.062, 0.075), 1, 18, 12, (0.036, 0.034, 0.045)))
    snout = new_obj('snout', uv_sphere((0, 0.054, 0.112), 1, 12, 8, (0.017, 0.016, 0.022)))
    parts += [body, head, snout]
    # haunches over the back legs
    for s in (-1, 1):
        parts.append(new_obj('haunch', uv_sphere((s * 0.03, 0.038, -0.045), 1, 12, 8, (0.024, 0.03, 0.036))))
    for o in parts:
        paint(o, fur)
    nose = new_obj('nose', uv_sphere((0, 0.056, 0.132), 0.006, 10, 6))
    paint(nose, lambda p, n: hexc('#d77c86'))
    parts.append(nose)
    pink = lambda p, n: hexc('#d6a9a2')
    for s in (-1, 1):
        ear = new_obj('ear', uv_sphere((s * 0.026, 0.096, 0.062), 1, 14, 8, (0.022, 0.024, 0.006)))
        paint(ear, lambda p, n: hexc('#d99a98') if n.z > 0.3 else hexc('#8a7663'))
        eye = new_obj('eye', uv_sphere((s * 0.022, 0.072, 0.1), 0.007, 10, 6))
        paint(eye, lambda p, n: hexc('#0a0808') if n.y < 0.6 else hexc('#ffffff'))
        parts += [ear, eye]
        for k in (-1, 0, 1):
            w = tube('whisker', [(s * 0.012, 0.054, 0.122), (s * 0.04, 0.056 + k * 0.006, 0.124 + k * 0.004), (s * 0.065, 0.052 + k * 0.012, 0.118)], 0.0008, 0.0004, 4)
            paint(w, lambda p, n: hexc('#e9e4da'))
            parts.append(w)
        # front legs: short pink forearms down from under the chest, toes forward
        leg = tube('leg', [(s * 0.02, 0.03, 0.045), (s * 0.023, 0.014, 0.05), (s * 0.024, 0.004, 0.056)], 0.0065, 0.004, 6)
        paint(leg, pink)
        foot = new_obj('foot', uv_sphere((s * 0.024, 0.003, 0.062), 1, 8, 6, (0.007, 0.003, 0.011)))
        paint(foot, pink)
        # back feet: long, flat, coming out from under the haunch
        hleg = tube('leg', [(s * 0.034, 0.02, -0.04), (s * 0.034, 0.006, -0.03)], 0.007, 0.005, 6)
        paint(hleg, pink)
        hfoot = new_obj('foot', uv_sphere((s * 0.034, 0.003, -0.018), 1, 8, 6, (0.008, 0.003, 0.02)))
        paint(hfoot, pink)
        parts += [leg, foot, hleg, hfoot]
    # tail: leaves the rump, droops to the ground and curls off to one side, one smooth curve
    pts = []
    for i in range(12):
        t = i / 11
        pts.append((0.035 * math.sin(t * 2.4) * t, 0.006 + 0.03 * (1 - t) ** 2.2, -0.085 - t * 0.2))
    tail = tube('tail', pts, 0.0065, 0.0018, 6)
    paint(tail, lambda p, n: hexc('#c99a93'))
    parts.append(tail)
    o = join(parts, 'mouse_mesh')
    o.data.materials.append(material('mouse', rough=0.8))
    o.parent = root
    return root


def main():
    reset('props_farm')
    roots = [barrel(), bale(), hive(), mouse()]
    for r in roots:
        for c in r.children:
            print(c.name, tri_count(c))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('barrel', 'paint'), ('hive_branch', 'bark')]))
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=400, cam_dir=(1, 0.55, 0.9), fit=0.75)


main()
