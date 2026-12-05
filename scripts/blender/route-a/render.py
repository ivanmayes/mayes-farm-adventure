import bpy, sys, math, os
from mathutils import Vector
glb, tex, out = sys.argv[1], sys.argv[2], sys.argv[3]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
o=[x for x in bpy.data.objects if x.type=='MESH'][0]
if tex!='-':
    img=bpy.data.images.load(os.path.abspath(tex))
    m=o.data.materials[0]; nt=m.node_tree
    b=[n for n in nt.nodes if n.type=='BSDF_PRINCIPLED'][0]
    for l in list(b.inputs['Base Color'].links): nt.links.remove(l)
    for nm in ('Metallic','Roughness'):
        for l in list(b.inputs[nm].links): nt.links.remove(l)
    b.inputs['Metallic'].default_value=0; b.inputs['Roughness'].default_value=0.75
    t=nt.nodes.new('ShaderNodeTexImage'); t.image=img
    nt.links.new(t.outputs['Color'],b.inputs['Base Color'])
sc=bpy.context.scene
sc.render.engine='CYCLES'; sc.cycles.samples=int(os.environ.get('SPP','24')); sc.cycles.device='CPU'
sc.render.resolution_x=sc.render.resolution_y=int(os.environ.get('RES','640'))
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True
w.node_tree.nodes['Background'].inputs[0].default_value=(0.55,0.6,0.65,1); w.node_tree.nodes['Background'].inputs[1].default_value=0.8
for loc,e in (((2,-3,4),3.5),((-3,-1,2),1.2),((0,3,3),2.5)):
    l=bpy.data.lights.new('l','SUN'); l.energy=e; lo=bpy.data.objects.new('l',l); sc.collection.objects.link(lo)
    lo.rotation_euler=(Vector((0,0,0))-Vector(loc)).to_track_quat('-Z','Y').to_euler()
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=float(os.environ.get('OS','1.45'))
co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co
views={'front':(0,-1),'tq':(0.7,-0.7),'side':(1,0),'back':(0,1),'rside':(-1,0)}
for k,(x,y) in views.items():
    co.location=Vector((x*4,y*4,float(os.environ.get('CZ','0.66')))); co.rotation_euler=(Vector((0,0,float(os.environ.get('CZ','0.66'))))-co.location).to_track_quat('-Z','Y').to_euler()
    sc.render.filepath=f'{out}_{k}.png'; bpy.ops.render.render(write_still=True)
