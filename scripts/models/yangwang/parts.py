"""Everything on the car, built onto its skin: the right half in P, and what is in the middle in W."""
import numpy as np
import skin as body
from skin import L,PT,warp,near,wide
from net import Net,resample,unit,normals
from kit import Mesh,grid,join,lathe,linear,block,turn,place,tube,rounded,MIRROR
from scipy.spatial import cKDTree
splE=L['splE']
CARBON,BLACK,DARK,LAMP='#16181b','#0b0c0e','#08090a','#14171b'
P=[]   # (look, Mesh) for the right half, or both halves if `whole`
W=[]
def add(look,*ms,color=None,whole=False):
    for m in ms: (W if whole else P).append((look,m.colored(color) if color else m))
def sub(net,names):
    k=np.isin(net.pid,[i for i,p in enumerate(net.patches) if p['name'] in names]); return Mesh(net.V,net.F[k],net.N).only(np.ones(k.sum(),bool))
S=body.skin(); S.build(); S.sil=body.silhouettes(S); S.fair(7,log=False)
# two ribs along the hood
k=np.unique(S.F[np.isin(S.pid,[i for i,p in enumerate(S.patches) if p['name']=='hood'])]); v=S.V[k]; z=v[:,2]; d=v[:,0]-np.interp(z,[-2.35,-1.5],[.135,.285]); up=.011*np.exp(-(d/.032)**2)*np.clip((z+2.33)/.35,0,1)*np.clip((-1.47-z)/.18,0,1); S.V[k]+=S.N[k]*up[:,None]
S.N=normals(np.vstack([S.V,S.V*[-1,1,1]]),np.vstack([S.F,(lambda m:m[S.F][:,::-1])(np.where(np.abs(S.V[:,0])<1e-6,np.arange(len(S.V)),np.arange(len(S.V))+len(S.V)))]))[:len(S.V)]
line=lambda n:S.V[S.curve_ids[n]]          # the lines as they ended up
tree=cKDTree(S.V[np.unique(S.F)]); idx=np.unique(S.F)
def normal_at(Q,names=None):
    if names: ids=np.unique(S.F[np.isin(S.pid,[i for i,p in enumerate(S.patches) if p['name'] in names])])
    else: ids=idx
    d,i=cKDTree(S.V[ids]).query(Q,k=6); w=1/(d+.004)**2; return unit((S.N[ids][i]*w[...,None]).sum(1))
def onto(Q,names,up=0.):
    """the nearest place on the skin, and `up` above it"""
    k=np.isin(S.pid,[i for i,p in enumerate(S.patches) if p['name'] in names]); ids=np.unique(S.F[k]); d,i=cKDTree(S.V[ids]).query(Q,k=6); N=unit((S.N[ids][i]*(1/(d+.004)**2)[...,None]).sum(1)); w=(1/(d+.004)**2); w/=w.sum(1,keepdims=True); off=((Q[:,None]-S.V[ids][i])*S.N[ids][i]).sum(-1); return Q-N*(off*w).sum(1)[:,None]+N*up,N
def ribbon(Q,N,width,up=0.0,side=0.0):
    """a flat band along Q, lying on a surface with normals N. side: -1 to one side of the line, 1 to the other, 0 in the middle"""
    Q=np.asarray(Q,float); t=unit(np.gradient(Q,axis=0)); s=unit(np.cross(N,t)); w=np.broadcast_to(np.asarray(width,float),(len(Q),))[:,None]; a,b=(side-1)/2,(side+1)/2
    g=grid(np.stack([Q+s*w*a+N*up,Q+s*w*b+N*up],1),np.stack([N,N],1)); return g.right_side_out()
def patch(loops,curves,joints,d,h=.022,soft=(),bend={},mirror=True,rounds=4,inner=()):
    n=Net(h); n.joint(**joints)
    for name,(a,b,q) in curves.items(): n.curve(name,a,b,q,crease=True)
    n.bend={k:bend.get(k,0) for k in curves}; n.patch('x',loops,d,inner=inner); n.soft=list(soft); n.build(); 
    for k in curves: n.weights[k]=300
    n.fair(rounds,log=False); return n
def simple(*q): return Mesh(np.vstack(q),[(0,k,k+1) for k in range(1,len(np.vstack(q))-1)])
def plate(outline,axis,lo,hi,look,color,rounding=0,whole=False):
    """a flat shape cut out of a sheet: outline in the two other axes, from lo to hi along `axis`"""
    o=np.asarray(outline,float); 
    if rounding: o=rounded(o,rounding,3)
    ax=[k for k in range(3) if k!=axis]
    def at(v,o_=o): V=np.zeros((len(o_),3)); V[:,ax]=o_; V[:,axis]=v; return V
    from scipy.spatial import Delaunay; from matplotlib.path import Path
    T=Delaunay(o).simplices; T=T[Path(o).contains_points(o[T].mean(1))]
    n=np.zeros(3); n[axis]=1; m=[Mesh(at(hi),T,np.tile(n,(len(o),1))).right_side_out(),Mesh(at(lo),T,np.tile(-n,(len(o),1))).right_side_out()]
    e=grid([np.vstack([at(lo),at(lo)[:1]]),np.vstack([at(hi),at(hi)[:1]])]).shade(35); c=o.mean(0); r=e.V[:,ax]-c; 
    if (e.N[:,ax]*r).sum()<0: e.N=-e.N; e.right_side_out()
    add(look,join([*m,e]),color=color,whole=whole)
    return join([*m,e])
