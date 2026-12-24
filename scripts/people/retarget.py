"""Puts motion capture onto the game's skeleton."""
from bvh import *
from clean_run import *
MAP={'LeftUpLeg':'LeftUpLeg','LeftLeg':'LeftLeg','LeftFoot':'LeftFoot','LeftToeBase':'LeftToeBase','Hips':'Hips','Spine':'LowerBack','Spine1':'Spine','Spine2':'Spine1','Neck':'Neck1','Head':'Head','LeftShoulder':'LeftShoulder','LeftArm':'LeftArm','LeftForeArm':'LeftForeArm','LeftHand':'LeftHand'}
MAP.update({k.replace('Left','Right'):v.replace('Left','Right') for k,v in list(MAP.items()) if k.startswith('Left')})
AIM={'UpLeg':'Leg','Leg':'Foot','Arm':'ForeArm','ForeArm':'Hand'}
def frames_of(path,t0,t1,fps=30,yaw=None):
    """Game poses (rotations, hip height) between two times, turned to face forward."""
    b=Bvh(path); R,P=b.world(); K=np.round(np.arange(t0,t1+1e-6,1/fps)*b.fps).astype(int); K=K[K<b.n]
    fwd=np.einsum('nij,j->ni',R['Hips'][K],[0,0,1.]); y=np.arctan2(fwd[:,0].mean(),fwd[:,2].mean()) if yaw is None else yaw; Y=np.array([[np.cos(-y),0,np.sin(-y)],[0,1,0],[-np.sin(-y),0,np.cos(-y)]])
    hip0=P['Hips'][0,1]-min(P['LeftFoot'][0,1],P['RightFoot'][0,1]); out=[]; floor=np.percentile(np.minimum(P['LeftFoot'][1:,1],P['RightFoot'][1:,1]),2); k_=(REST['LeftUpLeg'][1,3]-REST['LeftFoot'][1,3])/((P['LeftUpLeg'][0,1]-P['LeftFoot'][0,1]))
    for k in K:
        W={}
        for n in NAMES:
            if n in MAP: s=MAP[n]; W[n]=Y@R[s][k]@R[s][0].T@rot(REST[n])
        for side in('Left','Right'):
            for a,c in AIM.items():
                n,m=side+a,side+c; d=Y@(P[MAP[m]][k]-P[MAP[n]][k]); have=W[n]@(rot(REST[n]).T@(REST[m][:3,3]-REST[n][:3,3])); W[n]=between(have,d)@W[n]
        q={}
        for n in NAMES:
            p=RPARENT[n]; q[n]=toquat(W[n]) if p is None else toquat(W[p].T@W[n]) if n in W and p in W else toquat(LOC0[n][:3,:3])
            if n not in W: W[n]=W[p]@LOC0[n][:3,:3]
        out.append((q,(P['Hips'][k,1]-P['Hips'][0,1])*k_+REST['Hips'][1,3]))
    lift=np.percentile([low(fk(*f)) for f in out],10); return [(q,h-lift) for q,h in out],P['Hips'][K]@Y.T
