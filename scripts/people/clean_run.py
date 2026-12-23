"""Make natural run and jog clips: even left and right steps, bent pumping arms, a slight forward lean and a level head.

The original clips (Ready Player Me animation library) are uneven, bend the back too far and keep
the arms nearly straight. This averages the two half-strides, sets the lean, and rebuilds the arm
swing from the leg swing. Needs the original clips:

    git show 759eae3:public/models/anims/run.glb > originals/run.glb   (same for jog.glb)
    python3 scripts/people/clean_run.py originals
"""
import sys
from fit import *
REST={n:RW[RID[n]] for n in NAMES}; LOC0={n:(np.linalg.inv(REST[RPARENT[n]])@REST[n] if RPARENT[n] else REST[n].copy()) for n in NAMES}
for n in NAMES: LOC0[n][:3,:3]=rot(LOC0[n])
def slerp(a,b,t):
    d=a@b
    if d<0: b=-b; d=-d
    if d>.9995: q=a+(b-a)*t; return q/np.linalg.norm(q)
    th=np.arccos(d); return (np.sin((1-t)*th)*a+np.sin(t*th)*b)/np.sin(th)
def load(name):
    g=G(os.path.join(SRC,name+'.glb')); an=g.j['animations'][0]; C={}
    for c in an['channels']:
        s=an['samplers'][c['sampler']]; n=g.j['nodes'][c['target']['node']]['name'].replace('mixamorig:',''); C.setdefault(n,{})[c['target']['path']]=(g.acc(s['input'])[:,0],g.acc(s['output']).astype(float))
    return C,max(v['rotation'][0][-1] for v in C.values() if 'rotation' in v)
def at(T,X,t):
    i=int(np.clip(np.searchsorted(T,t)-1,0,len(T)-2)); f=np.clip((t-T[i])/(T[i+1]-T[i]+1e-9),0,1); a,b=X[i],X[i+1]
    return slerp(a/np.linalg.norm(a),b/np.linalg.norm(b),f) if len(a)==4 else a+(b-a)*f
Rx=lambda d:np.array([[1,0,0],[0,np.cos(np.radians(d)),-np.sin(np.radians(d))],[0,np.sin(np.radians(d)),np.cos(np.radians(d))]])
sw=lambda n:n.replace('Left','#').replace('Right','Left').replace('#','Right')
mir=lambda q:np.array([q[0],-q[1],-q[2],q[3]])
def fk(q,hy):
    W={}
    for n in NAMES:
        L=LOC0[n].copy(); L[:3,:3]=quat(q[n])
        if n=='Hips': L[:3,3]=[0,hy,LOC0[n][2,3]]
        W[n]=W[RPARENT[n]]@L if RPARENT[n] else L
    return W