# ------------------------------------------------ skin
body_=sub(S,['fender','channel','nose','hood','side','quarter','corner','scoop','flap']); body_.shade(36); add('paint',body_)
gl=sub(S,['windshield','window']); gl.shade(36); add('glass',gl); rf_=sub(S,['roof','rearwindow']); rf_.shade(36); add('gloss',rf_,color=BLACK)
# ------------------------------------------------ front lamps
J=S.J; J={k:S.V[S.key[tuple(np.round(v,6))]] if tuple(np.round(v,6)) in S.key else v for k,v in J.items()}
cur={k:line(k) for k in ('lampTop','lampOut','lampEnd','tongueLo','tongueUp')}
lampn=patch(['lampTop','lampOut','lampEnd','tongueLo','tongueUp'],{k:(S.C[k][0],S.C[k][1],v) for k,v in cur.items()},{k:J[k] for k in('lI','lT','lB','lBI','tg')},(.6,.35,-.72),h=.017)
lm=Mesh(lampn.V,lampn.F,lampn.N); depth=.012; rim=np.vstack([cur['lampTop'],cur['lampOut'][1:],cur['lampEnd'][1:],cur['tongueLo'][1:],cur['tongueUp'][1:]])
lt=cKDTree(lampn.V); LN=lambda q:lampn.N[lt.query(q)[1]]
ins=lm.copy(); ins.V=ins.V-ins.N*depth; add('gloss',ins,color=LAMP); add('gloss',grid([rim,rim-LN(rim)*depth]).shade(40),color=DARK)
def inward(Q,N,by):
    t=unit(np.gradient(Q,axis=0)); s=unit(np.cross(N,t)); c=lampn.V.mean(0); return s
outer=np.vstack([cur['lampTop'][1:],cur['lampOut'][1:-1]]); outer=resample(outer,.012); k=np.linspace(0,1,len(outer)); 
from scipy.ndimage import gaussian_filter1d as g1
nn=LN(outer); s=unit(np.cross(nn,unit(np.gradient(outer,axis=0)))); 
if (s*(lampn.V.mean(0)-outer)).sum()<0: s=-s
w=.017*np.clip(np.minimum(k*9+.25,(1-k)*9+.3),0,1); drl=g1(outer+s*w[:,None],2.0,axis=0); add('head',ribbon(drl,LN(drl),.0085,up=-depth+.003))
# the lashes under it: short lines from the light toward the inside, on the way down and along the bottom
lo=resample(cur['lampOut'],.004); sN=LN(lo); sd=unit(np.cross(sN,unit(np.gradient(lo,axis=0)))); 
if (sd*(lampn.V.mean(0)-lo)).sum()<0: sd=-sd
tl=cKDTree(resample(cur['tongueLo'],.004)); tq=resample(cur['tongueLo'],.004); arc=np.linspace(0,1,len(lo))
for u in np.linspace(.13,.93,19):
    i=int(u*(len(lo)-1)); a=lo[i]+sd[i]*.027; far=tl.query(a)[0]; b=a+(unit(sd[i]+unit(np.gradient(lo,axis=0))[i]*-.35))*min(.6*far,.075); q=resample([a,b],.02); q=q; add('stripe',ribbon(q,LN(q),.0028,up=-depth+.003),color='#c9d2da')
# projectors in the upper arm
ta,tb=resample(cur['lampTop'],.004),resample(cur['tongueUp'],.004)[::-1]
band=[]; 
for u in np.linspace(.40,.86,14):
    a=ta[int(u*(len(ta)-1))]; b=tb[int(np.clip(u*1.04,0,1)*(len(tb)-1))]; band.append([a*(1-v)+b*v for v in (.38,.92)])
band=np.array(band); bn=LN(band.reshape(-1,3)).reshape(band.shape); add('matte',grid(band-bn*(depth-.004),bn).right_side_out(),color=DARK)
for u in (.18,.40,.62,.84):
    f=u*(len(band)-1); i=int(f); q=band[i]*(1-f+i)+band[i+1]*(f-i); nq=unit(bn[i].mean(0)); c=q.mean(0)-nq*(depth-.0085); e1=unit(band[-1].mean(0)-band[0].mean(0)); e2=np.cross(nq,e1); r=.27*np.linalg.norm(q[0]-q[1]); sq=rounded([(-r*1.15,-r),(r*1.15,-r),(r*1.15,r),(-r*1.15,r)],r*.35,3); V=c+sq[:,:1]*e1+sq[:,1:]*e2
    m=Mesh(np.vstack([c+nq*.004,V]),[(0,k+1,(k+1)%len(V)+1) for k in range(len(V))],np.tile(nq,(len(V)+1,1))).right_side_out(); add('head',m)
