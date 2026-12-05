import bpy, numpy as np, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[1])
o=[x for x in bpy.data.objects if x.type=='MESH'][0]
me=o.data; me.calc_loop_triangles()
mw=o.matrix_world
P=np.array([tuple(mw@v.co) for v in me.vertices],dtype=np.float32)
N=np.array([tuple((mw.to_3x3()@v.normal).normalized()) for v in me.vertices],dtype=np.float32)
uvl=me.uv_layers.active.data
T=np.array([tuple(t.vertices) for t in me.loop_triangles],dtype=np.int32)
UV=np.array([[tuple(uvl[l].uv) for l in t.loops] for t in me.loop_triangles],dtype=np.float32)
img=[i for i in bpy.data.images if i.size[0]>0]
print([ (i.name,i.size[:]) for i in img])
for i in img:
    a=np.array(i.pixels[:],dtype=np.float32).reshape(i.size[1],i.size[0],4)
    np.save(i.name.replace(' ','_')+'.npy',a)
np.savez('mesh.npz',P=P,N=N,T=T,UV=UV)
print(P.min(0),P.max(0),len(T))
