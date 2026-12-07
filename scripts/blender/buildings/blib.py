"""Shared helpers for the headless Blender building builders (lodge.py, ...).

Builds on scripts/blender/props/lib.py (glTF axes through P(), vertex colours in 'Col') and
surface.py (tileable detail/normal/ORM maps). Adds what buildings need:

  - more surfaces: log siding, interior log planks, plaster, polished concrete, fieldstone,
    standing-seam roof metal, beadboard, insulation batts, glass block
  - world-space UVs (u along the wall, v up, so logs and boards stay level on every wall)
  - layered walls with door and window openings cut by booleans, gable triangles, prisms
  - a collider list written next to the model as JSON, so the game's physics matches the mesh
  - join-by-material at the end, so a whole building is a couple of dozen draw calls

All coordinates are glTF axes in metres: x east, y up, z south, in the building's own frame.
"""
import os
import sys
import math
import json

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'props'))
import bpy  # noqa: E402  (must load before bmesh)
import bmesh  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402
import lib  # noqa: E402
from lib import P, hexc, fbm, mix, new_obj, paint  # noqa: E402
import surface as S  # noqa: E402

N = S.N


# ---------------------------------------------------------------- surfaces

def _reg(kind, tile, h, strength, alb, rough, metal=0.0):
    """Register a surface straight into surface.py's cache (same image layout as its own)."""
    S.surface('wood')  # makes surface.py build its own table first
    h = (h - h.min()) / max(np.ptp(h), 1e-9)
    detail = S._image(f'surf_{kind}_detail', np.repeat(np.clip(alb, 0, 1)[..., None], 3, -1), True)
    normal = S._image(f'surf_{kind}_normal', S._normal(h, strength * 6), False)
    rough = np.broadcast_to(np.asarray(rough, dtype=float), h.shape)
    alb = np.broadcast_to(np.asarray(alb, dtype=float), h.shape)
    orm = np.stack([np.ones_like(h), np.clip(rough, 0.02, 1), np.full_like(h, metal)], -1)
    ormi = S._image(f'surf_{kind}_orm', orm, False)
    S._cache[kind] = (tile, detail, normal, ormi)


def _bands(count, axis):
    """0..1 position across each of `count` bands of the tile, along rows (axis 0) or columns (1)."""
    t = (np.arange(N) * count / N) % 1.0
    return np.repeat(t[:, None], N, 1) if axis == 0 else np.repeat(t[None, :], N, 0)


