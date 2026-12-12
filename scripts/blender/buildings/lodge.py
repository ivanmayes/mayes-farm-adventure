"""The lodge house (the farmhouse, layout id 'house'), modelled at real size from Ivan's room
layout (Google Earth polygons, project files farm-adventure/lodge-house/rooms-game-coords.json,
moved 2 m west to line up with our sharp aerial), the roof read off that aerial, and his room
photos (~/Github/farm-refs/house-2026-12-05, house-interior).

Shape: a pre-fab log lodge. One storey of log walls (eave 2.9 m above the floor) under an
east-west main gable, crossed by a tall north-south gable over the vaulted great room whose
south end is the glass gable over the front porch. A small gable dormer on each side of it,
a covered workshop (open on its sides) on the north side, and an unfinished attic (not walkable
yet) above the bedroom wings and the kitchen.

Rooms (x east, z south, metres, building frame; the building sits at layout (-126.4, -519)):
  great room   x -5.5..4.7   z  0..10    vaulted, stone fireplace + TV on the south gable wall
  kitchen      x -5.5..4.7   z -4.1..0   olive cabinets, island, fridge; wide timber opening south
  mudroom      x -8.7..-5.5  z -4.1..0   stacked washer/dryer, side door west, door to the workshop
  yellow bath  x -8.7..-5.5  z  0..2.4   clawfoot tub, beadboard; door from the tiny hall
  bunk room    x -8.7..-5.5  z  2.4..10  white bunk bed
  tiny hall    x -5.5..-4.2  z  0..3.6   doors to the yellow bath and the bunk room
  master bath  x  4.7..9.4   z -4.1..2.5 jetted tub under glass block, closet with safe, toilet room
  master bed   x  4.7..9.4   z  2.5..10
  porch        x -5.5..4.7   z  10..11.7 under the great room gable
  workshop     x -7.8..-0.8  z -11.4..-4.1 covered, open sides

Writes the GLB, a preview sheet, and the collision boxes (src/world/lodgeColliders.json).
usage: python scripts/blender/buildings/lodge.py out.glb [colliders.json] [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import blib as B  # noqa: E402
from blib import box, prism, cyl, wall, gable, finish, collide, cut  # noqa: E402
from lib import P, hexc, mix, fbm, uv_sphere, new_obj, reset, export  # noqa: E402

ARGS = [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = ARGS[0]
COLLIDERS_OUT = next((a for a in ARGS[1:] if a.endswith('.json')), None)
PREVIEW = next((a for a in ARGS[1:] if a.endswith('.png')), None)

# ---------------------------------------------------------------- plan
F = 0.2          # floor (top of slab)
CEIL = 2.8       # flat ceilings
EAVE = 3.1       # top of the log walls / roof bearing
RIDGE = 8.0      # both ridges
X0, XW, XE, X1 = -8.7, -5.5, 4.7, 9.4
Z0, Z1 = -4.1, 10.0
ZR = (Z0 + Z1) / 2           # main ridge line (east-west)
GX = (XW + XE) / 2           # great room ridge line (north-south)
T = 0.125                    # half thickness of the log walls
PT = 0.06                    # half thickness of partitions
O = 0.6                      # roof overhang
TD, TS = 0.16, 0.05          # roof deck and metal skin thickness
PORCH = 13.2                 # front of the great room's open gable porch (Ivan's photos 2026-12-07)
PD = 2.5                     # depth of the wraparound porch
WING = dict(x0=-7.8, x1=-0.8, z0=-11.4)
ROOF_COLOUR = '#4a423c'      # dark bronze standing seam (photos 2026-12-07)
TIMBER = '#3b2a1f'           # dark-stained porch posts, braces and trusses

M1 = (RIDGE - EAVE) / (ZR - Z0)      # main roof slope (rise per metre)
M2 = (RIDGE - EAVE) / (GX - XW)      # great room roof slope
WGX = (WING['x0'] + WING['x1']) / 2
M3 = 0.7
WRIDGE = EAVE + (WGX - WING['x0']) * M3

DOOR = 2.4                   # door head (y)

# finishes
LOGS = dict(m='ext_logs', c='#a95f2d', surf='logs')
BB = dict(m='ext_bb', c='#6b4d34', surf='batten')   # board-and-batten gables and dormers
PLANK = dict(m='in_planks', c='#6e462b', surf='planks', group='interior')
CREAM = dict(m='in_plaster', c='#e2d19c', surf='plaster', group='interior')
TERRA = dict(m='in_plaster', c='#a44c30', surf='plaster', group='interior')
YELLOW = dict(m='in_plaster', c='#dbb545', surf='plaster', group='interior', wains=('in_bead', '#efe9da', 'bead', 1.15))


def ext(out, inner):
    """Log wall layers across a wall centre line: logs on the `out` side (+1/-1), lining inside."""
    if out > 0:
        return [(-T, -T + 0.055, inner), (-T + 0.055, T, LOGS)]
    return [(-T, T - 0.055, LOGS), (T - 0.055, T, inner)]


def part(neg, pos):
    return [(-PT, 0, neg), (0, PT, pos)]


def wood(lo, hi, c='#7a5434', m='in_wood', group='interior', solid=False, surf='wood', bev=0.0):
    o = box(lo, hi)
    if bev:
        B.bevel(o, bev)
    o = finish(o, m, c, surf, group=group)
    if solid:
        collide(lo, hi)
    return o


def plain(lo, hi, m, c, group='interior', solid=False, bev=0.0, **kw):
    o = box(lo, hi)
    if bev:
        B.bevel(o, bev)
    o = finish(o, m, c, None, group=group, **kw)
    if solid:
        collide(lo, hi)
    return o


def solid_box(lo, hi):
    collide(lo, hi)


# ---------------------------------------------------------------- openings + fixtures
WINDOWS = []   # (axis, c, s, w, y0, y1, out, half_thickness, kind)
DOORS = []     # (axis, c, s, w, out_or_0, half_thickness, leaf: (hinge -1/+1, swing side -1/+1, colour) | None)


def opening(axis, c, s, w, y0, y1):
    return (s, w, y0, y1)


def win(axis, c, s, w, y0, y1, out, kind='glass'):
    WINDOWS.append((axis, c, s, w, y0, y1, out, T, kind))
    return (s, w, y0, y1)


def door(axis, c, s, w, out=0, leaf=(1, -1, '#7a4e2e'), half=None):
    DOORS.append((axis, c, s, w, out, half if half is not None else (T if out else PT), leaf))
    return (s, w, F, DOOR)


def _at(axis, c, s, o, y):
    """glTF point at along-wall s, across offset o (from the centre line), height y."""
    return (s, y, c + o) if axis == 'x' else (c + o, y, s)


def _box_sw(axis, c, s0, s1, o0, o1, y0, y1, **kw):
    lo = _at(axis, c, min(s0, s1), min(o0, o1), y0)
    hi = _at(axis, c, max(s0, s1), max(o0, o1), y1)
    return lo, hi


def build_windows():
    for axis, c, s, w, y0, y1, out, t, kind in WINDOWS:
        a, b = s - w / 2, s + w / 2
        oo, oi = out * t, -out * t   # outer and inner faces
        fw = 0.09
        # outside frame, standing 3 cm proud of the logs
        for lo_hi in (_box_sw(axis, c, a - fw, a, oo, oo + out * 0.04, y0 - fw, y1 + fw),
                      _box_sw(axis, c, b, b + fw, oo, oo + out * 0.04, y0 - fw, y1 + fw),
                      _box_sw(axis, c, a, b, oo, oo + out * 0.04, y1, y1 + fw),
                      _box_sw(axis, c, a - fw - 0.04, b + fw + 0.04, oo - out * 0.02, oo + out * 0.07, y0 - 0.06, y0)):
            finish(box(*lo_hi), 'ext_trim', '#3e2c1f', 'wood')
        # reveal lining and inside casing
        for lo_hi in (_box_sw(axis, c, a, a + 0.02, oi, oo, y0, y1), _box_sw(axis, c, b - 0.02, b, oi, oo, y0, y1),
                      _box_sw(axis, c, a, b, oi, oo, y1 - 0.02, y1), _box_sw(axis, c, a, b, oi, oo, y0, y0 + 0.02),
                      _box_sw(axis, c, a - 0.07, a, oi, oi - out * 0.02, y0 - 0.07, y1 + 0.07),
                      _box_sw(axis, c, b, b + 0.07, oi, oi - out * 0.02, y0 - 0.07, y1 + 0.07),
                      _box_sw(axis, c, a - 0.07, b + 0.07, oi, oi - out * 0.02, y1, y1 + 0.07),
                      _box_sw(axis, c, a - 0.09, b + 0.09, oi, oi - out * 0.06, y0 - 0.05, y0)):
            finish(box(*lo_hi), 'in_trim', '#7a5434', 'wood', group='interior')
        g = out * 0.02
        if kind == 'gblock':
            finish(box(*_box_sw(axis, c, a, b, g - 0.04, g + 0.04, y0, y1)), 'in_gblock', '#dfeaf0', 'gblock', group='glass')
            continue
        finish(box(*_box_sw(axis, c, a, b, g - 0.006, g + 0.006, y0, y1)), 'glass', '#a9c1cc', None, group='glass',
               rough=0.05, alpha=0.32, var=0)
        # sash bars: a meeting rail, plus a 2 x 2 grid in each sash on the wider windows
        bars = [(_box_sw(axis, c, a, b, g - 0.025, g + 0.025, (y0 + y1) / 2 - 0.025, (y0 + y1) / 2 + 0.025))]
        cols = 2 if w > 0.85 else 1
        for i in range(1, cols):
            sx = a + (b - a) * i / cols
            bars.append(_box_sw(axis, c, sx - 0.015, sx + 0.015, g - 0.02, g + 0.02, y0, y1))
        for yy in (y0 + (y1 - y0) * 0.25, y0 + (y1 - y0) * 0.75):
            bars.append(_box_sw(axis, c, a, b, g - 0.02, g + 0.02, yy - 0.015, yy + 0.015))
        for lo_hi in bars:
            finish(box(*lo_hi), 'ext_trim', '#3e2c1f', 'wood')


def build_doors():
    for axis, c, s, w, out, t, leaf in DOORS:
        a, b = s - w / 2, s + w / 2
        # jambs and head lining the opening, casing both faces
        for lo_hi in (_box_sw(axis, c, a, a + 0.03, -t - 0.01, t + 0.01, F, DOOR),
                      _box_sw(axis, c, b - 0.03, b, -t - 0.01, t + 0.01, F, DOOR),
                      _box_sw(axis, c, a, b, -t - 0.01, t + 0.01, DOOR - 0.03, DOOR)):
            finish(box(*lo_hi), 'in_trim', '#6f4a2c', 'wood', group='interior')
        for side in (-1, 1):
            face = side * t
            grp, m, col = ('shell', 'ext_trim', '#3e2c1f') if out and side == out else ('interior', 'in_trim', '#6f4a2c')
            for lo_hi in (_box_sw(axis, c, a - 0.08, a, face, face + side * 0.025, F, DOOR + 0.08),
                          _box_sw(axis, c, b, b + 0.08, face, face + side * 0.025, F, DOOR + 0.08),
                          _box_sw(axis, c, a - 0.08, b + 0.08, face, face + side * 0.025, DOOR, DOOR + 0.08)):
                finish(box(*lo_hi), m, col, 'wood', group=grp)
        if not leaf:
            continue
        hinge, swing, colour = leaf
        hs = s + hinge * (w / 2 - 0.04)
        o0 = swing * t
        lo_hi = _box_sw(axis, c, hs, hs - hinge * 0.045, o0, o0 + swing * (w - 0.08), F + 0.01, DOOR - 0.04)
        finish(box(*lo_hi), 'in_door', colour, 'wood', group='interior')


# ---------------------------------------------------------------- shell
def walls():
    # South (porch side), outside +z
    wall('x', Z1, X0 - T, XW, F, EAVE, ext(+1, PLANK), [win('x', Z1, -7.1, 1.4, 1.1, 2.4, +1)])
    wall('x', Z1, XW, XE, F, EAVE, ext(+1, PLANK), [
        door('x', Z1, -4.2, 1.0, out=+1, leaf=(-1, -1, '#4a2e1c')),
        win('x', Z1, -2.4, 1.0, 0.7, 2.95, +1), win('x', Z1, 1.6, 1.0, 0.7, 2.95, +1)])
    wall('x', Z1, XE, X1 + T, F, EAVE, ext(+1, PLANK), [win('x', Z1, 7.0, 1.4, 1.1, 2.4, +1)])
    # North, outside -z
    wall('x', Z0, X0 - T, XW, F, EAVE, ext(-1, PLANK), [door('x', Z0, -7.0, 0.9, out=-1, leaf=(1, 1, '#5d4632'))])
    wall('x', Z0, XW, XE, F, EAVE, ext(-1, PLANK), [
        door('x', Z0, -2.5, 0.95, out=-1, leaf=(-1, 1, '#5b6340')), win('x', Z0, 1.5, 1.2, 1.35, 2.35, -1)])
    wall('x', Z0, XE, X1 + T, F, EAVE, ext(-1, PLANK), [win('x', Z0, 7.2, 0.8, 1.6, 2.3, -1)])
    # West, outside -x
    wall('z', X0, Z0 + T, 0, F, EAVE, ext(-1, PLANK), [door('z', X0, -1.8, 0.9, out=-1, leaf=(1, 1, '#5d4632'))])
    wall('z', X0, 0, 2.4, F, EAVE, ext(-1, YELLOW), [win('z', X0, 1.2, 0.7, 1.35, 2.2, -1)])
    wall('z', X0, 2.4, Z1 - T, F, EAVE, ext(-1, PLANK), [win('z', X0, 6.2, 1.4, 1.1, 2.4, -1)])
    # East, outside +x
    wall('z', X1, Z0 + T, 2.5, F, EAVE, ext(+1, PLANK), [win('z', X1, 0.3, 1.3, 1.25, 2.45, +1, kind='gblock')])
    wall('z', X1, 2.5, Z1 - T, F, EAVE, ext(+1, PLANK), [win('z', X1, 4.9, 0.9, 1.1, 2.4, +1), win('z', X1, 8.1, 0.9, 1.1, 2.4, +1)])

    # Partitions. x = XW: mudroom | kitchen, yellow bath | hall, bunk room | great room
    wall('z', XW, Z0 + T, -PT, F, CEIL, part(PLANK, TERRA), [door('z', XW, -2.0, 0.85, leaf=(-1, 1, '#7a4e2e'))], group='interior')
    wall('z', XW, -PT, 2.4, F, EAVE, part(YELLOW, CREAM), [door('z', XW, 1.2, 0.8, leaf=(1, -1, '#7a4e2e'))], group='interior')
    wall('z', XW, 2.4, Z1 - T, F, EAVE, part(PLANK, CREAM), [door('z', XW, 3.0, 0.8, leaf=(1, -1, '#7a4e2e'))], group='interior')
    # x = XE: kitchen | master bath, great room | master bath, great room | master bed
    wall('z', XE, Z0 + T, -PT, F, CEIL, part(TERRA, PLANK), group='interior')
    wall('z', XE, -PT, 2.5, F, EAVE, part(CREAM, PLANK), group='interior')
    wall('z', XE, 2.5, Z1 - T, F, EAVE, part(CREAM, PLANK), [door('z', XE, 4.0, 0.9, leaf=(1, 1, '#7a4e2e'))], group='interior')
    # west wing cross walls
    wall('x', 0, X0 + T, XW - PT, F, CEIL, part(PLANK, YELLOW), group='interior')
    wall('x', 2.4, X0 + T, XW - PT, F, CEIL, part(YELLOW, PLANK), group='interior')
    # east wing: bath | bed, closet, toilet room
    wall('x', 2.5, XE + PT, X1 - T, F, CEIL, part(PLANK, PLANK), [door('x', 2.5, 6.0, 0.85, leaf=(-1, -1, '#7a4e2e'))], group='interior')
    wall('x', -2.2, XE + PT, 6.6, F, CEIL, part(PLANK, PLANK), [door('x', -2.2, 5.6, 0.75, leaf=(1, 1, '#7a4e2e'))], group='interior')
    wall('z', 6.6, Z0 + T, -2.2 - PT, F, CEIL, part(PLANK, PLANK), group='interior')
    wall('z', 8.1, Z0 + T, -2.4 - PT, F, CEIL, part(PLANK, PLANK), group='interior')
    wall('x', -2.4, 8.1 + PT, X1 - T, F, CEIL, part(PLANK, PLANK), [door('x', -2.4, 8.75, 0.7, leaf=(1, 1, '#7a4e2e'))], group='interior')
    # kitchen | great room: a short wall by the hall, then a wide timber-framed opening
    wall('x', 0, XW + PT, XE - PT, F, EAVE, part(TERRA, CREAM), [(0.2, 7.0, F, 2.5)], group='interior')
    # the tiny hall's east wall
    wall('z', -4.2, PT, 3.6, F, CEIL, part(CREAM, CREAM), group='interior')


def gables():
    # Main roof gable ends, east and west, each with an attic window
    for x, out in ((X0, -1), (X1, +1)):
        hole = [(ZR - 0.45, 4.3), (ZR + 0.45, 4.3), (ZR + 0.45, 5.4), (ZR - 0.45, 5.4)]
        gable('z', x, Z0 - T, Z1 + T, EAVE, ZR, RIDGE, [(-T, T, BB)], [hole])
        WINDOWS.append(('z', x, ZR, 0.9, 4.3, 5.4, out, T, 'glass'))
    # Great room south gable: two tall triangle windows under the roof line, either side of the chimney
    tris = []
    for side in (-1, 1):
        sa = GX + side * 1.5          # inner edge (by the chimney)
        so = GX + side * (5.1 - 0.95)  # outer edge (by the eave)
        yb = EAVE + 0.25
        ya = EAVE + (5.1 - abs(sa - GX)) * M2 - 0.35
        yo = EAVE + (5.1 - abs(so - GX)) * M2 - 0.35
        tris.append([(so, yb), (sa, yb), (sa, ya), (so, yo)] if side < 0 else [(sa, yb), (so, yb), (so, yo), (sa, ya)])
    gable('x', Z1, XW - T, XE + T, EAVE, GX, RIDGE, ext(+1, PLANK), tris)
    for poly in tris:
        glass_poly(poly)
    # Its inner gable over the kitchen opening, and the north gable end over the kitchen
    gable('x', 0, XW + PT, XE - PT, EAVE, GX, RIDGE, part(PLANK, CREAM), group='interior')
    gable('x', Z0, XW - T, XE + T, EAVE, GX, RIDGE, [(-T, T, BB)],
          [[(GX - 0.5, 4.6), (GX + 0.5, 4.6), (GX, 5.5)]])
    glass_poly([(GX - 0.5, 4.6), (GX + 0.5, 4.6), (GX, 5.5)], z=Z0)
    # Workshop's north gable over the open bay
    gable('x', WING['z0'], WING['x0'] - 0.1, WING['x1'] + 0.1, EAVE, WGX, WRIDGE, [(-0.08, 0.08, BB)])


def glass_poly(poly, z=Z1):
    """Glass and a dark frame for a window cut in a gable (poly in (x, y) on the plane z)."""
    finish(prism(poly, 'xy', z - 0.01, z + 0.01), 'glass', '#a9c1cc', None, group='glass', rough=0.05, alpha=0.32, var=0)
    n = len(poly)
    for i in range(n):
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % n]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        nx, ny = -dy / L * 0.07, dx / L * 0.07
        for zz, (m, col, g) in ((z + 0.13, ('ext_trim', '#3e2c1f', 'shell')), (z - 0.13, ('in_trim', '#7a5434', 'interior'))):
            q = [(ax - nx, ay - ny), (bx - nx, by - ny), (bx + nx, by + ny), (ax + nx, ay + ny)]
            finish(prism(q, 'xy', zz - 0.03, zz + 0.03), m, col, 'wood', group=g)


def roof_profile(a0, apex, a1, eave_at, slope, y_base, thick):
    """Gable cross-section: eave edges at a0/a1, ridge at apex; underside meets y_base at the walls."""
    def y(a):
        return y_base + (eave_at - abs(a - apex)) * slope
    return [(a0, y(a0)), (apex, y(apex)), (a1, y(a1)), (a1, y(a1) + thick), (apex, y(apex) + thick), (a0, y(a0) + thick)]


def roof_pair(prof_fn, plane, t0, t1, ridge_axis, name):
    deck = prism(prof_fn(0.0, TD), plane, t0, t1, name + '_deck')
    skin = prism(prof_fn(TD, TS), plane, t0 - 0.03, t1 + 0.03, name + '_skin')
    return deck, skin


def roofs():
    half_main = ZR - Z0
    half_gr = GX - XW

    def main(off, th):
        p = roof_profile(Z0 - O - 0.03 * (off > 0), ZR, Z1 + O + 0.03 * (off > 0), half_main, M1, EAVE + off, th)
        return p

    def great(off, th):
        return roof_profile(XW - 0.5 - 0.03 * (off > 0), GX, XE + 0.5 + 0.03 * (off > 0), half_gr, M2, EAVE + off, th)

    def wing(off, th):
        h = WGX - WING['x0']
        return roof_profile(WING['x0'] - 0.45, WGX, WING['x1'] + 0.45, h, M3, EAVE + off, th)

    md, ms = roof_pair(main, 'zy', X0 - O, X1 + O, 'x', 'main')
    # Cut the main roof away inside the great room's roof, so the vault stays clear.
    for o in (md, ms):
        cut(o, [prism([(XW + 0.02, -1), (XE - 0.02, -1), (XE - 0.02, EAVE - 0.03), (GX, RIDGE - 0.03), (XW + 0.02, EAVE - 0.03)],
                      'xy', Z0 - 3, Z1 + 3, 'cutter')])
    gd, gs = roof_pair(great, 'xy', Z0 - O, PORCH + 0.1, 'z', 'great')
    wd, ws = roof_pair(wing, 'xy', WING['z0'] - 0.5, -1.2, 'z', 'wing')
    for d in (md, gd, wd):
        finish(d, 'ext_soffit', '#6d4a2e', 'wood')
    finish(ms, 'roof_metal', ROOF_COLOUR, 'seam', roof='x')
    finish(gs, 'roof_metal', ROOF_COLOUR, 'seam', roof='z')
    finish(ws, 'roof_metal', ROOF_COLOUR, 'seam', roof='z')

    # Colliders: each roof slope as one tilted slab (main roof only outside the great room's span).
    def slab(ax, a0, a1, s0, s1, y0, y1, along0, along1):
        """A slope from (s0, y0) to (s1, y1) across, spanning along0..along1 along the ridge axis."""
        L = math.hypot(s1 - s0, y1 - y0)
        ang = math.atan2(y1 - y0, s1 - s0)
        cs, cy = (s0 + s1) / 2, (y0 + y1) / 2 + TD / 2
        ca = (along0 + along1) / 2
        if ax == 'x':   # ridge along x: slope across z, rotate about x
            B.COLLIDERS.append([round(v, 3) for v in (ca, cy, cs, (along1 - along0) / 2, 0.12, L / 2, -ang, 0, 0)])
        else:           # ridge along z: slope across x, rotate about z
            B.COLLIDERS.append([round(v, 3) for v in (cs, cy, ca, L / 2, 0.12, (along1 - along0) / 2, 0, 0, ang)])
    ye = EAVE - O * M1
    for a0, a1 in ((X0 - O, XW), (XE, X1 + O)):
        slab('x', None, None, Z0 - O, ZR, ye, RIDGE, a0, a1)
        slab('x', None, None, ZR, Z1 + O, RIDGE, ye, a0, a1)
    yg = EAVE - 0.5 * M2
    slab('z', None, None, XW - 0.5, GX, yg, RIDGE, Z0 - O, PORCH + 0.1)
    slab('z', None, None, GX, XE + 0.5, RIDGE, yg, Z0 - O, PORCH + 0.1)
    yw = EAVE - 0.45 * M3
    slab('z', None, None, WING['x0'] - 0.45, WGX, yw, WRIDGE, WING['z0'] - 0.5, -1.2)
    slab('z', None, None, WGX, WING['x1'] + 0.45, WRIDGE, yw, WING['z0'] - 0.5, -1.2)

    # Dormers on the main roof's south slope, over the bunk room and the master bedroom.
    for dx in (-7.1, 7.05):
        zf = 8.0
        yb = EAVE + (Z1 - zf) * M1 - 0.25
        ye_d, hw = 5.45, 0.85
        yr = ye_d + hw * 1.0
        z_back = Z1 - (yr + 0.3 - EAVE) / M1
        wall('x', zf, dx - hw, dx + hw, yb, ye_d, [(-0.07, 0.07, BB)], [win('x', zf, dx, 0.8, 4.6, 5.25, +1)], solid=False)
        WINDOWS[-1] = ('x', zf, dx, 0.8, 4.6, 5.25, +1, 0.07, 'glass')
        gable('x', zf, dx - hw, dx + hw, ye_d, dx, yr, [(-0.07, 0.07, BB)], solid=False)
        for sx in (dx - hw - 0.06, dx + hw + 0.06):
            finish(box((sx - 0.06, yb - 0.4, z_back), (sx + 0.06, ye_d, zf + 0.07)), 'ext_bb', '#6b4d34', 'batten')

        def dprof(off, th, dx=dx, hw=hw):
            return roof_profile(dx - hw - 0.25, dx, dx + hw + 0.25, hw, 1.0, ye_d + off, th)
        d, s = roof_pair(dprof, 'xy', z_back, zf + 0.35, 'z', 'dormer')
        finish(d, 'ext_soffit', '#6d4a2e', 'wood')
        finish(s, 'roof_metal', ROOF_COLOUR, 'seam', roof='z')

    # Stovepipe from the fireplace, through the great room roof near the south gable.
    finish(cyl((GX, EAVE + 5.1 * M2 - 1.0, 8.9), (GX, RIDGE + 1.1, 8.9), 0.17, 12), 'ext_flue', '#2b2a28', 'metal')
    finish(cyl((GX, RIDGE + 1.1, 8.9), (GX, RIDGE + 1.25, 8.9), 0.28, 12), 'ext_flue', '#2b2a28', 'metal')


def log_corners():
    """Crossed log ends sticking out at the four outside corners (alternate courses)."""
    for cx, cz, sx, sz in ((X0, Z0, -1, -1), (X1, Z0, 1, -1), (X0, Z1, -1, 1), (X1, Z1, 1, 1)):
        y = F + 0.1
        k = 0
        while y < EAVE - 0.05:
            if k % 2 == 0:
                o = cyl((cx - sx * T, y, cz), (cx + sx * (T + 0.32), y, cz), 0.1, 8)
            else:
                o = cyl((cx, y, cz - sz * T), (cx, y, cz + sz * (T + 0.32)), 0.1, 8)
            finish(o, 'ext_logs', '#9a5527', 'logs')
            y += 0.2
            k += 1


def floors():
    # Slab under the house (its edge shows as the foundation), and the workshop slab.
    finish(box((X0 - T - 0.08, -0.8, Z0 - T - 0.08), (X1 + T + 0.08, F, Z1 + T + 0.08)), 'in_concrete', '#9b968c', 'concrete', group='interior')
    collide((X0 - T, -0.8, Z0 - T), (X1 + T, F, Z1 + T))
    w = WING
    finish(box((w['x0'] - 0.25, -0.8, w['z0'] - 0.25), (w['x1'] + 0.25, F - 0.06, Z0 - T - 0.08)), 'ext_concrete', '#a8a49b', 'concrete')
    collide((w['x0'] - 0.25, -0.8, w['z0'] - 0.25), (w['x1'] + 0.25, F - 0.06, Z0 - T))
    # Ceilings (dark planks) over the wings, the kitchen and the hall
    for lo, hi in (((X0 + T, CEIL, Z0 + T), (XW - PT, CEIL + 0.08, Z1 - T)),
                   ((XW + PT, CEIL, Z0 + T), (XE - PT, CEIL + 0.08, -PT)),
                   ((XE + PT, CEIL, Z0 + T), (X1 - T, CEIL + 0.08, Z1 - T)),
                   ((XW + PT, CEIL, PT), (-4.2 - PT, CEIL + 0.08, 3.6))):
        finish(box(lo, hi), 'in_ceiling', '#4a3222', 'planks', group='interior')
        collide(lo, hi)


def porch_and_wing():
    # The great room's open gable porch: square dark posts with knee braces, a tie beam and two collar
    # ties in an open truss at the front and halfway back, rafters under the roof (photo 00).
    zf = PORCH - 0.25
    for x in (XW - 0.1, XE + 0.1):
        post(x, zf, EAVE - 0.3)
        brace_pair('x', x, zf, EAVE - 0.3, -1 if x > GX else 1)
    for z in (zf, (Z1 + T + zf) / 2):
        truss(z)
    for x in (XW - 0.1, XE + 0.1):
        timber((x - 0.12, EAVE - 0.3, Z1 + T), (x + 0.12, EAVE - 0.05, PORCH), 'z')
        brace_pair('z', x, zf, EAVE - 0.3, -1)
    finish(box((XW - 0.6, -0.35, Z1 + T), (XE + 0.6, 0.15, PORCH + 0.1)), 'ext_concrete', '#a8a49b', 'concrete')
    collide((XW - 0.6, -0.35, Z1 + T), (XE + 0.6, 0.15, PORCH + 0.1))
    # A bench by the front door
    wood((-3.4, 0.25, Z1 + T + 0.1), (-2.0, 0.7, Z1 + T + 0.5), '#5d4030', 'ext_deck', group='shell')
    # Workshop: posts, beams, bench and shelves
    w = WING
    for x in (w['x0'], w['x1']):
        for z in (w['z0'] + 0.15, (w['z0'] + Z0) / 2, Z0 - T - 0.15):
            finish(box((x - 0.1, F - 0.06, z - 0.1), (x + 0.1, EAVE - 0.05, z + 0.1)), 'ext_timber', TIMBER, 'wood')
            collide((x - 0.12, F, z - 0.12), (x + 0.12, EAVE, z + 0.12))
        finish(box((x - 0.12, EAVE - 0.3, w['z0'] - 0.1), (x + 0.12, EAVE, Z0 - T)), 'ext_timber', TIMBER, 'wood')
    wood((w['x0'] + 0.15, F - 0.06, -10.7), (w['x0'] + 0.85, F + 0.85, -8.2), '#7d6142', 'in_wood', group='shell', solid=True)
    wood((w['x0'] + 0.1, F + 0.85, -10.75), (w['x0'] + 0.9, F + 0.9, -8.15), '#9a7a52', 'in_wood', group='shell')
    for y in (F + 0.1, F + 0.8, F + 1.5, F + 2.1):
        wood((w['x0'] + 0.15, y, -7.6), (w['x0'] + 0.6, y + 0.04, -5.4), '#8a6c48', 'in_wood', group='shell')
    for z in (-7.6, -5.44):
        wood((w['x0'] + 0.15, F - 0.06, z), (w['x0'] + 0.2, F + 2.15, z + 0.04), '#6d5236', 'in_wood', group='shell')
    collide((w['x0'] + 0.15, F, -7.6), (w['x0'] + 0.6, F + 2.15, -5.4))
    # a few bins and cans on the shelves
    for i, (z, y, c) in enumerate(((-7.2, F + 0.84, '#2f5fa8'), (-6.5, F + 0.84, '#c8402e'), (-5.9, F + 1.54, '#3d7b3a'), (-7.0, F + 1.54, '#d8b23a'))):
        plain((w['x0'] + 0.2, y, z), (w['x0'] + 0.55, y + 0.3, z + 0.45), 'in_plastic', c, group='shell')
    # sawhorses
    for z in (-9.6, -8.6):
        for x0 in (-4.6, -3.0):
            wood((x0, F + 0.7, z), (x0 + 1.0, F + 0.8, z + 0.09), '#b08a5a', 'in_wood', group='shell')
            for dx in (0.05, 0.85):
                wood((x0 + dx, F - 0.06, z - 0.1), (x0 + dx + 0.06, F + 0.7, z + 0.19), '#b08a5a', 'in_wood', group='shell')


def timber(lo, hi, along):
    o = box(lo, hi)
    B.bevel(o, 0.012)
    finish(o, 'ext_timber', TIMBER, 'wood')
    return o


def post(x, z, top, w=0.2):
    timber((x - w / 2, 0.1, z - w / 2), (x + w / 2, top, z + w / 2), 'y')
    collide((x - w / 2, 0.1, z - w / 2), (x + w / 2, top, z + w / 2))


def brace_pair(axis, x, z, top, side=0):
    """Knee braces from a post up to the beam: along `axis`, both ways (side 0) or one way (+1/-1)."""
    for s in ((-1, 1) if side == 0 else (side,)):
        a = (0.0, top - 0.65)
        b = (s * 0.65, top - 0.02)
        if axis == 'x':
            o = B.strut((x + a[0], a[1]), (x + b[0], b[1]), 0.12, z - 0.06, z + 0.06, plane='xy')
        else:
            o = B.strut((z + a[0], a[1]), (z + b[0], b[1]), 0.12, x - 0.06, x + 0.06, plane='zy')
        finish(o, 'ext_timber', TIMBER, 'wood')


def truss(z):
    """An open timber truss under the great room roof at z: rafters, a tie beam and two collar ties."""
    def yu(x):
        return EAVE + (5.1 + 0.5 - abs(x - GX)) * M2 - 0.5 * M2
    for s in (-1, 1):
        xo = GX + s * 5.25
        o = B.strut((xo, EAVE - 0.1 - 0.15 * M2 - 0.12), (GX, RIDGE - 0.14), 0.24, z - 0.1, z + 0.1)
        finish(o, 'ext_timber', TIMBER, 'wood')
    timber((XW - 0.2, EAVE - 0.3, z - 0.11), (XE + 0.2, EAVE - 0.02, z + 0.11), 'x')
    for y in (4.75, 6.25):
        half = (RIDGE - 0.3 - y) / M2 + 0.05
        timber((GX - half, y - 0.12, z - 0.09), (GX + half, y + 0.12, z + 0.09), 'x')


def shed_roof(axis, wall_at, out, a0, a1, top, depth, slope):
    """A porch roof against a wall: axis 'z' = roof runs along z on the wall x = wall_at (falls toward
    +x * out); 'x' = runs along x on the wall z = wall_at. Deck (soffit) and metal skin."""
    run = depth + 0.3
    for name, off, th, m, c, surf in (('deck', 0.0, 0.09, 'ext_soffit', '#5a3e28', 'wood'), ('skin', 0.09, 0.03, 'roof_metal', ROOF_COLOUR, 'seam')):
        prof = [(0.0, top + off), (run, top + off - run * slope), (run, top + off + th - run * slope), (0.0, top + off + th)]
        prof = [(wall_at + out * u, y) for u, y in prof]
        if axis == 'z':
            o = prism(prof, 'xy', a0, a1)
            finish(o, m, c, surf, roof='z')
        else:
            o = prism(prof, 'zy', a0, a1)
            finish(o, m, c, surf, roof='x')
    L = math.hypot(run, run * slope)
    ang = math.atan(slope)
    cu, cy = wall_at + out * run / 2, top - run * slope / 2 + 0.06
    if axis == 'z':
        B.COLLIDERS.append([round(v, 3) for v in (cu, cy, (a0 + a1) / 2, L / 2, 0.08, (a1 - a0) / 2, 0, 0, -ang * out)])
    else:
        B.COLLIDERS.append([round(v, 3) for v in ((a0 + a1) / 2, cy, cu, (a1 - a0) / 2, 0.08, L / 2, ang * out, 0, 0)])


def wraparound():
    """The covered porch round the east end and along the south of both wings (photos 01, 02, 06-09):
    concrete slab, square dark posts with knee braces, a low metal shed roof tucked under the main eave."""
    top, slope = 2.56, 0.13
    xo = X1 + T + PD          # east porch outer edge
    zo = Z1 + T + PD          # south porch outer edge
    # slabs
    for lo, hi in (((X1 + T, -0.35, Z0 - T - 0.3), (xo, 0.15, zo)),
                   ((XE, -0.35, Z1 + T), (X1 + T, 0.15, zo)),
                   ((X0 - T - 0.3, -0.35, Z1 + T), (XW, 0.15, zo))):
        finish(box(lo, hi), 'ext_concrete', '#a8a49b', 'concrete')
        collide(lo, hi)
    # roofs: east along z (falls +x), south runs along x (fall +z); they meet in a hip at the corner
    shed_roof('z', X1 + T, +1, Z0 - T - 0.6, zo + 0.3, top, PD, slope)
    shed_roof('x', Z1 + T, +1, XE + 0.3, xo + 0.3, top, PD, slope)
    shed_roof('x', Z1 + T, +1, X0 - T - 0.6, XW - 0.3, top, PD, slope)
    beam_y = top - PD * slope - 0.05
    # east posts and beam
    zs = [Z0 - T + 0.1 + i * ((zo - 0.15) - (Z0 - T + 0.1)) / 5 for i in range(6)]
    for z in zs:
        post(xo - 0.15, z, beam_y)
        brace_pair('z', xo - 0.15, z, beam_y, 0 if 0 < zs.index(z) < 5 else (1 if z == zs[0] else -1))
    timber((xo - 0.27, beam_y, Z0 - T), (xo - 0.03, beam_y + 0.22, zo), 'z')
    # south posts and beams, east wing and west wing
    xw = X0 - T - PD          # west porch outer edge
    zn = Z0 - T - PD          # north porch outer edge
    for xa, xb in ((XE + 0.4, xo - 0.15), (xw + 0.15, XW - 0.45)):
        n = max(2, round((xb - xa) / 2.8))
        xs = [xa + i * (xb - xa) / n for i in range(n + 1)]
        for i, x in enumerate(xs):
            if abs(x - (xo - 0.15)) > 0.01 and abs(x - (xw + 0.15)) > 0.01:
                post(x, zo - 0.15, beam_y)
            brace_pair('x', x, zo - 0.15, beam_y, 0 if 0 < i < n else (1 if i == 0 else -1))
        timber((xa - 0.12, beam_y, zo - 0.27), (xb + 0.12, beam_y + 0.22, zo - 0.03), 'x')
    # west end (photo 09, the board-and-batten gable over the long porch): full length
    finish(box((xw, -0.35, zn), (X0 - T, 0.15, zo)), 'ext_concrete', '#a8a49b', 'concrete')
    collide((xw, -0.35, zn), (X0 - T, 0.15, zo))
    shed_roof('z', X0 - T, -1, Z0 - T - 0.6, zo + 0.3, top, PD, slope)
    zs = [Z0 - T + 0.1 + i * ((zo - 0.15) - (Z0 - T + 0.1)) / 5 for i in range(6)]
    for i, z in enumerate(zs):
        post(xw + 0.15, z, beam_y)
        brace_pair('z', xw + 0.15, z, beam_y, 0 if 0 < i < 5 else (1 if i == 0 else -1))
    timber((xw + 0.03, beam_y, Z0 - T), (xw + 0.27, beam_y + 0.22, zo), 'z')
    # north side east of the covered garage, with the double glass front door (photo 10)
    xa = WING['x1'] + 0.35
    finish(box((xa - 0.2, -0.35, zn), (xo, 0.15, Z0 - T)), 'ext_concrete', '#a8a49b', 'concrete')
    collide((xa - 0.2, -0.35, zn), (xo, 0.15, Z0 - T))
    shed_roof('x', Z0 - T, -1, xa - 0.3, xo + 0.3, top, PD, slope)
    xb = xo - 0.15
    n = max(2, round((xb - xa) / 2.8))
    for i in range(n + 1):
        x = xa + i * (xb - xa) / n
        if i < n:
            post(x, zn + 0.15, beam_y)
        brace_pair('x', x, zn + 0.15, beam_y, 0 if 0 < i < n else (1 if i == 0 else -1))
    timber((xa - 0.12, beam_y, zn + 0.03), (xb + 0.12, beam_y + 0.22, zn + 0.27), 'x')


def garage_walls():
    """The covered garage on the north (photos 09, 10): weathered grey boards on its east side, silver
    ribbed steel on the west, open to the north for the vehicles."""
    w = WING
    for x, m, c, surf in ((w['x1'], 'ext_greyboard', '#a39d92', 'batten'), (w['x0'], 'ext_steel', '#c9cbcb', 'rib')):
        lo, hi = (x - 0.06, F - 0.06, w['z0'] + 0.3), (x + 0.06, EAVE - 0.02, Z0 - T)
        finish(box(lo, hi), m, c, surf)
        collide(lo, hi)


def great_room_vault():
    def yu(x):
        return EAVE + (5.1 - abs(x - GX)) * M2
    za, zb = PT, Z1 - T
    xa, xb = XW + PT, XE - PT
    batt = [(xa, yu(xa) - 0.02), (GX, RIDGE - 0.02), (xb, yu(xb) - 0.02), (xb, yu(xb) - 0.06), (GX, RIDGE - 0.06), (xa, yu(xa) - 0.06)]
    finish(prism(batt, 'xy', za, zb), 'in_batt', '#e6d6a3', 'batt', group='interior', roof='z')
    z = 0.35
    while z < zb:
        for side in (-1, 1):
            xo = xa if side < 0 else xb
            q = [(xo, yu(xo) - 0.06), (GX, RIDGE - 0.06), (GX, RIDGE - 0.28), (xo, yu(xo) - 0.28)]
            finish(prism(q, 'xy', z - 0.045, z + 0.045), 'in_beam', '#6b4a2e', 'wood', group='interior')
        z += 0.61
    finish(box((GX - 0.13, RIDGE - 0.6, za), (GX + 0.13, RIDGE - 0.06, zb)), 'in_beam', '#5a3d25', 'wood', group='interior')
    # Two log collar ties across the vault
    yt = 5.5
    half = 5.1 - (yt + 0.3 - EAVE) / M2
    for z in (3.4, 6.8):
        finish(cyl((GX - half, yt, z), (GX + half, yt, z), 0.13, 10), 'in_beam', '#5a3d25', 'wood', group='interior')
    # Timber header and posts round the kitchen opening
    finish(box((-3.42, 2.5, -0.13), (3.82, 2.82, 0.13)), 'in_beam', '#4f3420', 'wood', group='interior')
    for x in (-3.42, 3.58):
        finish(box((x, F, -0.12), (x + 0.24, 2.5, 0.12)), 'in_beam', '#4f3420', 'wood', group='interior')
    # Chandelier (antler-ish ring) over the couch
    finish(cyl((GX, 4.2, 6.0), (GX, 6.9, 6.0), 0.015, 6), 'in_black', '#1d1a17', None, group='interior')
    finish(cyl((GX, 4.15, 6.0), (GX, 4.25, 6.0), 0.45, 14), 'in_black', '#2a2520', None, group='interior')
    for k in range(6):
        a = k * math.pi / 3
        finish(new_obj('bulb', uv_sphere((GX + math.cos(a) * 0.45, 4.33, 6.0 + math.sin(a) * 0.45), 0.06, 8, 6)), 'in_lamp', '#ffd9a0', None, group='interior', var=0)


# ---------------------------------------------------------------- furniture
def chair(x, z, face):
    """Ladder-back chair with a rush seat; face = direction it looks, radians (0 = +z)."""
    c, s = math.cos(face), math.sin(face)

    def L(u, w):  # local (u across, w forward) -> world x, z
        return x + u * c + w * s, z - u * s + w * c
    parts = []
    for u, w, h in ((-0.2, 0.2, 0.46), (0.2, 0.2, 0.46), (-0.2, -0.2, 1.05), (0.2, -0.2, 1.05)):
        px, pz = L(u, w)
        parts.append(finish(cyl((px, F, pz), (px, F + h, pz), 0.02, 6), 'in_wood', '#5a3c26', 'wood', group='interior'))
    px, pz = L(0, 0)
    seat = finish(cyl((px, F + 0.44, pz), (px, F + 0.48, pz), 0.24, 8), 'in_fabric', '#b59a62', None, group='interior')
    for y in (0.7, 0.85, 1.0):
        a, b = L(-0.2, -0.2), L(0.2, -0.2)
        finish(cyl((a[0], F + y, a[1]), (b[0], F + y, b[1]), 0.025, 6), 'in_wood', '#5a3c26', 'wood', group='interior')


def quilt(base, alt, stripe):
    a, b = hexc(base), hexc(alt)

    def fn(p, n):
        k = (math.floor(p.x / stripe) + math.floor(p.z / stripe)) % 2
        return mix(a, b, 0.6 * k + 0.2 * (math.floor(p.x / (stripe / 3)) % 2))
    return fn


def rug_pattern(field, border, motif):
    f, bo, mo = hexc(field), hexc(border), hexc(motif)

    def fn(p, n):
        return mo if (math.sin(p.x * 9) * math.sin(p.z * 9)) > 0.75 else f
    return fn, bo


def rug(x0, z0, x1, z1, field='#8a2c24', border='#283a5a', motif='#d9b45a'):
    fn, bo = rug_pattern(field, border, motif)
    finish(box((x0, F, z0), (x1, F + 0.012, z1)), 'in_rug', border, None, group='interior')
    finish(box((x0 + 0.15, F + 0.012, z0 + 0.15), (x1 - 0.15, F + 0.018, z1 - 0.15)), 'in_rug', fn, None, group='interior')


def furniture():
    # --- great room: fireplace + TV on the south gable wall
    zf = Z1 - T
    finish(box((-1.6, F, 9.2), (0.8, 6.7, zf)), 'in_stone', '#9a8f7e', 'stone', group='interior')
    collide((-1.6, F, 9.2), (0.8, 6.7, zf))
    finish(box((-1.9, F, 8.6), (1.1, F + 0.32, 9.2)), 'in_stone', '#8d8273', 'stone', group='interior')
    collide((-1.9, F, 8.6), (1.1, F + 0.32, 9.2))
    plain((-0.95, F + 0.32, 9.15), (0.15, F + 1.1, 9.21), 'in_black', '#161311')
    plain((-0.75, F + 0.36, 9.13), (-0.05, F + 0.56, 9.16), 'in_fire', '#ff8a2a', var=0)
    wood((-1.75, 1.55, 8.98), (0.95, 1.72, 9.25), '#4f3420')
    plain((-1.1, 2.05, 9.13), (0.3, 2.85, 9.2), 'in_black', '#121212')
    plain((-1.04, 2.1, 9.12), (0.24, 2.8, 9.13), 'in_screen', '#3a5d8a', var=0)
    for k, colr in enumerate(('#b22d2d', '#2d6b3a', '#b22d2d', '#e8e2d0')):  # stockings
        x = -1.45 + k * 0.6
        plain((x, 1.15, 8.95), (x + 0.16, 1.55, 8.99), 'in_fabric', colr)
    # couch facing the fire (three seat and three back cushions), recliner, armchair, coffee table, rugs
    leather = '#5b3a26'
    plain((-1.55, F, 5.55), (0.75, F + 0.25, 6.5), 'in_leather', '#4a2e1e', solid=True, bev=0.03)
    collide((-1.55, F, 5.55), (0.75, F + 0.95, 5.85))
    for k in range(3):
        x0 = -1.35 + k * 0.63
        plain((x0, F + 0.25, 5.85), (x0 + 0.62, F + 0.47, 6.48), 'in_leather', leather, bev=0.06)
        plain((x0, F + 0.3, 5.56), (x0 + 0.62, F + 0.98, 5.86), 'in_leather', leather, bev=0.08)
    for x in (-1.55, 0.55):
        plain((x, F, 5.55), (x + 0.2, F + 0.68, 6.5), 'in_leather', '#563622', bev=0.07)
    for x0, z0, col in ((-3.9, 6.6, '#6a4630'), (2.2, 6.8, '#3f6f6b')):
        collide((x0, F, z0), (x0 + 0.9, F + 0.5, z0 + 0.9))
        plain((x0, F, z0), (x0 + 0.9, F + 0.25, z0 + 0.9), 'in_leather', col, bev=0.03)
        plain((x0 + 0.15, F + 0.25, z0 + 0.25), (x0 + 0.75, F + 0.48, z0 + 0.88), 'in_leather', col, bev=0.06)
        plain((x0 + 0.1, F + 0.2, z0), (x0 + 0.8, F + 1.05, z0 + 0.26), 'in_leather', col, bev=0.08)
        for ax in (x0, x0 + 0.75):
            plain((ax, F + 0.1, z0 + 0.05), (ax + 0.15, F + 0.66, z0 + 0.9), 'in_leather', col, bev=0.06)
    wood((-1.0, F, 7.0), (0.2, F + 0.42, 7.6), '#5a3d25', solid=True)
    rug(-2.3, 6.2, 1.5, 8.5)
    rug(0.9, 0.9, 3.7, 3.3, field='#5c2a20', border='#1f3346')
    # round pedestal table with four chairs (north end of the great room, by the kitchen)
    tx, tz = 2.3, 2.1
    finish(cyl((tx, F, tz), (tx, F + 0.05, tz), 0.38, 14), 'in_wood', '#5a3d25', 'wood', group='interior')
    finish(cyl((tx, F, tz), (tx, F + 0.72, tz), 0.11, 10), 'in_wood', '#5a3d25', 'wood', group='interior')
    finish(cyl((tx, F + 0.72, tz), (tx, F + 0.77, tz), 0.62, 20), 'in_wood', '#6b4a2e', 'wood', group='interior')
    collide((tx - 0.6, F, tz - 0.6), (tx + 0.6, F + 0.77, tz + 0.6))
    for k in range(4):
        a = k * math.pi / 2 + 0.4
        chair(tx + math.sin(a) * 0.9, tz + math.cos(a) * 0.9, a + math.pi)
    # the kids' indoor trampoline (blue net) and the Christmas tree
    kx, kz = 3.2, 4.9
    finish(cyl((kx, F, kz), (kx, F + 0.28, kz), 0.75, 18), 'in_plastic', '#2b56b8', None, group='interior')
    finish(cyl((kx, F + 0.28, kz), (kx, F + 0.3, kz), 0.62, 18), 'in_black', '#1b1b1d', None, group='interior')
    for k in range(6):
        a = k * math.pi / 3
        px, pz = kx + math.cos(a) * 0.72, kz + math.sin(a) * 0.72
        finish(cyl((px, F + 0.28, pz), (px, F + 1.55, pz), 0.025, 6), 'in_plastic', '#2b56b8', None, group='interior')
    finish(cyl((kx, F + 1.25, kz), (kx, F + 1.5, kz), 0.72, 18, ), 'in_net', '#1e2f5c', None, group='interior', alpha=0.35, var=0)
    collide((kx - 0.75, F, kz - 0.75), (kx + 0.75, F + 1.55, kz + 0.75))
    tree()
    # --- kitchen (north wall run, fridge, pantry, island)
    zk = Z0 + T
    olive = '#6b6e45'
    wood((-0.95, F, zk), (XE - PT, F + 0.88, zk + 0.62), olive, 'in_olive', solid=True)
    plain((-0.97, F + 0.88, zk), (XE - PT, F + 0.93, zk + 0.66), 'in_counter', '#2e2b28')
    plain((1.1, F + 0.885, zk + 0.1), (1.9, F + 0.935, zk + 0.5), 'in_steel', '#bfc3c6')
    plain((3.0, F + 0.05, zk + 0.6), (3.76, F + 0.85, zk + 0.64), 'in_steel', '#c9cbcc')
    plain((3.0, F + 0.93, zk + 0.05), (3.76, F + 0.95, zk + 0.6), 'in_black', '#1a1918')
    for x0, x1 in ((-0.95, 0.7), (2.3, XE - PT)):
        wood((x0, 1.65, zk), (x1, 2.55, zk + 0.36), olive, 'in_olive')
    plain((-1.95, F, zk), (-1.0, F + 1.8, zk + 0.75), 'in_steel', '#c9cbcc', solid=True)
    plain((-1.49, F + 0.9, zk + 0.75), (-1.46, F + 1.5, zk + 0.79), 'in_black', '#222222')
    wood((XW + PT, F, zk), (XW + PT + 0.6, F + 2.3, -2.6), olive, 'in_olive', solid=True)
    wood((-0.2, F, -2.3), (1.8, F + 0.88, -1.4), '#5a3a22', solid=True)
    wood((-0.3, F + 0.88, -2.4), (1.9, F + 0.94, -1.3), '#b48a5a')
    for x in (-3.5, -1.5, 0.5, 2.5):
        for z in (-3.0, -1.2):
            plain((x - 0.07, CEIL - 0.006, z - 0.07), (x + 0.07, CEIL, z + 0.07), 'in_lamp', '#fff1d6', var=0)
    finish(cyl((0.8, CEIL, -1.85), (0.8, 2.1, -1.85), 0.01, 4), 'in_black', '#1d1a17', None, group='interior')
    finish(cyl((0.8, 1.9, -1.85), (0.8, 2.1, -1.85), 0.18, 12), 'in_lamp', '#ffe2b0', None, group='interior', var=0)
    rug(-2.6, -2.0, -1.9, -0.6, field='#9c3a2c', border='#e8dcc8')
    # --- mudroom: stacked washer/dryer, cabinet + sink, bench
    for y0 in (F, F + 0.88):
        plain((X0 + T, y0, -0.82), (X0 + T + 0.68, y0 + 0.86, -0.12), 'in_white', '#eceae4', solid=y0 == F)
        finish(cyl((X0 + T + 0.68, y0 + 0.43, -0.47), (X0 + T + 0.7, y0 + 0.43, -0.47), 0.22, 14), 'in_black', '#30383d', None, group='interior')
    wood((-6.45, F, zk), (XW - PT, F + 0.88, zk + 0.6), olive, 'in_olive', solid=True)
    plain((-6.47, F + 0.88, zk), (XW - PT, F + 0.93, zk + 0.63), 'in_counter', '#2e2b28')
    wood((-6.45, 1.65, zk), (XW - PT, 2.5, zk + 0.35), olive, 'in_olive')
    wood((-8.5, F, -3.9), (-7.6, F + 0.45, -3.5), '#6b4a2e')
    # --- yellow bath: clawfoot tub, vanity, toilet
    tub = new_obj('tub', uv_sphere((-7.6, F + 0.42, 0.5), 1.0, 16, 10, (0.78, 0.3, 0.36)))
    finish(tub, 'in_white', '#f1efe8', None, group='interior', rough=0.2)
    plain((-8.36, F + 0.66, 0.2), (-6.84, F + 0.7, 0.8), 'in_white', '#f7f5ef')
    collide((-8.4, F, 0.12), (-6.8, F + 0.7, 0.88))
    wood((-7.9, F, 1.86), (-6.9, F + 0.84, 2.4 - PT), '#ddd3b2', solid=True)
    plain((-7.65, F + 0.84, 1.95), (-7.15, F + 0.9, 2.25), 'in_white', '#f1efe8')
    toilet(-8.3, 1.95, 'x')
    # --- bunk room: white bunk bed along the west wall, trunk, dresser, toy box
    bx0, bx1, bz0, bz1 = X0 + T + 0.02, X0 + T + 1.02, 7.4, 9.5
    for x in (bx0, bx1 - 0.06):
        for z in (bz0, bz1 - 0.06):
            plain((x, F, z), (x + 0.06, F + 1.75, z + 0.06), 'in_white', '#f2f0ea')
    for y in (F + 0.3, F + 1.35):
        plain((bx0, y, bz0), (bx1, y + 0.08, bz1), 'in_white', '#f2f0ea')
        plain((bx0 + 0.04, y + 0.08, bz0 + 0.04), (bx1 - 0.04, y + 0.26, bz1 - 0.04), 'in_fabric', '#f4f1ea', bev=0.05)
        plain((bx0 + 0.05, y + 0.26, bz0 + 0.5), (bx1 - 0.05, y + 0.3, bz1 - 0.05), 'in_fabric', quilt('#3d6fa8', '#e8e2d0', 0.3))
        plain((bx0 + 0.1, y + 0.26, bz1 - 0.45), (bx1 - 0.1, y + 0.36, bz1 - 0.1), 'in_fabric', '#ffffff', bev=0.04)
    for y in (F + 1.62,):
        plain((bx0, y, bz0), (bx1, y + 0.05, bz0 + 0.04), 'in_white', '#f2f0ea')
        plain((bx0, y, bz1 - 0.04), (bx1, y + 0.05, bz1), 'in_white', '#f2f0ea')
    collide((bx0, F, bz0), (bx1, F + 1.75, bz1))
    wood((X0 + T + 0.1, F, 6.75), (X0 + T + 0.95, F + 0.55, 7.3), '#4b3626', solid=True)
    wood((XW - PT - 0.5, F, 4.6), (XW - PT, F + 1.1, 5.6), '#7d5a3a', solid=True)
    plain((-7.6, F, 3.0), (-6.8, F + 0.4, 3.5), 'in_plastic', '#e0b020', solid=True)
    rug(-8.2, 4.0, -6.1, 6.8, field='#2f5d7a', border='#c9b07a')
    # --- master bedroom: bed against the east wall between its windows, nightstands, dresser, armoire
    mx = X1 - T
    wood((mx - 0.08, F, 5.6), (mx, F + 1.35, 7.4), '#4a3020')
    wood((mx - 2.15, F, 5.7), (mx - 0.08, F + 0.42, 7.3), '#5a3d25', solid=True)
    plain((mx - 2.1, F + 0.42, 5.75), (mx - 0.1, F + 0.62, 7.25), 'in_fabric', '#ece6da', bev=0.06)
    plain((mx - 2.15, F + 0.55, 5.68), (mx - 0.55, F + 0.66, 7.32), 'in_fabric', quilt('#2f4a5e', '#7b8f73', 0.25), bev=0.04)
    for z0 in (5.85, 6.6):
        plain((mx - 0.5, F + 0.62, z0), (mx - 0.12, F + 0.75, z0 + 0.55), 'in_fabric', '#ffffff', bev=0.05)
    for z0 in (5.1, 7.45):
        wood((mx - 0.5, F, z0), (mx - 0.02, F + 0.6, z0 + 0.45), '#6a4428', solid=True)
        plain((mx - 0.35, F + 0.6, z0 + 0.15), (mx - 0.2, F + 0.95, z0 + 0.3), 'in_lamp', '#ffe2b0', var=0)
    wood((5.0, F, Z1 - T - 0.5), (6.1, F + 1.0, Z1 - T), '#7a4e2e', solid=True)
    wood((7.6, F, 2.5 + PT), (8.7, F + 2.0, 3.15), '#6a4428', solid=True)
    deer((XE + PT, 2.0, 7.0))
    rug(5.4, 5.6, 6.9, 7.4, field='#7a6a48', border='#3c2a1c')
    # --- master bath: jetted tub under the glass block, cherry vanity, closet with safe, toilet room
    wood((7.9, F, -0.45), (X1 - T, F + 0.58, 1.05), '#7a3e24', 'in_cherry', solid=True)
    plain((8.0, F + 0.58, -0.35), (X1 - T - 0.08, F + 0.6, 0.95), 'in_white', '#f1efe8')
    vx = XE + PT
    wood((vx, F, -1.9), (vx + 0.6, F + 0.88, 0.8), '#7a3e24', 'in_cherry', solid=True)
    plain((vx, F + 0.88, -1.92), (vx + 0.62, F + 0.93, 0.82), 'in_counter', '#1d1b1a')
    for z in (-1.2, 0.1):
        plain((vx + 0.15, F + 0.932, z - 0.22), (vx + 0.45, F + 0.94, z + 0.22), 'in_white', '#f1efe8')
    plain((vx, 1.35, -0.95), (vx + 0.03, 2.25, -0.15), 'in_mirror', '#b9c6cc', var=0)
    wood((vx, 1.35, -1.0), (vx + 0.05, 2.3, -0.92), '#b08a3a')
    for z0 in (-1.9, 0.2):
        wood((vx, 1.3, z0), (vx + 0.35, 2.4, z0 + 0.6), '#7a3e24', 'in_cherry')
        plain((vx + 0.35, 1.38, z0 + 0.05), (vx + 0.36, 2.32, z0 + 0.55), 'glass', '#a9c1cc', group='glass', rough=0.05, alpha=0.32, var=0)
    plain((XE + PT + 0.05, F, -3.95), (XE + PT + 0.65, F + 1.5, -3.35), 'in_safe', '#3b3f44', solid=True)
    finish(cyl((5.0, 1.75, -2.5), (6.5, 1.75, -2.5), 0.015, 6), 'in_steel', '#c9cbcc', None, group='interior')
    for k in range(8):
        x = 5.05 + k * 0.18
        plain((x, 0.85, -2.72), (x + 0.05, 1.72, -2.28), 'in_fabric', ('#384a5c', '#7b2f2f', '#c9b48a', '#2c2c2c', '#4d6b3a', '#a7a7a7', '#5c3a5e', '#d6d0c2')[k])
    toilet(8.75, -3.6, 'z')
    # --- great room front door mat, kitchen door mat
    plain((-4.6, F, 9.25), (-3.8, F + 0.01, 9.75), 'in_rug', '#4a3a2a')


def toilet(x, z, facing):
    plain((x - 0.2, F, z - 0.2), (x + 0.2, F + 0.42, z + 0.2), 'in_white', '#f1efe8', solid=True)
    if facing == 'x':
        plain((x - 0.25, F + 0.42, z - 0.22), (x - 0.05, F + 0.8, z + 0.22), 'in_white', '#f1efe8')
    else:
        plain((x - 0.22, F + 0.42, z - 0.25), (x + 0.22, F + 0.8, z - 0.05), 'in_white', '#f1efe8')


def deer(at):
    """The white-tail mount on the great room's west-facing wall (deer.py); the head looks +x."""
    import deer as D
    D.mount(at, 1)


