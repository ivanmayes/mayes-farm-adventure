"""Rigged, animated wildlife built in Blender: shared toolkit (rabbit.py, raccoon.py, ...).

A model is a set of rigid parts, each skinned 100% to one bone, joined into ONE mesh with ONE
material (vertex colours carry the colour), so the game's far LOD can merge a species into a
single instanced pose. Clips are actions named after the wildlife verbs (idle, eat, walk, run,
fly, glide, dead) so scripts/build-wildlife.ts picks them up by name.

Conventions (glTF axes, metres): +z forward, y up, feet at y = 0.

Rotations in clips are given in the armature's rest frame (axis in glTF axes, angle in radians)
about each bone's head, which keeps them readable whatever way a bone points:
    pose(t) -> {'thigh_l': ('x', 0.4), 'head': [('x', -0.2), ('y', 0.1)], 'root': {'loc': (0, 0.02, 0)}}

usage from a species script:
    from rig import Rig
    r = Rig('rabbit'); r.bone('root', (0,0.12,0), (0,0.12,0.05)); r.part('root', bm, colour_fn)
    r.build(); r.clip('walk', 1.0, fn); r.export(path)
"""
import os
import sys
import math

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props'))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector, Matrix, Quaternion  # noqa: E402
from lib import P, reset, material, new_obj, paint  # noqa: E402,F401

FPS = 30
AXES = {'x': Vector((1, 0, 0)), 'y': Vector((0, 1, 0)), 'z': Vector((0, 0, 1))}


def g2b(v):
    """glTF vector -> Blender vector (no translation)."""
    return Vector((v[0], -v[2], v[1]))