# ------------------------------------------------ mouth
edge=np.vstack([line('lip')[::-1],line('vane')[1:],line('vE-vS')[1:],line('vent')[1:],line('lR-aF')[1:]]); edge=resample(edge,.025)
back=edge.copy(); t=np.linspace(0,1,len(edge)); inn=np.stack([-.03-.10*np.clip((edge[:,0]-.4)/.6,0,1),0*t,.13+0*t],1); back=back+inn; back[:,0]=np.maximum(back[:,0],0); back[0,0]=0
add('matte',grid([edge,edge+(back-edge)*.5,back]).shade(50),color=DARK)
low=back.copy(); low[:,1]=.165; add('matte',grid([back,low]).shade(50),color=DARK)
k=edge[:,0]<.47; ga,gb=edge[k]+[0,-.004,.045],edge[k]*[1,0,1]+[0,.235,.03]; gm=grid([ga,gb]).shade(50); gm.N=np.where(gm.N[:,2:]>0,-gm.N,gm.N); gm.right_side_out(); add('tx_grille',gm)
# ------------------------------------------------ splitter
E=resample(np.vstack([splE,[[0,.255,-2.59]]]),.03); E=g1(E,2.6,axis=0,mode='nearest'); E[-1,0]=0; E[-1,1]=E[-2,1]
E=np.vstack([[E[0]+[.012,-.004,.045]],E]); n_=len(E); w=np.linspace(0,1,n_)
inn=E.copy(); inn[:,2]+=np.interp(E[:,0],[0,.5,.8,1.0],[.24,.26,.30,.10]); inn[:,0]*=.93; inn[:,1]=np.maximum(E[:,1]+.02,.205)
nose=E+[0,.006,0]; under=E-[0,.010,0]; uin=inn*[1,0,1]+[0,.135,.02]
add('satin',grid([inn,nose*.4+inn*.6,nose,E+unit(E-inn)*.004-[0,.002,0],under,uin]).shade(35),color=CARBON)
# its ends turn up in front of the wheels
aF=line('arch1'); a0=aF[0]; tip=np.array([a0[0]+.012,.275,-1.86]); z0=[(-1.835,.150),(-1.84,.278),(-1.90,.262),(-1.99,.215),(-2.08,.190),(-2.09,.170),(-1.95,.150)]
o=np.array(z0); X=lambda z:np.interp(z,[-2.12,-2.0,-1.83],[E[np.abs(E[:,2]+2.10).argmin(),0]+.004,1.0,1.022]); q=resample(np.vstack([o,o[:1]])@np.array([[0,0,1],[0,1,0]]),.02); 
Vo=np.stack([X(q[:,2]),q[:,1],q[:,2]],1); Vi=Vo-[.020,0,0]; cen=Vo.mean(0); f=lambda V,s:Mesh(np.vstack([V.mean(0),V]),[(0,k+1,(k+1)%len(V)+1) for k in range(len(V))],np.tile([s,0,0],(len(V)+1,1))).right_side_out()
add('satin',f(Vo[:-1],1.),f(Vi[:-1],-1.),grid([Vo,Vi]).shade(35),color=CARBON)
# ------------------------------------------------ side: band, recess in the door, intake, sill
st=np.vstack([line('strip1'),line('strip2')[1:],line('strip3')[1:],line('strip4')[1:],line('strip5')[1:]]); st=resample(st,.03); st,_=onto(st,['side','quarter']); st=g1(st,1.5,axis=0,mode='nearest'); sn=normal_at(st,['side','quarter']); sn=g1(sn,3,axis=0); wd=np.interp(st[:,2],[st[0,2],st[0,2]+.05,st[-1,2]],[.012,.031,.034]);
def bar(Q,N,wd,h=.006):
    t=unit(np.gradient(Q,axis=0)); s=unit(np.cross(N,t)); w=wd[:,None]/2; return grid(np.stack([Q-s*w-N*.004,Q-s*w+N*h*.7,Q-s*w*.8+N*h,Q+s*w*.8+N*h,Q+s*w+N*h*.7,Q+s*w-N*.004],1)).shade(30)
def out(m,N0=(1,0,0)):
    if (m.N@np.array(N0,float)).sum()<0: m.N=-m.N
    return m.right_side_out()