def tree():
    """A big decorated Christmas tree in the great room's south-east corner (Ivan's photos), lights glow."""
    x, z = 3.5, 8.6
    finish(cyl((x, F, z), (x, F + 0.35, z), 0.3, 10), 'in_fabric', '#7a2020', None, group='xmas')
    for y0, h, r in ((F + 0.3, 1.5, 1.05), (F + 1.25, 1.3, 0.8), (F + 2.1, 1.1, 0.55), (F + 2.85, 0.8, 0.32)):
        finish(cone((x, y0, z), h, r), 'in_tree', '#21452a', None, group='xmas')
    import random
    rnd = random.Random(4)
    cols = ('#ffd27a', '#ff6b5b', '#7ab8ff', '#9cff8a', '#fff3d0')
    for k in range(90):
        t = rnd.random()
        y = F + 0.4 + t * 3.1
        r = (1.0 - t * 0.85) * 0.98
        a = rnd.random() * math.tau
        finish(new_obj('light', uv_sphere((x + math.cos(a) * r, y, z + math.sin(a) * r), 0.035, 6, 4)), 'in_lights', rnd.choice(cols), None, group='xmas', var=0)
    for k in range(22):
        t = rnd.random()
        y = F + 0.4 + t * 2.9
        r = (1.0 - t * 0.85) * 0.95
        a = rnd.random() * math.tau
        finish(new_obj('ball', uv_sphere((x + math.cos(a) * r, y, z + math.sin(a) * r), 0.07, 8, 6)), 'in_ornament', rnd.choice(('#c22a2a', '#d8b03a', '#e8e2d0')), None, group='xmas', var=0, rough=0.2)
    finish(new_obj('star', uv_sphere((x, F + 4.0, z), 0.12, 8, 6)), 'in_lights', '#ffe28a', None, group='xmas', var=0)
    collide((x - 1.0, F, z - 1.0), (x + 1.0, F + 3.6, z + 1.0))


