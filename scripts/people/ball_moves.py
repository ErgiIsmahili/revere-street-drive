"""Bakes the dribbling clips (public/models/anims/ball_*.glb) from Carnegie Mellon basketball captures.

    python3 scripts/people/ball_moves.py <folder with the .bvh files named below>

The files are in https://github.com/una-dinosauria/cmu-mocap under data/006 and data/102. Everything is
right-handed; the game mirrors the clips for the left hand. Each clip also moves a point named "Ball".
"""
import sys,json
SRC_DIR=sys.argv[1] if __name__=='__main__' and len(sys.argv)>1 else '/tmp/src/bvh'
from retarget import *
ATH=G(os.path.join(REPO,'public/models/people/hooper.glb')); AW,_=worlds(ATH.j); AID={n['name']:i for i,n in enumerate(ATH.j['nodes'])}
LOC={n:(np.linalg.inv(AW[AID[RPARENT[n]]])@AW[AID[n]] if RPARENT[n] else AW[AID[n]].copy()) for n in NAMES}
BALL=.125*2.07/1.88  # the game's ball, in this model's own size (he is 2.07 tall in the file and 1.88 in the game)
FPS=60; UP=np.array([0,1.,0])
PALM={s:rot(REST[s+'Hand']).T@-UP for s in('Left','Right')}; FING={s:rot(REST[s+'Hand']).T@((REST[s+'HandMiddle1'][:3,3]-REST[s+'Hand'][:3,3])/np.linalg.norm(REST[s+'HandMiddle1'][:3,3]-REST[s+'Hand'][:3,3])) for s in('Left','Right')}
ANK,TOE=AW[AID['LeftFoot']][1,3],AW[AID['LeftToeBase']][1,3]
def body(q,hips):
    Wd={}
    for n in NAMES:
        L=LOC[n].copy(); L[:3,:3]=quat(q[n])
        if n=='Hips': L[:3,3]=hips
        Wd[n]=Wd[RPARENT[n]]@L if RPARENT[n] else L
    return Wd
def sink(Wd): return min(Wd['LeftFoot'][1,3]-ANK,Wd['RightFoot'][1,3]-ANK,Wd['LeftToeBase'][1,3]-TOE,Wd['RightToeBase'][1,3]-TOE)
def mul(a,b): x1,y1,z1,w1=a; x2,y2,z2,w2=b; return np.array([w1*x2+x1*w2+y1*z2-z1*y2,w1*y2-x1*z2+y1*w2+z1*x2,w1*z2+x1*y2-y1*x2+z1*w2,w1*w2-x1*x2-y1*y2-z1*z2])
inv=lambda q:q*[-1,-1,-1,1]; ID=np.array([0,0,0,1.])
def smooth(X,s): from scipy.ndimage import gaussian_filter1d as g; return g(X,s,axis=0,mode='wrap')
def take(name,t0,dur,closed=True):
    """One stretch of a recording as {joint: quaternions}, hips path (moving on the spot) and speed over the ground."""
    F,P=frames_of(f'{SRC_DIR}/{name}.bvh',t0,t0+dur,FPS); n=len(F)-1; Q={j:np.array([f[0][j] for f in F]) for j in NAMES}; hy=np.array([f[1] for f in F])
    for j in NAMES:
        for k in range(1,n+1):
            if Q[j][k]@Q[j][k-1]<0: Q[j][k]*=-1
    b=Bvh(f'{SRC_DIR}/{name}.bvh'); _,Pw=b.world(); k_=(REST['LeftUpLeg'][1,3]-REST['LeftFoot'][1,3])/(Pw['LeftUpLeg'][0,1]-Pw['LeftFoot'][0,1]); X=P*k_; vel=(X[-1]-X[0])/dur; t=np.arange(n+1)[:,None]/n
    if closed:
        # fold the small mismatch between the last frame and the first evenly into the loop
        for j in NAMES:
            d=mul(inv(Q[j][n]),Q[j][0]); d=d if d[3]>0 else -d; Q[j]=np.array([mul(Q[j][k],slerp(ID,d,k/n)) for k in range(n+1)])[:n]
        hy=(hy+(hy[0]-hy[n])*t[:,0])[:n]; X=(X-X[0]-(X[-1]-X[0])*t)[:n]
    else: X=X-X[0]-(X[-1]-X[0])*t
    X=X-X.mean(0); return dict(Q=Q,hips=np.stack([X[:,0],hy,X[:,2]+LOC['Hips'][2,3]],1),dur=dur,vel=vel)
