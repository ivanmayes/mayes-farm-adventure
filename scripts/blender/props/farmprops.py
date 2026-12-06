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

def barrel():
    root = empty('barrel')
    R, H = 0.42, 0.9
    prof = []
    for i in range(41):
        t = i / 40
        h = 0.012 + t * (H - 0.024)
        r = R - 0.004
        for hc in (H / 3, 2 * H / 3):  # two rolling hoops pressed out of the shell
            r += 0.012 * math.exp(-((h - hc) / 0.012) ** 2)
        for hc in (0.05, H - 0.05):  # small ribs near the ends
            r += 0.005 * math.exp(-((h - hc) / 0.006) ** 2)
        prof.append((r, h))
    prof = [(0.0, 0.0), (R - 0.01, 0.0), (R + 0.006, 0.012)] + prof + [(R + 0.006, H - 0.012 + 0.012), (R - 0.01, H), (0.0, H - 0.006)]
    shell = lathe('barrel_shell', prof, 40)

    def paint_fn(p, n):
        nz = fbm(p.x * 6, p.y * 6, p.z * 6)
        col = mix(hexc('#a8382a'), hexc('#c4513a'), nz)
        # white rodeo stripe band round the middle
        if abs(p.y - H / 2) < 0.07 and n.y < 0.9:
            col = hexc('#ece6d6')
        # scrapes and rust
        s = fbm(p.x * 22 + 3, p.y * 22, p.z * 22)
        col = mix(col, hexc('#8d8a86'), smoothstep(0.78, 0.86, s) * 0.5)
        col = mix(col, hexc('#6b3a1e'), smoothstep(0.65, 0.8, fbm(p.x * 9, p.y * 9 + 5, p.z * 9)) * smoothstep(0.15, 0.0, p.y) * 0.8)
        if n.y > 0.9:  # the lid
            col = mix(hexc('#9e3527'), hexc('#7b2a20'), fbm(p.x * 10, 0, p.z * 10))
        return col
    paint(shell, paint_fn)
    parts = [shell]
    for (x, z, r) in ((0.24, 0.0, 0.035), (-0.27, 0.05, 0.022)):  # bung caps
        cap = new_obj('bung', cylinder((x, H - 0.004, z), (x, H + 0.012, z), r, r * 0.92, 16))
        paint(cap, lambda p, n: hexc('#b9b4aa'))
        parts.append(cap)
    o = join(parts, 'barrel_mesh')
    o.data.materials.append(material('barrel', rough=0.45, metal=0.35))
    o.parent = root
    return root


def bale():
    root = empty('bale')
    R, L = 0.75, 1.2
    # a lathe around x with a soft bulge and ragged, fuzzy edges
    prof = [(0.0, -L / 2 - 0.01)]
    for i in range(7):
        t = i / 6
        prof.append((R * 0.15 + R * 0.8 * t, -L / 2 - 0.015 * (1 - t)))
    for i in range(25):
        t = i / 24
        x = -L / 2 + 0.04 + t * (L - 0.08)
        prof.append((R + 0.02 * math.sin(math.pi * t), x))
    for i in range(7):
        t = 1 - i / 6
        prof.append((R * 0.15 + R * 0.8 * t, L / 2 + 0.015 * (1 - t)))
    prof.append((0.0, L / 2 + 0.01))
    o = lathe('bale_body', prof, 48, axis='x')
    # lift so it rests on the ground, and rough up the surface
    me = o.data
    for v in me.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        rr = math.hypot(g.y, g.z)
        if rr > 0.05:
            k = 1 + 0.04 * (fbm(g.x * 9, g.y * 9, g.z * 9) - 0.5) + 0.012 * (vnoise(g.x * 40, g.y * 40, g.z * 40) - 0.5)
            g.y *= k
            g.z *= k
        g.y += R
        v.co = P(*g)
    subsurf(o, 1)

    def hay(p, n):
        ax = abs(n.x) > 0.7
        if ax:  # spiral rolled end
            rr = math.hypot(p.y - R, p.z)
            ang = math.atan2(p.z, p.y - R)
            sp = math.sin(rr * 55 + ang * 1.0 + 2 * vnoise(p.y * 20, p.z * 20, 1))
            col = mix(hexc('#a07f34'), hexc('#d6b464'), (0.5 + 0.5 * sp) * (0.6 + 0.4 * vnoise(p.y * 90, p.z * 90, 3)))
            col = mix(col, hexc('#8a6a2c'), smoothstep(0.12, 0.0, rr) * 0.7)
        else:  # straw running round the bale, a faded net wrap over it
            ang = math.atan2(p.z, p.y - R)
            streak = vnoise(p.x * 60, ang * 4, 0.5) * 0.6 + vnoise(p.x * 180, ang * 9, 2.5) * 0.4
            col = mix(hexc('#9a7c33'), hexc('#cfb062'), streak)
            col = mix(col, hexc('#8f8a52'), smoothstep(0.6, 0.8, fbm(p.x * 4, p.y * 4, p.z * 4)) * 0.4)  # sun-bleached / greenish patches
        col = mix(col, hexc('#7c7a45'), smoothstep(0.25, 0.0, p.y) * 0.5)  # weathered bottom
        return col
    paint(o, hay)
    o.name = 'bale_mesh'
    o.data.materials.append(material('bale', rough=0.95))
    o.parent = root
    return root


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
    # four parallel wild combs hanging from the branch (honey bees build sheets, not balls)
    for k, x in enumerate((-0.16, -0.05, 0.06, 0.17)):
        h = 0.78 - abs(x) * 1.2
        w = 0.24 - abs(x) * 0.25

        def comb_pt(u, v, x=x, h=h, w=w):
            # u across (z), v down; rounded tongue shape, thick in the middle
            z = (u - 0.5) * 2 * w * math.sqrt(max(0.0, 1 - v ** 2.2))
            y = 0.4 - v * h
            return (x, y, z)
        bm = bmesh.new()
        NU, NV = 14, 16
        grid = [[bm.verts.new(P(*comb_pt(i / NU, j / NV))) for j in range(NV + 1)] for i in range(NU + 1)]
        for i in range(NU):
            for j in range(NV):
                bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
        o = new_obj('comb', bm)
        m = o.modifiers.new('sol', 'SOLIDIFY'); m.thickness = 0.045; m.offset = 0
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier='sol')
        subsurf(o, 1)

        def comb_col(p, n):
            # hex cells on the faces, capped honey lower down, darker old comb at the top
            q = math.sqrt(3)
            cy = p.y * 70
            cz = p.z * 70
            r = cz - math.floor(cz / q + 0.5) * q
            s = cy - math.floor(cy + 0.5 * ((math.floor(cz / q + 0.5)) % 2) + 0.5) + 0.5 * ((math.floor(cz / q + 0.5)) % 2)
            cell = math.hypot(r * 0.9, s)
            base = mix(hexc('#a8781f'), hexc('#e7b53c'), smoothstep(0.4, -0.2, p.y))
            base = mix(base, hexc('#5a3d16'), smoothstep(0.2, 0.42, p.y) * 0.8)
            if abs(n.x) > 0.6:
                base = mix(base, tuple(c * 0.55 for c in base), smoothstep(0.32, 0.45, cell))
            return base
        paint(o, comb_col)
        parts.append(o)
    # a few bees crawling on it
    for k in range(9):
        a = hash3(k, 1, 2)
        y = 0.3 - hash3(k, 3, 4) * 0.4
        z = (hash3(k, 5, 6) - 0.5) * 0.25
        x = 0.21 if k % 2 else -0.2
        bee = new_obj('bee', uv_sphere((x, y, z), 1, 10, 6, (0.012, 0.011, 0.02)))
        paint(bee, lambda p, n, z=z: hexc('#e0b02a') if math.sin((p.z - z) * 400) > 0 else hexc('#1a140c'))
        wing = new_obj('wing', uv_sphere((x + (0.012 if x > 0 else -0.012), y + 0.01, z - 0.004), 1, 6, 4, (0.004, 0.003, 0.016)))
        paint(wing, lambda p, n: hexc('#dfe6ea'))
        parts += [bee, wing]
    o = join(parts, 'hive_mesh')
    o.data.materials.append(material('hive', rough=0.55))
    o.parent = root
    return root


