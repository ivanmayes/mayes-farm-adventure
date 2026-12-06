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
fy0,fy1=26,2022; fs=(fy1-fy0)/H
views.append(dict(name='front',img=front,mask=fmask,u=np.array([1,0,0]),uc=(145+1900)/2,hu=0.0,s=fs,ybot=fy1,cam=np.array([0,-1,0]),w=1.6))
for name,(x0,x1,y0,y1),u,cam,w in [
  ('t_front',(290,1295,53,2101),[1,0,0],[0,-1,0],0.0),
  ('t_side',(1580,2210,49,2099),[0,-1,0],[1,0,0],0.0),
  ('t_back',(2542,3548,55,2101),[-1,0,0],[0,1,0],0.0)]:
    u=np.array(u,float); s=(y1-y0)/H
    views.append(dict(name=name,img=turn,mask=tmask,u=u,uc=head_center_col(tmask,x0,x1,y0,y1),hu=float(hc@u),s=s,ybot=y1,cam=np.array(cam,float),w=w,x0=x0,x1=x1))
views=[v for v in views if v['w']>0]
NECK=(0.93,1.0)
def proj(v,X):
    z=X[:,2]; uu=X@v['u']-v['hu']
    def one(pp):
        s_,sy,uc,yb=pp
        return uc+uu*s_, yb-z*sy
    c0,r0=one(v['pb'])
    if 'ph' in v:
        c1,r1=one(v['ph']); t=np.clip((z-NECK[0])/(NECK[1]-NECK[0]),0,1); t=t*t*(3-2*t)
        c0=c0*(1-t)+c1*t; r0=r0*(1-t)+r1*t
    dep=-(X@v['cam'])
    return c0,r0,dep
# --- fit each view's 2D placement to the mesh silhouette (body, then head separately)
from scipy.optimize import minimize
GS=0.003
def mesh_sil(v,keep):
    uu=P@v['u']-v['hu']; z=P[:,2]
    W=int(1.6/GS); Hh=int(1.4/GS); G=np.zeros((Hh,W),bool)
    c=(uu+0.8)/GS; r=z/GS
    for t in T[keep]:
        cc,rr=c[t],r[t]
        xa,xb=int(np.floor(cc.min())),int(np.ceil(cc.max())); ya,yb=int(np.floor(rr.min())),int(np.ceil(rr.max()))
        xa=max(xa,0);ya=max(ya,0);xb=min(xb,W-1);yb=min(yb,Hh-1)
        if xb<xa or yb<ya: continue
        gx,gy=np.meshgrid(np.arange(xa,xb+1)+0.5,np.arange(ya,yb+1)+0.5)
        den=(rr[1]-rr[2])*(cc[0]-cc[2])+(cc[2]-cc[1])*(rr[0]-rr[2])
        if abs(den)<1e-9: continue
        l0=((rr[1]-rr[2])*(gx-cc[2])+(cc[2]-cc[1])*(gy-rr[2]))/den
        l1=((rr[2]-rr[0])*(gx-cc[2])+(cc[0]-cc[2])*(gy-rr[2]))/den
        G[ya:yb+1,xa:xb+1]|=(l0>=-0.02)&(l1>=-0.02)&(1-l0-l1>=-0.02)
    return G
def fit(v,G,region,p0,label):
    ys,xs=np.where(region)
    uu=(xs+0.5)*GS-0.8; zz=(ys+0.5)*GS
    g=G[ys,xs]
    m=v['mask']; hh,ww=m.shape
    def cost(pp):
        s_,sy,uc,yb=pp
        c=np.clip((uc+uu*s_).astype(int),0,ww-1); r=np.clip((yb-zz*sy).astype(int),0,hh-1)
        im=m[r,c]
        if 'x0' in v: im=im&(c>=v['x0'])&(c<v['x1'])
        inter=(im&g).sum(); uni=(im|g).sum()
        return 1-inter/max(1,uni)
    best=np.array(p0,float); bc=cost(best)
    for step in (16,8,4,2,1):
        improved=True
        while improved:
            improved=False
            for i,d in ((0,step*0.6),(1,step*0.6),(2,step),(3,step)):
                for sg in (1,-1):
                    q=best.copy(); q[i]+=sg*d; c_=cost(q)
                    if c_<bc-1e-5: best,bc,improved=q,c_,True
    print('fit',v['name'],label,'IoU',round(1-bc,3),best.round(1),flush=True)
    return best
tz=P[T].mean(1)[:,2]; tx=np.abs(P[T].mean(1)[:,0])
for v in views:
    front_like=abs(v['u'][0])>0.5
    arms_ok=(v['name']=='front')
    keep=np.ones(len(T),bool) if arms_ok else ~((tx>0.17)&(tz>0.45))
    G=mesh_sil(v,keep)
    W=G.shape[1]; Hh=G.shape[0]
    yy,xx=np.mgrid[0:Hh,0:W]; uu=(xx+0.5)*GS-0.8; zz=(yy+0.5)*GS
    reg=np.ones_like(G) if arms_ok else (np.abs(uu)<0.16)
    if not arms_ok and front_like: reg&=~((zz<0.75)&(zz>0.45))  # A-pose hands hang beside the hips in the art
    p0=(v['s'],v['s'],v['uc'],v['ybot'])
    v['pb']=fit(v,G,reg&(zz<1.0),p0,'body')
    v['ph']=fit(v,G,reg&(zz>0.95),v['pb'],'head')