def clip(name):
    """An existing running clip at the same frame rate."""
    g=G(os.path.join(REPO,'public/models/anims',name+'.glb')); an=g.j['animations'][0]; C={}; dur=0
    for c in an['channels']:
        s=an['samplers'][c['sampler']]; nm=g.j['nodes'][c['target']['node']]['name'].replace('mixamorig:',''); T,V=g.acc(s['input'])[:,0],g.acc(s['output']).astype(float); C.setdefault(nm,{})[c['target']['path']]=(T,V); dur=max(dur,T[-1])
    n=round(dur*FPS); Q={j:np.array([at(*C[j]['rotation'],dur*k/n) if j in C and 'rotation' in C[j] else toquat(LOC0[j][:3,:3]) for k in range(n)]) for j in NAMES}; H_=np.array([at(*C['Hips']['translation'],dur*k/n) for k in range(n)]); H_[:,0]=0; H_[:,2]=LOC['Hips'][2,3]; return dict(Q=Q,hips=H_,dur=dur)
def world(c): return [body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]) for k in range(len(c['hips']))]
def set_world(c,k,Wd,j,R): c['Q'][j][k]=toquat(rot(Wd[RPARENT[j]]).T@R)
def limb(c,k,upper,lower,end,target,pole,endR=None):
    """Bend a two-bone limb so its end reaches `target`, with the joint toward `pole`."""
    Wd=body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]); A,B_,C_=(Wd[x][:3,3] for x in(upper,lower,end)); l1,l2=np.linalg.norm(B_-A),np.linalg.norm(C_-B_); d=target-A; D=np.clip(np.linalg.norm(d),abs(l1-l2)+.02,(l1+l2)*.995); d/=np.linalg.norm(d); p=pole-A; p-=d*(p@d); p/=np.linalg.norm(p)+1e-9; co=np.clip((l1*l1+D*D-l2*l2)/(2*l1*D),-1,1); el=A+d*l1*co+p*l1*np.sqrt(1-co*co)
    R=between(B_-A,el-A)@rot(Wd[upper]); set_world(c,k,Wd,upper,R); Wd=body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]); R2=between(Wd[end][:3,3]-Wd[lower][:3,3],A+d*D-Wd[lower][:3,3])@rot(Wd[lower]); set_world(c,k,Wd,lower,R2)
    if endR is not None: Wd=body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]); set_world(c,k,Wd,end,endR)
def axis(a,deg): a=np.asarray(a,float)/np.linalg.norm(a); t=np.radians(deg); K=np.array([[0,-a[2],a[1]],[a[2],0,-a[0]],[-a[1],a[0],0]]); return np.eye(3)+np.sin(t)*K+(1-np.cos(t))*K@K
def fingers(c,side,curl,spread=5):
    """Open hand, lightly curved to the ball (or loosely closed on the free arm)."""
    s=1 if side=='Left' else -1
    for i,f in enumerate(('Index','Middle','Ring','Pinky')):
        for j in(1,2,3): n=f'{side}Hand{f}{j}'; ax=PALM[side]; L=rot(LOC0[n]); fl=np.cross(FING[side],PALM[side]); R=rot(REST[n]).T@rot(REST[side+'Hand']); c['Q'][n][:]=toquat(L@axis(R@fl,curl)@(axis(R@PALM[side],s*(i-1.2)*-spread) if j==1 else np.eye(3)))
    for j in(1,2,3): n=f'{side}HandThumb{j}'; c['Q'][n][:]=toquat(rot(LOC0[n]))
