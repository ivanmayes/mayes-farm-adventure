# usage: fill2.py R out.png   (after bake.py with CACHE_ONLY=1)
# Texels the front art never saw take a flat colour per material (clustered on the Hunyuan paint, colour taken from
# the projected art of the same material) with the Hunyuan paint's shading, instead of a nearest-neighbour smear.
import numpy as np, sys, os
from PIL import Image
from scipy.cluster.vq import kmeans2
d=np.load('/tmp/ro-bake.npz'); X,TX,col,good,hyc,wmax=d['X'],d['TX'],d['col'],d['good'],d['hyc'],d['wmax']
R=int(sys.argv[1]); K=int(os.environ.get('K','7'))
rng=np.random.default_rng(3)
sub=rng.choice(len(hyc),200000,replace=False)
cen,_=kmeans2(hyc[sub].astype(np.float64),K,seed=3,minit='++')
def assign(c): return np.argmin(((c[:,None,:]-cen[None])**2).sum(2),1)
cl=np.concatenate([assign(hyc[i:i+400000]) for i in range(0,len(hyc),400000)])
lum=hyc@np.array([0.3,0.6,0.1],np.float32)
# star printed on the back of the shirt by the scan: bright low-saturation texels on the back of the torso -> shirt
mxh=hyc.max(1); sath=(mxh-hyc.min(1))/(mxh+1e-6)
torso=(X[:,2]>0.60)&(X[:,2]<1.0)&(np.abs(X[:,0])<0.2)
shirt_cl=np.bincount(cl[torso&(X[:,1]<0)&(X[:,2]>0.7)&(X[:,2]<0.9)&(mxh<0.45)],minlength=K).argmax()
star=torso&(X[:,1]>0)&(mxh>0.42)&(X[:,2]>0.72)&~good
print('back star texels',int(star.sum()),'shirt cluster',shirt_cl,cen[shirt_cl].round(2))
cl[star]=shirt_cl
# under the chin and the front of the neck are hidden from the front art; the scan paints them dark: make them skin
skin_cl=np.bincount(cl[good&(np.abs(X[:,0])<0.05)&(X[:,2]>1.07)&(X[:,2]<1.11)&(X[:,1]<-0.08)],minlength=K).argmax()
chin=~good&(X[:,2]>1.0)&(X[:,2]<1.06)&(np.abs(X[:,0])<0.085)&(X[:,1]<0.0)&(cl!=skin_cl)&~((sath>0.5)&(hyc[:,0]>hyc[:,1]*1.4))
print('under-chin texels',int(chin.sum()),'skin cluster',skin_cl)
cl[chin]=skin_cl; star|=chin
out=col.copy(); bad=~good
for k in range(K):
    m=cl==k; g=m&good&(wmax>0.3)
    if g.sum()<2000: tgt=cen[k]
    else: tgt=np.median(col[g],0)
    lm=np.median(lum[m&~star]) if (m&~star).any() else 0.5
    sh=np.clip(lum/(lm+1e-6),0.72,1.25)
    sh[star]=1.0
    b=m&bad; out[b]=np.clip(tgt[None]*sh[b][:,None],0,1)
    print(k,'hy',cen[k].round(2),'->',np.round(tgt,2),'seen',int(g.sum()),'filled',int(b.sum()))
img=np.zeros((R,R,3),np.float32); cov=np.zeros((R,R),bool); img[TX[:,0],TX[:,1]]=out; cov[TX[:,0],TX[:,1]]=True
for _ in range(8):
    nb=np.zeros_like(img); cnt=np.zeros((R,R),np.float32)
    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
        s=np.roll(np.roll(img,dy,0),dx,1); sc=np.roll(np.roll(cov,dy,0),dx,1)
        nb+=s*sc[...,None]; cnt+=sc
    grow=(~cov)&(cnt>0); img[grow]=nb[grow]/cnt[grow][:,None]; cov|=grow
Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8)).save(sys.argv[2])
