"""Builds public/models/people/*.glb from the VALID avatar library.

    git clone https://github.com/c-frame/valid-avatars-glb
    python3 scripts/people/make.py valid-avatars-glb            # everyone
    python3 scripts/people/make.py valid-avatars-glb ped_m1     # just one

Needs gcc and the Python packages numpy, pillow and opencv-python. To add a person, add a line to
CAST here and the same name to PEOPLE in src/game/people.ts.
"""
from fit import *; import cv2,sys
OUT=os.path.join(REPO,'public/models/people/')
# name: (source avatar, triangles, colour size, normal size, recolour shirt, recolour shorts)
CAST={
 'kit_guard':('Hispanic/Hispanic_M_2',12000,2048,1024,1,1),
 'kit_wing':('White/White_F_1',12000,2048,1024,1,1),
 'kit_tennis':('AIAN/AIAN_F_2',12000,2048,1024,1,1),
 'ped_m1':('Black/Black_M_1',6000,1024,512,0,0),
 'ped_m2':('Black/Black_M_2',6000,1024,512,1,0),
 'ped_m3':('White/White_M_1',6000,1024,512,1,0),
 'ped_m4':('White/White_M_2',6000,1024,512,1,0),
 'ped_m5':('Asian/Asian_M_2',6000,1024,512,1,0),
 'ped_m6':('MENA/MENA_M_1',6000,1024,512,0,0),
 'ped_m7':('Hispanic/Hispanic_M_1',6000,1024,512,1,0),
 'ped_m8':('White/White_M_3',6000,1024,512,0,0),
 'ped_f1':('Black/Black_F_1',6000,1024,512,0,0),
 'ped_f2':('Asian/Asian_F_1',6000,1024,512,1,0),
 'ped_f3':('Asian/Asian_F_2',6000,1024,512,0,0),
 'ped_f4':('Hispanic/Hispanic_F_3',6000,1024,512,1,0),
 'ped_f5':('White/White_F_2',6000,1024,512,1,0),
 'ped_f6':('MENA/MENA_F_1',6000,1024,512,0,0),
 'ped_f7':('Asian/Asian_F_3',6000,1024,512,1,0),
 'ped_f8':('Hispanic/Hispanic_F_1',6000,1024,512,0,0),
}
def box(sh,x0,x1,y0,y1): m=np.zeros(sh,bool); m[int(y0*sh[0]):int(y1*sh[0]),int(x0*sh[1]):int(x1*sh[1])]=True; return m
def masks(rgb):
    """Shirt and shorts areas. Every avatar in the library shares one texture layout, so regions are fixed and skin is told apart by colour."""
    h,w=rgb.shape[:2]; lab=cv2.cvtColor(cv2.GaussianBlur(rgb,(0,0),w/1400),cv2.COLOR_RGB2LAB).astype(np.float32); sh=(h,w)
    skin=np.median(lab[box(sh,.67,.78,.22,.31)],0); torso=box(sh,.6945,1,.45,1); med=np.median(lab[box(sh,.74,.9,.55,.9)],0)
    far=np.linalg.norm((lab-skin)*[.6,1,1],axis=2); near=np.linalg.norm((lab-med)*[.45,1,1],axis=2)
    sleeve=box(sh,.62,.85,.33,.42)|box(sh,.03,.26,.93,1); collar=box(sh,.09,.56,.45,.56)
    yy0,xx0=np.mgrid[0:h,0:w]; collar&=yy0/h<.532-.93*(xx0/w-.47)
    s=(torso&((far>13)|(near<10)))|((sleeve|collar)&(near<far)&(far>9)&(near<30+20*(lab[...,0]<90)))
    # shorts: start at the waistband and follow cloth-coloured pixels, so shading on bare legs is never picked up
    yy,xx=np.mgrid[0:h,0:w]; leg=box(sh,.40,.6945,.45,1)&(yy/h>.532-.93*(xx/w-.47)); sm=np.median(lab[box(sh,.62,.68,.55,.9)],0); ns=np.linalg.norm((lab-sm)*[.45,1,1],axis=2); q=leg&(ns<far*.9)&(far>11); q=cv2.morphologyEx(q.astype(np.uint8),cv2.MORPH_OPEN,np.ones((w//200,)*2,np.uint8))
    n,cc,st,_=cv2.connectedComponentsWithStats(q); keep=[i for i in range(1,n) if st[i,0]+st[i,2]>.685*w and st[i,4]>w*h/2000]; q=cv2.morphologyEx(np.isin(cc,keep).astype(np.uint8),cv2.MORPH_CLOSE,np.ones((w//60,)*2,np.uint8))>0
    k=cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(w//256|1,)*2)
    f=lambda m:cv2.GaussianBlur(cv2.morphologyEx(cv2.morphologyEx(m.astype(np.uint8)*255,cv2.MORPH_OPEN,k),cv2.MORPH_CLOSE,k),(0,0),w/2048)
    return f(s),f(q),torso
def neutral(rgb,m,med_to=.9,eps=6):
    """Turn a coloured garment into white cloth that keeps its folds, so the game can multiply any colour in."""
    L_=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32); a=m>200; r=(L_+eps)/(np.median(L_[a])+eps); r=np.clip(1+(r-1)*(.75 if np.median(L_[a])<60 else 1),.25,1.12); g=np.clip(255*med_to*r,0,255)[...,None]; t=(m[...,None]/255.); return (rgb*(1-t)+g*t).astype(np.uint8)
def number_frame(m,side):
    """Fit texture position as a linear function of metres across the chest or back. The layout splits the shirt down the spine, so the back also gets the offset between its two halves."""
    V,N,U=m['V'],m['N'],m['U']; H=V[:,1].max(); z=N[:,2]*side
    s=(z>.55)&(abs(V[:,0])<.13)&(V[:,1]>.63*H)&(V[:,1]<.775*H)&(U[:,0]>.695)&(U[:,1]>.45)
    if side<0: s&=abs(V[:,0])>.004
    A=np.c_[np.ones(s.sum()),V[s,0],V[s,1]-(.71 if side>0 else .72)*H]
    if side<0: A=np.c_[A,V[s,0]>0]
    c,_,_,_=np.linalg.lstsq(A,U[s],rcond=None); r=np.r_[c[0],c[1]*side,c[2]]; return (np.r_[r,c[3]] if side<0 else r),A.shape[0]
def webp(im,q,lossless=False): b=io.BytesIO(); im.save(b,'WEBP',quality=q,method=6,lossless=lossless); return b.getvalue()
def write(path,m,col,nor,mask,extras,qc):
    B=bytearray(); views=[]; acc=[]
    def bv(d,target=None,stride=None):
        while len(B)%4: B.append(0)
        v=dict(buffer=0,byteOffset=len(B),byteLength=len(d)); 
        if target: v['target']=target
        if stride: v['byteStride']=stride
        B.extend(d); views.append(v); return len(views)-1
    n=len(m['V']); P=m['V'].astype(np.float32); Nq=np.zeros((n,4),np.int8); Nq[:,:3]=np.round(m['N']*127); W=np.floor(m['W']*255+.5).astype(int); W[:,0]+=255-W.sum(1); J=np.where(W>0,m['J'],0)
    def ac(d,ct,ty,target,stride=None,norm=False,**k): a=dict(bufferView=bv(d.tobytes(),target,stride),componentType=ct,count=len(d) if d.ndim>1 else d.size,type=ty,**k); a.update({'normalized':True} if norm else {}); acc.append(a); return len(acc)-1
    at=dict(POSITION=ac(P,5126,'VEC3',34962,min=P.min(0).tolist(),max=P.max(0).tolist()),NORMAL=ac(Nq,5120,'VEC3',34962,4,True),TEXCOORD_0=ac(np.round(np.clip(m['U'],0,1)*65535).astype(np.uint16),5123,'VEC2',34962,None,True),JOINTS_0=ac(J.astype(np.uint8),5121,'VEC4',34962),WEIGHTS_0=ac(W.astype(np.uint8),5121,'VEC4',34962,None,True))
    ix=ac(m['I'].astype(np.uint16).reshape(-1),5123,'SCALAR',34963); ibm=np.array([np.linalg.inv(m.get('BIND',m['JW'])[k]).T for k in NAMES],np.float32).reshape(-1,16); ib=ac(ibm,5126,'MAT4',None)
    imgs=[dict(bufferView=bv(webp(col,qc)),mimeType='image/webp',name='color'),dict(bufferView=bv(webp(nor,82)),mimeType='image/webp',name='normal')]
    mat=dict(name='Person',pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),metallicFactor=0,roughnessFactor=.68),normalTexture=dict(index=1),extras=extras)
    if m['hair'] is not None: mat['doubleSided']=True
    if m.get('cutout'): mat.update(alphaMode='MASK',alphaCutoff=.4,doubleSided=True)
    if mask is not None: imgs.append(dict(bufferView=bv(webp(mask,100,True)),mimeType='image/webp',name='kitmask')); mat['occlusionTexture']=dict(index=2)
    nodes=[]; 
    for k in NAMES:
        p=RPARENT[k]; M=np.linalg.inv(m['JW'][p])@m['JW'][k] if p else m['JW'][k]; nodes.append(dict(name=k,translation=[round(float(x),6) for x in M[:3,3]],rotation=[round(float(x),7) for x in toquat(M[:3,:3])]))
    for i,k in enumerate(NAMES):
        ch=[NAMES.index(c) for c in NAMES if RPARENT[c]==k]
        if ch: nodes[i]['children']=ch
    nodes+= [dict(name='Person',mesh=0,skin=0),dict(name='Armature',children=[0,len(NAMES)])]
    j=dict(asset=dict(version='2.0',generator='revere-street-drive scripts/people',copyright=m.get('credit','VALID avatars (c) 2022 Tiffany Do, MIT License')),extensionsUsed=['KHR_mesh_quantization','EXT_texture_webp'],extensionsRequired=['KHR_mesh_quantization','EXT_texture_webp'],scene=0,scenes=[dict(nodes=[len(nodes)-1])],nodes=nodes,meshes=[dict(name='Person',primitives=[dict(attributes=at,indices=ix,material=0)])],skins=[dict(joints=list(range(len(NAMES))),inverseBindMatrices=ib,skeleton=0)],materials=[mat],textures=[dict(sampler=0,extensions=dict(EXT_texture_webp=dict(source=i))) for i in range(len(imgs))],images=imgs,samplers=[dict(magFilter=9729,minFilter=9987,wrapS=33071,wrapT=33071)],accessors=acc,bufferViews=views,buffers=[dict(byteLength=0)])
    while len(B)%4: B.append(0)
    j['buffers'][0]['byteLength']=len(B); t=json.dumps(j,separators=(',',':')).encode(); t+=b' '*(-len(t)%4)
    open(path,'wb').write(struct.pack('<III',0x46546C67,2,28+len(t)+len(B))+struct.pack('<II',len(t),0x4E4F534A)+t+struct.pack('<II',len(B),0x004E4942)+bytes(B)); return 28+len(t)+len(B)
def make(name):
    a,tr,cs,ns,sh,so=CAST[name]; m=build(os.path.join(SRC,'avatars',a+'_Casual.glb'),tr); rgb=np.asarray(m['col']).copy(); mask=None; ex={}
    if sh:
        s,q,_=masks(rgb); raw=rgb.copy(); rgb=neutral(rgb,s); ex['shirt']='#%02x%02x%02x'%tuple(int(x) for x in np.median(raw[s>200],0))
        if so: rgb=neutral(rgb,q); ex['shorts']='#%02x%02x%02x'%tuple(int(x) for x in np.median(raw[q>200],0))
        mask=np.stack([np.full_like(s,255),s,q if so else np.zeros_like(q)],2)
    nor=np.asarray(m['nor']).copy(); fr,n1=number_frame(m,1); bk,n2=number_frame(m,-1); vs=1.
    if m['hair'] is not None:
        # stack the hair under the body so each person is a single material and a single draw call
        S=rgb.shape[0]; hh=S//4; hr=cv2.resize(np.asarray(m['hair']),(S,hh),interpolation=cv2.INTER_AREA); rgb=np.vstack([rgb,hr]); vs=.8; nh=np.full((nor.shape[0]//4,nor.shape[1],3),(128,128,255),np.uint8); nor=np.vstack([nor,nh]); 
        if mask is not None: mask=np.vstack([mask,np.full((hh,S,3),(255,0,0),np.uint8)])
        hv=np.zeros(len(m['U']),bool); hv[m['I'][m['nb']:]]=True; U=m['U'].copy(); U[~hv,1]*=.8; pad=2/hh; U[hv,1]=.8+.2*(pad+(1-2*pad)*np.clip(U[hv,1],0,1)); m['U']=U
        for f in (fr,bk): f[1::2]*=.8
    rz=lambda x,w,i=cv2.INTER_AREA:Image.fromarray(cv2.resize(x,(w,round(w*x.shape[0]/x.shape[1])),interpolation=i))
    ex['torso']=[.6945,round(.452*vs,4)]; ex['numberFront']=[round(float(x),5) for x in fr]; ex['numberBack']=[round(float(x),5) for x in bk]
    size=write(OUT+name+'.glb',m,rz(rgb,cs),rz(nor,ns),rz(mask,512) if mask is not None else None,ex,84 if cs==2048 else 82); H=m['V'][:,1].max()
    print('%-11s %-22s %5d tris %5d verts %4d KB  height %.2f  chest pts %d/%d'%(name,a,len(m['I'])//3,len(m['V']),size//1024,H,n1,n2),ex.get('shirt'),ex.get('shorts')); return size
if __name__=='__main__':
    if len(sys.argv)<2: raise SystemExit(__doc__)
    SRC=sys.argv[1]; os.makedirs(OUT,exist_ok=True); print('total MB',round(sum(make(n) for n in CAST if len(sys.argv)<3 or n in sys.argv[2:])/1e6,2))