def hand_basis(side,fing,palm):
    f=fing/np.linalg.norm(fing); p=palm-f*(palm@f); p/=np.linalg.norm(p); src=np.stack([FING[side],PALM[side],np.cross(FING[side],PALM[side])],1); return np.stack([f,p,np.cross(f,p)],1)@np.linalg.inv(src)
OFF=.095*1.1  # wrist to the middle of the palm-and-fingers that touch the ball
def ball_path(wrist,fing,dur,level=None):
    """Works out where the ball is from the hand alone. It rides under the hand from the catch, over the top, to the push; then it falls, bounces and comes back under gravity."""
    n=len(wrist); y=wrist[:,1]; v=(np.roll(y,-1)-np.roll(y,1))/2*n/dur; push=int(np.argmin(v)); low_=push+int(np.argmin(np.roll(y,-push)[:n//2])); rise=[k for k in range(low_,low_+n//2) if v[k%n]>.45*v.max()][0]; rel=push+round((low_-push)*.35); cat=max(rise,rel+round(n*.36)); fl=(cat-rel)/n*dur
    under=wrist+np.c_[fing[:,0],np.zeros(n),fing[:,2]]*OFF; under[:,1]-=BALL+.028; B_=under.copy(); a,b=under[rel%n],under[cat%n]; h1,h2=a[1]-BALL,b[1]-BALL; g=9.81
    best=min(np.linspace(.3,.7,81),key=lambda f:abs((h2+.5*g*((1-f)*fl)**2)/((1-f)*fl)/((h1-.5*g*(f*fl)**2)/(f*fl)+g*f*fl)-.82)); t1=best*fl; t2=fl-t1; v1=(h1-.5*g*t1*t1)/t1; v2=(h2+.5*g*t2*t2)/t2
    for k in range(rel,cat+1):
        t=(k-rel)/n*dur; u=t/fl; p=a*(1-u)+b*u; p[1]=a[1]-v1*t-.5*g*t*t if t<t1 else BALL+v2*(t-t1)-.5*g*(t-t1)**2; B_[k%n]=p
    return B_,dict(release=rel/n%1,catch=cat/n%1,floor=(rel/n+t1/dur)%1,drop=round(v1,2),flight=round(fl,2))
def resample(X,phase):
    """Value of a looping path at any point of the loop (0..1)."""
    n=len(X); t=(phase%1)*n; i=int(t); f=t-i; return X[i%n]*(1-f)+X[(i+1)%n]*f
def legs_of(Wd): return [(Wd[s+a][:3,3],Wd[s+b][:3,3]) for s in('Left','Right') for a,b in(('UpLeg','Leg'),('Leg','Foot'),('Foot','ToeBase'))]
def gap(p,segs): return min(np.linalg.norm(p-(a+(b-a)*np.clip((p-a)@(b-a)/((b-a)@(b-a)),0,1))) for a,b in segs)
def dribble(c,arm=None,shift=0,low_=None,high=None,side=0.,ahead=0.,face=.5,upright=0.):
    """Puts the ball in the right hand of clip `c`. The hand follows the clip's own arm, or `arm` from another clip."""
    n=len(c['hips']); Wd=world(c); src=arm or c; Ws=Wd if arm is None else world(arm); m=len(Ws); hs=np.array([x['RightArm'][:3,3] for x in Ws]).mean(0); hc=np.array([x['RightArm'][:3,3] for x in Wd]).mean(0)
    wr=np.array([x['RightHand'][:3,3] for x in Ws]); el=np.array([x['RightForeArm'][:3,3] for x in Ws])
    if low_ is not None: a,b=wr[:,1].min(),wr[:,1].max(); wr=np.c_[wr[:,0],low_+(wr[:,1]-a)*(high-low_)/(b-a),wr[:,2]]
    ph=np.arange(n)/n+shift; W_=np.array([resample(wr-hs*[1,0,1],p) for p in ph])+hc*[1,0,1]+[side,0,ahead]; E_=np.array([resample(el-hs,p) for p in ph])+hc; W_=smooth(W_,1.2)
    flat=np.tile([-.18,0,.98],(n,1)); B_,e=ball_path(W_,flat,c['dur'])
    # wrist: cocked while the ball rides up, snaps down on the push, loose while it is away
    keys=sorted([((e['release']-e['catch'])%1*.45,.30),((e['release']-e['catch'])%1,-.42),((e['release']-e['catch'])%1+.12,-.75),(1.,-.10)]); ks=[(keys[-1][0]-1,keys[-1][1])]+keys
    pitch=smooth(np.array([np.interp((k/n-e['catch'])%1,[x for x,_ in ks],[v for _,v in ks]) for k in range(n)]),1.5)
    fingers(c,'Right',11); fingers(c,'Left',24)
    for k in range(n):
        f=np.array([-.18,pitch[k],.98]); away=1-np.clip((np.linalg.norm(B_[k]-W_[k])-.25)/.15,0,1); to=B_[k]-W_[k]; to/=np.linalg.norm(to); palm=to*away+np.array([0,-1,0])*(1-away); limb(c,k,'RightArm','RightForeArm','RightHand',W_[k],E_[k]+[-.12,-.05,-.12],hand_basis('Right',f,palm))
        # eyes up
        Wn=body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]); H0=rot(Wn['Head']); up=toquat(rot(REST['Head'])); set_world(c,k,Wn,'Head',quat(slerp(toquat(H0),up,face)))
    c['ball']=B_; c['events']=e; W2=world(c); c['clear']=min(gap(B_[k],legs_of(W2[k])) for k in range(n)); c['reach']=max(np.linalg.norm(W2[k]['RightHand'][:3,3]-W_[k]) for k in range(n)); return c
def stance(upper):
    """A low, staggered stand with planted feet under the upper body of another clip. The hips sink as the ball goes down."""
    c=dict(Q={j:q.copy() for j,q in upper['Q'].items()},dur=upper['dur']); n=len(upper['hips']); Wd=world(upper); y=np.array([x['RightHand'][1,3] for x in Wd]); bob=smooth((y-y.min())/np.ptp(y)-.5,2); hy=LOC['Hips'][1,3]-.145+.045*bob
    c['hips']=np.stack([-.015+.012*bob,hy,LOC['Hips'][2,3]-.03+0*bob],1); feet={'Left':(np.array([.225,ANK,.13]),14),'Right':(np.array([-.235,ANK,-.17]),-24)}
    for k in range(n):
        for s,(p,yaw) in feet.items():
            Wn=body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]); limb(c,k,s+'UpLeg',s+'Leg',s+'Foot',p,Wn[s+'UpLeg'][:3,3]+np.array([.30 if s=='Left' else -.30,-.35,.9]),axis(UP,yaw)@rot(AW[AID[s+'Foot']])); c['Q'][s+'ToeBase'][k]=toquat(rot(LOC[s+'ToeBase']))
    return c