# depth buffers (half res) + a mask of pixels near depth edges, where the art and the mesh disagree most
import scipy.ndimage as ndi
DS=2
for v in views:
    hh,ww=v['img'].shape[:2]
    db=np.full((hh//DS,ww//DS),np.inf,np.float32)
    c,r,dp=proj(v,P); c/=DS; r/=DS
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
    f=np.where(np.isfinite(db),db,10.0)
    edge=(ndi.maximum_filter(f,3)-ndi.minimum_filter(f,3))>float(os.environ.get('EDGE_D','0.03'))
    v['edge']=ndi.binary_dilation(edge,iterations=int(os.environ.get('EDGE_PX','4')))
    v['maske']=ndi.binary_erosion(v['mask'],iterations=3)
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
hr=np.asarray(Image.fromarray((np.clip(hy,0,1)*255).astype(np.uint8)).resize((R,R),Image.BICUBIC),np.float32)/255
hyc=hr[TX[:,0],TX[:,1]]
cols=[];ws=[]
face=(X[:,2]>0.98)&(X[:,1]<-0.02)&(np.abs(X[:,0])<0.12)
arms=(np.abs(X[:,0])>0.15)&(X[:,2]>0.42)
for v in views:
    c,r,dp=proj(v,X)
    facing=np.clip(Nn@v['cam'],0,1)
    db=v['db']; ci=np.clip((c/DS).astype(int),0,db.shape[1]-1); ri=np.clip((r/DS).astype(int),0,db.shape[0]-1)
    vis=(dp<=db[ri,ci]+0.006)&~v['edge'][ri,ci]
    inm=v['maske'][np.clip(r.astype(int),0,v['img'].shape[0]-1),np.clip(c.astype(int),0,v['img'].shape[1]-1)]
    if 'x0' in v: inm&=(c>=v['x0'])&(c<v['x1'])
    w=v['w']*facing**2*vis*inm*(facing>float(os.environ.get('MINFACE','0.3')))
    if v['name']!='front': w=w*(~face)
    if v['name']=='t_side': w=w*(X[:,2]>0.85)*(~arms)
    if v['name']=='t_back': w=w*(~arms)
    cols.append(sample(v['img'],c,r)); ws.append(w)
    print(v['name'],'used',(w>0).mean(),flush=True)
ws=np.stack(ws,1); cols=np.stack(cols,1)
wmax=ws.max(1)
wn=(ws/(wmax[:,None]+1e-9))**8; wn/=wn.sum(1,keepdims=True)+1e-9
col=(cols*wn[...,None]).sum(1)
good=wmax>0
# The low-res Hunyuan paint knows what everything is (hair, skin, shirt), just blurrily. Drop projected texels
# whose colour family disagrees with it (hair drawn across a cheek, skin on hair): they get filled below.
def fam(cc):
    mx=cc.max(1); mn=cc.min(1); sat=(mx-mn)/(mx+1e-6)
    hairish=(sat>0.5)&(cc[:,0]>cc[:,1]*1.45)
    skinish=(sat>0.12)&(sat<0.48)&(cc[:,0]>cc[:,2])&(mx>0.5)
    return hairish,skinish
if os.environ.get('REJECT', '0')=='1':
    ph,ps=fam(col); hh_,hs=fam(hyc)
    rej=good&((ph&hs)|(ps&hh_))&~((X[:,2]>1.0)&(np.abs(X[:,0])<0.075)&(X[:,1]<-0.06))
    good&=~rej
    print('rejected',int(rej.sum()),flush=True)
np.savez('/tmp/ro-bake.npz',X=X,Nn=Nn,TX=TX,col=col,good=good,hyc=hyc,wmax=wmax)
if os.environ.get('CACHE_ONLY'): raise SystemExit
# Fill everything unseen from seen texels that are close in space AND look alike in the Hunyuan paint.
from scipy.spatial import cKDTree
SX=float(os.environ.get('FILL_X','0.025')); SC=float(os.environ.get('FILL_C','0.10'))
feat=np.concatenate([X/SX,hyc/SC],1)
tree=cKDTree(feat[good]); bad=np.where(~good)[0]
dd,ii=tree.query(feat[bad],k=8,workers=-1)
w8=np.exp(-(dd/ (dd[:,:1]+0.3))**2); w8/=w8.sum(1,keepdims=True)
col[bad]=(col[good][ii]*w8[...,None]).sum(1)
print('filled',len(bad),'of',len(X),flush=True)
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