add('gloss',out(bar(st,sn,wd)),color=CARBON)
sr=resample(line('stripR'),.03); add('gloss',out(bar(sr,normal_at(sr,['side','corner']),np.full(len(sr),.033))),color=CARBON)
# the recess: from a step at the front it comes back to the level of the skin
rf=line('recF'); rfi=rf+np.stack([-.042*np.interp(np.linspace(0,1,len(rf)),[0,.12,.9,1],[.55,1,1,.6]),0*rf[:,0],.030+0*rf[:,0]],1); add('paint',grid([rf,rf*.35+rfi*.65+[.004,0,0],rfi]).shade(60))
r2=line('strip2'); y=line('recLo'); r2i=r2-np.outer(np.interp(np.linspace(0,1,len(r2)),[0,.5,1],[.023,.010,.0]),[1,0,0]); yi=y-np.outer(np.interp(np.linspace(0,1,len(y)),[0,.25,.6,1],[.0,.0,.012,.025]),[1,0,0]); r2i[0]=rfi[0]; yi[-1]=rfi[-1]; yi[0]=r2i[-1]
rec=patch(['a','b','-c'],dict(a=('p','q',r2i),b=('q','r',yi),c=('p','r',rfi)),dict(p=rfi[0],q=r2i[-1],r=rfi[-1]),(1,.1,0)); add('paint',Mesh(rec.V,rec.F,rec.N)); add('paint',grid([y,yi]).shade(50))
# intake: the wall runs in from its front edge, over a shelf
def pinned(q,a,b): q=resample(q,.02); t=np.linspace(0,1,len(q))[:,None]; return q+(a-q[0])*(1-t)**2+(b-q[-1])*t**2
tr=line('triRe'); tf=pinned(L['triFr'],line('strip3')[-1],L['triFr'][-1]); tb_=pinned(L['triBo'],tf[-1],tr[0]); top,bot=tf[0],tf[-1]; s4=line('strip4'); IN=.17
wa=resample(tf,.02); ia=resample([s4[-1]+[-IN,-.01,-.02],tr[0]+[-IN,.075,-.03]],.02); m_=max(len(wa),len(ia)); u=np.linspace(0,1,m_); re=lambda q:np.stack([np.interp(u,np.linspace(0,1,len(q)),q[:,k]) for k in range(3)],1); wa,ia=re(wa),re(ia)
lip_=lambda a,b,v:a*(1-v)+b*v
add('paint',out(grid([lip_(wa,ia,v)+np.outer(np.ones(m_),[-.02*np.sin(np.pi*min(1,v*1.0))*0,0,0]) for v in (0,.15,.5,1)]).shade(60)))
ba=re(resample(tb_,.02)); ib=re(resample([wa[-1]+[-.012,.012,0],ia[-1]],.02)); sh=grid([ba,ba*.93+ib*.07,ba*.5+ib*.5,ib]).shade(60); add('paint',out(sh,(0.3,1,0)))
add('matte',grid([re(resample(tr[::-1],.02)),re(resample(tr[::-1],.02))-[IN,0,-.10]]).shade(60),grid([re(resample(s4,.02)),re(resample([top+[-.05,0,.03],ia[0]],.02))]).shade(60),color=DARK)
pl=np.array([s4[-1]-[IN-.01,.0,-.06],tr[0]-[IN-.01,-.05,-.06],ia[-1]-[.01,0,0],ia[0]-[.01,0,0]]); add('matte',Mesh(pl,[(0,1,2),(0,2,3)]),color='#030304')
# carbon between door and intake, and the sill
a3,kr=line('strip3'),line('sillR'); kT=kr[0]; sF=line('sillF'); yb=.142
low=np.array([[wide(z,.15)+.006,y,z] for z,y in ((1.062,yb+.004),(.9,yb),(.62,yb),(.3,yb),(0,yb),(-.35,yb),(-.7,yb),(-1.085,.146))]); 
Y=patch(['s3','tf','tb','-kr','lo0','lo','lo1','sf','-rl'],dict(s3=('a','b',a3),tf=('b','c',tf),tb=('c','d',tb_),kr=('k','d',kr),lo0=('k','l',[kT,low[0]]),lo=('l','m',low),lo1=('m','n',[low[-1],sF[0]]),sf=('n','o',sF),rl=('a','o',y)),dict(a=a3[0],b=a3[-1],c=tf[-1],d=tb_[-1],k=kT,l=low[0],m=low[-1],n=sF[0],o=sF[-1]),(1,.05,0),h=.03)
add('gloss',Mesh(Y.V,Y.F,Y.N),color=CARBON)
# a blade along the bottom, and the fin in front of the rear wheel
zz=np.linspace(-1.08,.72,30); e=np.interp(zz,[-1.08,-.9,0,.5,.72],[.002,.012,.030,.030,.012]); yy=np.interp(zz,[-1.08,0,.72],[.150,.155,.158]); wx=wide(zz,.15)
bl=[np.stack([wx+a*e+c,yy+b,zz],1) for a,b,c in ((0,.060,.001),(.55,.030,.002),(1,.004,.004),(1,-.008,.003),(0,-.014,-.03))]; add('satin',out(grid(bl).shade(40)),color=CARBON)
fin=np.array([(1.058,.146),(1.036,.330),(.97,.334),(.88,.318),(.80,.272),(.70,.205),(.62,.172),(.56,.160),(.55,.142)]); q=resample(np.vstack([fin,fin[:1]])@np.array([[0,0,1],[0,1,0]]),.03); xo=wide(q[:,2],q[:,1])+np.interp(q[:,2],[.55,.75,1.06],[.018,.024,.016]); Vo=np.stack([xo,q[:,1],q[:,2]],1)
add('satin',f(Vo[:-1],1.),grid([Vo,Vo-[.05,0,0]]).shade(35),color=CARBON)
# ------------------------------------------------ tail lamps: a black band with a red line and ribs
tu=np.vstack([line('tail1'),line('tail2')[1:]]); tl_=resample(L['tailLo'],.03); tB=line('tailSide')[-1]; tl_=g1(tl_,1.2,axis=0,mode='nearest'); tl_[0]=tB; tl_[-1,0]=0
ts=line('tailSide'); n_=np.array([0,0,1.])
band=patch(['u','m','-l','-s'],dict(u=('a','b',tu-[0,.012,.012]),m=('b','c',[tu[-1]-[0,.012,.012],tl_[-1]]),l=('d','c',tl_),s=('a','d',ts)),dict(a=(tu-[0,.012,.012])[0],b=(tu-[0,.012,.012])[-1],c=tl_[-1],d=tl_[0]),(.3,.05,.95),h=.024)
bm=Mesh(band.V,band.F,band.N); add('gloss',bm,color='#0d0a0b'); bt=cKDTree(band.V); BN=lambda q:band.N[bt.query(q)[1]]
K=240; r_=lambda q:resample(q,np.linalg.norm(np.diff(q,axis=0),axis=1).sum()/K)[:K+1]; U,D=r_(tu-[0,.012,.012]),r_(tl_)
def at(u,v): i=u*K; a=int(min(i,K-1)); f_=i-a; p=lambda q:q[a]*(1-f_)+q[a+1]*f_; q=p(D)*(1-v)+p(U)*v; return q
def on(q,up): 
    q=np.array(q); d,i=bt.query(q,k=5); w=1/(d+.003)**2; w/=w.sum(1,keepdims=True); N=unit((band.N[i]*w[...,None]).sum(1)); off=((q[:,None]-band.V[i])*band.N[i]).sum(-1); return q-N*(off*w).sum(1)[:,None]+N*up,N
