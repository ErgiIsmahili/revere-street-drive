"""Builds the player and his rival in public/models/people from Microsoft Rocketbox characters (MIT License).

Needs these folders from https://github.com/microsoft/Microsoft-Rocketbox, each with its .fbx and its
textures in one place:

    python3 scripts/people/rocketbox.py athletes Sports_Male_04 Sports_Male_03 [output folder]
    python3 scripts/people/rocketbox.py street Sports_Male_04 Male_Adult_20 [output folder]

All of them share one skeleton, so heads and bodies can be swapped. `athletes` puts the second man's head
on the first one's jersey and shorts, with the arms and legs tinted to match his face. `street` puts the
first man's head on the second one's clothes: what the player wears off the court.
"""
import sys,cv2
from fit import *
from make import write,neutral
from fbx import character
SIDE={'L':'Left','R':'Right'}
PART={'Clavicle':'Shoulder','UpperArm':'Arm','Forearm':'ForeArm','Hand':'Hand','Thigh':'UpLeg','Calf':'Leg','Foot':'Foot','Toe0':'ToeBase'}
FINGER=['Thumb','Index','Middle','Ring','Pinky']
def game_name(b):
    w=b.replace('Bip01','').split()
    if not w or w==['Pelvis']: return 'Hips'
    if w[0] in('Spine','Spine1','Spine2','Neck','Head'): return w[0]
    if w[0] in('LEye','REye'): return SIDE[w[0][0]]+'Eye'
    if w[0] in SIDE:
        s=SIDE[w[0]]; p=w[1]
        if p in PART: return s+PART[p]
        if p.startswith('Finger'): d=p[6:]; return f'{s}Hand{FINGER[int(d[0])]}{int(d[1:] or 0)+1}'
    return 'Head'  # the rest are face bones
def read(path,keep):
    """One row per triangle corner for the materials in `keep` (matched by ending)."""
    ms,B,_=character(path); m=ms[0]; tm=np.array([NAMES.index(game_name(b)) for b in m['bones']]); D=np.zeros((len(m['P']),len(NAMES))); np.add.at(D.T,tm,m['W'].T)
    out=[]
    for k,name in enumerate(m['mats']):
        end=name.split('_')[-1]
        if end not in keep: continue
        c=m['tri'][m['mat'][m['tri'][:,0]]==k].reshape(-1); v=m['vi'][c]; out.append((end,m['P'][v]/100,m['N'][c],m['U'][c],D[v]))
    pos={}
    for b,M in B.items():
        n=game_name(b)
        if n!='Head' or b.endswith('Head'): pos[n]=M[:3,3]/100
    return out,pos
def onto_skeleton(pos):
    """For each game joint, the move from this character's own stance to the game's T-pose, and where the joint ends up."""
    ref=lambda n:RW[RID[n]][:3,3]; A={n:np.eye(4) for n in NAMES}; new=dict(pos)
    def turn(n,R,at): M=np.eye(4); M[:3,:3]=R; M[:3,3]=at-R@pos[n]; A[n]=M; new[n]=at.copy(); return M
    go=lambda M,n:(M@np.r_[pos[n],1])[:3]
    for s in('Left','Right'):
        M=turn(s+'Shoulder',between(pos[s+'Arm']-pos[s+'Shoulder'],ref(s+'Arm')-ref(s+'Shoulder')),pos[s+'Shoulder']); at=go(M,s+'Arm')
        for a,b in(('Arm','ForeArm'),('ForeArm','Hand')):
            R=between(pos[s+b]-pos[s+a],ref(s+b)-ref(s+a)); M=turn(s+a,R,at); at=go(M,s+b)
        d=R@(pos[s+'HandMiddle1']-pos[s+'Hand']); R=between(d,ref(s+'HandMiddle1')-ref(s+'Hand'))@R; H=turn(s+'Hand',R,at)
        for f in FINGER:
            at=go(H,f'{s}Hand{f}1')
            for k in(1,2,3):
                n,c=f'{s}Hand{f}{k}',f'{s}Hand{f}{k+1}'
                if n not in pos: break
                if c in pos: Rf=between(H[:3,:3]@(pos[c]-pos[n]),ref(c)-ref(n))@H[:3,:3] if f!='Thumb' else H[:3,:3]
                M=turn(n,Rf,at); at=go(M,c) if c in pos else at
        at=pos[s+'UpLeg']
        for a,b in(('UpLeg','Leg'),('Leg','Foot')):
            R=between(pos[s+b]-pos[s+a],ref(s+b)-ref(s+a)); M=turn(s+a,R,at); at=go(M,s+b)
        # feet only turn on the spot, so the soles stay flat
        t=pos[s+'ToeBase']-pos[s+'Foot']; r=ref(s+'ToeBase')-ref(s+'Foot'); a=np.arctan2(r[0],r[2])-np.arctan2(t[0],t[2]); R=np.array([[np.cos(a),0,np.sin(a)],[0,1,0],[-np.sin(a),0,np.cos(a)]]); M=turn(s+'Foot',R,at); turn(s+'ToeBase',R,go(M,s+'ToeBase'))
    return A,new
