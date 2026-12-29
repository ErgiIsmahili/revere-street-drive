"""Reads meshes out of a .blend file (Blender 4.x, 64 bit, little endian, not compressed), without Blender."""
import struct,re,numpy as np
class Blend:
    def __init__(s,path):
        b=s.b=open(path,'rb').read()
        if b[:4]==b'\x28\xb5\x2f\xfd': raise SystemExit('compressed')
        assert b[:7]==b'BLENDER' and b[7:8]==b'-' and b[8:9]==b'v',b[:12]
        s.ver=b[9:12];p=12;s.blocks=[];s.at={}
        while p<len(b):
            code=b[p:p+4].rstrip(b'\0').decode();size,old,sdna,n=struct.unpack_from('<iQii',b,p+4);p+=24
            s.blocks.append((code,old,sdna,n,p,size));s.at[old]=len(s.blocks)-1
            if code=='DNA1': s.dna(b[p:p+size])
            if code=='ENDB': break
            p+=size
    def dna(s,d):
        p=8;n,=struct.unpack_from('<i',d,p);p+=4;names=[]
        for _ in range(n): e=d.index(b'\0',p);names.append(d[p:e].decode());p=e+1
        p=(p+3)&~3;assert d[p:p+4]==b'TYPE';p+=4;n,=struct.unpack_from('<i',d,p);p+=4;types=[]
        for _ in range(n): e=d.index(b'\0',p);types.append(d[p:e].decode());p=e+1
        p=(p+3)&~3;assert d[p:p+4]==b'TLEN';p+=4;lens=struct.unpack_from(f'<{n}h',d,p);p+=2*n
        p=(p+3)&~3;assert d[p:p+4]==b'STRC';p+=4;n,=struct.unpack_from('<i',d,p);p+=4;s.st=[];s.len=dict(zip(types,lens))
        for _ in range(n):
            t,k=struct.unpack_from('<hh',d,p);p+=4;f={};o=0
            for _ in range(k):
                ty,na=struct.unpack_from('<hh',d,p);p+=4;nm=names[na];dims=[int(x) for x in re.findall(r'\[(\d+)\]',nm)];c=int(np.prod(dims)) if dims else 1
                ptr=nm.startswith('*') or nm.startswith('(');L=8 if ptr else lens[ty];key=re.sub(r'\[.*','',nm).strip('*()');f[key]=(types[ty],o,c,ptr);o+=L*c
            s.st.append((types[t],f,lens[t]))
        s.by={t:(f,l) for t,f,l in s.st}
    F={'int':'i','float':'f','short':'h','char':'b','uchar':'B','uint64_t':'Q','int64_t':'q','int8_t':'b','double':'d','ushort':'H'}
    def get(s,typ,at,path):
        """A field of a struct at a place in the file, like 'id.name'."""
        for i,k in enumerate(path.split('.')):
            t,o,c,ptr=s.by[typ][0][k];at+=o
            if ptr: v=struct.unpack_from(f'<{c}Q',s.b,at);return v[0] if c==1 else v
            if t in s.F:
                if t=='char' and c>1: return s.b[at:at+c].split(b'\0')[0].decode(errors='replace')
                v=struct.unpack_from(f'<{c}{s.F[t]}',s.b,at);return v[0] if c==1 else v
            typ=t
        return typ,at
    def data(s,ptr):
        i=s.at.get(ptr)
        if i is None: return None
        c,old,sd,n,p,size=s.blocks[i];return s.st[sd][0],n,p,size
    def of(s,code): return [(s.st[b[2]][0],b[4],b[1]) for b in s.blocks if b[0]==code]
    def name(s,ptr,typ):
        d=s.data(ptr);return s.get(typ,d[2],'id.name')[2:] if d else None
    def layers(s,at,which):
        """name -> (type, bytes) of the point, corner or face data of a mesh."""
        t,a=s.get('Mesh',at,which);n=s.get('CustomData',a,'totlayer');d=s.data(s.get('CustomData',a,'layers'));out={}
        if not d: return out
        L=s.len['CustomDataLayer']
        for i in range(n):
            q=d[2]+i*L;nm=s.get('CustomDataLayer',q,'name');ty=s.get('CustomDataLayer',q,'type');e=s.data(s.get('CustomDataLayer',q,'data'))
            if e: out[nm]=(ty,s.b[e[2]:e[2]+e[3]])
        return out
    def mesh(s,at):
        nv,nf,nl=s.get('Mesh',at,'totvert'),s.get('Mesh',at,'totpoly'),s.get('Mesh',at,'totloop');v,l,f=s.layers(at,'vdata'),s.layers(at,'ldata'),s.layers(at,'pdata')
        V=np.frombuffer(v['position'][1],'<f4')[:nv*3].reshape(-1,3).astype(float);C=np.frombuffer(l['.corner_vert'][1],'<i4')[:nl]
        d=s.data(s.get('Mesh',at,'poly_offset_indices'));O=np.frombuffer(s.b[d[2]:d[2]+d[3]],'<i4')[:nf+1]
        M=np.frombuffer(f['material_index'][1],'<i4')[:nf] if 'material_index' in f else np.zeros(nf,int)
        S=np.frombuffer(f['sharp_face'][1],'?')[:nf] if 'sharp_face' in f else np.zeros(nf,bool)
        N=s.get('Mesh',at,'totcol');m=s.data(s.get('Mesh',at,'mat'));mats=[s.name(x,'Material') for x in struct.unpack_from(f'<{N}Q',s.b,m[2])] if m and N else []
        return V,C,O,M,S,mats
    def obmat(s,at):
        """Where an object stands, from its own place and its parents'."""
        import math
        lo,ro,sz=s.get('Object',at,'loc'),s.get('Object',at,'rot'),s.get('Object',at,'size') if 'size' in s.by['Object'][0] else s.get('Object',at,'scale')
        if s.get('Object',at,'rotmode')==0:
            w,x,y,z=s.get('Object',at,'quat');R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
        else:
            cx,cy,cz=[math.cos(a) for a in ro];sx,sy,ss=[math.sin(a) for a in ro]
            R=np.array([[cz,-ss,0],[ss,cz,0],[0,0,1]])@np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]])@np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]])
        M=np.eye(4);M[:3,:3]=R*np.array(sz);M[:3,3]=lo
        p=s.get('Object',at,'parent');d=s.data(p) if p else None
        if d: M=s.obmat(d[2])@np.array(s.get('Object',at,'parentinv')).reshape(4,4).T@M
        return M