class Rig:
    def __init__(self, name, rough=0.85):
        self.name = name
        self.bones = {}  # name -> (head, tail, parent)
        self.order = []
        self.parts = []  # (bone, object)
        self.mat = material(name + '_skin', rough)
        self.arm = None
        self.mesh = None

    # ---- building ----
    def bone(self, name, head, tail, parent=None):
        self.bones[name] = (Vector(head), Vector(tail), parent)
        self.order.append(name)

    def part(self, bone, bm, colour, smooth=True, fur=0.0, fur_freq=70.0):
        """A rigid piece skinned to `bone`; colour(p, n) -> rgb in glTF axes. fur > 0 roughens the
        surface into clumps up to that many metres proud, so the outline reads as fur, not a balloon."""
        if fur > 0:
            from lib import fbm
            bm.normal_update()
            for v in bm.verts:
                g = Vector((v.co.x, v.co.z, -v.co.y)) * fur_freq
                k = fbm(g.x, g.y, g.z, 3)
                k2 = fbm(g.x * 2.7 + 9, g.y * 2.7, g.z * 2.7, 2)
                v.co += v.normal * fur * (max(0.0, k - 0.35) * 1.8 + 0.5 * k2 - 0.25)
        o = new_obj(f'{self.name}_{bone}_{len(self.parts)}', bm, self.mat, smooth=smooth)
        paint(o, colour)
        vg = o.vertex_groups.new(name=bone)
        vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
        self.parts.append((bone, o))
        return o

    def build(self):
        scn = bpy.context.scene
        ad = bpy.data.armatures.new(self.name + '_rig')
        arm = bpy.data.objects.new(self.name, ad)
        scn.collection.objects.link(arm)
        for o in bpy.context.selected_objects:
            o.select_set(False)
        bpy.context.view_layer.objects.active = arm
        arm.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        eb = {}
        for n in self.order:
            h, t, par = self.bones[n]
            b = ad.edit_bones.new(n)
            b.head = P(*h)
            b.tail = P(*t)
            b.roll = 0
            if par:
                b.parent = eb[par]
            eb[n] = b
        bpy.ops.object.mode_set(mode='OBJECT')
        # one mesh, one material, skinned
        objs = [o for _, o in self.parts]
        for o in bpy.context.selected_objects:
            o.select_set(False)
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        body = objs[0]
        body.name = self.name + '_body'
        body.data.name = self.name + '_body'
        body.parent = arm
        mod = body.modifiers.new('rig', 'ARMATURE')
        mod.object = arm
        self.arm, self.mesh = arm, body
        for pb in arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'
        return self

    def texture(self, kind='fur', tile=0.1, strength=0.9):
        """Swap the skin for a textured one (surface.py), keeping one material."""
        from surface import textured_material, box_uvs
        m, t = textured_material(self.name + '_fur', kind, tile=tile, strength=strength)
        box_uvs(self.mesh, t)
        self.mesh.data.materials[0] = m
        self.mat = m

    def tris(self):
        return sum(len(p.vertices) - 2 for p in self.mesh.data.polygons)

    # ---- animation ----
    def _local(self, name, rot_arm):
        """A rotation in the armature rest frame -> the pose bone's local (basis) rotation."""
        rest = self.arm.data.bones[name].matrix_local.to_3x3()
        return (rest.inverted() @ rot_arm @ rest).to_quaternion()

    def clip(self, name, seconds, fn, cyclic=True):
        """Keys every bone each frame from fn(t in 0..1) -> {bone: spec}. spec: ('x', a) | [(axis, a), ...] |
        {'rot': [...], 'loc': (x, y, z) glTF metres, armature frame}."""
        arm = self.arm
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data_create()
        arm.animation_data.action = act
        n = max(2, round(seconds * FPS))
        for f in range(n + 1):
            t = (f % n) / n if cyclic else f / n
            pose = fn(t)
            for pb in arm.pose.bones:
                spec = pose.get(pb.name)
                rot, loc = [], None
                if isinstance(spec, tuple):
                    rot = [spec]
                elif isinstance(spec, list):
                    rot = spec
                elif isinstance(spec, dict):
                    rot = spec.get('rot', [])
                    if isinstance(rot, tuple):
                        rot = [rot]
                    loc = spec.get('loc')
                m = Matrix.Identity(3)
                for ax, a in rot:
                    m = Matrix.Rotation(a, 3, g2b(AXES[ax])) @ m
                pb.rotation_quaternion = self._local(pb.name, m)
                if loc is not None:
                    rest = self.arm.data.bones[pb.name].matrix_local.to_3x3()
                    pb.location = rest.inverted() @ g2b(loc)
                else:
                    pb.location = (0, 0, 0)
                pb.keyframe_insert('rotation_quaternion', frame=f + 1)
                pb.keyframe_insert('location', frame=f + 1)
        return act

    def export(self, path, actions):
        """GLB with every clip; the armature is left in its rest pose."""
        import addon_utils
        addon_utils.enable('io_scene_gltf2', default_set=True)
        self.arm.animation_data.action = None
        for pb in self.arm.pose.bones:
            pb.rotation_quaternion = Quaternion()
            pb.location = (0, 0, 0)
        # one NLA track per action so the exporter writes each as its own clip
        ad = self.arm.animation_data
        for tr in list(ad.nla_tracks):
            ad.nla_tracks.remove(tr)
        for a in actions:
            tr = ad.nla_tracks.new()
            tr.name = a.name
            st = tr.strips.new(a.name, 1, a)
            st.name = a.name
            tr.mute = True
        for o in bpy.context.selected_objects:
            o.select_set(False)
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False,
                                  export_animations=True, export_animation_mode='NLA_TRACKS',
                                  export_force_sampling=True, export_frame_step=1, export_cameras=False,
                                  export_lights=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                                  use_active_scene=True, export_skins=True, export_def_bones=False)
        print('wrote', path)


# ---- shapes (glTF axes) ----
def ellipsoid(c, r, segs=12, rings=8, squash=None):
    """An ellipsoid at c with radii r=(rx, ry, rz); squash(g) can bend the unit sphere point first."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1)
    for v in bm.verts:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        if squash:
            g = squash(g)
        v.co = P(c[0] + g.x * r[0], c[1] + g.y * r[1], c[2] + g.z * r[2])
    return bm


def limb(points, radii, segs=8):
    """A tapered tube along glTF points, capped."""
    pts = [Vector(p) for p in points]
    bm = bmesh.new()
    rings = []
    for i, c in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        rings.append([bm.verts.new(P(*(c + (u * math.cos(k * 2 * math.pi / segs) + w * math.sin(k * 2 * math.pi / segs)) * radii[i])))
                      for k in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segs):
            bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        c = bm.verts.new(sum((v.co for v in ring), Vector()) / segs)
        for k in range(segs):
            f = (ring[(k + 1) % segs], ring[k], c) if rev else (ring[k], ring[(k + 1) % segs], c)
            bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def cone(base, tip, r, segs=6):
    """A pointed cone (ears, beaks), glTF points."""
    return limb([base, tip], [r, 0.0005], segs)


def wave(t, phase=0.0):
    return math.sin((t + phase) * 2 * math.pi)