def cone(base, h, r, segs=14):
    import bmesh
    bm = bmesh.new()
    x, y, z = base
    ring = [bm.verts.new(P(x + math.cos(k * math.tau / segs) * r, y, z + math.sin(k * math.tau / segs) * r)) for k in range(segs)]
    tip = bm.verts.new(P(x, y + h, z))
    for k in range(segs):
        bm.faces.new((ring[k], ring[(k + 1) % segs], tip))
    bm.faces.new(list(reversed(ring)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj('cone', bm, smooth=True)


# ---------------------------------------------------------------- build
def build():
    reset('lodge')
    B.register_surfaces()
    walls()
    gables()
    roofs()
    log_corners()
    floors()
    porch_and_wing()
    wraparound()
    garage_walls()
    great_room_vault()
    furniture()
    build_windows()
    build_doors()
    top = B.join_by_material({'root': 'lodge'})
    return top


def report():
    stray = [o.name for o in bpy.data.objects if o.type == 'MESH' and o.parent is None]
    if stray:
        print('STRAY meshes (not finished):', stray)
    tris = 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    print(f'lodge: {sum(1 for o in bpy.data.objects if o.type == "MESH")} meshes, {tris} tris, {len(B.COLLIDERS)} colliders')


def previews(path):
    """Exterior views, a roofless plan view and two inside views, tiled into one sheet."""
    import numpy as np
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = 24
    scn.cycles.device = 'CPU'
    scn.render.resolution_x, scn.render.resolution_y = 640, 480
    world = bpy.data.worlds.new('w'); scn.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.82, 0.9, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(15), math.radians(150))
    scn.collection.objects.link(sun)
    ground = box((-40, -0.02, -40), (40, 0.0, 40), 'ground')
    ground.data.materials.append(bpy.data.materials.new('g'))
    ground.data.materials[0].diffuse_color = (0.25, 0.35, 0.15, 1)
    fill = bpy.data.objects.new('fill', bpy.data.lights.new('fill', 'POINT'))
    fill.data.energy = 0
    scn.collection.objects.link(fill)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scn.collection.objects.link(cam)
    scn.camera = cam
    groups = {o.name: o for o in bpy.data.objects if o.type == 'EMPTY'}

    def hide(names):
        for g, e in groups.items():
            for c in e.children_recursive:
                c.hide_render = any(c.name.startswith(n + '__') for n in names)

    shots = [
        ((14, 9, 26), (0, 3, 2), 35, [], 0),                         # from the south-east
        ((-20, 11, -24), (-2, 3, -2), 35, [], 0),                    # from the north-west
        ((0.4, 40, 1.0), (0.4, 0, 0.0), 34, ['shell', 'glass'], 0),  # plan, roofless (interior only)
        ((-0.4, 1.6, 0.8), (-0.4, 2.6, 10), 20, [], 900),            # great room, looking at the fireplace
        ((-0.4, 1.6, 8.0), (0.3, 2.0, -4.0), 20, [], 900),           # great room, looking north to the kitchen
        ((7.0, 1.6, 9.3), (8.5, 1.0, 4.0), 22, [], 500),             # master bedroom
    ]
    tiles = []
    for i, (loc, at, lens, hidden, fe) in enumerate(shots):
        hide(hidden)
        if i == 2:
            # cut the plan view through at 2.6 m: hide ceilings and the vault too
            for e in groups.values():
                for c in e.children_recursive:
                    if any(k in c.name for k in ('in_ceiling', 'in_batt', 'in_beam', 'in_lamp', 'in_black')):
                        c.hide_render = True
            cam.data.type = 'ORTHO'
            cam.data.ortho_scale = 26
        else:
            cam.data.type = 'PERSP'
            cam.data.lens = lens
        fill.data.energy = fe
        fill.location = P(at[0] * 0.5 + loc[0] * 0.5, 2.5, at[2] * 0.5 + loc[2] * 0.5)
        cam.location = P(*loc)
        d = (P(*at) - P(*loc)).normalized()
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scn.render.filepath = f'/tmp/_lodge_{i}.png'
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(scn.render.filepath)
        tiles.append(np.array(img.pixels[:]).reshape(480, 640, 4))
    cols, rows = 3, 2
    sheet = np.ones((rows * 480, cols * 640, 4))
    for i, t in enumerate(tiles):
        r, c = divmod(i, cols)
        y0 = (rows - 1 - r) * 480
        sheet[y0:y0 + 480, c * 640:(c + 1) * 640] = t
    out = bpy.data.images.new('sheet', cols * 640, rows * 480, alpha=True)
    out.pixels = sheet.ravel().tolist()
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()
    for o in (cam, sun, fill, ground):
        bpy.data.objects.remove(o, do_unlink=True)
    hide([])


if __name__ == '__main__':
    build()
    report()
    if os.environ.get('DEBUG_STRAY'):
        sys.exit()
    if COLLIDERS_OUT:
        B.write_colliders(COLLIDERS_OUT, {'floor': F, 'ceiling': CEIL, 'eave': EAVE, 'ridge': RIDGE,
                                          'extent': [X0 - T - PD - 0.3, WING['z0'] - O, X1 + T + PD + 0.3, PORCH + 0.1],
                                          'footprint': [[X0 - T, Z0 - T, X1 + T, Z1 + T], [WING['x0'], WING['z0'], WING['x1'], Z0 - T],
                                                        [XW, Z1 + T, XE, PORCH], [X1 + T, Z0 - T, X1 + T + PD, Z1 + T + PD],
                                                        [XE, Z1 + T, X1 + T, Z1 + T + PD], [X0 - T - PD, Z0 - T - PD, X0 - T, Z1 + T + PD],
                                                        [X0 - T, Z1 + T, XW, Z1 + T + PD], [WING['x1'], Z0 - T - PD, X1 + T, Z0 - T]]})
    export(OUT)
    if PREVIEW:
        previews(PREVIEW)
