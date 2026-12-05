# shared: per-texel 3D position/normal for the front of the head
import numpy as np
def face_texels(R=2048, zmin=0.94):
    d=np.load('mesh.npz'); P,N,T,UV=d['P'],d['N'],d['T'],d['UV']
    pts=[];nrm=[];tex=[]
    cz=P[T][:,:,2].mean(1); cy=N[T][:,:,1].mean(1); cx=np.abs(P[T][:,:,0]).max(1)
    for ti in np.where((cz>zmin)&(cy<0.6)&(cx<0.16))[0]:
        t=T[ti]; uv=UV[ti]*R
        uc,vc=uv[:,0],R-uv[:,1]
        xa,xb=int(np.floor(uc.min()))-1,int(np.ceil(uc.max()))+1; ya,yb=int(np.floor(vc.min()))-1,int(np.ceil(vc.max()))+1
        xa=max(xa,0);ya=max(ya,0);xb=min(xb,R-1);yb=min(yb,R-1)
        gx,gy=np.meshgrid(np.arange(xa,xb+1)+0.5,np.arange(ya,yb+1)+0.5)
        den=(vc[1]-vc[2])*(uc[0]-uc[2])+(uc[2]-uc[1])*(vc[0]-vc[2])
        if abs(den)<1e-12: continue
        l0=((vc[1]-vc[2])*(gx-uc[2])+(uc[2]-uc[1])*(gy-vc[2]))/den
        l1=((vc[2]-vc[0])*(gx-uc[2])+(uc[0]-uc[2])*(gy-vc[2]))/den
        l2=1-l0-l1
        ins=(l0>=-0.03)&(l1>=-0.03)&(l2>=-0.03)
        if not ins.any(): continue
        L=np.stack([l0[ins],l1[ins],l2[ins]],1)
        pts.append(L@P[t]); nrm.append(L@N[t]); tex.append(np.stack([gy[ins].astype(int),gx[ins].astype(int)],1))
    return np.concatenate(pts),np.concatenate(nrm),np.concatenate(tex)
