"""Makes the engine sounds of the game (src/assets/engines, src/data/engineLoops.ts) from recordings of real vehicles.

  python3 scripts/engine-sounds.py FOLDER

FOLDER holds clones of the public repositories below, each named owner_repo. What was recorded, by whom, and under which
license is in public/sounds/CREDITS.md. Every recording is held at one engine speed, cut to whole turns, evened out,
and lined up with its neighbors, so that the game can go from one to the next (src/game/engineVoice.ts).

  StrykerGames/moogames, Jxstrr0/350Chev, justinagaudelli-eng/supercar-engine-sound, hemishgogineni/ViceRush,
  Aleksandr-pro/Nitches, rudyrdx/night-pass, silasedel/gta-v2, martinekzeo/drivelikeg, mehmetxeyd/xotic-site,
  sebastienguillon/ow-game1

Needs numpy, scipy and ffmpeg.
"""
import json
import sys
from pathlib import Path

SOURCES = Path(sys.argv[1]) if len(sys.argv) > 1 else sys.exit(__doc__)
ROOT = Path(__file__).resolve().parent.parent

import subprocess

import numpy as np
SR=32000
def load(f,ss=None,t=None):
    a=['ffmpeg','-v','error']+(['-ss',str(ss)] if ss is not None else [])+(['-t',str(t)] if t else [])+['-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-']
    return np.frombuffer(subprocess.run(a,capture_output=True).stdout,np.float32).copy()
def comb(x,cyl,lo=500,hi=9500,near=None):
    """rpm that best explains the peaks: harmonics of the firing rate"""
    n=1<<int(np.ceil(np.log2(max(len(x)*4,65536)))); X=np.abs(np.fft.rfft(x*np.hanning(len(x)),n)); f=np.arange(len(X))*SR/n
    L=np.log(X+1e-9); w=int(60/(SR/n)); 
    base=np.convolve(np.pad(L,(w,w),'edge'),np.ones(2*w+1)/(2*w+1),'valid'); W=np.maximum(L-base,0)
    r=np.arange(lo,hi,2.) if near is None else np.arange(near*.9,near*1.1,1.)
    best=[]
    for rpm in r:
        f0=rpm/60*cyl/2; k=np.arange(1,13); fk=k*f0; fk=fk[fk<4500]
        if len(fk)<3: best.append(0); continue
        i=np.round(fk/(SR/n)).astype(int); v=np.maximum.reduce([W[np.clip(i+d,0,len(W)-1)] for d in (-1,0,1)])
        g=np.round((fk-f0/2)/(SR/n)).astype(int); u=W[np.clip(g,0,len(W)-1)]
        best.append((v*k[:len(v)]**-.35).sum()/ (k[:len(v)]**-.35).sum() - .6*(u*k[:len(u)]**-.35).sum()/(k[:len(u)]**-.35).sum())
    best=np.array(best); j=best.argmax(); return r[j],best[j]
def stats(x):
    X=np.abs(np.fft.rfft(x*np.hanning(len(x))))**2; f=np.arange(len(X))*SR/len(x); X[f<40]=0
    c=(X*f).sum()/X.sum(); return 20*np.log10(np.sqrt((x**2).mean())+1e-9), c, X[f>1500].sum()/X.sum(), f[np.searchsorted(np.cumsum(X)/X.sum(),.995)]
