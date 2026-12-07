// usage: node scripts/blender/kids/amirah.mjs <bald body: src/cora-hair-blender.glb> <kid.py build with her colours> out.glb
// Amirah (4): the hairless kid body with her texture, short curly hair with two top puffs, a dress skirt, bigger head.
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import * as THREE from 'three'
const M=a=>new THREE.Matrix4().fromArray(a)
const [inp, donor, out] = process.argv.slice(2)
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder})
const d = await io.read(inp), dn = await io.read(donor); const root = d.getRoot(); const buf = root.listBuffers()[0]
for (const n of root.listNodes()) if (n.getName()==='root') n.setTranslation([0,0,0])
// her colours
const kt = root.listTextures().find(t=>t.getName()==='KidTex'), st = dn.getRoot().listTextures().find(t=>t.getName()==='KidTex'); kt.setImage(st.getImage()).setMimeType(st.getMimeType())
// drop the long hair
const scene = root.listScenes()[0]; const lh = root.listNodes().find(n=>n.getName()==='LongHair'); const lhMat = lh.getMesh().listPrimitives()[0].getMaterial(); lh.getMesh().dispose(); lh.dispose()
// body rest positions in world space
const bodyNode = root.listNodes().find(n=>n.getMesh() && n.getSkin()); const skin = bodyNode.getSkin(); const prim = bodyNode.getMesh().listPrimitives()[0]
const joints = skin.listJoints(); const ibm = skin.getInverseBindMatrices(); const jm = joints.map((j,i)=>M(j.getWorldMatrix()).multiply(M(ibm.getElement(i, []))))
const jn = n=>joints.findIndex(j=>j.getName()===n); const wp = n=>new THREE.Vector3().setFromMatrixPosition(M(joints[jn(n)].getWorldMatrix()))
const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'); const rest=[], headW=[]; const hi=jn('Head')
for (let i=0;i<P.getCount();i++){ const v=P.getElement(i,[]), jj=J.getElement(i,[]), ww=W.getElement(i,[]); const o=new THREE.Vector3(); const s=ww.reduce((a,b)=>a+b,0); let hw=0
  for(let k=0;k<4;k++){ if(!ww[k]) continue; o.addScaledVector(new THREE.Vector3(...v).applyMatrix4(jm[jj[k]]), ww[k]/s); if(jj[k]===hi) hw+=ww[k]/s } rest.push(o); headW.push(hw) }
const H = wp('Head'), PV = wp('pelvis')
const headV = rest.filter((r,i)=>headW[i]>0.9 && r.y>H.y+0.03); const top = Math.max(...headV.map(v=>v.y))
const c = new THREE.Vector3(0, (H.y+0.06+top)/2, Math.min(...headV.map(v=>v.z))/2 + Math.max(...headV.map(v=>v.z))/2)
console.log('head top', top.toFixed(3), 'centre', c.toArray().map(x=>x.toFixed(3)), 'pelvis', PV.toArray().map(x=>x.toFixed(3)))
const surf = dir => { let best=0; for (const v of headV){ const t=v.clone().sub(c); const l=t.length(); if (t.dot(dir)/l > 0.975 && l>best) best=l } return best || 0.12 }
let seed=7; const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647 }
// ---- curls: little spheres all over the scalp
const lin=c=>c.map(x=>Math.pow(x,2.2)) // vertex colours are linear
const BASE=lin((process.env.HAIR||'0.215,0.15,0.125').split(',').map(Number)); const pos=[], nor=[], colr=[], idx=[]
function curl(p, r, shade){ const g=new THREE.IcosahedronGeometry(r,1); const a=g.getAttribute('position'); const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd()*6,rnd()*6,rnd()*6)); const sq=new THREE.Vector3(1,0.82+rnd()*0.25,1)
  const base=pos.length/3; for(let i=0;i<a.count;i++){ const v=new THREE.Vector3().fromBufferAttribute(a,i); const n=v.clone().normalize(); v.multiply(sq).applyQuaternion(q); n.applyQuaternion(q); pos.push(p.x+v.x,p.y+v.y,p.z+v.z); nor.push(n.x,n.y,n.z)
    const out=new THREE.Vector3(p.x+v.x,p.y+v.y,p.z+v.z).sub(c).normalize().dot(n); const k=shade*(0.62+0.38*Math.max(0,out)+0.25*Math.max(0,n.y)); colr.push(BASE[0]*k,BASE[1]*k,BASE[2]*k,1); idx.push(base+i) } }
const N=210; let count=0
for (let i=0;i<N;i++){ const y=1-2*(i+0.5)/N, rr=Math.sqrt(1-y*y), th=i*2.399963; const dir=new THREE.Vector3(Math.cos(th)*rr, y, Math.sin(th)*rr)
  const ax=Math.abs(dir.x); const hairline = 0.50 - 0.25*ax // forehead line, lower at the temples
  const ok = dir.z>0.2 ? (dir.y>hairline || (ax>0.8 && dir.y>-0.35 && dir.z<0.45)) : dir.y>(dir.z<-0.25 ? -0.72 : -0.5)
  if(!ok) continue; const r=0.036+rnd()*0.014; const s=surf(dir); curl(c.clone().addScaledVector(dir, s + r*0.25), r, 0.85+rnd()*0.4); count++ }
for (const sx of [-1,1]){ const dir=new THREE.Vector3(sx*0.42,0.86,0.12).normalize(); const s=surf(dir); const pc=c.clone().addScaledVector(dir,s+0.055)
  curl(pc,0.05,1.1); for(let k=0;k<6;k++) curl(pc.clone().add(new THREE.Vector3((rnd()-0.5)*0.07,(rnd()-0.3)*0.06,(rnd()-0.5)*0.07)),0.028+rnd()*0.012,0.9+rnd()*0.4) }