def ground(c):
    """Raise or lower the hips so the lower shoe is on the floor whenever a foot is down."""
    d=np.array([sink(x) for x in world(c)]); c['hips'][:,1]-=smooth(np.minimum(d,0),1); return c
def save(name,c,to=None):
    n=len(c['hips']); B=bytearray(); V=[];A=[]
    def acc(a,ty,**k): V.append(dict(buffer=0,byteOffset=len(B),byteLength=a.nbytes)); B.extend(a.tobytes()); A.append(dict(bufferView=len(V)-1,componentType=5126,count=len(a),type=ty,**k)); return len(A)-1
    step=2; loop=c.get('loop',True); K=list(range(0,n,step)); T=[k/FPS for k in K]+([c['dur']] if loop else []); T=np.array(T,np.float32); ti=acc(T,'SCALAR',min=[0.],max=[float(T[-1])]); one=None; ch=[];sa=[]; nodes=[dict(name=j) for j in NAMES]+[dict(name='Ball')]
    def track(i,path,X,ty):
        nonlocal one
        X=np.array([X[k] for k in K]+([X[0]] if loop else []),np.float32)
        if np.abs(X-X[0]).max()<1e-4: one=acc(np.zeros(1,np.float32),'SCALAR',min=[0.],max=[0.]) if one is None else one; sa.append(dict(input=one,output=acc(X[:1],ty)))
        else: sa.append(dict(input=ti,output=acc(X,ty)))
        ch.append(dict(sampler=len(sa)-1,target=dict(node=i,path=path)))
    for i,j in enumerate(NAMES):
        if j.endswith(('4','_End','Eye')): continue
        Q=c['Q'][j].copy()
        for k in range(1,n):
            if Q[k]@Q[k-1]<0: Q[k]*=-1
        track(i,'rotation',Q,'VEC4')
    track(0,'translation',c['hips'],'VEC3'); track(len(NAMES),'translation',c['ball'],'VEC3')
    j=dict(asset=dict(version='2.0',generator='revere-street-drive scripts/people',copyright='Motion from mocap.cs.cmu.edu (free for all uses), NSF EIA-0196217'),scene=0,scenes=[dict(nodes=list(range(len(nodes))))],nodes=nodes,animations=[dict(name=name,channels=ch,samplers=sa)],accessors=A,bufferViews=V,buffers=[dict(byteLength=len(B))]); t=json.dumps(j,separators=(',',':')).encode(); t+=b' '*(-len(t)%4)
    p=os.path.join(to or os.path.join(REPO,'public/models/anims'),name+'.glb'); open(p,'wb').write(struct.pack('<III',0x46546C67,2,28+len(t)+len(B))+struct.pack('<II',len(t),0x4E4F534A)+t+struct.pack('<II',len(B),0x004E4942)+bytes(B)); return len(t)+len(B)