q,N=on([at(u,.20) for u in np.linspace(.045,1,70)],.003); add('tail',ribbon(q,N,.0095))
for u in np.linspace(.05,.955,42):
    if abs(u-.335)<.012: continue
    a,b=at(u+.012,.30),at(u-.012,.88); q,N=on(resample([a,b],.02),.003); add('tail',ribbon(q,N,.0042))
q,N=on([at(.335,v) for v in np.linspace(0,1,8)],.0035); add('matte',ribbon(q,N,.006),color=DARK)
sq=np.vstack([on([at(u,v)],0)[0] for u,v in ((.052,.02),(.03,.5),(.02,.98))])
c=at(1,.55); add('chrome',block((.052,.082,.008),c+[0,0,.012],.004),color='#c4c9cf',whole=True)
# ------------------------------------------------ black panel under them, with the plate
pt=line('panTop'); pI=pt[0]; lowm=np.array([0,.585,2.335]); 
pan=patch(['l','m','b','p'],dict(l=('d','c',tl_),m=('c','e',[tl_[-1],(0,.70,2.235),lowm]),b=('e','i',[lowm,(.2,.587,2.335),pI]),p=('i','d',pt)),dict(d=tl_[0],c=(tl_)[-1],e=lowm,i=pI),(.2,.2,.96),h=.03)
add('gloss',Mesh(pan.V,pan.F,pan.N),color=CARBON)
# ------------------------------------------------ diffuser
dt=resample(np.vstack([L['dif'],[[.10,.557,2.384]]]),.035); dt=g1(dt,1.5,axis=0,mode='nearest'); bl_=resample(line('bumLo'),.035); a_=dt+[0,0,.004]
D_=np.vstack([dt,[[.05,.557,2.386],[0,.557,2.386]]]); T_=np.vstack([line('bumLo'),[[.2,.590,2.337],[.1,.586,2.336],lowm]]); T_=resample(T_,.02); T_=np.stack([D_[:,0],np.interp(D_[:,0],T_[::-1,0],T_[::-1,1]),np.interp(D_[:,0],T_[::-1,0],T_[::-1,2])],1); a_=D_+[0,0,.004]
fr=[T_-[0,-.004,.012],T_*.5+a_*.5+[0,.004,.012],a_+[0,.0,.006],a_+[0,-.034,.0],a_+[-.004,-.040,-.05]]; fr[-1][-1,0]=0; add('gloss',out(grid(fr).shade(40),(0,.3,1)),color=CARBON)
al=np.vstack([dt,[[0,.557,2.36]]]); top_=al+[0,-.036,-.05]; floor=np.stack([al[:,0]*.97,np.full(len(al),.165),np.interp(al[:,0],[0,.6,.95],[1.93,1.90,1.80])],1); q=[top_*(1-v)+floor*v+[0,.03*np.sin(np.pi*v),-.05*np.sin(np.pi*v)] for v in np.linspace(0,1,6)]; add('matte',out(grid(q).shade(60),(0,-.3,1)),color='#0a0b0c')
def finp(x,top,y1=.158):
    y,z=top; o=np.array([(y-.02,z-.06),(y-.004,z+.004),(y-.09,z-.004),(y-.20,z-.05),(y-.31,z-.14),(y1+.02,z-.27),(y1,z-.36),(y1,z-.50),(y1+.12,z-.42)]); return o
for x,top in ((.105,(.557,2.384)),(.312,(.545,2.325)),(.640,(.462,2.185))):
    o=finp(x,top); plate(resample(np.vstack([o,o[:1]])@np.array([[0,1,0],[0,0,1]]),.03)[:-1][:,1:],0,x-.008,x+.008,'gloss',CARBON)
for y0,dz in ((.375,-.10),(.285,-.18)):
    k=al[:,0]<=.80; e_=al[k]; e_=np.stack([e_[:,0],np.minimum(y0,e_[:,1]-.07),e_[:,2]+dz],1); add('gloss',out(grid([e_-[0,0,.12],e_,e_-[0,.012,0],e_-[0,.012,.12]]).shade(40),(0,.5,1)),color=CARBON)