def _band_index(count, axis):
    i = (np.arange(N) * count // N)
    return np.repeat(i[:, None], N, 1) if axis == 0 else np.repeat(i[None, :], N, 0)


def _cells(count, seed):
    """Periodic Voronoi: distance to nearest and second-nearest seed, and the nearest seed's id."""
    rng = np.random.default_rng(seed)
    pts = rng.uniform(0, N, (count, 2))
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    d1 = np.full((N, N), 1e9, np.float32); d2 = d1.copy(); idx = np.zeros((N, N), np.int32)
    for k, (py, px) in enumerate(pts):
        dy = np.abs(yy - py); dy = np.minimum(dy, N - dy)
        dx = np.abs(xx - px); dx = np.minimum(dx, N - dx)
        d = np.sqrt(dx * dx + dy * dy * 1.6)
        closer = d < d1
        d2 = np.where(closer, d1, np.minimum(d2, d))
        idx = np.where(closer, k, idx)
        d1 = np.where(closer, d, d1)
    return d1, d2, idx, rng.uniform(0, 1, count)


def register_surfaces():
    if 'logs' in S._cache:
        return
    # Log siding: 4 round logs per 0.8 m, dark gaps between, grain along the log.
    p = _bands(4, 0)
    rnd = np.sqrt(np.clip(1 - (2 * p - 1) ** 2, 0, 1))
    grain = S._noise(2, (0.04, 1.0), seed=101)
    knots = (S._noise(5, seed=102) > 0.82).astype(float)
    tone = np.random.default_rng(103).uniform(0.85, 1.1, 4)[_band_index(4, 0)]
    h = rnd * 0.9 + grain * 0.12 - knots * 0.1
    alb = (0.78 + 0.22 * grain) * tone * (0.45 + 0.55 * np.clip(rnd * 1.6, 0, 1)) - knots * 0.15
    _reg('logs', 0.8, h, 2.4, alb, 0.75 + 0.2 * grain)

    # Interior log planks: 4 boards per 0.6 m, V-grooves, tone per board, end joints.
    p = _bands(4, 0)
    groove = np.clip(1 - np.minimum(p, 1 - p) * 40, 0, 1)
    tone = np.random.default_rng(111).uniform(0.75, 1.15, 4)[_band_index(4, 0)]
    grain = S._noise(2, (0.03, 1.0), seed=112)
    h = 1 - groove * 0.8 + grain * 0.1
    alb = (0.75 + 0.25 * grain) * tone * (1 - groove * 0.6)
    _reg('planks', 0.6, h, 1.6, alb, 0.7 + 0.2 * grain)

    # Plaster: hand-trowelled stucco.
    a, b = S._noise(3, seed=121), S._noise(14, seed=122)
    _reg('plaster', 1.5, a * 0.5 + b * 0.5, 0.8, 0.9 + 0.1 * b - 0.05 * a, 0.85 + 0.1 * a)

    # Polished concrete floor: mottled, a little shiny, faint saw cuts every 1.25 m (2 per tile).
    mott = S._noise(30, seed=131); fine = S._noise(1.2, seed=132)
    cut = np.maximum(np.clip(1 - np.minimum(_bands(2, 0), 1 - _bands(2, 0)) * 300, 0, 1),
                     np.clip(1 - np.minimum(_bands(2, 1), 1 - _bands(2, 1)) * 300, 0, 1))
    _reg('concrete', 2.5, fine * 0.2 - cut * 0.6, 0.5, 0.82 + 0.18 * mott - 0.04 * fine - cut * 0.25,
         0.32 + 0.2 * mott + cut * 0.3)

    # Fieldstone with deep mortar joints.
    d1, d2, idx, tones = _cells(26, 141)
    edge = np.clip((d2 - d1) / 10.0, 0, 1)
    bump = np.sqrt(edge) * 0.8 + S._noise(2, seed=142) * 0.2
    alb = (0.65 + 0.35 * tones[idx]) * (0.5 + 0.5 * np.clip(edge * 3, 0, 1)) * (0.9 + 0.1 * S._noise(3, seed=143))
    _reg('stone', 1.2, bump, 3.0, alb, 0.85 + 0.1 * (1 - edge))

    # Standing-seam metal roof: a raised seam every 0.45 m across u (2 per tile), slight oil-canning.
    q = _bands(2, 1)
    seam = np.clip(1 - np.minimum(q, 1 - q) * 30, 0, 1)
    pan = S._noise(40, (1.0, 0.2), seed=151)
    _reg('seam', 0.9, seam * 0.9 + pan * 0.1, 2.0, 0.9 + 0.1 * pan - seam * 0.08, 0.42 + 0.1 * pan, 0.35)

    # Beadboard: vertical boards 0.1 m wide (4 per tile across u), round bead on each joint.
    q = _bands(4, 1)
    bead = np.clip(1 - np.minimum(q, 1 - q) * 25, 0, 1)
    _reg('bead', 0.4, 1 - bead * 0.7, 1.2, 0.95 - bead * 0.12, 0.55)

    # Insulation batts in kraft facing: soft lumps, staple seams every 0.6 m across u.
    lumps = S._noise(8, seed=161); q = _bands(2, 1)
    seam = np.clip(1 - np.minimum(q, 1 - q) * 40, 0, 1)
    _reg('batt', 1.2, lumps * 0.7 - seam * 0.5, 2.0, 0.85 + 0.15 * lumps - seam * 0.3, 0.95)

    # Glass block: 0.2 m blocks (2 per tile each way), mortar lines, wavy centres.
    a, b = _bands(2, 0), _bands(2, 1)
    mort = np.clip(1 - np.minimum(np.minimum(a, 1 - a), np.minimum(b, 1 - b)) * 30, 0, 1)
    wav = S._noise(3, seed=171)
    _reg('gblock', 0.4, wav * 0.4 - mort * 0.8, 1.5, 0.95 - mort * 0.25, 0.12 + mort * 0.6)

    # Steel wall/roof panel (PBR profile): a tall trapezoid rib every 0.3 m across u, two minor ribs between.
    q = _bands(3, 1)
    major = np.clip(1 - np.abs(q - 0.5) * 9, 0, 1)
    minor = np.clip(1 - np.minimum(np.abs(q - 0.17), np.abs(q - 0.83)) * 40, 0, 1) * 0.25
    streak = S._noise(30, (1.0, 0.05), seed=181)
    _reg('rib', 0.9, np.maximum(major, minor), 3.0, 0.9 + 0.1 * streak - major * 0.05, 0.45 + 0.15 * streak, 0.4)

    # Dirt and old hay on a barn floor.
    a, b = S._noise(6, seed=191), S._noise(1.5, seed=192)
    straw = (S._noise(1.0, (0.05, 1.0), seed=193) > 0.8).astype(float)
    _reg('dirt', 2.0, a * 0.5 + b * 0.4 + straw * 0.3, 1.5, 0.75 + 0.2 * a + straw * 0.35, 0.95)

    # Short hide hair (the deer mount): fine streaks along u with a soft clump pattern.
    hair = S._noise(60, (1.0, 0.12), seed=201) * 0.6 + S._noise(18, (1.0, 0.3), seed=202) * 0.4
    _reg('fur', 0.12, hair, 1.6, 0.82 + 0.18 * hair, 0.9)

    # Board-and-batten siding: 0.3 m vertical boards (4 per tile across u) with a raised batten on each joint.
    q = _bands(4, 1)
    bat = np.clip(1 - np.minimum(q, 1 - q) * 14, 0, 1)
    grain = S._noise(24, (1.0, 0.06), seed=211)
    tone = _band_index(4, 1).astype(float)
    _reg('batten', 1.2, bat * 0.8 + grain * 0.15, 2.2, (0.84 + 0.1 * grain - bat * 0.08) * (0.94 + 0.03 * (tone % 3)), 0.8)

    # Wood floor boards / furniture wood use surface.py's own 'wood'.


# ---------------------------------------------------------------- materials, UVs, paint

_MAT = {}
COLLIDERS = []      # [cx, cy, cz, hx, hy, hz] or [cx, cy, cz, hx, hy, hz, rx, ry, rz]
GROUPS = {}         # object -> group name, for join_by_material


def mat(name, surf=None, rough=0.6, metal=0.0, emissive=None, strength=1.0, alpha=None):
    """Material by name: textured (surface kind) or plain (lib.material), both multiplying 'Col'."""
    if name in _MAT:
        return _MAT[name]
    if surf:
        register_surfaces()
        m, tile = S.textured_material(name, surf, alpha=alpha)
        m.name = name
        _MAT[name] = (m, tile)
    else:
        m = lib.material(name, rough=rough, metal=metal, emissive=emissive, strength=strength, alpha=alpha)
        m.name = name
        _MAT[name] = (m, None)
    return _MAT[name]


def uv_world(o, tile, roof=None):
    """World-space UVs in metres/tile. Walls: u along the wall, v up. Floors: x, z.
    roof='x' or 'z' (ridge axis, glTF): u along the ridge, v down the slope."""
    me = o.data
    uv = me.uv_layers[0] if me.uv_layers else me.uv_layers.new(name='UV')
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))  # Blender axes: x, y (= -glTF z), z (= glTF y)
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if roof and ax == 2:
                if roof == 'x':
                    u, v = co.x, co.y / max(abs(n.z), 0.3)
                else:
                    u, v = co.y, co.x / max(abs(n.z), 0.3)
            elif ax == 2:
                u, v = co.x, co.y
            elif ax == 0:
                u, v = co.y, co.z
            else:
                u, v = co.x, co.z
            uv.data[li].uv = (u / tile, v / tile)


