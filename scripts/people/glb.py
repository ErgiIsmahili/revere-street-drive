"""Reads GLB files, including the meshopt-compressed ones in the avatar library."""
import json,struct,ctypes as C,numpy as np,io,os,subprocess,tempfile
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__)); LIB=os.path.join(tempfile.gettempdir(),'revere-people-codec.so')
subprocess.run(['gcc','-O3','-ffast-math','-shared','-fPIC',os.path.join(HERE,'codec.c'),'-o',LIB,'-lm'],check=True)
L=C.CDLL(LIB); L.simplify.restype=C.c_int
CT={5126:np.float32,5123:np.uint16,5122:np.int16,5121:np.uint8,5120:np.int8,5125:np.uint32}; NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
class G:
    def __init__(s,p):
        b=open(p,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; s.j=json.loads(b[20:20+n]); s.b=b[20+n+8:]; s.c={}
    def view(s,i):
        if i in s.c: return s.c[i]
        v=s.j['bufferViews'][i]; m=v.get('extensions',{}).get('EXT_meshopt_compression')
        if not m: r=(s.b[v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']],v.get('byteStride'))
        else:
            src=s.b[m.get('byteOffset',0):m.get('byteOffset',0)+m['byteLength']]; st,ct=m['byteStride'],m['count']; out=(C.c_uint8*(st*ct))()
            if m['mode']=='ATTRIBUTES':
                e=L.dec_vertex(out,ct,st,src,len(src)); assert e==0,(e,src[0]); d=bytes(out); f=m.get('filter','NONE')
                if f=='OCTAHEDRAL':
                    a=np.frombuffer(d,np.int8 if st==4 else np.int16).reshape(-1,4).astype(np.float32); z=a[:,2]-abs(a[:,0])-abs(a[:,1]); t=np.minimum(z,0); x=a[:,0]+np.where(a[:,0]>=0,t,-t); y=a[:,1]+np.where(a[:,1]>=0,t,-t); q=np.stack([x,y,z],1); q/=np.linalg.norm(q,axis=1,keepdims=True)+1e-9; mx=127 if st==4 else 32767
                    o=np.zeros_like(a); o[:,:3]=np.round(q*mx); o[:,3]=a[:,3]; d=o.astype(np.int8 if st==4 else np.int16).tobytes()
                elif f=='EXPONENTIAL':
                    a=np.frombuffer(d,np.int32); d=np.ldexp(((a<<8)>>8).astype(np.float32),a>>24).astype(np.float32).tobytes()
                elif f!='NONE': raise SystemExit(f)
            elif m['mode']=='TRIANGLES':
                o=(C.c_uint32*ct)(); assert L.dec_index(o,ct,src,len(src))==0; a=np.frombuffer(o,np.uint32); d=(a.astype(np.uint16) if st==2 else a).tobytes()
            else: raise SystemExit(m['mode'])
            r=(d,st)
        s.c[i]=r; return r
    def acc(s,i,norm=True):
        a=s.j['accessors'][i]; t=np.dtype(CT[a['componentType']]); n=NC[a['type']]; d,st=s.view(a['bufferView']); o=a.get('byteOffset',0); st=st or t.itemsize*n
        r=np.ndarray((a['count'],n),t,d,o,(st,t.itemsize)).copy()
        if a.get('normalized') and norm: r=r.astype(np.float64)/np.iinfo(t).max
        return r
    def img(s,i):
        im=s.j['images'][i]; d,_=s.view(im['bufferView']); return Image.open(io.BytesIO(d))
def quat(q): x,y,z,w=q; return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def toquat(m):
    t=np.trace(m)
    if t>0: s=np.sqrt(t+1)*2; q=[(m[2,1]-m[1,2])/s,(m[0,2]-m[2,0])/s,(m[1,0]-m[0,1])/s,s/4]
    else:
        i=int(np.argmax(np.diag(m))); j,k=(i+1)%3,(i+2)%3; s=np.sqrt(max(1e-12,1+m[i,i]-m[j,j]-m[k,k]))*2; q=[0]*4; q[i]=s/4; q[j]=(m[j,i]+m[i,j])/s; q[k]=(m[k,i]+m[i,k])/s; q[3]=(m[k,j]-m[j,k])/s
    q=np.array(q); return q/np.linalg.norm(q)
def local(n):
    if 'matrix' in n: return np.array(n['matrix'],float).reshape(4,4).T
    M=np.eye(4); M[:3,:3]=quat(n.get('rotation',[0,0,0,1]))*np.array(n.get('scale',[1,1,1])); M[:3,3]=n.get('translation',[0,0,0]); return M
def worlds(j,over={}):
    par={c:i for i,n in enumerate(j['nodes']) for c in n.get('children',[])}; W={}
    def w(i):
        if i not in W: m=over.get(i) if i in over else local(j['nodes'][i]); W[i]=(w(par[i])@m) if i in par else m
        return W[i]
    for i in range(len(j['nodes'])): w(i)
    return W,par
