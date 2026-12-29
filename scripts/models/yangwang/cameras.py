"""Works out from the marks where each photo was taken, and where on the car each point is. Writes cameras.json."""
import json, os
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Ro
from marks import M, SIDE, CENTER
names=sorted({n.rstrip('~') for n in M}); idx={n:i for i,n in enumerate(names)}
cams=['S','A1','A2','F','R1','R2','B2']
W,H=1527,789
# first guesses: where the camera stands, and what it looks at
G=dict(S=((9,1.2,0),(0,.6,0),1700),A1=((3.2,1.6,-6),(0,.6,-.4),1300),A2=((-3.2,1.6,-6),(0,.6,-.4),1300),F=((0,1.2,-8.5),(0,.6,0),2200),R1=((2.8,1.5,5.8),(0.2,.6,.6),1300),R2=((-3.5,1.4,6.5),(-.2,.6,.6),1500),B2=((-3,2,-5.5),(0,.5,-.5),1300))
C0={}
def look(eye,at):
    f=np.subtract(at,eye).astype(float); f/=np.linalg.norm(f); r=np.cross(f,[0,1,0]); r/=np.linalg.norm(r); u=np.cross(r,f)
    R=np.array([r,-u,f]); return Ro.from_matrix(R).as_rotvec(), -R@np.array(eye,float)
obs=[]
for n,d in M.items():
    far=n.endswith('~')
    for c,(x,y) in d.items():
        obs.append((idx[n.rstrip('~')],cams.index(c),SIDE[c]*(-1 if far else 1),x,y))
pi,ci,sg,ox,oy=(np.array(a) for a in zip(*obs))
P0=np.zeros((len(names),3)); P0[:,0]=.8;P0[:,1]=.6
soft=dict(roof=(0,1.295,.1),tip=(0,.46,-2.588),stern=(.3,.5,2.375))
hint=dict(hubF=(.93,.357,-1.45),hubR=(.93,.357,1.45))
for n in names:
    if n in M and 'S' in M[n]:
        x,y=M[n]['S']; P0[idx[n]]=(.85,.357+(513-y)/315,-(x-776)/315)
    if n[:4] in('lamp','hood','lipC','sens','spl','tong') and 'S' not in M.get(n,{}): P0[idx[n]]=(.55,.6,-2)
    if n[:2] in('ws','di') : P0[idx[n]]=(.6,.95,-.6)
    if n in('segT','segB','panI','fin1','fin2','difI','lipR','tailC'): P0[idx[n]]=(.5,.6,2.2)
for n,p in hint.items(): P0[idx[n]]=p
for n,p in soft.items(): P0[idx[n]]=p
P0[idx['badgeF']]=(0,.6,-2.2);P0[idx['badgeR']]=(0,.8,2.2)
x0=[]
for c in cams:
    rv,t=look(*G[c][:2]); cx,cy=C0.get(c,(W/2,H/2)); x0+=[*rv,*t,np.log(G[c][2]),cx,cy]
nc=9*len(cams); x0=np.r_[x0,P0.reshape(-1)]
cen=[idx[n] for n in CENTER]
def project(cam,X):
    q=Ro.from_rotvec(cam[:3]).apply(X)+cam[3:6]; f=np.exp(cam[6]); return f*q[:,0]/q[:,2]+cam[7], f*q[:,1]/q[:,2]+cam[8]
def res(v,full=False):
    K=v[:nc].reshape(-1,9); P=v[nc:].reshape(-1,3); r=[]
    for k in range(len(cams)):
        m=ci==k; X=P[pi[m]]*np.c_[sg[m],np.ones(m.sum()),np.ones(m.sum())]
        u,w=project(K[k],X); r.append(np.c_[u-ox[m],w-oy[m]])
    e=np.vstack(r)
    if full: return e
    pr=[]
    for n,p in hint.items(): pr+=[(P[idx[n]][1]-p[1])*3000,(P[idx[n]][2]-p[2])*3000,(P[idx[n]][0]-p[0])*60]
    pr+=[(P[idx['cutA']][0]-1.010)*400,(P[idx['stripA']][0]-.985)*150,(P[idx['hubF']][0]-.95)*100]
    pr+=[(P[idx['roof']][1]-1.295)*800,(P[idx['tip']][2]+2.588)*500,(P[idx['stern']][2]-2.375)*500,(P[idx['stern']][0]-.3)*50]
    for i in cen: pr.append(P[i][0]*3000)
    for k in range(len(cams)):
        cx,cy=C0.get(cams[k],(W/2,H/2)); pr+=[(K[k][7]-cx)/40,(K[k][8]-cy)/40]
    pr+=list(((P-P0)*[.6,.6,.6]).reshape(-1))
    return np.r_[e.reshape(-1)/2.5,pr]
s=least_squares(res,x0,loss='soft_l1',f_scale=1.5,max_nfev=400,x_scale='jac')
v=s.x; e=res(v,True); order=np.concatenate([np.where(ci==k)[0] for k in range(len(cams))])
K=v[:nc].reshape(-1,9);P=v[nc:].reshape(-1,3)
for k,c in enumerate(cams):
    m=ci[order]==k; R=Ro.from_rotvec(K[k][:3]); eye=-R.inv().apply(K[k][3:6]); print(c,'rms %.1f'%np.sqrt((e[m]**2).sum(1).mean()),'f %.0f'%np.exp(K[k][6]),'pp',K[k][7:].round(),'eye',eye.round(2))
bad=np.hypot(*e.T); 
for j in np.argsort(-bad)[:16]: o=order[j]; print(names[pi[o]],cams[ci[o]],e[j].round(1))
for n in names: print(f'{n:8s}',P[idx[n]].round(3), ' '.join(M.get(n,{}).keys()), '~' if n+'~' in M else '')
json.dump(dict(cams={c:K[k].round(6).tolist() for k,c in enumerate(cams)},points={n:P[idx[n]].round(5).tolist() for n in names}),open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cameras.json'), 'w'))
