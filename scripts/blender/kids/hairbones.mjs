// usage: node scripts/blender/kids/hairbones.mjs in.glb out.glb [mirror]
// Adds a 3-bone hair chain (hair_01..03 under Head) and reweights the back of LongHair to it.
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import * as THREE from 'three'
const M=a=>new THREE.Matrix4().fromArray(a)
const [inp, out, mirror] = process.argv.slice(2)
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder})
const d = await io.read(inp); const root = d.getRoot()
for (const n of root.listNodes()) if (n.getName()==='root') n.setTranslation([0,0,0])
const hairNode = root.listNodes().find(n=>n.getName()==='LongHair'); const skin = hairNode.getSkin(); const prim = hairNode.getMesh().listPrimitives()[0]
const joints = skin.listJoints(); const ibm = skin.getInverseBindMatrices()
const jm = joints.map((j,i)=>M(j.getWorldMatrix()).multiply(M(ibm.getElement(i, []))))
const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'), N = prim.getAttribute('NORMAL')
const n = P.getCount(); const rest = []
for (let i=0;i<n;i++){ const v=P.getElement(i,[]), jj=J.getElement(i,[]), ww=W.getElement(i,[]); const o=[0,0,0]; const s=ww.reduce((a,b)=>a+b,0)
  for(let k=0;k<4;k++){ if(!ww[k]) continue; const t=new THREE.Vector3(...v).applyMatrix4(jm[jj[k]]); o[0]+=t.x*ww[k]/s;o[1]+=t.y*ww[k]/s;o[2]+=t.z*ww[k]/s } rest.push(o) }
const jn = n=>joints.findIndex(j=>j.getName()===n); const wp = n=>{const m=joints[jn(n)].getWorldMatrix(); return [m[12],m[13],m[14]]}
const H = wp('Head'), S3 = wp('spine_03'), S2=wp('spine_02'), PV=wp('pelvis')
let mn=[9,9,9],mx=[-9,-9,-9]; for(const r of rest) for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],r[k]);mx[k]=Math.max(mx[k],r[k])}
console.log('verts',n,'bbox',mn.map(x=>x.toFixed(3)),mx.map(x=>x.toFixed(3)),'Head',H.map(x=>x.toFixed(3)),'spine_03',S3.map(x=>x.toFixed(3)),'spine_02',S2.map(x=>x.toFixed(3)),'pelvis',PV.map(x=>x.toFixed(3)))
if (process.env.STATS){ for(let y=mx[1]; y>mn[1]; y-=0.05){ const b=rest.filter(r=>r[1]<=y&&r[1]>y-0.05); if(!b.length) continue; const zs=b.map(r=>r[2]), xs=b.map(r=>r[0]); console.log(y.toFixed(2), b.length, 'z',Math.min(...zs).toFixed(3),Math.max(...zs).toFixed(3),'x',Math.min(...xs).toFixed(3),Math.max(...xs).toFixed(3)) } process.exit(0) }
// ---- rebind hair in rest world space with its own skin
const sx = mirror ? -1 : 1
const nrm = []
for (let i=0;i<n;i++){ const v=N.getElement(i,[]), jj=J.getElement(i,[]), ww=W.getElement(i,[]); const o=new THREE.Vector3()
  for(let k=0;k<4;k++){ if(!ww[k]) continue; o.addScaledVector(new THREE.Vector3(...v).transformDirection(jm[jj[k]]), ww[k]) } o.normalize(); nrm.push([o.x*sx,o.y,o.z]) }