def finish(o, name, colour, surf=None, group='shell', var=0.06, roof=None, **kw):
    """Give an object its material, UVs and a vertex colour with a little large-scale variation."""
    m, tile = mat(name, surf, **kw)
    o.data.materials.clear()
    o.data.materials.append(m)
    if tile:
        uv_world(o, tile, roof)
    if callable(colour):
        paint(o, colour)
        GROUPS[o] = group
        for poly in o.data.polygons:
            poly.use_smooth = False
        return o
    base = hexc(colour) if isinstance(colour, str) else colour
    if var:
        dark = tuple(c * 0.82 for c in base)
        paint(o, lambda p, n: mix(base, dark, fbm(p.x * 0.35, p.y * 0.35, p.z * 0.35) * var * 8))
    else:
        paint(o, lambda p, n: base)
    for poly in o.data.polygons:
        poly.use_smooth = False
    GROUPS[o] = group
    return o


# ---------------------------------------------------------------- geometry

def box(lo, hi, name='box'):
    """Axis-aligned box between glTF corners lo and hi."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    c = [(a + b) / 2 for a, b in zip(lo, hi)]
    s = [abs(b - a) for a, b in zip(lo, hi)]
    for v in bm.verts:
        bx, by, bz = v.co
        v.co = P(c[0] + bx * s[0], c[1] + bz * s[1], c[2] - by * s[2])
    return new_obj(name, bm, smooth=False)


def bevel(o, width, segs=2):
    """Round off a box's edges (cushions, mattresses, table tops)."""
    m = o.modifiers.new('bev', 'BEVEL')
    m.width = width
    m.segments = segs
    m.limit_method = 'NONE'
    lib.apply_mods(o)
    return o