A0,T0=REST['LeftFoot'][1,3],REST['LeftToeBase'][1,3]
low=lambda W:min(W['LeftFoot'][1,3]-A0,W['RightFoot'][1,3]-A0,W['LeftToeBase'][1,3]-T0,W['RightToeBase'][1,3]-T0)
pitch=lambda R:np.degrees(np.arctan2(R[2,1],R[1,1]))
def clean(name,lean,swing,back,elbow,N=32):
    C,dur=load(name); F=[]
    for k in range(N):
        t=dur*k/N; q={n:(at(*C[n]['rotation'],t) if n in C and 'rotation' in C[n] else toquat(LOC0[n][:3,:3])) for n in NAMES}; F.append((q,at(*C['Hips']['translation'],t)[1]))
    S=[]
    for k in range(N):
        a,b=F[k],F[(k+N//2)%N]; S.append(({n:slerp(a[0][n],mir(b[0][sw(n)] if sw(n) in b[0] else b[0][n]),.5) for n in NAMES},(a[1]+b[1])/2))
    Ws=[fk(*s) for s in S]; ground=[low(w) for w in Ws]
    mean={n:np.mean([pitch(rot(w[n])) for w in Ws]) for n in('Hips','Spine','Spine1','Spine2','Neck')}; hd=np.mean([np.degrees(np.arcsin(rot(w['Head'])[1,2])) for w in Ws]); print(name,'dur',round(dur,3),'lean before',{k:round(v) for k,v in mean.items()},'face',round(hd))
    th={s:np.array([np.degrees(np.arctan2(-rot(w[s+'UpLeg'])[2,1]*-1,-rot(w[s+'UpLeg'])[1,1])) for w in Ws]) for s in('Left','Right')}
    out=[]; tgt=dict(Hips=lean*.55,Spine=lean*.7,Spine1=lean*.95,Spine2=lean*1.1,Neck=lean*.8)
    for k in range(N):
        w=Ws[k]; q0,hy=S[k]; R={n:rot(w[n]) for n in NAMES}
        for n in tgt: R[n]=Rx(tgt[n]-mean[n])@R[n]
        R['Head']=Rx(hd-2)@R['Head']
        for side,o in(('Left','Right'),('Right','Left')):
            sgn=1 if side=='Left' else -1; r=th[o]; s=(th[o][k]-(r.max()+r.min())/2)/((r.max()-r.min())/2); chest=R['Spine2']@np.linalg.inv(rot(REST['Spine2'])); yaw=np.arctan2(chest[0,2],chest[2,2])*.55; Y=np.array([[np.cos(yaw),0,np.sin(yaw)],[0,1,0],[-np.sin(yaw),0,np.cos(yaw)]])@Rx(lean*.8)
            a=np.radians(s*swing-back); out_=np.radians(13); u=np.array([sgn*np.sin(out_),-np.cos(out_)*np.cos(a),np.cos(out_)*np.sin(a)]); e=np.radians(elbow+12*s); fd=np.cos(e)*np.array([0,-np.cos(a),np.sin(a)])+np.sin(e)*np.array([0,np.sin(a),np.cos(a)]); fd=fd+np.array([-sgn*.30*(.5+.5*s)-sgn*.06,0,0]); fd/=np.linalg.norm(fd)
            u,fd=Y@u,Y@fd; h=np.cross(fd,u); h/=np.linalg.norm(h); h*=np.sign(h[0]*-sgn) or 1
            fr=lambda y,z:np.stack([np.cross(y,z-y*(z@y))/np.linalg.norm(np.cross(y,z-y*(z@y))),y,(z-y*(z@y))/np.linalg.norm(z-y*(z@y))],1)
            R[side+'Arm']=fr(u,h); R[side+'ForeArm']=fr(fd,h); R[side+'Hand']=fr(fd+np.array([0,.06,0]),h)
            R[side+'Shoulder']=R['Spine2']@rot(REST['Spine2']).T@rot(REST[side+'Shoulder'])
        q={}
        for n in NAMES:
            p=RPARENT[n]
            if 'Hand' in n and n[-1].isdigit(): # relaxed half-closed fingers
                L=LOC0[n][:3,:3]; f=np.radians(18 if 'Thumb' in n else {'1':38,'2':46,'3':30}.get(n[-1],0)); ax=np.array([1,0,0]) if 'Thumb' not in n else np.array([0,0,1 if 'Left' in n else -1]); K=np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]]); q[n]=toquat(L@(np.eye(3)+np.sin(f)*K+(1-np.cos(f))*K@K)); continue
            if p is None: q[n]=toquat(R[n]); continue
            q[n]=toquat((R[p].T@R[n]) if n in R else LOC0[n][:3,:3])
        W=fk(q,hy); hy+=max(ground[k],0)-low(W); out.append((q,hy))
    return out,dur,ground
def write(path,frames,dur,name):
    N=len(frames); B=bytearray(); V=[];A=[]
    def acc(a,ty,**k): V.append(dict(buffer=0,byteOffset=len(B),byteLength=a.nbytes)); B.extend(a.tobytes()); A.append(dict(bufferView=len(V)-1,componentType=5126,count=len(a),type=ty,**k)); return len(A)-1
    T=np.linspace(0,dur,N+1).astype(np.float32); ti=acc(T,'SCALAR',min=[0.],max=[float(T[-1])]); ch=[];sa=[]
    for i,n in enumerate(NAMES):
        Q=[frames[k%N][0][n] for k in range(N+1)]
        for k in range(1,N+1):
            if Q[k]@Q[k-1]<0: Q[k]=-Q[k]
        sa.append(dict(input=ti,output=acc(np.array(Q,np.float32),'VEC4'),interpolation='LINEAR')); ch.append(dict(sampler=len(sa)-1,target=dict(node=i,path='rotation')))
    P=np.array([[0,frames[k%N][1],LOC0['Hips'][2,3]] for k in range(N+1)],np.float32); sa.append(dict(input=ti,output=acc(P,'VEC3'),interpolation='LINEAR')); ch.append(dict(sampler=len(sa)-1,target=dict(node=0,path='translation')))
    nodes=[dict(name=n,translation=LOC0[n][:3,3].round(6).tolist(),rotation=toquat(LOC0[n][:3,:3]).round(7).tolist(),**({'children':[NAMES.index(c) for c in NAMES if RPARENT[c]==n]} if any(RPARENT[c]==n for c in NAMES) else {})) for n in NAMES]
    j=dict(asset=dict(version='2.0',generator='revere-street-drive scripts/people'),scene=0,scenes=[dict(nodes=[0])],nodes=nodes,animations=[dict(name=name,channels=ch,samplers=sa)],accessors=A,bufferViews=V,buffers=[dict(byteLength=len(B))]); t=json.dumps(j,separators=(',',':')).encode(); t+=b' '*(-len(t)%4)
    open(path,'wb').write(struct.pack('<III',0x46546C67,2,28+len(t)+len(B))+struct.pack('<II',len(t),0x4E4F534A)+t+struct.pack('<II',len(B),0x004E4942)+bytes(B)); return 28+len(t)+len(B)
if __name__=='__main__':
    SRC=sys.argv[1]
    for name,lean,swing,back,elbow in (('jog',7,24,14,82),('run',12,40,12,88)):
        frames,dur,_=clean(name,lean,swing,back,elbow); write(os.path.join(REPO,'public/models/anims',name+'.glb'),frames,dur,name)
