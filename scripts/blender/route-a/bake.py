import numpy as np, sys, os
from PIL import Image
d=np.load('mesh.npz'); P,N,T,UV=d['P'],d['N'],d['T'],d['UV']
H=1.3
hy=np.load('Image_0.npy')[::-1,:,:3]  # top-down
front=np.asarray(Image.open('front.png').convert('RGB')).astype(np.float32)/255
turn=np.asarray(Image.open('turn.png').convert('RGB')).astype(np.float32)/255
def mask_of(img,bg,thr):
    return np.abs(img-bg).sum(2)>thr
fmask=front.min(2)<0.92
tbg=np.array([145,142,145])/255
tmask=mask_of(turn,tbg,40/255)
head=P[P[:,2]>1.05]
hc=head.mean(0)
def head_center_col(mask,x0,x1,y0,y1):
    rows=slice(y0,int(y0+(y1-y0)*0.12))
    ys,xs=np.where(mask[rows,x0:x1]); return x0+xs.mean()
# view: (image, mask, axis_u (vec3), u0 col for mesh coord 0 along axis, scale px/m, ybot row, dir to camera)
views=[]
# front image: u=+X, camera at -Y
fy0,fy1=16,2029; fs=(fy1-fy0)/H
views.append(dict(name='front',img=front,mask=fmask,u=np.array([1,0,0]),uc=(504+1531)/2,hu=0.0,s=fs,ybot=fy1,cam=np.array([0,-1,0]),w=1.6))
for name,(x0,x1,y0,y1),u,cam,w in [
  ('t_front',(290,1295,53,2101),[1,0,0],[0,-1,0],0.0),
  ('t_side',(1580,2210,49,2099),[0,-1,0],[1,0,0],1.0),
  ('t_back',(2542,3548,55,2101),[-1,0,0],[0,1,0],1.0)]:
    u=np.array(u,float); s=(y1-y0)/H
    views.append(dict(name=name,img=turn,mask=tmask,u=u,uc=head_center_col(tmask,x0,x1,y0,y1),hu=float(hc@u),s=s,ybot=y1,cam=np.array(cam,float),w=w,x0=x0,x1=x1))
views=[v for v in views if v['w']>0]
def proj(v,X):
    col=v['uc']+(X@v['u']-v['hu'])*v['s']
    row=v['ybot']-X[:,2]*v['s']
    dep=-(X@v['cam'])  # larger = farther from camera
    return col,row,dep