def fit(parts,pos,S=None):
    """`S` moves and scales the man to the size of the game's skeleton. Worked out from his legs unless given."""
    A,new=onto_skeleton(pos); D=np.concatenate([p[4] for p in parts]); D[D<.02]=0; D/=D.sum(1,keepdims=True); V=np.concatenate([p[1] for p in parts]); N=np.concatenate([p[2] for p in parts]); U=np.concatenate([p[3] for p in parts])
    top=np.argsort(-D,1)[:,:4]; w=np.take_along_axis(D,top,1); w/=w.sum(1,keepdims=True)
    key=np.concatenate([np.round(V*2e4),np.round(N*64),np.round(U*8192),top,np.round(w*255)],1).astype(np.int64); _,first,I=np.unique(key,axis=0,return_index=True,return_inverse=True); V,N,U,top,w=V[first],N[first],U[first],top[first],w[first]
    AM=np.array([A[n] for n in NAMES]); T=np.einsum('vk,vkij,vj->vi',w,AM[top],np.c_[V,np.ones(len(V))])[:,:3]
    if S is None: floor=T[:,1].min(); k=RW[RID['LeftUpLeg']][1,3]/((new['LeftUpLeg'][1]+new['RightUpLeg'][1])/2-floor); S=np.diag([k,k,k,1.]); S[1,3]=-floor*k
    f=lambda p:(S@np.r_[p,1])[:3]; new={n:f(p) for n,p in new.items()}; new['Hips']=np.array([0,RW[RID['Hips']][1,3],(new['LeftUpLeg'][2]+new['RightUpLeg'][2])/2+RW[RID['Hips']][2,3]-RW[RID['LeftUpLeg']][2,3]])
    JW={}
    for n in NAMES:
        M=np.eye(4); M[:3,:3]=rot(RW[RID[n]]); p=RPARENT[n]
        M[:3,3]=new[n] if n in new else (JW[p]@np.linalg.inv(np.r_[np.c_[rot(RW[RID[p]]),RW[RID[p]][:3,3]],[[0,0,0,1]]])@RW[RID[n]])[:3,3]
        JW[n]=M
    # Keep the skin in the pose it was sculpted in: each joint's bind matrix undoes the move to the T-pose
    BIND={n:S@np.linalg.inv(S@A[n])@JW[n] for n in NAMES}
    P=(S@np.c_[V,np.ones(len(V))].T).T[:,:3]
    return dict(V=P,N=N,U=U,J=top,W=w,I=I.reshape(-1),JW=JW,BIND=BIND,hair=None,S=S,T=(S@np.c_[T,np.ones(len(T))].T).T[:,:3])
# The body fills the left of the texture, the head the top right, and hair strands sit under the head
W,H=2560,1536; SLOT={'body':(0,0,1536,1536),'head':(1536,0,1024,1024),'opacity':(1536,1024,1024,512)}
def picture(folder,kind,part):
    f=[x for x in sorted(os.listdir(folder)) if x.lower().endswith(f'_{part}_{kind}.tga')]; return np.asarray(Image.open(os.path.join(folder,f[0]))) if f else None