def mouse():
    root = empty('mouse')
    parts = []
    fur = lambda p, n: mix(mix(hexc('#7d6a57'), hexc('#9c8670'), fbm(p.x * 120, p.y * 120, p.z * 120)), hexc('#e6dccb'), smoothstep(-0.2, -0.75, n.y))
    body = new_obj('body', uv_sphere((0, 0.055, -0.01), 1, 20, 14, (0.05, 0.048, 0.08)))
    head = new_obj('head', uv_sphere((0, 0.07, 0.075), 1, 18, 12, (0.036, 0.034, 0.045)))
    snout = new_obj('snout', uv_sphere((0, 0.062, 0.112), 1, 12, 8, (0.017, 0.016, 0.022)))
    for o in (body, head, snout):
        paint(o, fur)
    parts += [body, head, snout]
    nose = new_obj('nose', uv_sphere((0, 0.064, 0.132), 0.006, 10, 6))
    paint(nose, lambda p, n: hexc('#d77c86'))
    parts.append(nose)
    for s in (-1, 1):
        ear = new_obj('ear', uv_sphere((s * 0.026, 0.104, 0.062), 1, 14, 8, (0.022, 0.024, 0.006)))
        paint(ear, lambda p, n: hexc('#d99a98') if n.z > 0.3 else hexc('#8a7663'))
        eye = new_obj('eye', uv_sphere((s * 0.022, 0.08, 0.1), 0.007, 10, 6))
        paint(eye, lambda p, n: hexc('#0a0808') if n.y < 0.6 else hexc('#ffffff'))
        parts += [ear, eye]
        for k in (-1, 0, 1):
            w = tube('whisker', [(s * 0.012, 0.062, 0.122), (s * 0.04, 0.064 + k * 0.006, 0.124 + k * 0.004), (s * 0.065, 0.06 + k * 0.012, 0.118)], 0.0008, 0.0004, 4)
            paint(w, lambda p, n: hexc('#e9e4da'))
            parts.append(w)
        for z in (0.04, -0.05):
            foot = new_obj('foot', uv_sphere((s * 0.026, 0.004, z + 0.012), 1, 8, 6, (0.007, 0.004, 0.012)))
            paint(foot, lambda p, n: hexc('#d6a9a2'))
            parts.append(foot)
    tail = tube('tail', [(0, 0.04 - 0.004 * i * i * 0.2, -0.08 - i * 0.03) if i < 3 else (0.03 * math.sin(i * 0.8), 0.012, -0.08 - i * 0.028) for i in range(9)], 0.006, 0.002, 6)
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
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=400, cam_dir=(1, 0.55, 0.9), fit=0.75)


main()
