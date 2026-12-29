"""A smooth skin over a net of lines. Every patch lies between lines; all patches are smoothed together, and stay smooth
across a line unless it is a crease."""
import numpy as np
from scipy.spatial import Delaunay, cKDTree
from scipy.sparse import coo_matrix, diags, vstack as spv, csr_matrix
from scipy.sparse.linalg import splu, factorized
from matplotlib.path import Path
unit=lambda v:v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-12)
def resample(P,h,least=1):
    P=np.asarray(P,float); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]; n=max(least,int(round(s[-1]/h))); t=np.linspace(0,s[-1],n+1); return np.stack([np.interp(t,s,P[:,k]) for k in range(3)],1)
class Net:
    def __init__(self,h=.024): self.h=h; self.J={}; self.C={}; self.patches=[]; self.crease=set(); self.free=set(); self.soft=[]; self.sil=[]; self.weights={}; self.bend={}
    def joint(self,**k): self.J.update({a:np.array(b,float) for a,b in k.items()})
    def curve(self,name,a,b,P=None,h=None,crease=False,w=None,bend=None):
        """from joint a to joint b, along P. Its ends are pulled onto the joints."""
        A,B=self.J[a],self.J[b]; P=np.array([A,B]) if P is None else np.asarray(P,float)
        P=resample(P,.004); t=np.linspace(0,1,len(P))[:,None]; P=P+(A-P[0])*(1-t)**2+(B-P[-1])*t**2
        self.C[name]=(a,b,resample(P,h or self.h)); self.weights[name]=w
        if bend is not None: self.bend[name]=bend
        if crease: self.crease.add(name)
    def patch(self,look,loop,d,h=None,inner=(),name=None):
        """loop: names of curves in order, with '-' in front where they run backwards. d: from where it is seen flat."""
        self.patches.append(dict(look=look,loop=loop,d=unit(np.array(d,float)),h=h or self.h,inner=inner,name=name or look))
    def loop(self,names):
        out=[]; ends=[]
        for n in names:
            back=n[0]=='-'; a,b,P=self.C[n.lstrip('-')]; P=P[::-1] if back else P; a,b=(b,a) if back else (a,b)
            if ends: assert ends[-1]==a,(names,'joint',ends[-1],'!=',a,'before',n)
            else: first=a
            ends.append(b); out.append(P[:-1])
        assert ends[-1]==first,(names,'open',ends[-1],first)
        return np.vstack(out)
    def build(self):
        V=[];F=[];pid=[];self.key={}
        def vid(p):
            k=tuple(np.round(p,6)); 
            if k not in self.key: self.key[k]=len(V); V.append(p)
            return self.key[k]
        self.curve_ids={n:np.array([vid(p) for p in P]) for n,(a,b,P) in self.C.items()}
        for i,q in enumerate(self.patches):
            B=self.loop(q['loop']); d=q['d']; e1=unit(np.cross([0,1,0] if abs(d[1])<.9 else [0,0,1],d)); e2=np.cross(d,e1); M=np.stack([e1,e2])
            b=B@M.T; path=Path(b); h=q['h']; extra=[self.C[n][2] for n in q['inner']]; fixed3=np.vstack([B]+extra); fixed=fixed3@M.T
            lo,hi=b.min(0)-h,b.max(0)+h; 
            # closer together where the surface is steep to the view
            xs=np.arange(lo[0],hi[0],h*.86); ys=np.arange(lo[1],hi[1],h*.75); G=np.array([(x+(j%2)*h*.43,y) for j,y in enumerate(ys) for x in xs])
            G=G[path.contains_points(G)]; 
            if len(G): G=G[cKDTree(fixed).query(G)[0]>h*.62]
            A=np.vstack([fixed,G]); T=Delaunay(A).simplices; c=A[T].mean(1); T=T[path.contains_points(c)]
            a_=A[T[:,1]]-A[T[:,0]]; b_=A[T[:,2]]-A[T[:,0]]; ar=a_[:,0]*b_[:,1]-a_[:,1]*b_[:,0]; T=T[np.abs(ar)>1e-7]; ar=ar[np.abs(ar)>1e-7]; T[ar<0]=T[ar<0][:,::-1]
            # first guess: heights over the plane, spread from the boundary
            hgt=fixed3@d; ids=[vid(p) for p in fixed3]
            if len(G):
                D,j=cKDTree(fixed).query(G,k=min(12,len(fixed))); w=1/(D+1e-6)**2; g=(hgt[j]*w).sum(1)/w.sum(1); P3=G@M+g[:,None]*d; ids+=[vid(p) for p in P3]
            ids=np.array(ids); F.append(ids[T]); pid.append(np.full(len(T),i))
        self.V=np.array(V);self.F=np.vstack(F);self.pid=np.concatenate(pid); return self
    def fair(self,rounds=6,silrounds=0,log=True,hold=30.):
        """thin plate over the car and its mirror image"""
        n=len(self.V); F=self.F
        mid=np.abs(self.V[:,0])<1e-6
        used=np.zeros(n,bool); used[F.reshape(-1)]=True
        # the mirror image: vertices of the middle are shared
        mir=np.arange(n)+n; mir[mid]=np.arange(n)[mid]; FF=np.vstack([F,mir[F][:,::-1]])
        # each side of a crease on its own: rows of the plate energy at crease corners are left out
        out=np.zeros(2*n,bool)
        for c in self.crease: out[self.curve_ids[c]]=True; out[mir[self.curve_ids[c]]]=True
        E=np.sort(np.vstack([FF[:,[0,1]],FF[:,[1,2]],FF[:,[2,0]]]),1); u,cnt=np.unique(E,axis=0,return_counts=True); out[u[cnt==1].reshape(-1)]=True
        fixw=np.zeros(n); goal=self.V.copy()
        for c,i in self.curve_ids.items():
            w=self.weights[c]; fixw[i]=np.maximum(fixw[i],hold if w is None else w)
        # lines bend as little as they can
        ri=[];ci=[];va=[];k=0
        for c,i in self.curve_ids.items():
            wb=self.bend.get(c,.08)
            if len(i)<3 or not wb: continue
            hh=np.linalg.norm(np.diff(self.V[i],axis=0),axis=1).mean()
            for a,b_,d in zip(i,i[1:],i[2:]): ri+=[k]*3; ci+=[a,b_,d]; va+=[wb/hh**1.5,-2*wb/hh**1.5,wb/hh**1.5]; k+=1
        bendrows=csr_matrix((va,(ri,ci)),(k,n)); Kb=bendrows.T@bendrows
        soft=[(p,w) for p,w in self.soft]
        X=np.vstack([self.V,self.V*[-1,1,1]]); self.silset=[]
        for r in range(rounds):
            L,A=cot(X,FF); keep=~out; keep[np.setdiff1d(np.arange(2*n),FF.reshape(-1))]=False
            Lk=(diags(1/np.sqrt(A))@L)[np.where(keep)[0]]; K=Lk.T@Lk
            W=np.zeros(2*n); W[:n]=fixw; rhs=np.zeros((2*n,3)); rhs[:n]=goal*(fixw**2)[:,None]
            sym=[]; H=diags(W**2)
            # points near which the surface should pass
            rows=[]
            if soft:
                S=np.array([p for p,_ in soft]); w=np.array([w for _,w in soft]); d,i=cKDTree(X[:n][used]).query(S); i=np.where(used)[0][i]
                N=normals(X,FF)[i]
                for q,a,k,m in zip(S,i,w,N): rows.append((a,m,m@q,k))
            if self.sil and r>=1: rows+=self.silhouettes(X,FF,n)
            # equal on both sides
            a=np.where(~mid)[0]; m=len(a); 
            for ax,s in ((0,-1),(1,1),(2,1)):
                pass
            T=np.arange(n); Q=csr_matrix((np.ones(n),(np.arange(n),np.arange(n))),(2*n,n))
            # coordinates of the half only: x is mirrored, y and z are the same
            sx=np.r_[np.ones(n),np.where(mid,0,-1)]; dst=np.r_[np.arange(n),np.arange(n)]
            Sx=csr_matrix((sx,(np.arange(2*n),dst)),(2*n,n)); one=np.r_[np.ones(n),np.where(mid,0,1)]; Sy=csr_matrix((one,(np.arange(2*n),dst)),(2*n,n))
            Kx=Sx.T@K@Sx/2+Kb; Ky=Sy.T@K@Sy/2+Kb; from scipy.sparse import block_diag,eye
            big=block_diag([Kx,Ky,Ky]).tolil() if False else block_diag([Kx,Ky,Ky]).tocsr()
            dg=np.r_[fixw**2+np.where(mid,1e8,0),fixw**2,fixw**2]+1e-7; g=np.r_[goal[:,0]*fixw**2*(~mid),goal[:,1]*fixw**2,goal[:,2]*fixw**2]
            big=big+diags(dg)
            if rows:
                ri=[];ci=[];va=[];rh=[]
                for k,(a,m,c,w) in enumerate(rows):
                    for ax in range(3): ri.append(k);ci.append(a+ax*n);va.append(m[ax]*w)
                    rh.append(c*w)
                Rw=coo_matrix((va,(ri,ci)),(len(rows),3*n)).tocsr(); big=big+Rw.T@Rw; g=g+Rw.T@np.array(rh)
            un=np.setdiff1d(np.arange(n),F.reshape(-1)); 
            if len(un): dd=np.zeros(3*n); dd[np.r_[un,un+n,un+2*n]]=1; big=big+diags(dd)
            x=splu(big.tocsc(),permc_spec='COLAMD').solve(g); Y=x.reshape(3,n).T; 
            if len(un): Y[un]=self.V[un]
            Y[mid,0]=0; mv=np.linalg.norm(Y-X[:n],axis=1).max(); X=np.vstack([Y,Y*[-1,1,1]])
            if log: print(f'  round {r}: moved {mv*1000:.1f} mm, {len(rows)} hints')
        self.V=X[:n]; self.N=normals(X,FF)[:n]; return self
    def silhouettes(self,X,FF,n): return self.sil(X,FF,n)
def cot(X,F):
    n=len(X); I=[];J=[];W=[];A=np.zeros(n)
    p=X[F]; ar=np.linalg.norm(np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0]),axis=1)/2
    for k in range(3):
        a,b,c=F[:,k],F[:,(k+1)%3],F[:,(k+2)%3]; u=X[b]-X[a]; v=X[c]-X[a]; w=np.clip((u*v).sum(1)/np.maximum(2*ar,1e-10)/2,.02,6)
        I+=[b,c];J+=[c,b];W+=[w,w]; np.add.at(A,a,ar/3)
    M=coo_matrix((np.concatenate(W),(np.concatenate(I),np.concatenate(J))),(n,n)).tocsr(); return diags(np.asarray(M.sum(1)).ravel())-M,np.maximum(A,1e-9)
def normals(X,F):
    p=X[F]; f=np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0]); N=np.zeros_like(X)
    for k in range(3):
        u=unit(p[:,(k+1)%3]-p[:,k]); v=unit(p[:,(k+2)%3]-p[:,k]); a=np.arccos(np.clip((u*v).sum(1),-1,1)); np.add.at(N,F[:,k],unit(f)*a[:,None])
    return unit(N)