def sheet(pics,fill):
    out=np.zeros((H,W,len(fill)),np.uint8); out[:]=fill
    for part,im in pics.items():
        if im is None: continue
        x,y,w,h=SLOT[part]; im=cv2.resize(im,(w,h),interpolation=cv2.INTER_AREA); out[y:y+h,x:x+w,:im.shape[2]]=im[...,:len(fill)]
    return out
def kit_masks(rgb):
    """Shirt and shorts on the body texture: the blue cloth of the torso, and the pale cloth above the knees."""
    h,w=rgb.shape[:2]; yy,xx=np.mgrid[0:h,0:w]; x,y=xx/w,yy/h; c=rgb.astype(int); torso=(x>.325)&(x<.675)&(y>.04)&(y<.848); skin=c[...,0]>c[...,2]+12
    shirt=torso&~skin&(c.sum(2)>18); shorts=((x<.312)|(x>.69))&(y<.1885)&(abs(c[...,0]-c[...,2])<26)&(c.sum(2)>60)
    k=np.ones((5,5),np.uint8); f=lambda m:cv2.GaussianBlur(cv2.erode(cv2.morphologyEx(cv2.morphologyEx(m.astype(np.uint8)*255,cv2.MORPH_CLOSE,np.ones((25,25),np.uint8)),cv2.MORPH_OPEN,k),np.ones((3,3),np.uint8)),(0,0),1.2)
    return f(shirt),f(shorts)
def white_cloth(rgb,m,levels):
    """Bleach a garment but keep its folds. A second, lighter panel comes out at the second brightness, with a clean edge."""
    L_=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32); on=(m>128).astype(np.float32); light=np.zeros_like(L_)
    if len(levels)>1:
        soft=cv2.GaussianBlur(L_*on,(0,0),5)/np.maximum(cv2.GaussianBlur(on,(0,0),5),1e-3); cut=cv2.threshold(soft[on>0].astype(np.uint8).reshape(-1,1),0,255,cv2.THRESH_OTSU)[0]; light=np.where(cv2.GaussianBlur(on,(0,0),5)>.02,soft,0); light=np.clip((light-cut)/3+.5,0,1)
    # the seam line between two panels would otherwise survive as a dark outline
    out=0
    for share,lv in((1-light,levels[0]),(light,levels[-1])):
        if not (share*on).sum(): continue
        mid=np.median(L_[(share>.95)&(on>0)]); out=out+share*lv*np.clip(1+((L_+5)/(mid+5)-1)*.85,.5 if len(levels)>1 else .3,1.1)
    if len(levels)>1: edge=cv2.GaussianBlur(4*light*(1-light),(0,0),3); edge=np.clip(edge*2,0,1); out=out*(1-edge)+edge*(levels[0]*(1-light)+levels[1]*light)
    t=(m/255.)[...,None]; return (rgb*(1-t)+np.clip(out*255,0,255)[...,None]*t).astype(np.uint8)
def match_skin(body,face,cloth):
    """Shift the arms and legs to the skin tone of the face that goes on top."""
    lab=cv2.cvtColor(body,cv2.COLOR_RGB2LAB).astype(np.float32); skin=(body[...,0].astype(int)>body[...,2].astype(int)+22)&(cloth<40)&(body.sum(2)>150); h,w=face.shape[:2]; neck=cv2.cvtColor(face[int(.56*h):int(.60*h),int(.42*w):int(.58*w)],cv2.COLOR_RGB2LAB).reshape(-1,3).astype(np.float32)
    want,have=np.median(neck,0),np.median(lab[skin],0); s=cv2.GaussianBlur(skin.astype(np.float32),(0,0),2)[...,None]; new=lab.copy(); new[...,0]=lab[...,0]*(want[0]/have[0]); new[...,1:]+=want[1:]-have[1:]; return np.where(s>.02,cv2.cvtColor(np.clip(lab*(1-s)+new*s,0,255).astype(np.uint8),cv2.COLOR_LAB2RGB),body)
