"""Fit a VALID avatar to the game's Ready Player Me skeleton and write a small GLB."""
from glb import *
REPO=os.path.dirname(os.path.dirname(HERE)); REF=G(os.path.join(REPO,'public/models/humans/rpm_male.glb')); RW,RP=worlds(REF.j); RN=REF.j['nodes']; RJ=REF.j['skins'][0]['joints']; RID={RN[k]['name']:k for k in RJ}
RPARENT={n:(RN[RP[k]]['name'] if RP.get(k) in RJ else None) for n,k in RID.items()}
def order():
    out=[]; todo=[n for n,p in RPARENT.items() if p is None]
    while todo: n=todo.pop(0); out.append(n); todo+= [c for c in RPARENT if RPARENT[c]==n]
    return out
ORDER=order(); NAMES=ORDER
def rot(m): u,_,v=np.linalg.svd(m[:3,:3]); return u@v
def between(a,b):
    a=a/np.linalg.norm(a); b=b/np.linalg.norm(b); v=np.cross(a,b); c=a@b; K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return np.eye(3)+K+K@K/(1+c)
CHILD={'Arm':'ForeArm','ForeArm':'Hand','UpLeg':'Leg','Leg':'Foot'}
def build(path,tris,head_imp=5.0,drop=18):
    g=G(path); j=g.j; W,par=worlds(j); sk=j['skins'][0]; ib=g.acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1); js=sk['joints']; nm=[j['nodes'][k]['name'] for k in js]; idx={n:i for i,n in enumerate(nm)}
    def target(i):
        k=js[i]
        while True:
            n=j['nodes'][k]['name']; n={'HeadEnd':'Head'}.get(n,n)
            if n in RID: return NAMES.index(n)
            k=par[k]
    tmap=np.array([target(i) for i in range(len(js))]); JM=np.array([W[k]@ib[i] for i,k in enumerate(js)])
    V=[];N=[];U=[];J=[];Wt=[];I=[];HF=[];off=0; mat=None
    for n in j['nodes']:
        if 'mesh' not in n or 'skin' not in n: continue
        m=j['meshes'][n['mesh']]
        if any(x in m['name'].lower() for x in ('teeth','gland')): continue
        sn=j['skins'][n['skin']]; ibn=g.acc(sn['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1); JMn=np.array([W[k]@ibn[i] for i,k in enumerate(sn['joints'])]); tm=np.array([tmap[js.index(k)] for k in sn['joints']])
        for p in m['primitives']:
            a=p['attributes']; P=g.acc(a['POSITION']).astype(float); q=g.acc(a['NORMAL']).astype(float)[:,:3]; uv=g.acc(a['TEXCOORD_0']).astype(float); jn=g.acc(a['JOINTS_0'],False).astype(int); w=g.acc(a['WEIGHTS_0']).astype(float); w/=w.sum(1,keepdims=True)
            tx=j['materials'][p['material']]['pbrMetallicRoughness']['baseColorTexture'].get('extensions',{}).get('KHR_texture_transform')
            if tx: uv=uv*np.array(tx.get('scale',[1,1]))+np.array(tx.get('offset',[0,0]))
            B=np.einsum('vk,vkij->vij',w,JMn[jn]); V.append(np.einsum('vij,vj->vi',B,np.c_[P,np.ones(len(P))])[:,:3]); r=np.einsum('vij,vj->vi',np.linalg.inv(B[:,:3,:3]).transpose(0,2,1),q); N.append(r/np.linalg.norm(r,axis=1,keepdims=True))
            U.append(uv); J.append(tm[jn]); Wt.append(w); ix=g.acc(p['indices'])[:,0].astype(np.uint32); I.append(ix+off); off+=len(P); hair=j['materials'][p['material']].get('name')=='Hair'; HF.append(np.full(len(P),hair)); mat=mat if hair else p['material']; hmat=p['material'] if hair else locals().get('hmat')
    V,N,U,J,Wt,I,HF=map(np.concatenate,(V,N,U,J,Wt,I,HF))
    # joint positions in the source T-pose, for joints the game knows
    pos={n:W[js[idx[n]]][:3,3].copy() for n in NAMES if n in idx}
    # straighten arms and legs to the reference directions; hands and feet travel along unrotated
    A={n:np.eye(4) for n in NAMES}; new=dict(pos)
    for side in ('Left','Right'):
        for limb in (('Arm','ForeArm','Hand'),('UpLeg','Leg','Foot')):
            at=pos[side+limb[0]].copy()
            if limb[0]=='Arm':
                # the source T-pose raises the collarbones; lower them so the shoulders sit right with arms down
                sh=side+'Shoulder'; a=np.radians(drop)*(-1 if side=='Left' else 1); Rz=np.array([[np.cos(a),-np.sin(a),0],[np.sin(a),np.cos(a),0],[0,0,1]]); M=np.eye(4); M[:3,:3]=Rz; M[:3,3]=pos[sh]-Rz@pos[sh]; A[sh]=M; at=(M@np.r_[at,1])[:3]
            for s in limb:
                n=side+s; R=np.eye(3)
                if s in CHILD: c=side+CHILD[s]; R=between(pos[c]-pos[n],RW[RID[c]][:3,3]-RW[RID[n]][:3,3])
                elif s=='Hand': R=Rl
                M=np.eye(4); M[:3,:3]=R; M[:3,3]=at-R@pos[n]; A[n]=M; new[n]=at.copy(); Rl=R
                if s in CHILD: at=(M@np.r_[pos[side+CHILD[s]],1])[:3]
            root=side+limb[-1]
            for n in NAMES:
                p=n
                while p and p!=root: p=RPARENT[p]
                if p==root and n!=root: A[n]=A[root]; 
                if p==root and n in pos: new[n]=(A[n]@np.r_[pos[n],1])[:3]
            if limb[-1]=='Hand':
                for f in ('Thumb','Index','Middle','Ring','Pinky'):
                    base=new.get(f'{side}Hand{f}1')
                    for k in (1,2,3):
                        n=f'{side}Hand{f}{k}'; c=f'{side}Hand{f}{k+1}'
                        if n not in pos or c not in pos or n not in RID or c not in RID: break
                        R=between(pos[c]-pos[n],RW[RID[c]][:3,3]-RW[RID[n]][:3,3]); M=np.eye(4); M[:3,:3]=R; M[:3,3]=base-R@pos[n]; A[n]=M; new[n]=base.copy(); base=(M@np.r_[pos[c],1])[:3]; A[c]=M; new[c]=base.copy()
    AM=np.array([A[n] for n in NAMES]); B=np.einsum('vk,vkij->vij',Wt,AM[J]); V=np.einsum('vij,vj->vi',B,np.c_[V,np.ones(len(V))])[:,:3]; N=np.einsum('vij,vj->vi',B[:,:3,:3],N); N/=np.linalg.norm(N,axis=1,keepdims=True)
    # same hip height as the reference, so the clips' hip motion keeps the feet on the ground
    floor=V[:,1].min(); leg=(new['LeftUpLeg'][1]+new['RightUpLeg'][1])/2-floor; k=(RW[RID['LeftUpLeg']][1,3])/leg
    f=lambda p:np.array([p[0],p[1]-floor,p[2]])*k
    V=(V-[0,floor,0])*k; new={n:f(p) for n,p in new.items()}
    hy=RW[RID['Hips']][1,3]; new['Hips']=np.array([0,hy,(new['LeftUpLeg'][2]+new['RightUpLeg'][2])/2+RW[RID['Hips']][2,3]-RW[RID['LeftUpLeg']][2,3]])
    JW={}
    for n in NAMES:
        M=np.eye(4); M[:3,:3]=rot(RW[RID[n]])
        M[:3,3]=new[n] if n in new else (JW[RPARENT[n]]@np.linalg.inv(np.r_[np.c_[rot(RW[RID[RPARENT[n]]]),RW[RID[RPARENT[n]]][:3,3]],[[0,0,0,1]]])@RW[RID[n]])[:3,3]
        JW[n]=M
    # merge duplicate influences, keep the four strongest
    D=np.zeros((len(V),len(NAMES)),np.float32); np.add.at(D,(np.arange(len(V))[:,None],J),Wt)
    # simplify
    key=np.round(V*2e4).astype(np.int64); _,grp=np.unique(key,axis=0,return_inverse=True); grp=grp.reshape(-1).astype(np.int32)
    hd=D[:,[NAMES.index(x) for x in('Head','Neck')]].sum(1); fing=D[:,[i for i,n in enumerate(NAMES) if 'Hand' in n and n[-1].isdigit()]].sum(1); eye=D[:,[NAMES.index('LeftEye'),NAMES.index('RightEye')]].sum(1)
    imp=(1+head_imp*hd+0.4*fing-.5*eye).astype(np.float32); attr=np.c_[U*1.5].astype(np.float32); I=I.copy(); n0=len(I)//3
    P32=V.astype(np.float32).copy(order='C'); fp=lambda a,t:a.ctypes.data_as(C.POINTER(t))
    T3=I.reshape(-1,3); isH=HF[T3[:,0]]; nh=int(isH.sum()); parts=[]
    for sel,goal in ((~isH,tris-min(nh,int(tris*.22))),(isH,int(tris*.22))):
        X=T3[sel].astype(np.uint32).copy(order='C').reshape(-1)
        if not len(X): parts.append(X); continue
        k2=L.simplify(fp(P32,C.c_float),fp(grp,C.c_int),fp(attr,C.c_float),attr.shape[1],fp(imp,C.c_float),len(V),fp(X,C.c_uint32),len(X)//3,goal); parts.append(X[:k2*3])
    nb=len(parts[0]); I=np.concatenate(parts); nt=len(I)//3
    use,I=np.unique(I,return_inverse=True); I=I.reshape(-1); V,N,U,D=V[use],N[use],U[use],D[use]
    top=np.argsort(-D,1)[:,:4]; w4=np.take_along_axis(D,top,1); w4/=w4.sum(1,keepdims=True)
    M=j['materials'][mat]; t=lambda x:j['textures'][x['index']]; src=lambda T:T.get('source',T.get('extensions',{}).get('EXT_texture_webp',{}).get('source'))
    col=g.img(src(t(M['pbrMetallicRoughness']['baseColorTexture']))).convert('RGB'); nor=g.img(src(t(M['normalTexture']))).convert('RGB') if 'normalTexture' in M else None
    hc=g.img(src(t(j['materials'][hmat]['pbrMetallicRoughness']['baseColorTexture']))) if nh else None
    return dict(nb=nb,hair=hc,V=V,N=N,U=U,J=top,W=w4,I=I,JW=JW,col=col,nor=nor,tris=(n0,nt),mat=M)
