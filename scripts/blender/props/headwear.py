"""Winnable headwear for the family characters, modelled in Blender (src/player/characters/headwear.ts).

Contract (glTF axes, metres): one empty root per id, origin at the head centre, +z = the face's
forward, +y up. Sized for a head ellipsoid of half-widths rx 0.16, ry 0.19, rz 0.17 (the game
scales by the kid's measured head). Meshes under each root, one per material, vertex colours carry
the colour; materials are named hw_* (texture_all is never run here).
  head-helmet   riding helmet: velvet dome, short peak, chin strap
  head-space    space helmet: glass bubble, collar ring, backpack with tanks (hangs behind/below)
  head-knight   knight's great helm with eye slits, breaths and a red plume
  head-cowboy   cowboy hat: pinched crown, curled brim, band
  head-cap      ball cap: six-panel crown, bill forward, top button
  head-cow      cow hood: black and white patches, ears, little horns, face open
  head-chicken  chicken hood: white, red comb, yellow beak over the brow, wattles, face open
  head-wizard   wizard hat: tall bent cone with stars, wide brim

usage: python scripts/blender/props/headwear.py public/models/props/headwear.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector, Matrix  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, material, new_obj, empty, paint,  # noqa: E402
                 loft, cylinder, uv_sphere, join, subsurf, solidify, apply_mods, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

RX, RY, RZ = 0.16, 0.19, 0.17


def dirv(th, ph):
    """Unit direction: th from straight up, ph round from the face (+z) towards +x."""
    return Vector((math.sin(th) * math.sin(ph), math.cos(th), math.sin(th) * math.cos(ph)))


def shell(k, thmax, nu=32, nv=12, thick=0.012, centre=(0, 0, 0), bulge=None):
    """A shell over the head ellipsoid scaled by k (k > 1 clears the hair). thmax(ph) is how far
    down it reaches from the crown in each direction (radians). Solidified outwards."""
    bm = bmesh.new()
    c = Vector(centre)
    rows = []
    for j in range(nv + 1):
        row = []
        for i in range(nu):
            ph = i / nu * 2 * math.pi
            th = max(0.001, thmax(ph) * j / nv)
            d = dirv(th, ph)
            s = k * (1 + (bulge(th, ph) if bulge else 0))
            row.append(bm.verts.new(P(c.x + d.x * RX * s, c.y + d.y * RY * s, c.z + d.z * RZ * s)))
        rows.append(row)
    for j in range(nv):
        for i in range(nu):
            i2 = (i + 1) % nu
            bm.faces.new((rows[j][i], rows[j][i2], rows[j + 1][i2], rows[j + 1][i]))
    bmesh.ops.remove_doubles(bm, verts=rows[0], dist=1e-5)
    o = new_obj('shell', bm)
    solidify(o, thick, 1.0)
    return o


def ring(r, y, rz=None, tube=0.012, segs=32, tsegs=8, z0=0.0):
    rz = rz or r
    rings = []
    for i in range(segs + 1):
        a = i / segs * 2 * math.pi
        c = Vector((math.sin(a) * r, y, z0 + math.cos(a) * rz))
        out = Vector((math.sin(a), 0, math.cos(a)))
        rings.append([tuple(c + out * math.cos(b) * tube + Vector((0, math.sin(b) * tube, 0)))
                      for b in [k / tsegs * 2 * math.pi for k in range(tsegs)]])
    bm = bmesh.new()
    vs = [[bm.verts.new(P(*p)) for p in rr] for rr in rings]
    for a, b in zip(vs, vs[1:]):
        for k in range(tsegs):
            k2 = (k + 1) % tsegs
            bm.faces.new((a[k], a[k2], b[k2], b[k]))
    return new_obj('ring', bm)


def blob(c, r, segs=12, rings=8):
    return new_obj('blob', uv_sphere(c, 1.0, segs, rings, scale=r))


def cone(base, tip, r, segs=12):
    return new_obj('cone', cylinder(base, tip, r, 0.0005, segs))


def disc(rx, rz, y, segs=40, lift=None, thick=0.01, inner=0.0):
    """A flat brim (annulus from inner to 1) of radii rx, rz at height y; lift(a, t) raises it."""
    bm = bmesh.new()
    rings = []
    for t in (inner, inner + (1 - inner) * 0.4, inner + (1 - inner) * 0.75, 1.0):
        row = []
        for i in range(segs):
            a = i / segs * 2 * math.pi
            yy = y + (lift(a, t) if lift else 0)
            row.append(bm.verts.new(P(math.sin(a) * rx * t, yy, math.cos(a) * rz * t)))
        rings.append(row)
    for a, b in zip(rings, rings[1:]):
        for i in range(segs):
            i2 = (i + 1) % segs
            bm.faces.new((a[i], a[i2], b[i2], b[i]))
    o = new_obj('disc', bm)
    solidify(o, thick, 0.0)
    return o


class Kit:
    def __init__(self, id_):
        self.id = id_
        self.parts = {}

    def add(self, mat, *objs):
        self.parts.setdefault(mat, []).extend(objs)
        return objs[0]

    def build(self, mats):
        root = empty(self.id)
        for name, objs in self.parts.items():
            o = join(objs, f'{self.id}_{name}')
            rough, metal, alpha, fn = mats[name]
            o.data.materials.append(material(f'hw_{self.id[5:]}_{name}', rough=rough, metal=metal, alpha=alpha))
            paint(o, fn)
            o.parent = root
        print(self.id, sum(tri_count(c) for c in root.children), 'tris')
        return root


def solid(c):
    return lambda p, n: c


def cloth(c, c2=None, sc=60):
    c2 = c2 or [x * 0.8 for x in c]
    return lambda p, n: mix(c, c2, fbm(p.x * sc, p.y * sc, p.z * sc) * 0.6)


# ---------------------------------------------------------------------------- items


def helmet():
    k = Kit('head-helmet')
    reach = lambda ph: 1.35 - 0.35 * max(0.0, math.cos(ph)) ** 2  # noqa: E731  lower at the back and sides
    k.add('velvet', shell(1.12, reach, thick=0.018))
    # peak: a short curved visor over the brow
    k.add('velvet', disc(0.12, 0.08, 0.0, 24, thick=0.008, inner=0.0,
                         lift=lambda a, t: -0.02 * t * t))
    peak = k.parts['velvet'][-1]
    for v in peak.data.vertices:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        if g.z < 0:
            g.z *= 0.05
        g = g + Vector((0, 0.055, RZ * 1.08))
        v.co = P(*g)
    k.add('trim', blob((0, RY * 1.13, 0.0), (0.02, 0.01, 0.02)))  # top button
    for x in (-1, 1):
        k.add('strap', new_obj('s', cylinder((x * 0.15, -0.06, -0.01), (x * 0.09, -0.2, 0.06), 0.009, None, 6)))
    k.add('strap', new_obj('s', cylinder((-0.09, -0.2, 0.06), (0.09, -0.2, 0.06), 0.009, None, 6)))
    k.add('trim', new_obj('b', uv_sphere((0.0, -0.205, 0.07), 1.0, 8, 6, scale=(0.02, 0.012, 0.01))))
    return k.build({'velvet': (0.85, 0.0, None, cloth(hexc('#1d2436'), hexc('#121725'), 90)),
                    'trim': (0.5, 0.0, None, solid(hexc('#0e0f12'))),
                    'strap': (0.7, 0.0, None, solid(hexc('#2a2a2a')))})


def space():
    k = Kit('head-space')
    k.add('glass', blob((0, 0.02, 0.01), (0.27, 0.28, 0.27), 28, 18))
    k.add('metal', ring(0.24, -0.2, 0.24, 0.03, 32, 10))
    k.add('metal', ring(0.25, -0.24, 0.25, 0.025, 32, 10))
    # backpack hanging behind the shoulders, two tanks and a hose
    bp = new_obj('bp', uv_sphere((0, -0.48, -0.3), 1.0, 12, 8, scale=(0.2, 0.25, 0.09)))
    k.add('white', bp)
    for x in (-0.09, 0.09):
        k.add('metal', new_obj('t', cylinder((x, -0.68, -0.4), (x, -0.3, -0.4), 0.055, None, 12)))
        k.add('red', new_obj('c', cylinder((x, -0.3, -0.4), (x, -0.27, -0.4), 0.03, None, 10)))
    k.add('white', blob((0.0, -0.4, -0.215), (0.08, 0.05, 0.03)))
    pts = [(0.17, -0.24, -0.1), (0.24, -0.33, -0.2), (0.16, -0.44, -0.31)]
    for a, b in zip(pts, pts[1:]):
        k.add('hose', new_obj('h', cylinder(a, b, 0.018, None, 8)))
    k.add('metal', new_obj('ant', cylinder((-0.14, 0.2, -0.12), (-0.18, 0.42, -0.16), 0.006, None, 6)))
    k.add('red', blob((-0.18, 0.43, -0.16), (0.018, 0.018, 0.018), 8, 6))
    for x in (-1, 1):  # side lamps on the collar
        k.add('lamp', blob((x * 0.24, -0.16, 0.1), (0.025, 0.025, 0.02), 10, 6))
    return k.build({'glass': (0.04, 0.0, 0.22, solid(hexc('#cfe6ff'))),
                    'metal': (0.35, 0.8, None, solid(hexc('#b8bcc4'))),
                    'white': (0.55, 0.0, None, cloth(hexc('#eeeeea'), hexc('#d6d6d0'), 30)),
                    'red': (0.5, 0.0, None, solid(hexc('#c7271d'))),
                    'hose': (0.6, 0.0, None, solid(hexc('#3a3d44'))),
                    'lamp': (0.2, 0.0, None, solid(hexc('#fff3c4')))})


def knight():
    k = Kit('head-knight')
    # great helm: flat-topped barrel that covers the whole head
    def bulge(th, ph):
        return 0.08 * smoothstep(0.6, 1.6, th) - 0.05 * smoothstep(0.0, 0.5, th)
    k.add('steel', shell(1.14, lambda ph: 2.25, nu=72, nv=30, thick=0.012, bulge=bulge))
    # plume: a bunch of curved feather blobs from the crown back
    for i in range(7):
        t = i / 6
        k.add('plume', blob((0.0, 0.26 + 0.05 * math.sin(t * 2.8), -0.04 - 0.2 * t), (0.04 - 0.012 * t, 0.05, 0.06), 10, 6))
    k.add('steel', new_obj('holder', cylinder((0, 0.21, -0.02), (0, 0.26, -0.03), 0.018, None, 8)))
    dark = hexc('#141518')

    def steel(p, n):
        c = mix(hexc('#c4c8cc'), hexc('#8f9398'), fbm(p.x * 40, p.y * 40, p.z * 40) * 0.6)
        front = p.z > 0.1
        if front and abs(p.x) < 0.15 and (abs(p.y - 0.035) < 0.009 or abs(p.y - 0.0) < 0.007) and abs(p.x) > 0.012:
            return dark                                  # eye slits either side of the nose ridge
        if front and abs(p.x) < 0.014 and -0.2 < p.y < 0.17:
            return hexc('#e3e6ea')                       # bright ridge down the face
        if front and 0.03 < abs(p.x) < 0.13 and -0.16 < p.y < -0.05:
            gx, gy = (abs(p.x) - 0.03) / 0.02, (p.y + 0.16) / 0.022
            if (gx - math.floor(gx) - 0.5) ** 2 + (gy - math.floor(gy) - 0.5) ** 2 < 0.06:
                return dark                              # breaths
        if abs(p.y - 0.075) < 0.012:
            a = math.atan2(p.x, p.z) * 12 / (2 * math.pi)
            return hexc('#e8ebee') if (a - math.floor(a) - 0.5) ** 2 < 0.01 else mix(c, hexc('#6f7378'), 0.5)  # band + rivets
        return c
    return k.build({'steel': (0.3, 0.9, None, steel),
                    'plume': (0.9, 0.0, None, cloth(hexc('#c42320'), hexc('#8f1512'), 50))})


def cowboy():
    k = Kit('head-cowboy')
    # crown: pinched oval tube with a crease on top
    rings = []
    for j in range(8):
        t = j / 7
        y = 0.05 + 0.17 * t
        r = 0.175 - 0.012 * t
        rows = []
        for i in range(32):
            a = i / 32 * 2 * math.pi
            pinch = 1 - 0.12 * t ** 2 * max(0.0, math.cos(a)) ** 4
            rows.append((math.sin(a) * r * pinch, y, math.cos(a) * r * 1.12 * pinch))
        rings.append(rows)
    crown = new_obj('crown', loft(rings, False, False))
    k.add('felt', crown)
    # dented top
    top = []
    for t in (1.0, 0.6, 0.25):
        rows = []
        for i in range(32):
            a = i / 32 * 2 * math.pi
            r = 0.163 * t
            pinch = 1 - 0.12 * max(0.0, math.cos(a)) ** 4
            y = 0.22 - 0.035 * (1 - t) * (1 - abs(math.sin(a)) * 0.6)
            rows.append((math.sin(a) * r * pinch, y, math.cos(a) * r * 1.12 * pinch))
        top.append(rows)
    k.add('felt', new_obj('top', loft(top, False, True)))
    # brim curling up at the sides, dipping a little at front and back
    k.add('felt', disc(0.33, 0.36, 0.05, 48, thick=0.01, inner=0.5,
                       lift=lambda a, t: (0.07 * abs(math.sin(a)) ** 2 - 0.015 * abs(math.cos(a))) * smoothstep(0.55, 1.0, t)))
    k.add('band', ring(0.178, 0.07, 0.2, 0.014, 32, 6))
    k.add('band', blob((0.17, 0.07, 0.03), (0.012, 0.016, 0.016), 8, 6))
    return k.build({'felt': (0.9, 0.0, None, cloth(hexc('#8a5a32'), hexc('#6e4524'), 40)),
                    'band': (0.6, 0.0, None, solid(hexc('#2b1a10')))})


def cap():
    k = Kit('head-cap')
    k.add('cloth', shell(1.08, lambda ph: 1.25 - 0.05 * math.cos(ph), thick=0.01))
    k.add('cloth', blob((0, RY * 1.09, 0), (0.016, 0.01, 0.016), 8, 6))  # button
    # bill: a curved tongue forward from the brow
    bm = bmesh.new()
    rows = []
    for j in range(5):
        t = j / 4
        row = []
        for i in range(13):
            s = (i / 12 - 0.5) * 2
            w = 0.135 * (1 - 0.4 * t ** 2)
            x = s * w
            z = 0.155 + 0.15 * t * (1 - 0.2 * s * s)
            y = 0.075 - 0.025 * t - 0.03 * s * s
            row.append(bm.verts.new(P(x, y, z - 0.02 * (1 - t) * s * s)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(12):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bill = new_obj('bill', bm)
    solidify(bill, 0.008, 0.0)
    k.add('bill', bill)
    red, white = hexc('#c3261d'), hexc('#f2efe6')

    def crown(p, n):
        a = math.atan2(p.x, p.z)
        seam = abs(math.sin(a * 3)) < 0.05 and p.y > 0.02
        return mix(red, hexc('#8f1a14'), 0.6) if seam else mix(red, hexc('#a81f17'), fbm(p.x * 80, p.y * 80, p.z * 80) * 0.5)
    return k.build({'cloth': (0.85, 0.0, None, crown),
                    'bill': (0.8, 0.0, None, lambda p, n: red if n.y > 0.3 else hexc('#3a3a3a'))})


def hood(id_, base, spots=None):
    """A soft animal hood: covers crown, sides and back, open at the face."""
    def reach(ph):
        f = max(0.0, math.cos(ph))
        return 2.0 - 1.15 * smoothstep(0.35, 0.9, f)
    k = Kit(id_)
    k.add('fur', shell(1.16, reach, nu=36, nv=14, thick=0.02,
                       bulge=lambda th, ph: 0.04 * smoothstep(1.2, 2.0, th)))
    return k


def cow():
    k = hood('head-cow', None)
    for x in (-1, 1):
        ear = blob((x * 0.24, 0.07, -0.01), (0.07, 0.025, 0.04), 12, 6)
        ear.rotation_euler = (0, 0, 0)
        k.add('fur', ear)
        k.add('pink', blob((x * 0.245, 0.07, 0.012), (0.05, 0.012, 0.025), 10, 6))
        k.add('horn', cone((x * 0.1, 0.18, 0.04), (x * 0.16, 0.27, 0.06), 0.025, 10))
    k.add('fur', blob((0.0, 0.21, 0.08), (0.06, 0.03, 0.04), 10, 6))  # forelock tuft
    white, black = hexc('#f4f1ea'), hexc('#1c1a18')

    def patches(p, n):
        v = vnoise(p.x * 7 + 3, p.y * 7, p.z * 7 + 1) + 0.35 * vnoise(p.x * 22, p.y * 22, p.z * 22)
        return black if v > 0.62 else white
    return k.build({'fur': (0.95, 0.0, None, patches), 'pink': (0.8, 0.0, None, solid(hexc('#e9a3a6'))),
                    'horn': (0.5, 0.0, None, lambda p, n: mix(hexc('#efe4c8'), hexc('#8c7c5c'), smoothstep(0.2, 0.27, p.y)))})


def chicken():
    k = hood('head-chicken', None)
    for i in range(5):  # comb: a row of red lobes from the brow over the crown
        t = i / 4
        k.add('red', blob((0.0, 0.2 + 0.035 * math.sin(t * math.pi), 0.13 - 0.2 * t), (0.016, 0.045 + 0.012 * math.sin(t * math.pi), 0.03), 10, 6))
    k.add('beak', cone((0, 0.09, 0.18), (0, 0.075, 0.26), 0.035, 12))
    for x in (-1, 1):
        k.add('red', blob((x * 0.18, -0.11, 0.07), (0.02, 0.04, 0.02), 8, 6))  # wattles by the cheeks
        k.add('dark', blob((x * 0.05, 0.135, 0.17), (0.016, 0.016, 0.01), 8, 6))  # hood eyes over the brow
    for i in range(6):  # feather tufts at the back
        a = math.pi + (i - 2.5) * 0.22
        k.add('fur', blob((math.sin(a) * 0.2, -0.02 - 0.03 * (i % 2), math.cos(a) * 0.21), (0.04, 0.03, 0.05), 8, 6))
    return k.build({'fur': (0.95, 0.0, None, cloth(hexc('#f7f4ec'), hexc('#ddd6c6'), 70)),
                    'red': (0.6, 0.0, None, solid(hexc('#d42a1e'))),
                    'beak': (0.5, 0.0, None, solid(hexc('#f2b51c'))),
                    'dark': (0.3, 0.0, None, solid(hexc('#111111')))})


def wizard():
    k = Kit('head-wizard')
    rings = []
    for j in range(16):
        t = j / 15
        y = 0.07 + 0.5 * t
        r = 0.185 * (1 - t) ** 1.05 + 0.002
        bend = 0.16 * smoothstep(0.55, 1.0, t) ** 1.5
        rings.append([(math.sin(a) * r, y - 0.05 * smoothstep(0.7, 1.0, t), math.cos(a) * r * 1.08 - bend)
                      for a in [i / 24 * 2 * math.pi for i in range(24)]])
    k.add('felt', new_obj('cone', loft(rings, False, True)))
    k.add('felt', disc(0.32, 0.34, 0.07, 40, thick=0.01, inner=0.52,
                       lift=lambda a, t: -0.03 * smoothstep(0.6, 1.0, t) * (0.6 + 0.4 * math.sin(a * 3))))
    k.add('band', ring(0.183, 0.09, 0.198, 0.016, 32, 6))
    blue, star = hexc('#2b3a8f'), hexc('#f3d24a')

    def felt(p, n):
        # stars: bright spots on a jittered grid in angle and height
        a = math.atan2(p.x, p.z)
        u, v = a * 4.5, p.y * 28
        iu, iv = math.floor(u), math.floor(v)
        fu, fv = u - iu - 0.5, v - iv - 0.5
        h = vnoise(iu * 1.7, iv * 2.3, 5.0)
        if h > 0.55 and fu * fu + fv * fv < 0.06 and p.y > 0.1:
            return star
        return mix(blue, hexc('#1c2766'), fbm(p.x * 40, p.y * 40, p.z * 40) * 0.6)
    return k.build({'felt': (0.9, 0.0, None, felt), 'band': (0.5, 0.0, None, solid(hexc('#d9b23a')))})


def main():
    reset('props_headwear')
    roots = [helmet(), space(), knight(), cowboy(), cap(), cow(), chicken(), wizard()]
    export(OUT)
    if PREVIEW:
        # a grey head ellipsoid in each shot so fit and size read
        heads = []
        for r in roots:
            h = new_obj('head', uv_sphere((0, 0, 0), 1.0, 24, 16, scale=(RX, RY, RZ)))
            h.data.materials.append(material('preview_head', rough=0.6))
            paint(h, lambda p, n: hexc('#d9b49a'))
            h.parent = r
            heads.append(h)
        preview(PREVIEW, roots, cols=4, size=400, cam_dir=(0.8, 0.35, 1.0), fit=0.8)


main()