# depth buffers
for v in views:
    hh,ww=v['img'].shape[:2]
    db=np.full((hh//4,ww//4),np.inf,np.float32)
    c,r,dp=proj(v,P); c/=4; r/=4
    for t in T:
        cc,rr,dd=c[t],r[t],dp[t]
        xa,xb=int(np.floor(cc.min())),int(np.ceil(cc.max())); ya,yb=int(np.floor(rr.min())),int(np.ceil(rr.max()))
        xa=max(xa,0);ya=max(ya,0);xb=min(xb,db.shape[1]-1);yb=min(yb,db.shape[0]-1)
        if xb<xa or yb<ya: continue
        gx,gy=np.meshgrid(np.arange(xa,xb+1)+0.5,np.arange(ya,yb+1)+0.5)
        den=(rr[1]-rr[2])*(cc[0]-cc[2])+(cc[2]-cc[1])*(rr[0]-rr[2])
        if abs(den)<1e-9: continue
        l0=((rr[1]-rr[2])*(gx-cc[2])+(cc[2]-cc[1])*(gy-rr[2]))/den
        l1=((rr[2]-rr[0])*(gx-cc[2])+(cc[0]-cc[2])*(gy-rr[2]))/den
        l2=1-l0-l1
        ins=(l0>=-0.01)&(l1>=-0.01)&(l2>=-0.01)
        z=l0*dd[0]+l1*dd[1]+l2*dd[2]
        sub=db[ya:yb+1,xa:xb+1]
        np.minimum(sub,np.where(ins,z,np.inf),out=sub)
    v['db']=db
    print('depth',v['name'],flush=True)
R=int(sys.argv[1]) if len(sys.argv)>1 else 2048
acc=np.zeros((R,R,3),np.float32); wacc=np.zeros((R,R),np.float32); cov=np.zeros((R,R),bool)
fb=np.zeros((R,R,3),np.float32)
def sample(img,c,r):
    hh,ww=img.shape[:2]
    c=np.clip(c,0,ww-1.001); r=np.clip(r,0,hh-1.001)
    c0=c.astype(int); r0=r.astype(int); fc=(c-c0)[:,None]; fr=(r-r0)[:,None]
    return (img[r0,c0]*(1-fc)*(1-fr)+img[r0,c0+1]*fc*(1-fr)+img[r0+1,c0]*(1-fc)*fr+img[r0+1,c0+1]*fc*fr)
pts=[];nrm=[];tex=[];hyuv=[]
for ti,t in enumerate(T):
    uv=UV[ti]*R
    uc,vc=uv[:,0],R-uv[:,1]
    xa,xb=int(np.floor(uc.min()))-1,int(np.ceil(uc.max()))+1; ya,yb=int(np.floor(vc.min()))-1,int(np.ceil(vc.max()))+1
    xa=max(xa,0);ya=max(ya,0);xb=min(xb,R-1);yb=min(yb,R-1)
    gx,gy=np.meshgrid(np.arange(xa,xb+1)+0.5,np.arange(ya,yb+1)+0.5)
    den=(vc[1]-vc[2])*(uc[0]-uc[2])+(uc[2]-uc[1])*(vc[0]-vc[2])
    if abs(den)<1e-12: continue
    l0=((vc[1]-vc[2])*(gx-uc[2])+(uc[2]-uc[1])*(gy-vc[2]))/den
    l1=((vc[2]-vc[0])*(gx-uc[2])+(uc[0]-uc[2])*(gy-vc[2]))/den
    l2=1-l0-l1
    ins=(l0>=-0.02)&(l1>=-0.02)&(l2>=-0.02)
    if not ins.any(): continue
    L=np.stack([l0[ins],l1[ins],l2[ins]],1)
    X=L@P[t]; Nn=L@N[t]; Nn/=np.linalg.norm(Nn,axis=1,keepdims=True)+1e-9
    pts.append(X);nrm.append(Nn);tex.append(np.stack([gy[ins].astype(int),gx[ins].astype(int)],1))
X=np.concatenate(pts);Nn=np.concatenate(nrm);TX=np.concatenate(tex)
print('texels',len(X),flush=True)
# fallback: hunyuan texture at same texel
hr=np.asarray(Image.fromarray((np.clip(hy,0,1)*255).astype(np.uint8)).resize((R,R)),np.float32)/255
col=np.zeros((len(X),3),np.float32); wt=np.full(len(X),0.02,np.float32); col+=hr[TX[:,0],TX[:,1]]*0.02
for v in views:
    c,r,dp=proj(v,X)
    facing=np.clip(Nn@v['cam'],0,1)
    db=v['db']; ci=np.clip((c/4).astype(int),0,db.shape[1]-1); ri=np.clip((r/4).astype(int),0,db.shape[0]-1)
    vis=dp<=db[ri,ci]+0.012
    inm=v['mask'][np.clip(r.astype(int),0,v['img'].shape[0]-1),np.clip(c.astype(int),0,v['img'].shape[1]-1)]
    if 'x0' in v: inm&=(c>=v['x0'])&(c<v['x1'])
    w=v['w']*facing**16*vis*inm
    face=(X[:,2]>0.98)&(X[:,1]<-0.02)&(np.abs(X[:,0])<0.12)
    if v['name']!='front': w=w*(~face)
    arms=(np.abs(X[:,0])>0.15)&(X[:,2]>0.42)
    if v['name']=='t_side': w=w*(X[:,2]>0.85)*(~arms)
    if v['name']=='t_back': w=w*(~arms)
    col+=sample(v['img'],c,r)*w[:,None]; wt+=w
    print(v['name'],'used',(w>0.05).mean(),flush=True)
col/=wt[:,None]
# Texels no concept view saw well (top of the head, inner legs, armpits): take the colour of the nearest
# well-seen texel in 3D instead of Hunyuan's blurry 256 px paint.
from scipy.spatial import cKDTree
good=wt>0.08
if os.environ.get('FILL','1')=='1' and good.sum()>0:
    tree=cKDTree(X[good]); bad=np.where(~good)[0]
    dd,ii=tree.query(X[bad],k=6)
    w6=1/(dd+1e-4); w6/=w6.sum(1,keepdims=True)
    fill=(col[good][ii]*w6[...,None]).sum(1)
    a=np.clip(wt[bad]/0.08,0,1)[:,None]
    col[bad]=col[bad]*a+fill*(1-a)
    # crown of the head: nobody saw it; paint it with the hair's own colour
    crown=bad[(X[bad,2]>1.17)&(Nn[bad,2]>0.35)]
    hairc=np.array([0.62,0.27,0.11])
    col[crown]=col[crown]*0.3+hairc*0.7
    print('filled',len(bad),'crown',len(crown),flush=True)
out=np.zeros((R,R,3),np.float32); out[TX[:,0],TX[:,1]]=col; cov[TX[:,0],TX[:,1]]=True
# dilate seams
for _ in range(8):
    nb=np.zeros_like(out); cnt=np.zeros((R,R),np.float32)
    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
        s=np.roll(np.roll(out,dy,0),dx,1); sc=np.roll(np.roll(cov,dy,0),dx,1)
        nb+=s*sc[...,None]; cnt+=sc
    grow=(~cov)&(cnt>0); out[grow]=nb[grow]/cnt[grow][:,None]; cov|=grow
Image.fromarray((np.clip(out,0,1)*255).astype(np.uint8)).save('albedo.png')
print('done')