def frame(m,part_of,side):
    """Where the chest or back lies on the texture: middle, then change per meter to the right, then per meter up."""
    T,U=m['T'],m['U']; h=T[:,1].max(); z=m['TN'][:,2]*side; s=part_of&(z>.5)&(abs(T[:,0])<.14)&(T[:,1]>.60*h)&(T[:,1]<.77*h); A=np.c_[np.ones(s.sum()),T[s,0],T[s,1]-(.70 if side>0 else .705)*h]; c,_,_,_=np.linalg.lstsq(A,U[s],rcond=None); return [round(float(v),5) for v in np.r_[c[0],c[1]*side,c[2]]]
def gather(body_dir,head_dir,head_parts):
    """One man's body and another's head, with their texture positions moved to where the shared sheet has them."""
    fb=lambda d:os.path.join(d,[f for f in os.listdir(d) if f.lower().endswith('.fbx')][0]); parts,pos=read(fb(body_dir),('body',)); parts+=read(fb(head_dir),head_parts)[0]
    for i,(k,P,N,U,D) in enumerate(parts):
        x,y,w,h=SLOT[k]; u=np.c_[U[:,0],1-U[:,1]]; pad=1/w; u=np.clip(u,pad,1-pad); parts[i]=(k,P,N,np.c_[(x+u[:,0]*w)/W,(y+u[:,1]*h)/H],D)
    return parts,pos
def redye(rgb,where,to,brightest):
    """Give the cloth in `where` a new colour. Folds, seams and wear stay as light and dark as they were."""
    L_=rgb@np.float32([.299,.587,.114]); shade=np.clip((L_+4)/(np.median(L_[where])+4),0,brightest)**.9; t=cv2.GaussianBlur(where.astype(np.float32),(0,0),1)[...,None]; return rgb*(1-t)+shade[...,None]*np.float32(to)*t
def open_edge(P):
    """The longest open edge of a mesh with one row per triangle corner: which row belongs to which point, and the points along the edge."""
    _,first,at=np.unique(np.round(P*1e4).astype(int),axis=0,return_index=True,return_inverse=True); at=at.reshape(-1); t=at.reshape(-1,3); E={(int(q[i]),int(q[(i+1)%3])) for q in t for i in range(3)}; after={a:b for a,b in E if (b,a) not in E}; loops=[]
    while after:
        a,b=after.popitem(); loop=[a]
        while b in after: loop.append(b); b=after.pop(b)
        loops.append(loop)
    return at,first,max(loops,key=len)
def close_collar(parts):
    """The hood was cut for another neck. Pull its inner edge in until it goes just under this man's skin, and let it move with his neck."""
    (bk,P,N,U,D),head=parts; at,first,ring=open_edge(P); _,hf,neck=open_edge(head[1]); neck=hf[neck]; Q,QD=head[1][neck],head[4][neck]; mid=np.array([0,0,Q[:,2].mean()]); turn=lambda p:np.arctan2(p[:,0]-mid[0],p[:,2]-mid[2]); o=np.argsort(turn(Q)); a=turn(Q)[o]; P,D=P.copy(),D.copy()
    for v in ring:
        x=turn(P[first[v]][None])[0]; f=lambda c:np.interp(x,a,c[o],period=2*np.pi); to=np.array([f(Q[:,i]) for i in range(3)]); inward=(mid-to)*[1,0,1]; P[at==v]=to+inward/np.linalg.norm(inward)*.006+[0,.008,0]; D[at==v]=[f(QD[:,i]) for i in range(QD.shape[1])]
    return [(bk,P,N,U,D),head]