for (const r of rest) r[0]*=sx
const Y0=0.98, SEG=0.14, ZB=-0.13, TAPER=+(process.env.TAPER ?? 0.5), LIFT=+(process.env.LIFT ?? 0.03)
const chain=[[0,Y0,ZB],[0,Y0-SEG,ZB],[0,Y0-2*SEG,ZB],[0,Y0-3*SEG,ZB]]
const headNode = joints[jn('Head')]; let parent=headNode, pw=M(headNode.getWorldMatrix()); const newNodes=[]
chain.forEach((c,k)=>{ const nd=d.createNode(k<3?`hair_0${k+1}`:'hair_end'); const world=new THREE.Matrix4().makeTranslation(...c); const local=pw.clone().invert().multiply(world)
  const p=new THREE.Vector3(),q=new THREE.Quaternion(),s=new THREE.Vector3(); local.decompose(p,q,s); nd.setTranslation(p.toArray()).setRotation(q.toArray()); parent.addChild(nd); parent=nd; pw=world; newNodes.push(nd) })
const all=[...joints, ...newNodes]; const hs=d.createSkin('hair'); const arr=new Float32Array(all.length*16)
all.forEach((j,i)=>{ hs.addJoint(j); arr.set(M(j.getWorldMatrix()).invert().toArray(), i*16) })
hs.setInverseBindMatrices(d.createAccessor('hairIBM').setType('MAT4').setArray(arr).setBuffer(root.listBuffers()[0])); if(skin.getSkeleton()) hs.setSkeleton(skin.getSkeleton())
const base=joints.length, sm=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}
const pos=new Float32Array(n*3), no=new Float32Array(n*3), jo=new Uint16Array(n*4), we=new Float32Array(n*4); let moved=0
for (let i=0;i<n;i++){ const r=rest[i]; pos.set(r,i*3); no.set(nrm[i],i*3)
  const jj=J.getElement(i,[]), ww=W.getElement(i,[]); const m=new Map(); for(let k=0;k<4;k++) if(ww[k]>0) m.set(jj[k],(m.get(jj[k])||0)+ww[k])
  // share of the chain: below the nape and behind the ears
  const f = sm(Y0+0.07, Y0-0.05, r[1]) * sm(0.045, -0.015, r[2]); if (f>0){ moved++
    // taper: narrow the hair below the shoulders so swinging elbows pass outside it
    r[0] *= 1 - f*TAPER*sm(Y0+0.04, Y0-0.2, r[1])
    // and lift it off the back so the shirt does not poke through
    r[2] -= f*LIFT*sm(Y0+0.04, Y0-0.12, r[1]); pos.set(r,i*3)
    for (const [k,v] of m) m.set(k, v*(1-f))
    const u=(Y0-r[1])/SEG - 0.5 // 0 at middle of bone 1
    const k0=Math.min(2,Math.max(0,Math.floor(u))), t=Math.min(1,Math.max(0,u-k0)); const k1=Math.min(2,k0+1)
    if (u<=0) m.set(base, f); else { m.set(base+k0,(m.get(base+k0)||0)+f*(1-t)); m.set(base+k1,(m.get(base+k1)||0)+f*t) } }
  const top=[...m].sort((a,b)=>b[1]-a[1]).slice(0,4); const s=top.reduce((a,b)=>a+b[1],0)
  top.forEach(([k,v],q)=>{ jo[i*4+q]=k; we[i*4+q]=v/s }) }
const buf=root.listBuffers()[0]
prim.setAttribute('POSITION', d.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf)).setAttribute('NORMAL', d.createAccessor().setType('VEC3').setArray(no).setBuffer(buf))
  .setAttribute('JOINTS_0', d.createAccessor().setType('VEC4').setArray(jo).setBuffer(buf)).setAttribute('WEIGHTS_0', d.createAccessor().setType('VEC4').setArray(we).setBuffer(buf))
if (mirror){ const idx=prim.getIndices().getArray().slice(); for(let i=0;i<idx.length;i+=3){const t=idx[i+1]; idx[i+1]=idx[i+2]; idx[i+2]=t} prim.getIndices().setArray(idx) }
hairNode.setSkin(hs); hairNode.setTranslation([0,0,0]).setRotation([0,0,0,1]).setScale([1,1,1])
console.log('chain verts', moved)
await io.write(out, d)