q=np.array([(.40,.345,2.235),(.60,.325,2.165)]); add('tail',grid([q,q-[0,.026,.006]]).shade())
bB=line('bumLo')[0]; cx=wide(1.85,.3); sp=np.array([(1.800,.168),(1.803,.330),(1.86,.345),(1.93,.352),(1.98,.35),(1.97,.27),(1.93,.20),(1.88,.168)]); q=resample(np.vstack([sp,sp[:1]])@np.array([[0,0,1],[0,1,0]]),.03); xo=np.interp(q[:,2],[1.79,1.86,1.93,1.99],[cx-.002,cx-.012,cx-.055,cx-.115]); Vo=np.stack([xo,q[:,1],q[:,2]],1); add('gloss',f(Vo[:-1],1.),grid([Vo,Vo-[.10,0,.02]]).shade(35),color=CARBON)
# ------------------------------------------------ the cover over the motors
def lay(poly,names,up=.004,h=.04):
    from scipy.spatial import Delaunay; from matplotlib.path import Path
    o=resample(np.vstack([poly,poly[:1]])@np.array([[1,0,0],[0,0,1]]),h)[:-1][:,[0,2]]; xs=np.arange(o[:,0].min(),o[:,0].max(),h); zs=np.arange(o[:,1].min(),o[:,1].max(),h); G=np.array([(x,z) for x in xs for z in zs]); pth=Path(o); G=G[pth.contains_points(G,radius=-.3*h)|pth.contains_points(G)] if len(G) else G
    G=G[cKDTree(o).query(G)[0]>h*.6] if len(G) else G; A=np.vstack([o,G]); T=Delaunay(A).simplices; T=T[pth.contains_points(A[T].mean(1))]
    k=np.isin(S.pid,[i for i,p in enumerate(S.patches) if p['name'] in names]); ids=np.unique(S.F[k]); d,i=cKDTree(S.V[ids][:,[0,2]]).query(A,k=5); w=1/(d+.004)**2; w/=w.sum(1,keepdims=True); B=S.V[ids][i]; Nn=S.N[ids][i]; y=(w*(B[...,1]-((A[:,None,0]-B[...,0])*Nn[...,0]+(A[:,None,1]-B[...,2])*Nn[...,2])/np.maximum(Nn[...,1],.3))).sum(1); N=unit((Nn*w[...,None]).sum(1)); return Mesh(np.stack([A[:,0],y,A[:,1]],1)+N*up,T,N).right_side_out()
def hole(m):
    """A dark patch that is to look like an opening: it shows what is behind the car, not the sky above"""
    m=m.copy(); m.N=np.tile(unit(np.array([0,-.25,1.])),(len(m.V),1)); return m
add('gloss',hole(lay([(.085,1.22),(.33,1.08),(.47,1.10),(.43,1.45),(.40,1.62),(.16,1.60)],['roof'])),color=DARK)
add('gloss',hole(lay([(0,.735),(.40,.715),(.52,.70),(.52,.715),(.40,.735),(0,.757)],['roof'],h=.05)),color=DARK)
for z in (.86,.96,1.06): add('gloss',hole(lay([(0,z),(.42,z-.03),(.42,z-.016),(0,z+.014)],['roof'],h=.05)),color=DARK)
add('gloss',lay([(0,1.10),(.06,1.12),(.13,1.64),(0,1.66)],['roof'],up=.014),color='#1b1d21')
# ------------------------------------------------ wing
def foil(xs,le,te,y,thick,camber=.10,nz=9):
    """a wing section along x: where its edges are, how high, how thick"""
    s=.5-.5*np.cos(np.linspace(0,np.pi,nz)); t=lambda c:5*(.2969*np.sqrt(c)-.126*c-.3516*c**2+.2843*c**3-.1036*c**4); rows=[]
    for x,a,b,h_,k in zip(xs,le,te,y,thick):
        c=b-a; up=[(x,h_-camber*c*np.sin(np.pi*v)*.6+k*t(v)+.10*c*v,a+c*v) for v in s]; dn=[(x,h_-camber*c*np.sin(np.pi*v)*.6-k*t(v)+.10*c*v,a+c*v) for v in s[::-1]]; rows.append(up+dn[1:])
    return grid(np.array(rows)).shade(45)
xs=np.linspace(0,.985,14); add('gloss',foil(xs,np.interp(xs,[0,.5,1],[1.955,1.965,1.99]),np.interp(xs,[0,.5,1],[2.275,2.29,2.31]),np.interp(xs,[0,.55,1],[1.200,1.205,1.215]),np.full(14,.026)),color=CARBON)
ep=np.array([PT['epRT'],PT['epFT'],PT['epFB'],PT['epB']]); o=ep[:,[1,2]]; o=np.vstack([o[0],o[0]*.4+o[1]*.6+[.006,0],o[1],o[2],o[3],o[3]*.45+o[0]*.55+[-.035,.03]]); pe=rounded(o,.022,4)
xe=lambda y,z:.990+.035*(1.18-y); from matplotlib.path import Path; from scipy.spatial import Delaunay
T=Delaunay(pe).simplices; T=T[Path(pe).contains_points(pe[T].mean(1))]; Vo=np.stack([xe(pe[:,0],0)+.012,pe[:,0],pe[:,1]],1); Vi=Vo-[.016,0,0]; add('gloss',Mesh(Vo,T,np.tile([1.,0,0],(len(Vo),1))).right_side_out(),Mesh(Vi,T,np.tile([-1.,0,0],(len(Vi),1))).right_side_out(),grid([np.vstack([Vo,Vo[:1]]),np.vstack([Vi,Vi[:1]])]).shade(35),color=CARBON)
from curves import side_poly
stz=side_poly([('s1',[(462,76),(590,82),(640,105),(700,170),(806,297),(775,312),(690,318),(612,316),(606,296),(588,258),(520,232),(476,226)])],.535)
o=resample(np.vstack([stz,stz[:1]]),.03)[:-1][:,1:]; 
def lean(m,x0): m=m.copy(); y=m.V[:,1]; m.V[:,0]+=x0+.03*(y-1.2)/.2; return m
from matplotlib.path import Path as _P
base=len(P); plate(o,0,-.011,.011,'gloss',CARBON); lk,m=P.pop(base); add('gloss',lean(m,.520),color=CARBON)
# the V in the middle that carries it
q=np.array([[0,1.012,1.80],[.05,1.03,1.80],[.50,1.195,1.985]]); r=np.array([[0,1.012,1.90],[.05,1.03,1.905],[.50,1.200,2.20]]); q,r=resample(q,.06),resample(r,.06); k=min(len(q),len(r)); q,r=q[:k],r[:k]; add('gloss',grid([q,(q+r)/2-[0,.006,0],r]).shade(50),grid([q+[0,.016,0],(q+r)/2+[0,.012,0],r+[0,.012,0]]).shade(50),color=CARBON)
# ------------------------------------------------ mirrors
th=np.linspace(0,2*np.pi,25); rows=[]; cM=np.array([1.015,.962,-.690])
prof=[(-1,.03),(-.93,.40),(-.75,.68),(-.45,.90),(-.1,1),(.3,1.0),(.62,.93),(.85,.80),(.97,.66)]
for v,r in prof:                                     # from the front to the glass
    z=.105*v; rows.append([(np.sign(np.cos(a))*abs(np.cos(a))**.85*.128*r+.016*v,(np.sign(np.sin(a))*abs(np.sin(a))**.8*(.064 if np.sin(a)>0 else .050))*r+.004*v,z) for a in th])
