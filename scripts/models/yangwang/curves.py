"""Lines on the right half of the car, as seen in the photos. Each is found in space from all photos that show it."""
import json, os
import numpy as np
from scipy.optimize import least_squares
from scipy.interpolate import BSpline
from scipy.spatial.transform import Rotation as Ro
from marks import SIDE
F=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cameras.json'))); CAM={k:np.array(v) for k,v in F['cams'].items()}; PT={k:np.array(v) for k,v in F['points'].items()}
CROP=dict(s1=('S',0,180,2.6),s2=('S',480,200,2.6),s3=('S',980,260,2.6),a1=('A1',780,220,2.3),b1=('A1',150,100,2.1),a2=('A2',190,130,2.2),b2=('A2',740,110,2.0),f=('F',340,130,3),r1=('R1',60,80,2),q1=('R1',600,110,1.8),r2=('R2',640,190,2.6),q2=('R2',310,200,1.8),c2=('B2',300,120,2.3),d2=('B2',700,100,2.4))
def project(photo,X,near=1):
    c=CAM[photo]; X=np.asarray(X,float)*[SIDE[photo]*near,1,1]; q=Ro.from_rotvec(c[:3]).apply(X)+c[3:6]; f=np.exp(c[6]); return np.stack([f*q[:,0]/q[:,2]+c[7],f*q[:,1]/q[:,2]+c[8]],1)
def px(name,pts):
    ph,x0,y0,k=CROP[name]; return ph,np.array(pts,float)/k+[x0,y0]
def basis(n,t,deg=3):
    kn=np.r_[[0]*deg,np.linspace(0,1,n-deg+1),[1]*deg]; return np.stack([BSpline(kn,np.eye(n)[i],deg)(np.clip(t,0,1-1e-9)) for i in range(n)],1)
def near_line(Q,L):
    """signed offsets of the polyline's points L from the dense projected curve Q"""
    d=((L[:,None]-Q[None])**2).sum(-1); j=d.argmin(1); j=np.clip(j,1,len(Q)-2); t=Q[j+1]-Q[j-1]; t/=np.linalg.norm(t,axis=1)[:,None]+1e-9; e=L-Q[j]; return e[:,0]*-t[:,1]+e[:,1]*t[:,0]
def solve(marks,ends=(None,None),n=7,smooth=.6,plane=None,center=False,start=None,name='',weight=1):
    data=[px(k,v)+(1 if not k.endswith('~') else -1,) for k,v in marks.items()]
    a,b=[PT[e] if isinstance(e,str) else (None if e is None else np.array(e,float)) for e in ends]
    if start is None: start=[a if a is not None else b, b if b is not None else a]
    S=np.array([PT[p] if isinstance(p,str) else p for p in start],float); u=np.linspace(0,1,len(S)); c0=np.stack([np.interp(np.linspace(0,1,n),u,S[:,k]) for k in range(3)],1)
    B=basis(n,np.linspace(0,1,160)); 
    def r(v):
        C=v.reshape(n,3); X=B@C; out=[]
        for ph,L,s in data: out.append(near_line(project(ph,X,s),L)/1.5*weight)
        out.append((np.diff(C,2,axis=0)*n*n*smooth*.35).reshape(-1))
        g=np.linalg.norm(np.diff(C,axis=0),axis=1); out.append((g-g.mean())*8)
        if a is not None: out.append((C[0]-a)*150)
        if b is not None: out.append((C[-1]-b)*150)
        if plane is not None: out.append((C@np.array(plane[:3])-plane[3])*60)
        if center: out.append(C[-1:,0]*500); out.append((C[-1,1:]-C[-2,1:])*40)
        return np.concatenate(out)
    s=least_squares(r,c0.reshape(-1),loss='soft_l1',f_scale=2,max_nfev=300); C=s.x.reshape(n,3); X=B@C
    e=[float(np.sqrt((near_line(project(ph,X,sg),L)**2).mean())) for ph,L,sg in data]
    if name: print(f'{name:8s}',' '.join(f'{d[0]}:{x:.1f}' for d,x in zip(data,e)),'from',X[0].round(3),'to',X[-1].round(3))
    return X
def ray(crop,pts,x):
    """where the lines of sight to `pts` are `x` to the side of the middle"""
    ph,L=px(crop,pts); c=CAM[ph]; R=Ro.from_rotvec(c[:3]); eye=-R.inv().apply(c[3:6]); f=np.exp(c[6]); d=R.inv().apply(np.c_[(L-c[7:9])/f,np.ones(len(L))]); s=SIDE[ph]
    eye=eye*[s,1,1]; d=d*[s,1,1]; k=(np.asarray(x)-eye[0])/d[:,0]; return eye+d*k[:,None]
def side_poly(marks,x): return np.vstack([ray(k,v,x) for k,v in marks])