def cross(name,t0,dur,push,catch,lower=0.):
    """A crossover: the right hand throws the ball low across the body and the left hand picks it up."""
    c=take(name,t0,dur,False); n=len(c['hips']); c['loop']=False; c['hips'][:,1]-=lower; Wd=world(c); feet=[{x:(Wd[k][x+'Foot'][:3,3]+[0,lower,0],rot(Wd[k][x+'Foot'])) for x in('Left','Right')} for k in range(n)]
    for k in range(n):
        for x in('Left','Right'): Wn=body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]); limb(c,k,x+'UpLeg',x+'Leg',x+'Foot',feet[k][x][0],Wn[x+'Leg'][:3,3]+[0,0,.4],feet[k][x][1])
    Wd=world(c); from scipy.ndimage import gaussian_filter1d as gf; wr={x:gf(np.array([w[x+'Hand'][:3,3] for w in Wd]),2,axis=0,mode='nearest') for x in('Left','Right')}; el={x:np.array([w[x+'ForeArm'][:3,3] for w in Wd]) for x in('Left','Right')}
    a,b=round((push-t0)*FPS),round((catch-t0)*FPS); side={'Right':np.array([.10,-1,.12]),'Left':np.array([-.10,-1,.12])}; under=lambda x,k:wr[x][k]+np.array([0,0,OFF])+side[x]*(BALL+.028)/np.linalg.norm(side[x]); B_=np.array([under('Right',k) if k<=a else under('Left',k) for k in range(n)]); p,q=B_[a].copy(),under('Left',b); fl=(b-a)/FPS; t1=fl*np.sqrt(max(p[1]-BALL,.05))/(np.sqrt(max(p[1]-BALL,.05))+np.sqrt(max(q[1]-BALL,.05))); g=9.81; v1=(p[1]-BALL-.5*g*t1*t1)/t1; t2=fl-t1; v2=(q[1]-BALL+.5*g*t2*t2)/t2
    for k in range(a,b+1): t=(k-a)/FPS; u=t/fl; B_[k]=p*(1-u)+q*u; B_[k,1]=p[1]-v1*t-.5*g*t*t if t<t1 else BALL+v2*(t-t1)-.5*g*(t-t1)**2
    fingers(c,'Right',11); fingers(c,'Left',11)
    for k in range(n):
        for x,z in(('Right',-1),('Left',1)):
            on=np.clip(1-(k-a)/6,0,1) if x=='Right' else np.clip(1-(b-k)/9,0,1); to=B_[k]-wr[x][k]; to/=np.linalg.norm(to); f=np.array([z*-.10,-.35 if x=='Right' and k>a-3 else -.05,.98]); limb(c,k,x+'Arm',x+'ForeArm',x+'Hand',wr[x][k],el[x][k]+[z*.12,-.02,-.12],hand_basis(x,f,to*on+np.array([z*-.35,-.94,0])*(1-on)))
        Wn=body({j:c['Q'][j][k] for j in NAMES},c['hips'][k]); set_world(c,k,Wn,'Head',quat(slerp(toquat(rot(Wn['Head'])),toquat(rot(REST['Head'])),.6)))
    c['ball']=B_; W2=world(c); c['clear']=min(gap(B_[k],legs_of(W2[k])) for k in range(n)); c['reach']=max(np.linalg.norm(W2[k][x+'Hand'][:3,3]-wr[x][k]) for k in range(n) for x in wr); c['events']=dict(release=a/n,catch=b/n,floor=(a/FPS+t1)/dur); return c
