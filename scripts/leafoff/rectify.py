"""
2019 leaf-off orthomosaic (data/leafoff-2019-0.4m.jpg) from Google Earth web.

Each of the 33 tiles in tiles.json was opened as
  https://earth.google.com/web/@LAT,LON,ALTa,1300d,15y,0h,0t,0r/data=ChYqEAgBEgoyMDE5LTA0LTE1GAFCAggB
(historical imagery 2019-04-15, straight down, camera 1300 m above the ground at the tile centre,
15 deg vertical field of view) and screenshotted at 1400x867 with the UI hidden by cropping.
Every output pixel is projected into each tile through the 3DEP DEM (geo.py) and the tiles are
feathered together. One-off record of how the image was made:
  SHOTS=/path/to/screenshots python3 scripts/leafoff/rectify.py
"""
import json, glob, os, numpy as np, sys
from PIL import Image
sys.path.insert(0,os.path.dirname(__file__)); from geo import lonlat, elev
D=os.environ['SHOTS']  # folder of the 33 screenshots, saved in tiles.json order
fs=sorted(f for f in glob.glob(os.path.join(D,'*.jpg')) if os.path.getsize(f)>50000)
T=json.load(open(os.path.join(os.path.dirname(__file__),'tiles.json'))); assert len(fs)==len(T)==33
F=float(sys.argv[1]) if len(sys.argv)>1 else 433.5/np.tan(np.radians(7.5))
res=0.4; x0,z0=-740,-960; W,Hh=3600,4800
xs=x0+(np.arange(W)+.5)*res; zs=z0+(np.arange(Hh)+.5)*res
acc=np.zeros((Hh,W,3),np.float32); wsum=np.zeros((Hh,W),np.float32)
for k,(t,f) in enumerate(zip(T,fs)):
  img=np.asarray(Image.open(f).convert('RGB'),np.float32)
  # region of output to consider
  ix=np.where(abs(xs-t['x'])<300)[0]; iz=np.where(abs(zs-t['z'])<130)[0]
  X,Z=np.meshgrid(xs[ix],zs[iz])
  lon,lat=lonlat(X,Z); h=elev(X,Z)
  E=(lon-t['lon'])*np.cos(np.radians(t['lat']))*111320.0; N=(lat-t['lat'])*110574.0
  rng=t['h']+1300-h
  u=700+E*F/rng; v=433.5-N*F/rng
  ok=(u>=2)&(u<1397)&(v>=186)&(v<758)
  # weight: feather toward valid-edge
  wgt=np.minimum.reduce([u-2,1397-u,v-186,758-v]).clip(0)
  wgt=np.minimum(wgt,60)/60.0; wgt[~ok]=0
  ui=np.clip(u,0,1398); vi=np.clip(v,0,865)
  u0=ui.astype(int); v0=vi.astype(int); du=(ui-u0)[...,None]; dv=(vi-v0)[...,None]
  s=img[v0,u0]*(1-du)*(1-dv)+img[v0,u0+1]*du*(1-dv)+img[v0+1,u0]*(1-du)*dv+img[v0+1,u0+1]*du*dv
  sl=(slice(iz[0],iz[-1]+1),slice(ix[0],ix[-1]+1))
  acc[sl]+=s*wgt[...,None]; wsum[sl]+=wgt
out=(acc/np.maximum(wsum,1e-6)[...,None]).clip(0,255).astype(np.uint8)
out[wsum<1e-6]=0
Image.fromarray(out).save('data/leafoff-2019-0.4m.jpg',quality=90)
print('coverage',(wsum>0).mean())