sh=grid(np.array(rows)+cM).shade(50); 
if ((sh.V-cM)*sh.N).sum()<0: sh.N=-sh.N
sh.right_side_out(); add('paint',sh.cut((0,1,0),cM[1]-.022)); add('gloss',sh.cut((0,-1,0),-(cM[1]-.022)),color=DARK)
R_=np.array(rows[-1])+cM; add('chrome',Mesh(np.vstack([R_.mean(0)-[0,0,.004],R_-[0,0,.004]]),[(0,k+1,(k+1)%25+1) for k in range(25)],np.tile([0,0,1.],(26,1))).right_side_out(),color='#8f979e')
sk=np.array([[.885,.868,-.80],[.93,.895,-.775],[.985,.925,-.72]]); add('gloss',tube(resample(sk,.02),.020,8,flat=.55),color=DARK)
# ------------------------------------------------ arches, floor
for nm,zc in ((('arch1','arch2'),-1.45),(('archR1','archR2','archR3'),1.45)):
    a=np.vstack([line(nm[0])]+[line(k)[1:] for k in nm[1:]]); a=resample(a,.05); lip0=a-[.016,0,0]; add('paint',out(grid([a,lip0]).shade(50))) ; add('matte',grid([lip0,lip0-[.34,0,0]]).shade(60),color='#101112')
E2=[(-2.36,.60),(-1.86,.60)]; 
# ------------------------------------------------ lines between panels
def gap(Q,names,wd=.0042,up=.0009,h=.02):
    q,N=onto(resample(Q,h),names,up); add('matte',ribbon(q,N,wd),color='#060607')
gap(line('doorF'),['fender','side'],.005); dr=L['doorR']; gap(dr[dr[:,1]>dr[45][1]-.004],['side'],.005); gap(line('hoodFront'),['nose','hood'],.005); gap(line('hoodSide')[1:],['hood'],.004)
cl=np.array([PT['cutL'],PT['cutA']]); gap(resample(cl,.03),['fender'],.0036)
ports=np.array([PT[k] for k in('portRT','portFT','portFB','portRB')]); c=ports.mean(0); e1=unit(ports[1]-ports[0]+ports[2]-ports[3]); e2=ports[0]-ports[3]+ports[1]-ports[2]; e2=unit(e2-e1*(e1@e2)); q2=np.stack([(ports-c)@e1,(ports-c)@e2],1); rr=rounded(q2,.035,5); rr=np.vstack([rr,rr[:1]]); gap(c+rr[:,:1]*e1+rr[:,1:]*e2,['side'],.0036)
y4=np.vstack([dr[45:]]); yk=y4[y4[:,1]<.66]; yn=np.tile([1.,0,0],(len(yk),1)); yt=cKDTree(Y.V); yq=resample(yk,.02); d,i=yt.query(yq); yq[:,0]=Y.V[i][:,0]+.0012; add('matte',ribbon(yq,Y.N[i],.006),color='#020203')
# badge on the nose
c=PT['badgeF']*[0,1,1]; q,N=onto(c[None],['nose'],.002); n0=N[0]*[0,1,1]; n0=unit(n0); e2=unit(np.cross(n0,[1,0,0])); e2=e2*np.sign(e2[1]); wq,hq=.030,.034; V=np.array([q[0]*[0,1,1]+[sx*wq,0,0]+e2*sy*hq for sx,sy in((-1,-1),(1,-1),(1,1),(-1,1))]); add('chrome',Mesh(V,[(0,1,2),(0,2,3)],np.tile(n0,(4,1))).right_side_out(),color='#b9bfc6',whole=True)
# wipers' tray
cw=resample(np.vstack([line('cowlO'),line('cowlI')[1:]]),.03); q=cw+[0,.004,.0]; g=cw+np.stack([-.0*cw[:,0],.026+0*cw[:,0],.055+0*cw[:,0]],1); g,_=onto(g,['windshield'],.003); add('matte',grid([cw+[0,.003,-.004],g]).shade(60),color=DARK)
# under the glass: a dark shelf from the hood to the dashboard, and ledges along the doors
q=resample(np.vstack([line('cowlO'),line('cowlI')[1:]]),.05); q2=np.stack([q[:,0]*.94,np.full(len(q),.832),np.full(len(q),-1.02)],1); q3=q2-[0,.16,0]; add('matte',grid([q-[0,.004,-.004],q*.5+q2*.5-[0,.012,0],q2,q3]).shade(50),color='#101113')
q=resample(np.vstack([line('foot')[::-1],line('belt')[1:]]),.05); add('matte',grid([q-[0,.003,0],q-[.09,.012,0],q-[.10,.10,0]]).shade(50),color='#101113')
def everything():
    out_=[]
    for look,m in P: out_+=[(look,m),(look,m.moved(MIRROR))]
    return out_+W
