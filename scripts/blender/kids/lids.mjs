// usage: node scripts/blender/kids/lids.mjs in.glb out.glb
// Eyelids for blinking: a skin-coloured cap over each eye on its own bone (blink_l, blink_r under Head).
// The game keeps the bones scaled to nothing and pops them to full size for a blink (characters/blink.ts).
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import * as THREE from 'three'; import sharp from 'sharp'
const M=a=>new THREE.Matrix4().fromArray(a)
const [inp, out] = process.argv.slice(2)
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder})
const d = await io.read(inp); const root = d.getRoot(); const buf = root.listBuffers()[0]; const scene = root.listScenes()[0]
const bodyNode = root.listNodes().find(n=>n.getMesh() && n.getMesh().listPrimitives()[0].getMaterial()?.getBaseColorTexture()?.getName()==='KidTex')
const skin = bodyNode.getSkin(); const prim = bodyNode.getMesh().listPrimitives()[0]; const tex = prim.getMaterial().getBaseColorTexture()
const { data, info } = await sharp(Buffer.from(tex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const px = (u,v)=>{ const x=Math.min(info.width-1,Math.max(0,Math.floor(u*info.width))), y=Math.min(info.height-1,Math.max(0,Math.floor(v*info.height))); const o=(y*info.width+x)*3; return [data[o]/255,data[o+1]/255,data[o+2]/255] }
const joints = skin.listJoints(); const ibm = skin.getInverseBindMatrices(); const jm = joints.map((j,i)=>M(j.getWorldMatrix()).multiply(M(ibm.getElement(i, []))))
const hi = joints.findIndex(j=>j.getName()==='Head'); const head = joints[hi]; const HW = M(head.getWorldMatrix()); const H = new THREE.Vector3().setFromMatrixPosition(HW)
const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'), UV = prim.getAttribute('TEXCOORD_0')
const white=[], skinC=[]; let top=0; const all=[]
for (let i=0;i<P.getCount();i++){ const v=P.getElement(i,[]), jj=J.getElement(i,[]), ww=W.getElement(i,[]); const o=new THREE.Vector3(); const s=ww.reduce((a,b)=>a+b,0); let hw=0
  for(let k=0;k<4;k++){ if(!ww[k]) continue; o.addScaledVector(new THREE.Vector3(...v).applyMatrix4(jm[jj[k]]), ww[k]/s); if(jj[k]===hi) hw+=ww[k]/s }
  if (hw<0.9) continue; top=Math.max(top,o.y); const c=px(...UV.getElement(i,[])); all.push({o,c}) }
const hh = top - H.y
for (const {o,c} of all){ const mx=Math.max(...c), mn=Math.min(...c), sat=mx>0?(mx-mn)/mx:0
  if (o.z>H.z+0.03 && o.y>H.y+0.3*hh && o.y<H.y+0.75*hh && sat<0.14 && mx>0.78) white.push(o) }
if (white.length<8) { console.log('lids: no eyes found', white.length); await io.write(out,d); process.exit(0) }
const FRONT=+(process.env.FRONT||0.022), GROW=+(process.env.GROW||0.93), TURN=+(process.env.TURN||0.3), DROP=+(process.env.DROP||0.022), FWD=+(process.env.FWD||0.009)
const lin=c=>c.map(x=>Math.pow(x,2.2))
const mats = d.createMaterial('Lids').setBaseColorFactor([1,1,1,1]).setRoughnessFactor(0.85).setMetallicFactor(0).setDoubleSided(true)
// the eyeballs are spheres set into the face: measure both, then lay a slightly bigger cap over the front of each
const meas = sx => { const e = white.filter(o=>o.x*sx>0.01); const bb = new THREE.Box3().setFromPoints(e); return { c: bb.getCenter(new THREE.Vector3()), sz: bb.getSize(new THREE.Vector3()), zf: bb.max.z } }
const L = meas(1), R = meas(-1)
const rad = (L.sz.x+R.sz.x+L.sz.y+R.sz.y)/8, cx = (Math.abs(L.c.x)+Math.abs(R.c.x))/2, cy = (L.c.y+R.c.y)/2, zf = (L.zf+R.zf)/2
const near = all.filter(({o,c:k})=>o.z>H.z+0.03 && o.y<cy-rad*0.9 && o.y>cy-rad*0.9-0.03 && Math.abs(Math.abs(o.x)-cx)<rad*0.8).map(a=>a.c).filter(k=>{ const mx=Math.max(...k), mn=Math.min(...k); return mx>0.3 && (mx-mn)/mx>0.1 })
const med = k => near.map(a=>a[k]).sort((a,b)=>a-b)[near.length>>1]; const sk = near.length ? [med(0),med(1),med(2)] : [0.9,0.75,0.68]
for (const [name, sx] of [['blink_l', 1], ['blink_r', -1]]) {
  const c = new THREE.Vector3(sx*cx, cy, zf-rad) // eyeball centre
  const w = new THREE.Vector3(sx*TURN, 0, 1).normalize(), v = new THREE.Vector3(0,1,0), u = new THREE.Vector3().crossVectors(v, w).normalize()
  // a shallow dome just in front of the eye opening
  const pos=[], nor=[], col=[], idx=[]; const NU=14, NV=6, rx=rad*0.86*GROW, ry=rad*0.78*GROW, rz=0.012
  const o0 = new THREE.Vector3(sx*cx, cy-DROP, zf).addScaledVector(w, FWD)
  for (let a=0;a<=NV;a++) for (let b=0;b<=NU;b++){ const th=(a/NV)*Math.PI/2, ph=(b/NU)*Math.PI*2
    const l=[Math.sin(th)*Math.cos(ph), Math.sin(th)*Math.sin(ph), Math.cos(th)]
    const p=o0.clone().addScaledVector(u,l[0]*rx).addScaledVector(v,l[1]*ry).addScaledVector(w,l[2]*rz - Math.sin(th)*Math.sin(th)*0.012); const n=new THREE.Vector3().addScaledVector(u,l[0]*0.6).addScaledVector(v,l[1]*0.6).addScaledVector(w,l[2]+0.5).normalize()
    pos.push(p.x,p.y,p.z); nor.push(n.x,n.y,n.z); const lash = l[1]<-0.45 && l[1]>-0.75 ? 0.2 : 1; const k=lin(sk).map(x=>x*lash*0.97); col.push(k[0],k[1],k[2],1) }
  for (let a=0;a<NV;a++) for (let b=0;b<NU;b++){ const i0=a*(NU+1)+b, i1=i0+1, i2=i0+NU+1, i3=i2+1; idx.push(i0,i2,i1,i1,i2,i3) }
  const jw = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z); const local = HW.clone().invert().multiply(jw); const p=new THREE.Vector3(), q=new THREE.Quaternion(), s=new THREE.Vector3(); local.decompose(p,q,s)
  const jn = d.createNode(name).setTranslation(p.toArray()).setRotation(q.toArray()).setScale(s.toArray()); head.addChild(jn)
  const sk2 = d.createSkin(name).addJoint(jn).setInverseBindMatrices(d.createAccessor().setType('MAT4').setArray(new Float32Array(jw.clone().invert().toArray())).setBuffer(buf)); if (skin.getSkeleton()) sk2.setSkeleton(skin.getSkeleton())
  const n=pos.length/3; const jo=new Uint16Array(n*4), we=new Float32Array(n*4); for(let i=0;i<n;i++) we[i*4]=1
  const pr = d.createPrimitive().setMaterial(mats).setAttribute('POSITION', d.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf)).setAttribute('NORMAL', d.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
    .setAttribute('COLOR_0', d.createAccessor().setType('VEC4').setArray(new Float32Array(col)).setBuffer(buf)).setAttribute('JOINTS_0', d.createAccessor().setType('VEC4').setArray(jo).setBuffer(buf)).setAttribute('WEIGHTS_0', d.createAccessor().setType('VEC4').setArray(we).setBuffer(buf)).setIndices(d.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buf))
  scene.addChild(d.createNode('Lid_'+name).setMesh(d.createMesh('Lid_'+name).addPrimitive(pr)).setSkin(sk2))
  console.log(name, 'eye', c.toArray().map(x=>x.toFixed(3)), 'r', rad.toFixed(3), 'skin', sk.map(x=>x.toFixed(2)))
}
await io.write(out, d)
