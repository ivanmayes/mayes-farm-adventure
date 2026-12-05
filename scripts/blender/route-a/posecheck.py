import bpy, sys, math
from mathutils import Vector, Matrix
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[1])
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
bpy.context.view_layer.objects.active=arm; bpy.ops.object.mode_set(mode='POSE')
for sfx,sg in (('l',1),('r',-1)):
    pb=arm.pose.bones['upperarm_'+sfx]; M=pb.matrix.copy()
    pb.matrix=Matrix.Translation(M.to_translation())@(Matrix.Rotation(math.radians(float(__import__("os").environ.get("ANG","25")))*sg,3,Vector((0,1,0))).to_4x4()@M.to_3x3().to_4x4())
bpy.ops.object.mode_set(mode='OBJECT')
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=16
sc.render.resolution_x=sc.render.resolution_y=600
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[1].default_value=1.5
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=1.4
co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co
for k,(x,y) in {'f':(0,-1),'b':(0.6,1)}.items():
    co.location=Vector((x*4,y*4,0.8)); co.rotation_euler=(Vector((0,0,0.8))-co.location).to_track_quat('-Z','Y').to_euler()
    sc.render.filepath=f'/tmp/pc_{k}.png'; bpy.ops.render.render(write_still=True)