# ------------------------------------------------ wheels
import wheels as WH
R0,WD,RR=.364,.300,.2700      # tire, its width, rim
SILVER='#d3d7dc'; INK='#0d0e10'
face=lambda r:np.interp(r,[.04,.09,.20,.262],[-.098,-.104,-.121,-.132])
def polar(pts,n=9): 
    """(radius, degrees) corners as a line on the wheel's face, a few points to each side"""
    q=np.array([(r*np.cos(np.radians(a)),r*np.sin(np.radians(a))) for r,a in pts]); return q
def bars(xy,width,color,dark,dx=0.,face_=.72,deep=.034):
    r=np.hypot(*xy.T); a=np.unwrap(np.arctan2(xy[:,1],xy[:,0])); return WH.spoke(np.stack([face(r)+dx,r,a],1),np.full(len(r),width),face=face_,deep=deep,color=color,dark=dark)
def window():
    c=polar([(.262,-23.5),(.193,-31.5),(.088,-26),(.058,0),(.088,26),(.193,31.5),(.262,23.5)])
    c=np.vstack([c[:1]*.9+c[1:2]*.1,c[1],c[2],c[3],c[4],c[5],c[6]*.9+c[5]*.1])
    # round the inner end; along the rim it follows the circle
    o=rounded(np.vstack([polar([(.2585,-23.5),(.193,-31.5),(.074,-34),(.060,0),(.074,34),(.193,31.5),(.2585,23.5)])]),.010,3)
    arc=np.array([(.2585*np.cos(t),.2585*np.sin(t)) for t in np.radians(np.linspace(-23.5,23.5,9))])
    k=np.hypot(*o.T)<.2572; o=o[k]; a=np.arctan2(o[:,1],o[:,0]); 
    # from one rim corner over the hub's side to the other, then back along the rim
    an=np.arctan2(o[:,1],o[:,0]); g=np.argmax(np.hypot(*(np.roll(o,-1,0)-o).T)); o=np.roll(o,-g-1,0)      # cut where the rim's side was
    if np.hypot(*(o[0]-arc[-1]))>np.hypot(*(o[-1]-arc[-1])): o=o[::-1]
    q=np.vstack([arc,o,arc[:1]]); P=resample(np.c_[q,0*q[:,0]],.012)[:,:2]; return P
wP=window()
def wheel():
    silver=[];ink=[]
    for k in range(5):
        t=np.radians(72*k+90); Rk=np.array([[np.cos(t),-np.sin(t)],[np.sin(t),np.cos(t)]]); w=wP@Rk.T; silver.append(bars(w,.0125,SILVER,INK))
        for d in (-15,-5,5,15): q=polar([(.070,d*1.2),(.16,d*1.1),(.262,d*.95)]); q=resample(np.c_[q,0*q[:,0]],.05)[:,:2]@Rk.T; ink.append(bars(q,.0075,'#17191b',INK,dx=.016,deep=.03))
        t2=np.radians(72*k+90+36); R2=np.array([[np.cos(t2),-np.sin(t2)],[np.sin(t2),np.cos(t2)]]); q=polar([(.045,0),(.12,0),(.196,0)])@R2.T; ink.append(bars(q,.030,'#141618',INK,dx=.010,face_=.9,deep=.04))
        for s_ in (-1,1): q=polar([(.186,0),(.225,s_*4.5),(.264,s_*9)])@R2.T; ink.append(bars(q,.020,'#141618',INK,dx=.010,face_=.9,deep=.04))
    cap=lathe([(-.112,.0008),(-.112,.030),(-.108,.033)],30,linear('#1b1d20'),30); ring=lathe([(-.108,.033),(-.111,.036),(-.106,.040),(-.09,.041)],30,linear('#9aa0a7'),40)
    hub=lathe([(-.106,.040),(-.100,.062),(-.075,.072)],30,linear(INK),30)
    rimp=WH.barrel(RR,-.139,.135,'#1b1c1f','#3b3e43')
    return dict(tx_tire=WH.tire(R0,WD,RR,64),alloy=join([*silver,ring]),satin=join([rimp[0],*ink,cap,hub,rimp[1],WH.shutter(.255,.10)]),metal=WH.brake(.205,-.045,.09,'#8d9094',48))
def caliper(front):
    """around the front of the front brake and the back of the rear one, for the right side: x points out"""
    a=np.radians(np.linspace(-38,38,13)); s=-1 if front else 1; rows=[]
    for x,r0,r1 in ((-.010,.142,.222),(.026,.142,.226),(.040,.150,.216)): rows.append((x,r0,r1))
    out_=[np.stack([np.full(13,x),r*np.sin(a),s*r*np.cos(a)],1) for x,r in ((.0,.228),(.066,.228),(.080,.216),(.080,.156),(.066,.142),(.0,.142))]
    return grid(np.array(out_)).shade(45)
