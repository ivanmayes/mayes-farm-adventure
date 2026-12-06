"""Game coords <-> lon/lat (lut.json: 50 m grid from src/world/geo.ts) and DEM height, for rectify.py."""
import os
HERE=os.path.dirname(os.path.abspath(__file__))
import json, numpy as np
lut=np.array(json.load(open(os.path.join(HERE,'lut.json'))))
xs=np.unique(lut[:,0]); zs=np.unique(lut[:,1])
LON=lut[:,2].reshape(len(zs),len(xs)); LAT=lut[:,3].reshape(len(zs),len(xs))
def _bl(A,x,z):
  fz=(np.asarray(z,float)-zs[0])/50; fx=(np.asarray(x,float)-xs[0])/50
  i=np.clip(fz.astype(int),0,len(zs)-2); j=np.clip(fx.astype(int),0,len(xs)-2); tz=fz-i; tx=fx-j
  return A[i,j]*(1-tz)*(1-tx)+A[i+1,j]*tz*(1-tx)+A[i,j+1]*(1-tz)*tx+A[i+1,j+1]*tz*tx
def lonlat(x,z): return _bl(LON,x,z),_bl(LAT,x,z)
M=json.load(open(os.path.join(HERE,'../../public/terrain/meta.json')))
raw=np.fromfile(os.path.join(HERE,'../../public/terrain/heights.bin'),np.uint16).reshape(M['depth'],M['width'])
H=M['minHeight']+raw/65535*(M['maxHeight']-M['minHeight'])  # absolute metres (NAVD88)
def elev(x,z):
  fc=(np.asarray(x,float)+M['sizeX']/2)/M['sizeX']*(M['width']-1); fr=(np.asarray(z,float)+M['sizeZ']/2)/M['sizeZ']*(M['depth']-1)
  c=np.clip(fc.astype(int),0,M['width']-2); r=np.clip(fr.astype(int),0,M['depth']-2); tx=fc-c; tz=fr-r
  return H[r,c]*(1-tx)*(1-tz)+H[r,c+1]*tx*(1-tz)+H[r+1,c]*(1-tx)*tz+H[r+1,c+1]*tx*tz
