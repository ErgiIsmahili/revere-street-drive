"""Reads BVH motion capture (the Carnegie Mellon library's MotionBuilder-friendly release)."""
import numpy as np
METERS=2.54/100/.45  # the library's unit
class Bvh:
    def __init__(s,path):
        L=open(path).read().split('\n'); s.names=[]; s.parent={}; s.offset={}; s.ch={}; stack=[]; k=0; n=None; at=0
        while not L[k].startswith('MOTION'):
            w=L[k].split(); k+=1
            if not w: continue
            if w[0] in('ROOT','JOINT'): n=w[1]; s.names.append(n); s.parent[n]=stack[-1] if stack else None; 
            elif w[0]=='End': n=(stack[-1]+'End'); s.parent[n]=stack[-1]
            elif w[0]=='{': stack.append(n)
            elif w[0]=='}': stack.pop()
            elif w[0]=='OFFSET': s.offset[n]=np.array(w[1:4],float)*METERS
            elif w[0]=='CHANNELS': s.ch[n]=(at,w[2:]); at+=int(w[1])
        m=int(L[k+1].split()[1]); s.fps=1/float(L[k+2].split()[2]); s.M=np.array([l.split() for l in L[k+3:k+3+m] if l.strip()],float); s.n=len(s.M)
    def world(s):
        """World rotation (frames,3,3) and position (frames,3) of every joint. Frame 0 is a T-pose."""
        R={};P={}
        for n in list(s.names)+[x for x in s.parent if x.endswith('End') and x not in s.names]:
            p=s.parent[n]; at,chs=s.ch.get(n,(0,[])); r=np.tile(np.eye(3),(s.n,1,1)); t=np.zeros((s.n,3))
            for i,c in enumerate(chs):
                v=s.M[:,at+i]
                if c.endswith('position'): t[:,'XYZ'.index(c[0])]=v*METERS; continue
                a=np.radians(v); C,S=np.cos(a),np.sin(a); m=np.tile(np.eye(3),(s.n,1,1)); i0,i1=[(1,2),(2,0),(0,1)]['XYZ'.index(c[0])]; m[:,i0,i0]=C; m[:,i1,i1]=C; m[:,i0,i1]=-S; m[:,i1,i0]=S; r=r@m
            if p is None: R[n]=r; P[n]=t+s.offset[n]
            else: R[n]=R[p]@r; P[n]=P[p]+np.einsum('nij,j->ni',R[p],s.offset[n])
        return R,P