def fit(make,low_,high):
    """Lowest dribble this body can reach without stretching."""
    while True:
        c=make(low_,high)
        if c['reach']<.015 or low_>1.4: return c
        low_+=.02; high=max(high,low_+.26)
def straight(c,deg):
    """The strafing clips lean too far; the game straightens them the same way when it loads them."""
    for j,s in(('Spine',.45),('Spine1',.33),('Spine2',.22),('Neck',-.2)): q=toquat(axis([1,0,0],-deg*s)); c['Q'][j]=np.array([mul(q,x) for x in c['Q'][j]])
    return c
def moves():
    drive=take('102_30',.6,.53); low_arm=take('06_13',17.4,.67); out={}
    out['ball_idle']=fit(lambda l,h:dribble(stance(low_arm),low_=l,high=h,side=-.03,ahead=.02),.70,1.02)
    out['ball_walk']=fit(lambda l,h:dribble(take('06_02',3.6,1.0),low_=l,high=h,side=-.02,ahead=.06),.84,1.18)
    out['ball_drive']=dribble(drive,side=-.04)
    out['ball_side']=fit(lambda l,h:dribble(take('06_09',1.6,.6),low_=l,high=h,side=-.02),.70,1.10)
    out['ball_back']=fit(lambda l,h:dribble(take('06_07',3.4,.9),low_=l,high=h,side=-.03,ahead=.06),.82,1.16)
    for name,src,deg,lo,hi,sd,ah in(('ball_run','run',0,.80,1.16,-.05,.0),('ball_strafe_left','run_strafe_left',20,.76,1.12,-.05,-.05),('ball_strafe_right','run_strafe_right',20,.76,1.12,-.08,-.05),('ball_run_back','run_back',0,.80,1.14,-.05,-.05)):
        out[name]=max((fit(lambda l,h:dribble(straight(clip(src),deg),drive,s,l,h,sd,ah),lo,hi) for s in np.arange(0,1,.1)),key=lambda c:min(c['clear'],.30))
    out['ball_cross']=cross('102_14',.36,.56,.55,.80)
    return out
if __name__=='__main__':
    for n,c in moves().items(): print('%-18s %5.2fs %3d frames %4d KB  ball clears the legs by %.2f m, hand off by %.3f m, speed %s'%(n,c['dur'],len(c['hips']),save(n,ground(c))//1024,c['clear']-BALL,c['reach'],np.round(c['vel'],2) if 'vel' in c else '-'),{k:round(float(v),2) for k,v in c['events'].items()})
