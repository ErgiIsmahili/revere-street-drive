"""Reads the mesh, skin and skeleton out of a binary FBX file. Just enough for Microsoft Rocketbox characters."""
import struct,zlib,numpy as np
AT={b'f':('<f4',4),b'd':('<f8',8),b'l':('<i8',8),b'i':('<i4',4),b'b':('u1',1)}
class Node:
    __slots__=('name','props','kids')
    def __init__(s,n,p,k): s.name,s.props,s.kids=n,p,k
    def all(s,n): return [k for k in s.kids if k.name==n]
    def get(s,n):
        for k in s.kids:
            if k.name==n: return k
    def val(s,n): k=s.get(n); return k.props[0] if k and k.props else None
def load(path):
    b=open(path,'rb').read(); assert b[:18]==b'Kaydara FBX Binary',path; ver=struct.unpack('<I',b[23:27])[0]; big=ver>=7500; H='<QQQB' if big else '<IIIB'; hs=struct.calcsize(H)
    def prop(o):
        t=b[o:o+1]; o+=1
        if t in b'YCIFDL':
            f={b'Y':'<h',b'C':'<?',b'I':'<i',b'F':'<f',b'D':'<d',b'L':'<q'}[t]; n=struct.calcsize(f); return struct.unpack(f,b[o:o+n])[0],o+n
        if t in AT:
            n,enc,cl=struct.unpack('<III',b[o:o+12]); o+=12; d=b[o:o+cl]; d=zlib.decompress(d) if enc else d; return np.frombuffer(d,AT[t][0],n),o+cl
        n=struct.unpack('<I',b[o:o+4])[0]; o+=4; d=b[o:o+n]; return (d.decode('utf8','replace') if t==b'S' else d),o+n
    def node(o):
        end,np_,_,nl=struct.unpack(H,b[o:o+hs]); o+=hs
        if end==0: return None,o
        name=b[o:o+nl].decode(); o+=nl; P=[]; K=[]
        for _ in range(np_): v,o=prop(o); P.append(v)
        while o<end:
            k,o=node(o)
            if k is None: break
            K.append(k)
        return Node(name,P,K),end
    o=27; R=[]
    while o<len(b)-200:
        n,o=node(o)
        if n is None: break
        R.append(n)
    return Node('root',[ver],R)
def character(path):
    """Corners unrolled: one row per triangle corner, in world space, with material name and bone weights."""
    r=load(path); ob=r.get('Objects'); byid={k.props[0]:k for k in ob.kids}; nm=lambda k:k.props[1].split('\0')[0]
    up={}; down={}
    for c in r.get('Connections').kids:
        if c.props[0]=='OO': up.setdefault(c.props[1],[]).append(c.props[2]); down.setdefault(c.props[2],[]).append(c.props[1])
    bones={}; parent={}; out=[]
    for k in ob.all('Model'):
        if k.props[2] in('LimbNode','Root','Null'): parent[nm(k)]=next((nm(byid[p]) for p in up.get(k.props[0],[]) if p in byid and byid[p].name=='Model'),None)
    for g in ob.all('Geometry'):
        if g.props[2]!='Mesh': continue
        P=g.val('Vertices').reshape(-1,3).astype(float); pvi=g.val('PolygonVertexIndex'); end=pvi<0; vi=np.where(end,~pvi,pvi); poly=np.r_[0,np.cumsum(end)[:-1]]
        starts=np.r_[0,np.nonzero(end)[0][:-1]+1]; sizes=np.diff(np.r_[starts,len(vi)]); tri=np.concatenate([np.stack([np.r_[s,s+k,s+k+1] for k in range(1,n-1)]) for s,n in zip(starts,sizes)])
        def layer(el,arr,idx,w):
            e=g.get(el); a=e.val(arr).reshape(-1,w); m=e.val('MappingInformationType'); ref=e.val('ReferenceInformationType'); i=vi if m in('ByVertice','ByVertex') else np.arange(len(vi)); i=e.val(idx)[i] if ref=='IndexToDirect' and e.val(idx) is not None else i; return a[i].astype(float)
        N=layer('LayerElementNormal','Normals','NormalsIndex',3); U=layer('LayerElementUV','UV','UVIndex',2); me=g.get('LayerElementMaterial'); ma=me.val('Materials'); mi=ma[poly] if me.val('MappingInformationType')=='ByPolygon' else np.zeros(len(vi),int)
        model=[p for p in up[g.props[0]] if byid[p].name=='Model'][0]; mats=[nm(byid[c]) for c in down.get(model,[]) if c in byid and byid[c].name=='Material']
        names=[]; W=np.zeros((len(P),0)); 
        skin=[c for c in down.get(g.props[0],[]) if byid[c].name=='Deformer' and byid[c].props[2]=='Skin']; cols=[]
        for c in down[skin[0]]:
            cl=byid[c]; b=nm(byid[[x for x in down[c] if byid[x].name=='Model'][0]]); w=np.zeros(len(P)); 
            if cl.val('Indexes') is not None: w[cl.val('Indexes')]=cl.val('Weights')
            TL=cl.val('TransformLink').reshape(4,4).T; bones[b]=TL; T=cl.val('Transform').reshape(4,4).T; M=TL@T; names.append(b); cols.append(w)
        W=np.stack(cols,1); W/=np.maximum(W.sum(1,keepdims=True),1e-9); w3=(M@np.c_[P,np.ones(len(P))].T).T[:,:3]; n3=(np.linalg.inv(M[:3,:3]).T@N.T).T; n3/=np.linalg.norm(n3,axis=1,keepdims=True)+1e-12
        out.append(dict(name=nm(byid[model]),P=w3,vi=vi,N=n3,U=U,tri=tri,mat=mi,mats=mats,bones=names,W=W))
    return out,bones,parent
if __name__=='__main__':
    import sys
    for p in sys.argv[1:]:
        M,B,par=character(p); print(p)
        for m in M: print(' ',m['name'],len(m['P']),'verts',len(m['tri']),'tris',m['mats'],np.bincount(m['mat'][m['tri'][:,0]]),'bounds',m['P'].min(0).round(1),m['P'].max(0).round(1),'uv',m['U'].min(0).round(2),m['U'].max(0).round(2))
        print('  bones',len(B)); 
        for b in B: print('   ',b,'<-',par.get(b),B[b][:3,3].round(1))