from scipy.signal import firwin2, fftconvolve, resample_poly, butter, sosfiltfilt
OUT=24000
def tracked(x,cyl,lo,hi,win=0.12,hop=0.01,slope=0.05,hmax=14,top=3500):
    """rpm over time: the comb of firing notes that fits best, without jumps"""
    n=1<<int(np.ceil(np.log2(win*SR*4))); w=int(win*SR); h=int(hop*SR); W=np.hanning(w)
    T=np.arange(0,max(1,len(x)-w),h); r=np.exp(np.arange(np.log(lo),np.log(hi),0.006)); f=np.arange(n//2+1)*SR/n
    S=np.zeros((len(T),len(r))); bw=int(80/(SR/n))
    k=np.arange(1,hmax+1)[None,:]; F=(r[:,None]/60*cyl/2)*k; ok=F<top; I=np.clip(np.round(F/(SR/n)).astype(int),0,n//2); J=np.clip(np.round((F-r[:,None]/60*cyl/4)/(SR/n)).astype(int),0,n//2); wt=ok*k**-.5; wt=wt/wt.sum(1,keepdims=True)
    for a,t in enumerate(T):
        L=np.log(np.abs(np.fft.rfft(x[t:t+w]*W,n))+1e-7); c=np.cumsum(np.pad(L,(bw+1,bw),'edge')); L=np.maximum(L-(c[2*bw+1:]-c[:-2*bw-1])/(2*bw+1),-.5)
        S[a]=(L[I]*wt).sum(1)-.5*(L[J]*wt).sum(1)
    m=max(1,int(slope/0.006)); D=np.zeros_like(S); B=np.zeros(S.shape,int); D[0]=S[0]
    for a in range(1,len(T)):
        P=np.stack([np.roll(D[a-1],s)-.02*abs(s) for s in range(-m,m+1)]); 
        for s in range(-m,m+1):
            if s>0: P[s+m,:s]=-1e9
            if s<0: P[s+m,s:]=-1e9
        b=P.argmax(0); D[a]=S[a]+P[b,np.arange(len(r))]; B[a]=np.arange(len(r))-(b-m)
    q=np.zeros(len(T),int); q[-1]=D[-1].argmax()
    for a in range(len(T)-1,0,-1): q[a-1]=B[a,q[a]]
    return (T+w/2)/SR, r[q], S[np.arange(len(T)),q]
def warp(x,t,rpm,target,cyl,passes=3):
    """as if the engine had held `target` all along"""
    from scipy.ndimage import gaussian_filter1d
    n=np.arange(len(x)); R=np.interp(n/SR,t,gaussian_filter1d(rpm,2)); 
    for p in range(passes+1):
        ph=np.cumsum(R)/60*cyl/2/SR   # firings so far
        N=int((ph[-1]-ph[0])/(target/60*cyl/2)*SR); at=np.interp(np.arange(N)*(target/60*cyl/2)/SR+ph[0],ph,n)
        i=np.clip(at.astype(int),1,len(x)-3); d=at-i; a,b,c,e=x[i-1],x[i],x[i+1],x[i+2]
        y=b+.5*d*(c-a+d*(2*a-5*b+4*c-e+d*(3*(b-c)+e-a)))
        if p==passes: return y,at
        f0=target/60*cyl/2; tt=np.arange(N)/SR; dph=np.zeros(N); ww=np.zeros(N)
        L=max(int(SR*0.05),int(3*SR/f0))
        for k in (1,2,3,4,6):
            if k*f0>2500: break
            z=y*np.exp(-2j*np.pi*k*f0*tt); w=np.hanning(2*L+1); w/=w.sum(); z=fftconvolve(z,w,'same')
            u=np.unwrap(np.angle(z)); fr=np.gradient(fftconvolve(np.pad(u,(L,L),'edge'),w,'valid'))*SR/(2*np.pi)/k
            g=np.abs(z)**1; dph+=np.clip(fr,-.06*f0,.06*f0)*g; ww+=g
        df=dph/(ww+1e-12)                     # Hz of the firing rate still off
        R=R*np.interp(n,at,1+df/f0)
def resamp(x,m):
    """to exactly m samples, once around"""
    X=np.fft.rfft(x); Y=np.zeros(m//2+1,complex); k=min(len(X),len(Y)); Y[:k]=X[:k]; return np.fft.irfft(Y,m)*m/len(x)
def closed(y,f0,firings,fade,at=0):
    """a loop of so many firings, whose end runs into its start"""
    a=int(at); n=firings*SR/f0; X=fade*SR/f0; seg=y[a:a+int(round(n+X))].copy(); n=int(round(n)); X=len(seg)-n
    w=.5-.5*np.cos(np.pi*(np.arange(X)+.5)/X); out=seg[:n].copy(); out[:X]=out[:X]*w+seg[n:n+X]*(1-w); return out
def orders(z,firings,cyl,per):
    """phase and strength of the notes of one loop; `per` counts them by engine cycle or by firing"""
    n=len(z); Z=np.fft.rfft(z)/n; base=firings/cyl if per=='cycle' else firings
    K=np.arange(1,(6*cyl if per=='cycle' else 8)+1); i=np.round(K*base).astype(int); i=i[i<len(Z)]; return Z[i]
def aligned(z,firings,ref,rf,cyl):
    whole=firings%cyl==0 and rf%cyl==0; per='cycle' if whole else 'firing'
    A=orders(z,firings,cyl,per); B=orders(ref,rf,cyl,per); k=min(len(A),len(B)); A,B=A[:k],B[:k]
    c=A*np.conj(B); c=c/(np.abs(c)**.5+1e-12); s=np.arange(0,1,1/720); v=(c[None,:]*np.exp(2j*np.pi*np.arange(1,k+1)[None,:]*s[:,None])).real.sum(1)
    b=s[v.argmax()]; unit=len(z)/(firings/cyl if per=='cycle' else firings); return np.roll(z,-int(round(b*unit))), v.max()/np.abs(c).sum()
def loudness(x,sr=OUT):
    """what a phone plays of it, as the ear weighs it (dB)"""
    X=np.abs(np.fft.rfft(x))**2/len(x)**2*2; f=np.maximum(np.arange(len(X))*sr/len(x),1.)
    aw=(12194**2*f**4)/((f**2+20.6**2)*np.sqrt((f**2+107.7**2)*(f**2+737.9**2))*(f**2+12194**2))*1.26
    return 10*np.log10((X*aw**2/(1+(300/f)**4)).sum()+1e-14)
S=str(SOURCES)+'/'; RAW=S+'StrykerGames_moogames/Slamway/Tools/Audio/recordings/'; GTA=S+'silasedel_gta-v2/public/assets/audio/engines/'; CH=S+'Jxstrr0_350Chev/sounds/'
PK=S+'justinagaudelli-eng_supercar-engine-sound/public/samples/'; VR=S+'hemishgogineni_ViceRush/audio/'; GT=S+'Aleksandr-pro_Nitches/src/assets/audio/shelby/'; DY=S+'martinekzeo_drivelikeg/public/audio/engines/v8/'
def per(rpm,cyl): return rpm/60*cyl/2
def fine(x,rpm,cyl,span=.02):
    """the exact speed of a steady stretch, near the one we know"""
    n=1<<20; X=np.abs(np.fft.rfft(x*np.hanning(len(x)),n)); f0=per(rpm,cyl); g=np.linspace(1-span,1+span,401); s=np.zeros(401)
    for k in (.5,1,1.5,2,3,4,5,6,8): i=np.round(g*f0*k*n/SR).astype(int); i=i[i<len(X)]; s[:len(i)]+=np.log(X[i]+1e-6)
    return rpm*g[s.argmax()]
def held(x,rpm,cyl,sec=.9,at=.1,whole=True):
    """a loop out of a recording that already holds its speed"""
    r=fine(x,rpm,cyl); y,_=warp(x,np.array([0,len(x)/SR]),np.array([r,r]),rpm,cyl,2); f0=per(rpm,cyl); u=cyl if whole else 1
    fd=max(3,int(.12*f0)); room=len(y)/SR*f0-fd-2; m=max(u,int(min(sec*f0,room)//u)*u) if room>=u else int(room); return closed(y,f0,m,fd,at=max(0,min(at*SR,len(y)-(m+fd+1)*SR/f0))),m
def asis(f,rpm,cyl):
    x=load(f); m=len(x)/SR*per(rpm,cyl); return x,int(round(m)),abs(m-round(m))
def from_sweep(x,t,r,target,cyl,sec=.8,lo=None,hi=None,whole=True):
    """a loop out of the moment a sweep passes this speed"""
    m=np.ones(len(t),bool)
    if lo is not None: m&=(t>=lo)&(t<=hi)
    c=t[m][np.argmin(np.abs(np.log(r[m]/target)))]; w=max(sec*.75,.45)
    a=max(lo or 0,c-w); b=min(hi or t[-1],c+w); s=(t>=a-.05)&(t<=b+.05); seg=x[int(a*SR):int(b*SR)]
    y,at=warp(seg,t[s]-a,r[s],target,cyl); f0=per(target,cyl)
    # the level holds too
    from scipy.ndimage import gaussian_filter1d
    e=np.sqrt(gaussian_filter1d(y**2,SR*.12)); y=y/(e+1e-6)*np.median(e); fd=max(3,int(.1*f0)); u=cyl if whole else 1
    room=len(y)/SR*f0-fd-2; k=int(min(sec*f0,room)//u)*u; 
    if k<u: k=int(room)
    return closed(y,f0,k,fd,at=(len(y)-(k+fd)*SR/f0)/2),k
def psola(z,m,ratio,want=None):
    """the same bangs, closer together or further apart: the pitch moves, the sound of the pipes stays"""
    P=len(z)/m; Q=P/ratio; m2=want or m; n=int(round(m2*Q)); out=np.zeros(n); W=int(round(P*min(1.0,max(.9,1/ratio)))) if ratio<1 else int(round(P)); w=np.hanning(2*W+1)
    zz=np.concatenate([z,z,z]); nrm=np.zeros(n)
    for i in range(m2):
        c=int(round((i%m)*P))+len(z); o=int(round(i*Q)); idx=(o+np.arange(-W,W+1))%n; np.add.at(out,idx,zz[c-W:c+W+1]*w); np.add.at(nrm,idx,w)
    return out/np.maximum(nrm,.35)**.6
def eq(z,pts,sr=SR):
    """[(Hz, dB)] around the loop, so its seam stays shut"""
    Z=np.fft.rfft(z); f=np.maximum(np.arange(len(Z))*sr/len(z),1); g=np.interp(np.log(f),np.log([p[0] for p in pts]),[p[1] for p in pts]); return np.fft.irfft(Z*10**(g/20),len(z))
def env(z,sr=SR,ce=np.geomspace(50,9000,40)):
    X=np.abs(np.fft.rfft(z))**2/len(z)**2; f=np.arange(len(X))*sr/len(z); return ce,np.array([10*np.log10(X[(f>c/1.25)&(f<c*1.25)].sum()+1e-13) for c in ce])
def like(z,ref,part=.7,lim=12):
    """moves its tone toward another recording's"""
    c,a=env(z); _,b=env(ref); d=(b-b.max())-(a-a.max()); d=np.convolve(np.pad(d,2,'edge'),np.ones(5)/5,'valid'); return eq(z,list(zip(c,np.clip(d*part,-lim,lim))))
"""--- the cars"""
def camry():
    x=load(RAW+'779214.ogg'); c=4; on={}
    idle=held(x[20*SR:26*SR],852,c,1.6); a=held(x[100*SR:103*SR],2013,c,1.1); b=held(x[160*SR:163*SR],2925,c,1.0)
    on[852]=idle; on[2013]=a; on[2925]=b
    on[1130]=(psola(*idle,1130/852,int(1.1*per(1130,c)//4*4)),int(1.1*per(1130,c)//4*4)); on[1500]=(psola(*a,1500/2013,int(1.*per(1500,c)//4*4)),int(1.*per(1500,c)//4*4))
    on[2450]=(psola(*b,2450/2925),b[1]); on[3550]=(psola(*b,3550/2925),b[1]); on[4300]=(psola(*b,4300/2925),b[1]); on[5400]=(psola(*b,5400/2925),b[1])
    off={r:(eq(z,[(60,0),(250,-1),(700,-5),(2500,-9),(9000,-12)]),m) for r,(z,m) in on.items() if r>1000}
    return c,on,off
def four():
    B=S+'rudyrdx_night-pass/public/assets/audio/engine/'; b=json.load(open(B+'bank.json')); c=4; W={k:load(B+k+'.wav') for k in('load','overrun')}
    def loop(bank,target,sec=.9):
        g=[q for q in b['grains'] if q['bank']==bank]; g=sorted(g,key=lambda q:abs(np.log(q['rpm']/target))); T=int(max(4,round(sec*target/120/2))); g=g[:min(len(g),T)]; rng=np.random.default_rng(3); rng.shuffle(g); P=SR*120/target
        n=int(round(len(g)*2*P)); out=np.zeros(n)
        for i,q in enumerate(g):
            s=W[bank][int(q['offset']*SR/48000):int((q['offset']+q['length'])*SR/48000)]; y=resamp(s*np.hanning(len(s))**0,int(round(3*P))); t=np.arange(len(y))/P; w=np.clip(np.minimum(t,3-t),0,1); w=np.sin(w*np.pi/2)**2
            o=int(round(i*2*P)); np.add.at(out,(o+np.arange(len(y)))%n,y*w/ (np.sqrt((y**2).mean())+1e-6))
        return out,len(g)*2*c
    R=[740,980,1300,1700,2150,2650,3200,3800,4500,5300]; return c,{r:loop('load',r,1.3 if r<1000 else .95) for r in R},{r:loop('overrun',r) for r in R[1:]}
def six():
    c=6; x=load(GTA+'v6_idle.wav'); idle=held(x,792,c,1.6); y=load(GTA+'v6_mid.wav'); g=[(0,2150),(.3,2300),(1.0,3650),(1.6,4900),(1.85,3500),(2.05,2900),(3.6,4600),(4,4700)]
    return c,idle,y,g
def bmw():
    c,idle,y,g=six(); t,r=map(np.array,zip(*g)); tt=np.arange(0,4,.01); rr=np.interp(tt,t,r)
    f=lambda n,lo,hi,sec=.6: from_sweep(y,tt,rr,n,c,sec,lo,hi)
    on={792:idle}; low=f(2500,.3,1.55); on[2500]=low; on[3000]=f(3000,2.0,3.6,.8); on[3600]=f(3600,2.0,3.6,.8); on[4300]=f(4300,2.4,3.7,.7)
    on[5200]=(psola(*on[4300],5200/4300),on[4300][1]); on[6300]=(psola(*on[4300],6300/4300),on[4300][1])
    on[1080]=(psola(*idle,1080/792,int(per(1080,c)//6*6)),int(per(1080,c)//6*6)); a=(psola(*low,2050/2500),low[1]); on[2050]=a; k=low[1]; on[1700]=(like(psola(*low,1700/2500,k),idle[0],.35),k); on[1380]=(like(psola(*idle,1380/792,int(.9*per(1380,c)//6*6)),low[0],.4),int(.9*per(1380,c)//6*6))
    off={n:(eq(z,[(60,0),(250,-1),(700,-5),(2500,-10),(9000,-14)]),m) for n,(z,m) in on.items() if n>1000}
    return c,on,off
def v8():
    c=8; idle=held(load(CH+'v8x57_idle.mp3'),804,c,1.7); low=held(load(CH+'v8x57_rev.mp3'),1446,c,1.1); bb=held(load(CH+'v8xbb_rev.mp3'),2265,c,.8)
    on={804:idle,1446:low,1080:(psola(*idle,1080/804,int(per(1080,c)//8*8)),int(per(1080,c)//8*8))}
    T=low[0]
    for n in (1900,2350,2850,3350,3850,4400,5000,5600):
        z,m,_=asis(GT+f'gt500_on_{n}.wav',n,c); on[n]=(like(z,T,.6 if n<3000 else .45,16),m)
    off={}
    for n in (1300,1700,2100,2600,3100,3600,4100,5000,5600):
        z,m,_=asis(GT+f'gt500_off_{n}.wav',n,c); off[n]=(eq(like(z,T,.5,14),[(60,0),(300,0),(900,-4),(4000,-10)]),m)
    return c,on,off
def supra():
    c=6; x=load(RAW+'496171.ogg',12,16); t,r,q=tracked(x[:int(1.35*SR)],c,3000,3700); g=[(0,3270),(2,3310),(4,3340),(5.6,3380),(7,3550),(8,3900),(9,4500),(10,5250),(11,6400),(12,7300),(13,8250),(13.45,8600),(14.2,7000),(15,5200),(15.8,4000)]
    # follow the line itself, close to what the eye sees
    gt,gr=map(np.array,zip(*g)); T,R=[],[]
    n=1<<16; w=int(.11*SR)
    for a in np.arange(0,15.8,.01):
        seg=x[int(a*SR):int(a*SR)+w]
        if len(seg)<w: break
        X=np.log(np.abs(np.fft.rfft(seg*np.hanning(w),n))+1e-6); e=np.interp(a+.055,gt,gr); s=np.linspace(.88,1.12,161); v=np.zeros(161)
        for k in (.5,1,1.5,2,2.5,3,4): i=np.round(s*e/20*k*n/SR).astype(int); v+=X[i]
        T.append(a+.055); R.append((s*e,v-4*((s-1)/.12)**2))
    q=R[0][1].argmax(); out=[]; D=None
    for i,(s,v) in enumerate(R):
        if D is None: D=v; B=[]; continue
        P=np.stack([np.roll(D,k)-.15*abs(k) for k in range(-3,4)]); b=P.argmax(0); D=v+P[b,np.arange(161)]; B.append(b-3)
    j=[D.argmax()]
    for b in B[::-1]: j.append(np.clip(j[-1]-b[j[-1]],0,160))
    r=np.array([R[i][0][k] for i,k in enumerate(j[::-1])]); t=np.array(T)
    on={n:from_sweep(x,t,r,n,c,.8,lo,hi) for n,lo,hi in ((3300,.2,5.8),(3800,7,8.6),(4350,8,9.6),(5000,9,10.4),(5800,9.8,11.2),(6600,10.5,12),(7400,11.4,13.2),(8200,12.3,13.5))}
    off={n:from_sweep(x,t,r,n,c,.45,13.5,15.8) for n in (7000,5900,4900)}
    y=load(RAW+'496171.ogg',1.0,2.2); base=on[3300]
    for n in (2800,2350,1950,1600): on[n]=(psola(*base,n/3300),base[1])
    idle=held(load(RAW+'496171.ogg',29.5,5),1310,c,1.4) # it settles back to a fast idle
    on[1310]=idle; on[1000]=(psola(*idle,1000/1310),idle[1]); on[780]=(psola(*idle,780/1310),idle[1])
    lo=off[4900]
    for n in (4100,3400,2800,2300,1900): off[n]=(psola(*lo,n/4900),lo[1])
    off[7900]=(psola(*off[7000],7900/7000),off[7000][1])
    return c,on,off,(t,r)
def ducati():
    c=2; x=load(S+'mehmetxeyd_xotic-site/games/a-breath-within-the-roar/sounds/tempesta.mp3'); js=open(S+'mehmetxeyd_xotic-site/games/a-breath-within-the-roar/js/reels.js').read(); import re
    b=js[js.index('  tempesta: {'):]; b=b[:b.index('] },')+1]; A=lambda k: json.loads(re.search(k+r': (\[\[.*?\]\])',b,re.S).group(1)); 
    d=int(np.argmax(np.abs(x[:6000])))-1600; print('mark off by',d)
    cut=lambda L: {SR*120//p if False else round(SR*120/p):(x[s+d:s+d+p*k].copy(),k*c) for s,p,k in L}
    return c,cut(A('on')),cut(A('off'))
def pack(name,cyl,ons,offs):
    on,off={}, {}
    for n in ons: z,m,e=asis(PK+f'{name}/on_{n}.wav',n,cyl); on[n]=(z,m); e>.06 and print(name,'on',n,'firings off by',round(e,2))
    for n in offs: z,m,e=asis(PK+f'{name}/off_{n}.wav',n,cyl); off[n]=(z,m); e>.06 and print(name,'off',n,'firings off by',round(e,2))
    return on,off
def porsche():
    c=6; on={}; 
    for f,n in (('low',3610),('mid',5218),('high',6784)): on[n]=held(load(VR+f'911-{f}.wav'),n,c,.6,.02)
    _,off=pack('turbos',c,[],[2000,3000,4000,5000,6000]); on2,_=pack('turbos',c,[4000,5000,6000],[])
    idle=held(load(CH+'v6_idle.mp3'),652,c,1.6); on[830]=(like(psola(*idle,830/652),off[2000][0],.3),idle[1])
    a=on[3610]; 
    for n in (3000,2500,2050): on[n]=(psola(*a,n/3610),a[1])
    b=on[2050]; k=int(.8*per(1650,c)//6*6); on[1650]=(like(psola(*b,1650/2050,k),on[830][0],.35),k); k=int(.9*per(1200,c)//6*6); on[1200]=(like(psola(*on[830],1200/830,k),b[0],.45),k)
    on[4350]=(like(psola(*a,4350/3610),on[5218][0],.4),a[1]); on[6000]=(like(psola(*on[5218],6000/5218),on[6784][0],.4),on[5218][1])
    o=off[2000]; off[1550]=(psola(*o,1550/2000,24),24); off[1200]=(psola(*o,1200/2000,18),18); off[7000]=(psola(*off[6000],7000/6000),off[6000][1])
    return c,on,off
def amg():
    c=8; lo=held(load(VR+'amg-low.wav'),1348,c,.9,.0); mi=held(load(VR+'amg-mid.wav'),3222,c,.5,.0,whole=True); x=load(VR+'amg-high.wav'); hi=(x,int(round(len(x)/SR*per(3845,c))))
    on={1348:lo,3222:mi,3845:hi}; k=int(1.2*per(760,c)//8*8); on[760]=(psola(*lo,760/1348,k),k); k=int(.9*per(1020,c)//8*8); on[1020]=(psola(*lo,1020/1348,k),k)
    on[1800]=(psola(*lo,1800/1348),lo[1]); on[2300]=(like(psola(*lo,2300/1348),mi[0],.5),lo[1]); on[2750]=(like(psola(*mi,2750/3222),lo[0],.25),mi[1])
    for n in (4425,5338,6360): 
        f=DY+f'on_{n}.ogg'; z,m,e=asis(f,n,c); on[n]=(like(z,hi[0],.75,16),m); print('dyno',n,round(e,2))
    on[7100]=(psola(*on[6360],7100/6360),on[6360][1])
    off={n:(eq(z,[(60,0),(300,0),(900,-3),(3000,-7),(9000,-12)]),m) for n,(z,m) in on.items() if n>1200}
    return c,on,off
def ferrari():
    c=8; I=load(CH+'v8f_idle.mp3'); idle=held(I,1087,c,1.5); rv=load(CH+'v8f_rev.mp3'); t,r,_=tracked(rv,c,1500,1850); rev=from_sweep(rv,t,r,1650,c,.8); h=load(CH+'v8f_hi.mp3'); t,r,_=tracked(h,c,3950,4700); hi=from_sweep(h,t,r,4342,c,.6)
    # above that only another V8 with a flat crank was at hand, given the Ferrari's tone
    tm,tf=pack('765lt',c,[7000],[3000,4000,5000,7000]); quiet=[(60,0),(400,0),(1200,-3),(4000,-8),(9000,-12)]
    on={1087:idle,1650:rev,4342:hi,930:(psola(*idle,930/1087),idle[1]),1330:(psola(*idle,1330/1087),idle[1])}
    for n in (2100,2650): on[n]=(like(psola(*rev,n/1650),hi[0],.3),rev[1])
    for n in (3200,3750,5000,5750,6500): on[n]=(psola(*hi,n/4342),hi[1])
    top=(like(tm[7000][0],on[6500][0],.75,15),tm[7000][1]); on[7300]=(psola(*top,7300/7000),top[1]); on[8100]=(psola(*top,8100/7000),top[1]); on[8900]=(psola(*top,8900/7000),top[1])
    off={n:(like(z,hi[0],.35),m) for n,(z,m) in tf.items()}
    for n in (1650,2100,2650,6000,8100,8900): z,m=on[min(on,key=lambda q:abs(q-n))]; off[n]=(eq(z,quiet),m) if n in on else (psola(eq(z,quiet),m,n/min(on,key=lambda q:abs(q-n))),m)
    return c,on,off
def lambo():
    c=12; on,off=pack('svj',c,[950,2000,3000,4000,5000,6000,7000,8000],[2000,3000,4000,5000,6000,8000]); i=on[950]; k=int(.9*per(1350,c)//12*12); on[1350]=(psola(*i,1350/950,k),k); a=on[2000]; on[1650]=(psola(*a,1650/2000),a[1]); on[2450]=(like(psola(*a,2450/2000),on[3000][0],.5),a[1])
    for n in (4000,5000,6000,7000,8000): off[n]=(eq(like(on[n][0],off[3000][0],.4),[(60,0),(400,0),(1200,-3),(4000,-8),(9000,-12)]),on[n][1])
    off[1500]=(psola(*off[2000],1500/2000),off[2000][1]); return c,on,off
def mclaren():
    c=8; on,off=pack('765lt',c,[1000,2000,3000,4000,5000,6000,7000],[3000,4000,5000,6000,7000]); i=on[1000]; k=int(.9*per(1400,c)//8*8); on[1400]=(psola(*i,1400/1000,k),k)
    on[2450]=(like(psola(*on[3000],2450/3000),on[2000][0],.4),on[3000][1]); on[7900]=(psola(*on[7000],7900/7000),on[7000][1])
    off[6000]=(eq(on[6000][0],[(60,0),(400,0),(1200,-3),(4000,-8),(9000,-12)]),on[6000][1]); a=off[3000]
    for n in (2400,1900,1500): off[n]=(psola(*a,n/3000),a[1])
    off[8000]=(psola(*off[7000],8000/7000),off[7000][1]); return c,on,off
def shelby():
    """a Mustang GT500 as it was driven, from 1,300 to 4,100 rpm: 5,000 and 5,600 of that set, and 4,400 too, are the same moment moved up"""
    c=8; x=load(GT+'mustang_idle.wav'); idle=held(x[2*SR:9*SR],715,c,1.6); G=lambda way,n: asis(GT+f'gt500_{way}_{n}.wav',n,c)[:2]
    # the microphone was wrapped up, which took its treble: that of the other Mustang at rest shows how much is missing
    tone=eq(idle[0],[(60,-14),(140,-9),(300,0),(1500,2),(4000,3),(9000,0)]); on,off={},{}
    for n in (1300,1700,2100,2600,3100,3600,4100): z,m=G('on',n); on[n]=(like(z,tone,.55 if n<3000 else .5,16),m)
    for n in (1300,1700,2100,2600,3100,3600,4100): z,m=G('off',n); off[n]=(like(z,tone,.45,14),m)
    k=int(.95*per(960,c)//8*8); on[960]=(like(psola(*idle,960/715,k),on[1300][0],.4),k); on[715]=idle; z,m=on[4100]; y,q=off[4100]
    for n in (4700,5400,6200,7000,7700): on[n]=(psola(z,m,n/4100),m)
    for n in (5000,6100,7400): off[n]=(psola(y,q,n/4100),q)
    return c,on,off
def jaguar():
    """a Jaguar XK. Its loops are cut already, their sample rate only says how fast they turn: they were made at 44.1 kHz"""
    from scipy.io import wavfile; import warnings; warnings.simplefilter('ignore',wavfile.WavFileWarning); c=8
    def cut(name,rpm,sec=1.5,treble=0):
        x=wavfile.read(S+f'sebastienguillon_ow-game1/assets/sounds/{name}.wav')[1]/32768; turn=2*round(44100*120/rpm/2); k=min(len(x)//turn,int(np.ceil(sec*rpm/120))); X=max(2,int(.1*rpm/120))
        # the lower end of these loops was drawn from a car that is meant to be silent: `treble` gives it back (dB per octave above 1 kHz)
        z=resamp(x[:k*turn],round(k*turn*SR/44100)) if k+X>len(x)//turn else closed(resamp(x[:(k+X)*turn],round((k+X)*turn*SR/44100)),rpm/15,k*c,X*c); return eq(z,[(1000,0),(8000,3*treble)]),k*c
    def over(low,high,hz=1100):
        """the one below, the other above, bang on bang"""
        (z,m),(y,q)=low,high; y=resamp(np.tile(y,-(-m//q))[:round(m*len(y)/q)],len(z)); y,_=aligned(y,m,z,m,c); f=np.arange(len(z)//2+1)*SR/len(z); t=np.clip(.5+np.log2(np.maximum(f,1)/hz),0,1)
        return np.fft.irfft(np.fft.rfft(z)*np.cos(t*np.pi/2)+np.fft.rfft(y)*np.sin(t*np.pi/2),len(z)),m
    # revved out of gear, its bangs are one clean hum above 2,000 rpm. Less of that leaves more of the growl between them
    growl=lambda loop,rpm,less=5: (eq(loop[0],[(q*rpm/15,v) for q,v in ((.8,0),(.93,-less),(1.07,-less),(1.2,0))]),loop[1])
    pull=growl(cut('hush8_on4',3500,treble=3),3500); a,b,d,e=cut('hush8_off3',2000,treble=3),growl(cut('v8sport_off2',2400),2400),growl(cut('v8sport_off3',3600),3600),growl(cut('landau_off4',3700,treble=1.5),3700); off={2000:a,2400:b,3600:d}
    # with the foot down: the Jaguar itself from 1,500 up. Where it only coasted by, its treble is still from when it pulled
    low=(like(a[0],pull[0],.35),a[1]); mid=(like(b[0],pull[0],.35),b[1]); k=int(.95*per(1500,c)//8*8); on={3500:pull,2000:low,2400:over(mid,cut('v8sport_on2',2400)),1500:over((psola(*low,1500/2000,k),k),cut('v8sport_on1',1500))}
    # below that there is only a Mustang's, with the Jaguar's treble
    rest=cut('v8sport_idle',750,1.7); k=int(1.05*per(1060,c)//8*8); on[750]=rest; on[1060]=(like(psola(*rest,1060/750,k),on[1500][0],.45),k)
    on[2900]=(like(psola(*pull,2900/3500),on[2400][0],.3),pull[1])
    for n in (4100,4800,5500,6200,6800): on[n]=(psola(*pull,n/3500),pull[1])
    for n in (1250,1600): k=int(per(n,c)//8*8); off[n]=(psola(*a,n/2000,k),k)
    off[2950]=(like(psola(*d,2950/3600),b[0],.3),d[1])
    for n in (4400,5200,6000,6800): off[n]=(psola(*e,n/3700),e[1])
    return c,on,off
CARS=dict(camry=camry,four=four,six=bmw,v8=v8,supra=supra,ducati=ducati,porsche=porsche,amg=amg,ferrari=ferrari,lambo=lambo,mclaren=mclaren,shelby=shelby,jaguar=jaguar)
def longer(z,m,cyl,rpm,sec=.8,seed=5):
    """a short loop said again in another order, so that it does not flutter"""
    P=len(z)/m; u=cyl if m%cyl==0 else 1; rng=np.random.default_rng(seed); want=int(np.ceil(sec*per(rpm,cyl)/u))*u; n=int(round(want*P)); out=np.zeros(n); zz=np.concatenate([z,z,z,z])
    seg=max(u,int(round(min(m*.5,max(6,.09*per(rpm,cyl)))/u))*u); X=max(2,int(round(seg*.4))); at=0; last=-99
    while at<want:
        L=min(seg*int(rng.integers(1,3)),want-at) if want-at>seg*2 else want-at
        while True:
            s=int(rng.integers(0,max(1,m//u)))*u
            if s!=last or m//u<2: break
        last=(s+L)%m; a=int(round(s*P)); N=int(round((L+X)*P)); w=np.ones(N); x=int(round(X*P)); r=np.sin(np.linspace(0,np.pi/2,x))**2; w[:x]=r; w[-x:]=1-r
        g=zz[a:a+N] if a+N<=len(zz) else np.resize(zz[a:],N); np.add.at(out,(int(round(at*P))+np.arange(N))%n,g*w); at+=L
    return out,want
def shorter(z,m,cyl,rpm,sec=1.05):
    u=cyl if m%cyl==0 else 1; k=max(1,int(round(sec*per(rpm,cyl)/u)))*u; X=max(2,int(.1*per(rpm,cyl)))
    return (z,m) if k+X>=m else (closed(np.concatenate([z,z]),len(z)and m/len(z)*SR,k,X),k)
def level(z,m,cyl,rpm,much=.85):
    """no swell or dip as it goes around"""
    from scipy.ndimage import gaussian_filter1d
    e=np.sqrt(gaussian_filter1d(z**2,SR*max(.045,.75*120/rpm),mode='wrap')); return z*(np.median(e)/(e+1e-9))**much
def soft(z,crest=3.4):
    t=crest*np.sqrt((z**2).mean()); return np.tanh(z/t)*t
CE=np.array([80,140,240,400,650,1000,1600,2600,4200,7000])
def bands(z):
    X=np.abs(np.fft.rfft(z))**2/len(z)**2; f=np.arange(len(X))*SR/len(z); e=np.sqrt(CE[:-1]*CE[1:]); lo=np.r_[45,e]; hi=np.r_[e,11000]; return np.array([10*np.log10(X[(f>=a)&(f<b)].sum()+1e-12) for a,b in zip(lo,hi)])
def even(B,part=.75,lim=9,times=2):
    """the tone changes with the speed, not from one recording to the next"""
    K=sorted(B); E=np.array([bands(B[k][0])-loudness(B[k][0],SR) for k in K]); T=E.copy()
    for _ in range(times): Q=np.vstack([T[:1],T,T[-1:]]); T=.25*Q[:-2]+.5*Q[1:-1]+.25*Q[2:]
    return {k:(eq(B[k][0],list(zip(CE,np.clip((T[i]-E[i])*part,-lim,lim)))),B[k][1]) for i,k in enumerate(K)}
# what each needs: clear of rumble, and enough above the bass for a phone
SHAPE=dict(camry=[(40,-12),(60,0),(300,0),(1200,-2),(3000,-6),(9000,-10)],four=[(40,-12),(60,0),(400,0),(1500,-1),(4000,-5),(9000,-8)],six=[(40,-10),(60,0),(200,0),(450,5),(2500,6),(9000,2)],
 v8=[(35,-16),(60,-6),(100,0),(200,1),(450,8),(2500,8),(9000,2)],supra=[(50,-12),(80,-2),(200,2),(1500,0),(3000,-3),(6000,-7),(11000,-12)],ducati=[(40,-12),(70,-3),(150,0),(300,3),(700,6),(3000,6),(9000,1)],porsche=[(40,-10),(70,0),(250,0),(500,5),(3000,6),(9000,2)],
 amg=[(35,-10),(55,1),(200,2),(1000,1),(4000,-1),(9000,-4)],ferrari=[(50,-10),(80,0),(300,1),(3000,1),(9000,-2)],lambo=[(50,-10),(80,0),(300,1),(3000,1),(9000,-2)],mclaren=[(35,-10),(55,0),(200,0),(500,5),(3000,5),(9000,1)],
 shelby=[(35,-18),(60,-7),(100,0),(250,3),(500,6),(1200,6),(3000,13),(5000,11),(9000,4)],jaguar=[(35,-10),(60,0),(110,3),(260,3),(600,1),(1500,4),(3500,4),(9000,0)])
def calm(z,rpm,sr=SR,most=2.5):
    """Without what makes a loop shrill: a note above 1 kHz that stands alone (the whistle of a turbo, a gear, a rattle) warbles in every
    round, and treble that comes and goes hisses in time with it. Both are only turned down to what is around them."""
    from scipy.ndimage import uniform_filter1d,median_filter
    size=2048; n=len(z); hop=n/np.ceil(n/(size/4)); at=(np.round(np.arange(0,n-.5,hop)).astype(int)[:,None]+np.arange(size))%n; win=np.sin(np.pi*(np.arange(size)+.5)/size)
    s=np.fft.rfft(z[at]*win); f=np.fft.rfftfreq(size,1/sr); p=np.abs(s)**2+1e-12
    # a grid of a 48th of an octave: how loud a 12th of an octave is, next to two thirds of an octave around it
    g=np.geomspace(200,sr*.47,int(48*np.log2(sr*.47/200))); c=np.concatenate([np.zeros((len(p),1)),np.cumsum(p,1)],1); df=f[1]
    total=lambda lo,hi: np.stack([np.interp(np.r_[lo,hi]/df+.5,np.arange(c.shape[1]),row) for row in c])
    span=lambda w: (lambda t: (t[:,len(g):]-t[:,:len(g)])/((g*w-g/w)/df))(total(g/w,g*w))
    note=10*np.log10(uniform_filter1d(span(2**(1/24)),5,axis=0,mode='wrap')+1e-12); around=median_filter(note,size=(1,33),mode='nearest')
    alone=-np.maximum(note-around-most,0)*.95
    w=max(3,int(round(120/rpm*sr/hop))); wide=10*np.log10(uniform_filter1d(uniform_filter1d(span(2**(1/4)),w,axis=0,mode='wrap'),3,axis=0,mode='wrap')+1e-12); steady=np.clip(.85*(np.median(wide,0)-wide),-18,9)
    up=lambda a,b: np.clip(np.log2(g/a)/np.log2(b/a),0,1); gain=alone*up(800,1150)+steady*up(250,900); s*=10**(np.stack([np.interp(f,g,row,left=0) for row in gain])/20)
    out=np.zeros(n); np.add.at(out,at,np.fft.irfft(s,size)*win); over=np.zeros(n); np.add.at(over,at,np.broadcast_to(win**2,at.shape)); return out/over
# how far each part of the treble has to stay below the middle (300 to 1000 Hz), at rest and at the redline (dB): the ear is sharpest between 2 and 5 kHz
TREBLE=[(1000,2000,-10,-5),(2000,3500,-22,-12),(3500,6000,-32,-20),(6000,11000,-44,-31)]
def mellow(z,revs,more=0,gas=True):
    """not brighter than that, with the same slope to it whichever recording it is: rounder at rest, more open with revs"""
    f=np.arange(len(z)//2+1)*SR/len(z); cut=np.zeros(4); heard=(f<1000)/(1+(300/np.maximum(f,1))**4) # the bang itself slowly moves into the middle
    for _ in range(5):
        x=eq(z,[(950,0)]+[((a*b)**.5,v) for (a,b,_,_),v in zip(TREBLE,cut)]+[(15000,cut[3]-6)]); X=np.abs(np.fft.rfft(x))**2; e=lambda a,b: 10*np.log10(X[(f>=a)&(f<b)].sum()+1e-12); mid=10*np.log10((X*heard).sum()+1e-12)-1
        cut=np.minimum(cut+[(1-revs)*lo+revs*hi+more*(.5+.5*revs)-(0 if gas else 2+i)-(e(a,b)-mid) for i,(a,b,lo,hi) in enumerate(TREBLE)],0)
    return x
MORE=dict(ferrari=1.5,lambo=.5,ducati=.5)
def finish(name,c,on,off):
    S={}
    for w,B in (('on',on),('off',off)):
        B={k:(longer(z,m,c,k) if len(z)/SR<.55 else shorter(z,m,c,k,1.5 if k==min(B) and w=='on' else 1.05)) for k,(z,m) in B.items()}
        B={k:(level(calm(calm(eq(z-z.mean(),SHAPE[name]),k),k),m,c,k),m) for k,(z,m) in B.items()}; S[w]={k:(level(z,m,c,k),m) for k,(z,m) in even(B).items()}
        S[w]={k:(mellow(z,(np.log(k/min(on))/np.log(max(on)/min(on)))**.8,MORE.get(name,0),w=='on'),m) for k,(z,m) in S[w].items()}
    out={}
    for w,B in S.items():
        for k,(z,m) in B.items(): n=int(round(len(z)*OUT/SR)); out[w,k]=(soft(resamp(z,n)),m)
    K=sorted(on); mid=len(K)//2; fits=[]
    for i in list(range(mid+1,len(K)))+list(range(mid-1,-1,-1)):
        j=i-1 if i>mid else i+1; z,m=out['on',K[i]]; r,rm=out['on',K[j]]; z,q=aligned(z,m,r,rm,c); out['on',K[i]]=(z,m); fits.append(q)
    for k in off: n=min(K,key=lambda q:abs(np.log(q/k))); z,m=out['off',k]; z,q=aligned(z,m,*out['on',n],c); out['off',k]=(z,m); fits.append(q)
    L={k:loudness(z) for k,(z,m) in out.items()}; room=min(-20*np.log10(np.abs(z).max()/.96)-(-L[k]) if False else (20*np.log10(.96/np.abs(z).max())+L[k]) for k,(z,m) in out.items())
    return {k:(z*10**((room-L[k])/20),m) for k,(z,m) in out.items()},room,np.mean(fits)

def make(cars):
    from scipy.io import wavfile
    folder = ROOT / 'src/assets/engines'
    lines = ['export const ENGINE_BANKS = {']
    for name, cut_ in cars.items():
        cylinders, on, off = cut_()[:3]
        out, loud, fit = finish(name, cylinders, on, off)
        at, waves = 0, []
        lines += [f'  {name}: {{', f'    cylinders: {cylinders}, loud: {round(loud, 1)},']
        for way in ('on', 'off'):
            loops = []
            for rpm in sorted(r for w, r in out if w == way):
                wave, firings = out[way, rpm]
                loops.append(f'[{rpm}, {at}, {len(wave)}, {firings}]')
                at += len(wave)
                waves.append(wave)
            lines.append(f"    {way}: [{', '.join(loops)}],")
        lines.append('  },')
        wavfile.write(folder / f'{name}.wav', OUT, (np.clip(np.concatenate(waves), -1, 1) * 32767).astype(np.int16))
        print(f'{name}: {at / OUT:.1f} s, neighbors in step {fit:.2f}')
    index = ROOT / 'src/data/engineLoops.ts'
    text = index.read_text()
    index.write_text(text[:text.index(lines[0])] + '\n'.join(lines) + '\n' + text[text.index('} satisfies'):])


if __name__ == '__main__':
    make(CARS)