def strut(a, b, thick, t0, t1, plane='xy', name='strut'):
    """A straight member from 2D point a to b (in the plane), `thick` across, extruded t0..t1."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy)
    nx, ny = -dy / L * thick / 2, dx / L * thick / 2
    poly = [(a[0] - nx, a[1] - ny), (b[0] - nx, b[1] - ny), (b[0] + nx, b[1] + ny), (a[0] + nx, a[1] + ny)]
    return prism(poly, plane, t0, t1, name)


def prism(poly, plane, t0, t1, name='prism'):
    """Extrude a 2D polygon. plane 'xy': poly in (x, y), extruded along z from t0 to t1.
    plane 'zy': poly in (z, y), extruded along x."""
    bm = bmesh.new()

    def pt(a, y, t):
        return P(a, y, t) if plane == 'xy' else P(t, y, a)
    v0 = [bm.verts.new(pt(a, y, t0)) for a, y in poly]
    v1 = [bm.verts.new(pt(a, y, t1)) for a, y in poly]
    bm.faces.new(v0)
    bm.faces.new(list(reversed(v1)))
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, smooth=False)


def cyl(p0, p1, r, segs=10, name='cyl'):
    return new_obj(name, lib.cylinder(p0, p1, r, segs=segs), smooth=True)


def cut(o, cutters):
    """Boolean difference of o with each cutter (all removed afterwards)."""
    if not cutters:
        return o
    cj = cutters[0] if len(cutters) == 1 else lib.join(cutters, 'cutter')
    m = o.modifiers.new('cut', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cj
    m.solver = 'EXACT'
    lib.apply_mods(o)
    bpy.data.objects.remove(cj, do_unlink=True)
    return o


def remove(objs):
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)


def collide(lo, hi, rot=None):
    c = [(a + b) / 2 for a, b in zip(lo, hi)]
    h = [abs(b - a) / 2 for a, b in zip(lo, hi)]
    COLLIDERS.append([round(x, 3) for x in c + h + (list(rot) if rot else [])])


# ---------------------------------------------------------------- walls

def _span(axis, c, s0, s1, o0, o1, y0, y1):
    """glTF corners of a wall slab: along `axis` from s0 to s1, across from c+o0 to c+o1."""
    if axis == 'x':
        return (s0, y0, c + o0), (s1, y1, c + o1)
    return (c + o0, y0, s0), (c + o1, y1, s1)


def wall(axis, c, s0, s1, y0, y1, layers, openings=(), group='shell', name='wall', solid=True):
    """A straight wall. axis 'x': runs along x at z = c; 'z': runs along z at x = c.
    layers: [(o0, o1, finish)] across the wall from its centre line, finish = dict(m, c, surf
    [, wains=(m, c, surf, height)]). openings: [(s centre, width, y0, y1)] cut through every layer."""
    cutters_spec = [(sc - w / 2, sc + w / 2, oy0, oy1) for sc, w, oy0, oy1 in openings]
    omin = min(l[0] for l in layers) - 0.3
    omax = max(l[1] for l in layers) + 0.3
    out = []
    for o0, o1, f in layers:
        bands = [(y0, y1, f)]
        if f.get('wains'):
            wm, wc, ws, wh = f['wains']
            bands = [(y0, y0 + wh, dict(m=wm, c=wc, surf=ws, group=f.get('group'))), (y0 + wh, y1, f)]
        for ya, yb, ff in bands:
            if yb - ya < 1e-3:
                continue
            lo, hi = _span(axis, c, s0, s1, o0, o1, ya, yb)
            o = box(lo, hi, name)
            cs = []
            for a, b, oy0, oy1 in cutters_spec:
                if oy1 <= ya or oy0 >= yb:
                    continue
                clo, chi = _span(axis, c, a, b, omin, omax, oy0, oy1)
                cs.append(box(clo, chi, 'cutter'))
            cut(o, cs)
            finish(o, ff['m'], ff['c'], ff.get('surf'), group=ff.get('group') or group)
            out.append(o)
    if solid:
        t0 = min(l[0] for l in layers); t1 = max(l[1] for l in layers)
        edges = sorted({s0, s1, *[a for a, *_ in cutters_spec], *[b for _, b, *_ in cutters_spec]})
        for a, b in zip(edges, edges[1:]):
            mid = (a + b) / 2
            hole = next((h for h in cutters_spec if h[0] <= mid <= h[1]), None)
            if not hole:
                collide(*_span(axis, c, a, b, t0, t1, y0, y1))
            else:
                if hole[2] - y0 > 0.05:
                    collide(*_span(axis, c, a, b, t0, t1, y0, hole[2]))
                if y1 - hole[3] > 0.05:
                    collide(*_span(axis, c, a, b, t0, t1, hole[3], y1))
    return out


def gable(axis, c, s0, s1, ybase, s_apex, y_apex, layers, holes=(), group='shell', solid=True, top=None):
    """A gable triangle (or a trapezoid cut flat at `top`) standing on ybase.
    holes: 2D polygons in (s, y) cut through every layer."""
    poly = [(s0, ybase), (s1, ybase), (s_apex, y_apex)]
    if top is not None and top < y_apex:
        k0 = (top - ybase) / (y_apex - ybase)
        poly = [(s0, ybase), (s1, ybase), (s1 + (s_apex - s1) * k0, top), (s0 + (s_apex - s0) * k0, top)]
    plane = 'xy' if axis == 'x' else 'zy'
    omin = min(l[0] for l in layers) - 0.3
    omax = max(l[1] for l in layers) + 0.3
    out = []
    for o0, o1, f in layers:
        o = prism(poly, plane, c + o0, c + o1, 'gable')
        cut(o, [prism(h, plane, c + omin, c + omax, 'cutter') for h in holes])
        finish(o, f['m'], f['c'], f.get('surf'), group=f.get('group') or group)
        out.append(o)
    if solid:
        t0 = min(l[0] for l in layers); t1 = max(l[1] for l in layers)
        top_y = top if top is not None else y_apex
        n = 4
        for i in range(n):
            ya = ybase + (top_y - ybase) * i / n
            yb = ybase + (top_y - ybase) * (i + 1) / n
            k = (yb - ybase) / (y_apex - ybase)
            a = s0 + (s_apex - s0) * k; b = s1 + (s_apex - s1) * k
            collide(*_span(axis, c, a, b, t0, t1, ya, yb))
    return out


# ---------------------------------------------------------------- finishing

def join_by_material(root_names):
    """Join every mesh into one object per (group, material), parented to an empty per group."""
    roots = {}
    buckets = {}
    for o in list(bpy.data.objects):
        if o.type != 'MESH' or o not in GROUPS:
            continue
        key = (GROUPS[o], o.data.materials[0].name if o.data.materials else 'none')
        buckets.setdefault(key, []).append(o)
    top = lib.empty(root_names['root'])
    for (g, m), objs in sorted(buckets.items(), key=lambda kv: kv[0]):
        if g not in roots:
            roots[g] = lib.empty(g, parent=top)
        o = lib.join(objs, f'{g}__{m}') if len(objs) > 1 else objs[0]
        o.name = f'{g}__{m}'
        o.parent = roots[g]
    return top


def write_colliders(path, extra=None):
    data = {'note': 'Generated by scripts/blender/buildings — do not edit. Boxes in the building frame: '
                    '[cx, cy, cz, hx, hy, hz] or with an Euler rotation [.., rx, ry, rz] (XYZ, radians).',
            'boxes': COLLIDERS}
    if extra:
        data.update(extra)
    with open(path, 'w') as f:
        json.dump(data, f, separators=(',', ':'))
        f.write('\n')