console.log('curls', count, 'tris', idx.length/3)
function addMesh(name, mat, pos, nor, col, idx, jointNames, weightFn){ const js=jointNames.map(n=>joints[jn(n)]); const sk=d.createSkin(name); const arr=new Float32Array(js.length*16)
  js.forEach((j,i)=>{ sk.addJoint(j); arr.set(M(j.getWorldMatrix()).invert().toArray(), i*16) }); sk.setInverseBindMatrices(d.createAccessor().setType('MAT4').setArray(arr).setBuffer(buf)); if(skin.getSkeleton()) sk.setSkeleton(skin.getSkeleton())
  const n=pos.length/3; const jo=new Uint16Array(n*4), we=new Float32Array(n*4); for(let i=0;i<n;i++){ const w=weightFn(pos[i*3],pos[i*3+1],pos[i*3+2]); const top=w.map((x,k)=>[k,x]).sort((a,b)=>b[1]-a[1]).slice(0,4); const s=top.reduce((a,b)=>a+b[1],0); top.forEach(([k,x],q)=>{ jo[i*4+q]=k; we[i*4+q]=x/s }) }
  const pr=d.createPrimitive().setMaterial(mat).setAttribute('POSITION', d.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf)).setAttribute('NORMAL', d.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
    .setAttribute('JOINTS_0', d.createAccessor().setType('VEC4').setArray(jo).setBuffer(buf)).setAttribute('WEIGHTS_0', d.createAccessor().setType('VEC4').setArray(we).setBuffer(buf)).setIndices(d.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
  if (col) pr.setAttribute('COLOR_0', d.createAccessor().setType('VEC4').setArray(new Float32Array(col)).setBuffer(buf))
  const nd=d.createNode(name).setMesh(d.createMesh(name).addPrimitive(pr)).setSkin(sk); scene.addChild(nd) }
const hairMat=d.createMaterial('CurlyHair').setBaseColorFactor([1,1,1,1]).setRoughnessFactor(0.9).setMetallicFactor(0)
addMesh('CurlyHair', hairMat, pos, nor, colr, idx, ['Head'], ()=>[1])
// ---- dress skirt: a flared cone from the waist to above the knees
const DRESS=lin((process.env.DRESS||'0.50,0.55,0.33').split(',').map(Number))
const ringAt = y => { const b=rest.filter((r,i)=>Math.abs(r.y-y)<0.02 && Math.abs(r.x)<0.2 && headW[i]<0.1); return { rx: Math.max(...b.map(v=>Math.abs(v.x))), zf: Math.max(...b.map(v=>v.z)), zb: Math.min(...b.map(v=>v.z)) } }
const yTop=PV.y+0.14, yHem=PV.y-0.17; const w0=ringAt(yTop); console.log('waist', yTop.toFixed(3), w0)
const SEG=20, RINGS=5; const sp=[], sn=[], sc=[], si=[]
for (let r=0;r<=RINGS;r++){ const t=r/RINGS; const y=yTop+(yHem-yTop)*t; const flare=1.0+1.05*Math.pow(t,0.75)
  for (let s=0;s<SEG;s++){ const a=s/SEG*Math.PI*2; const ruff=1+0.035*t*Math.sin(a*7); const cz=(w0.zf+w0.zb)/2, rz=(w0.zf-w0.zb)/2+0.012
    const fx=1+(flare-1)*0.55 // less flare at the sides, where the hands hang
    const x=Math.sin(a)*(w0.rx+0.012)*fx*ruff, z=cz+Math.cos(a)*rz*flare*ruff; sp.push(x,y,z); const n=new THREE.Vector3(Math.sin(a),0.45,Math.cos(a)).normalize(); sn.push(n.x,n.y,n.z); const k=1-0.12*t; sc.push(DRESS[0]*k,DRESS[1]*k,DRESS[2]*k,1) } }
for (let r=0;r<RINGS;r++) for (let s=0;s<SEG;s++){ const a=r*SEG+s, b=r*SEG+(s+1)%SEG, e=a+SEG, f=b+SEG; si.push(a,e,b,b,e,f) }
const skirtMat=d.createMaterial('Dress').setBaseColorFactor([1,1,1,1]).setRoughnessFactor(0.85).setMetallicFactor(0).setDoubleSided(true)
// a bone the game swings like a bell (characters/hairSpring.ts createSkirtSway): it hangs from the hips and carries part of the hem
{ const pj=joints[jn('pelvis')]; const world=new THREE.Matrix4().makeTranslation(PV.x,PV.y,PV.z); const local=M(pj.getWorldMatrix()).invert().multiply(world); const p=new THREE.Vector3(),q=new THREE.Quaternion(),sc2=new THREE.Vector3(); local.decompose(p,q,sc2)
  const nd=d.createNode('skirt_sway').setTranslation(p.toArray()).setRotation(q.toArray()); pj.addChild(nd); joints.push(nd) }
addMesh('Skirt', skirtMat, sp, sn, sc, si, ['pelvis','spine_01','thigh_l','thigh_r','skirt_sway'], (x,y,z)=>{ const t=(yTop-y)/(yTop-yHem); const leg=0.35*Math.pow(t,1.3); const sway=0.5*Math.pow(t,1.2); const l=Math.min(1,Math.max(0,0.5+x/0.08)); const rest=1-leg-sway
  return [ rest*(1-0.5*(1-t)), rest*0.5*(1-t), leg*l, leg*(1-l), sway ] })
// ---- a four-year-old's proportions: bigger head
const hs=+(process.env.HEAD||1.14); joints[hi].setScale([hs,hs,hs])
await io.write(out, d)
