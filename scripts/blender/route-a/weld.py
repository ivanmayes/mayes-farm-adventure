import bpy, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[1])
o=[x for x in bpy.data.objects if x.type=='MESH'][0]
bpy.context.view_layer.objects.active=o; o.select_set(True)
n0=len(o.data.vertices)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.00002); bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
import numpy as np, os
from mathutils import Matrix, Vector
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
o.parent=None
P=np.array([tuple(o.matrix_world@v.co) for v in o.data.vertices])
h=P[:,2].max()-P[:,2].min(); s=float(os.environ.get('H','1.3'))/h
rz=float(os.environ.get('ROTZ','0'))
M=Matrix.Rotation(np.radians(rz),4,'Z')@Matrix.Scale(s,4)@Matrix.Translation(Vector((-(P[:,0].max()+P[:,0].min())/2,-(P[:,1].max()+P[:,1].min())/2,-P[:,2].min())))
o.data.transform(M@o.matrix_world); o.matrix_world=Matrix()

print('verts',n0,'->',len(o.data.vertices))
bpy.ops.export_scene.gltf(filepath=sys.argv[2], use_selection=True, export_format='GLB')