def make_street(name,head_dir,body_dir,out):
    """Other clothes for the man in hooper.glb, on the very same joints, so the game can put them on him at any moment."""
    own=fit(*gather(head_dir,head_dir,('head',))); parts,pos=gather(body_dir,head_dir,('head',)); m=fit(close_collar(parts),pos,own['S']); dirs=dict(body=body_dir,head=head_dir); m['credit']='Microsoft Rocketbox (c) 2020 Microsoft, MIT License'
    g=G(os.path.join(REPO,'public/models/people/hooper.glb')); at,_=worlds(g.j); sk=g.j['skins'][0]; name_of=[g.j['nodes'][k]['name'] for k in sk['joints']]; assert name_of==NAMES
    m['JW']={n:at[k] for n,k in zip(NAMES,sk['joints'])}; m['BIND']={n:np.linalg.inv(b.T) for n,b in zip(NAMES,g.acc(sk['inverseBindMatrices']).reshape(-1,4,4).astype(float))}
    # He was photographed in a dark brown hoodie and nearly black jeans. The hoodie becomes a soft black that still shows its folds, the jeans a lighter blue
    body=cv2.resize(picture(body_dir,'color','body')[...,:3].astype(np.float32),(1536,1536),interpolation=cv2.INTER_AREA); yy,xx=np.mgrid[0:1536,0:1536]/1536; sides=(xx<.31)|(xx>.69)
    jeans=sides&(yy<.468)&(body[...,0]<=body[...,2]+4); hoodie=(body[...,0]>body[...,2]+3)&(body.sum(2)<330)&~(sides&(yy>.699))
    body=redye(redye(body,hoodie,(25,25,27),1.9),jeans,(72,84,104),1.6)
    col=sheet(dict(body=np.clip(body,0,255).astype(np.uint8),head=picture(head_dir,'color','head')[...,:3]),(0,0,0)); nor=sheet({k:picture(d,'normal',k)[...,:3] for k,d in dirs.items()},(128,128,255))
    size=write(os.path.join(out,name+'.glb'),m,Image.fromarray(col),Image.fromarray(nor).resize((1280,1280*H//W),Image.LANCZOS),None,{},80); print(f"{name}: {len(m['I'])//3} tris, {len(m['V'])} verts, {size//1024} KB"); return m
def make_athlete(name,body_dir,head_dir,out):
    same=body_dir==head_dir; parts,pos=gather(body_dir,head_dir,('head',) if same else ('head','opacity'))
    m=fit(parts,pos); body=picture(body_dir,'color','body')[...,:3]; body=cv2.resize(body,(1536,1536),interpolation=cv2.INTER_AREA); sh,so=kit_masks(body); face=picture(head_dir,'color','head')[...,:3]
    if not same: body=match_skin(body,face,np.maximum(sh,so))
    body=white_cloth(body,sh,(.90,.70)); body=white_cloth(body,so,(.90,)); strands=None if same else picture(head_dir,'color','opacity')
    col=sheet(dict(body=np.dstack([body,np.full(body.shape[:2],255,np.uint8)]),head=np.dstack([face,np.full(face.shape[:2],255,np.uint8)]),opacity=strands),(0,0,0,255)); nor=sheet({k:picture(d,'normal',k)[...,:3] for k,d in(('body',body_dir),('head',head_dir))},(128,128,255)); mask=np.zeros((H,W,3),np.uint8); mask[...,0]=255; mask[:1536,:1536,1]=sh; mask[:1536,:1536,2]=so
    tn=np.zeros_like(m['T']); t=m['T'][m['I'].reshape(-1,3)]; fn=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); [np.add.at(tn,m['I'].reshape(-1,3)[:,k],fn) for k in range(3)]; m['TN']=tn/(np.linalg.norm(tn,axis=1,keepdims=True)+1e-12)
    on=m['U'][:,0]<.6; ex=dict(shirt='#f1f5f9',shorts='#f1f5f9',torso=[.195,.04],numberFront=frame(m,on&(m['U'][:,1]>.5),1),numberBack=frame(m,on&(m['U'][:,1]<.45),-1)); m['credit']='Microsoft Rocketbox (c) 2020 Microsoft, MIT License'; img=Image.fromarray(col if not same else col[...,:3]); rs=lambda a,w,i=Image.LANCZOS:Image.fromarray(a).resize((w,w*H//W),i); m['cutout']=not same
    size=write(os.path.join(out,name+'.glb'),m,img,rs(nor,1280),rs(mask,1280,Image.BILINEAR),ex,86); print(f"{name}: {len(m['I'])//3} tris, {len(m['V'])} verts, {size//1024} KB",ex); return m
if __name__=='__main__':
    if len(sys.argv)<4 or sys.argv[1] not in('athletes','street'): raise SystemExit(__doc__)
    what,a,b=sys.argv[1:4]; out=sys.argv[4] if len(sys.argv)>4 else os.path.join(REPO,'public/models/people')
    if what=='street': make_street('hooper_street',a,b,out)
    else: make_athlete('hooper',a,a,out); make_athlete('rival',a,b,out)
